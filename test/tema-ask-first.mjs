// v1.7: antes de gerar, a IA pergunta o FORMATO — e o "tema" é VivioMed, sempre
// (só outro tema se o Victor pedir). O MCP nunca assume WebDiet nem carrossel.
// Fixture do Victor (potássio oral / JAHA 2026): o spec veio com handle "@viviomed" mas SEM
// o campo "tema", e o app caiu em WebDiet. Aqui o servidor tem que emitir "tema":"viviomed"
// quando o tema escolhido for VivioMed (e "webdiet" quando for WebDiet).
// Roda sem rede: createPost com article em objeto e auto_photo:false.
//   node test/tema-ask-first.mjs
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { validate } from '../src/schema.js';
import { artigoCarrosselPrompt, styleGuide, EXAMPLE_GLP1 } from '../src/style.js';
import { createPost } from '../src/compose.js';
import { decodeSpec } from '../src/link.js';

let n = 0; const ok = (c, m) => { assert(c, m); n++; };

const CAPA = { tag: 'Estudo · JAHA 2026', headline: 'Potássio oral *protege* o coração?', sub: 'Adultos, potássio na dieta e suplemento' };
const ART = {
  titulo: 'Resistance exercise to attenuate lean mass loss during tirzepatide therapy for obesity',
  citacao: 'Green DJ, Haynes A, Underwood DR et al. Resistance exercise to attenuate lean mass loss during tirzepatide therapy for obesity: a randomized controlled trial. Nature Medicine, nov. 2026. doi:10.1038/s41591-026-04752-5',
  desenho: 'ensaio clínico randomizado', forca_evidencia: 9,
  etiqueta_capa: 'Estudo · Nature Medicine 2026', url: 'https://doi.org/10.1038/s41591-026-04752-5',
  resumo: '120 adultos com obesidade usaram tirzepatida por 40 semanas.',
  extraido: { n: '120', duracao: '40 semanas', resultados_com_numeros: [], limitacoes_declaradas: [] },
};
// Fixture do Victor, como o MCP emitiu: handle "@viviomed", SEM o campo "tema".
const FIXTURE_POTASSIO = {
  estilo: 'ofit', layout: 'sobre', swatch: 'grafite', miolo: 'claro', formato: 'post', textoModo: 'auto',
  handle: '@viviomed', credito: 'Foto: Wikimedia Commons, CC BY 2.0',
  foto: 'https://upload.wikimedia.org/wikipedia/commons/thumb/1/2f/Banana.jpg/1920px-Banana.jpg',
  capa: CAPA,
  slides: [
    { tipo: 'texto', tag: 'O achado', titulo: 'Mais potássio, *menos* eventos', corpo: 'O estudo acompanhou adultos e comparou ingestão de potássio com eventos cardiovasculares.', foto: false },
    { tipo: 'fonte', tag: 'Fonte e limites', titulo: 'De onde vem *isso*', citacao: 'Autor et al. J Am Heart Assoc. 2026. doi:10.1161/JAHA.2026.000000', limites: ['Efeito estimado a partir de dados observacionais.'], cta: 'Salve e envie pra um colega' },
  ],
};

// 1. schema aceita "tema" (cartao/carrossel) e "theme":"viviomed" (texto); rejeita valor inválido
ok(validate('cartao', { tema: 'viviomed', capa: CAPA }).ok, 'schema: cartao aceita tema viviomed');
ok(validate('carrossel', { tema: 'viviomed', capa: CAPA, slides: FIXTURE_POTASSIO.slides }).ok, 'schema: carrossel aceita tema viviomed');
ok(!validate('carrossel', { tema: 'foo', capa: CAPA, slides: FIXTURE_POTASSIO.slides }).ok, 'schema: tema inválido é rejeitado');
ok(validate('texto', { text: 'o potássio protege o coração', theme: 'viviomed' }).ok, 'schema: texto aceita theme viviomed');
ok(!validate('texto', { text: 'frase', theme: 'foo' }).ok, 'schema: theme inválido é rejeitado');
ok(styleGuide('esquema').includes('"tema": "webdiet" | "viviomed"'), 'esquema: documenta o campo tema');

// 2. o prompt do fluxo pergunta o FORMATO antes de gerar; o tema é VivioMed, sempre
const p0 = artigoCarrosselPrompt({});
for (const s of ['PERGUNTE ANTES DE GERAR', 'VivioMed (sempre', 'carrossel científico', 'post com cartão', 'texto no traço', 'nunca assuma o formato']) ok(p0.includes(s), 'prompt sem marca: contém "' + s + '"');
ok(p0.includes('da VivioMed'), 'prompt sem marca: abertura é VivioMed');
ok(!p0.includes('qual tema da marca'), 'prompt sem marca: não pergunta o tema');
const pV = artigoCarrosselPrompt({ marca: 'viviomed' });
ok(pV.includes('da VivioMed'), 'prompt marca viviomed: abertura é VivioMed');
ok(pV.includes('Tema escolhido pelo usuário: viviomed'), 'prompt marca viviomed: registra o tema escolhido');
const pW = artigoCarrosselPrompt({ marca: 'webdiet' });
ok(pW.includes('da WebDiet (@webdiet.com.br)'), 'prompt marca webdiet: abertura é WebDiet');

// 3. create_post emite "tema" no spec e no link — mesmo quando o spec não traz tema (caso do Victor)
const specSemTema = JSON.parse(JSON.stringify(FIXTURE_POTASSIO));
let r = await createPost({ type: 'carrossel', tema: 'viviomed', spec: specSemTema, article: ART, auto_photo: false }, {});
ok(r.status === 'ok', 'create_post viviomed: status ok (erros: ' + (r.errors || []).join('; ') + ')');
ok(r.spec.tema === 'viviomed', 'create_post viviomed: spec.tema é viviomed');
ok(r.spec.handle !== '@webdiet.com.br', 'create_post viviomed: spec não carimba a arroba WebDiet');
ok(!r.caption.includes('#webdiet'), 'create_post viviomed: legenda sem #webdiet');
const decoded = decodeSpec(r.link.match(/#\w+\?spec=([^&]+)/)[1]);
ok(decoded.tema === 'viviomed', 'create_post viviomed: o link carrega tema viviomed');
ok(decoded.handle !== '@webdiet.com.br', 'create_post viviomed: o link não carrega a arroba WebDiet');

r = await createPost({ type: 'carrossel', tema: 'webdiet', spec: JSON.parse(JSON.stringify(EXAMPLE_GLP1)), article: ART, auto_photo: false }, {});
ok(r.status === 'ok', 'create_post webdiet: status ok');
ok(r.spec.tema === 'webdiet', 'create_post webdiet: spec.tema é webdiet');
ok(r.caption.includes('#webdiet'), 'create_post webdiet: legenda mantém #webdiet');

// 4. texto: o tema vira "theme" no spec
r = await createPost({ type: 'texto', tema: 'viviomed', spec: { text: 'o potássio protege o coração', mode: 'block' }, article: ART, auto_photo: false }, {});
ok(r.status === 'ok', 'create_post texto viviomed: status ok (erros: ' + (r.errors || []).join('; ') + ')');
ok(r.spec.theme === 'viviomed', 'create_post texto viviomed: spec.theme é viviomed');

// 5. rascunho (só article): o tema já vai no draft e na instrução de volta
r = await createPost({ type: 'carrossel', tema: 'viviomed', article: ART, auto_photo: false }, {});
ok(r.status === 'precisa_texto', 'create_post rascunho: status precisa_texto');
ok(r.draft.tema === 'viviomed', 'create_post rascunho: draft carrega tema viviomed');
ok(r.next.includes('viviomed'), 'create_post rascunho: instrução cita o tema');

// 6. o servidor instrui a IA: tema é VivioMed sempre; formato sempre perguntado (fonte do server.js)
const serverSrc = readFileSync(new URL('../src/server.js', import.meta.url), 'utf8');
ok(serverSrc.includes('O TEMA É VIVIOMED, SEMPRE'), 'server: instructions dizem VivioMed sempre');
ok(serverSrc.includes('pergunte ao usuário o tipo de post'), 'server: instructions mandam perguntar o formato');
ok(serverSrc.includes("tema: z.enum(['webdiet', 'viviomed'])"), 'server: create_post tem o parâmetro tema');
ok(!/na voz WebDiet/.test(serverSrc), 'server: nenhuma descrição diz "na voz WebDiet"');

console.log(`tema-ask-first tests OK (${n} checks)`);
