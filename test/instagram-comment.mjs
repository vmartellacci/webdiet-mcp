// Comentar em post de terceiro como @vivio.med: rota POST /instagram/comment
// protegida pela chave MCP, permissão instagram_manage_comments conferida
// antes, erro #10 traduzido com o caminho da correção, token nunca exposto.
// Roda sem rede (fetch e KV mockados). node test/instagram-comment.mjs
import assert from 'node:assert';
import { handleInstagram, IG_KEY, IG_REQUIRED_PERMISSIONS, IG_COMMENT_PERMISSION } from '../src/instagram.js';

let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const LONG = 'EAAC-TOKEN-LONGO-789012';
const KEY = 'chave-mcp-de-teste-1234567890';
const ALL = IG_REQUIRED_PERMISSIONS;
const SEM_COMENTAR = ALL.filter((p) => p !== IG_COMMENT_PERMISSION);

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
const req = (path, opts) => new Request('https://webdiet-mcp.vmartellacci.workers.dev' + path, opts);
const env = (kv, extra = {}) => ({ META_APP_ID: '123456789', META_APP_SECRET: 'segredo-do-app', IG_TOKENS: kv, MCP_KEY: KEY, ...extra });
const tokenRec = () => JSON.stringify({ ig_user_id: '999', username: 'vivio.med', page_id: '111', token: LONG, obtained_at: 1 });
const commentReq = (body, headers = {}) => req('/instagram/comment', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...headers },
  body: JSON.stringify(body),
});
const auth = { Authorization: 'Bearer ' + KEY };

// fetch mock: permissões + POST /{media}/comments (registra a chamada)
function mockFetch(granted, commentResult) {
  const calls = [];
  const fn = async (u, opts = {}) => {
    const s = String(u);
    if (s.includes('/me/permissions')) {
      if (granted === null) return { ok: false, status: 500, json: async () => ({ error: { message: 'boom', code: 1 } }) };
      return { ok: true, status: 200, json: async () => ({ data: granted.map((p) => ({ permission: p, status: 'granted' })) }) };
    }
    if (s.includes('business_discovery')) {
      calls.push({ url: s, body: '' });
      return { ok: true, status: 200, json: async () => ({ business_discovery: { media: { data: [
        { id: '17900000000000001', permalink: 'https://www.instagram.com/p/ABC123/', caption: 'Caneta e álcool nas festas: a dúvida de dezembro' },
        { id: '17900000000000002', permalink: 'https://www.instagram.com/reel/XYZ789/', caption: 'Outro post qualquer' },
      ] } } }) };
    }
    if (/\/999\/mentions$/.test(s) && opts.method === 'POST') {
      calls.push({ url: s, body: String(opts.body || '') });
      if (commentResult && commentResult.error) {
        return { ok: false, status: 400, json: async () => ({ error: commentResult.error }) };
      }
      return { ok: true, status: 200, json: async () => ({ id: '18000000000000002' }) };
    }
    if (/\/\d+\/comments$/.test(s) && opts.method === 'POST') {
      calls.push({ url: s, body: String(opts.body || '') });
      if (commentResult && commentResult.error) {
        return { ok: false, status: 400, json: async () => ({ error: commentResult.error }) };
      }
      return { ok: true, status: 200, json: async () => ({ id: '18000000000000001' }) };
    }
    throw new Error('URL não mockada: ' + s);
  };
  fn.calls = calls;
  return fn;
}

// (A) sem chave MCP: 401, nunca chama o Graph
{
  const kv = mockKv(); await kv.put(IG_KEY, tokenRec());
  const f = mockFetch(ALL);
  let r = await handleInstagram(commentReq({ media_id: '18142745440711754', message: 'oi' }), env(kv), f);
  ok(r.status === 401, 'A1 comentar sem chave: 401');
  const j = await r.json();
  ok(j.code === 'unauthorized' && /chave de acesso/i.test(j.error), 'A2 comentar sem chave: erro pt-BR unauthorized');
  ok(f.calls.length === 0, 'A3 comentar sem chave: Graph não foi chamado');
  r = await handleInstagram(commentReq({ media_id: '18142745440711754', message: 'oi' }, { Authorization: 'Bearer chave-errada-1234567890' }), env(kv), f);
  ok(r.status === 401 && f.calls.length === 0, 'A4 comentar com chave errada: 401, Graph não chamado');
  // sem MCP_KEY configurada no Worker, também recusa (nunca rota aberta)
  const e2 = env(kv); delete e2.MCP_KEY;
  r = await handleInstagram(commentReq({ media_id: '18142745440711754', message: 'oi' }, auth), e2, f);
  ok(r.status === 401 && f.calls.length === 0, 'A5 sem MCP_KEY no Worker: recusa, não fica aberta');
}

// (B) com chave e permissão: comenta via Graph com message + token, devolve id
{
  const kv = mockKv(); await kv.put(IG_KEY, tokenRec());
  const f = mockFetch(ALL);
  const r = await handleInstagram(
    commentReq({ media_id: '18142745440711754', message: 'Essa dúvida aparece toda semana no consultório.' }, auth),
    env(kv), f);
  ok(r.status === 200, 'B1 comentar ok: 200');
  const j = await r.json();
  ok(j.commented === true && j.comment_id === '18000000000000001' && j.media_id === '18142745440711754',
    'B2 comentar ok: commented + comment_id + media_id');
  ok(f.calls.length === 1 && f.calls[0].url.endsWith('/18142745440711754/comments'),
    'B3 comentar ok: POST /{media_id}/comments');
  const params = new URLSearchParams(f.calls[0].body);
  ok(params.get('message') === 'Essa dúvida aparece toda semana no consultório.' && params.get('access_token') === LONG,
    'B4 comentar ok: message e access_token no corpo');
  ok(!JSON.stringify(j).includes(LONG) && !JSON.stringify(j).includes(KEY), 'B5 comentar ok: resposta nunca expõe token nem chave');
  // status também exige a chave (trava global das rotas /instagram/*)
  const r2 = await handleInstagram(req('/instagram/status'), env(kv), mockFetch(ALL));
  ok(r2.status === 401, 'B6 status sem chave: 401');
}

// (C) sem instagram_manage_comments: 403 antes de chamar o Graph, com o caminho
{
  const kv = mockKv(); await kv.put(IG_KEY, tokenRec());
  const f = mockFetch(SEM_COMENTAR);
  const r = await handleInstagram(commentReq({ media_id: '123', message: 'oi' }, auth), env(kv), f);
  ok(r.status === 403, 'C1 comentar sem permissão: 403');
  const j = await r.json();
  ok(/instagram_manage_comments/.test(j.error) && /Configurações/.test(j.error) && /conecte o Instagram de novo/i.test(j.error),
    'C2 comentar sem permissão: erro nomeia a permissão e o caminho (configuração + reconectar)');
  ok(Array.isArray(j.missing_permissions) && j.missing_permissions.includes('instagram_manage_comments'),
    'C3 comentar sem permissão: missing_permissions nomeia a que falta');
  ok(f.calls.length === 0, 'C4 comentar sem permissão: Graph de comentários não foi chamado');
}

// (D) erro #10 do Graph na chamada: vira 403 com o mesmo caminho
{
  const kv = mockKv(); await kv.put(IG_KEY, tokenRec());
  const f = mockFetch(ALL, { error: { message: 'Requires instagram_manage_comments permission', code: 10 } });
  const r = await handleInstagram(commentReq({ media_id: '123', message: 'oi' }, auth), env(kv), f);
  ok(r.status === 403, 'D1 comentar erro #10: 403');
  const j = await r.json();
  ok(/instagram_manage_comments/.test(j.error) && /conecte o Instagram de novo/i.test(j.error),
    'D2 comentar erro #10: traduzido com o caminho da correção');
}

// (E) validação e desconectado
{
  const kv = mockKv(); await kv.put(IG_KEY, tokenRec());
  let r = await handleInstagram(commentReq({ media_id: 'abc', message: 'oi' }, auth), env(kv), mockFetch(ALL));
  ok(r.status === 400, 'E1 media_id inválido: 400');
  r = await handleInstagram(commentReq({ media_id: '123', message: '   ' }, auth), env(kv), mockFetch(ALL));
  ok(r.status === 400, 'E2 comentário vazio: 400');
  r = await handleInstagram(commentReq({ media_id: '123', message: 'x'.repeat(2201) }, auth), env(kv), mockFetch(ALL));
  ok(r.status === 400, 'E3 comentário longo demais: 400');
  const kv2 = mockKv();
  r = await handleInstagram(commentReq({ media_id: '123', message: 'oi' }, auth), env(kv2), mockFetch(ALL));
  ok(r.status === 400 && /não conectado/i.test((await r.json()).error), 'E4 sem conexão: 400 pt-BR');
}

// (F) status: can_comment reflete a permissão real
{
  const kv = mockKv(); await kv.put(IG_KEY, tokenRec());
  let j = await (await handleInstagram(req('/instagram/status', { headers: auth }), env(kv), mockFetch(SEM_COMENTAR))).json();
  ok(j.can_comment === false && j.missing_permissions.includes('instagram_manage_comments'),
    'F1 status sem comentar: can_comment false, missing nomeia');
  j = await (await handleInstagram(req('/instagram/status', { headers: auth }), env(kv), mockFetch(ALL))).json();
  ok(j.can_comment === true && j.can_publish === true && j.missing_permissions.length === 0,
    'F2 status com tudo: can_comment e can_publish true');
  j = await (await handleInstagram(req('/instagram/status', { headers: auth }), env(kv), mockFetch(null))).json();
  ok(j.connected === true && j.can_comment === null, 'F3 status sem conseguir conferir: can_comment null');
}


// (G) username+permalink: resolve media_id via business_discovery e comenta
{
  const kv = mockKv(); await kv.put(IG_KEY, tokenRec());
  const f = mockFetch(ALL);
  const r = await handleInstagram(
    commentReq({ username: '@drgiorelli', permalink: 'https://www.instagram.com/p/ABC123/', message: 'Essa dúvida aparece toda semana.' }, auth),
    env(kv), f);
  const j = await r.json();
  ok(r.status === 200 && j.commented === true && j.media_id === '17900000000000001',
    'G1 discovery: resolve media_id pelo permalink e comenta');
  ok(f.calls.some((c) => decodeURIComponent(c.url).includes('business_discovery.username(drgiorelli)')),
    'G2 discovery: chama business_discovery.username(drgiorelli)');
  ok(f.calls.some((c) => c.url.endsWith('/17900000000000001/comments')),
    'G3 discovery: comenta no media_id resolvido');
  ok(j.resolvido && j.resolvido.username === 'drgiorelli', 'G4 discovery: resposta diz de quem era o post');
  // trecho da legenda também resolve
  const f2 = mockFetch(ALL);
  const r2 = await handleInstagram(
    commentReq({ username: 'drgiorelli', legenda_trecho: 'álcool nas festas', message: 'oi' }, auth), env(kv), f2);
  ok(r2.status === 200 && (await r2.json()).media_id === '17900000000000001',
    'G5 discovery: resolve por trecho da legenda');
  // permalink que não está nos recentes: 404 claro, sem comentar
  const f3 = mockFetch(ALL);
  const r3 = await handleInstagram(
    commentReq({ username: 'drgiorelli', permalink: 'https://www.instagram.com/p/NAOEXISTE/', message: 'oi' }, auth), env(kv), f3);
  ok(r3.status === 404 && /Não achei esse post/.test((await r3.json()).error)
    && !f3.calls.some((c) => c.url.endsWith('/comments')),
    'G6 discovery: post não achado = 404 pt-BR, não comenta');
}

// (H) terceiro sem menção: Graph 100/33 vira erro pt-BR claro (limite da API)
{
  const kv = mockKv(); await kv.put(IG_KEY, tokenRec());
  const f = mockFetch(ALL, { error: { message: "Unsupported post request. Object with ID '18142745440711754' does not exist, cannot be loaded due to missing permissions, or does not support this operation.", code: 100, error_subcode: 33 } });
  const r = await handleInstagram(commentReq({ media_id: '18142745440711754', message: 'oi' }, auth), env(kv), f);
  const j = await r.json();
  ok(r.status === 403 && j.code === 'terceiro_sem_mencao', 'H1 100/33: 403 terceiro_sem_mencao');
  ok(/não deixa comentar pela API em post de outra conta/.test(j.error) && /mencionada/.test(j.error) && /app do Instagram/.test(j.error),
    'H2 100/33: erro explica o limite e o caminho (menção ou app)');
  ok(!JSON.stringify(j).includes(LONG), 'H3 100/33: não expõe token');
}

// (I) menção: responde via POST /{ig_id}/mentions (único caminho em terceiro)
{
  const kv = mockKv(); await kv.put(IG_KEY, tokenRec());
  const f = mockFetch(ALL);
  const r = await handleInstagram(
    commentReq({ media_id: '17900000000000001', mencao: true, message: 'Obrigado pela menção!' }, auth), env(kv), f);
  const j = await r.json();
  ok(r.status === 200 && j.commented === true && j.via === 'mencao', 'I1 menção legenda: comenta via mentions');
  ok(f.calls.length === 1 && f.calls[0].url.endsWith('/999/mentions'), 'I2 menção: POST /{ig_user_id}/mentions');
  const params = new URLSearchParams(f.calls[0].body);
  ok(params.get('media_id') === '17900000000000001' && params.get('message') === 'Obrigado pela menção!' && !params.get('comment_id'),
    'I3 menção legenda: media_id + message, sem comment_id');
  // menção num comentário: comment_id vai junto
  const f2 = mockFetch(ALL);
  const r2 = await handleInstagram(
    commentReq({ media_id: '17900000000000001', comment_id: '18011111111111111', message: 'Valeu!' }, auth), env(kv), f2);
  const p2 = new URLSearchParams(f2.calls[0].body);
  ok(r2.status === 200 && f2.calls[0].url.endsWith('/999/mentions') && p2.get('comment_id') === '18011111111111111',
    'I4 menção comentário: comment_id junto, rota mentions');
  // sem media_id nem username+permalink: 400 orientando
  const r3 = await handleInstagram(commentReq({ message: 'oi' }, auth), env(kv), mockFetch(ALL));
  ok(r3.status === 400 && /username \+ permalink/.test((await r3.json()).error),
    'I5 sem destino: 400 orienta media_id ou username+permalink');
}

console.log('instagram-comment: ' + n + ' checks ok');
