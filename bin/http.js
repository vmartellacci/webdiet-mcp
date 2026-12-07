#!/usr/bin/env node
// WebDiet MCP via HTTP: Streamable HTTP em /mcp (padrão atual) + SSE legado em /sse e /messages.
// Para clientes remotos (ChatGPT, Claude.ai, Grok/xAI API, Cursor remoto). Precisa de URL pública HTTPS (Render, Fly, túnel).
//   PORT=8787 node bin/http.js
// Variáveis: PORT, HOST, APP_URL, CHROME_PATH, WEBDIET_NO_RENDER=1, MCP_KEY (opcional: exige ?key=... ou Authorization: Bearer ...),
//   PUBLIC_URL (endereço https público deste servidor, para links curtos /s/<id>.json; no Render vem sozinho em RENDER_EXTERNAL_URL),
//   SPEC_DIR (pasta dos specs hospedados, padrão ./data/specs), GITHUB_TOKEN (opcional: gist secreto), LINK_MAX (padrão 6000).
import express from 'express';
import { randomUUID } from 'node:crypto';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { SSEServerTransport } from '@modelcontextprotocol/sdk/server/sse.js';
import { createServer, VERSION } from '../src/server.js';
import { makeRenderer, findChrome, closeRenderer } from '../src/render-node.js';
import { diskStore } from '../src/hosting.js';

const PORT = +process.env.PORT || 8787, HOST = process.env.HOST || '0.0.0.0', KEY = process.env.MCP_KEY || '';
const appUrl = process.env.APP_URL || undefined;
const renderer = !process.env.WEBDIET_NO_RENDER && findChrome() ? makeRenderer({ appUrl }) : null;
const PUBLIC_URL = process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || (process.env.FLY_APP_NAME ? `https://${process.env.FLY_APP_NAME}.fly.dev` : '');
const store = await diskStore(process.env.SPEC_DIR || new URL('../data/specs', import.meta.url).pathname);
const make = () => createServer({ appUrl, renderer, store, publicUrl: PUBLIC_URL, githubToken: process.env.GITHUB_TOKEN, linkMax: +process.env.LINK_MAX || undefined, igKey: process.env.MCP_KEY || process.env.WEBDIET_MCP_KEY, photoKeys: { pexels: process.env.PEXELS_API_KEY, unsplash: process.env.UNSPLASH_ACCESS_KEY, pixabay: process.env.PIXABAY_API_KEY } });

const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => { // CORS: o MCP Inspector e clientes web chamam direto do navegador
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID');
  res.setHeader('Access-Control-Expose-Headers', 'Mcp-Session-Id, Mcp-Protocol-Version');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
const auth = (req, res, next) => {
  if (!KEY) return next();
  const h = req.get('authorization') || '';
  if (h === 'Bearer ' + KEY || req.query.key === KEY || req.params.key === KEY) return next();
  res.status(401).json({ jsonrpc: '2.0', error: { code: -32001, message: 'chave inválida' }, id: null });
};

app.get('/', (req, res) => res.json({ name: 'webdiet-mcp', version: VERSION, streamableHttp: '/mcp', sse: '/sse', render: !!renderer, docs: 'https://github.com/vmartellacci/webdiet-mcp' }));
app.get('/healthz', (req, res) => res.send('ok'));
// specs hospedados para links curtos (#carrossel?specUrl=<PUBLIC_URL>/s/<id>.json); públicos de propósito: o app precisa baixá-los
app.get('/s/:id.json', async (req, res) => { const j = await store.get(req.params.id); if (!j) return res.status(404).json({ error: 'spec não encontrado' }); res.type('application/json').set('Cache-Control', 'public, max-age=31536000, immutable').send(j); });

// ---- Streamable HTTP, sem estado (cada pedido cria servidor + transporte; escala e reinicia sem perder nada)
app.post(['/mcp', '/mcp/:key'], auth, express.json({ limit: '2mb' }), async (req, res) => {
  const server = make();
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on('close', () => { transport.close(); server.close(); });
  try { await server.connect(transport); await transport.handleRequest(req, res, req.body); }
  catch (e) { console.error(e); if (!res.headersSent) res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'erro interno' }, id: null }); }
});
const notAllowed = (req, res) => res.status(405).set('Allow', 'POST').json({ jsonrpc: '2.0', error: { code: -32000, message: 'Use POST (servidor sem sessão)' }, id: null });
app.get(['/mcp', '/mcp/:key'], auth, notAllowed); app.delete(['/mcp', '/mcp/:key'], auth, notAllowed);

// ---- SSE legado (clientes antigos): GET /sse abre o canal; POST /messages?sessionId=... envia
const sse = new Map();
app.get('/sse', auth, async (req, res) => {
  const transport = new SSEServerTransport('/messages' + (KEY ? '?key=' + encodeURIComponent(KEY) : ''), res);
  sse.set(transport.sessionId, transport);
  res.on('close', () => sse.delete(transport.sessionId));
  await make().connect(transport);
});
app.post('/messages', auth, express.json({ limit: '2mb' }), async (req, res) => {
  const t = sse.get(String(req.query.sessionId || ''));
  if (!t) return res.status(404).send('sessão SSE não encontrada');
  await t.handlePostMessage(req, res, req.body);
});

const srv = app.listen(PORT, HOST, () => console.error(`webdiet-mcp (HTTP) em http://${HOST}:${PORT}/mcp · SSE em /sse · prévia: ${renderer ? 'ligada' : 'desligada'}${KEY ? ' · com chave' : ''}${PUBLIC_URL ? ' · links curtos em ' + PUBLIC_URL : ''} · id ${randomUUID().slice(0, 8)}`));
const bye = async () => { srv.close(); await closeRenderer(); process.exit(0); };
process.on('SIGINT', bye); process.on('SIGTERM', bye);
