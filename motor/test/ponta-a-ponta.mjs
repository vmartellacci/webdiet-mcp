// Ponta a ponta, no Worker de verdade: IA → MCP → Worker → motor (PC) → artes finais → download.
//   node test/ponta-a-ponta.mjs                          (espera o motor LIGADO; confere artes finais)
//   node test/ponta-a-ponta.mjs --esperado desligado     (motor DESLIGADO; confere o plano B: link + aviso)
//   --saida <pasta>   salva as artes baixadas
// Chave do MCP: variável WEBDIET_MCP_KEY ou arquivo em WEBDIET_MCP_KEY_FILE (sem ela, roda só as checagens públicas).
// Nunca imprime a chave.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { WebSocket } from 'ws';
import { TODOS_CASOS, arg, pct } from './comum.mjs';
import { sign, signFile } from '../src/bridge.js';

const W = String(arg('worker', process.env.MOTOR_WORKER_URL || 'https://webdiet-mcp.vmartellacci.workers.dev')).replace(/\/$/, '');
const expectOn = arg('esperado', 'ligado') !== 'desligado';
const ENG = String(arg('motor', 'viviomed')), OUTRO = ENG === 'viviomed' ? 'pessoal' : 'viviomed';
const temaDe = (c) => String((c.type === 'texto' ? (c.spec.theme || c.spec.tema) : (c.spec.tema || c.spec.theme)) || '').toLowerCase();
const CASOS = TODOS_CASOS.filter((c) => (temaDe(c) === 'viviomed') === (ENG === 'viviomed'));
const CASO_OUTRO = TODOS_CASOS.find((c) => (temaDe(c) === 'viviomed') !== (ENG === 'viviomed'));
// segredo deste motor (opcional; só para provar que ele NÃO abre o outro motor — nunca é impresso)
const MY_SECRET = (process.env.MOTOR_SECRET || (process.env.MOTOR_SECRET_FILE ? fs.readFileSync(process.env.MOTOR_SECRET_FILE, 'utf8') : '')).trim();
const KEY = (process.env.WEBDIET_MCP_KEY || (process.env.WEBDIET_MCP_KEY_FILE ? fs.readFileSync(process.env.WEBDIET_MCP_KEY_FILE, 'utf8') : '')).trim();
const out = arg('saida', null); if (out) fs.mkdirSync(String(out), { recursive: true });
const UA = { 'User-Agent': 'motor-webdiet-teste/1.0' };
let pass = 0, fail = 0;
const check = (c, m) => { c ? pass++ : fail++; console.log((c ? 'OK    ' : 'FALHA ') + m); return c; };

function jpegSize(b) { // lê largura×altura do marcador SOF de um JPEG
  if (!(b[0] === 0xff && b[1] === 0xd8)) return null;
  let i = 2; while (i < b.length) { if (b[i] !== 0xff) { i++; continue; } const m = b[i + 1]; const len = b.readUInt16BE(i + 2);
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) }; i += 2 + len; }
  return null;
}
async function get(p, opts = {}) { const r = await fetch(p.startsWith('http') ? p : W + p, Object.assign({ headers: UA }, opts)); return r; }
async function mcp(method, params) {
  const r = await fetch(W + '/mcp', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: 'Bearer ' + KEY }, UA), body: JSON.stringify({ jsonrpc: '2.0', id: Date.now(), method, params }) });
  let t = await r.text(); if (/^event:|^data:/m.test(t.slice(0, 40))) t = t.split('\n').filter((l) => l.startsWith('data:')).pop().slice(5);
  return JSON.parse(t);
}
const wsStatus = (q, eng = ENG) => new Promise((res) => { const w = new WebSocket(W.replace(/^http/, 'ws') + '/motor/' + eng + '/v1' + q, { headers: UA }); w.on('unexpected-response', (_, r) => res(r.statusCode)); w.on('open', () => { w.close(); res('aberto'); }); w.on('error', () => res('erro')); });

// 1) estado
const hz = await (await get('/healthz')).json(); const all = await (await get('/motor/status')).json(); const ms = all.motores[ENG];
console.log(`Worker ${hz.version} · motor ${ENG} ${ms.online ? 'LIGADO' : 'desligado'}${ms.versao ? ' v' + ms.versao : ''}${ms.app ? ' · app ' + (ms.app.versao || ms.app) : ''} · motor ${OUTRO} ${all.motores[OUTRO].online ? 'ligado' : 'desligado'}`);
check(!!ms.online === expectOn, `motor ${expectOn ? 'ligado' : 'desligado'} como esperado`);

// 2) recusa sem autorização (o Worker não confia em ninguém sem assinatura/chave)
const ts = Math.floor(Date.now() / 1000), nonce = crypto.randomBytes(12).toString('base64url');
check(await wsStatus('') === 401, 'ponte do motor sem assinatura → 401');
check(await wsStatus(`?ts=${ts}&nonce=${nonce}&sig=${'A'.repeat(43)}&v=t`) === 401, 'ponte do motor com assinatura falsa → 401');
check(await wsStatus(`?ts=${ts - 3600}&nonce=${nonce}&sig=${'A'.repeat(43)}&v=t`) === 401, 'ponte do motor com horário velho → 401');
check((await get(`/motor/${ENG}/arquivo/${crypto.randomUUID()}/1.jpg`, { method: 'PUT', body: Buffer.from([0xff, 0xd8]), headers: Object.assign({ 'Content-Type': 'image/jpeg', 'X-Motor-Assinatura': ts + '.' + 'B'.repeat(43) }, UA) })).status === 401, 'envio de imagem com assinatura falsa → 401');
check((await get(`/motor/img/${ENG}/${crypto.randomUUID()}/1.jpg`)).status === 404, 'imagem inexistente → 404 (ids são aleatórios)');
if (MY_SECRET) { // isolamento ao vivo: a credencial VÁLIDA deste motor não serve para o outro
  const t = Math.floor(Date.now() / 1000), nn = crypto.randomBytes(12).toString('base64url');
  check(await wsStatus(`?ts=${t}&nonce=${nn}&sig=${sign(MY_SECRET, ENG, t, nn)}&v=t`, OUTRO) === 401, `assinatura válida do motor ${ENG} NÃO abre o motor ${OUTRO} → 401`);
  const nn2 = crypto.randomBytes(12).toString('base64url');
  check(await wsStatus(`?ts=${t}&nonce=${nn2}&sig=${sign(MY_SECRET, OUTRO, t, nn2)}&v=t`, OUTRO) === 401, `segredo do motor ${ENG} assinando como ${OUTRO} → 401`);
  const u = crypto.randomUUID();
  const r = await get(`/motor/${OUTRO}/arquivo/${u}/1.jpg`, { method: 'PUT', body: Buffer.from([0xff, 0xd8]), headers: Object.assign({ 'Content-Type': 'image/jpeg', 'X-Motor-Assinatura': t + '.' + signFile(MY_SECRET, ENG, u, '1.jpg', t) }, UA) });
  check(r.status === 401 || r.status === 503, `upload com a assinatura válida do ${ENG} na rota do ${OUTRO} → recusado (${r.status})`);
}
for (const [m, p] of [['POST', '/instagram/publish'], ['POST', '/instagram/delete'], ['POST', '/instagram/connect'], ['GET', '/instagram/status']]) check((await get(p, { method: m, body: m === 'POST' ? '{}' : undefined })).status === 401, `${m} ${p} sem chave → 401`);
check((await get('/mcp', { method: 'POST', body: '{}', headers: Object.assign({ 'Content-Type': 'application/json' }, UA) })).status === 401, 'MCP sem chave → 401');

// 3) pelo MCP (precisa da chave)
if (!KEY) console.log('(sem WEBDIET_MCP_KEY: pulando as checagens pelo MCP)');
else {
  const st = await mcp('tools/call', { name: 'status_motor', arguments: {} }); console.log('status_motor → ' + st.result.content[0].text.split('\n')[0]);
  const ART = { titulo: 'Creatina em idosos', citacao: 'Autor et al. NEJM. 2026. doi:10.1/x', desenho: 'ensaio clínico randomizado', forca_evidencia: 8, etiqueta_capa: 'Estudo · NEJM 2026', url: 'https://doi.org/10.1/x', resumo: '120 idosos, 12 semanas, força +12%.', extraido: { n: '120', duracao: '12 semanas', resultados_com_numeros: ['força +12%'], limitacoes_declaradas: [] } };
  const SPEC = { tema: 'viviomed', layout: 'tipografico', capa: { tag: 'Estudo · NEJM 2026', headline: 'Creatina aumenta a *força* em idosos', sub: '120 idosos, 12 semanas · teste ' + crypto.randomBytes(3).toString('hex') } };
  const t0 = Date.now(); const cp = await mcp('tools/call', { name: 'create_post', arguments: { type: 'cartao', tema: 'viviomed', spec: SPEC, article: ART, auto_photo: false } }); const dt = Date.now() - t0;
  const txt = cp.result.content[0].text;
  check(!cp.result.isError && /Link do app/.test(txt), `create_post entrega o link do app (${dt} ms)`);
  if (expectOn) {
    const imgs = (cp.result.structuredContent || {}).imagens || [];
    check(imgs.length === 1 && /\/motor\/img\//.test(imgs[0].jpg || ''), 'create_post traz a arte final (URL do JPEG)');
    check(cp.result.content.some((c) => c.type === 'image' && c.mimeType === 'image/jpeg'), 'create_post traz a prévia dentro da resposta');
    const times = [];
    for (const c of CASOS) {
      const spec = JSON.parse(JSON.stringify(c.spec)); if (c.type === 'texto') spec.text += ' ' + crypto.randomBytes(2).toString('hex'); else spec.capa = Object.assign({}, spec.capa, { sub: (spec.capa.sub || '') + ' · ' + crypto.randomBytes(2).toString('hex') }); // fura o cache de propósito
      const t = Date.now(); const r = await mcp('tools/call', { name: 'render_post', arguments: { type: c.type, spec } }); const ms2 = Date.now() - t; times.push(ms2);
      const im = (r.result.structuredContent || {}).imagens || [];
      let good = !r.result.isError && im.length > 0, sizes = [];
      for (const x of im) { const b = Buffer.from(await (await get(x.jpg)).arrayBuffer()); const s = jpegSize(b); sizes.push(s ? s.w + '×' + s.h : '?'); if (!s || s.w !== 1080) good = false; if (out) fs.writeFileSync(path.join(String(out), `ponta-${c.nome}-${x.n}.jpg`), b); }
      check(good, `render_post ${c.nome}: ${im.length} JPEG(s) ${[...new Set(sizes)].join(', ')} em ${ms2} ms`);
    }
    if (CASO_OUTRO) { // post do OUTRO motor: nunca vai para este; se o outro estiver desligado, sai o link
      const r = await mcp('tools/call', { name: 'render_post', arguments: { type: CASO_OUTRO.type, spec: CASO_OUTRO.spec } }); const sc = r.result.structuredContent || {};
      check(!r.result.isError && (all.motores[OUTRO].online ? (sc.imagens || []).every((x) => x.jpg.includes('/motor/img/' + OUTRO + '/')) : sc.motor === 'offline' && /#\w+\?spec=/.test(sc.link || '')), `post de ${CASO_OUTRO.nome} vai para o motor ${OUTRO} (${all.motores[OUTRO].online ? 'ligado' : 'desligado → link'}), nunca para o ${ENG}`);
    }
    console.log(`tempo pela internet (IA→Worker→PC→Worker): mediana ${pct(times, 0.5)} ms, máx ${Math.max(...times)} ms`);
    await mcp('tools/call', { name: 'render_post', arguments: { type: 'cartao', spec: SPEC } });
    const t2 = Date.now(); const again = await mcp('tools/call', { name: 'render_post', arguments: { type: 'cartao', spec: SPEC } }); const dt2 = Date.now() - t2;
    check(!again.result.isError && (again.result.structuredContent || {}).cache === true && ((again.result.structuredContent || {}).imagens || []).length === 1, `mesmo post de novo sai do cache, sem acordar o PC (${dt2} ms)`);
  } else {
    check(/Motor de imagens desligado/.test(txt) && !((cp.result.structuredContent || {}).imagens || []).length, 'motor desligado: create_post avisa e entrega só o link (plano B)');
    const rp = await mcp('tools/call', { name: 'render_post', arguments: { type: 'cartao', spec: SPEC } });
    check(!rp.result.isError && /#cartao\?spec=/.test(rp.result.content[0].text), 'motor desligado: render_post devolve o link do app em vez de erro');
    check(dt < 8000, `plano B rápido (${dt} ms, sem esperar o prazo do motor)`);
  }
  const tl = await mcp('tools/list', {}); const names = tl.result.tools.map((t) => t.name);
  check(['create_post', 'ver_post', 'editar_post', 'instagram_status', 'instagram_feed', 'render_post', 'status_motor'].every((x) => names.includes(x)), `ferramentas antigas intactas + novas (${names.length})`);
}
console.log(`\n${pass}/${pass + fail} ok`); process.exit(fail ? 1 : 0);
