// Testa o link curto: com LINK_MAX baixo e PUBLIC_URL definido, o create_post hospeda o spec e devolve #tipo?specUrl=…
//   PORT=8787 LINK_MAX=1500 PUBLIC_URL=https://seu-servidor node bin/http.js   e depois   node test/specurl-test.mjs http://localhost:8787
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { EXAMPLE_GLP1 } from '../src/style.js';
const base = process.argv[2] || 'http://localhost:8787';
const c = new Client({ name: 'specurl-test', version: '1' }); await c.connect(new StreamableHTTPClientTransport(new URL(base + '/mcp')));
const r = await c.callTool({ name: 'create_post', arguments: { type: 'carrossel', spec: EXAMPLE_GLP1, check_render: false } }, undefined, { timeout: 120000 });
const s = r.structuredContent; await c.close();
const m = decodeURIComponent((s.link.match(/specUrl=([^&]+)/) || [])[1] || '').match(/\/s\/([a-f0-9]+)\.json$/);
const served = m ? await (await fetch(`${base}/s/${m[1]}.json`)).json() : null;
const ok = s.link_via.startsWith('specUrl') && served && served.capa.headline === EXAMPLE_GLP1.capa.headline;
console.log(ok ? '✔' : '✘', `link via ${s.link_via}, ${s.link_length} caracteres: ${s.link}`);
console.log(ok ? '✔' : '✘', `GET /s/${m && m[1]}.json devolve o spec (${served ? served.slides.length + ' slides' : 'nada'})`);
process.exit(ok ? 0 : 1);
