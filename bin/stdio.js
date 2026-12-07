#!/usr/bin/env node
// WebDiet MCP via stdio: para Claude Desktop, Claude Code, Cursor e qualquer cliente local.
//   node bin/stdio.js            (ou: npx -y github:vmartellacci/webdiet-mcp)
// Variáveis: APP_URL (padrão: app no GitHub Pages), CHROME_PATH (prévia em imagem), WEBDIET_NO_RENDER=1 (desliga a prévia),
//   GITHUB_TOKEN (opcional, escopo gist: encurta links muito longos com um gist secreto), LINK_MAX (padrão 6000).
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createServer } from '../src/server.js';
import { makeRenderer, findChrome, closeRenderer } from '../src/render-node.js';

const appUrl = process.env.APP_URL || undefined;
const renderer = !process.env.WEBDIET_NO_RENDER && findChrome() ? makeRenderer({ appUrl }) : null;
const server = createServer({ appUrl, renderer, githubToken: process.env.GITHUB_TOKEN, linkMax: +process.env.LINK_MAX || undefined, photoKeys: { pexels: process.env.PEXELS_API_KEY, unsplash: process.env.UNSPLASH_ACCESS_KEY, pixabay: process.env.PIXABAY_API_KEY } });
await server.connect(new StdioServerTransport());
console.error(`webdiet-mcp (stdio) pronto · prévia em imagem: ${renderer ? 'ligada' : 'desligada (sem Chrome)'}`);
const bye = async () => { await closeRenderer(); process.exit(0); };
process.on('SIGINT', bye); process.on('SIGTERM', bye); process.stdin.on('close', bye);
