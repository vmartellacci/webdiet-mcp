// Host MCP local: sobe o nosso servidor MCP (stdio) na própria máquina e
// chama as ferramentas de forma determinística. O modelo local NÃO precisa
// saber chamar ferramenta nenhuma — quem orquestra é este programa; o modelo
// só escreve o texto em JSON. É isso que faz modelo pequeno funcionar bem.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

export async function connectLocalMcp(opts = {}) {
  const env = { ...process.env };
  if (opts.appUrl) env.APP_URL = opts.appUrl;
  if (opts.specDir) env.SPEC_DIR = opts.specDir;
  if (opts.noRender) env.WEBDIET_NO_RENDER = '1';
  // Sem token por padrão: chaves de banco de foto profissional só entram se
  // a pessoa pedir (--fotos-pro). Sem elas, a foto vem dos bancos livres.
  if (!opts.photoKeys) {
    delete env.PEXELS_API_KEY;
    delete env.UNSPLASH_ACCESS_KEY;
    delete env.PIXABAY_API_KEY;
  }
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.join(HERE, '..', 'bin', 'stdio.js')],
    env,
    stderr: 'inherit',
  });
  const client = new Client({ name: 'webdiet-local', version: '1.0.0' });
  await client.connect(transport);
  const call = async (name, args) => {
    const r = await client.callTool({ name, arguments: args || {} }, undefined, { timeout: 240000 });
    if (r.structuredContent) return { ...r.structuredContent, _isError: !!r.isError, _text: (r.content || []).map((c) => c.text || '').join('\n') };
    const txt = (r.content || []).map((c) => c.text || '').join('\n');
    if (r.isError) throw new Error(txt || ('ferramenta ' + name + ' falhou'));
    return { _text: txt };
  };
  return {
    client,
    ultimoTipo: () => call('ultimo_tipo_post', {}),
    searchArticles: (query, sinceMonths = 6, n = 8) => call('search_articles', { query, since_months: sinceMonths, n }),
    readArticle: (args) => call('read_article', args),
    createPost: (args) => call('create_post', args),
    async close() { try { await client.close(); } catch { /* já fechou */ } },
  };
}
