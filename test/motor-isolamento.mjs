// Isolamento entre os motores (VivioMed × pessoal), usando o código REAL do Worker e do Durable Object
// com um runtime falso mínimo (KV, DO e WebSocket em memória). Sem rede.
//   node test/motor-isolamento.mjs
import assert from 'node:assert';
import crypto from 'node:crypto';
let n = 0; const ok = (c, m) => { assert(c, m); n++; };

// --- runtime falso -----------------------------------------------------------------------------
const OrigResponse = globalThis.Response;
globalThis.Response = class extends OrigResponse {
  constructor(body, init) { if (init && init.status === 101) { super(null, { status: 200 }); Object.defineProperty(this, 'status', { value: 101 }); this.webSocket = init.webSocket; } else super(body, init); }
  static json(o, init) { return new globalThis.Response(JSON.stringify(o), Object.assign({ headers: { 'Content-Type': 'application/json' } }, init)); }
};
class FakeSocket { constructor() { this.readyState = 1; this.sent = []; this.att = null; } send(m) { this.sent.push(m); } close() { this.readyState = 3; } serializeAttachment(a) { this.att = a; } deserializeAttachment() { return this.att; } }
globalThis.WebSocketPair = function () { const a = new FakeSocket(), b = new FakeSocket(); this[0] = a; this[1] = b; };
globalThis.WebSocketRequestResponsePair = class { constructor(a, b) { this.a = a; this.b = b; } };
function fakeCtx() {
  const mem = new Map(), socks = [];
  return { socks, storage: { get: async (k) => mem.get(k), put: async (k, v) => { if (typeof k === 'object') for (const [a, b] of Object.entries(k)) mem.set(a, b); else mem.set(k, v); } },
    acceptWebSocket: (s) => socks.push(s), getWebSockets: () => socks.filter((s) => s.readyState === 1), setWebSocketAutoResponse() {}, getWebSocketAutoResponseTimestamp: () => null };
}
const { MotorHub } = await import('../src/motor-do.js');
const hubs = new Map();
const env = {
  MOTOR_SECRET_VIVIOMED: 'vivio-' + crypto.randomBytes(24).toString('base64url'),
  MOTOR_SECRET_PESSOAL: 'pessoal-' + crypto.randomBytes(24).toString('base64url'),
  SPECS: (() => { const m = new Map(); return { m, put: async (k, v, o) => { m.set(k, { v: typeof v === 'string' ? v : Buffer.from(await new OrigResponse(v).arrayBuffer()), meta: o && o.metadata }); }, get: async (k) => (m.get(k) ? String(m.get(k).v) : null), getWithMetadata: async (k) => (m.get(k) ? { value: m.get(k).v, metadata: m.get(k).meta } : { value: null }) }; })(),
  MOTOR: { idFromName: (s) => s, get: (id) => { if (!hubs.has(id)) hubs.set(id, new MotorHub(fakeCtx(), env)); const h = hubs.get(id); return { fetch: (u, init) => h.fetch(u instanceof Request ? u : new Request(u, init)) }; } },
};
const { handleMotor, motorClient } = await import('../src/motor-routes.js');
const { wsMessage, fileMessage, engineFor } = await import('../src/motor-engines.js');
const sig = (secret, msg) => crypto.createHmac('sha256', secret).update(msg).digest('base64url');
const W = 'https://w.example';
const ws = (eng, secret, { idInSig = eng, ts = Math.floor(Date.now() / 1000), nonce = crypto.randomBytes(12).toString('base64url'), headers = {} } = {}) =>
  handleMotor(new Request(`${W}/motor/${eng}/v1?ts=${ts}&nonce=${nonce}&sig=${sig(secret, wsMessage(idInSig, ts, nonce))}&v=1.1.0`, { headers: Object.assign({ Upgrade: 'websocket' }, headers) }), env);
const put = (eng, secret, { idInSig = eng, uuid = crypto.randomUUID(), name = '1.jpg', body = Buffer.from([0xff, 0xd8, 0xff, 0xe0]) } = {}) => {
  const ts = Math.floor(Date.now() / 1000);
  return handleMotor(new Request(`${W}/motor/${eng}/arquivo/${uuid}/${name}`, { method: 'PUT', body, headers: { 'Content-Type': 'image/jpeg', 'Content-Length': String(body.length), 'X-Motor-Assinatura': ts + '.' + sig(secret, fileMessage(idInSig, uuid, name, ts)) } }), env).then((r) => ({ r, uuid }));
};
const hub = (eng) => hubs.get('motor:' + eng);

// --- roteamento por tema -------------------------------------------------------------------------
ok(engineFor('carrossel', { tema: 'viviomed' }) === 'viviomed' && engineFor('texto', { theme: 'viviomed' }) === 'viviomed', 'VivioMed → motor VivioMed');
ok(engineFor('cartao', { tema: 'webdiet' }) === 'pessoal' && engineFor('texto', { theme: 'nanquim' }) === 'pessoal' && engineFor('cartao', {}) === 'pessoal', 'outros temas → motor pessoal');

// --- WebSocket: cada motor só com o SEU segredo -----------------------------------------------------
ok((await ws('pessoal', env.MOTOR_SECRET_VIVIOMED)).status === 401, 'segredo do VivioMed NÃO abre o motor pessoal');
ok((await ws('viviomed', env.MOTOR_SECRET_PESSOAL)).status === 401, 'segredo do pessoal NÃO abre o motor VivioMed');
ok((await ws('pessoal', env.MOTOR_SECRET_PESSOAL, { idInSig: 'viviomed' })).status === 401, 'assinatura feita para outro motor é recusada (nome do motor entra na assinatura)');
ok((await ws('viviomed', env.MOTOR_SECRET_VIVIOMED, { ts: Math.floor(Date.now() / 1000) - 600 })).status === 401, 'horário velho → 401');
const nonce = crypto.randomBytes(12).toString('base64url');
ok((await ws('viviomed', env.MOTOR_SECRET_VIVIOMED, { nonce })).status === 101, 'VivioMed com o próprio segredo → conecta');
ok((await ws('viviomed', env.MOTOR_SECRET_VIVIOMED, { nonce })).status === 401, 'mesma URL assinada de novo (replay) → 401');
ok(hub('viviomed').ctx.getWebSockets().length === 1 && (!hub('pessoal') || hub('pessoal').ctx.getWebSockets().length === 0), 'DOs separados: só o hub VivioMed tem socket');
ok((await ws('pessoal', env.MOTOR_SECRET_VIVIOMED, { headers: { 'x-motor-id': 'viviomed' } })).status === 401, 'cabeçalho x-motor-id forjado pelo cliente é ignorado (o nome vem da rota)');
ok((await ws('admin', env.MOTOR_SECRET_VIVIOMED)).status === 404, 'motor desconhecido → 404');
{ const r = await hub('viviomed').fetch(new Request('https://motor/ws?ts=1&nonce=aaaaaaaa&sig=x', { headers: { Upgrade: 'websocket', 'x-motor-id': 'pessoal' } })); ok(r.status === 403, 'DO do VivioMed recusa servir de motor pessoal'); }
{ const sv = env.MOTOR_SECRET_PESSOAL; delete env.MOTOR_SECRET_PESSOAL; ok((await ws('pessoal', sv)).status === 503, 'motor sem segredo configurado → 503 (desligado)'); env.MOTOR_SECRET_PESSOAL = sv; }

// --- upload: segredo e prefixo do KV por motor --------------------------------------------------------
ok((await put('pessoal', env.MOTOR_SECRET_VIVIOMED)).r.status === 401, 'upload no pessoal com segredo do VivioMed → 401');
ok((await put('viviomed', env.MOTOR_SECRET_PESSOAL)).r.status === 401, 'upload no VivioMed com segredo do pessoal → 401');
ok((await put('viviomed', env.MOTOR_SECRET_VIVIOMED, { idInSig: 'pessoal' })).r.status === 401, 'upload assinado para outro motor → 401');
const up = await put('viviomed', env.MOTOR_SECRET_VIVIOMED);
ok(up.r.status === 200 && env.SPECS.m.has(`motor:viviomed:${up.uuid}/1.jpg`), 'upload certo → KV com prefixo motor:viviomed:');
ok((await handleMotor(new Request(`${W}/motor/img/viviomed/${up.uuid}/1.jpg`), env)).status === 200, 'arquivo servido na rota do VivioMed');
ok((await handleMotor(new Request(`${W}/motor/img/pessoal/${up.uuid}/1.jpg`), env)).status === 404, 'o mesmo arquivo NÃO aparece pela rota do pessoal');
const mp4 = await put('viviomed', env.MOTOR_SECRET_VIVIOMED, { name: '1.mp4', body: Buffer.from('....ftypisom') });
ok(mp4.r.status === 200 && env.SPECS.m.get(`motor:viviomed:${mp4.uuid}/1.mp4`).meta.ct === 'video/mp4', 'vídeo (Reels) aceito como video/mp4');

// --- status e cliente do MCP: escolhe o motor pelo tema e cai para o link independentemente ----------
const st = await (await handleMotor(new Request(`${W}/motor/status`), env)).json();
ok(st.motores.viviomed.online === true && st.motores.pessoal.online === false && st.online === true, '/motor/status: VivioMed ligado, pessoal desligado');
const cli = motorClient(env, W);
const off = await cli.render('cartao', { tema: 'webdiet', capa: {} });
ok(!off.ok && off.motor === 'pessoal' && off.code === 'offline' && /motor pessoal/.test(off.message), 'post WebDiet com o motor pessoal desligado → plano B (link), sem tocar no VivioMed');
ok(hub('viviomed').ctx.socks[0].sent.every((m) => !/"render"/.test(m)), 'nenhum pedido WebDiet chegou ao motor VivioMed');
const pend = cli.render('cartao', { tema: 'viviomed', capa: { headline: 'x' } }, { cache: false });
await new Promise((r) => setTimeout(r, 20));
const sock = hub('viviomed').ctx.socks[0]; const req = JSON.parse(sock.sent.find((m) => /"render"/.test(m)));
ok(req.pedido.spec.tema === 'viviomed', 'post VivioMed vai para o socket do motor VivioMed');
await hub('viviomed').webSocketMessage(sock, JSON.stringify({ tipo: 'resultado', id: req.id, ok: true, resultado: { slides: [{ n: 1, width: 1080, height: 1350, info: {}, jpg: '1.jpg' }], tema: 'viviomed', avisos: [], tempos: { total: 1 } } }));
const res = await pend;
ok(res.ok && res.motor === 'viviomed' && res.imagens[0].jpg === `${W}/motor/img/viviomed/${req.id}/1.jpg`, 'resposta aponta para a rota de arquivos do VivioMed');

globalThis.Response = OrigResponse;
console.log(`motor-isolamento tests OK (${n} checks)`);
