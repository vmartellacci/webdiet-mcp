// v1.7: permissão de publicar do Instagram — o erro #10 ("Requires
// instagram_content_publish permission") tem que aparecer ANTES do Publicar,
// com o caminho da correção, nunca como sucesso falso na conexão.
// Com config_id, as permissões vêm da configuração do Login para Empresas:
// se instagram_content_publish não estiver nela, o token nasce sem ela.
// Roda sem rede (fetch e KV mockados). node test/instagram-permissions.mjs
import assert from 'node:assert';
import { handleInstagram, IG_KEY, IG_MEDIA_PREFIX, IG_REQUIRED_PERMISSIONS } from '../src/instagram.js';
// v1.8: rotas do Instagram exigem a chave do MCP (Bearer)
const TEST_KEY = 'chave-de-teste-1234567890';
const AUTH = { Authorization: 'Bearer ' + TEST_KEY };

let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const LONG = 'EAAC-TOKEN-LONGO-789012';
const ALL = IG_REQUIRED_PERMISSIONS;
const SEM_PUBLICAR = ALL.filter((p) => p !== 'instagram_content_publish');

function mockKv() {
  const m = new Map();
  return {
    map: m,
    async put(k, v, opts) { m.set(k, { body: v, metadata: (opts && opts.metadata) || null }); },
    async get(k) { const r = m.get(k); return r ? (typeof r.body === 'string' ? r.body : null) : null; },
    async getWithMetadata(k) { const r = m.get(k); if (!r) return { value: null, metadata: null }; return { value: r.body, metadata: r.metadata }; },
    async delete(k) { m.delete(k); },
  };
}
const req = (path, opts = {}) => new Request('https://webdiet-mcp.vmartellacci.workers.dev' + path, { ...opts, headers: { ...AUTH, ...(opts.headers || {}) } });
const env = (kv, extra = {}) => ({ MCP_KEY: TEST_KEY, META_APP_ID: '123456789', META_APP_SECRET: 'segredo-do-app', IG_TOKENS: kv, ...extra });
const tokenRec = () => JSON.stringify({ ig_user_id: '999', username: 'vivio.med', page_id: '111', token: LONG, obtained_at: 1 });
const permsFetch = (granted) => async (u) => {
  const s = String(u);
  if (s.includes('/me/permissions')) {
    if (granted === null) return { ok: false, status: 500, json: async () => ({ error: { message: 'boom', code: 1 } }) };
    return { ok: true, status: 200, json: async () => ({ data: granted.map((p) => ({ permission: p, status: 'granted' })) }) };
  }
  throw new Error('URL não mockada: ' + s);
};

// (A) status: can_publish reflete a permissão real do token
{
  const kv = mockKv(); await kv.put(IG_KEY, tokenRec());
  let j = await (await handleInstagram(req('/instagram/status'), env(kv), permsFetch(SEM_PUBLICAR))).json();
  ok(j.connected === true && j.can_publish === false, 'A1 status sem publicar: connected true, can_publish false');
  ok(j.missing_permissions.includes('instagram_content_publish'), 'A2 status sem publicar: missing_permissions nomeia a que falta');
  ok(!JSON.stringify(j).includes(LONG), 'A3 status: nunca devolve o token');
  j = await (await handleInstagram(req('/instagram/status'), env(kv), permsFetch(ALL))).json();
  ok(j.can_publish === true && j.missing_permissions.length === 0, 'A4 status com tudo: can_publish true, nada faltando');
  j = await (await handleInstagram(req('/instagram/status'), env(kv), permsFetch(null))).json();
  ok(j.connected === true && j.can_publish === null, 'A5 status sem conseguir conferir: connected true, can_publish null (desconhecido não desconecta)');
}

// (B) publish sem a permissão: recusa antes de guardar imagem ou criar container
{
  const kv = mockKv(); await kv.put(IG_KEY, tokenRec());
  const fd = new FormData();
  fd.append('images', new File([new Uint8Array([1])], 'a.jpg', { type: 'image/jpeg' }));
  fd.append('caption', 'teste'); fd.append('type', 'cartao');
  const r = await handleInstagram(req('/instagram/publish', { method: 'POST', body: fd }), env(kv), permsFetch(SEM_PUBLICAR), async () => {});
  ok(r.status === 403, 'B1 publish sem permissão: 403');
  const j = await r.json();
  ok(/instagram_content_publish/.test(j.error) && /Configurações/.test(j.error) && /conecte o Instagram de novo/i.test(j.error),
    'B2 publish sem permissão: erro nomeia a permissão e o caminho (configuração + reconectar)');
  ok([...kv.map.keys()].filter((k) => k.startsWith(IG_MEDIA_PREFIX)).length === 0, 'B3 publish sem permissão: nenhuma imagem guardada');
}

// (C) publish com permissão desconhecida e Graph devolvendo #10: mesma mensagem clara
{
  const kv = mockKv(); await kv.put(IG_KEY, tokenRec());
  let creates = 0;
  const fetchImpl = async (u, opts = {}) => {
    const s = String(u);
    if (s.includes('/me/permissions')) return { ok: false, status: 500, json: async () => ({ error: { message: 'boom', code: 1 } }) };
    if (s.includes('/999/media') && (opts.method || 'GET') === 'POST') {
      creates++;
      return { ok: false, status: 400, json: async () => ({ error: { message: '(#10) Requires instagram_content_publish permission to manage the object', code: 10 } }) };
    }
    throw new Error('URL não mockada: ' + s);
  };
  const fd = new FormData();
  fd.append('images', new File([new Uint8Array([1])], 'a.jpg', { type: 'image/jpeg' }));
  fd.append('caption', 'teste'); fd.append('type', 'cartao');
  const r = await handleInstagram(req('/instagram/publish', { method: 'POST', body: fd }), env(kv), fetchImpl, async () => {});
  ok(r.status === 403, 'C1 publish #10: 403');
  const j = await r.json();
  ok(/Falta permissão no Instagram/.test(j.error), 'C2 publish #10: mensagem clara em pt-BR, sem o detalhe cru do Graph');
  ok(creates === 1, 'C3 publish #10: sem retentativa (permissão não volta tentando de novo)');
}

// (D) callback sem a permissão: página avisa que não publica (nada de ✓ falso)
{
  const kv = mockKv(); await kv.put('instagram:state:st1', '1');
  const fetchImpl = async (u) => {
    const s = String(u);
    const j = (o) => ({ ok: true, status: 200, json: async () => o });
    if (s.includes('/oauth/access_token') && s.includes('grant_type=fb_exchange_token')) return j({ access_token: LONG });
    if (s.includes('/oauth/access_token')) return j({ access_token: 'curto' });
    if (s.includes('/me/permissions')) return j({ data: SEM_PUBLICAR.map((p) => ({ permission: p, status: 'granted' })) });
    if (s.includes('/me/accounts')) return j({ data: [{ id: '111', name: 'VivioMed', access_token: 'page-token' }] });
    if (s.includes('/111?')) return j({ instagram_business_account: { id: '999' }, id: '111' });
    if (s.includes('/999?')) return j({ username: 'vivio.med', id: '999' });
    throw new Error('URL não mockada: ' + s);
  };
  const r = await handleInstagram(req('/instagram/callback?code=C&state=st1'), env(kv), fetchImpl);
  const t = await r.text();
  ok(/sem permissão de publicar/i.test(t) && t.includes('instagram_content_publish'), 'D1 callback sem permissão: avisa e nomeia a permissão');
  ok(!t.includes('conectado ✓'), 'D2 callback sem permissão: sem sucesso falso');
  const saved = JSON.parse(await kv.get(IG_KEY));
  ok(Array.isArray(saved.permissions) && !saved.permissions.includes('instagram_content_publish'), 'D3 callback: permissões concedidas guardadas no registro');
}

// (E) apagar post: sem instagram_manage_contents recusa com o caminho; com ela, DELETE no Graph
{
  const kv = mockKv(); await kv.put(IG_KEY, tokenRec());
  const delReq = () => req('/instagram/delete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ media_id: '12345' }) });
  let r = await handleInstagram(delReq(), env(kv), permsFetch(ALL.filter((p) => p !== 'instagram_manage_contents')));
  ok(r.status === 403, 'E1 apagar sem permissão: 403');
  let j = await r.json();
  ok(/instagram_manage_contents/.test(j.error), 'E2 apagar sem permissão: nomeia a permissão que falta');

  const calls = [];
  const fetchImpl = async (u, opts = {}) => {
    const s2 = String(u); calls.push((opts.method || 'GET') + ' ' + s2);
    const jj = (o) => ({ ok: true, status: 200, json: async () => o });
    if (s2.includes('/me/permissions')) return jj({ data: ALL.map((p) => ({ permission: p, status: 'granted' })) });
    if (s2.includes('/12345?') && s2.includes('owner') && (opts.method || 'GET') === 'GET') return jj({ owner: { id: '999' }, id: '12345' });
    if (s2.includes('/12345?') && opts.method === 'DELETE') return jj({ success: true });
    throw new Error('URL não mockada: ' + s2);
  };
  r = await handleInstagram(delReq(), env(kv), fetchImpl);
  j = await r.json();
  ok(r.status === 200 && j.deleted === true && j.media_id === '12345', 'E3 apagar com permissão: deleted true');
  ok(calls.some((c) => c.startsWith('DELETE ') && c.includes('/12345')), 'E4 apagar: DELETE /{media_id} no Graph');

  // post de outra conta: não apaga
  const fetchOther = async (u, opts = {}) => {
    const s2 = String(u);
    const jj = (o) => ({ ok: true, status: 200, json: async () => o });
    if (s2.includes('/me/permissions')) return jj({ data: ALL.map((p) => ({ permission: p, status: 'granted' })) });
    if (s2.includes('/12345?') && (opts.method || 'GET') === 'GET') return jj({ owner: { id: '555' }, id: '12345' });
    throw new Error('não devia chamar: ' + s2);
  };
  r = await handleInstagram(delReq(), env(kv), fetchOther);
  ok(r.status === 403, 'E5 apagar post de outra conta: recusa, nada apagado');

  r = await handleInstagram(req('/instagram/delete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ media_id: 'abc' }) }), env(kv), fetchImpl);
  ok(r.status === 400, 'E6 media_id inválido: 400');
}

console.log('instagram-permissions: ' + n + ' checks OK');
