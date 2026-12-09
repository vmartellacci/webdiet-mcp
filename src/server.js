// WebDiet MCP · definição única do servidor (stdio, HTTP em Node e Cloudflare Worker).
// Foco: artigo científico → post pronto no design WebDiet (link do app + legenda).
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { TYPES, validate, summarize } from './schema.js';
import { buildLink, buildSpecUrlLink, decodeSpec, DEFAULT_APP_URL } from './link.js';
import { hostSpec, DEFAULT_LINK_MAX } from './hosting.js';
import { searchPhotos } from './photos.js';
import { pessoaNaFoto, ehViviomed } from './pessoas.js';
import { searchArticles, readArticle } from './articles.js';
import { createPost } from './compose.js';
import { readLastType, proximoTipo } from './hosting.js';
import { REELS_INPUT, reelsToStoryboard } from './reels-mcp.js';
import { styleGuide, captionTemplate, artigoCarrosselPrompt, SCHEMA_DOC, EXAMPLE_GLP1 } from './style.js';

// Vivio Med: nenhuma foto com pessoa (inclusive URL passada no spec) chega ao motor. Tira a foto e a capa sai tipográfica.
async function tirarFotoComPessoa(spec, type) {
  const avisos = [];
  if (!spec || typeof spec !== 'object') return avisos;
  const viv = type === 'reels' ? true : ehViviomed(spec, type);
  if (!viv) return avisos;
  const alvos = [];
  if (spec.foto) alvos.push([spec, 'capa']);
  for (const [i, c] of (spec.cenas || []).entries()) if (c && c.foto) alvos.push([c, 'cena ' + (i + 1)]);
  for (const [i, c] of (spec.slides || []).entries()) if (c && typeof c.foto === 'string' && /^https:/.test(c.foto)) alvos.push([c, 'slide ' + (i + 1)]);
  for (const [o, nome] of alvos) {
    const c = await pessoaNaFoto(o.foto);
    if (c.rejeita) { delete o.foto; delete o.credito; delete o.creditoNaArte; if (o === spec && (!spec.layout || spec.layout === 'sobre')) spec.layout = 'tipografico'; avisos.push(`Vivio Med: foto da ${nome} retirada (${c.motivo}); sai tipográfica.`); }
  }
  return avisos;
}

export const VERSION = '1.4.2';

// create_post: "type" e "tema" são OBRIGATÓRIOS — a IA não consegue gerar sem
// perguntar ao usuário. Sem eles o zod recusa a chamada (nunca assuma formato/tema).
export const CREATE_POST_INPUT = {
  type: z.enum(TYPES).describe('OBRIGATÓRIO — pergunte ao usuário antes de gerar: carrossel | cartao | texto. A chamada é recusada sem ele; nunca assuma um formato.'),
  tema: z.enum(['webdiet', 'viviomed']).optional().describe('Tema da marca: viviomed é o padrão, SEMPRE — só passe webdiet se o usuário pedir outro tema explicitamente. Se não informado, o servidor usa viviomed (protegido por senha no app — o link pede a senha; sem ela, abre em WebDiet).'),
  spec: z.record(z.string(), z.any()).optional().describe('Spec no esquema de webdiet_style_guide (capa, slides, foto, credito…). Pode omitir etiqueta, citação, foto e layout.'),
  article: z.union([z.string(), z.record(z.string(), z.any())]).optional().describe('DOI, PMID, PMCID ou URL do artigo, ou o objeto devolvido por read_article'),
  photo: z.string().optional().describe('URL https da foto escolhida (desliga a escolha automática)'),
  photo_query: z.string().optional().describe('OBRIGATÓRIO na prática: a CENA concreta em inglês para a foto (quem + fazendo o quê + onde, combinando com o público do estudo), ex.: "elderly woman lifting dumbbells gym". O MCP busca em todos os bancos, pontua e escolhe a melhor; foto abaixo da barra de qualidade não entra.'),
  auto_photo: z.boolean().optional().describe('Escolher foto sozinho quando não houver (padrão true)'),
  check_render: z.boolean().optional().describe('Conferir o caber renderizando (padrão true onde há Chromium)'),
  caption: z.record(z.string(), z.any()).optional().describe('Sobrescreve campos da legenda (gancho, pratica, hashtags, alt…)'),
  imagens: z.boolean().optional().describe('Devolver as artes finais em JPEG 1080 (motor do PC do Victor), além do link — padrão true; se o motor estiver desligado, vem só o link'),
};
const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true };
const text = (t) => ({ type: 'text', text: t });
const asJson = (o) => JSON.stringify(o, null, 1);

/** Último tipo de post + sugestão do próximo na rotação (para a ferramenta MCP). */
export async function ultimoTipoPost(store) {
  const ultimo = await readLastType(store);
  return { ultimo_tipo: ultimo, sugestao: proximoTipo(ultimo), tem_historico: !!ultimo };
}


// v1.8 (segurança): o specUrl de um link só é baixado de origens conhecidas — o app (GitHub Pages),
// os links curtos do próprio Worker (/s/<hash>.json, lidos direto do KV) e gists do Victor.
// Qualquer outro host é recusado (evita usar o servidor para buscar endereços arbitrários).
export const SPEC_HOSTS = ['vmartellacci.github.io', 'webdiet-mcp.vmartellacci.workers.dev'];
export function specUrlAllowed(u, publicUrl) {
  let x; try { x = new URL(String(u)); } catch (e) { return { ok: false, motivo: 'specUrl inválido' }; }
  if (x.protocol !== 'https:') return { ok: false, motivo: 'specUrl precisa ser https' };
  if (x.username || x.password || (x.port && x.port !== '443')) return { ok: false, motivo: 'specUrl com credencial ou porta não é aceito' };
  const own = (() => { try { return publicUrl ? new URL(publicUrl).host : ''; } catch (e) { return ''; } })();
  const h = x.hostname.toLowerCase();
  const m = x.pathname.match(/^\/s\/([a-f0-9]{8,64})\.json$/);
  if ((h === 'webdiet-mcp.vmartellacci.workers.dev' || (own && x.host === own)) && m) return { ok: true, kvId: m[1], host: h };
  if (h === 'vmartellacci.github.io' && /^\/texto-no-traco\//.test(x.pathname)) return { ok: true, host: h };
  if (h === 'gist.githubusercontent.com' && /^\/vmartellacci\//.test(x.pathname)) return { ok: true, host: h };
  return { ok: false, motivo: 'specUrl de host não permitido (' + h + '): use o link que o create_post devolveu' };
}

/** Lê um post a partir do link do app (#tipo?spec=… ou #tipo?specUrl=…) ou de um spec.
 *  opts: { store, publicUrl } — links curtos do próprio Worker são lidos direto do KV. */
export async function parsePostLink(link, spec, opts = {}) {
  if (spec && typeof spec === 'object') return { type: null, spec };
  const m = String(link || '').match(/#(carrossel|cartao|texto)\?([^\s]+)/);
  if (!m) throw new Error('link não reconhecido: cole o link do app (#carrossel?spec=… ou #carrossel?specUrl=…) ou passe o spec');
  const params = new URLSearchParams(m[2]);
  if (params.get('spec')) return { type: m[1], spec: decodeSpec(params.get('spec')) };
  if (params.get('specUrl')) {
    const al = specUrlAllowed(params.get('specUrl'), opts.publicUrl);
    if (!al.ok) throw new Error(al.motivo);
    if (al.kvId && opts.store) { const j = await opts.store.get(al.kvId); if (!j) throw new Error('spec do link curto não encontrado (expirou?)'); return { type: m[1], spec: JSON.parse(j) }; }
    const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 15000);
    let r; try { r = await fetch(params.get('specUrl'), { signal: ctl.signal, redirect: 'error' }); } finally { clearTimeout(to); }
    if (r.ok && +(r.headers.get('content-length') || 0) > 2e6) throw new Error('spec grande demais');
    if (!r.ok) throw new Error('não consegui baixar o spec do link (HTTP ' + r.status + ')');
    return { type: m[1], spec: await r.json() };
  }
  throw new Error('link sem spec nem specUrl');
}

/** Aplica alterações num spec (merge profundo; null apaga o campo; arrays substituem). */
export function patchSpec(spec, patch) {
  const out = JSON.parse(JSON.stringify(spec || {}));
  const merge = (dst, src) => {
    for (const [k, v] of Object.entries(src || {})) {
      if (v === null) { delete dst[k]; continue; }
      if (v && typeof v === 'object' && !Array.isArray(v) && dst[k] && typeof dst[k] === 'object' && !Array.isArray(dst[k])) merge(dst[k], v);
      else dst[k] = JSON.parse(JSON.stringify(v));
    }
    return dst;
  };
  return merge(out, patch);
}

/**
 * createServer({ appUrl, renderer, store, publicUrl, githubToken, linkMax, jsonSchemaValidator })
 *  renderer: async (type, spec, { format, imageType, maxWidth, checkFit }) => [{ mime, data, width, height, info }]  (só onde há Chromium)
 *  store/publicUrl/githubToken: hospedagem do spec para links curtos (#tipo?specUrl=…)
 */
export function createServer(opts = {}) {
  const appUrl = opts.appUrl || DEFAULT_APP_URL;
  const ctx = { appUrl, renderer: opts.renderer, motor: opts.motor || null, store: opts.store, publicUrl: opts.publicUrl, githubToken: opts.githubToken, linkMax: opts.linkMax, photoKeys: opts.photoKeys || {} };
  const server = new McpServer(
    { name: 'webdiet-posts', title: 'WebDiet posts', version: VERSION, websiteUrl: 'https://github.com/vmartellacci/webdiet-mcp' },
    {
      instructions: 'Transforma artigos científicos (nutrição, endocrinologia) em posts de Instagram já no design do app WebDiet posts. O TEMA É VIVIOMED, SEMPRE — só use outro tema (WebDiet) se o usuário pedir explicitamente. Antes de gerar qualquer post, pergunte ao usuário o tipo de post (carrossel científico, post com cartão ou texto no traço) e o visual — layout (Sobre a foto, Cartão, Faixa ou Tipográfico), variante (Grafite, Lima, Verde ou Claro) e formato (Post 1080×1350 ou Story 1080×1920; Quadrado só no texto no traço); só gere depois da resposta — nunca assuma o formato nem o mesmo visual. INTERCALE O TIPO: antes de perguntar o formato, consulte ultimo_tipo_post e SUGIRA um tipo diferente do último (rotação carrossel → cartão → texto → carrossel) — nunca o mesmo tipo duas vezes seguidas; se o usuário escolher outro, respeite; se não escolher, use a sugestão. Se o usuário não escolher o visual, varie a cada post (o servidor varia sozinho quando o spec não traz o visual). Fluxo: search_articles ou read_article → escreva o spec em pt-BR com webdiet_style_guide (com "tema"/"theme" = "viviomed", só outro se o usuário pedir) → create_post com o parâmetro "tema" (escolhe a foto, confere tamanho e números, devolve link + legenda). VIVIOMED JÁ É O FORMATO: quando o tema é VivioMed, NÃO pergunte as regras da marca (cores, tom, hashtags) e NÃO descreva o post como WebDiet — a identidade VivioMed (cores, fontes, logo) é aplicada pelo app, sozinha, a partir do tema; você só escreve o conteúdo e passa "tema": "viviomed" no spec e no create_post. Nunca use @webdiet.com.br nem #webdiet num post VivioMed. NENHUM formato é o padrão — nunca chame o carrossel de padrão nem o assuma. Só números do artigo. Nada é publicado sem o toque de aprovação do usuário no app. FOTO EXCELENTE, SEMPRE: passe photo_query com a CENA concreta em inglês (quem + fazendo o quê + onde, ex.: "elderly woman lifting dumbbells gym") — o MCP busca em todos os bancos (Pexels, Unsplash, Pixabay, Openverse, Wikimedia), pontua cada candidata e ESCOLHE a melhor sozinho; foto abaixo da barra de qualidade não entra e o post sai tipográfico. GOSTO DO VICTOR: close-up editorial do objeto do tema, fundo limpo desfocado, luz premium (referência: caneta de tirzepatida em close); evite pessoa genérica sorrindo, foto de rua amadora e cena poluída. Nunca aceite foto ruim, genérica ou que não combine com o público do estudo; se as alternativas forem melhores, troque. O MCP ENXERGA E EDITA: ver_post lê um link/spec, editar_post aplica alterações e devolve link novo, instagram_status/instagram_feed mostram a conta e os posts, instagram_apagar_post apaga e instagram_comentar comenta em post de terceiro, ambos só com confirmação explícita do usuário e texto aprovado por ele.',
      ...(opts.jsonSchemaValidator ? { jsonSchemaValidator: opts.jsonSchemaValidator } : {}),
    },
  );

  server.registerTool('webdiet_style_guide', {
    title: 'Guia de estilo WebDiet',
    description: 'Regras de marca (cores, fontes, logo, layouts), linguagem editorial (inspirada no @ofitfeed), regras de texto (pt-BR, só números reais, citar a fonte, declarar limitações, crédito da foto), esquema JSON do spec dos três tipos de post (texto, cartao, carrossel), limites de caracteres para caber no slide e um exemplo completo. O tema do conteúdo é VivioMed, sempre — só outro tema (WebDiet) se o usuário pedir (a parte visual do guia é a da WebDiet; num post VivioMed a identidade visual é aplicada pelo app — NÃO peça as regras de marca da VivioMed ao usuário e NÃO descreva o post como WebDiet: escreva o conteúdo e passe tema viviomed). Chame antes de escrever um spec.',
    inputSchema: { section: z.enum(['tudo', 'marca', 'estilo', 'texto', 'esquema', 'exemplo']).optional().describe('Parte do guia; padrão "tudo"') },
    annotations: { title: 'Guia de estilo WebDiet', ...RO, openWorldHint: false },
  }, async ({ section }) => ({ content: [text(styleGuide(section || 'tudo'))] }));

  server.registerTool('ultimo_tipo_post', {
    title: 'Último tipo de post (intercalar o feed)',
    description: 'Diz qual foi o tipo do último post gerado/publicado (carrossel, cartao ou texto) e sugere o próximo na rotação carrossel → cartao → texto → carrossel. Consulte ANTES de perguntar o formato e SUGIRA um tipo diferente do último — nunca o mesmo duas vezes seguidas; se o usuário escolher outro tipo, respeite; se não escolher, use a sugestão. Sem histórico, sugere variar.',
    inputSchema: {},
    annotations: { title: 'Último tipo de post', ...RO, openWorldHint: false },
  }, async () => {
    const s = await ultimoTipoPost(ctx.store);
    const txt = s.tem_historico
      ? `Último post: ${s.ultimo_tipo}. Sugestão para o próximo: ${s.sugestao} (rotação carrossel → cartao → texto → carrossel — nunca repita o mesmo tipo duas vezes seguidas). Se o usuário escolher outro tipo, respeite; se não escolher, use a sugestão.`
      : 'Ainda não há histórico de post gerado. Sugestão: varie o tipo (carrossel, cartão ou texto) e não repita o mesmo duas vezes seguidas.';
    return { content: [text(txt)], structuredContent: s };
  });

  server.registerTool('search_articles', {
    title: 'Buscar artigos científicos',
    description: 'Busca artigos recentes em PubMed, Europe PMC e Crossref (sem chave). Ordena por desenho do estudo (meta-análise, ensaio randomizado, coorte… acima de revisão narrativa e estudo animal), data e relevância. Devolve título, revista, data, desenho, DOI, PMID, URL, se é acesso aberto e um trecho do resumo. Consulta em inglês rende mais.',
    inputSchema: {
      query: z.string().min(2).max(300).describe('Ex.: "tirzepatide resistance training lean mass"'),
      since_months: z.number().int().min(1).max(60).optional().describe('Só artigos publicados nos últimos N meses (padrão 6)'),
      n: z.number().int().min(1).max(20).optional().describe('Quantos resultados (padrão 8)'),
    },
    annotations: { title: 'Buscar artigos científicos', ...RO, openWorldHint: true },
  }, async ({ query, since_months, n }) => {
    const r = await searchArticles(query, since_months || 6, n || 8);
    const lines = r.artigos.map((a) => `${a.n}. [${a.desenho}] ${a.titulo}\n   ${a.revista} · ${a.data}${a.acesso_aberto ? ' · acesso aberto' : ''}\n   DOI: ${a.doi || '—'} · PMID: ${a.pmid || '—'} · ${a.url}\n   ${a.resumo_trecho}`);
    const head = r.total ? `${r.total} artigos para "${query}" desde ${r.desde} (desenho mais forte e mais recente primeiro):` : `Nenhum artigo para "${query}" desde ${r.desde}. Amplie since_months ou mude os termos (em inglês).`;
    return { content: [text([head, ...lines, r.erros.length ? 'Falhas parciais: ' + r.erros.join('; ') : ''].filter(Boolean).join('\n\n'))], structuredContent: r };
  });

  server.registerTool('read_article', {
    title: 'Ler artigo científico',
    description: 'Lê um artigo por DOI, PMID, PMCID ou URL (Europe PMC, PubMed, Crossref; texto completo quando é acesso aberto no PMC), ou o texto colado / extraído de um PDF em "text". Devolve metadados, citação pronta (Autores. Título. Revista, mês/ano. doi), etiqueta da capa, desenho do estudo, resumo e trechos LITERAIS: n, duração, população, intervenção/comparação, resultados com números e IC, limitações declaradas, e a lista de números do artigo. Escreva o post só com esses dados.',
    inputSchema: {
      id: z.string().max(2000).optional().describe('DOI (10.1038/…), PMID, PMCID (PMC…) ou URL do artigo'),
      text: z.string().max(400000).optional().describe('Texto do artigo colado ou extraído do PDF (opcional; se tiver DOI dentro, os metadados são completados)'),
      max_chars: z.number().int().min(2000).max(60000).optional().describe('Tamanho máximo do trecho de texto completo (padrão 12000)'),
    },
    annotations: { title: 'Ler artigo científico', ...RO, openWorldHint: true },
  }, async ({ id, text: t, max_chars }) => {
    if (!id && !t) return { isError: true, content: [text('Informe "id" (DOI, PMID, PMCID ou URL) ou "text" (artigo colado).')] };
    try {
      const a = await readArticle({ id, text: t, max_chars });
      const e = a.extraido;
      const head = `${a.titulo}\n${a.revista} · ${a.data} · ${a.desenho} (força ${a.forca_evidencia}/10) · ${a.origem}\nCitação: ${a.citacao}\nEtiqueta da capa: ${a.etiqueta_capa}\nn: ${e.n || '—'} · duração: ${e.duracao || '—'}${a.avisos.length ? '\nAvisos: ' + a.avisos.join('; ') : ''}`;
      return { content: [text(head + '\n\nDados completos (JSON):\n' + asJson(a))], structuredContent: a };
    } catch (err) { return { isError: true, content: [text('Não consegui ler o artigo: ' + err.message)] }; }
  });

  server.registerTool('search_photos', {
    title: 'Buscar fotos de licença livre',
    description: 'Busca fotos EXCELENTES em todos os bancos ao mesmo tempo: Pexels, Unsplash e Pixabay (bancos profissionais, quando as chaves estão no servidor) + Openverse e Wikimedia Commons (licença livre). Cada candidata vem pontuada (qualidade 0-100: banco, relevância da cena, resolução, corte para o formato) e as melhores vêm primeiro, com url, thumb, banco, autor, licença e crédito pronto. Consulta em inglês, CENA concreta (quem + fazendo o quê + onde); separe várias com "|". O create_post já busca e escolhe a melhor sozinho — use esta ferramenta para comparar alternativas.',
    inputSchema: {
      query: z.string().min(2).max(200).describe('Ex.: "woman lifting dumbbells gym|strength training"'),
      n: z.number().int().min(1).max(20).optional().describe('Quantas opções (padrão 8)'),
      tall: z.boolean().optional().describe('Prefere fotos verticais (story 9:16)'),
    },
    annotations: { title: 'Buscar fotos de licença livre', ...RO, openWorldHint: true },
  }, async ({ query, n, tall }) => {
    const r = await searchPhotos(query, n || 12, { tall, keys: ctx.photoKeys, cache: ctx.store });
    // Vivio Med (padrão): tira das opções as fotos com pessoa (título, tags, categorias, descrição, nome do arquivo)
    { const ok = []; let barradas = 0; for (const f of r.fotos) { const c = await pessoaNaFoto(f); if (c.rejeita) barradas++; else ok.push(f); } r.fotos = ok.map((f, i) => Object.assign({}, f, { n: i + 1 })); r.total = r.fotos.length;
    if (barradas) { r.nota = [r.nota, `Vivio Med: ${barradas} foto(s) com pessoa foram retiradas (o pack só aceita close-up do objeto; sem foto boa, a capa sai tipográfica).`].filter(Boolean).join(' '); } }
    const lines = r.fotos.map((f) => `${f.n}. [qualidade ${f.qualidade}/100 · ${f.banco}] ${f.titulo || '(sem título)'} — ${f.autor} · ${f.licenca} · ${f.largura}×${f.altura}\n   miniatura: ${f.thumb}\n   url: ${f.url}\n   crédito: ${f.credito}${f.aviso ? '\n   aviso: ' + f.aviso : ''}${f.aviso_resolucao ? '\n   aviso: ' + f.aviso_resolucao : ''}\n   origem: ${f.pagina}`);
    const head = (r.total ? `${r.total} fotos para "${query}" (${r.candidatos} candidatas em ${r.bancos.join(', ')}; melhores primeiro):` : `Nenhuma foto para "${query}". Tente outra consulta em inglês, mais concreta.`) + (r.nota ? '\n' + r.nota : '');
    return { content: [text([head, ...lines, r.erros.length ? 'Falhas parciais: ' + r.erros.join('; ') : ''].filter(Boolean).join('\n'))], structuredContent: r };
  });

  server.registerTool('create_post', {
    title: 'Criar post pronto no app WebDiet posts',
    description: `Caminho feliz num tiro: recebe o spec (rascunho em pt-BR) e o artigo (DOI/PMID/URL ou o resultado de read_article) e devolve o link do app (${appUrl}) que abre o post já desenhado, mais a legenda com citação e crédito. ANTES DE CHAMAR, PERGUNTE AO USUÁRIO o formato (carrossel, cartao ou texto): "type" é OBRIGATÓRIO e a chamada é recusada sem ele. O tema é VIVIOMED, SEMPRE — só passe "tema": "webdiet" se o usuário pedir outro tema explicitamente; sem "tema" o servidor usa viviomed (ele viaja no spec/link; "viviomed" é protegido por senha no app). Sozinho ele: escolhe a foto de licença livre (se não vier "photo"), escolhe o layout, completa a etiqueta da capa e o slide de fonte com a citação do artigo, deduz o tipo de slide, confere se cada texto cabe (erros dizem o campo e quanto cortar), confere se os números batem com o artigo e encurta o link (specUrl) quando passa do limite. Só com "article" e sem spec, devolve um rascunho pré-preenchido + os fatos do artigo para você escrever o texto e chamar de novo. Não publica nada.`,
    inputSchema: CREATE_POST_INPUT,
    annotations: { title: 'Criar post (link do app + legenda)', ...RO, openWorldHint: true },
  }, async (input) => {
    let r;
    // v1.8 · motor do PC: quando ligado, a checagem visual usa a renderização FINAL (a mesma que vira as artes),
    // então as imagens saem sem renderizar duas vezes. Desligado: comportamento de antes (só link).
    // cada tema tem o SEU motor (VivioMed ≠ pessoal); o padrão do create_post é VivioMed
    const temaIn = input.tema || 'viviomed';
    const st = ctx.motor && input.imagens !== false ? await ctx.motor.status(input.type, { tema: temaIn, theme: temaIn }).catch(() => null) : null;
    const memo = new Map();
    const motorAdapter = async (type, spec) => {
      const key = type + '|' + JSON.stringify(spec);
      if (!memo.has(key)) memo.set(key, ctx.motor.render(type, spec, { formats: ['jpg'] }));
      const out = await memo.get(key);
      if (!out.ok) throw new Error(out.message);
      return out.imagens.map((im) => ({ mime: 'image/jpeg', data: '', width: im.width, height: im.height, info: im.info }));
    };
    const useMotor = !!(st && st.online);
    try { r = await createPost(input, useMotor ? Object.assign({}, ctx, { renderer: motorAdapter }) : ctx); }
    catch (e) { return { isError: true, content: [text('Falhou: ' + e.message)] }; }
    let final = null;
    if (r.status === 'ok' && useMotor) {
      const key = r.type + '|' + JSON.stringify(r.spec);
      try { final = await (memo.get(key) || ctx.motor.render(r.type, r.spec, { formats: ['jpg'] })); } catch (e) { final = { ok: false, message: e.message }; }
      if (final && final.ok) { r.imagens = final.imagens; r.motor = { tempos: final.tempos, app: final.app, expira_em: final.expira_em, cache: !!final.cache }; if (final.avisos && final.avisos.length) r.warnings.push(...final.avisos.map((a) => 'motor: ' + a)); }
      else r.notes.push('Artes finais indisponíveis agora (' + ((final && final.message) || 'motor') + '): abra o link do app para exportar.');
    } else if (r.status === 'ok' && ctx.motor && input.imagens !== false) r.notes.push(`Motor de imagens desligado (${ctx.motor.engineFor && ctx.motor.engineFor(r.type, r.spec) === 'pessoal' ? 'motor pessoal' : 'motor VivioMed'}, PC do Victor): abra o link do app para ver e exportar as artes.`);
    if (r.status === 'erro') return { isError: true, content: [text(`Não criei o post. Corrija e chame de novo:\n- ${r.errors.join('\n- ')}${r.next ? '\n\n' + r.next : ''}`)], structuredContent: r };
    if (r.status === 'precisa_texto') return { content: [text(`Artigo lido: ${r.article.titulo} (${r.article.desenho}).\n${r.next}\n\nRascunho:\n${asJson(r.draft)}\n\nFatos do artigo:\n${asJson({ citacao: r.article.citacao, extraido: r.article.extraido, resumo: r.article.resumo })}`)], structuredContent: r };
    const out = [`${r.title} pronto: ${r.summary}`, `Link do app (abre o post desenhado para revisar e exportar): ${r.link}`,
      r.warnings.length ? 'Avisos:\n- ' + r.warnings.join('\n- ') : 'Sem avisos.', r.notes.length ? r.notes.join('\n') : '',
      r.alternatives && r.alternatives.length ? 'Fotos alternativas:\n' + r.alternatives.map((a, i) => `${i + 1}. ${a.credito} · ${a.url}`).join('\n') : '',
      r.imagens ? 'Artes finais (JPEG 1080, prontas para o Instagram; links válidos por 7 dias):\n' + r.imagens.map((im) => `${im.n}. ${im.jpg}`).join('\n') : '',
      'Legenda:\n' + r.caption, 'Nada foi publicado.'].filter(Boolean);
    const imgs = final && final.ok ? (final.previews || []).map((p) => ({ type: 'image', data: p.data, mimeType: 'image/jpeg' })) : [];
    return { content: [text(out.join('\n\n')), ...imgs], structuredContent: r };
  });

  if (opts.motor) {
    server.registerTool('render_post', {
      title: 'Artes finais do post (imagens)',
      description: 'Gera as artes FINAIS do post (JPEG 1080 pronto para o Instagram; PNG opcional) no motor de imagens do PC do Victor — o mesmo código e o mesmo resultado do botão Exportar do app — e devolve os links das imagens (válidos por 7 dias) mais prévias. Formatos: carrossel (capa + lâminas), cartao (card único; com "foto" no spec vira post de foto única), texto; formato "story" = 1080×1920 (carrossel/cartão/texto). Para vídeo use render_reels. Aceita o link do app (create_post/editar_post) ou type + spec. Se o motor estiver desligado, devolve o link do app para abrir no navegador. Nada é publicado.',
      inputSchema: {
        link: z.string().optional().describe('Link do app (#carrossel?spec=… ou specUrl=…)'),
        type: z.enum(TYPES).optional(), spec: z.record(z.string(), z.any()).optional(),
        formato: z.enum(['post', 'story']).optional().describe('post 1080×1350 (padrão) ou story 1080×1920'),
        png: z.boolean().optional().describe('Também gerar PNG (padrão: só JPEG)'),
        preview_width: z.number().int().min(160).max(1080).optional().describe('Largura das prévias inline (padrão 480)'),
      },
      annotations: { title: 'Artes finais', ...RO, openWorldHint: true },
    }, async ({ link, type, spec, formato, png, preview_width }) => {
      let t = type, sp = spec;
      try {
        if (link || !sp) { const r = await parsePostLink(link, spec, { store: ctx.store, publicUrl: ctx.publicUrl }); t = t || r.type; sp = r.spec; }
        if (!t) t = sp.text ? 'texto' : sp.slides && sp.slides.length ? 'carrossel' : 'cartao';
        if (formato) { sp = Object.assign({}, sp); if (t === 'texto') sp.format = formato; else sp.formato = formato; link = undefined; }
      } catch (e) { return { isError: true, content: [text('Não consegui ler o post: ' + e.message)] }; }
      const v = validate(t, sp, { fit: false });
      if (!v.ok) return { isError: true, content: [text('Spec inválido:\n- ' + v.errors.join('\n- '))] };
      const fotoAviso = await tirarFotoComPessoa(v.spec, t);
      const appLink = (fotoAviso.length ? '' : link) || buildLink(t, v.spec, appUrl);
      const out = await ctx.motor.render(t, v.spec, { formats: png ? ['jpg', 'png'] : ['jpg'], previewWidth: preview_width, maxPreviews: 10 });
      if (!out.ok) return { content: [text(`Motor de imagens indisponível (${out.message}). Abra o link do app para ver e exportar: ${appLink}`)], structuredContent: { motor: 'offline', link: appLink, motivo: out.code } };
      const lines = out.imagens.map((im) => `${im.n}. ${(im.info && im.info.tipo) || 'lâmina'} ${im.width}×${im.height} — JPEG: ${im.jpg}${im.png ? ' · PNG: ' + im.png : ''}${im.info && im.info.overflow ? ' · TEXTO VAZANDO' : ''}${im.info && im.info.aviso ? ' · aviso: ' + im.info.aviso : ''}`);
      return { content: [text(`${out.imagens.length} arte(s) final(is) — ${summarize(t, v.spec)} (motor ${out.cache ? 'cache' : Math.round((out.tempos.total || 0)) + ' ms'}; links válidos por 7 dias):\n${lines.join('\n')}${[...(out.avisos || []), ...fotoAviso].length ? '\nAvisos: ' + [...(out.avisos || []), ...fotoAviso].join('; ') : ''}\nLink do app: ${appLink}\nNada foi publicado.`), ...out.previews.map((p) => ({ type: 'image', data: p.data, mimeType: 'image/jpeg' }))],
        structuredContent: { type: t, imagens: out.imagens, tempos: out.tempos, app: out.app, avisos: [...(out.avisos || []), ...fotoAviso], expira_em: out.expira_em, cache: !!out.cache, link: appLink } };
    });
    server.registerTool('render_reels', {
      title: 'Reels (vídeo MP4) no motor VivioMed',
      description: 'Gera um Reels do tema VivioMed: MP4 H.264 1080×1920, 30 fps, com movimento sutil da marca (entrada dos textos, barras crescendo, número contando, foto com leve aproximação e o momento de marca no fecho), mais a capa do Reels em JPEG. Só o motor VivioMed (PC do Victor) desenha vídeo; desligado, devolve um link do app com as cenas como carrossel Story para revisar. Cenas: a 1ª é "capa" (o gancho), depois texto/barras/numero e, por último, "fim" (com a linha de fonte). Números só do artigo; foto com crédito. Nada é publicado.',
      inputSchema: REELS_INPUT,
      annotations: { title: 'Reels (vídeo)', ...RO, openWorldHint: true },
    }, async ({ cenas, handle, preview_width, fundo }) => {
      const spec = { tema: 'viviomed', handle: handle || '@vivio.med', cenas };
      if (fundo != null && fundo !== false) spec.fundo = fundo; // fundo de textura padrão (opt-in)
      const fotoAvisoR = await tirarFotoComPessoa(spec, 'reels');
      const roteiro = reelsToStoryboard(spec);
      const vr = validate('carrossel', roteiro, { fit: false });
      const appLink = buildLink('carrossel', vr.ok ? vr.spec : roteiro, appUrl);
      const out = await ctx.motor.render('reels', spec, { formats: ['jpg'], previewWidth: preview_width, maxPreviews: 1 });
      if (!out.ok) {
        const why = out.code === 'entrada' || out.code === 'reels' ? `O motor recusou o Reels: ${out.message}` : `Motor VivioMed indisponível (${out.message}).`;
        return { isError: out.code === 'entrada', content: [text(`${why} O vídeo só sai do motor. Roteiro para revisar no app (cenas como carrossel Story): ${appLink}`)], structuredContent: { motor: out.code === 'offline' ? 'offline' : out.code, link: appLink, motivo: out.message } };
      }
      const v = out.imagens[0] || {}, inf = v.info || {};
      const lines = [`Reels pronto — ${inf.duracao_s} s, ${inf.cenas} cenas, ${inf.video || 'MP4'} (motor ${out.cache ? 'cache' : Math.round(out.tempos.total || 0) + ' ms'}; links válidos por 7 dias):`,
        `Vídeo (MP4): ${v.mp4}`, `Capa do Reels (JPEG): ${v.jpg}`, [...(out.avisos || []), ...fotoAvisoR].length ? 'Avisos: ' + [...(out.avisos || []), ...fotoAvisoR].join('; ') : 'Sem avisos.', `Roteiro no app (Story): ${appLink}`, 'Nada foi publicado.'];
      return { content: [text(lines.join('\n')), ...out.previews.map((p) => ({ type: 'image', data: p.data, mimeType: 'image/jpeg' }))],
        structuredContent: { type: 'reels', video: v.mp4, capa: v.jpg, info: inf, tempos: out.tempos, avisos: [...(out.avisos || []), ...fotoAvisoR], expira_em: out.expira_em, cache: !!out.cache, link: appLink } };
    });
    server.registerTool('status_motor', {
      title: 'Status do motor de imagens',
      description: 'Diz se o motor de imagens (PC do Victor) está ligado, a versão do app que ele usa e se o tema protegido está disponível. Ligado: create_post e render_post devolvem as artes finais; desligado: devolvem o link do app.',
      inputSchema: {}, annotations: { title: 'Status do motor', ...RO, openWorldHint: false },
    }, async () => {
      const all = ctx.motor.statusAll ? await ctx.motor.statusAll() : { viviomed: await ctx.motor.status() };
      const line = (id, nome, st) => st && st.online ? `${nome}: LIGADO (v${st.versao || '?'}; app ${st.app ? st.app.versao + ' · cópia ' + st.app.copia : '?'}${st.formatos ? '; formatos: ' + st.formatos.join(', ') : ''}).` : `${nome}: desligado — posts desse tema saem como link do app (o navegador desenha).`;
      const lines = [line('viviomed', 'Motor VivioMed', all.viviomed)]; if (all.pessoal) lines.push(line('pessoal', 'Motor pessoal (WebDiet/Nanquim/@vicmartellacci)', all.pessoal));
      return { content: [text(lines.join('\n'))], structuredContent: Object.assign({ online: !!(all.viviomed && all.viviomed.online) }, all) };
    });
  } else if (opts.renderer) {
    server.registerTool('render_post', {
      title: 'Prévia em imagem do post',
      description: 'Renderiza o post no servidor (Chromium sem tela, com o mesmo renderizador do app) e devolve as lâminas como imagens para conferir. Carrossel = capa + slides. O PNG final continua sendo exportado no app.',
      inputSchema: {
        type: z.enum(TYPES), spec: z.record(z.string(), z.any()),
        format: z.enum(['post', 'story', 'square']).optional().describe('post 1080×1350, story 1080×1920, square só no texto'),
        image_type: z.enum(['jpeg', 'png']).optional().describe('jpeg (padrão, leve) ou png'),
        max_width: z.number().int().min(270).max(1080).optional().describe('Largura das imagens (padrão 540; 1080 = final)'),
      },
      annotations: { title: 'Prévia em imagem', ...RO, openWorldHint: true },
    }, async ({ type, spec, format, image_type, max_width }) => {
      const v = validate(type, spec, { fit: false });
      if (!v.ok) return { isError: true, content: [text('Spec inválido:\n- ' + v.errors.join('\n- '))] };
      try {
        const imgs = await opts.renderer(type, v.spec, { format, imageType: image_type || 'jpeg', maxWidth: max_width || 540, checkFit: true });
        const notes = imgs.map((im, i) => `${i + 1}. ${(im.info && im.info.tipo) || 'lâmina'} ${im.width}×${im.height}${im.info && im.info.aviso ? ' · aviso: ' + im.info.aviso : ''}${im.info && im.info.overflow ? ' · TEXTO VAZANDO' : ''}`);
        return { content: [text(`${imgs.length} imagem(ns) (${summarize(type, v.spec)}):\n${notes.join('\n')}\nLink do app: ${buildLink(type, v.spec, appUrl)}`), ...imgs.map((im) => ({ type: 'image', data: im.data, mimeType: im.mime }))] };
      } catch (e) { return { isError: true, content: [text('Não consegui renderizar: ' + e.message + '. Use o link do create_post.')] }; }
    });
  }


  // ---- enxergar e tocar: post e Instagram direto do MCP ----
  const igBase = () => (ctx.publicUrl || 'https://webdiet-mcp.vmartellacci.workers.dev').replace(/\/$/, '');
  // v1.8: as rotas /instagram/* exigem a chave do MCP — o próprio servidor manda a dele
  // No Worker, um fetch para o próprio *.workers.dev volta 404 (subrequest para si mesmo): opts.igFetch chama o
  // handler do Instagram direto, em processo. Fora do Worker (Node), vale o fetch HTTP normal.
  const igFetch = (u, init) => (opts.igFetch ? opts.igFetch(u, init) : fetch(u, init));
  const igHeaders = (extra) => Object.assign({}, extra || {}, opts.igKey ? { Authorization: 'Bearer ' + opts.igKey } : {});
  const igGet = async (path) => { const r = await igFetch(igBase() + path, { headers: igHeaders() }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status)); return j; };

  server.registerTool('ver_post', {
    title: 'Ver um post (ler link ou spec)',
    description: 'Enxerga um post já criado: recebe o link do app (#carrossel?spec=… ou specUrl) ou o spec, e devolve tipo, resumo, foto/crédito, legenda embutida e o spec completo — para conferir e decidir edições sem abrir o app.',
    inputSchema: { link: z.string().optional().describe('Link do app devolvido pelo create_post'), spec: z.record(z.string(), z.any()).optional() },
    annotations: { title: 'Ver um post', ...RO, openWorldHint: true },
  }, async ({ link, spec }) => {
    try {
      const r = await parsePostLink(link, spec, { store: ctx.store, publicUrl: ctx.publicUrl });
      const type = r.type || (r.spec.text ? 'texto' : r.spec.slides ? 'carrossel' : 'cartao');
      const v = validate(type, r.spec, { fit: false });
      const out = { type, summary: summarize(type, v.spec || r.spec), foto: r.spec.foto || null, credito: r.spec.credito || null, legenda: r.spec.legenda || null, valido: v.ok, erros: v.errors || [], spec: r.spec };
      return { content: [text(`${type}: ${out.summary}\nFoto: ${out.foto || '(sem foto)'}\nCrédito: ${out.credito || '—'}\nSpec:\n${asJson(r.spec)}`)], structuredContent: out };
    } catch (e) { return { isError: true, content: [text('Não consegui ver o post: ' + e.message)] }; }
  });

  server.registerTool('editar_post', {
    title: 'Editar um post (link novo)',
    description: 'Edita um post existente sem recriar do zero: recebe o link do app (ou spec) + "alteracoes" (merge profundo; null apaga um campo; arrays substituem, ex.: slides inteiros) e devolve o link novo já editado, validado. Ex.: trocar headline, foto (url de search_photos), layout, variante, legenda. Nada é publicado.',
    inputSchema: {
      link: z.string().optional(), spec: z.record(z.string(), z.any()).optional(),
      type: z.enum(TYPES).optional().describe('Só se o link não disser o tipo'),
      alteracoes: z.record(z.string(), z.any()).describe('Campos a mudar, ex.: {"capa":{"headline":"Nova *manchete*"},"layout":"cartao"}'),
    },
    annotations: { title: 'Editar um post', ...RO, openWorldHint: true },
  }, async ({ link, spec, type, alteracoes }) => {
    try {
      const r = await parsePostLink(link, spec, { store: ctx.store, publicUrl: ctx.publicUrl });
      const t = type || r.type || (r.spec.text ? 'texto' : r.spec.slides ? 'carrossel' : 'cartao');
      const novo = patchSpec(r.spec, alteracoes);
      const fotoAvisoE = await tirarFotoComPessoa(novo, type || r.type);
      const v = validate(t, novo);
      if (!v.ok) return { isError: true, content: [text('Edição inválida:\n- ' + v.errors.join('\n- '))], structuredContent: { errors: v.errors, spec: novo } };
      let url = buildLink(t, v.spec, appUrl), via = 'spec';
      if (url.length > (ctx.linkMax || DEFAULT_LINK_MAX)) {
        const h = await hostSpec(v.spec, { store: ctx.store, publicUrl: ctx.publicUrl, githubToken: ctx.githubToken });
        if (h && h.url) { url = buildSpecUrlLink(t, h.url, appUrl); via = 'specUrl/' + h.via; }
      }
      return { content: [text(`Post editado (${t}): ${summarize(t, v.spec)}\nLink novo: ${url}\nNada foi publicado.`)],
        structuredContent: { type: t, link: url, link_via: via, summary: summarize(t, v.spec), warnings: [...(v.warnings || []), ...fotoAvisoE], spec: v.spec } };
    } catch (e) { return { isError: true, content: [text('Não consegui editar: ' + e.message)] }; }
  });

  server.registerTool('instagram_status', {
    title: 'Instagram: status da conexão',
    description: 'Mostra se a @vivio.med está conectada e se o token pode publicar e comentar (can_publish / can_comment / missing_permissions). Consulte antes de prometer publicar, apagar ou comentar.',
    inputSchema: {}, annotations: { title: 'Instagram: status', ...RO, openWorldHint: true },
  }, async () => {
    try { const j = await igGet('/instagram/status');
      return { content: [text(j.connected ? `Conectado como @${j.username}. Publicar: ${j.can_publish ? 'sim' : 'NÃO'}. Comentar: ${j.can_comment ? 'sim' : 'NÃO'}${j.missing_permissions && j.missing_permissions.length ? ' — falta: ' + j.missing_permissions.join(', ') : ''}.` : 'Instagram não conectado.')], structuredContent: j };
    } catch (e) { return { isError: true, content: [text('Não consegui ler o status: ' + e.message)] }; }
  });

  server.registerTool('instagram_feed', {
    title: 'Instagram: ver perfil e posts',
    description: 'Enxerga a @vivio.med: perfil, número de posts e os posts recentes com id, tipo, permalink e legenda — os ids servem para instagram_apagar_post.',
    inputSchema: {}, annotations: { title: 'Instagram: feed', ...RO, openWorldHint: true },
  }, async () => {
    try { const j = await igGet('/instagram/feed');
      const lines = (j.media || []).map((m) => `- ${m.id} · ${m.media_type} · ${m.permalink}\n  ${(m.caption || '').split('\n')[0]}`);
      return { content: [text(`@${j.profile.username} · ${j.profile.media_count} post(s)\n${lines.join('\n') || '(nenhum post)'}`)], structuredContent: j };
    } catch (e) { return { isError: true, content: [text('Não consegui ler o feed: ' + e.message)] }; }
  });

  server.registerTool('instagram_apagar_post', {
    title: 'Instagram: apagar um post',
    description: 'Apaga um post da @vivio.med pela API (vai para Excluídos recentes por 30 dias). SÓ chame depois que o usuário confirmar explicitamente qual post apagar, passando confirmacao: "APAGAR". Pegue o media_id em instagram_feed.',
    inputSchema: { media_id: z.string().describe('Id do post (instagram_feed)'), confirmacao: z.literal('APAGAR').describe('Só depois da confirmação explícita do usuário') },
    annotations: { title: 'Instagram: apagar post', readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
  }, async ({ media_id }) => {
    try {
      const r = await igFetch(igBase() + '/instagram/delete', { method: 'POST', headers: igHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify({ media_id }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.deleted) return { isError: true, content: [text('Não apagou: ' + (j.error || ('HTTP ' + r.status)))], structuredContent: j };
      return { content: [text(`Post ${media_id} apagado (30 dias em Excluídos recentes).`)], structuredContent: j };
    } catch (e) { return { isError: true, content: [text('Não consegui apagar: ' + e.message)] }; }
  });

  server.registerTool('instagram_comentar', {
    title: 'Instagram: comentar um post',
    description: 'Comenta como a @vivio.med, pela API. SÓ chame depois que o usuário aprovar explicitamente o texto exato do comentário, passando confirmacao: "COMENTAR". Comentário bem humano, reagindo ao conteúdo do post, sem autopromoção e nunca genérico. Precisa da permissão instagram_manage_comments no token; confira com instagram_status (can_comment). LIMITE DO INSTAGRAM: a API só comenta em post da própria @vivio.med; em post de terceiro, só responde quando a @vivio.med foi mencionada na legenda ou num comentário (mencao: true, com comment_id se a menção foi num comentário). Sem menção, o Graph recusa (erro 100/33) e o comentário precisa ser feito no app. Para achar o media_id de um post de terceiro, passe username + permalink (ou legenda_trecho) que o servidor resolve via business_discovery.',
    inputSchema: {
      media_id: z.string().optional().describe('Id do post onde comentar (media id do Graph), se já souber'),
      username: z.string().optional().describe('@ do dono do post, para resolver o media_id via business_discovery'),
      permalink: z.string().optional().describe('Link do post (instagram.com/p/... ou /reel/...), junto do username'),
      legenda_trecho: z.string().optional().describe('Trecho da legenda do post, alternativa ao permalink para resolver o media_id'),
      mencao: z.boolean().optional().describe('true quando a @vivio.med foi mencionada no post (legenda ou comentário): responde pela rota de menções, único caminho em post de terceiro'),
      comment_id: z.string().optional().describe('Id do comentário que mencionou a @vivio.med, quando a menção foi num comentário'),
      texto: z.string().min(1).max(2200).describe('Texto exato do comentário, já aprovado pelo usuário'),
      confirmacao: z.literal('COMENTAR').describe('Só depois da confirmação explícita do usuário'),
    },
    annotations: { title: 'Instagram: comentar post', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  }, async ({ media_id, username, permalink, legenda_trecho, mencao, comment_id, texto }) => {
    if (!media_id && !(username && (permalink || legenda_trecho))) {
      return { isError: true, content: [text('Não sei em qual post comentar. Passe media_id, ou username + permalink (ou legenda_trecho) do post.')] };
    }
    try {
      const payload = { message: texto };
      if (media_id) payload.media_id = media_id;
      if (username) payload.username = username;
      if (permalink) payload.permalink = permalink;
      if (legenda_trecho) payload.legenda_trecho = legenda_trecho;
      if (mencao) payload.mencao = true;
      if (comment_id) payload.comment_id = comment_id;
      const r = await igFetch(igBase() + '/instagram/comment', { method: 'POST', headers: igHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify(payload) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.commented) return { isError: true, content: [text('Não comentou: ' + (j.error || ('HTTP ' + r.status)))], structuredContent: j };
      return { content: [text(`Comentário publicado no post ${j.media_id} (id ${j.comment_id}${j.via === 'mencao' ? ', via menção' : ''}).`)], structuredContent: j };
    } catch (e) { return { isError: true, content: [text('Não consegui comentar: ' + e.message)] }; }
  });

  server.registerTool('caption_template', {
    title: 'Modelo de legenda WebDiet',
    description: 'Monta a legenda no padrão do tema escolhido (WebDiet ou VivioMed) (gancho, estudo, achado, na prática, ressalvas, fonte, CTA, hashtags, alt text e checklist). O create_post já devolve a legenda pronta; use esta para refazer. Campos vazios voltam como {{marcadores}}.',
    inputSchema: {
      gancho: z.string().optional(), estudo: z.string().optional(), achado: z.string().optional(),
      pratica: z.array(z.string()).optional(), limites: z.array(z.string()).optional(),
      fonte: z.string().optional().describe('Autores. Título. Revista, mês/ano. doi:…'), link: z.string().optional(),
      credito: z.string().optional(), cta: z.string().optional(), hashtags: z.array(z.string()).optional(), alt: z.string().optional(),
    },
    annotations: { title: 'Modelo de legenda', ...RO, openWorldHint: false },
  }, async (f) => ({ content: [text(captionTemplate(f))] }));

  const promptArgs = {
    artigo: z.string().optional().describe('DOI, PMID, link ou texto do artigo (opcional)'),
    tema: z.string().optional().describe('Tema para buscar artigos, se não houver artigo (ex.: "creatina em idosos") — é o assunto da busca, não a marca'),
    marca: z.enum(['webdiet', 'viviomed']).optional().describe('Tema da marca: webdiet ou viviomed. Se não informado, pergunte ao usuário antes de gerar.'),
    tipo: z.enum(TYPES).optional().describe('carrossel, cartao ou texto — se não informado, pergunte ao usuário antes de gerar; nunca assuma carrossel.'),
    foto: z.string().optional().describe('URL de foto já escolhida (opcional)'),
  };
  const promptFn = async ({ artigo, tema, marca, tipo, foto }) => ({ messages: [{ role: 'user', content: { type: 'text', text: artigoCarrosselPrompt({ artigo, tema, marca, tipo, foto }) } }] });
  server.registerPrompt('artigo_carrossel', { title: 'Artigo → carrossel WebDiet', description: 'Cole ou busque um artigo; o modelo pergunta o tema (WebDiet ou VivioMed) e o formato, lê, escreve em pt-BR na voz do tema escolhido, cria o post e devolve link + legenda.', argsSchema: promptArgs }, promptFn);
  server.registerPrompt('post_cientifico', { title: 'Post científico WebDiet (por tema)', description: 'Mesmo fluxo, partindo de um tema: busca o estudo, lê, escreve, cria o post.', argsSchema: promptArgs }, promptFn);

  const res = (name, uri, title, mimeType, get) => server.registerResource(name, uri, { title, mimeType }, async (u) => ({ contents: [{ uri: u.href, mimeType, text: get() }] }));
  res('guia', 'webdiet://guia', 'Guia de estilo WebDiet (completo)', 'text/markdown', () => styleGuide('tudo'));
  res('esquema', 'webdiet://esquema', 'Esquema do spec e limites', 'text/markdown', () => SCHEMA_DOC);
  res('exemplo-glp1', 'webdiet://exemplos/glp1', 'Exemplo: carrossel GLP-1 + treino de força', 'application/json', () => JSON.stringify(EXAMPLE_GLP1, null, 2));
  res('legenda', 'webdiet://legenda', 'Modelo de legenda', 'text/markdown', () => captionTemplate({}));
  return server;
}
