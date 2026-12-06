// Refinamento estético dos carrosséis — lado MCP (sem rede).
// Fixtures do Victor: creatina (Front. Nutr. 2026, 60+) e potássio (JAHA 2026).
// A foto tem que combinar com o público do estudo, o crédito CC BY vai para a capa
// e o guia de estilo documenta a paleta única e as regras dos slides de dados.
//   node test/refinamento-estetico.mjs
import assert from 'node:assert';
import { populationTerms, withAudienceQuery, pickPhoto, applyPhotoChoice, photoQueryFromArticle } from '../src/compose.js';
import { scoreAudience } from '../src/photos.js';
import { styleGuide, artigoCarrosselPrompt } from '../src/style.js';
import { validate } from '../src/schema.js';

let n = 0; const ok = (c, m) => { assert(c, m); n++; };

const ART_CREATINA = {
  titulo: 'Effects of resistance training combined with creatine supplementation on muscle strength, physical function, and muscle mass in older adults: a systematic review and three-level meta-analysis',
  palavras: ['creatine', 'resistance training', 'older adults', 'muscle strength'],
  resumo: 'Eleven randomized trials compared resistance training with creatine versus training alone in adults aged 60 years or older.',
  extraido: { populacao: ['11 randomized trials with adults aged 60 years or older'], n: '11 ensaios', duracao: '', resultados_com_numeros: [], limitacoes_declaradas: [] },
};
const ART_POTASSIO = {
  titulo: 'Oral Potassium Supplementation Lowers Clinic Blood Pressure in Untreated Primary Hypertension—Systematic Review and Meta-Analysis of Randomized Trials',
  palavras: ['potassium', 'blood pressure', 'hypertension'],
  resumo: 'Nineteen trials (803 participants) with untreated primary hypertension compared oral potassium with placebo.',
  extraido: { populacao: ['803 adults with untreated primary hypertension'], n: '803', duracao: '4 semanas', resultados_com_numeros: [], limitacoes_declaradas: [] },
};

// 1. público do estudo
const pubC = populationTerms(ART_CREATINA);
ok(pubC.includes('elderly'), 'creatina: população inclui idosos (older adults / 60+)');
const pubP = populationTerms(ART_POTASSIO);
ok(!pubP.includes('elderly') && !pubP.includes('children'), 'potássio: nenhum falso positivo de público (só adultos, sem idade)');
ok(withAudienceQuery(photoQueryFromArticle(ART_CREATINA), pubC).includes('elderly people'), 'creatina: a busca por público entra como alternativa na consulta da foto');
ok(!withAudienceQuery(photoQueryFromArticle(ART_POTASSIO), pubP).includes('elderly'), 'potássio: sem busca por público quando o estudo não tem público específico');
ok(withAudienceQuery('strength training', []) === 'strength training', 'consulta: sem público, a consulta não muda');

// 2. pontuação por público
const fotoIdosa = { titulo: 'Elderly woman lifting dumbbells in a gym', autor: 'Shixart1985', licenca: 'CC BY 2.0', largura: 1920, altura: 1280 };
const fotoJovem = { titulo: 'Young woman lifting dumbbells in a gym', autor: 'Shixart1985', licenca: 'CC BY 2.0', largura: 1920, altura: 1280 };
const fotoGrupo = { titulo: 'Group of friends training at the gym', autor: 'Shixart1985', licenca: 'CC BY 2.0', largura: 1920, altura: 1280 };
ok(scoreAudience(fotoIdosa, ['elderly']) > 0, 'foto idosa pontua positivo para estudo com idosos');
ok(scoreAudience(fotoJovem, ['elderly']) < 0, 'foto jovem pontua negativo para estudo com idosos (young woman)');
ok(scoreAudience(fotoGrupo, ['elderly']) < 0, 'foto com mais de uma pessoa pontua negativo (group)');
ok(scoreAudience(fotoIdosa, []) === 0, 'sem público, a pontuação por público é zero');

// 3. pickPhoto prefere a foto do público — mesmo atrás na ordem de busca
const escolha = pickPhoto([fotoJovem, fotoIdosa], false, ['elderly']);
ok(escolha === fotoIdosa, 'pickPhoto: a foto de idosa vence a de jovem, mesmo em segundo na busca');
const escolhaGrupo = pickPhoto([fotoGrupo, fotoIdosa], false, ['elderly']);
ok(escolhaGrupo === fotoIdosa, 'pickPhoto: uma só pessoa vence o grupo');
const semPublico = pickPhoto([fotoJovem, fotoIdosa], false, []);
ok(semPublico === fotoJovem, 'pickPhoto: sem público, vale a ordem de busca (nada muda para posts sem público)');

// 4. crédito na capa
const specCCBY = {};
applyPhotoChoice(specCCBY, { url: 'https://exemplo/foto.jpg', credito: 'Foto: Shixart1985 / Wikimedia Commons, CC BY 2.0', exige_credito: true });
ok(specCCBY.foto === 'https://exemplo/foto.jpg', 'crédito: foto aplicada no spec');
ok(specCCBY.credito === 'Foto: Shixart1985 / Wikimedia Commons, CC BY 2.0', 'crédito: crédito aplicado no spec');
ok(specCCBY.creditoNaArte === true, 'crédito: CC BY liga creditoNaArte (o crédito aparece na capa)');
const specCC0 = {};
applyPhotoChoice(specCC0, { url: 'https://exemplo/foto0.jpg', credito: 'Foto: Autor / Wikimedia Commons, CC0', exige_credito: false });
ok(specCC0.creditoNaArte !== true, 'crédito: CC0 não liga creditoNaArte');
const specComCredito = { credito: 'Foto: Outro / Wikimedia Commons, CC BY 2.0' };
applyPhotoChoice(specComCredito, { url: 'https://exemplo/foto2.jpg', credito: 'Foto: Novo / Wikimedia Commons, CC BY 2.0', exige_credito: true });
ok(specComCredito.credito === 'Foto: Outro / Wikimedia Commons, CC BY 2.0', 'crédito: crédito existente no spec não é sobrescrito');
ok(specComCredito.creditoNaArte === true, 'crédito: mesmo com crédito próprio, CC BY liga creditoNaArte');
// o flag sobrevive à validação do schema (a capa do app o lê)
const specValido = { tema: 'webdiet', layout: 'sobre', swatch: 'grafite', miolo: 'claro', formato: 'post', handle: '@webdiet.com.br', foto: 'https://exemplo/foto.jpg', credito: 'Foto: Shixart1985 / Wikimedia Commons, CC BY 2.0', creditoNaArte: true, capa: { tag: 'Estudo · Front. Nutr. 2026', headline: 'Creatina + treino em idosos: ganho *modesto* de força', sub: 'Meta-análise de 11 ensaios' }, slides: [{ tipo: 'fonte', tag: 'Fonte e limites', titulo: 'De onde vem *isso*', citacao: 'Yao L et al. Front Nutr. 2026. doi:10.3389/fnut.2026.1919884', limites: ['Efeito pequeno.'], cta: 'Salve' }] };
ok(validate('carrossel', specValido).ok, 'schema: carrossel com creditoNaArte true valida');

// 5. guia de estilo documenta o refinamento
const marca = styleGuide('marca');
ok(marca.includes('#F4EFE6'), 'guia: paleta única documenta o papel claro #F4EFE6 do miolo');
ok(marca.includes('SÓ dados'), 'guia: coral é SÓ dados (não acento da marca)');
ok(marca.includes('#126064') === false || /saíram do sistema/.test(marca), 'guia: petróleo sai do sistema (ou é citado como removido)');
const texto = styleGuide('texto');
ok(texto.includes('creditoNaArte'), 'guia: regras de texto citam creditoNaArte');
ok(texto.includes('população'), 'guia: regras de texto citam a foto coerente com a população');
const esquema = styleGuide('esquema');
ok(esquema.includes('Foto e paleta'), 'guia: esquema tem a seção Foto e paleta');
ok(esquema.includes('barras proporcionais'), 'guia: esquema documenta barras proporcionais no slide de dados');
ok(esquema.includes('"creditoNaArte": true'), 'guia: esquema documenta creditoNaArte true para CC BY/BY-SA');
const p0 = artigoCarrosselPrompt({});
ok(p0.includes('população do estudo'), 'prompt: o fluxo do artigo cita a foto coerente com a população');
ok(p0.includes('crédito na capa'), 'prompt: o fluxo do artigo cita o crédito na capa');

console.log(`refinamento-estetico tests OK (${n} checks)`);
