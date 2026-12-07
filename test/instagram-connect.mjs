// v1.7: conexão Instagram da VivioMed — OAuth via Worker + status.
// GET /instagram/connect redireciona para o diálogo OAuth do Facebook com
// client_id, redirect_uri, scope e um state aleatório guardado em KV (anti-CSRF).
// GET /instagram/callback troca o code por token curto e longo, acha a conta de
// negócio do Instagram pela Page e guarda o token no KV sob "instagram:viviomed".
// GET /instagram/status devolve {connected, username, ig_user_id} lendo o KV.
// Erros em pt-BR, sem expor valores de token em nenhuma resposta.
// Roda sem rede (fetch e KV mockados). node test/instagram-connect.mjs
import assert from 'node:assert';
import { handleInstagram, IG_KEY, IG_SCOPES } from '../src/instagram.js';
// v1.8: rotas do Instagram exigem a chave do MCP (Bearer)
const TEST_KEY = 'chave-de-teste-1234567890';
const AUTH = { Authorization: 'Bearer ' + TEST_KEY };

let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const SHORT = 'EAAC-TOKEN-CURTO-123456';
const LONG = 'EAAC-TOKEN-LONGO-789012';
const PAGE_TOKEN = 'EAAC-TOKEN-PAGINA-345678';

function mockKv() {
  const m = new Map();
  return {
    map: m,
    async put(k, v) { m.set(k, String(v)); },
    async get(k) { return m.has(k) ? m.get(k) : null; },
    async delete(k) { m.delete(k); },
  };
}
// Graph mockado: troca de code, token longo, /me/accounts, Page -> IG, IG -> username.
function graphFetch({ noIg = false, failExchange = false } = {}) {
  const calls = [];
  const fetchImpl = async (u) => {
    const s = String(u); calls.push(s);
    const j = (o) => ({ ok: true, status: 200, json: async () => o });
    if (s.includes('/oauth/access_token') && s.includes('grant_type=fb_exchange_token')) return j({ access_token: LONG, token_type: 'bearer', expires_in: 5184000 });
    if (s.includes('/oauth/access_token')) return failExchange ? { ok: false, status: 400, json: async () => ({ error: { message: 'Error validating verification code' } }) } : j({ access_token: SHORT, token_type: 'bearer', expires_in: 3600 });
    if (s.includes('/me/accounts')) return j({ data: [{ id: '111', name: 'VivioMed', access_token: PAGE_TOKEN }] });
    if (s.includes('/111?') && s.includes('instagram_business_account')) return j(noIg ? { id: '111' } : { instagram_business_account: { id: '999' }, id: '111' });
    if (s.includes('/999?') && s.includes('username')) return j({ username: 'viviomed', id: '999' });
    throw new Error('URL não mockada: ' + s);
  };
  return { fetchImpl, calls };
}
const req = (path, init = {}) => new Request('https://webdiet-mcp.vmartellacci.workers.dev' + path, { ...init, headers: { ...AUTH, ...(init.headers || {}) } });
const env = (kv, extra = {}) => ({ MCP_KEY: TEST_KEY, META_APP_ID: '123456789', META_APP_SECRET: 'segredo-do-app', IG_TOKENS: kv, ...extra });

// (A) connect sem App ID: página em pt-BR explicando que falta configurar, sem redirect
{
  const kv = mockKv();
  const r = await handleInstagram(req('/instagram/connect'), env(kv, { META_APP_ID: '' }));
  ok(r !== null, 'A1 connect sem App ID: rota tratada');
  ok(r.status === 200, 'A2 connect sem App ID: 200 com página explicativa');
  const t = await r.text();
  ok(/App ID|Meta App/i.test(t), 'A3 connect sem App ID: página diz que falta configurar o App ID');
  ok(!t.includes('dialog/oauth'), 'A4 connect sem App ID: sem diálogo OAuth');
}

// (B) connect com App ID: 302 para o diálogo OAuth com client_id, redirect_uri, scope e state guardado em KV
let state;
{
  const kv = mockKv();
  const r = await handleInstagram(req('/instagram/connect'), env(kv));
  ok(r.status === 302, 'B1 connect: redirect 302');
  const loc = r.headers.get('Location');
  ok(loc.startsWith('https://www.facebook.com/v21.0/dialog/oauth?'), 'B2 connect: diálogo OAuth do Facebook (www, não graph)');
  const u = new URL(loc);
  ok(u.searchParams.get('client_id') === '123456789', 'B3 connect: client_id é o App ID');
  ok(u.searchParams.get('redirect_uri') === 'https://webdiet-mcp.vmartellacci.workers.dev/instagram/callback', 'B4 connect: redirect_uri é o callback do Worker');
  ok(u.searchParams.get('scope') === IG_SCOPES, 'B5 connect: scope pede instagram_basic, instagram_content_publish, pages_read_engagement, pages_show_list');
  ok(u.searchParams.get('response_type') === 'code', 'B6 connect: response_type=code');
  state = u.searchParams.get('state');
  ok(state && state.length >= 20, 'B7 connect: state aleatório presente');
  ok(await kv.get('instagram:state:' + state) !== null, 'B8 connect: state guardado em KV (anti-CSRF)');
}

// (B2) connect com configuração do Login para Empresas: diálogo usa config_id, sem scope
{
  const kv = mockKv();
  const r = await handleInstagram(req('/instagram/connect'), env(kv, { META_CONFIG_ID: '2414311075971781' }));
  ok(r.status === 302, 'B9 connect com config: redirect 302');
  const u = new URL(r.headers.get('Location'));
  ok(u.searchParams.get('config_id') === '2414311075971781', 'B10 connect com config: config_id presente');
  ok(u.searchParams.get('scope') === null, 'B11 connect com config: sem scope (permissões vêm da configuração)');
  ok(u.searchParams.get('override_default_response_type') === 'true', 'B12 connect com config: override_default_response_type=true');
  ok(u.searchParams.get('redirect_uri') === 'https://webdiet-mcp.vmartellacci.workers.dev/instagram/callback', 'B13 connect com config: redirect_uri é o callback do Worker');
}

// (C) callback com state válido: troca os tokens, acha a conta e guarda no KV; página de sucesso em pt-BR com o @
{
  const kv = mockKv();
  await kv.put('instagram:state:' + state, '1');
  const { fetchImpl, calls } = graphFetch();
  const r = await handleInstagram(req('/instagram/callback?code=CODIGO&state=' + state), env(kv), fetchImpl);
  ok(r.status === 200, 'C1 callback: 200');
  const t = await r.text();
  ok(/conectado/i.test(t) && t.includes('@viviomed'), 'C2 callback: sucesso em pt-BR com o @ da conta');
  ok(!t.includes(SHORT) && !t.includes(LONG) && !t.includes(PAGE_TOKEN), 'C3 callback: página de sucesso não expõe nenhum token');
  const saved = JSON.parse(await kv.get(IG_KEY));
  ok(saved && saved.ig_user_id === '999', 'C4 callback: ig_user_id guardado no KV');
  ok(saved.username === 'viviomed', 'C5 callback: username guardado no KV');
  ok(saved.page_id === '111', 'C6 callback: page_id guardado no KV');
  ok(saved.token === LONG, 'C7 callback: token LONGO guardado no KV (o curto não serve para publicar)');
  ok(typeof saved.obtained_at === 'number', 'C8 callback: obtained_at guardado');
  ok(calls.some((c) => c.includes('fb_exchange_token')), 'C9 callback: trocou o token curto pelo longo');
  ok(calls.some((c) => c.includes('/me/accounts')), 'C10 callback: buscou as Pages');
  ok(calls.some((c) => c.includes('instagram_business_account')), 'C11 callback: buscou a conta de Instagram da Page');
  ok(await kv.get('instagram:state:' + state) === null, 'C12 callback: state consumido (não reutilizável)');
}

// (D) status reflete o KV: conectado e não conectado
{
  const kv = mockKv();
  let r = await handleInstagram(req('/instagram/status'), env(kv));
  let j = await r.json();
  ok(j.connected === false, 'D1 status sem token: connected false');
  ok(r.headers.get('Access-Control-Allow-Origin') === 'https://vmartellacci.github.io', 'D2 status: CORS só do app oficial (v1.8)');
  await kv.put(IG_KEY, JSON.stringify({ ig_user_id: '999', username: 'viviomed', page_id: '111', token: LONG, obtained_at: 1 }));
  const perms = async () => ({ ok: true, status: 200, json: async () => ({ data: [] }) });
  r = await handleInstagram(req('/instagram/status'), env(kv), perms);
  j = await r.json();
  ok(j.connected === true && j.username === 'viviomed' && j.ig_user_id === '999', 'D3 status com token: connected true com username e ig_user_id');
  ok(!JSON.stringify(j).includes(LONG), 'D4 status: nunca devolve o token');
}

// (E) state inválido ou ausente: página de erro em pt-BR, sem trocar token
{
  const kv = mockKv();
  const { fetchImpl, calls } = graphFetch();
  let r = await handleInstagram(req('/instagram/callback?code=CODIGO&state=inexistente'), env(kv), fetchImpl);
  ok(r.status === 400, 'E1 state inválido: 400');
  let t = await r.text();
  ok(/não (foi )?possível|inválido|expirou/i.test(t), 'E2 state inválido: erro em pt-BR');
  ok(calls.length === 0, 'E3 state inválido: nenhuma chamada ao Graph');
  ok(await kv.get(IG_KEY) === null, 'E4 state inválido: nada guardado no KV');
  r = await handleInstagram(req('/instagram/callback?code=CODIGO'), env(kv), fetchImpl);
  ok(r.status === 400, 'E5 state ausente: 400');
}

// (F) erro do Graph na troca do code: página de erro em pt-BR, sem vazar token, nada guardado
{
  const kv = mockKv();
  await kv.put('instagram:state:' + state, '1');
  const { fetchImpl } = graphFetch({ failExchange: true });
  const r = await handleInstagram(req('/instagram/callback?code=CODIGO&state=' + state), env(kv), fetchImpl);
  ok(r.status === 502, 'F1 erro do Graph: 502');
  const t = await r.text();
  ok(/não (foi )?possível|falhou/i.test(t), 'F2 erro do Graph: erro em pt-BR');
  ok(!t.includes(SHORT) && !t.includes(LONG), 'F3 erro do Graph: sem vazar token');
  ok(t.includes('Error validating verification code'), 'F5 erro do Graph: detalhe do erro aparece na página (diagnóstico)');
  ok(await kv.get(IG_KEY) === null, 'F4 erro do Graph: nada guardado no KV');
}

// (G) nenhuma Page com conta de Instagram ligada: erro em pt-BR explicando o que falta
{
  const kv = mockKv();
  await kv.put('instagram:state:' + state, '1');
  const { fetchImpl } = graphFetch({ noIg: true });
  const r = await handleInstagram(req('/instagram/callback?code=CODIGO&state=' + state), env(kv), fetchImpl);
  ok(r.status === 200, 'G1 sem IG na Page: 200 com página de erro');
  const t = await r.text();
  ok(/Página do Facebook/i.test(t), 'G2 sem IG na Page: explica que é preciso ligar a conta a uma Página do Facebook');
  ok(t.includes('Páginas encontradas nessa conta: VivioMed'), 'G4 sem IG na Page: lista as Páginas encontradas (diagnóstico)');
  ok(await kv.get(IG_KEY) === null, 'G3 sem IG na Page: nada guardado no KV');
}

// (H) rota fora de /instagram/*: não é tratada aqui (o Worker segue para o MCP)
{
  const kv = mockKv();
  ok(await handleInstagram(req('/mcp'), env(kv)) === null, 'H1 /mcp: fora do escopo, devolve null');
  ok(await handleInstagram(req('/'), env(kv)) === null, 'H2 /: fora do escopo, devolve null');
  const r = await handleInstagram(req('/instagram/outra'), env(kv));
  ok(r !== null && r.status === 404, 'H3 /instagram/outra: 404');
}

console.log(`instagram-connect tests OK (${n} checks)`);
