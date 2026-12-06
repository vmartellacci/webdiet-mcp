// WebDiet MCP · definição única do servidor (stdio, HTTP em Node e Cloudflare Worker).
// Foco: artigo científico → post pronto no design WebDiet (link do app + legenda).
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { TYPES, validate, summarize } from './schema.js';
import { buildLink, DEFAULT_APP_URL } from './link.js';
import { searchPhotos } from './photos.js';
import { searchArticles, readArticle } from './articles.js';
import { createPost } from './compose.js';
import { readLastType, proximoTipo } from './hosting.js';
import { styleGuide, captionTemplate, artigoCarrosselPrompt, SCHEMA_DOC, EXAMPLE_GLP1 } from './style.js';

export const VERSION = '1.1.0';

// create_post: "type" e "tema" são OBRIGATÓRIOS — a IA não consegue gerar sem
// perguntar ao usuário. Sem eles o zod recusa a chamada (nunca assuma formato/tema).
export const CREATE_POST_INPUT = {
  type: z.enum(TYPES).describe('OBRIGATÓRIO — pergunte ao usuário antes de gerar: carrossel | cartao | texto. A chamada é recusada sem ele; nunca assuma um formato.'),
  tema: z.enum(['webdiet', 'viviomed']).optional().describe('Tema da marca: viviomed é o padrão, SEMPRE — só passe webdiet se o usuário pedir outro tema explicitamente. Se não informado, o servidor usa viviomed (protegido por senha no app — o link pede a senha; sem ela, abre em WebDiet).'),
  spec: z.record(z.string(), z.any()).optional().describe('Spec no esquema de webdiet_style_guide (capa, slides, foto, credito…). Pode omitir etiqueta, citação, foto e layout.'),
  article: z.union([z.string(), z.record(z.string(), z.any())]).optional().describe('DOI, PMID, PMCID ou URL do artigo, ou o objeto devolvido por read_article'),
  photo: z.string().optional().describe('URL https da foto escolhida (desliga a escolha automática)'),
  photo_query: z.string().optional().describe('Cena em inglês para a foto automática, ex.: "woman lifting dumbbells gym"'),
  auto_photo: z.boolean().optional().describe('Escolher foto sozinho quando não houver (padrão true)'),
  check_render: z.boolean().optional().describe('Conferir o caber renderizando (padrão true onde há Chromium)'),
  caption: z.record(z.string(), z.any()).optional().describe('Sobrescreve campos da legenda (gancho, pratica, hashtags, alt…)'),
};
const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true };
const text = (t) => ({ type: 'text', text: t });
const asJson = (o) => JSON.stringify(o, null, 1);

/** Último tipo de post + sugestão do próximo na rotação (para a ferramenta MCP). */
export async function ultimoTipoPost(store) {
  const ultimo = await readLastType(store);
  return { ultimo_tipo: ultimo, sugestao: proximoTipo(ultimo), tem_historico: !!ultimo };
}

/**
 * createServer({ appUrl, renderer, store, publicUrl, githubToken, linkMax, jsonSchemaValidator })
 *  renderer: async (type, spec, { format, imageType, maxWidth, checkFit }) => [{ mime, data, width, height, info }]  (só onde há Chromium)
 *  store/publicUrl/githubToken: hospedagem do spec para links curtos (#tipo?specUrl=…)
 */
export function createServer(opts = {}) {
  const appUrl = opts.appUrl || DEFAULT_APP_URL;
  const ctx = { appUrl, renderer: opts.renderer, store: opts.store, publicUrl: opts.publicUrl, githubToken: opts.githubToken, linkMax: opts.linkMax };
  const server = new McpServer(
    { name: 'webdiet-posts', title: 'WebDiet posts', version: VERSION, websiteUrl: 'https://github.com/vmartellacci/webdiet-mcp' },
    {
      instructions: 'Transforma artigos científicos (nutrição, endocrinologia) em posts de Instagram já no design do app WebDiet posts. O TEMA É VIVIOMED, SEMPRE — só use outro tema (WebDiet) se o usuário pedir explicitamente. Antes de gerar qualquer post, pergunte ao usuário o tipo de post (carrossel científico, post com cartão ou texto no traço) e o visual — layout (Sobre a foto, Cartão, Faixa ou Tipográfico), variante (Grafite, Lima, Verde ou Claro) e formato (Post 1080×1350 ou Story 1080×1920; Quadrado só no texto no traço); só gere depois da resposta — nunca assuma o formato nem o mesmo visual. INTERCALE O TIPO: antes de perguntar o formato, consulte ultimo_tipo_post e SUGIRA um tipo diferente do último (rotação carrossel → cartão → texto → carrossel) — nunca o mesmo tipo duas vezes seguidas; se o usuário escolher outro, respeite; se não escolher, use a sugestão. Se o usuário não escolher o visual, varie a cada post (o servidor varia sozinho quando o spec não traz o visual). Fluxo: search_articles ou read_article → escreva o spec em pt-BR com webdiet_style_guide (com "tema"/"theme" = "viviomed", só outro se o usuário pedir) → create_post com o parâmetro "tema" (escolhe a foto, confere tamanho e números, devolve link + legenda). VIVIOMED JÁ É O FORMATO: quando o tema é VivioMed, NÃO pergunte as regras da marca (cores, tom, hashtags) e NÃO descreva o post como WebDiet — a identidade VivioMed (cores, fontes, logo) é aplicada pelo app, sozinha, a partir do tema; você só escreve o conteúdo e passa "tema": "viviomed" no spec e no create_post. Nunca use @webdiet.com.br nem #webdiet num post VivioMed. NENHUM formato é o padrão — nunca chame o carrossel de padrão nem o assuma. Só números do artigo. Nada é publicado: o link abre o app para revisão humana.',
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
    description: 'Busca fotos de licença livre (CC0, domínio público, CC BY, CC BY-SA; sem NC/ND) no Openverse e no Wikimedia Commons, sem chave. Devolve opções numeradas com url (use em "foto" ou em "photo" do create_post), thumb, autor, licença, página de origem e o crédito pronto. Consultas em inglês, de cena; separe várias com "|". O create_post já escolhe uma sozinho se você não passar foto.',
    inputSchema: {
      query: z.string().min(2).max(200).describe('Ex.: "woman lifting dumbbells gym|strength training"'),
      n: z.number().int().min(1).max(20).optional().describe('Quantas opções (padrão 8)'),
      tall: z.boolean().optional().describe('Prefere fotos verticais (story 9:16)'),
    },
    annotations: { title: 'Buscar fotos de licença livre', ...RO, openWorldHint: true },
  }, async ({ query, n, tall }) => {
    const r = await searchPhotos(query, n || 8, { tall });
    const lines = r.fotos.map((f) => `${f.n}. ${f.titulo || '(sem título)'} — ${f.autor} · ${f.licenca} · ${f.largura}×${f.altura}\n   miniatura: ${f.thumb}\n   url: ${f.url}\n   crédito: ${f.credito}${f.aviso ? '\n   aviso: ' + f.aviso : ''}${f.aviso_resolucao ? '\n   aviso: ' + f.aviso_resolucao : ''}\n   origem: ${f.pagina}`);
    const head = r.total ? `${r.total} fotos para "${query}" (licença livre; confira a página de origem):` : `Nenhuma foto para "${query}". Tente outra consulta em inglês, mais concreta.`;
    return { content: [text([head, ...lines, r.erros.length ? 'Falhas parciais: ' + r.erros.join('; ') : ''].filter(Boolean).join('\n'))], structuredContent: r };
  });

  server.registerTool('create_post', {
    title: 'Criar post pronto no app WebDiet posts',
    description: `Caminho feliz num tiro: recebe o spec (rascunho em pt-BR) e o artigo (DOI/PMID/URL ou o resultado de read_article) e devolve o link do app (${appUrl}) que abre o post já desenhado, mais a legenda com citação e crédito. ANTES DE CHAMAR, PERGUNTE AO USUÁRIO o formato (carrossel, cartao ou texto): "type" é OBRIGATÓRIO e a chamada é recusada sem ele. O tema é VIVIOMED, SEMPRE — só passe "tema": "webdiet" se o usuário pedir outro tema explicitamente; sem "tema" o servidor usa viviomed (ele viaja no spec/link; "viviomed" é protegido por senha no app). Sozinho ele: escolhe a foto de licença livre (se não vier "photo"), escolhe o layout, completa a etiqueta da capa e o slide de fonte com a citação do artigo, deduz o tipo de slide, confere se cada texto cabe (erros dizem o campo e quanto cortar), confere se os números batem com o artigo e encurta o link (specUrl) quando passa do limite. Só com "article" e sem spec, devolve um rascunho pré-preenchido + os fatos do artigo para você escrever o texto e chamar de novo. Não publica nada.`,
    inputSchema: CREATE_POST_INPUT,
    annotations: { title: 'Criar post (link do app + legenda)', ...RO, openWorldHint: true },
  }, async (input) => {
    let r;
    try { r = await createPost(input, ctx); }
    catch (e) { return { isError: true, content: [text('Falhou: ' + e.message)] }; }
    if (r.status === 'erro') return { isError: true, content: [text(`Não criei o post. Corrija e chame de novo:\n- ${r.errors.join('\n- ')}${r.next ? '\n\n' + r.next : ''}`)], structuredContent: r };
    if (r.status === 'precisa_texto') return { content: [text(`Artigo lido: ${r.article.titulo} (${r.article.desenho}).\n${r.next}\n\nRascunho:\n${asJson(r.draft)}\n\nFatos do artigo:\n${asJson({ citacao: r.article.citacao, extraido: r.article.extraido, resumo: r.article.resumo })}`)], structuredContent: r };
    const out = [`${r.title} pronto: ${r.summary}`, `Link do app (abre o post desenhado para revisar e exportar): ${r.link}`,
      r.warnings.length ? 'Avisos:\n- ' + r.warnings.join('\n- ') : 'Sem avisos.', r.notes.length ? r.notes.join('\n') : '',
      r.alternatives && r.alternatives.length ? 'Fotos alternativas:\n' + r.alternatives.map((a, i) => `${i + 1}. ${a.credito} · ${a.url}`).join('\n') : '',
      'Legenda:\n' + r.caption, 'Nada foi publicado.'].filter(Boolean);
    return { content: [text(out.join('\n\n'))], structuredContent: r };
  });

  if (opts.renderer) {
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
