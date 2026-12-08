// create_post "num tiro só": artigo + rascunho → foto automática, layout, slide de fonte, validação de caber,
// checagem de números contra o artigo, link do app (ou specUrl) e legenda pronta.
import { validate, summarize, TYPE_TITLES, FIT } from './schema.js';
import { buildLink, buildSpecUrlLink } from './link.js';
import { searchPhotos, scoreAudience, packRejeita, QUALITY_BAR } from './photos.js';
import { pessoaNaFoto, ehViviomed } from './pessoas.js';
import { readArticle, numbersIn } from './articles.js';
import { captionTemplate } from './style.js';
import { hostSpec, recordLastType, DEFAULT_LINK_MAX } from './hosting.js';

const plain = (t) => String(t || '').replace(/[*|]/g, '').trim();
const STOP = new Set('a an the of in on for and or with without to by from among versus vs during after before effect effects impact association associations randomized randomised controlled trial study systematic review meta analysis cohort adults patients participants people individuals risk using based among older young'.split(' '));

/** Consulta de foto (em inglês) a partir do artigo: palavras do título e MeSH, sem jargão de método. */
export function photoQueryFromArticle(a) {
  const kw = (a.palavras || []).filter((k) => k.split(' ').length <= 3).slice(0, 3);
  const t = String(a.titulo || '').toLowerCase().replace(/[^a-z\s-]/g, ' ').split(/\s+/).filter((w) => w.length > 3 && !STOP.has(w)).slice(0, 4).join(' ');
  return [t, ...kw].filter(Boolean).join('|') || 'healthy food nutrition';
}

// Público do estudo, para a foto combinar com quem o estudo estudou (ex.: 60+ para
// estudo com idosos — nada de modelo jovem). Lê título, palavras-chave, resumo e a
// população extraída do artigo (articles.js: extraido.populacao).
const POPULATION_TERMS = [
  [/elder|older adults|aging|ageing|60\+|65\+|senior/i, ['elderly']],
  [/child|children|pediatr|infant|adolescen/i, ['children']],
  [/pregnan/i, ['pregnant']],
  [/women|female/i, ['women']],
  [/men\b|male/i, ['men']],
  [/athlet|gym|strength training|resistance training/i, ['athletes']],
];
export function populationTerms(a) {
  const hay = [a && a.titulo, a && (a.palavras || []).join(' '), a && a.resumo, a && a.extraido && a.extraido.populacao && a.extraido.populacao.join(' ')].filter(Boolean).join(' ');
  const out = [];
  for (const [re, terms] of POPULATION_TERMS) if (re.test(hay)) for (const t of terms) if (!out.includes(t)) out.push(t);
  return out;
}
// Busca em inglês por público, anexada como alternativa à consulta da foto.
const AUDIENCE_QUERIES = { elderly: 'elderly people', children: 'children', pregnant: 'pregnant woman', women: 'woman', men: 'man', athletes: 'athletes training' };
/** Anexa a busca por público como alternativa à consulta (searchPhotos separa por "|"). */
export function withAudienceQuery(q, audience) {
  return audience && audience.length ? q + '|' + audience.map((a) => AUDIENCE_QUERIES[a] || a).join('|') : q;
}

// Fotografia Vivio Med (pack + gosto do Victor): close-up editorial do OBJETO do tema, ou médicos reais em consultório
// de alto padrão; profundidade de campo rasa, luz natural e suave. Nunca corpo, balança, fita métrica, antes/depois,
// nem comida/fruta para tema de remédio ou treino. Sem candidata que passe a barra, o post sai tipográfico.
// Ordem importa: do objeto mais específico ao mais geral. Cada entrada: [detector do tema, consultas em inglês, rótulo].
const TOPIC_PHOTOS = [
  [/tirzepat|semaglut|retatrut|liraglut|dulaglut|glp-?1|ozempic|wegovy|mounjaro|zepbound|saxenda|incretin|anti-?obesity (drug|medic)/i, 'insulin pen|autoinjector|pen injector', 'caneta aplicadora', /\bpens?\b|inject|autoinject/i],
  [/insulin/i, 'insulin pen|autoinjector', 'caneta de insulina', /\bpens?\b|inject|autoinject/i],
  [/resistance|strength|muscle|lean mass|sarcopen|weight ?lifting|physical activity|exercis|training/i, 'dumbbell close up|dumbbells gym', 'halteres e equipamento', /dumbbell|kettlebell|barbell|weight/i],
  [/creatin|supplement|protein powder|whey|vitamin|omega|capsule/i, 'dietary supplement capsules|supplement bottle', 'suplemento', /supplement|capsule|pill|vitamin|bottle/i],
  [/sleep|circadian|insomn|bedtime/i, 'alarm clock bedside|alarm clock close up', 'despertador', /alarm clock|clock|bedside|bedroom|nightstand|night stand|\bbed\b/i],
  [/glucose|\bdiabet|glyc|hba1c|\bcgm\b/i, 'glucose meter|glucometer test strip', 'glicosímetro', /glucose|glucometer|blood sugar|diabetes test/i],
  [/blood pressure|hypertens|cardio|heart/i, 'blood pressure monitor|stethoscope', 'aparelho de pressão', /blood pressure|sphygmomanometer|stethoscope/i],
  // (removido 08/12: 'doctor patient consultation' trazia médicos e pacientes; o pack proíbe pessoas em fotos)
      [/ultra-?processed|fast food|sugar|beverage|soda|diet\b|nutrition|food intake|eating|meal|fasting|mediterranean/i, 'healthy meal plate close up|olive oil close up', 'alimento (tema de dieta)'],
  [/coffee|caffeine/i, 'coffee cup close up', 'café'],
];
// Tema → o que a foto pode ser. objeto: foto do OBJETO; comidaOk só quando o assunto é alimentação.
export function photoTopic(a, spec) {
  const hay = [a && a.titulo, a && (a.palavras || []).join(' '), a && a.resumo, spec && spec.capa && spec.capa.headline, spec && spec.text].filter(Boolean).join(' ');
  const hits = TOPIC_PHOTOS.filter(([re]) => re.test(hay));
  const rotulos = hits.map(([, , r]) => r);
  const comidaOk = hits.length > 0 && hits.every(([, , r]) => /alimento|café/.test(r)) || (hits.length === 0 && /diet|food|nutrition|meal/i.test(hay));
  const objetos = hits.map((h) => h[3]).filter(Boolean);
  return { queries: hits.map(([, q]) => q), rotulos, comidaOk, objeto: hits.length > 0 && !comidaOk, objetos };
}
export function photoFallbacks(a, spec) {
  const t = photoTopic(a, spec);
  return t.queries.length ? t.queries : (t.comidaOk ? ['healthy meal plate close up'] : []);
}

export function pickPhoto(fotos, tall, audience, topic = null) {
  // Barra de qualidade (Victor, 2026-12-07): foto abaixo da barra NÃO vira capa.
  // Sem candidata excelente, devolve null e o post sai tipográfico — nunca foto ruim.
  // topic (photoTopic): aplica as regras do pack e barra absurdos (comida/fruta para remédio ou treino).
  // Sem tema conhecido, as regras do pack valem do mesmo jeito (comida proibida): melhor tipográfico que absurdo.
  const regras = topic ? { objeto: topic.objeto, comidaOk: topic.comidaOk } : { comidaOk: false };
  // Tema de objeto: o título da foto precisa citar o objeto (caneta, halter, despertador…). Corta absurdos como a
  // nebulosa "Dumbbell Nebula" (M27) ou o asteroide "HD 189733b" que aparecem na busca por halteres.
  const objetos = (topic && topic.objeto && topic.objetos) || [];
  const doObjeto = (f) => !objetos.length || objetos.some((re) => re.test(f.titulo || ''));
  const ok = fotos.filter((f) => (f.qualidade == null || f.qualidade >= QUALITY_BAR) && (f.largura >= 1080 || f.altura >= 1350) && !packRejeita(f, regras) && doObjeto(f));
  const pessoa = /\b(woman|women|man|men|girl|boy|elderly|senior|people|person|lady|couple|model|portrait|smiling|selfie|crowd|group|hands?|holding|body|torso)\b/i; // inclui mão/segurando/corpo: o objeto é o assunto, não a pessoa
  // Pessoa genérica não é o objeto (ex.: "woman holding an alarm clock", "older woman on a sofa"): penaliza forte em tema de objeto.
  const PESSOA_FORTE = 25;
  const pool = ok.map((f, i) => ({ f, s: (f.qualidade || 60) + scoreAudience(f, audience) * 40 - i * 0.5 - (topic && topic.objeto && pessoa.test(f.titulo || '') && !/doctor|physician|clinic/i.test(f.titulo || '') ? PESSOA_FORTE : 0) }));
  pool.sort((a, b) => b.s - a.s);
  return pool.length ? pool[0].f : null;
}

/** Aplica a foto escolhida no spec: url, crédito e — quando a licença exige (CC BY/BY-SA) —
 * o crédito também na capa (creditoNaArte), que o app desenha no rodapé da capa. */
export function applyPhotoChoice(spec, chosen) {
  if (!chosen) return spec;
  spec.foto = chosen.url;
  if (!spec.credito) spec.credito = chosen.credito;
  if (chosen.exige_credito) spec.creditoNaArte = true;
  return spec;
}

/** Citação que cabe no slide: encurta o título do artigo (o completo vai na legenda). */
export function shortCitation(art, max) {
  if (art.citacao.length <= max) return art.citacao;
  const t = String(art.titulo || '').replace(/\.$/, ''), i = art.citacao.indexOf(t);
  if (i < 0) return art.citacao.slice(0, max - 1) + '…';
  const room = max - (art.citacao.length - t.length) - 1;
  const cut = t.slice(0, Math.max(20, room)).replace(/\s+\S*$/, '') + '…';
  return art.citacao.slice(0, i) + cut + art.citacao.slice(i + t.length);
}

/** Números citados no spec que não aparecem no artigo (tolerando arredondamento). */
export function unmatchedNumbers(spec, art) {
  if (!art || !art.numeros_do_artigo || !art.numeros_do_artigo.length) return [];
  const src = art.numeros_do_artigo.map(Number).filter(isFinite);
  numbersIn(art.citacao).forEach((n) => src.push(+n));
  const match = (v) => src.some((s) => { const a = Math.abs(s), b = Math.abs(v); if (a === b) return true; const dec = (String(v).split('.')[1] || '').length; if (!dec && b < 10) return false; return Math.abs(+a.toFixed(dec) - b) < 1e-9; });
  const out = [];
  const scan = (path, t) => numbersIn(String(t || '').replace(/\b(19|20)\d{2}\b/g, ' '), 'pt').forEach((n) => { if (!match(+n)) out.push(`${path}: ${String(n).replace('.', ',')}`); });
  if (spec.capa) { scan('capa.headline', spec.capa.headline); scan('capa.sub', spec.capa.sub); }
  (spec.slides || []).forEach((x, i) => {
    if (x.tipo === 'fonte') return;
    ['titulo', 'corpo', 'numero', 'rotulo'].forEach((k) => x[k] && scan(`slides[${i}].${k}`, x[k]));
    (x.itens || []).forEach((t, j) => scan(`slides[${i}].itens[${j}]`, t));
    (x.barras || []).forEach((b, j) => { scan(`slides[${i}].barras[${j}]`, b.texto); });
    if (x.tabela) x.tabela.linhas.forEach((l, j) => l.slice(1).forEach((t) => scan(`slides[${i}].tabela.linhas[${j}]`, t)));
  });
  if (spec.text) scan('text', spec.text);
  return [...new Set(out)];
}

export function autoCaption(type, spec, art, extra = {}) {
  const sl = spec.slides || [];
  const txt = sl.find((x) => x.tipo === 'texto'), dados = sl.filter((x) => x.tipo === 'dado'), lista = sl.find((x) => x.tipo === 'lista'), fonte = sl.find((x) => x.tipo === 'fonte');
  const f = {
    gancho: type === 'texto' ? plain(spec.text) : plain(spec.capa.headline) + (spec.capa.sub ? ` (${plain(spec.capa.sub)})` : ''),
    estudo: txt ? plain(txt.corpo).split(/\n\n/)[0] : '',
    achado: dados.map((d) => `${plain(d.numero)} ${plain(d.rotulo)}.${d.corpo ? ' ' + plain(d.corpo) : ''}`).join('\n'),
    pratica: lista ? lista.itens.map(plain) : [],
    limites: fonte && fonte.limites ? fonte.limites.map(plain) : [],
    fonte: art ? art.citacao : fonte ? plain(fonte.citacao) : '',
    link: art && art.url ? art.url : '',
    credito: spec.credito || '',
    cta: fonte && fonte.cta ? plain(fonte.cta) : 'Salve pra consultar e manda pra um colega',
    hashtags: ['nutricao', 'nutricionista', 'nutricaoclinica', 'cienciadanutricao', 'endocrinologia', 'evidenciascientificas', ...(spec.tema === 'viviomed' || spec.theme === 'viviomed' ? [] : ['webdiet'])],
    alt: `${spec.foto ? 'Foto de fundo' + (extra.fotoTitulo ? ': ' + extra.fotoTitulo : '') + '. ' : ''}Texto da capa: "${type === 'texto' ? plain(spec.text) : plain(spec.capa.headline)}".`,
    ...(extra.caption || {}),
  };
  return captionTemplate(f);
}

const VISUAL_LAYOUTS_FOTO = ['sobre', 'cartao', 'faixa'];
const VISUAL_SWATCHES = ['grafite', 'lima', 'verde', 'claro'];
const VISUAL_FORMATOS = ['post', 'story'];
const VISUAL_MIOLOS = ['claro', 'escuro'];
const VISUAL_TEXTO_FORMATS = ['story', 'post', 'square'];
function hashStr(s) { let h = 5381; s = String(s || ''); for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return h; }
/** Variação visual quando o modelo não escolheu: o mesmo post sempre sai igual (hash da manchete),
 * mas posts diferentes variam — nunca o combo fixo sobre/grafite/claro/post. Só preenche o que falta;
 * escolha explícita do modelo (ou do usuário) nunca é sobrescrita. Valores só os válidos no app. */
export function varyVisual(type, spec, seedText) {
  const h = hashStr(seedText || '');
  const pick = (arr, k) => arr[(h >>> k) % arr.length];
  if (type === 'texto') {
    if (!spec.variant) spec.variant = pick(VISUAL_SWATCHES, 0);
    if (!spec.layout) spec.layout = spec.foto ? pick(VISUAL_LAYOUTS_FOTO, 3) : 'limpo';
    if (!spec.format) spec.format = pick(VISUAL_TEXTO_FORMATS, 5);
  } else {
    if (!spec.layout) spec.layout = spec.foto ? pick(VISUAL_LAYOUTS_FOTO, 3) : 'tipografico';
    if (!spec.swatch) spec.swatch = pick(VISUAL_SWATCHES, 0);
    if (!spec.formato) spec.formato = pick(VISUAL_FORMATOS, 5);
    if (type === 'carrossel' && !spec.miolo) spec.miolo = spec.tema === 'viviomed' ? 'escuro' : pick(VISUAL_MIOLOS, 7); // VivioMed: miolo escuro por padrão
    if (!spec.textoModo) spec.textoModo = 'auto';
  }
  return spec;
}

/**
 * createPost({ type, spec, article, photo, photo_query, auto_photo, caption }, ctx)
 * ctx: { appUrl, renderer, store, publicUrl, githubToken, linkMax }
 */
export async function createPost(input, ctx = {}) {
  const type = input.type || 'carrossel';
  const notes = [];
  let art = null;
  if (input.article) {
    if (typeof input.article === 'string') art = await readArticle({ id: input.article });
    else if (typeof input.article === 'object') art = input.article.citacao || input.article.titulo ? input.article : await readArticle(input.article);
  }
  // sem spec: rascunho pré-preenchido com o que dá para tirar do artigo; o modelo escreve o texto em pt-BR e chama de novo
  if (!input.spec || (typeof input.spec === 'object' && !Object.keys(input.spec).length)) {
    if (!art) return { status: 'erro', errors: ['informe "spec" ou "article" (DOI, PMID, URL ou o resultado de read_article)'] };
    const draft = type === 'texto' ? { text: '', mode: 'block', theme: input.tema || 'viviomed' } : {
      tema: input.tema || 'viviomed',
      capa: { tag: art.etiqueta_capa, headline: '', sub: '' },
      ...(type === 'carrossel' ? { slides: [
        { tipo: 'texto', tag: 'O achado', titulo: '', corpo: '', foto: true },
        { tipo: 'dado', tag: 'Os números', numero: '', rotulo: '', barras: [], corpo: '' },
        { tipo: 'lista', tag: 'Na prática', titulo: 'O que levar pro *consultório*', itens: [] },
        { tipo: 'fonte', tag: 'Fonte e limites', titulo: 'De onde vem *isso*', citacao: art.citacao, limites: [] },
      ] } : {}),
    };
    const d = varyVisual(type, draft, art.titulo);
    delete d.layout; // o layout fica para a segunda chamada, quando a foto já existe (ele depende dela)
    return { status: 'precisa_texto', draft: d, article: art, limits: FIT,
      next: 'Escreva em pt-BR, no tom WebDiet, os campos vazios do "draft" usando só os números de article.extraido / article.resumo (headline ≤ 12 palavras com *palavra-chave*; limites traduzidos de article.extraido.limitacoes_declaradas). Use o tema "' + (input.tema || 'viviomed') + '" no campo "tema" (carrossel/cartão) ou "theme" (texto). O visual do draft (variante, formato) já varia e o layout é escolhido junto com a foto; ajuste se quiser, mas não volte tudo para o padrão sobre/grafite/post. Depois chame create_post de novo com { type, tema: "' + (input.tema || 'viviomed') + '", spec: draft preenchido, article: "<o mesmo id>" }.' };
  }
  let spec = typeof input.spec === 'string' ? JSON.parse(input.spec) : JSON.parse(JSON.stringify(input.spec));
  if (spec.fotoUrl && !spec.foto) { spec.foto = spec.fotoUrl; delete spec.fotoUrl; }
  // tema da marca: VivioMed, sempre — só outro tema se o usuário pedir. Sem tema
  // explícito (parâmetro ou spec), o padrão é viviomed, nunca webdiet.
  // No app o campo é "tema" no cartao/carrossel e "theme" no texto (spec.js aceita os dois).
  const tema = input.tema || (type === 'texto' ? spec.theme : spec.tema) || 'viviomed';
  if (type === 'texto') spec.theme = tema; else spec.tema = tema;

  if (type !== 'texto') {
    spec.capa = spec.capa || {};
    if (art && !spec.capa.tag) spec.capa.tag = art.etiqueta_capa;
    if (type === 'carrossel' && art) {
      spec.slides = spec.slides || [];
      let fonte = spec.slides.find((x) => x && (x.tipo === 'fonte' || x.citacao || (!x.tipo && Array.isArray(x.limites))));
      if (!fonte) {
        const lim = spec.limites || input.limites;
        if (!lim || !lim.length) return { status: 'erro', errors: ['carrossel sem slide "fonte": inclua um slide { tipo: "fonte", limites: [2 a 4 limitações em pt-BR] } (a citação eu preencho do artigo).'] };
        fonte = { tipo: 'fonte', limites: lim }; spec.slides.push(fonte);
      }
      delete spec.limites;
      fonte.tipo = 'fonte';
      if (!fonte.citacao) fonte.citacao = shortCitation(art, FIT.fonte.citacao);
    }
  }
  // foto automática
  let chosen = null, alternatives = [];
  if (input.photo) spec.foto = input.photo;
  // Vivio Med: foto que o usuário/spec passou também passa pela regra "sem pessoas" (título, categorias, descrição, nome do arquivo)
  if (spec.foto && ehViviomed(spec, type)) {
    const chk = await pessoaNaFoto(spec.foto);
    if (chk.rejeita) { notes.push(`Foto informada recusada pelo pack Vivio Med (${chk.motivo}). A capa sai tipográfica, sem foto.`); delete spec.foto; delete spec.credito; delete spec.creditoNaArte; if (!spec.layout || spec.layout === 'sobre') spec.layout = 'tipografico'; input = Object.assign({}, input, { auto_photo: false }); }
  }
  if (!spec.foto && input.auto_photo !== false && !(type !== 'texto' && spec.layout === 'tipografico')) {
    const topic = photoTopic(art, spec);
    const audience = art && !topic.objeto ? populationTerms(art) : [];
    const qBase = input.photo_query || (art ? photoQueryFromArticle(art) : type === 'texto' ? 'healthy food plate' : plain(spec.capa && spec.capa.headline));
    // a foto tem que combinar com o público do estudo: a busca por público entra como alternativa
    const q0 = input.photo_query ? qBase : withAudienceQuery(qBase, audience);
    try {
      const tall = (spec.formato || spec.format) === 'story' || type === 'texto';
      // objeto do tema primeiro (pack); as palavras do artigo ficam por último (acham títulos literais, não fotos editoriais)
      // Sem foto do objeto que passe a barra: NÃO cai nas palavras do artigo (eram elas que traziam a banana da
      // tirzepatida) — o post sai tipográfico. photo_query do usuário continua valendo, mas passa pelas regras do pack.
      const tries = (input.photo_query ? [q0] : (photoFallbacks(art, spec).length ? photoFallbacks(art, spec) : [q0])).filter((x, i, a) => x && a.indexOf(x) === i).slice(0, 3);
      let q = q0, r = { fotos: [] };
      const viv = ehViviomed(spec, type); const barradas = []; let cands = [];
      for (q of tries) {
        r = await searchPhotos(q, 20, { tall, keys: ctx.photoKeys, cache: ctx.store });
        cands = r.fotos;
        if (viv) { cands = []; for (const f of r.fotos) { const c = await pessoaNaFoto(f); if (c.rejeita) barradas.push(`${f.titulo || f.url}: ${c.motivo}`); else cands.push(f); } }
        chosen = pickPhoto(cands, tall, audience, topic); if (chosen) break;
      }
      if (viv && barradas.length) notes.push(`Vivio Med: ${barradas.length} foto(s) barrada(s) por mostrar/poder mostrar pessoa (pack: só close-up do objeto).`);
      alternatives = (viv ? cands : r.fotos).filter((f) => f !== chosen).slice(0, 6).map((f) => ({ url: f.url, thumb: f.thumb, credito: f.credito, licenca: f.licenca, banco: f.banco, qualidade: f.qualidade }));
      if (chosen) { applyPhotoChoice(spec, chosen);
        // regra do Unsplash: registrar o uso da foto escolhida (best-effort)
        if (chosen.download_location && ctx.photoKeys && ctx.photoKeys.unsplash) fetch(chosen.download_location, { headers: { Authorization: 'Client-ID ' + ctx.photoKeys.unsplash } }).catch(() => {}); notes.push(`Foto escolhida pelo MCP para "${q}": ${chosen.banco || chosen.fonte}, qualidade ${chosen.qualidade}/100 — ${chosen.credito} (${chosen.pagina}).${chosen.exige_credito ? ' O crédito vai também na capa.' : ''} Para trocar, chame de novo com "photo" = url de uma das alternativas ou com outra "photo_query" em inglês.`); }
      else notes.push(`Nenhuma foto EXCELENTE para "${q0}" (barra de qualidade ${QUALITY_BAR}/100) — o post sai sem foto, tipográfico, em vez de foto ruim. Passe "photo_query" em inglês, cena concreta (ex.: "woman lifting dumbbells gym"), ou confira as alternativas.`);
    } catch (e) { notes.push('busca de foto falhou: ' + e.message); }
  }
  // visual: o que o modelo não escolheu varia por post (hash da manchete), em vez do combo fixo
  varyVisual(type, spec, type === 'texto' ? plain(spec.text) : plain(spec.capa && spec.capa.headline));

  const v = validate(type, spec);
  if (!v.ok) return { status: 'erro', errors: v.errors, warnings: v.warnings, spec: v.spec || spec, photo: chosen, alternatives, notes,
    next: 'Corrija os campos listados (encurte sem perder os números) e chame create_post de novo com o mesmo article.' };
  const warnings = [...v.warnings];
  const nums = unmatchedNumbers(v.spec, art);
  if (nums.length) warnings.push('Números que não achei no artigo (confira se são conversão/arredondamento legítimo, senão troque pelo valor do artigo): ' + nums.join('; '));
  if (art && art.forca_evidencia <= 2) warnings.push(`Desenho do estudo: ${art.desenho}. Evidência fraca para post científico; prefira ensaio clínico, coorte grande ou meta-análise.`);

  // checagem visual (só onde há Chromium): renderiza pequeno e procura texto vazando ou fonte reduzida
  let render = null;
  if (ctx.renderer && input.check_render !== false && type !== 'texto') {
    try {
      const imgs = await ctx.renderer(type, v.spec, { imageType: 'jpeg', maxWidth: 360, checkFit: true });
      const prob = imgs.map((im, i) => ({ i, a: [im.info && im.info.aviso, im.info && im.info.overflow ? 'texto passou da área útil (encosta no rodapé)' : ''].filter(Boolean) })).filter((x) => x.a.length);
      render = { lâminas: imgs.length, problemas: prob.map((x) => `${x.i === 0 ? 'capa' : 'slides[' + (x.i - 1) + ']'}: ${x.a.join('; ')}`) };
      if (prob.length) return { status: 'erro', errors: render.problemas.map((p) => p + ' — encurte esse slide.'), warnings, spec: v.spec, photo: chosen, alternatives, notes, next: 'Encurte os slides apontados e chame create_post de novo.' };
    } catch (e) { notes.push('checagem visual indisponível: ' + e.message); }
  }

  let link = buildLink(type, v.spec, ctx.appUrl), via = 'spec';
  const max = ctx.linkMax || DEFAULT_LINK_MAX;
  if (link.length > max || (v.spec.foto && /^data:/.test(v.spec.foto))) {
    const h = await hostSpec(v.spec, { store: ctx.store, publicUrl: ctx.publicUrl, githubToken: ctx.githubToken });
    if (h && h.url) { link = buildSpecUrlLink(type, h.url, ctx.appUrl); via = 'specUrl/' + h.via; }
    else warnings.push(`Link com ${link.length} caracteres (acima de ${max}): funciona no navegador, mas alguns apps de chat cortam links longos. Para encurtar, rode o servidor com PUBLIC_URL (ou GITHUB_TOKEN para gist).${h && h.erro ? ' Erro: ' + h.erro : ''}`);
  }
  const caption = autoCaption(type, v.spec, art, { fotoTitulo: chosen && chosen.titulo, caption: input.caption });
  // Intercalação do feed: registra o tipo deste post para o próximo sugerir outro.
  await recordLastType(ctx.store, type);
  return { status: 'ok', type, title: TYPE_TITLES[type], link, link_via: via, link_length: link.length, summary: summarize(type, v.spec), warnings, notes, photo: chosen, alternatives, caption, spec: v.spec, render,
    article: art ? { titulo: art.titulo, citacao: art.citacao, desenho: art.desenho, url: art.url } : null };
}
