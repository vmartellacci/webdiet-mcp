// Rotas dos motores no Worker + cliente usado pelas ferramentas MCP. <motor> = viviomed | pessoal.
//  GET  /motor/<motor>/v1                       WebSocket do PC (autenticado no DO daquele motor por HMAC)
//  PUT  /motor/<motor>/arquivo/<uuid>/<n>.<ext> imagem/vídeo final enviado pelo PC (HMAC por arquivo, segredo do motor) → KV, 7 dias
//  GET  /motor/img/<motor>/<uuid>/<n>.<ext>     arquivo público (uuid aleatório de 122 bits; expira em 7 dias)
//  GET  /motor/status                           ligado/desligado de cada motor (sem nada sensível)
import { motorStub } from './motor-do.js';
import { ENGINES, ENGINE_IDS, isEngine, engineSecret, engineFor, fileMessage, hmac, safeEq } from './motor-engines.js';

export const IMG_TTL = 7 * 24 * 3600;
const MAX_BYTES = 24 * 1024 * 1024; // limite de valor do KV é 25 MiB (Reels de até ~30 s cabem com folga)
const STATUS_TTL_MS = 10000;
const statusCache = new Map(); // motor → { at, val }
const EXT_CT = { jpg: 'image/jpeg', png: 'image/png', mp4: 'video/mp4' };
const json = (o, status = 200, h = {}) => new Response(JSON.stringify(o), { status, headers: Object.assign({ 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' }, h) });
const kvKey = (eng, uuid, name) => `motor:${eng}:${uuid}/${name}`;

export async function handleMotor(request, env) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith('/motor/')) return null;
  let m = url.pathname.match(/^\/motor\/([a-z]+)\/v1$/);
  if (m) {
    if (!isEngine(m[1])) return json({ erro: 'motor desconhecido' }, 404);
    const stub = motorStub(env, m[1]); if (!stub) return json({ erro: 'motor não configurado' }, 503);
    const fwd = new Request('https://motor/ws' + url.search, request);
    const h = new Headers(fwd.headers); h.set('x-motor-id', m[1]); // o nome do motor vem da rota, não do cliente
    return stub.fetch(new Request(fwd, { headers: h }));
  }
  m = url.pathname.match(/^\/motor\/([a-z]+)\/arquivo\/([0-9a-f-]{36})\/(\d{1,3}\.(?:jpg|png|mp4))$/);
  if (m && request.method === 'PUT') {
    const [, eng, uuid, name] = m;
    if (!isEngine(eng)) return json({ erro: 'motor desconhecido' }, 404);
    const secret = engineSecret(env, eng);
    if (!secret || !env.SPECS) return json({ erro: 'motor não configurado' }, 503);
    const [ts, sig] = String(request.headers.get('x-motor-assinatura') || '').split('.');
    const now = Math.floor(Date.now() / 1000);
    if (!/^\d+$/.test(ts || '') || Math.abs(now - +ts) > 300) return json({ erro: 'assinatura vencida' }, 401);
    if (!safeEq(sig, await hmac(secret, fileMessage(eng, uuid, name, ts)))) return json({ erro: 'assinatura inválida' }, 401);
    const len = +(request.headers.get('content-length') || 0);
    if (!len || len > MAX_BYTES) return json({ erro: 'tamanho inválido' }, 413);
    const ct = EXT_CT[name.split('.').pop()];
    await env.SPECS.put(kvKey(eng, uuid, name), request.body, { expirationTtl: IMG_TTL, metadata: { ct } });
    return json({ ok: true });
  }
  m = url.pathname.match(/^\/motor\/img\/([a-z]+)\/([0-9a-f-]{36})\/(\d{1,3}\.(?:jpg|png|mp4))$/);
  if (m && (request.method === 'GET' || request.method === 'HEAD')) {
    const [, eng, uuid, name] = m;
    if (!isEngine(eng)) return json({ erro: 'motor desconhecido' }, 404);
    const r = env.SPECS ? await env.SPECS.getWithMetadata(kvKey(eng, uuid, name), 'stream') : null;
    if (!r || !r.value) return json({ erro: 'arquivo não encontrado ou expirado (7 dias)' }, 404);
    const file = (eng === 'viviomed' ? 'viviomed-' : 'post-') + uuid.slice(0, 8) + '-' + name;
    return new Response(request.method === 'HEAD' ? null : r.value, { headers: { 'Content-Type': (r.metadata && r.metadata.ct) || EXT_CT[name.split('.').pop()], 'Cache-Control': 'public, max-age=604800, immutable', 'Access-Control-Allow-Origin': '*', 'Content-Disposition': 'inline; filename="' + file + '"', 'X-Content-Type-Options': 'nosniff', 'Accept-Ranges': 'none' } });
  }
  if (url.pathname === '/motor/status' && request.method === 'GET') {
    const all = await allStatus(env);
    const pub = (s) => ({ online: !!s.online, versao: s.versao || null, app: s.app || null, formatos: s.formatos || null, desde: s.desde || null });
    // "online" no topo = motor VivioMed (é o que a tela Conectar do app mostra)
    return json(Object.assign({ online: !!all.viviomed.online, versao: all.viviomed.versao || null, app: all.viviomed.app || null }, { motores: Object.fromEntries(ENGINE_IDS.map((id) => [id, pub(all[id])])) }));
  }
  return json({ erro: 'rota do motor não encontrada' }, 404);
}

/** Status de um motor (cache de 10 s por instância; consulta ao DO com prazo curto). */
export async function motorStatus(env, id, { fresh = false } = {}) {
  const stub = motorStub(env, id); if (!stub) return { online: false, configurado: false, motor: id };
  if (!engineSecret(env, id)) return { online: false, configurado: false, motor: id };
  const c = statusCache.get(id);
  if (!fresh && c && Date.now() - c.at < STATUS_TTL_MS) return c.val;
  let val = { online: false, motor: id };
  try {
    const r = await Promise.race([stub.fetch('https://motor/status'), new Promise((_, rej) => setTimeout(() => rej(new Error('prazo')), 1500))]);
    const j = await r.json(); const mo = j.motor || {};
    val = { motor: id, online: !!j.online, versao: mo.versao || j.versao, app: mo.app ? { versao: mo.app.versao, copia: mo.app.copia, commit: mo.app.commit } : null, temaProtegido: !!mo.temaProtegido, temas: mo.temas || null, formatos: mo.formatos || null, pronto: !!mo.pronto, desde: j.desde, navegador: mo.navegador };
  } catch (e) { val = { online: false, motor: id, erro: e.message }; }
  statusCache.set(id, { at: Date.now(), val });
  return val;
}
export async function allStatus(env) { const out = {}; await Promise.all(ENGINE_IDS.map(async (id) => { out[id] = await motorStatus(env, id); })); return out; }

async function sha256hex(s) { const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join(''); }

/**
 * Cliente dos motores para as ferramentas MCP: escolhe o motor pelo tema do post e cai para o link
 * de forma independente (um motor desligado não afeta o outro).
 * render(type, spec, o) → { ok:true, motor, id, imagens:[{ n, width, height, info, jpg, png, mp4 }], previews, tempos, app, avisos, cache } | { ok:false, motor, code, message }
 */
export function motorClient(env, origin) {
  const base = origin.replace(/\/$/, '');
  return {
    available: !!env.MOTOR,
    engineFor,
    /** status(type, spec) → status do motor que desenharia esse post; status() → o do VivioMed */
    status: (type, spec) => motorStatus(env, type || spec ? engineFor(type, spec) : 'viviomed'),
    statusAll: () => allStatus(env),
    async render(type, spec, o = {}) {
      const eng = engineFor(type, spec), nome = ENGINES[eng].nome;
      const stub = motorStub(env, eng);
      if (!stub) return { ok: false, motor: eng, code: 'offline', message: nome + ' não configurado' };
      const st = await motorStatus(env, eng);
      if (!st.online) return { ok: false, motor: eng, code: 'offline', message: `o ${nome} (PC do Victor) está desligado` };
      const formats = (o.formats && o.formats.length ? o.formats : ['jpg']).slice().sort();
      const cacheKey = `motor:cache:${eng}:` + (await sha256hex(JSON.stringify({ type, spec, formats, app: st.app && st.app.copia, v: st.versao, pw: o.previewWidth || 0, mp: o.maxPreviews ?? -1 })));
      if (env.SPECS && o.cache !== false) { const hit = await env.SPECS.get(cacheKey); if (hit) { try { return Object.assign(JSON.parse(hit), { cache: true }); } catch (e) {} } }
      const id = crypto.randomUUID();
      let j;
      try {
        const r = await stub.fetch('https://motor/render', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, timeoutMs: o.timeoutMs || (type === 'reels' ? 85000 : 45000), pedido: { type, spec, formats, preview_width: o.previewWidth, max_previews: o.maxPreviews, check_fit: o.checkFit !== false } }) });
        j = await r.json();
      } catch (e) { return { ok: false, motor: eng, code: 'offline', message: nome + ' não respondeu: ' + e.message }; }
      if (!j.ok) { if (j.erro && j.erro.code === 'offline') statusCache.delete(eng); return { ok: false, motor: eng, code: (j.erro && j.erro.code) || 'falha', message: (j.erro && j.erro.message) || 'falhou' }; }
      const R = j.resultado, dir = `${base}/motor/img/${eng}/${id}/`;
      const out = { ok: true, motor: eng, id, tema: R.tema, app: R.app, avisos: R.avisos || [], tempos: R.tempos || {}, expira_em: new Date(Date.now() + IMG_TTL * 1000).toISOString(),
        imagens: R.slides.map((s) => ({ n: s.n, width: s.width, height: s.height, info: s.info || {}, jpg: s.jpg ? dir + s.jpg : null, png: s.png ? dir + s.png : null, mp4: s.mp4 ? dir + s.mp4 : null })),
        previews: R.slides.filter((s) => s.preview).map((s) => ({ n: s.n, data: s.preview })) };
      if (env.SPECS && o.cache !== false) { try { await env.SPECS.put(cacheKey, JSON.stringify(out), { expirationTtl: IMG_TTL - 3600 }); } catch (e) {} }
      return out;
    },
  };
}
