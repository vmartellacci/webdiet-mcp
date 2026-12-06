// Teste ponta a ponta com o cliente oficial do SDK: lista e chama todas as ferramentas, prompts e recursos,
// e roda os dois fluxos "artigo → carrossel": (1) só um DOI; (2) uma busca por tema.
//   node test/client-test.mjs                              (stdio, sobe o servidor sozinho)
//   node test/client-test.mjs http://localhost:8787/mcp    (Streamable HTTP)
//   node test/client-test.mjs http://localhost:8787/sse    (SSE legado)
//   QUICK=1 pula os fluxos de artigo; SKIP_RENDER=1 pula a prévia em imagem.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { EXAMPLE_GLP1 } from '../src/style.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const target = process.argv[2] || 'stdio';
// chave: na URL (/mcp/<chave>) ou num arquivo (WEBDIET_KEY_FILE) enviado como Authorization: Bearer. Nunca aparece no log.
const KEY = process.env.WEBDIET_KEY_FILE ? readFileSync(process.env.WEBDIET_KEY_FILE, 'utf8').trim() : '';
const shown = target.replace(/\/mcp\/[^/?#]+/, '/mcp/<CHAVE>');
const OUT = path.join(HERE, 'resultados', target === 'stdio' ? 'stdio' : (new URL(target).port || 'remoto') + (target.endsWith('/sse') ? '-sse' : '-mcp'));
mkdirSync(OUT, { recursive: true });
const fx = (f) => JSON.parse(readFileSync(path.join(HERE, 'fixtures', f), 'utf8'));
let fails = 0;
const ok = (c, m) => { console.log((c ? '  ✔ ' : '  ✘ ') + m); if (!c) fails++; };
const T = () => { const t0 = Date.now(); return () => ((Date.now() - t0) / 1000).toFixed(1) + ' s'; };

const transport = target === 'stdio'
  ? new StdioClientTransport({ command: process.execPath, args: [path.join(HERE, '..', 'bin', 'stdio.js')], env: { ...process.env }, stderr: 'inherit' })
  : target.endsWith('/sse') ? new SSEClientTransport(new URL(target)) : new StreamableHTTPClientTransport(new URL(target), KEY ? { requestInit: { headers: { Authorization: 'Bearer ' + KEY } } } : undefined);
const client = new Client({ name: 'webdiet-test', version: '1.0.0' });
await client.connect(transport);
const call = (name, args) => client.callTool({ name, arguments: args }, undefined, { timeout: 180000 });
console.log(`Conectado (${shown}${KEY ? ', com Bearer' : ''}) a ${client.getServerVersion().name} ${client.getServerVersion().version}`);

const { tools } = await client.listTools();
console.log('Ferramentas:', tools.map((t) => t.name).join(', '));
const BASIC = ['webdiet_style_guide', 'search_articles', 'read_article', 'search_photos', 'create_post', 'caption_template'];
ok(BASIC.every((n) => tools.some((t) => t.name === n)), 'tools/list traz as 6 ferramentas básicas');
const hasRender = tools.some((t) => t.name === 'render_post');

const g = await call('webdiet_style_guide', {});
ok(/#DBE826/.test(g.content[0].text) && /Limites para caber/.test(g.content[0].text), `webdiet_style_guide (${g.content[0].text.length} caracteres: paleta, esquema e limites)`);

let t = T(); const p = await call('search_photos', { query: 'woman lifting weights gym|healthy salad bowl', n: 4 });
ok(!p.isError && p.structuredContent.fotos.length >= 1, `search_photos → ${p.structuredContent.fotos.length} fotos (${p.structuredContent.fotos.map((f) => f.licenca).join(', ')}) em ${t()}`);

const c = await call('create_post', { type: 'carrossel', spec: EXAMPLE_GLP1, check_render: false });
ok(!c.isError && /#carrossel\?spec=/.test(c.structuredContent.link), `create_post (spec completo) → link de ${c.structuredContent.link.length} caracteres`);
writeFileSync(path.join(OUT, 'link-glp1-exemplo.txt'), c.structuredContent.link + '\n');

const bad = await call('create_post', { type: 'carrossel', spec: { capa: { headline: 'x'.repeat(120) }, slides: [{ tipo: 'lista', titulo: 'ok', itens: ['a'.repeat(140), 'b'] }] }, auto_photo: false });
ok(bad.isError && /capa\.headline: 120 caracteres, máximo 75/.test(bad.content[0].text) && /itens\[0\]/.test(bad.content[0].text), 'create_post recusa texto que não cabe, dizendo campo e quanto cortar');

const tx = await call('create_post', { type: 'texto', spec: { text: 'Comida de verdade cabe no *prato* e na rotina', layout: 'cartao', format: 'post' }, auto_photo: false });
ok(!tx.isError && /#texto\?spec=/.test(tx.structuredContent.link), 'create_post texto (Texto no Traço)');
writeFileSync(path.join(OUT, 'link-texto.txt'), tx.structuredContent.link + '\n');

const cap = await call('caption_template', { gancho: 'Treino de força preservou 1,09 kg de massa magra.', hashtags: ['glp1'] });
ok(/1,09 kg/.test(cap.content[0].text) && /\{\{/.test(cap.content[0].text), 'caption_template');

const { prompts } = await client.listPrompts();
ok(['artigo_carrossel', 'post_cientifico'].every((n) => prompts.some((x) => x.name === n)), 'prompts: ' + prompts.map((x) => x.name).join(', '));
const pr = await client.getPrompt({ name: 'artigo_carrossel', arguments: { artigo: '10.1038/s41591-026-04752-5' } });
ok(/read_article/.test(pr.messages[0].content.text) && /create_post/.test(pr.messages[0].content.text), 'prompt artigo_carrossel');
const { resources } = await client.listResources();
ok(resources.length >= 4, 'resources: ' + resources.map((r) => r.uri).join(', '));

if (!process.env.QUICK) {
  console.log('\nFluxo 1: só o DOI → carrossel');
  const DOI = '10.1038/s41591-026-04752-5';
  t = T(); const ra = await call('read_article', { id: DOI });
  const a = ra.structuredContent;
  ok(!ra.isError && /Nature Medicine/.test(a.revista) && a.extraido.resultados_com_numeros.some((s) => /1\.09 kg/.test(s)), `read_article(${DOI}) → ${a.desenho}, n=${a.extraido.n}, ${a.extraido.duracao}, ${a.numeros_do_artigo.length} números, em ${t()}`);
  t = T(); const d = await call('create_post', { type: 'carrossel', article: DOI });
  ok(d.structuredContent.status === 'precisa_texto' && d.structuredContent.draft.slides[3].citacao.includes('doi:10.1038'), `create_post só com o DOI → rascunho com etiqueta "${d.structuredContent.draft.capa.tag}" e citação, em ${t()}`);
  t = T(); const r1 = await call('create_post', { type: 'carrossel', spec: fx('glp1-copy.json'), article: DOI, photo_query: 'woman lifting dumbbells gym' });
  const s1 = r1.structuredContent;
  ok(!r1.isError && s1.status === 'ok' && s1.spec.foto && s1.spec.capa.tag && s1.spec.slides[4].citacao, `create_post(texto pt-BR + DOI) → foto automática, etiqueta, citação; ${s1.link_length} caracteres via ${s1.link_via}; avisos: ${s1.warnings.length}; em ${t()}`);
  if (s1.warnings.length) console.log('    avisos:', s1.warnings.join(' | '));
  ok(/Fonte: Green DJ/.test(s1.caption) && /Foto:/.test(s1.caption), 'legenda pronta com citação e crédito');
  writeFileSync(path.join(OUT, 'link-doi-glp1.txt'), s1.link + '\n'); writeFileSync(path.join(OUT, 'legenda-doi-glp1.md'), s1.caption + '\n');

  console.log('\nFluxo 2: busca por tema → carrossel');
  t = T(); const sa = await call('search_articles', { query: 'ultra-processed food type 2 diabetes risk', since_months: 8, n: 6 });
  const arts = sa.structuredContent.artigos;
  ok(!sa.isError && arts.length >= 3, `search_articles → ${arts.length} artigos em ${t()}: ${arts.map((x) => x.desenho).join(', ')}`);
  const pick = arts.find((x) => /systematic review of ultra-processed food subtypes/i.test(x.titulo)) || arts[0];
  t = T(); const rb = await call('read_article', { id: pick.doi || pick.pmid });
  ok(!rb.isError && rb.structuredContent.extraido.resultados_com_numeros.length > 3, `read_article(${pick.doi}) → ${rb.structuredContent.origem}; ${rb.structuredContent.extraido.limitacoes_declaradas.length} limitações literais; em ${t()}`);
  t = T(); const r2 = await call('create_post', { type: 'carrossel', spec: fx('upf-spec.json'), article: pick.doi, photo_query: 'sausages processed meat|fast food burger fries' });
  const s2 = r2.structuredContent;
  ok(!r2.isError && s2.status === 'ok', `create_post(busca) → ${s2.status} ${r2.isError ? r2.content[0].text : s2.summary}; em ${t()}`);
  if (s2.warnings && s2.warnings.length) console.log('    avisos:', s2.warnings.join(' | '));
  if (s2.link) { writeFileSync(path.join(OUT, 'link-busca-upf.txt'), s2.link + '\n'); writeFileSync(path.join(OUT, 'legenda-busca-upf.md'), s2.caption + '\n'); }
}

if (hasRender && !process.env.SKIP_RENDER) {
  t = T(); const r = await call('render_post', { type: 'carrossel', spec: EXAMPLE_GLP1, max_width: 540 });
  const imgs = (r.content || []).filter((x) => x.type === 'image');
  imgs.forEach((im, i) => writeFileSync(path.join(OUT, `previa-glp1-${String(i + 1).padStart(2, '0')}.jpg`), Buffer.from(im.data, 'base64')));
  ok(!r.isError && imgs.length === 6 && !/VAZANDO/.test(r.content[0].text), `render_post carrossel → ${imgs.length} imagens, sem vazamento, em ${t()}`);
} else console.log('  · render_post não disponível aqui' + (process.env.SKIP_RENDER ? ' (SKIP_RENDER)' : ''));

await client.close();
console.log(fails ? `\n${fails} falha(s)` : '\nTudo certo.');
process.exit(fails ? 1 : 0);
