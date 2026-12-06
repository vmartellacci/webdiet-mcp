// SEMPRE perguntar o FORMATO; tema é VivioMed, sempre.
// "type" do create_post é OBRIGATÓRIO — a chamada é recusada sem ele, então a IA
// não consegue gerar sem perguntar o formato ao usuário. "tema" é opcional e o
// padrão é viviomed: só webdiet se o usuário pedir outro tema explicitamente.
// O prompt também não assume mais carrossel quando o tipo não foi informado.
// Roda sem rede (só zod + compose com article em objeto + texto do prompt).
//   node test/sempre-perguntar.mjs
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { CREATE_POST_INPUT } from '../src/server.js';
import { artigoCarrosselPrompt, styleGuide } from '../src/style.js';
import { createPost } from '../src/compose.js';

let n = 0; const ok = (c, m) => { assert(c, m); n++; };

const Schema = z.object(CREATE_POST_INPUT);
const ART = {
  titulo: 'Potássio oral e eventos cardiovasculares',
  citacao: 'Autor et al. J Am Heart Assoc. 2026. doi:10.1161/JAHA.2026.000000',
  desenho: 'ensaio clínico randomizado', forca_evidencia: 8,
  etiqueta_capa: 'Estudo · JAHA 2026', url: 'https://doi.org/10.1161/JAHA.2026.000000',
  resumo: 'Adultos acompanhados por potássio e eventos cardiovasculares.',
  extraido: { n: '100', duracao: '12 semanas', resultados_com_numeros: [], limitacoes_declaradas: [] },
};
const CAPA = { tag: 'Estudo · JAHA 2026', headline: 'Potássio oral *protege* o coração?', sub: 'Adultos, potássio na dieta e suplemento' };
const SPEC_SEM_TEMA = {
  estilo: 'ofit', layout: 'sobre', swatch: 'grafite', miolo: 'claro', formato: 'post', textoModo: 'auto',
  handle: '@webdiet.com.br', credito: 'Foto: Wikimedia Commons, CC BY 2.0',
  foto: 'https://upload.wikimedia.org/wikipedia/commons/thumb/1/2f/Banana.jpg/1920px-Banana.jpg',
  capa: CAPA,
  slides: [
    { tipo: 'texto', tag: 'O achado', titulo: 'Mais potássio, *menos* eventos', corpo: 'O estudo acompanhou adultos e comparou ingestão de potássio com eventos cardiovasculares.', foto: false },
    { tipo: 'fonte', tag: 'Fonte e limites', titulo: 'De onde vem *isso*', citacao: ART.citacao, limites: ['Efeito estimado a partir de dados observacionais.'], cta: 'Salve e envie pra um colega' },
  ],
};

// 1. "type" é obrigatório no create_post; "tema" é opcional (padrão viviomed)
ok(!Schema.safeParse({}).success, 'create_post: {} é recusado');
{
  const r = Schema.safeParse({});
  const paths = r.error.issues.map((i) => i.path.join('.'));
  ok(paths.includes('type'), 'create_post: {} falha por falta de type');
  ok(!paths.includes('tema'), 'create_post: {} NÃO falha por falta de tema (é opcional)');
}
ok(Schema.safeParse({ type: 'carrossel' }).success, 'create_post: só type passa (tema usa o padrão)');
ok(Schema.safeParse({ type: 'cartao', tema: 'viviomed' }).success, 'create_post: cartao+viviomed passam');
ok(Schema.safeParse({ type: 'texto', tema: 'webdiet' }).success, 'create_post: texto+webdiet passam (só se o usuário pedir)');
ok(!Schema.safeParse({ type: 'video', tema: 'viviomed' }).success, 'create_post: type inválido é recusado');
ok(!Schema.safeParse({ type: 'carrossel', tema: 'nanquim' }).success, 'create_post: tema inválido é recusado');

// 2. as descrições: type é obrigatório e manda perguntar; tema diz viviomed sempre
ok(/OBRIGATÓRIO/.test(CREATE_POST_INPUT.type.description), 'create_post: descrição de type diz OBRIGATÓRIO');
ok(/pergunte ao usuário/.test(CREATE_POST_INPUT.type.description), 'create_post: descrição de type manda perguntar');
ok(!/OBRIGATÓRIO/.test(CREATE_POST_INPUT.tema.description), 'create_post: descrição de tema NÃO diz OBRIGATÓRIO');
ok(/viviomed é o padrão, SEMPRE/.test(CREATE_POST_INPUT.tema.description), 'create_post: descrição de tema diz viviomed sempre');
ok(!/\(padrão\)/.test(CREATE_POST_INPUT.type.description), 'create_post: type não tem mais "padrão"');

// 3. o padrão efetivo é viviomed — no rascunho e no spec completo, sem tema
let r = await createPost({ type: 'carrossel', article: ART, auto_photo: false }, {});
ok(r.status === 'precisa_texto', 'padrão: rascunho sem tema pede texto');
ok(r.draft.tema === 'viviomed', 'padrão: rascunho sem tema é viviomed');
ok(r.next.includes('viviomed'), 'padrão: instrução de volta cita viviomed');
r = await createPost({ type: 'carrossel', spec: SPEC_SEM_TEMA, article: ART, auto_photo: false }, {});
ok(r.status === 'ok', 'padrão: spec sem tema é aceito');
ok(r.spec.tema === 'viviomed', 'padrão: spec sem tema vira viviomed');
r = await createPost({ type: 'carrossel', tema: 'webdiet', spec: SPEC_SEM_TEMA, article: ART, auto_photo: false }, {});
ok(r.spec.tema === 'webdiet', 'explícito: tema webdiet pedido é respeitado');

// 4. o prompt não assume carrossel quando o tipo não foi informado; tema é VivioMed
{
  const p = artigoCarrosselPrompt({});
  ok(!p.includes('Tipo: carrossel'), 'prompt sem tipo: não afirma carrossel');
  ok(p.includes('Tipo: (pergunte ao usuário — veja o passo 0)'), 'prompt sem tipo: Tipo manda perguntar');
  ok(p.includes('Tema da marca: VivioMed (sempre — só outro tema se o usuário pedir)'), 'prompt sem marca: tema é VivioMed sempre');
  ok(!p.includes('qual tema da marca'), 'prompt sem marca: não pergunta o tema');
  ok(p.includes('PERGUNTE ANTES DE GERAR'), 'prompt sem tipo: passo 0 existe');
  ok(p.includes('"<o tipo escolhido: carrossel, cartao ou texto>"'), 'prompt sem tipo: create_post usa o tipo escolhido');
  ok(p.includes('o spec do tipo que o usuário escolher'), 'prompt sem tipo: spec usa o tipo escolhido');
  ok(p.includes('tema: "viviomed"'), 'prompt sem marca: create_post usa viviomed');
}
{
  const p = artigoCarrosselPrompt({ tipo: 'cartao', marca: 'webdiet' });
  ok(p.includes('Tipo: cartao'), 'prompt cartao: Tipo é cartao');
  ok(p.includes('Tema escolhido pelo usuário: webdiet'), 'prompt webdiet: tema pedido é registrado');
  ok(p.includes('type: "cartao"'), 'prompt cartao: create_post usa cartao');
  ok(p.includes('tema: "webdiet"'), 'prompt webdiet: create_post usa webdiet');
  ok(p.includes('só a capa, sem slides'), 'prompt cartao: spec é só a capa');
}
{
  const p = artigoCarrosselPrompt({ tipo: 'texto', marca: 'viviomed' });
  ok(p.includes('uma frase curta com o achado'), 'prompt texto: spec é uma frase');
  ok(p.includes('type: "texto"'), 'prompt texto: create_post usa texto');
}

// 5. VivioMed já é o formato: o servidor diz à IA para NÃO pedir as regras da marca
// (a identidade é aplicada pelo app) e para NUNCA tratar o post como WebDiet.
// Foi assim que o Claude, ao ouvir "faça um post para o viviomed", perguntou se a
// VivioMed usava o padrão WebDiet ou tinha identidade própria, em vez de gerar.
{
  const serverSrc = readFileSync(new URL('../src/server.js', import.meta.url), 'utf8');
  ok(serverSrc.includes('VIVIOMED JÁ É O FORMATO'), 'server: instructions dizem VivioMed já é o formato');
  ok(serverSrc.includes('NÃO pergunte as regras da marca'), 'server: instructions proíbem pedir regras da marca');
  ok(serverSrc.includes('Nunca use @webdiet.com.br nem #webdiet num post VivioMed'), 'server: instructions proíbem marcas WebDiet no post VivioMed');
  ok(serverSrc.includes('NENHUM formato é o padrão'), 'server: instructions dizem que nenhum formato é padrão');
  const esquema = styleGuide('esquema');
  ok(esquema.includes('padrão "viviomed"'), 'guia: esquema diz que o padrão é viviomed');
  ok(!esquema.includes('padrão "webdiet"'), 'guia: esquema não diz mais que o padrão é webdiet');
  ok(!esquema.includes('Pergunte ao usuário antes de gerar'), 'guia: esquema não manda mais perguntar o tema');
  const p = artigoCarrosselPrompt({});
  ok(p.includes('NÃO pergunte as regras da marca'), 'prompt: passo 0 proíbe pedir regras da marca');
  ok(p.includes('Nunca use @webdiet.com.br nem #webdiet num post VivioMed'), 'prompt: passo 0 proíbe marcas WebDiet no post VivioMed');
}

console.log(`sempre-perguntar tests OK (${n} checks)`);
