// v1.7: publicação no Instagram da VivioMed — POST /instagram/publish.
// O app envia as imagens exportadas + legenda; o Worker guarda as imagens e
// serve URLs públicas (o Graph API exige image_url pública), cria o container
// (IMAGE único ou CAROUSEL com filhos), publica e devolve {post_url, media_id}.
// Sem token conectado, recusa em pt-BR. Erros em pt-BR, sem expor o token.
// Vídeo/reel fica para depois — só imagem/carrossel agora.
// Roda sem rede (fetch e KV mockados). node test/instagram-publish.mjs
import assert from 'node:assert';
import { handleInstagram, IG_KEY, IG_MEDIA_PREFIX } from '../src/instagram.js';
// v1.8: rotas do Instagram exigem a chave do MCP (Bearer)
const TEST_KEY = 'chave-de-teste-1234567890';
const AUTH = { Authorization: 'Bearer ' + TEST_KEY };

let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const LONG = 'EAAC-TOKEN-LONGO-789012';
const IG = '999';
const PERMALINK = 'https://www.instagram.com/p/ABC123xyz/';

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
const mediaCount = (kv) => [...kv.map.keys()].filter((k) => k.startsWith(IG_MEDIA_PREFIX)).length;
const tokenRec = () => JSON.stringify({ ig_user_id: IG, username: 'viviomed', page_id: '111', token: LONG, obtained_at: 1 });

// Graph mockado: criação de containers, status, publish e permalink.
function graphFetch({ failCreate = false, failCreateTimes = 0 } = {}) {
  const calls = [];
  let childN = 0, creates = 0;
  const fetchImpl = async (u, opts = {}) => {
    const s = String(u); const method = opts.method || 'GET';
    const body = opts.body ? String(opts.body) : '';
    calls.push({ url: s, method, body });
    const j = (o, status = 200) => ({ ok: status < 400, status, json: async () => o });
    if (s.includes('status_code') && method === 'GET') return j({ status_code: 'FINISHED' });
    if (s.includes('/' + IG + '/media') && method === 'POST') { creates++; if (failCreate || creates <= failCreateTimes) return j({ error: { message: 'Invalid image url', code: 9004 } }, 400); }
    if (s.includes('/' + IG + '/media_publish') && method === 'POST') return j({ id: 'MEDIA123' });
    if (s.includes('/' + IG + '/media') && method === 'POST') {
      if (body.includes('media_type=CAROUSEL')) return j({ id: 'CAROUSEL1' });
      if (body.includes('is_carousel_item=true')) { childN++; return j({ id: 'CHILD' + childN }); }
      return j({ id: 'CONTAINER1' });
    }
    if (s.includes('/MEDIA123') && s.includes('permalink')) return j({ permalink: PERMALINK, id: 'MEDIA123' });
    throw new Error('URL não mockada: ' + method + ' ' + s);
  };
  return { fetchImpl, calls };
}
const file = (name) => new File([new Uint8Array([1, 2, 3])], name, { type: 'image/png' });
function publishReq(images, caption = 'Manchete *teste*') {
  const fd = new FormData();
  images.forEach((f) => fd.append('images', f));
  fd.append('caption', caption);
  fd.append('type', images.length > 1 ? 'carrossel' : 'cartao');
  return new Request('https://webdiet-mcp.vmartellacci.workers.dev/instagram/publish', { method: 'POST', body: fd, headers: AUTH });
}
const env = (kv, extra = {}) => ({ MCP_KEY: TEST_KEY, META_APP_ID: '123456789', META_APP_SECRET: 'segredo-do-app', IG_TOKENS: kv, ...extra });
const noSleep = async () => {};

// (A) sem token conectado: recusa em pt-BR, sem chamar o Graph, sem guardar imagem
{
  const kv = mockKv();
  const { fetchImpl, calls } = graphFetch();
  const r = await handleInstagram(publishReq([file('a.png')]), env(kv), fetchImpl, noSleep);
  ok(r.status === 400, 'A1 sem token: 400');
  const j = await r.json();
  ok(/não conectado/i.test(j.error || ''), 'A2 sem token: erro em pt-BR diz que não está conectado');
  ok(calls.length === 0, 'A3 sem token: nenhuma chamada ao Graph');
  ok(mediaCount(kv) === 0, 'A4 sem token: nenhuma imagem guardada');
}

// (B) imagem única: guarda a imagem, container IMAGE com legenda, publish, permalink
{
  const kv = mockKv();
  await kv.put(IG_KEY, tokenRec());
  const { fetchImpl, calls } = graphFetch();
  const r = await handleInstagram(publishReq([file('capa.png')]), env(kv), fetchImpl, noSleep);
  ok(r.status === 200, 'B1 única: 200');
  const j = await r.json();
  ok(j.post_url === PERMALINK, 'B2 única: post_url é o permalink do Instagram');
  ok(j.media_id === 'MEDIA123', 'B3 única: media_id devolvido');
  ok(!JSON.stringify(j).includes(LONG), 'B4 única: resposta não expõe o token');
  ok(mediaCount(kv) === 1, 'B5 única: 1 imagem guardada no KV para servir por URL pública');
  const create = calls.find((c) => c.url.includes('/' + IG + '/media') && c.method === 'POST');
  ok(create && create.body.includes('media_type=IMAGE'), 'B6 única: container IMAGE');
  ok(create && create.body.includes('caption='), 'B7 única: container leva a legenda');
  ok(create && create.body.includes('image_url=' + encodeURIComponent('https://webdiet-mcp.vmartellacci.workers.dev/instagram/media/').replace(/%/g, '%')), 'B8 única: image_url é a URL pública do Worker');
  ok(!create.body.includes('is_carousel_item'), 'B9 única: sem filho de carrossel');
  ok(calls.some((c) => c.url.includes('media_publish')), 'B10 única: chamou media_publish');
  ok(calls.some((c) => c.url.includes('permalink')), 'B11 única: buscou o permalink');
}

// (C) carrossel (2 imagens): filhos + CAROUSEL + publish
{
  const kv = mockKv();
  await kv.put(IG_KEY, tokenRec());
  const { fetchImpl, calls } = graphFetch();
  const r = await handleInstagram(publishReq([file('1.png'), file('2.png')]), env(kv), fetchImpl, noSleep);
  ok(r.status === 200, 'C1 carrossel: 200');
  const j = await r.json();
  ok(j.post_url === PERMALINK, 'C2 carrossel: post_url é o permalink');
  ok(mediaCount(kv) === 2, 'C3 carrossel: 2 imagens guardadas no KV');
  const creates = calls.filter((c) => c.url.includes('/' + IG + '/media') && c.method === 'POST');
  ok(creates.filter((c) => c.body.includes('is_carousel_item=true')).length === 2, 'C4 carrossel: 2 containers filhos');
  const car = creates.find((c) => c.body.includes('media_type=CAROUSEL'));
  ok(!!car, 'C5 carrossel: container CAROUSEL criado');
  ok(car && car.body.includes('children=CHILD1%2CCHILD2'), 'C6 carrossel: CAROUSEL lista os filhos');
  ok(car && car.body.includes('caption='), 'C7 carrossel: a legenda vai no CAROUSEL, não nos filhos');
  ok(creates.filter((c) => c.body.includes('is_carousel_item=true')).every((c) => !c.body.includes('caption=')), 'C8 carrossel: filhos sem legenda');
}

// (D) erro do Graph: erro em pt-BR, sem vazar token, nada publicado
{
  const kv = mockKv();
  await kv.put(IG_KEY, tokenRec());
  const { fetchImpl, calls } = graphFetch({ failCreate: true });
  const r = await handleInstagram(publishReq([file('a.png')]), env(kv), fetchImpl, noSleep);
  ok(r.status === 502, 'D1 erro do Graph: 502');
  const j = await r.json();
  ok(/não foi possível publicar/i.test(j.error || ''), 'D2 erro do Graph: erro em pt-BR');
  ok(!JSON.stringify(j).includes(LONG), 'D3 erro do Graph: sem vazar token');
  ok(!calls.some((c) => c.url.includes('media_publish')), 'D4 erro do Graph: não tentou publicar');
  ok((j.error || '').includes('Invalid image url'), 'D5 erro do Graph: detalhe do erro aparece (diagnóstico)');
}

// (E) sem KV configurado: erro em pt-BR explicando o setup
{
  const { fetchImpl } = graphFetch();
  const r = await handleInstagram(publishReq([file('a.png')]), env(null), fetchImpl);
  ok(r.status === 500, 'E1 sem KV: 500');
  const j = await r.json();
  ok(/servidor/i.test(j.error || ''), 'E2 sem KV: erro em pt-BR fala do servidor');
}

// (F) GET /instagram/media/<id> serve a imagem guardada no KV; inexistente dá 404
{
  const kv = mockKv();
  await kv.put(IG_MEDIA_PREFIX + 'abc-123', new Uint8Array([9, 9, 9]), { metadata: { contentType: 'image/png' } });
  let r = await handleInstagram(new Request('https://webdiet-mcp.vmartellacci.workers.dev/instagram/media/abc-123'), env(kv));
  ok(r.status === 200, 'F1 mídia: 200');
  ok(r.headers.get('Content-Type') === 'image/png', 'F2 mídia: content-type da imagem');
  ok(new Uint8Array(await r.arrayBuffer()).length === 3, 'F3 mídia: bytes da imagem');
  r = await handleInstagram(new Request('https://webdiet-mcp.vmartellacci.workers.dev/instagram/media/inexistente'), env(kv));
  ok(r.status === 404, 'F4 mídia inexistente: 404');
}

// (G) sem imagens: recusa
{
  const kv = mockKv();
  await kv.put(IG_KEY, tokenRec());
  const { fetchImpl, calls } = graphFetch();
  const fd = new FormData(); fd.append('caption', 'só texto');
  const r = await handleInstagram(new Request('https://webdiet-mcp.vmartellacci.workers.dev/instagram/publish', { method: 'POST', body: fd, headers: AUTH }), env(kv), fetchImpl);
  ok(r.status === 400, 'G1 sem imagens: 400');
  ok(calls.length === 0, 'G2 sem imagens: nenhuma chamada ao Graph');
}

// (H) container falha na 1ª tentativa (imagem ainda propagando no KV) e a
// retentativa publica: espera o container ficar FINISHED antes do publish
{
  const kv = mockKv();
  await kv.put(IG_KEY, tokenRec());
  const { fetchImpl, calls } = graphFetch({ failCreateTimes: 1 });
  const r = await handleInstagram(publishReq([file('capa.jpg')]), env(kv), fetchImpl, noSleep);
  ok(r.status === 200, 'H1 retentativa: 200 depois de falhar uma vez');
  const j = await r.json();
  ok(j.post_url === PERMALINK, 'H2 retentativa: publicou e devolveu o permalink');
  ok(calls.some((c) => c.url.includes('status_code')), 'H3 retentativa: conferiu o status do container antes de publicar');
}

console.log(`instagram-publish tests OK (${n} checks)`);
