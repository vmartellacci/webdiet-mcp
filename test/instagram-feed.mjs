// v1.7: aba Instagram — GET /instagram/feed devolve o perfil e os últimos posts.
// GET /{ig_user_id}?fields=username,name,biography,profile_picture_url,
// followers_count,media_count e GET /{ig_user_id}/media?fields=id,media_type,
// caption,thumbnail_url,media_url,permalink,timestamp&limit=12, com o token
// guardado. Sem token, connected:false. /instagram/status confere no Graph
// se o token pode publicar (can_publish) — detalhe em instagram-permissions.mjs.
// Erros em pt-BR, sem expor o token.
// Roda sem rede (fetch e KV mockados). node test/instagram-feed.mjs
import assert from 'node:assert';
import { handleInstagram, IG_KEY } from '../src/instagram.js';
// v1.8: rotas do Instagram exigem a chave do MCP (Bearer)
const TEST_KEY = 'chave-de-teste-1234567890';
const AUTH = { Authorization: 'Bearer ' + TEST_KEY };

let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const LONG = 'EAAC-TOKEN-LONGO-789012';
const IG = '999';

function mockKv() {
  const m = new Map();
  return { map: m, async put(k, v) { m.set(k, String(v)); }, async get(k) { return m.has(k) ? m.get(k) : null; }, async delete(k) { m.delete(k); } };
}
const tokenRec = () => JSON.stringify({ ig_user_id: IG, username: 'viviomed', page_id: '111', token: LONG, obtained_at: 1 });

function graphFetch({ failProfile = false } = {}) {
  const calls = [];
  const fetchImpl = async (u) => {
    const s = String(u); calls.push(s);
    const j = (o, status = 200) => ({ ok: status < 400, status, json: async () => o });
    if (failProfile && s.includes('/' + IG + '?')) return j({ error: { message: 'Invalid OAuth access token' } }, 400);
    if (s.includes('/' + IG + '/media')) return j({ data: [
      { id: 'M1', media_type: 'IMAGE', caption: 'Primeiro post', media_url: 'https://exemplo.com/m1.jpg', permalink: 'https://www.instagram.com/p/M1/', timestamp: '2026-12-06T10:00:00+0000' },
      { id: 'M2', media_type: 'CAROUSEL_ALBUM', caption: 'Segundo post', thumbnail_url: 'https://exemplo.com/m2-thumb.jpg', media_url: 'https://exemplo.com/m2.jpg', permalink: 'https://www.instagram.com/p/M2/', timestamp: '2026-12-05T10:00:00+0000' },
    ] });
    if (s.includes('/' + IG + '?')) return j({ username: 'viviomed', name: 'VivioMed', biography: 'Nutrição com ciência.', profile_picture_url: 'https://exemplo.com/avatar.jpg', followers_count: 1234, media_count: 56, id: IG });
    throw new Error('URL não mockada: ' + s);
  };
  return { fetchImpl, calls };
}
const req = (path, init = {}) => new Request('https://webdiet-mcp.vmartellacci.workers.dev' + path, { ...init, headers: { ...AUTH, ...(init.headers || {}) } });
const env = (kv, extra = {}) => ({ MCP_KEY: TEST_KEY, META_APP_ID: '123456789', META_APP_SECRET: 'segredo-do-app', IG_TOKENS: kv, ...extra });

// (A) conectado: perfil + últimos posts, sem expor o token
{
  const kv = mockKv();
  await kv.put(IG_KEY, tokenRec());
  const { fetchImpl, calls } = graphFetch();
  const r = await handleInstagram(req('/instagram/feed'), env(kv), fetchImpl);
  ok(r.status === 200, 'A1 feed: 200');
  const j = await r.json();
  ok(j.connected === true, 'A2 feed: connected true');
  ok(j.profile.username === 'viviomed' && j.profile.name === 'VivioMed', 'A3 feed: username e nome');
  ok(j.profile.biography === 'Nutrição com ciência.', 'A4 feed: bio');
  ok(j.profile.profile_picture_url === 'https://exemplo.com/avatar.jpg', 'A5 feed: foto de perfil');
  ok(j.profile.followers_count === 1234 && j.profile.media_count === 56, 'A6 feed: seguidores e contagem de posts');
  ok(Array.isArray(j.media) && j.media.length === 2, 'A7 feed: 2 posts');
  ok(j.media[0].id === 'M1' && j.media[0].media_type === 'IMAGE' && j.media[0].permalink === 'https://www.instagram.com/p/M1/', 'A8 feed: primeiro post com id, tipo e link');
  ok(j.media[1].thumbnail_url === 'https://exemplo.com/m2-thumb.jpg', 'A9 feed: segundo post com thumbnail');
  ok(!JSON.stringify(j).includes(LONG), 'A10 feed: resposta não expõe o token');
  ok(calls.some((c) => c.includes('/' + IG + '?') && c.includes('followers_count')), 'A11 feed: buscou o perfil com seguidores');
  ok(calls.some((c) => c.includes('/' + IG + '/media') && c.includes('limit=12')), 'A12 feed: buscou os últimos 12 posts');
}

// (B) sem token: connected:false, nenhuma chamada ao Graph
{
  const kv = mockKv();
  const { fetchImpl, calls } = graphFetch();
  const r = await handleInstagram(req('/instagram/feed'), env(kv), fetchImpl);
  ok(r.status === 200, 'B1 sem token: 200');
  const j = await r.json();
  ok(j.connected === false, 'B2 sem token: connected false');
  ok(!j.profile && !j.media, 'B3 sem token: sem perfil nem posts');
  ok(calls.length === 0, 'B4 sem token: nenhuma chamada ao Graph');
}

// (C) erro do Graph: erro em pt-BR, sem vazar token
{
  const kv = mockKv();
  await kv.put(IG_KEY, tokenRec());
  const { fetchImpl } = graphFetch({ failProfile: true });
  const r = await handleInstagram(req('/instagram/feed'), env(kv), fetchImpl);
  ok(r.status === 502, 'C1 erro do Graph: 502');
  const j = await r.json();
  ok(/não consegui carregar o Instagram/i.test(j.error || ''), 'C2 erro do Graph: erro em pt-BR');
  ok(!JSON.stringify(j).includes(LONG), 'C3 erro do Graph: sem vazar token');
}

// (D) /instagram/status: connected pelo KV + can_publish conferido no Graph
{
  const kv = mockKv();
  await kv.put(IG_KEY, tokenRec());
  const calls = [];
  const fetchImpl = async (u) => { calls.push(String(u)); return { ok: true, status: 200, json: async () => ({ data: [{ permission: 'instagram_content_publish', status: 'granted' }] }) }; };
  const r = await handleInstagram(req('/instagram/status'), env(kv), fetchImpl);
  const j = await r.json();
  ok(j.connected === true && j.username === 'viviomed', 'D1 status: connected com username');
  ok(j.can_publish === true, 'D2 status: can_publish true com a permissão concedida');
  ok(calls.length === 1 && calls[0].includes('/me/permissions'), 'D3 status: uma chamada ao Graph, só /me/permissions');
}

console.log(`instagram-feed tests OK (${n} checks)`);
