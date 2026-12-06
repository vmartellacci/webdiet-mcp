// v1.7: intercalação do tipo de post — o feed não pode repetir o mesmo tipo
// duas vezes seguidas (só carrossel, só cartão ou só texto). O servidor
// registra o tipo do último post gerado (create_post) ou publicado (POST
// /instagram/publish) no KV e a ferramenta ultimo_tipo_post sugere o
// próximo na rotação carrossel → cartao → texto → carrossel. O tipo continua
// sendo sempre perguntado (obrigatório); a intercalação é a sugestão, não
// uma imposição. Roda sem rede: node test/intercalar-tipo.mjs
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createServer, ultimoTipoPost } from '../src/server.js';
import { proximoTipo, recordLastType, readLastType, ROTACAO_TIPOS } from '../src/hosting.js';
import { createPost } from '../src/compose.js';
import { artigoCarrosselPrompt } from '../src/style.js';

let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const memStore = () => { const m = new Map(); return { map: m, async put(k, v) { m.set(k, v); }, async get(k) { return m.has(k) ? m.get(k) : null; } }; };

// 1. a rotação é carrossel → cartao → texto → carrossel
ok(JSON.stringify(ROTACAO_TIPOS) === JSON.stringify(['carrossel', 'cartao', 'texto']), 'rotação: carrossel, cartao, texto');
ok(proximoTipo('carrossel') === 'cartao', 'rotação: carrossel → cartao');
ok(proximoTipo('cartao') === 'texto', 'rotação: cartao → texto');
ok(proximoTipo('texto') === 'carrossel', 'rotação: texto → carrossel (fecha o ciclo)');
ok(proximoTipo(null) === null, 'rotação: sem histórico, sem sugestão fixa');
ok(proximoTipo('') === null, 'rotação: vazio, sem sugestão fixa');
ok(proximoTipo('invalido') === null, 'rotação: valor inválido, sem sugestão fixa');

// 2. registrar e ler o último tipo (loja em memória, no formato do KV)
{
  const s = memStore();
  ok((await readLastType(s)) === null, 'loja vazia: sem histórico');
  ok((await readLastType(null)) === null, 'sem loja: sem histórico (não quebra)');
  await recordLastType(s, 'carrossel');
  ok((await readLastType(s)) === 'carrossel', 'registra carrossel');
  await recordLastType(s, 'texto');
  ok((await readLastType(s)) === 'texto', 'o último registrado vence');
  await recordLastType(s, 'invalido');
  ok((await readLastType(s)) === 'texto', 'tipo inválido não é registrado');
  await recordLastType(null, 'cartao');
  ok((await readLastType(s)) === 'texto', 'sem loja: registrar não quebra nem muda nada');
  await s.put('ultimo-tipo-post', 'não-json');
  ok((await readLastType(s)) === null, 'valor corrompido: volta a sem histórico');
}

// 3. create_post registra o tipo do post gerado
const CAPA = { tag: 'Estudo · JAHA 2026', headline: 'Potássio oral *protege* o coração?', sub: 'Adultos, potássio na dieta e suplemento' };
const ART = {
  titulo: 'Resistance exercise to attenuate lean mass loss during tirzepatide therapy for obesity',
  citacao: 'Green DJ, Haynes A, Underwood DR et al. Resistance exercise to attenuate lean mass loss during tirzepatide therapy for obesity: a randomized controlled trial. Nature Medicine, nov. 2026. doi:10.1038/s41591-026-04752-5',
  desenho: 'ensaio clínico randomizado', forca_evidencia: 9,
  etiqueta_capa: 'Estudo · Nature Medicine 2026', url: 'https://doi.org/10.1038/s41591-026-04752-5',
  resumo: '120 adultos com obesidade usaram tirzepatida por 40 semanas.',
  extraido: { n: '120', duracao: '40 semanas', resultados_com_numeros: [], limitacoes_declaradas: [] },
};
const SPEC_CARROSSEL = {
  estilo: 'ofit', layout: 'sobre', swatch: 'grafite', miolo: 'claro', formato: 'post', textoModo: 'auto',
  handle: '@viviomed', credito: 'Foto: Wikimedia Commons, CC BY 2.0',
  foto: 'https://upload.wikimedia.org/wikipedia/commons/thumb/1/2f/Banana.jpg/1920px-Banana.jpg',
  capa: CAPA,
  slides: [
    { tipo: 'texto', tag: 'O achado', titulo: 'Mais potássio, *menos* eventos', corpo: 'O estudo acompanhou adultos e comparou ingestão de potássio com eventos cardiovasculares.', foto: false },
    { tipo: 'fonte', tag: 'Fonte e limites', titulo: 'De onde vem *isso*', citacao: 'Autor et al. J Am Heart Assoc. 2026. doi:10.1161/JAHA.2026.000000', limites: ['Efeito estimado a partir de dados observacionais.'], cta: 'Salve e envie pra um colega' },
  ],
};
{
  const s = memStore();
  let r = await createPost({ type: 'carrossel', tema: 'viviomed', spec: JSON.parse(JSON.stringify(SPEC_CARROSSEL)), article: ART, auto_photo: false }, { store: s });
  ok(r.status === 'ok', 'create_post carrossel: status ok');
  ok((await readLastType(s)) === 'carrossel', 'create_post carrossel: último tipo é carrossel');
  r = await createPost({ type: 'texto', tema: 'viviomed', spec: { text: 'o potássio protege o coração', theme: 'viviomed' }, article: ART, auto_photo: false }, { store: s });
  ok(r.status === 'ok', 'create_post texto: status ok (erros: ' + (r.errors || []).join('; ') + ')');
  ok((await readLastType(s)) === 'texto', 'create_post texto: último tipo virou texto');
  const u = await ultimoTipoPost(s);
  ok(u.ultimo_tipo === 'texto' && u.sugestao === 'carrossel' && u.tem_historico === true, 'helper: depois de texto, sugere carrossel');
}

// 4. a ferramenta ultimo_tipo_post, chamada de verdade pelo cliente MCP
{
  const s = memStore();
  const server = createServer({ store: s });
  const [clientT, serverT] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'teste-intercalar', version: '1.0.0' });
  await server.connect(serverT);
  await client.connect(clientT);
  try {
    const { tools } = await client.listTools();
    ok(tools.some((t) => t.name === 'ultimo_tipo_post'), 'tools/list traz ultimo_tipo_post');
    let r = await client.callTool({ name: 'ultimo_tipo_post', arguments: {} });
    ok(r.structuredContent.ultimo_tipo === null && r.structuredContent.sugestao === null && r.structuredContent.tem_historico === false, 'ferramenta sem histórico: ultimo null, sugestao null');
    ok(/varie/i.test(r.content[0].text), 'ferramenta sem histórico: sugere variar');
    await recordLastType(s, 'carrossel');
    r = await client.callTool({ name: 'ultimo_tipo_post', arguments: {} });
    ok(r.structuredContent.ultimo_tipo === 'carrossel', 'ferramenta: último é carrossel');
    ok(r.structuredContent.sugestao === 'cartao', 'ferramenta: depois de carrossel, sugere cartao');
    ok(r.structuredContent.sugestao !== r.structuredContent.ultimo_tipo, 'ferramenta: nunca sugere o mesmo que o último');
    ok(/cartao/i.test(r.content[0].text), 'ferramenta: texto cita a sugestão');
    await recordLastType(s, 'cartao');
    r = await client.callTool({ name: 'ultimo_tipo_post', arguments: {} });
    ok(r.structuredContent.sugestao === 'texto', 'ferramenta: depois de cartao, sugere texto');
  } finally {
    await client.close();
    await server.close();
  }
}

// 5. instructions do servidor e passo 0 do prompt citam a intercalação
{
  const serverSrc = readFileSync(new URL('../src/server.js', import.meta.url), 'utf8');
  ok(serverSrc.includes('INTERCALE O TIPO'), 'server: instructions trazem INTERCALE O TIPO');
  ok(serverSrc.includes('ultimo_tipo_post'), 'server: instructions citam a ferramenta');
  ok(serverSrc.includes('nunca o mesmo tipo duas vezes seguidas'), 'server: instructions proíbem repetir o tipo');
  ok(serverSrc.includes("registerTool('ultimo_tipo_post'"), 'server: ferramenta registrada');
  const p = artigoCarrosselPrompt({});
  ok(p.includes('ultimo_tipo_post'), 'prompt: passo 0 cita a ferramenta');
  ok(p.includes('nunca o mesmo tipo duas vezes seguidas'), 'prompt: passo 0 proíbe repetir o tipo');
  ok(p.includes('carrossel → cartão → texto → carrossel'), 'prompt: passo 0 traz a rotação');
}

console.log(`intercalar-tipo tests OK (${n} checks)`);
