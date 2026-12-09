// v1.8 (segurança): /instagram/* exige a chave do MCP (Authorization: Bearer).
// Sem chave ou com chave errada: publish, delete, comment, status e feed → 401, sem tocar no KV nem no Graph.
// Públicas: /instagram/connect e /instagram/callback (fluxo OAuth; quem protege é o
// state aleatório em KV com TTL, de uso único) e /instagram/media/<id>.
// CORS só do app oficial. Sem MCP_KEY no servidor: falha FECHADO. node test/instagram-auth.mjs
import assert from 'node:assert';
import { handleInstagram, IG_KEY, IG_ALLOWED_ORIGIN } from '../src/instagram.js';
import worker from '../worker/index.js';

let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const KEY = 'chave-de-teste-1234567890';
const BASE = 'https://webdiet-mcp.vmartellacci.workers.dev';
function mockKv() { const m = new Map(); return { map: m, async put(k, v) { m.set(k, v); }, async get(k) { return m.has(k) ? m.get(k) : null; }, async getWithMetadata(k) { return { value: m.has(k) ? new Uint8Array([1]).buffer : null, metadata: { contentType: 'image/jpeg' } }; }, async delete(k) { m.delete(k); } }; }
const REC = JSON.stringify({ ig_user_id: '999', username: 'viviomed', page_id: '111', token: 'EAAC-LONGO', obtained_at: 1 });
const env = (kv, extra = {}) => ({ MCP_KEY: KEY, META_APP_ID: '123', META_APP_SECRET: 's', META_CONFIG_ID: '456', IG_TOKENS: kv, ...extra });
let graphCalls = 0; const graph = async () => { graphCalls++; return { ok: true, status: 200, json: async () => ({ data: [] }) }; };
const fd = () => { const f = new FormData(); f.append('images', new File([new Uint8Array([1, 2])], 'a.jpg', { type: 'image/jpeg' })); f.append('caption', 'x'); return f; };
const routes = [
  ['POST', '/instagram/publish', () => fd()],
  ['POST', '/instagram/delete', () => JSON.stringify({ media_id: '123' })],
  ['POST', '/instagram/comment', () => JSON.stringify({ media_id: '123', texto: 'oi' })],
  ['GET', '/instagram/status', () => null],
  ['GET', '/instagram/feed', () => null],
];
for (const [label, headers] of [['sem chave', {}], ['chave errada', { Authorization: 'Bearer ' + KEY.slice(0, -1) + 'X' }], ['chave noutro formato', { Authorization: KEY }]]) {
  for (const [method, path, body] of routes) {
    const kv = mockKv(); await kv.put(IG_KEY, REC); const before = kv.map.size; graphCalls = 0;
    const r = await handleInstagram(new Request(BASE + path, { method, headers, body: body() }), env(kv), graph, async () => {});
    ok(r.status === 401, `${label}: ${method} ${path} → 401 (veio ${r.status})`);
    ok(kv.map.size === before && kv.map.get(IG_KEY) === REC, `${label}: ${method} ${path} não mexe no KV`);
    ok(graphCalls === 0, `${label}: ${method} ${path} não chama o Graph`);
    const t = await r.text(); ok(!t.includes('EAAC'), `${label}: ${path} não vaza token`);
  }
}
// servidor sem MCP_KEY: falha fechado
{ const kv = mockKv(); const r = await handleInstagram(new Request(BASE + '/instagram/publish', { method: 'POST', headers: { Authorization: 'Bearer qualquer-coisa-1234' }, body: fd() }), env(kv, { MCP_KEY: '' }), graph);
  ok(r.status === 401, 'servidor sem MCP_KEY: publish recusado (falha fechado)'); }
// com a chave: connect POST devolve a URL do diálogo e guarda o state
{ const kv = mockKv(); const r = await handleInstagram(new Request(BASE + '/instagram/connect', { method: 'POST', headers: { Authorization: 'Bearer ' + KEY } }), env(kv), graph);
  ok(r.status === 200, 'com chave: POST connect 200'); const j = await r.json();
  ok(/^https:\/\/www\.facebook\.com\/v21\.0\/dialog\/oauth\?/.test(j.url), 'com chave: devolve a URL do diálogo OAuth');
  const st = new URL(j.url).searchParams.get('state'); ok(st && (await kv.get('instagram:state:' + st)) !== null, 'com chave: state anti-CSRF guardado');
  ok(r.headers.get('Access-Control-Allow-Origin') === IG_ALLOWED_ORIGIN, 'CORS: só https://vmartellacci.github.io'); }
// connect sem chave: público (link de reconectar não carrega a chave) — 302 pro diálogo, state em KV
{ const kv = mockKv(); graphCalls = 0;
  const r = await handleInstagram(new Request(BASE + '/instagram/connect'), env(kv), graph);
  ok(r.status === 302, 'sem chave: GET connect → 302 (veio ' + r.status + ')');
  const loc = r.headers.get('Location') || '';
  ok(loc.startsWith('https://www.facebook.com/v21.0/dialog/oauth?'), 'sem chave: connect redireciona pro diálogo OAuth');
  const st = new URL(loc).searchParams.get('state');
  ok(st && (await kv.get('instagram:state:' + st)) !== null, 'sem chave: state anti-CSRF guardado em KV');
  ok(graphCalls === 0, 'sem chave: connect não chama o Graph'); }
// callback sem chave: não é 401 por falta de chave; state forjado → 400, conta intacta
{ const kv = mockKv(); await kv.put(IG_KEY, REC); graphCalls = 0;
  const r = await handleInstagram(new Request(BASE + '/instagram/callback?code=X&state=forjado'), env(kv), graph);
  ok(r.status !== 401, 'callback sem chave: não recusa por falta de chave');
  ok(r.status === 400 && kv.map.get(IG_KEY) === REC && graphCalls === 0, 'callback com state forjado: 400, conta ligada intacta'); }
// mídia pública (o Graph precisa ler)
{ const kv = mockKv(); await kv.put('instagram:media:abc', 'x');
  const r = await handleInstagram(new Request(BASE + '/instagram/media/abc'), env(kv), graph); ok(r.status === 200, 'mídia do publish segue pública'); }
// preflight pelo Worker inteiro: CORS restrito em /instagram, aberto no /mcp
{ const r = await worker.fetch(new Request(BASE + '/instagram/publish', { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } }), env(mockKv()));
  ok(r.status === 204 && r.headers.get('Access-Control-Allow-Origin') === IG_ALLOWED_ORIGIN, 'preflight /instagram: origem fixa do app');
  ok(/Authorization/.test(r.headers.get('Access-Control-Allow-Headers') || ''), 'preflight /instagram: aceita Authorization');
  const w = await worker.fetch(new Request(BASE + '/instagram/delete', { method: 'POST', body: '{"media_id":"1"}' }), env(mockKv()));
  ok(w.status === 401, 'Worker inteiro: delete sem chave → 401'); }
console.log(`instagram-auth tests OK (${n} checks)`);
