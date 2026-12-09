#!/usr/bin/env node
// WebDiet MCP via stdio: para Claude Desktop, Claude Code, Cursor e qualquer cliente local.
//   node bin/stdio.js            (ou: npx -y github:vmartellacci/webdiet-mcp)
// Variáveis: APP_URL (padrão: app no GitHub Pages), CHROME_PATH (prévia em imagem), WEBDIET_NO_RENDER=1 (desliga a prévia), SPEC_DIR (cache de foto + último tipo de post),
//   GITHUB_TOKEN (opcional, escopo gist: encurta links muito longos com um gist secreto), LINK_MAX (padrão 6000).
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createServer } from '../src/server.js';
import { makeRenderer, findChrome, closeRenderer } from '../src/render-node.js';
import { diskStore } from '../src/hosting.js';

const appUrl = process.env.APP_URL || undefined;
const renderer = !process.env.WEBDIET_NO_RENDER && findChrome() ? makeRenderer({ appUrl }) : null;
let store = null;
try { store = await diskStore(process.env.SPEC_DIR || new URL('../data/specs', import.meta.url).pathname); } catch { store = null; }
const server = createServer({ appUrl, renderer, store, githubToken: process.env.GITHUB_TOKEN, linkMax: +process.env.LINK_MAX || undefined, igKey: process.env.MCP_KEY || process.env.WEBDIET_MCP_KEY, photoKeys: { pexels: process.env.PEXELS_API_KEY, unsplash: process.env.UNSPLASH_ACCESS_KEY, pixabay: process.env.PIXABAY_API_KEY } });
await server.connect(new StdioServerTransport());
console.error(`webdiet-mcp (stdio) pronto · prévia em imagem: ${renderer ? 'ligada' : 'desligada (sem Chrome)'}`);
const bye = async () => { await closeRenderer(); process.exit(0); };
process.on('SIGINT', bye); process.on('SIGTERM', bye); process.stdin.on('close', bye);
