// v1.8 (segurança, 2ª passada): apagar só post confirmado da conta ligada; limite de publicar/apagar;
// renovação do token + aviso no status; specUrl só de hosts permitidos. node test/instagram-seguranca.mjs
import assert from 'node:assert';
import { handleInstagram, IG_KEY, igRateLimit, IG_LIMITS, refreshInstagramToken, tokenHealth } from '../src/instagram.js';
import { specUrlAllowed, parsePostLink } from '../src/server.js';

let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const KEY = 'chave-de-teste-1234567890', BASE = 'https://webdiet-mcp.vmartellacci.workers.dev', AUTH = { Authorization: 'Bearer ' + KEY };
function mockKv() { const m = new Map(); return { map: m, async put(k, v) { m.set(k, String(v)); }, async get(k) { return m.has(k) ? m.get(k) : null; }, async delete(k) { m.delete(k); } }; }
const env = (kv, x = {}) => ({ MCP_KEY: KEY, META_APP_ID: '123', META_APP_SECRET: 's', IG_TOKENS: kv, ...x });
const REC = { ig_user_id: '999', username: 'vivio.med', page_id: '111', token: 'EAAC-LONGO', obtained_at: 1 };
const ALL = ['instagram_basic', 'instagram_content_publish', 'instagram_manage_contents', 'pages_read_engagement', 'pages_show_list'];
const jj = (o, st = 200) => ({ ok: st < 400, status: st, json: async () => o });
function graph(ownerResp) {
  const calls = [];
  return { calls, f: async (u, o = {}) => { const s = String(u); calls.push([(o.method || 'GET'), s]);
    if (s.includes('/me/permissions')) return jj({ data: ALL.map((p) => ({ permission: p, status: 'granted' })) });
    if ((o.method || 'GET') === 'DELETE') return jj({ success: true });
    if (s.includes('/12345?')) return jj(ownerResp);
    throw new Error('não mockado ' + s); } };
}
const del = (kv, g) => handleInstagram(new Request(BASE + '/instagram/delete', { method: 'POST', headers: { ...AUTH, 'Content-Type': 'application/json' }, body: '{"media_id":"12345"}' }), env(kv), g.f);
// (A) apagar: dono desconhecido → 403 sem DELETE
for (const [label, resp, expect] of [['sem owner nem username', { id: '12345' }, 403], ['owner de outra conta', { owner: { id: '555' }, id: '12345' }, 403], ['username de outra conta', { username: 'outra', id: '12345' }, 403], ['owner certo', { owner: { id: '999' }, id: '12345' }, 200], ['username certo (sem owner)', { username: 'Vivio.Med', id: '12345' }, 200]]) {
  const kv = mockKv(); await kv.put(IG_KEY, JSON.stringify(REC)); const g = graph(resp);
  const r = await del(kv, g); const didDelete = g.calls.some((c) => c[0] === 'DELETE');
  ok(r.status === expect, `A apagar (${label}) → ${expect} (veio ${r.status})`);
  ok(didDelete === (expect === 200), `A apagar (${label}): ${expect === 200 ? 'apagou' : 'NÃO chamou DELETE'}`);
}
// (B) limite por hora
{ const kv = mockKv(); const t0 = Date.UTC(2026, 11, 7, 12, 0, 0);
  for (let i = 0; i < IG_LIMITS.publish.max; i++) ok((await igRateLimit(kv, 'publish', t0)).ok, 'B publish ' + (i + 1) + ' dentro do limite');
  const r = await igRateLimit(kv, 'publish', t0); ok(!r.ok && r.retry > 0, 'B publish acima do limite: recusado com tempo de espera');
  ok((await igRateLimit(kv, 'publish', t0 + 3600e3)).ok, 'B na hora seguinte libera');
  const kv2 = mockKv(); await kv2.put(IG_KEY, JSON.stringify(REC));
  for (let i = 0; i < IG_LIMITS.delete.max; i++) await igRateLimit(kv2, 'delete');
  const r2 = await del(kv2, graph({ owner: { id: '999' } })); ok(r2.status === 429, 'B delete acima do limite → 429'); }
// (C) renovação do token + aviso
{ const kv = mockKv(); await kv.put(IG_KEY, JSON.stringify(REC)); const now = Date.UTC(2026, 11, 7);
  const f = async (u) => { const s = String(u);
    if (s.includes('fb_exchange_token=EAAC-LONGO')) return jj({ access_token: 'EAAC-NOVO', expires_in: 5184000 });
    if (s.includes('/debug_token')) return jj({ data: { is_valid: true, expires_at: Math.floor(now / 1000) + 59 * 86400 } });
    throw new Error('x'); };
  const r = await refreshInstagramToken(env(kv), f, now); const rec = JSON.parse(await kv.get(IG_KEY));
  ok(r.ok && r.refreshed && rec.token === 'EAAC-NOVO', 'C renovação troca pelo token novo');
  ok(rec.ig_user_id === '999' && rec.username === 'vivio.med', 'C renovação mantém a conta');
  ok(tokenHealth(rec, now).days_left === 59 && !tokenHealth(rec, now).warning, 'C 59 dias: sem aviso');
  ok(/vence em 5 dia/.test(tokenHealth({ expires_at: now + 5.5 * 86400e3 }, now).warning), 'C 5 dias: aviso');
  ok(/venceu/.test(tokenHealth({ expires_at: now - 1 }, now).warning), 'C vencido: aviso de reconectar');
  const kv3 = mockKv(); await kv3.put(IG_KEY, JSON.stringify(REC));
  const r3 = await refreshInstagramToken(env(kv3), async () => { throw new Error('rede'); }, now);
  ok(r3.ok && !r3.refreshed && JSON.parse(await kv3.get(IG_KEY)).token === 'EAAC-LONGO', 'C falha de rede: não apaga a conexão');
  // status mostra o aviso
  await kv.put(IG_KEY, JSON.stringify({ ...rec, expires_at: Date.now() + 3 * 86400e3 }));
  const st = await (await handleInstagram(new Request(BASE + '/instagram/status', { headers: AUTH }), env(kv), async () => jj({ data: [] }))).json();
  ok(st.token_days_left <= 3 && /Reconectar/.test(st.token_warning), 'C status traz token_days_left e token_warning'); }
// (D) specUrl só de hosts permitidos
ok(specUrlAllowed('https://webdiet-mcp.vmartellacci.workers.dev/s/abcdef12.json').ok, 'D link curto do Worker ok');
ok(specUrlAllowed('https://vmartellacci.github.io/texto-no-traco/x.json').ok, 'D GitHub Pages do app ok');
ok(specUrlAllowed('https://gist.githubusercontent.com/vmartellacci/abc/raw/spec.json').ok, 'D gist do Victor ok');
for (const bad of ['http://vmartellacci.github.io/texto-no-traco/x.json', 'https://evil.example/s/abcdef12.json', 'https://169.254.169.254/latest', 'https://gist.githubusercontent.com/outra/abc/raw/x.json', 'https://webdiet-mcp.vmartellacci.workers.dev/instagram/feed', 'https://u:p@vmartellacci.github.io/texto-no-traco/x.json'])
  ok(!specUrlAllowed(bad).ok, 'D recusa ' + bad);
{ let err = null; try { await parsePostLink('https://vmartellacci.github.io/texto-no-traco/#carrossel?specUrl=' + encodeURIComponent('https://evil.example/x.json')); } catch (e) { err = e; }
  ok(err && /não permitido/.test(err.message), 'D ver_post/editar_post recusam specUrl de fora');
  const store = { get: async (id) => (id === 'abcdef12' ? JSON.stringify({ capa: { headline: 'Oi' } }) : null) };
  const r = await parsePostLink('https://vmartellacci.github.io/texto-no-traco/#cartao?specUrl=' + encodeURIComponent(BASE + '/s/abcdef12.json'), null, { store });
  ok(r.type === 'cartao' && r.spec.capa.headline === 'Oi', 'D link curto do Worker lido direto do KV (sem self-fetch)'); }
console.log(`instagram-seguranca tests OK (${n} checks)`);
