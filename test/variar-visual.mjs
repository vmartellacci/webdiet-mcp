// v1.7: o fluxo de geração varia o visual — nunca o combo fixo sobre/grafite/claro/post.
// O Victor viu os dois posts do dia (creatina e potássio) saírem idênticos. A pergunta antes de
// gerar cobre o visual (layout, variante, formato) e, quando ele não escolhe, o servidor varia
// sozinho (hash da manchete: o mesmo post sempre sai igual, posts diferentes variam).
// Valores só os válidos no app (spec.js): carrossel/cartão formato post|story (quadrado só no texto).
//   node test/variar-visual.mjs
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { artigoCarrosselPrompt, styleGuide, EXAMPLE_GLP1 } from '../src/style.js';
import { createPost, varyVisual } from '../src/compose.js';

let n = 0; const ok = (c, m) => { assert(c, m); n++; };

const ART = {
  titulo: 'Resistance exercise to attenuate lean mass loss during tirzepatide therapy for obesity',
  citacao: 'Green DJ, Haynes A, Underwood DR et al. Resistance exercise to attenuate lean mass loss during tirzepatide therapy for obesity: a randomized controlled trial. Nature Medicine, nov. 2026. doi:10.1038/s41591-026-04752-5',
  desenho: 'ensaio clínico randomizado', forca_evidencia: 9,
  etiqueta_capa: 'Estudo · Nature Medicine 2026', url: 'https://doi.org/10.1038/s41591-026-04752-5',
  resumo: '120 adultos com obesidade usaram tirzepatida por 40 semanas.',
  extraido: { n: '120', duracao: '40 semanas', resultados_com_numeros: [], limitacoes_declaradas: [] },
};
const LAYOUTS = ['sobre', 'cartao', 'faixa', 'tipografico'];
const SWATCHES = ['grafite', 'lima', 'verde', 'claro'];
const FORMATOS = ['post', 'story'];
const MIOLOS = ['claro', 'escuro'];
const combo = (s) => [s.layout, s.swatch, s.formato, s.miolo].join('/');

// 1. o prompt pergunta o visual e manda variar
const p0 = artigoCarrosselPrompt({});
for (const s of ['Sobre a foto', 'Cartão', 'Faixa', 'Tipográfico', 'Grafite', 'Lima', 'Verde', 'Claro', 'Post 1080×1350', 'Story 1080×1920', 'Quadrado 1080×1080 só no texto no traço', 'varie a cada post', 'nunca o combo padrão']) ok(p0.includes(s), 'prompt: contém "' + s + '"');
ok(styleGuide('esquema').includes('Visual: varie a cada post'), 'esquema: documenta a regra de variar o visual');
const serverSrc = readFileSync(new URL('../src/server.js', import.meta.url), 'utf8');
ok(serverSrc.includes('e o visual — layout (Sobre a foto, Cartão, Faixa ou Tipográfico)'), 'server: instructions pedem o visual');
ok(serverSrc.includes('varie a cada post'), 'server: instructions mandam variar');

// 2. varyVisual: determinístico, só preenche o que falta, só valores válidos, e varia entre posts
const a = varyVisual('carrossel', { foto: 'https://x/y.jpg' }, 'Tirzepatida emagrece');
const a2 = varyVisual('carrossel', { foto: 'https://x/y.jpg' }, 'Tirzepatida emagrece');
ok(JSON.stringify(a) === JSON.stringify(a2), 'varyVisual: o mesmo post sempre sai igual');
ok(LAYOUTS.includes(a.layout) && SWATCHES.includes(a.swatch) && FORMATOS.includes(a.formato) && MIOLOS.includes(a.miolo), 'varyVisual: só valores válidos no app');
const seeds = ['Tirzepatida emagrece', 'Creatina em idosos', 'Potássio oral protege o coração', 'Treino de força na sarcopenia', 'Proteína no café da manhã', 'Sono e glicemia'];
const combos = new Set(seeds.map((s) => combo(varyVisual('carrossel', { foto: 'https://x/y.jpg' }, s))));
ok(combos.size >= 3, 'varyVisual: 6 manchetes diferentes dão ' + combos.size + ' combos diferentes (não o mesmo sempre)');
ok(!combos.has('sobre/grafite/post/claro') || combos.size > 1, 'varyVisual: nem tudo cai no combo padrão');
const exp = varyVisual('carrossel', { foto: 'https://x/y.jpg', layout: 'faixa', swatch: 'lima', formato: 'story', miolo: 'escuro' }, 'Qualquer manchete');
ok(exp.layout === 'faixa' && exp.swatch === 'lima' && exp.formato === 'story' && exp.miolo === 'escuro', 'varyVisual: escolha explícita nunca é sobrescrita');
const semFoto = varyVisual('carrossel', {}, 'Sem foto');
ok(semFoto.layout === 'tipografico', 'varyVisual: sem foto, o layout vira tipográfico');
const txt = varyVisual('texto', { text: 'o tempo é o desenho' }, 'o tempo é o desenho');
ok(SWATCHES.includes(txt.variant) && ['sobre', 'cartao', 'faixa', 'limpo'].includes(txt.layout) && ['story', 'post', 'square'].includes(txt.format), 'varyVisual texto: só valores válidos (quadrado vale aqui)');

// 3. create_post: spec sem visual varia (e é determinístico); com visual explícito, respeita
const semVisual = JSON.parse(JSON.stringify(EXAMPLE_GLP1));
delete semVisual.layout; delete semVisual.swatch; delete semVisual.miolo; delete semVisual.formato; delete semVisual.textoModo;
let r1 = await createPost({ type: 'carrossel', tema: 'webdiet', spec: JSON.parse(JSON.stringify(semVisual)), article: ART, auto_photo: false }, {});
let r2 = await createPost({ type: 'carrossel', tema: 'webdiet', spec: JSON.parse(JSON.stringify(semVisual)), article: ART, auto_photo: false }, {});
ok(r1.status === 'ok' && r2.status === 'ok', 'create_post sem visual: status ok');
ok(combo(r1.spec) === combo(r2.spec), 'create_post sem visual: determinístico (mesma manchete, mesmo visual)');
ok(LAYOUTS.includes(r1.spec.layout) && SWATCHES.includes(r1.spec.swatch) && FORMATOS.includes(r1.spec.formato) && MIOLOS.includes(r1.spec.miolo), 'create_post sem visual: visual válido');
const comVisual = JSON.parse(JSON.stringify(EXAMPLE_GLP1));
Object.assign(comVisual, { layout: 'faixa', swatch: 'verde', formato: 'story', miolo: 'escuro' });
const r3 = await createPost({ type: 'carrossel', tema: 'webdiet', spec: comVisual, article: ART, auto_photo: false }, {});
ok(r3.status === 'ok' && r3.spec.layout === 'faixa' && r3.spec.swatch === 'verde' && r3.spec.formato === 'story' && r3.spec.miolo === 'escuro', 'create_post com visual: escolha explícita respeitada');

// 4. rascunho (só article): o visual do draft varia e o layout fica para a segunda chamada (depende da foto)
const r4 = await createPost({ type: 'carrossel', tema: 'webdiet', article: ART, auto_photo: false }, {});
ok(r4.status === 'precisa_texto', 'create_post rascunho: status precisa_texto');
ok(SWATCHES.includes(r4.draft.swatch) && FORMATOS.includes(r4.draft.formato), 'create_post rascunho: draft já varia variante e formato');
ok(!('layout' in r4.draft), 'create_post rascunho: layout fica para a segunda chamada (depende da foto)');
ok(r4.next.includes('não volte tudo para o padrão'), 'create_post rascunho: instrução cita não voltar ao padrão');

console.log(`variar-visual tests OK (${n} checks)`);
