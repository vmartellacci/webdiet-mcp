// Ponta a ponta no site AO VIVO, como um testador faria (a chave nunca aparece no log):
// 1) abre o link de convite no app publicado; 2) confere que a chave foi guardada e saiu da URL;
// 3) toca em "Copiar endereço" e pega o que foi copiado; 4) com esse endereço, conecta no Worker publicado
//    (initialize, tools/list, create_post) por Streamable HTTP; 5) abre o link do post no app e confere o desenho.
//   node test/live-convite-e2e.mjs <arquivo-do-convite> [pasta-saida]
import puppeteer from 'puppeteer-core';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { findChrome } from '../src/render-node.js';

const invite = readFileSync(process.argv[2], 'utf8').trim();
const OUT = process.argv[3] || 'test/resultados/ao-vivo'; mkdirSync(OUT, { recursive: true });
const key = (invite.match(/#convite=([A-Za-z0-9_-]+)/) || [])[1] || '';
const hide = (s) => String(s).split(key).join('<CHAVE>');
const fails = []; const ok = (c, m) => { console.log((c ? '  ✔ ' : '  ✘ ') + hide(m)); if (!c) fails.push(m); };

const b = await puppeteer.launch({ executablePath: findChrome(), headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await b.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await page.goto(invite + '', { waitUntil: 'networkidle2', timeout: 60000 }); await new Promise((r) => setTimeout(r, 1500));
ok(await page.evaluate(() => document.getElementById('badge').textContent) === 'v1.6', 'site ao vivo na v1.6');
ok(await page.evaluate((k) => localStorage.getItem('wd.mcp.convite') === k, key), 'convite guardou a chave no aparelho');
const href = await page.evaluate(() => location.href);
ok(!href.includes(key) && href.endsWith('#conectar'), 'a chave saiu da URL (ficou ' + href + ')');
ok(await page.evaluate(() => !document.getElementById('cHave').hidden && document.getElementById('cNeed').hidden), 'tela Conectar mostra o endereço pessoal');
ok(!(await page.evaluate(() => document.getElementById('cUrl').textContent)).includes(key), 'endereço na tela aparece mascarado');
await page.evaluate(() => { window.__cp = []; navigator.clipboard.writeText = (t) => { window.__cp.push(t); return Promise.resolve(); }; });
await page.evaluate(() => document.getElementById('toast').style.setProperty('display', 'none', 'important'));
await page.screenshot({ path: path.join(OUT, 'conectar-ao-vivo.png'), fullPage: true });
await page.tap('#cCopy'); await new Promise((r) => setTimeout(r, 300));
const copied = await page.evaluate(() => window.__cp[window.__cp.length - 1]);
ok(copied === 'https://webdiet-mcp.vmartellacci.workers.dev/mcp/' + key, 'Copiar endereço copiou ' + copied);
await b.close();

// 4) o endereço copiado funciona no Worker publicado
const T = () => { const t0 = Date.now(); return () => ((Date.now() - t0) / 1000).toFixed(1) + ' s'; };
const client = new Client({ name: 'teste-ao-vivo', version: '1.0.0' });
let t = T(); await client.connect(new StreamableHTTPClientTransport(new URL(copied)));
ok(client.getServerVersion().name === 'webdiet-posts', 'initialize → ' + client.getServerVersion().name + ' ' + client.getServerVersion().version + ' em ' + t());
const tools = (await client.listTools()).tools.map((x) => x.name);
ok(['create_post', 'read_article', 'search_articles', 'search_photos'].every((n) => tools.includes(n)), 'tools/list → ' + tools.join(', '));
const spec = JSON.parse(readFileSync(new URL('./fixtures/glp1-copy.json', import.meta.url)));
t = T(); const r = await client.callTool({ name: 'create_post', arguments: { type: 'carrossel', spec, article: '10.1038/s41591-026-04752-5' } });
const sc = r.structuredContent || {};
ok(!r.isError && sc.status === 'ok' && sc.link, 'create_post → ' + (sc.status || 'erro') + ', link de ' + String(sc.link || '').length + ' caracteres' + (sc.link && sc.link.includes('specUrl=') ? ' (via specUrl)' : '') + ', avisos: ' + (sc.warnings || []).length + ', em ' + t());
await client.close();
writeFileSync(path.join(OUT, 'link.txt'), sc.link + '\n'); writeFileSync(path.join(OUT, 'legenda.md'), (sc.caption || '') + '\n');

// 5) o link abre o post desenhado no app ao vivo
const rep = execFileSync('node', ['test/deeplink-check.mjs', path.join(OUT, 'link.txt'), OUT], { encoding: 'utf8', timeout: 180000 });
console.log(hide(rep.trim().split('\n').slice(-12).join('\n')));
ok(!errs.length, 'sem erros de JavaScript no app' + (errs.length ? ': ' + errs.join('; ') : ''));
console.log(fails.length ? fails.length + ' falha(s)' : 'Ponta a ponta ao vivo: tudo certo.');
process.exit(fails.length ? 1 : 0);
