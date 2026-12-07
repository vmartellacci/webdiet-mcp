// WebDiet MCP no Cloudflare Workers (plano grátis): Streamable HTTP sem estado em /mcp.
// Ferramentas: webdiet_style_guide, search_articles, read_article, search_photos, create_post, caption_template + prompts e recursos.
// render_post fica de fora (precisa de Chromium); use a versão Node/Docker para a prévia em imagem.
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { CfWorkerJsonSchemaValidator } from '@modelcontextprotocol/sdk/validation/cfworker-provider.js';
import { createServer, VERSION } from '../src/server.js';
import { kvStore } from '../src/hosting.js';
import { handleInstagram, refreshInstagramToken } from '../src/instagram.js';
import { MotorHub } from '../src/motor-do.js';
import { handleMotor, motorClient, allStatus } from '../src/motor-routes.js';
export { MotorHub };

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID',
  'Access-Control-Expose-Headers': 'Mcp-Session-Id, Mcp-Protocol-Version',
};
const withCors = (r) => { const h = new Headers(r.headers); for (const [k, v] of Object.entries(CORS)) h.set(k, v); return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h }); };
// comparação em tempo constante
function safeEq(a, b) { if (!a || !b || a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }
// limite simples por IP (por instância do Worker): janela de 1 minuto
const HITS = new Map();
function allow(ip, perMin) {
  const now = Date.now(), w = HITS.get(ip) || { t: now, n: 0 };
  if (now - w.t > 60000) { w.t = now; w.n = 0; }
  w.n++; HITS.set(ip, w); if (HITS.size > 5000) HITS.clear();
  return w.n <= perMin;
}
const json = (o, status = 200) => withCors(new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json' } }));

export default {
  // cron diário (wrangler.toml): renova o token longo do Instagram antes dos ~60 dias
  async scheduled(event, env, ctx) { ctx.waitUntil(refreshInstagramToken(env).catch(() => {})); },
  async fetch(request, env) {
    const url = new URL(request.url);
    // Instagram da VivioMed: chave obrigatória + CORS só do app (v1.8) — antes do CORS aberto do MCP
    if (url.pathname.startsWith('/instagram')) { const r = await handleInstagram(request, env); if (r) return r; }
    if (request.method === 'OPTIONS') return withCors(new Response(null, { status: 204 }));
    // v1.8 · motor de imagens do PC (WebSocket de saída do PC → Durable Object)
    if (url.pathname.startsWith('/motor/')) { const r = await handleMotor(request, env); if (r) return r.status === 101 ? r : withCors(r); }
    if (url.pathname === '/' || url.pathname === '/healthz') { const ms = await allStatus(env); return json({ name: 'webdiet-mcp', version: VERSION, runtime: 'cloudflare-workers', streamableHttp: '/mcp', render: !!(ms.viviomed.online || ms.pessoal.online), motores: { viviomed: { online: !!ms.viviomed.online, versao: ms.viviomed.versao || null, app: ms.viviomed.app ? ms.viviomed.app.versao : null }, pessoal: { online: !!ms.pessoal.online, versao: ms.pessoal.versao || null, app: ms.pessoal.app ? ms.pessoal.app.versao : null } }, docs: 'https://github.com/vmartellacci/webdiet-mcp' }); }
    const m = url.pathname.match(/^\/s\/([a-f0-9]{8,64})\.json$/);
    if (m && request.method === 'GET') { // spec hospedado para link curto (precisa do KV "SPECS")
      const j = env.SPECS ? await env.SPECS.get(m[1]) : null;
      return j ? withCors(new Response(j, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=31536000, immutable' } })) : json({ error: 'spec não encontrado' }, 404);
    }
    // /mcp (com Authorization: Bearer <chave>) ou /mcp/<chave> (para clientes que só aceitam URL: ChatGPT, Grok)
    const pm = url.pathname.match(/^\/mcp(?:\/([A-Za-z0-9_-]{16,128}))?\/?$/);
    if (!pm) return json({ error: 'use /mcp' }, 404);
    if (env.MCP_KEY) {
      const bearer = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
      if (!(safeEq(pm[1] || '', env.MCP_KEY) || safeEq(bearer, env.MCP_KEY))) return json({ jsonrpc: '2.0', error: { code: -32001, message: 'chave de acesso ausente ou inválida' }, id: null }, 401);
    }
    const ip = request.headers.get('cf-connecting-ip') || 'local';
    if (!allow(ip, +env.RATE_PER_MIN || 120)) return json({ jsonrpc: '2.0', error: { code: -32029, message: 'muitas chamadas; espere um minuto' }, id: null }, 429);
    if (request.method !== 'POST') return withCors(new Response(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message: 'Use POST (servidor sem sessão)' }, id: null }), { status: 405, headers: { Allow: 'POST', 'Content-Type': 'application/json' } }));
    const server = createServer({ appUrl: env.APP_URL || undefined, jsonSchemaValidator: new CfWorkerJsonSchemaValidator(),
      store: env.SPECS ? kvStore(env.SPECS) : null, publicUrl: url.origin, githubToken: env.GITHUB_TOKEN, linkMax: +env.LINK_MAX || undefined,
      motor: env.MOTOR ? motorClient(env, url.origin) : null, igKey: env.MCP_KEY, igFetch: (u, init) => handleInstagram(new Request(u, init), env), photoKeys: { pexels: env.PEXELS_API_KEY, unsplash: env.UNSPLASH_ACCESS_KEY, pixabay: env.PIXABAY_API_KEY } });
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await server.connect(transport);
    const res = await transport.handleRequest(request);
    return withCors(res);
  },
};
