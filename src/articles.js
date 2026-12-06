// Artigos científicos sem chave de API: Europe PMC (inclui PubMed/PMC e texto completo aberto), PubMed E-utilities e Crossref.
// Tudo com fetch: roda em Node 18+ e no Cloudflare Workers.
const UA = 'webdiet-mcp/1.0 (https://github.com/vmartellacci/webdiet-mcp; mailto:vmartellacci@users.noreply.github.com)';
const EPMC = 'https://www.ebi.ac.uk/europepmc/webservices/rest';
const MES = ['jan.', 'fev.', 'mar.', 'abr.', 'mai.', 'jun.', 'jul.', 'ago.', 'set.', 'out.', 'nov.', 'dez.'];

async function get(url, { json = true, timeoutMs = 25000 } = {}) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: json ? 'application/json' : '*/*' }, signal: ctl.signal, redirect: 'follow' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return json ? await r.json() : await r.text();
  } finally { clearTimeout(t); }
}
const strip = (s) => String(s || '').replace(/<\/(p|sec|title|h\d|li|abstract)>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x2009;|&#8201;|&thinsp;/g, ' ').replace(/&#x2212;|&minus;/g, '−').replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (m, d) => String.fromCodePoint(+d)).replace(/[ \t\u00a0\u2000-\u200b\u202f\u205f]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
const sentences = (t) => String(t || '').replace(/\n+/g, ' ').split(/(?<=[.!?])\s+(?=[A-Z(\[])/).map((s) => s.trim()).filter((s) => s.length > 20);
const isoMonthsAgo = (m) => { const d = new Date(); d.setMonth(d.getMonth() - m); return d.toISOString().slice(0, 10); };

// ------------------------------------------------------------ desenho do estudo
const DESIGNS = [
  ['umbrella review', 10, /umbrella review|overview of (systematic )?reviews/i],
  ['meta-análise', 9, /meta-?analy/i],
  ['revisão sistemática', 8, /systematic review/i],
  ['ensaio clínico randomizado', 8, /randomi[sz]ed (controlled |clinical |crossover |double-blind |placebo-controlled )*trial|\bRCT\b|randomly assigned|were randomi[sz]ed/i],
  ['ensaio clínico', 6, /clinical trial|single-arm trial|open-label trial/i],
  ['coorte prospectiva', 6, /prospective cohort|prospective study/i],
  ['randomização mendeliana', 5, /mendelian randomi/i],
  ['coorte', 5, /cohort/i],
  ['caso-controle', 4, /case-control/i],
  ['transversal', 3, /cross-sectional/i],
  ['revisão narrativa', 2, /\breview\b/i],
];
const ANIMAL = /\b(mice|mouse|rats?|murine|zebrafish|in vitro|cell line|porcine|rodent)\b/i;
export function detectDesign(pubTypes = [], title = '', abstract = '') {
  const pt = pubTypes.join(' | ');
  const animal = ANIMAL.test(title);
  if (/study protocol|protocol for|trial protocol/i.test(title)) return { desenho: 'protocolo de estudo (ainda sem resultados)', forca: 1 };
  // 1) o título manda (uma "narrative review" que cita RCTs continua sendo revisão)
  if (/narrative review|scoping review|\breview\b(?!.*meta-?analy)/i.test(title) && !/systematic review|meta-?analy|umbrella/i.test(title)) return { desenho: 'revisão narrativa', forca: 2 };
  for (const [nome, forca, re] of DESIGNS) if (re.test(title)) return { desenho: nome, forca: animal ? 1 : forca };
  // 2) tipo de publicação do PubMed
  if (/Meta-Analysis/i.test(pt)) return { desenho: 'meta-análise', forca: 9 };
  if (/Systematic Review/i.test(pt)) return { desenho: 'revisão sistemática', forca: 8 };
  if (/Randomized Controlled Trial/i.test(pt)) return { desenho: 'ensaio clínico randomizado', forca: 8 };
  if (/\bReview\b/i.test(pt)) return { desenho: 'revisão narrativa', forca: 2 };
  // 3) começo do resumo
  const hay = String(abstract).slice(0, 900);
  if (ANIMAL.test(hay) && !/\b(humans?|participants|patients|adults)\b/i.test(hay)) return { desenho: 'estudo animal/laboratório', forca: 1 };
  for (const [nome, forca, re] of DESIGNS) if (re.test(hay)) return { desenho: nome, forca: animal ? 1 : forca };
  return { desenho: 'não identificado', forca: 2 };
}

// ------------------------------------------------------------ citação
function authorsShort(list) {
  const a = (list || []).filter(Boolean);
  if (!a.length) return '';
  return a.length > 3 ? a.slice(0, 3).join(', ') + ' et al' : a.join(', ');
}
export function formatCitation(m) {
  const dt = m.data ? new Date(m.data + (m.data.length === 7 ? '-01' : '')) : null;
  const when = dt && !isNaN(dt) ? `${MES[dt.getUTCMonth()]} ${dt.getUTCFullYear()}` : (m.ano || '');
  const parts = [authorsShort(m.autores), String(m.titulo || '').replace(/\.$/, ''), [m.revista, when].filter(Boolean).join(', ')].filter(Boolean);
  return parts.join('. ') + '.' + (m.doi ? ` doi:${m.doi}` : m.pmid ? ` PMID:${m.pmid}` : '');
}
export function journalTag(m) {
  const j = m.revista_curta || m.revista || 'Revista';
  const y = (m.data || '').slice(0, 4) || m.ano || '';
  return `Estudo · ${j.length > 26 ? j.slice(0, 25) + '…' : j} ${y}`.trim();
}

// ------------------------------------------------------------ Europe PMC
function fromEpmc(r) {
  const ji = r.journalInfo || {}, j = ji.journal || {};
  const pubTypes = (r.pubTypeList && r.pubTypeList.pubType) || [];
  const abs = strip(r.abstractText || '');
  const d = detectDesign(pubTypes, r.title, abs);
  const autores = ((r.authorList && r.authorList.author) || []).map((a) => a.fullName || [a.lastName, a.initials].filter(Boolean).join(' ')).filter(Boolean);
  return {
    titulo: strip(r.title).replace(/\.$/, ''), revista: j.title ? titleCase(j.title) : (r.journalTitle || ''), revista_curta: j.isoabbreviation || j.medlineAbbreviation || r.journalTitle || '',
    data: r.firstPublicationDate || r.electronicPublicationDate || (ji.printPublicationDate || ''), ano: r.pubYear || ji.yearOfPublication || '',
    autores: autores.length ? autores : String(r.authorString || '').replace(/\.$/, '').split(/,\s*/).filter(Boolean),
    doi: r.doi || '', pmid: r.pmid || '', pmcid: r.pmcid || '', fonte_api: 'europepmc', ...d,
    tipos: pubTypes, acesso_aberto: r.isOpenAccess === 'Y', resumo: abs,
    url: r.doi ? `https://doi.org/${r.doi}` : r.pmid ? `https://pubmed.ncbi.nlm.nih.gov/${r.pmid}/` : '',
    palavras: [...((r.keywordList && r.keywordList.keyword) || []), ...(((r.meshHeadingList && r.meshHeadingList.meshHeading) || []).map((m) => m.descriptorName))].slice(0, 15),
  };
}
const titleCase = (s) => String(s).replace(/\b([a-z])/g, (m, c, i) => (i && /^(of|and|the|in|for|on)\b/.test(s.slice(i)) ? c : c.toUpperCase()));

async function epmcSearch(q, sinceMonths, n) {
  const from = isoMonthsAgo(sinceMonths), to = new Date().toISOString().slice(0, 10);
  const query = `(${q}) AND FIRST_PDATE:[${from} TO ${to}] AND (SRC:MED OR SRC:PMC) AND HAS_ABSTRACT:Y`;
  const p = new URLSearchParams({ query, format: 'json', resultType: 'core', pageSize: String(Math.min(50, n * 4)) });
  const js = await get(`${EPMC}/search?${p}`);
  return ((js.resultList || {}).result || []).map(fromEpmc);
}
async function epmcOne(query) {
  const p = new URLSearchParams({ query, format: 'json', resultType: 'core', pageSize: '1' });
  const js = await get(`${EPMC}/search?${p}`);
  const r = ((js.resultList || {}).result || [])[0];
  return r ? fromEpmc(r) : null;
}
async function epmcFullText(pmcid) {
  const xml = await get(`${EPMC}/${pmcid}/fullTextXML`, { json: false, timeoutMs: 40000 });
  const body = (xml.match(/<body[\s\S]*<\/body>/i) || [''])[0];
  const secs = [];
  body.replace(/<sec\b[^>]*>\s*<title>([\s\S]*?)<\/title>([\s\S]*?)(?=<sec\b[^>]*>\s*<title>|<\/body>)/gi, (m, t, c) => { secs.push({ titulo: strip(t), texto: strip(c.replace(/<(table-wrap|fig)\b[\s\S]*?<\/\1>/gi, '')) }); return m; });
  const tables = [];
  xml.replace(/<table-wrap\b[\s\S]*?<\/table-wrap>/gi, (m) => { const cap = strip((m.match(/<caption>([\s\S]*?)<\/caption>/i) || [, ''])[1]); if (cap) tables.push(cap.slice(0, 300)); return m; });
  return { secoes: secs.filter((s) => s.texto.length > 80), tabelas: tables.slice(0, 8) };
}

// ------------------------------------------------------------ PubMed e Crossref
async function pubmedSearch(q, sinceMonths, n) {
  const p = new URLSearchParams({ db: 'pubmed', term: `${q} AND hasabstract`, retmode: 'json', retmax: String(Math.min(40, n * 3)), datetype: 'pdat', reldate: String(Math.round(sinceMonths * 30.4)), sort: 'relevance' });
  const js = await get(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?${p}`);
  return ((js.esearchresult || {}).idlist || []);
}
async function pubmedSummary(ids) {
  if (!ids.length) return [];
  const js = await get(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&retmode=json&id=${ids.join(',')}`);
  const res = js.result || {};
  return ids.map((id) => res[id]).filter(Boolean).map((r) => {
    const doi = ((r.articleids || []).find((a) => a.idtype === 'doi') || {}).value || '';
    const d = detectDesign(r.pubtype || [], r.title, '');
    return { titulo: strip(r.title).replace(/\.$/, ''), revista: r.fulljournalname || r.source, revista_curta: r.source, data: (r.sortpubdate || '').slice(0, 10).replace(/\//g, '-'), ano: (r.pubdate || '').slice(0, 4),
      autores: (r.authors || []).map((a) => a.name), doi, pmid: r.uid, pmcid: ((r.articleids || []).find((a) => a.idtype === 'pmc') || {}).value || '', fonte_api: 'pubmed', ...d, tipos: r.pubtype || [], resumo: '',
      url: doi ? `https://doi.org/${doi}` : `https://pubmed.ncbi.nlm.nih.gov/${r.uid}/` };
  });
}
async function crossrefSearch(q, sinceMonths, n) {
  const p = new URLSearchParams({ query: q, filter: `from-pub-date:${isoMonthsAgo(sinceMonths)},type:journal-article,has-abstract:true`, rows: String(Math.min(30, n * 2)), select: 'DOI,title,container-title,short-container-title,published,abstract,author,type' });
  const js = await get(`https://api.crossref.org/works?${p}`);
  return ((js.message || {}).items || []).map(fromCrossref);
}
function fromCrossref(x) {
  const dp = ((x.published || x['published-online'] || x['published-print'] || {})['date-parts'] || [[]])[0];
  const data = dp.length ? [dp[0], String(dp[1] || 1).padStart(2, '0'), String(dp[2] || 1).padStart(2, '0')].join('-') : '';
  const abs = strip(String(x.abstract || '').replace(/<jats:title>[\s\S]*?<\/jats:title>/gi, ''));
  const titulo = strip((x.title || [''])[0]);
  return { titulo, revista: (x['container-title'] || [''])[0], revista_curta: (x['short-container-title'] || [''])[0] || (x['container-title'] || [''])[0], data, ano: String(dp[0] || ''),
    autores: (x.author || []).map((a) => [a.family, (a.given || '').split(/[\s-]+/).map((g) => g[0]).join('')].filter(Boolean).join(' ')), doi: x.DOI || '', pmid: '', pmcid: '', fonte_api: 'crossref',
    ...detectDesign([], titulo, abs), tipos: [x.type].filter(Boolean), resumo: abs, url: x.DOI ? `https://doi.org/${x.DOI}` : '' };
}

// ------------------------------------------------------------ busca
/** searchArticles("tirzepatide resistance training", 6, 8) — recentes e com desenho forte primeiro. */
export async function searchArticles(query, sinceMonths = 6, n = 8) {
  sinceMonths = Math.max(1, Math.min(60, +sinceMonths || 6)); n = Math.max(1, Math.min(20, n | 0 || 8));
  const errs = [], pool = [];
  const [ep, pmIds, cr] = await Promise.all([
    epmcSearch(query, sinceMonths, n).catch((e) => { errs.push('Europe PMC: ' + e.message); return []; }),
    pubmedSearch(query, sinceMonths, n).catch((e) => { errs.push('PubMed: ' + e.message); return []; }),
    crossrefSearch(query, sinceMonths, n).catch((e) => { errs.push('Crossref: ' + e.message); return []; }),
  ]);
  pool.push(...ep);
  const have = new Set(ep.map((a) => a.pmid).filter(Boolean));
  const missing = pmIds.filter((id) => !have.has(id)).slice(0, 15);
  if (missing.length) pool.push(...(await pubmedSummary(missing).catch((e) => { errs.push('PubMed resumo: ' + e.message); return []; })));
  pool.push(...cr);
  const seen = new Set(), uniq = [];
  for (const a of pool) { const k = (a.doi || '').toLowerCase() || 'pmid:' + a.pmid || a.titulo.toLowerCase(); if (!a.titulo || seen.has(k)) continue; seen.add(k); uniq.push(a); }
  const now = Date.now();
  const relevance = (a, i) => { const words = query.toLowerCase().split(/\W+/).filter((w) => w.length > 3); const t = (a.titulo + ' ' + a.resumo).toLowerCase(); return words.length ? words.filter((w) => t.includes(w)).length / words.length : 0.5; };
  uniq.forEach((a, i) => {
    const age = a.data ? (now - new Date(a.data).getTime()) / (30.4 * 864e5) : sinceMonths;
    a._s = a.forca * 1.0 + Math.max(0, (sinceMonths - age) / sinceMonths) * 2 + relevance(a, i) * 4 + (a.resumo ? 0.5 : 0) + (a.acesso_aberto ? 0.3 : 0);
  });
  uniq.sort((a, b) => b._s - a._s);
  const artigos = uniq.slice(0, n).map((a, i) => ({
    n: i + 1, titulo: a.titulo, revista: a.revista, data: a.data, desenho: a.desenho, forca_evidencia: a.forca, doi: a.doi, pmid: a.pmid, pmcid: a.pmcid, url: a.url,
    acesso_aberto: !!a.acesso_aberto, resumo_trecho: a.resumo ? a.resumo.slice(0, 420) + (a.resumo.length > 420 ? '…' : '') : '', fonte_api: a.fonte_api,
  }));
  return { query, desde: isoMonthsAgo(sinceMonths), total: artigos.length, artigos, erros: errs };
}

// ------------------------------------------------------------ leitura
const NUM_SENT = /95\s*%\s*CI|confidence interval|\bCI\b|\bP\s*[<=>≤]|\bHR\b|\bOR\b|\bRR\b|hazard ratio|odds ratio|relative risk|mean difference|\bMD\b|\bSMD\b|\d+(\.\d+)?\s*%|\d+(\.\d+)?\s*(kg|g|mg|mmol|kcal|cm|points?)\b/i;
const LIM_SENT = /limitation|limited by|should be interpreted with caution|cannot (establish|infer|determine)|causality cannot|no causal|residual confounding|generali[sz]|small sample|short (follow-up|duration)|self-report|open-label|lack of blinding|not powered|observational nature|further (research|studies|trials) (are|is) needed/i;
const POP_SENT = /\b(\d[\d,]*)\s+(adults?|participants?|patients?|subjects?|individuals?|women|men|children|people|adolescents?|older adults|persons?|volunteers)\b|\bn\s*=\s*\d/i;
const INT_SENT = /randomi[sz]ed to|randomly assigned|assigned to|allocated to|received|versus|\bvs\.?\b|compared with|compared to|intervention|placebo|exposure/i;

function sectionize(abs) {
  const out = {}; const re = /(?:^|\n)\s*(BACKGROUND|INTRODUCTION|OBJECTIVES?|AIMS?|METHODS?|DESIGN|SETTING|PARTICIPANTS|INTERVENTIONS?|MEASUREMENTS|RESULTS?|FINDINGS|CONCLUSIONS?|INTERPRETATION|LIMITATIONS?)\s*[:\n]/gi;
  const marks = []; let m; while ((m = re.exec(abs))) marks.push({ k: m[1].toLowerCase(), i: m.index, j: re.lastIndex });
  marks.forEach((mk, x) => { out[mk.k] = abs.slice(mk.j, x + 1 < marks.length ? marks[x + 1].i : abs.length).trim(); });
  return out;
}
const WORDNUM = { once: 1, twice: 2, thrice: 3, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, half: 50 };
/** Números de um texto. locale "en": 1,234.5 · locale "pt": 1.234,5. Ignora rótulos como GLP-1, T2D, IL-6, ômega-3. */
export function numbersIn(text, locale = 'en') {
  const set = new Set();
  let t = String(text || '').replace(/[−–]/g, '-').replace(/[A-Za-zÀ-ÿ]+-?\d+[A-Za-z]*/g, ' ');
  t = locale === 'pt' ? t.replace(/(\d)\.(\d{3})(?!\d)/g, '$1$2').replace(/(\d),(\d)/g, '$1.$2') : t.replace(/(\d),(\d{3})(?!\d)/g, '$1$2');
  t.replace(/\d+(?:\.\d+)?/g, (m) => { set.add(String(+m)); return m; });
  if (locale === 'en') String(text || '').toLowerCase().replace(/\b[a-z]+\b/g, (w) => { if (WORDNUM[w]) set.add(String(WORDNUM[w])); return w; });
  return set;
}
function extract(text, extra = {}) {
  const ss = sentences(text);
  const pick = (re, k) => ss.filter((s) => re.test(s)).slice(0, k);
  const nMatch = text.match(/\b(\d[\d,]*)\s+(adults?|participants?|patients?|subjects?|individuals?|women|men|children|people|adolescents?|older adults|persons?|volunteers|studies|trials|cohorts)\b/i) || text.match(/\bn\s*=\s*(\d[\d,]*)/i);
  const dur = text.match(/\b(\d+(?:\.\d+)?)[-\s](weeks?|months?|years?|days?)\b/i);
  return {
    n: nMatch ? nMatch[0] : '', duracao: dur ? dur[0] : '',
    populacao: pick(POP_SENT, 3), intervencao_comparacao: pick(INT_SENT, 3),
    resultados_com_numeros: ss.filter((s) => NUM_SENT.test(s)).map((s, i) => ({ s, k: (/95\s*%\s*CI|confidence interval|\b(HR|OR|RR|MD|SMD)\b|ratio/i.test(s) ? 3 : 0) + (/P\s*[<=>≤]/.test(s) ? 2 : 0) + (/\d+(\.\d+)?\s*(%|kg|g|mg|mmol|kcal|cm)/i.test(s) ? 1 : 0) - i * 0.001 })).sort((a, b) => b.k - a.k).slice(0, 12).map((x) => x.s), limitacoes_declaradas: pick(LIM_SENT, 6), ...extra,
  };
}

function parseId(input) {
  const s = String(input || '').trim();
  const doi = s.match(/\b(10\.\d{4,9}\/[^\s"<>?#]+)/i);
  if (doi) return { doi: doi[1].replace(/[.,;)\]]+$/, '').replace(/\/(full|abstract|pdf)$/i, '') };
  const pmc = s.match(/\bPMC\d{4,}\b/i); if (pmc) return { pmcid: pmc[0].toUpperCase() };
  const pm = s.match(/pubmed\.ncbi\.nlm\.nih\.gov\/(\d+)/i) || s.match(/^(?:PMID:?\s*)?(\d{5,9})$/i); if (pm) return { pmid: pm[1] };
  if (/^https?:\/\//i.test(s)) return { url: s };
  return null;
}

/**
 * readArticle({ id }) com DOI, PMID, PMCID ou URL; ou readArticle({ text }) com o texto colado / extraído de PDF.
 * Devolve metadados, resumo, trechos literais com números e limitações, e o texto aberto quando houver (PMC).
 */
const CACHE = new Map();
export async function readArticle(args = {}) {
  const key = args.id && !args.text ? String(args.id).trim().toLowerCase() + '|' + (args.max_chars || '') : null;
  const hit = key && CACHE.get(key);
  if (hit && Date.now() - hit.t < 3600e3) return JSON.parse(JSON.stringify(hit.v));
  const v = await readArticleUncached(args);
  if (key) { CACHE.set(key, { t: Date.now(), v }); if (CACHE.size > 50) CACHE.delete(CACHE.keys().next().value); }
  return v;
}
async function readArticleUncached({ id, text, max_chars = 12000 } = {}) {
  let meta = null, origem = '', avisos = [];
  let ids = id ? parseId(id) : null;
  if (!ids && text) { const found = parseId((String(text).match(/10\.\d{4,9}\/[^\s"<>]+/) || [''])[0]); ids = found; }
  if (id && !ids) throw new Error('não reconheci o identificador (use DOI, PMID, PMCID ou URL)');
  if (ids && ids.url) {
    try {
      const html = await get(ids.url, { json: false });
      const meta1 = (name) => ((html.match(new RegExp(`<meta[^>]+name=["']${name}["'][^>]+content=["']([^"']+)`, 'i')) || [])[1] || '');
      const d = meta1('citation_doi') || meta1('dc.identifier') || ((html.match(/10\.\d{4,9}\/[^\s"<>]+/) || [''])[0]);
      if (d) ids = parseId(d); else {
        meta = { titulo: meta1('citation_title') || strip((html.match(/<title>([\s\S]*?)<\/title>/i) || [, ''])[1]), revista: meta1('citation_journal_title'), data: meta1('citation_publication_date').replace(/\//g, '-'),
          autores: [], doi: '', pmid: '', pmcid: '', url: ids.url, resumo: strip(meta1('citation_abstract') || meta1('description') || ''), fonte_api: 'pagina', ...detectDesign([], meta1('citation_title'), meta1('description')) };
        origem = 'página web (metadados citation_*)';
      }
    } catch (e) { avisos.push('não consegui abrir a URL: ' + e.message); }
  }
  if (ids && !meta) {
    const q = ids.doi ? `DOI:"${ids.doi}"` : ids.pmid ? `EXT_ID:${ids.pmid} AND SRC:MED` : ids.pmcid ? `PMCID:${ids.pmcid}` : '';
    if (q) { try { meta = await epmcOne(q); origem = 'Europe PMC'; } catch (e) { avisos.push('Europe PMC: ' + e.message); } }
    if (!meta && ids.pmid) { try { meta = (await pubmedSummary([ids.pmid]))[0]; origem = 'PubMed'; } catch (e) { avisos.push('PubMed: ' + e.message); } }
    if ((!meta || !meta.resumo) && ids.doi) {
      try { const cr = fromCrossref((await get(`https://api.crossref.org/works/${encodeURIComponent(ids.doi)}`)).message); if (!meta) { meta = cr; origem = 'Crossref'; } else if (!meta.resumo && cr.resumo) meta.resumo = cr.resumo; }
      catch (e) { avisos.push('Crossref: ' + e.message); }
    }
    if (meta && !meta.resumo && meta.pmid) {
      try { const x = await get(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pubmed&id=${meta.pmid}&rettype=abstract&retmode=xml`, { json: false }); meta.resumo = strip((x.match(/<Abstract>([\s\S]*?)<\/Abstract>/i) || [, ''])[1]); } catch (e) {}
    }
  }
  if (!meta && !text) throw new Error('artigo não encontrado' + (avisos.length ? ' (' + avisos.join('; ') + ')' : ''));
  meta = meta || { titulo: '', revista: '', data: '', autores: [], doi: '', pmid: '', pmcid: '', url: '', resumo: '', fonte_api: 'texto', desenho: 'não identificado', forca: 2 };

  let completo = null;
  if (meta.pmcid && meta.acesso_aberto !== false) {
    try { completo = await epmcFullText(meta.pmcid); } catch (e) { avisos.push('texto completo indisponível: ' + e.message); }
  }
  const pasted = text ? strip(String(text)) : '';
  const fullTxt = completo ? completo.secoes.map((s) => s.titulo + '\n' + s.texto).join('\n\n') : '';
  const base = [meta.resumo, fullTxt, pasted].filter(Boolean).join('\n\n');
  if (meta.desenho === 'não identificado' && base) Object.assign(meta, detectDesign(meta.tipos || [], meta.titulo, base));
  const ext = extract(base);
  const secoesResumo = sectionize(meta.resumo || '');
  const bySec = (re) => (completo ? completo.secoes.filter((s) => re.test(s.titulo)).map((s) => s.texto).join('\n') : '');
  const limTxt = bySec(/limitation|strength|discussion/i);
  if (limTxt) ext.limitacoes_declaradas = [...new Set([...sentences(limTxt).filter((s) => LIM_SENT.test(s)).slice(0, 6), ...ext.limitacoes_declaradas])].slice(0, 8);
  const resTxt = bySec(/result/i);
  if (resTxt) ext.resultados_com_numeros = [...new Set([...ext.resultados_com_numeros, ...sentences(resTxt).filter((s) => NUM_SENT.test(s) && /CI|P\s*[<=]|%/.test(s)).slice(0, 10)])].slice(0, 16);
  if (!meta.resumo && !pasted && !completo) avisos.push('sem resumo nem texto: peça ao usuário para colar o resumo ou o PDF');
  if (!completo && !pasted) avisos.push('só o resumo (artigo fechado): limitações podem não estar no resumo; peça o PDF ou confirme no artigo');

  const trechoCompleto = completo ? completo.secoes.map((s) => `## ${s.titulo}\n${s.texto}`).join('\n\n').slice(0, Math.max(2000, max_chars)) : '';
  return {
    origem: [origem, completo ? 'texto completo aberto (PMC)' : '', pasted ? 'texto colado' : ''].filter(Boolean).join(' + '),
    titulo: meta.titulo, revista: meta.revista, revista_curta: meta.revista_curta || meta.revista, data: meta.data, autores: meta.autores, doi: meta.doi, pmid: meta.pmid, pmcid: meta.pmcid,
    url: meta.url || (meta.doi ? `https://doi.org/${meta.doi}` : ''), desenho: meta.desenho, forca_evidencia: meta.forca, tipos: meta.tipos || [], acesso_aberto: !!(meta.acesso_aberto || completo),
    citacao: formatCitation(meta), etiqueta_capa: journalTag(meta),
    resumo: meta.resumo, resumo_secoes: secoesResumo,
    extraido: ext,
    tabelas: completo ? completo.tabelas : [],
    texto_completo: trechoCompleto,
    texto_colado: pasted ? pasted.slice(0, max_chars) : '',
    numeros_do_artigo: [...numbersIn(base)].slice(0, 600),
    avisos,
    regra: 'Use só números que aparecem acima (resumo, trechos, texto). Os trechos são literais, em inglês: traduza sem mudar valores. Se faltar um dado, não invente.',
  };
}
