import { makeRenderer, closeRenderer } from '../../src/render-node.js';
const R = makeRenderer();
const L = (n) => 'Coorte dinamarquesa com adultos e modelo ajustado para fatores de confusão relevantes. '.repeat(10).slice(0, n);
const bars = (k) => Array.from({ length: k }, (_, i) => ({ rotulo: 'Bebidas açucaradas', valor: 20 - i * 4, texto: '+20%' }));
for (const k of [2, 3, 4]) for (const rl of [40, 80]) {
  let best = 0;
  for (const n of [40, 60, 80, 100, 120, 150, 180, 220, 260]) {
    const spec = { estilo: 'ofit', layout: 'sobre', swatch: 'grafite', miolo: 'claro', formato: 'post', capa: { headline: 'x' }, slides: [{ tipo: 'dado', tag: 'Os números', numero: '+24%', rotulo: L(rl), barras: bars(k), corpo: L(n) }] };
    const r = await R('carrossel', spec, { maxWidth: 300, checkFit: true }); const i = r[1].info;
    if (!i.aviso && !i.overflow) best = n;
  }
  const spec2 = { estilo: 'ofit', capa: { headline: 'x' }, slides: [{ tipo: 'dado', tag: 'Os números', numero: '+24%', rotulo: L(rl), tabela: { cols: ['Só medicação', 'Com treino'], linhas: Array.from({ length: k + 1 }, () => ['Extensão de joelho', '−4,4 kg', '+5,9 kg']) }, corpo: '' }] };
  let bt = 0; for (const n of [40, 80, 120, 160, 200, 260]) { spec2.slides[0].corpo = L(n); const r = await R('carrossel', spec2, { maxWidth: 300 }); if (!r[1].info.aviso && !r[1].info.overflow) bt = n; }
  console.log(`barras=${k} rotulo=${rl}: corpo máx ≈ ${best} | tabela ${k + 1} linhas: corpo máx ≈ ${bt}`);
}
for (const n of [3, 4, 5]) for (const il of [70, 80, 95, 110]) {
  const spec = { estilo: 'ofit', capa: { headline: 'x' }, slides: [{ tipo: 'lista', tag: 'Na prática', titulo: 'O que levar pro *consultório*', itens: Array.from({ length: n }, () => L(il)) }] };
  const r = await R('carrossel', spec, { maxWidth: 300 }); console.log(`lista ${n}×${il}: ${r[1].info.overflow ? 'VAZA' : 'ok'}`);
}
await closeRenderer();
