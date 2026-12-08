// Fundo de textura (opt-in) nas ferramentas MCP: render_post e render_reels aceitam `fundo` e o repassam ao motor;
// valores perigosos são recusados antes de chegar ao PC. Motor falso em memória (sem rede).
import assert from 'node:assert';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createServer } from '../src/server.js';

let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const SPEC = { tema: 'viviomed', layout: 'tipografico', capa: { tag: 'Estudo · NEJM 2026', headline: 'Creatina aumenta a *força* em idosos', sub: '120 idosos, 12 semanas' } };
const calls = [];
const motor = { available: true, engineFor: () => 'viviomed', status: async () => ({ online: true }), statusAll: async () => ({ viviomed: { online: true, versao: '1.3.0' }, pessoal: { online: false } }),
  render: async (type, spec) => { calls.push({ type, spec });
    if (type === 'reels') return { ok: true, id: 'r1', avisos: [], tempos: { total: 1 }, expira_em: 'x', imagens: [{ n: 1, width: 1080, height: 1920, info: { tipo: 'reels', duracao_s: 8, cenas: 2, video: 'MP4' }, jpg: 'https://w/c.jpg', mp4: 'https://w/v.mp4' }], previews: [{ n: 1, data: Buffer.from('j').toString('base64') }] };
    return { ok: true, id: 'p1', app: { versao: 'v1.10' }, avisos: [], tempos: { total: 1 }, expira_em: 'x', imagens: [{ n: 1, width: 1080, height: 1350, info: { tipo: 'capa', fundo: { id: 'grafite-abstrato-post-1', veu: 0.1 } }, jpg: 'https://w/1.jpg' }], previews: [{ n: 1, data: Buffer.from('j').toString('base64') }] }; } };
const server = createServer({ motor, store: null }); const [a, b] = InMemoryTransport.createLinkedPair();
const c = new Client({ name: 't', version: '1' }); await Promise.all([server.connect(a), c.connect(b)]);
const call = (name, args) => c.callTool({ name, arguments: args });

// render_post
for (const fundo of ['auto', 'grafite-abstrato', 'material/madeira-escura', { preset: 'geometrico-lima', acento: 'arco', indice: 1 }, { arquivo: 'x.jpg' }, false]) {
  calls.length = 0; const r = await call('render_post', { type: 'cartao', spec: { ...SPEC, fundo } });
  ok(!r.isError && calls.length === 1 && JSON.stringify(calls[0].spec.fundo) === JSON.stringify(fundo), 'render_post repassa fundo ao motor: ' + JSON.stringify(fundo));
}
calls.length = 0; { const r = await call('render_post', { type: 'cartao', spec: SPEC }); ok(!r.isError && !('fundo' in calls[0].spec), 'sem fundo: nada é acrescentado'); }
for (const ruim of ['../../x', 'a b', { x: 1 }, { arquivo: '../x' }, 12, ['auto'], 'x'.repeat(200)]) {
  calls.length = 0; const r = await call('render_post', { type: 'cartao', spec: { ...SPEC, fundo: ruim } });
  ok(r.isError && calls.length === 0, 'render_post recusa fundo ruim sem chamar o motor: ' + JSON.stringify(ruim).slice(0, 40));
}
// render_reels
const CENAS = [{ tipo: 'capa', headline: 'Gancho *forte*' }, { tipo: 'texto', headline: 'Meça além da balança', fundo: false }];
calls.length = 0; { const r = await call('render_reels', { cenas: CENAS, fundo: 'grafite-abstrato' }); ok(!r.isError && calls[0].spec.fundo === 'grafite-abstrato' && calls[0].spec.cenas[1].fundo === false, 'render_reels: fundo padrão e fundo:false por cena chegam ao motor'); }
calls.length = 0; { const r = await call('render_reels', { cenas: [{ ...CENAS[0], fundo: 'material/pedra-escura' }, CENAS[1]] }); ok(!r.isError && calls[0].spec.cenas[0].fundo === 'material/pedra-escura' && !('fundo' in calls[0].spec), 'render_reels: fundo só numa cena'); }
calls.length = 0; { const r = await call('render_reels', { cenas: CENAS }); ok(!r.isError && !('fundo' in calls[0].spec), 'render_reels sem fundo: igual a antes'); }
calls.length = 0; { const r = await call('render_reels', { cenas: CENAS, fundo: '../../x' }); ok(r.isError && calls.length === 0, 'render_reels recusa fundo ruim'); }
console.log(`fundo-mcp tests OK (${n} checks)`); process.exit(0);
