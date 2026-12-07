// Agente local guiado: o programa orquestra (busca, leitura, foto, validação,
// link) e o modelo local só faz a parte que exige linguagem — escrever o post
// em pt-BR dentro de um JSON pequeno e fechado. Se o texto não cabe ou um
// número não bate com o artigo, o erro volta para o modelo corrigir (loop).
//
// Por que não deixar o modelo chamar as ferramentas MCP sozinho? Modelo local
// pequeno se perde com muitas ferramentas e contexto gigante. Aqui ele recebe
// só os fatos do artigo + o molde exato da resposta. Qualidade sobe, custo: zero.

const plain = (t) => String(t || '').replace(/[*|]/g, '').trim();
const len = (t) => plain(t).length;
const clean = (t) => String(t == null ? '' : t).replace(/\r\n?/g, '\n').trim();
const cleanLine = (t) => clean(t).replace(/\s*\n\s*/g, ' ').replace(/\s{2,}/g, ' ');
const asArray = (v) => (Array.isArray(v) ? v : v == null || v === '' ? [] : [v]);
const cap = (t, n) => (String(t || '').length > n ? String(t).slice(0, n) + '…' : String(t || ''));

export function compactArticle(a) {
  if (!a) return null;
  const e = a.extraido || {};
  return {
    titulo: a.titulo || '',
    revista: a.revista || '',
    data: a.data || '',
    desenho: a.desenho || '',
    forca_evidencia: a.forca_evidencia,
    citacao: a.citacao || '',
    etiqueta_capa: a.etiqueta_capa || '',
    doi: a.doi || '',
    pmid: a.pmid || '',
    url: a.url || '',
    resumo: cap(a.resumo || '', 5200),
    extraido: {
      n: e.n || '',
      duracao: e.duracao || '',
      populacao: asArray(e.populacao).slice(0, 3),
      intervencao_comparacao: asArray(e.intervencao_comparacao).slice(0, 3),
      resultados_com_numeros: asArray(e.resultados_com_numeros).slice(0, 12),
      limitacoes_declaradas: asArray(e.limitacoes_declaradas).slice(0, 8),
    },
    tabelas: asArray(a.tabelas).slice(0, 4),
    texto_completo_trecho: cap(a.texto_completo || '', a.resumo ? 3600 : 8000),
    texto_colado_trecho: cap(a.texto_colado || '', a.resumo ? 3600 : 8000),
    numeros_do_artigo: asArray(a.numeros_do_artigo).slice(0, 260),
    avisos: asArray(a.avisos),
  };
}

const S = (max) => ({ type: 'string', maxLength: max });
const arrS = (maxItems, maxLen) => ({ type: 'array', maxItems, items: S(maxLen) });
const legendaSchema = {
  type: 'object', additionalProperties: false,
  properties: {
    gancho: S(220), estudo: S(420), achado: S(520),
    pratica: arrS(4, 180), limites: arrS(4, 180),
    hashtags: arrS(10, 40), alt: S(320),
  },
  required: ['gancho', 'estudo', 'achado', 'pratica', 'limites', 'hashtags', 'alt'],
};
const capaSchema = {
  type: 'object', additionalProperties: false,
  properties: { headline: S(95), sub: S(110) },
  required: ['headline', 'sub'],
};

export function contentSchema(type) {
  if (type === 'texto') {
    return {
      type: 'object', additionalProperties: false,
      properties: { text: S(220), photo_query: S(120), legenda: legendaSchema },
      required: ['text', 'photo_query', 'legenda'],
    };
  }
  if (type === 'cartao') {
    return {
      type: 'object', additionalProperties: false,
      properties: { capa: capaSchema, photo_query: S(120), legenda: legendaSchema },
      required: ['capa', 'photo_query', 'legenda'],
    };
  }
  return {
    type: 'object', additionalProperties: false,
    properties: {
      capa: capaSchema,
      achado: {
        type: 'object', additionalProperties: false,
        properties: { titulo: S(70), corpo: S(380) }, required: ['titulo', 'corpo'],
      },
      numeros: {
        type: 'object', additionalProperties: false,
        properties: {
          numero: S(10), rotulo: S(80), corpo: S(220),
          barras: {
            type: 'array', maxItems: 4,
            items: {
              type: 'object', additionalProperties: false,
              properties: {
                rotulo: S(28), valor: { type: 'number' }, texto: S(12), destaque: { type: 'boolean' },
              },
              required: ['rotulo', 'valor', 'texto', 'destaque'],
            },
          },
        },
        required: ['numero', 'rotulo', 'barras', 'corpo'],
      },
      pratica: {
        type: 'object', additionalProperties: false,
        properties: { titulo: S(50), itens: arrS(5, 95) }, required: ['titulo', 'itens'],
      },
      limites: arrS(4, 90),
      photo_query: S(120),
      legenda: legendaSchema,
    },
    required: ['capa', 'achado', 'numeros', 'pratica', 'limites', 'photo_query', 'legenda'],
  };
}

function typeInstructions(type) {
  if (type === 'texto') {
    return [
      '- "text": uma frase curta e forte com o achado (até 220 caracteres). Pode marcar *uma palavra* com asteriscos. Sem emoji.',
      '- A frase precisa ser fiel ao estudo: nada de promessa além do que foi medido.',
    ].join('\n');
  }
  if (type === 'cartao') {
    return [
      '- "capa.headline": até 12 palavras, com a *palavra-chave* entre asteriscos. Afirmativa ou pergunta direta.',
      '- "capa.sub": quem foi estudado, quantos e por quanto tempo (até 110 caracteres), só com dados do artigo.',
    ].join('\n');
  }
  return [
    '- "capa.headline": até 12 palavras, com a *palavra-chave* entre asteriscos. Afirmativa ou pergunta direta.',
    '- "capa.sub": quem foi estudado, quantos e por quanto tempo (até 110 caracteres).',
    '- "achado.titulo": até 70 caracteres, com *ênfase* se ajudar.',
    '- "achado.corpo": até 380 caracteres, 1 ou 2 parágrafos curtos separados por linha em branco. Desenho do estudo, população e resultado principal.',
    '- "numeros.numero": o número principal, curto (até 10 caracteres, ex.: "1,09 kg", "−22,6 kg", "38%").',
    '- "numeros.rotulo": o que esse número significa (até 80 caracteres).',
    '- "numeros.barras": 2 a 4 barras comparáveis do artigo (valor = número positivo para o comprimento; texto = como aparece, com sinal e unidade). Marque destaque=true só no grupo da intervenção. Se não houver comparação limpa, devolva [].',
    '- "numeros.corpo": nota curta com IC 95% e P quando existirem. Com 2 barras, até 220 caracteres; com 3, até 100; com 4, vazio.',
    '- "pratica.titulo": normalmente "O que levar pro *consultório*".',
    '- "pratica.itens": 3 ou 4 itens acionáveis, cada um até 95 caracteres, sem prometer além do estudo.',
    '- "limites": 2 a 4 limitações que o próprio artigo reconhece, cada uma até 90 caracteres. Traduza, não invente.',
  ].join('\n');
}

export function buildWriterPrompt({ type, tema = 'viviomed', article }) {
  const marca = tema === 'viviomed' ? 'VivioMed' : 'WebDiet';
  const system = [
    `Você é o editor científico da ${marca}. Escreve em português do Brasil, tom de jornal científico para médicos e nutricionistas: claro, direto, sem clichê, sem promessa milagrosa, sem emoji na arte.`,
    'Responda SOMENTE com um objeto JSON válido, sem markdown, sem comentário antes ou depois.',
    'Use só números que aparecem nos fatos do artigo. Nunca invente, nunca arredonde a favor, nunca extrapole. Se um dado não estiver nos fatos, deixe de fora.',
    'Números em padrão brasileiro: vírgula decimal (1,09 kg), sinal de menos tipográfico (−4,1 kg), espaço antes da unidade.',
    tema === 'viviomed'
      ? 'O post é VivioMed. Nunca escreva @webdiet.com.br nem #webdiet.'
      : 'O post é WebDiet (@webdiet.com.br).',
  ].join('\n');
  const user = [
    `Crie o conteúdo de um post do tipo "${type}" a partir dos fatos abaixo.`,
    '',
    typeInstructions(type),
    '- "photo_query": cena concreta em inglês para buscar a foto (objeto do tema em close-up editorial, fundo limpo e desfocado, luz premium; ex.: "glp-1 injection pen close up", "healthy meal bowl top view minimal", "dumbbell rack gym close up"). Evite pessoa genérica sorrindo, foto de rua amadora e cena poluída. Se a população do estudo for o assunto, a cena deve combinar com ela.',
    '- "legenda": gancho, estudo, achado (números exatos), pratica (1 a 3 pontos), limites (2 a 4), hashtags (6 a 10, sem #), alt (descrição da capa para acessibilidade).',
    '',
    'FATOS DO ARTIGO (JSON):',
    JSON.stringify(compactArticle(article), null, 1),
  ].join('\n');
  return { system, user, schema: contentSchema(type) };
}

export function buildRepairPrompt({ type, tema = 'viviomed', article, previous, errors }) {
  const base = buildWriterPrompt({ type, tema, article });
  return {
    system: base.system,
    schema: base.schema,
    user: [
      base.user,
      '',
      'A tentativa anterior foi recusada por estes motivos:',
      ...asArray(errors).map((e) => '- ' + e),
      '',
      'Tentativa anterior (JSON):',
      typeof previous === 'string' ? cap(previous, 6000) : JSON.stringify(previous, null, 1),
      '',
      'Corrija SOMENTE o necessário: encurte o que não coube sem perder os números, troque qualquer número que não esteja nos fatos pelo valor do artigo e devolva o JSON completo de novo.',
    ].join('\n'),
  };
}

function parseValor(v) {
  if (typeof v === 'number') return Math.abs(v);
  const n = parseFloat(String(v || '').replace(/[^\d,.-]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
  return isFinite(n) ? Math.abs(n) : NaN;
}

export function validateContent(type, c, { noPhoto = false } = {}) {
  const errors = [];
  if (!c || typeof c !== 'object' || Array.isArray(c)) return ['a resposta não é um objeto JSON'];
  const req = (path, v, max) => {
    if (!clean(v)) errors.push(`${path}: vazio`);
    else if (max && len(v) > max) errors.push(`${path}: ${len(v)} caracteres, máximo ${max}; corte ~${len(v) - max}`);
  };
  if (!noPhoto) req('photo_query', c.photo_query, 120);
  if (type === 'texto') {
    req('text', c.text, 220);
    return errors;
  }
  req('capa.headline', c.capa && c.capa.headline, type === 'cartao' ? 95 : 75);
  req('capa.sub', c.capa && c.capa.sub, 110);
  const hl = cleanLine(c.capa && c.capa.headline);
  if (hl && plain(hl).split(/\s+/).filter(Boolean).length > 12) errors.push('capa.headline: mais de 12 palavras; encurte');
  if (hl && !/\*[^*]+\*/.test(hl)) errors.push('capa.headline: marque a *palavra-chave* com asteriscos');
  if (type === 'cartao') return errors;
  req('achado.titulo', c.achado && c.achado.titulo, 70);
  req('achado.corpo', c.achado && c.achado.corpo, 380);
  req('numeros.numero', c.numeros && c.numeros.numero, 10);
  req('numeros.rotulo', c.numeros && c.numeros.rotulo, 80);
  const barras = asArray(c.numeros && c.numeros.barras);
  if (barras.length === 1) errors.push('numeros.barras: uma barra só não compara nada; use 2 a 4 ou []');
  if (barras.length > 4) errors.push('numeros.barras: máximo 4');
  barras.forEach((b, i) => {
    req(`numeros.barras[${i}].rotulo`, b && b.rotulo, 28);
    req(`numeros.barras[${i}].texto`, b && b.texto, 12);
    if (!isFinite(parseValor(b && b.valor)) || parseValor(b && b.valor) <= 0) errors.push(`numeros.barras[${i}].valor: precisa ser número positivo`);
  });
  const corpoMax = barras.length >= 4 ? 0 : barras.length === 3 ? 100 : barras.length === 2 ? 220 : 420;
  if (len(c.numeros && c.numeros.corpo) > corpoMax) {
    errors.push(corpoMax
      ? `numeros.corpo: ${len(c.numeros.corpo)} caracteres, máximo ${corpoMax} com ${barras.length} barras; corte ~${len(c.numeros.corpo) - corpoMax}`
      : 'numeros.corpo: com 4 barras não sobra espaço; deixe vazio');
  }
  const itens = asArray(c.pratica && c.pratica.itens).map(cleanLine).filter(Boolean);
  if (itens.length < 2 || itens.length > 5) errors.push('pratica.itens: use de 2 a 5 itens (ideal: 3 ou 4)');
  itens.forEach((it, i) => { if (len(it) > 95) errors.push(`pratica.itens[${i}]: ${len(it)} caracteres, máximo 95`); });
  const limites = asArray(c.limites).map(cleanLine).filter(Boolean);
  if (limites.length < 2 || limites.length > 4) errors.push('limites: use de 2 a 4 limitações do artigo');
  limites.forEach((li, i) => { if (len(li) > 90) errors.push(`limites[${i}]: ${len(li)} caracteres, máximo 90`); });
  return errors;
}

function visualFields(type, visual = {}) {
  const out = {};
  const put = (k, v) => { if (v && v !== 'variar') out[k] = v; };
  if (type === 'texto') {
    put('layout', visual.layout);
    put('variant', visual.variant || visual.swatch);
    put('format', visual.format || visual.formato);
  } else {
    put('layout', visual.layout);
    put('swatch', visual.swatch || visual.variant);
    put('formato', visual.formato || visual.format);
    if (type === 'carrossel') put('miolo', visual.miolo);
  }
  return out;
}

export function contentToSpec(type, c, { tema = 'viviomed', visual = {}, noPhoto = false } = {}) {
  const vf = visualFields(type, visual);
  if (type === 'texto') {
    return {
      text: cleanLine(c.text), mode: 'block', theme: tema,
      ...(noPhoto && !vf.layout ? { layout: 'limpo' } : {}),
      ...vf,
    };
  }
  const spec = {
    tema,
    ...(noPhoto && !vf.layout ? { layout: 'tipografico' } : {}),
    ...vf,
    capa: { headline: cleanLine(c.capa.headline), sub: cleanLine(c.capa.sub) },
  };
  if (type === 'cartao') return spec;
  const barrasRaw = asArray(c.numeros.barras).slice(0, 4);
  let destaqueSeen = false;
  const barras = barrasRaw.map((b) => {
    const destaque = !!b.destaque && !destaqueSeen;
    if (destaque) destaqueSeen = true;
    return {
      rotulo: cleanLine(b.rotulo), valor: parseValor(b.valor), texto: cleanLine(b.texto),
      ...(destaque ? { destaque: true } : {}),
    };
  }).filter((b) => b.rotulo && isFinite(b.valor) && b.valor > 0);
  if (barras.length >= 2 && !barras.some((b) => b.destaque)) barras[barras.length - 1].destaque = true;
  spec.slides = [
    { tipo: 'texto', tag: 'O achado', titulo: cleanLine(c.achado.titulo), corpo: clean(c.achado.corpo), foto: !noPhoto },
    {
      tipo: 'dado', tag: 'Os números', numero: cleanLine(c.numeros.numero), rotulo: cleanLine(c.numeros.rotulo),
      ...(barras.length >= 2 ? { barras } : {}),
      ...(clean(c.numeros.corpo) ? { corpo: clean(c.numeros.corpo) } : {}),
    },
    {
      tipo: 'lista', tag: 'Na prática',
      titulo: cleanLine(c.pratica && c.pratica.titulo) || 'O que levar pro *consultório*',
      itens: asArray(c.pratica && c.pratica.itens).map(cleanLine).filter(Boolean).slice(0, 5),
    },
    {
      tipo: 'fonte', tag: 'Fonte e limites', titulo: 'De onde vem *isso*',
      limites: asArray(c.limites).map(cleanLine).filter(Boolean).slice(0, 4),
      cta: 'Salve e envie pra um colega',
    },
  ];
  return spec;
}

export function captionOverrides(c) {
  const l = (c && c.legenda) || {};
  const out = {};
  for (const k of ['gancho', 'estudo', 'achado', 'alt']) if (clean(l[k])) out[k] = clean(l[k]);
  for (const k of ['pratica', 'limites']) {
    const v = asArray(l[k]).map(cleanLine).filter(Boolean);
    if (v.length) out[k] = v;
  }
  const tags = asArray(l.hashtags)
    .map((h) => cleanLine(h).replace(/^#/, '').replace(/\s+/g, ''))
    .filter(Boolean).slice(0, 10);
  if (tags.length) out.hashtags = tags;
  return out;
}

function stripToolMeta(article) {
  if (!article || typeof article !== 'object') return article;
  const { _isError, _text, ...rest } = article;
  return rest;
}

/**
 * Gera o post com modelo local + ferramentas MCP locais.
 * model: { chatJson({system,user,schema,...}) } · tools: { createPost(args) }
 */
export async function generateLocalPost({
  model, tools, type, tema = 'viviomed', visual = {}, article,
  photoQuery = '', noPhoto = false, attempts = 3, log = () => {},
}) {
  let previous = null;
  let errors = null;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const prompt = errors
      ? buildRepairPrompt({ type, tema, article, previous, errors })
      : buildWriterPrompt({ type, tema, article });
    log(attempt === 1 ? 'modelo local escrevendo o post…' : `modelo local corrigindo (tentativa ${attempt}/${attempts})…`);
    let content;
    try {
      ({ data: content } = await model.chatJson({ ...prompt, temperature: attempt === 1 ? 0.25 : 0.1, maxTokens: 2800, context: 16384 }));
    } catch (e) {
      previous = e.raw || '';
      errors = ['a resposta não era JSON válido: ' + e.message];
      if (attempt === attempts) throw new Error('O modelo local não conseguiu devolver JSON válido. Tente um modelo maior (8B+) ou rode de novo. Detalhe: ' + e.message);
      continue;
    }
    previous = content;
    errors = validateContent(type, content, { noPhoto });
    if (errors.length) {
      log('texto recusado antes de montar: ' + errors.join(' · '));
      if (attempt === attempts) throw new Error('O modelo local não acertou o molde do post:\n- ' + errors.join('\n- ') + '\nTente um modelo maior (8B+) ou rode de novo.');
      continue;
    }
    const spec = contentToSpec(type, content, { tema, visual, noPhoto });
    log('montando o post no MCP local (foto, validação, link)…');
    const result = await tools.createPost({
      type, tema, spec,
      article: stripToolMeta(article),
      ...(noPhoto ? { auto_photo: false } : { photo_query: photoQuery || cleanLine(content.photo_query) }),
      caption: captionOverrides(content),
    });
    const resultErrors = result && result.status === 'erro'
      ? asArray(result.errors)
      : result && result._isError ? [result._text || 'create_post recusou o post'] : null;
    if (resultErrors && resultErrors.length) {
      errors = resultErrors;
      log('MCP recusou: ' + errors.join(' · '));
      if (attempt === attempts) {
        const e = new Error('O post não passou na validação depois de ' + attempts + ' tentativas:\n- ' + errors.join('\n- '));
        e.result = result; e.content = content;
        throw e;
      }
      continue;
    }
    const warnings = asArray(result && result.warnings);
    const badNumbers = warnings.filter((w) => /Números que não achei no artigo/.test(w));
    if (badNumbers.length && attempt < attempts) {
      errors = badNumbers;
      log('número fora do artigo detectado; pedindo correção…');
      continue;
    }
    return { result, content, spec, attemptsUsed: attempt, warnings };
  }
  throw new Error('não consegui gerar o post com o modelo local');
}

/** Traduz um tema em português para uma consulta científica em inglês. */
export async function translateTopicQuery(model, topic) {
  const { data } = await model.chatJson({
    system: 'Você traduz temas de busca científica para inglês. Responda somente com JSON válido.',
    user: `Transforme este tema em uma consulta curta em inglês para PubMed/Europe PMC (termos científicos, sem frases longas): "${topic}"\nJSON: {"query":"..."}`,
    schema: { type: 'object', additionalProperties: false, properties: { query: S(160) }, required: ['query'] },
    temperature: 0, maxTokens: 160, context: 4096,
  });
  const q = cleanLine(data && data.query);
  if (!q) throw new Error('o modelo local não conseguiu traduzir o tema para a busca');
  return q;
}
