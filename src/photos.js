// Busca de fotos de licença livre (sem chave de API): Openverse + Wikimedia Commons.
// Só entram CC0, domínio público, CC BY e CC BY-SA (NC e ND ficam fora: a arte recorta e põe texto por cima).
// Usa só fetch, então roda igual em Node 18+ e no Cloudflare Workers.
const UA = 'webdiet-mcp/1.0 (https://github.com/vmartellacci/webdiet-mcp; uso editorial WebDiet)';
const BAD = /diagram|flow ?chart|chart|graph|table|figure|fig\.|logo|map|screenshot|forest plot|svg|infographic|poster|scheme/i;

const stripHtml = (s) => String(s || '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
const clean = (u) => String(u || '').replace(/[?&]utm_[^&#]*/g, '').replace(/\?&/, '?').replace(/\?$/, '');
const licOk = (code) => { const parts = String(code || '').toLowerCase().split(/[-\s]/); return !parts.includes('nc') && !parts.includes('nd'); };

async function getJson(url, timeoutMs = 20000) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: ctl.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}

function credit(autor, fonte, licenca) { return `Foto: ${autor || 'autor não informado'} / ${fonte}, ${licenca}`; }

async function openverse(q, { tall, n }) {
  const p = new URLSearchParams({ q, license_type: 'commercial', mature: 'false', page_size: String(Math.min(20, Math.max(n * 2, 10))) });
  if (tall) p.set('aspect_ratio', 'tall'); else p.set('category', 'photograph');
  const js = await getJson('https://api.openverse.org/v1/images/?' + p);
  return (js.results || []).filter((x) => licOk(x.license) && x.url).map((x) => {
    const lic = String(x.license || '').toLowerCase(), ver = x.license_version || '';
    const licenca = lic === 'cc0' || lic === 'pdm' ? lic.toUpperCase() : `CC ${lic.toUpperCase()}${ver ? ' ' + ver : ''}`;
    const src = (x.source || x.provider || 'openverse');
    const fonte = src === 'wikimedia' ? 'Wikimedia Commons' : src.charAt(0).toUpperCase() + src.slice(1);
    return {
      fonte: 'openverse/' + src, titulo: stripHtml(x.title), autor: stripHtml(x.creator) || 'autor não informado', licenca, licenca_url: x.license_url || '',
      pagina: x.foreign_landing_url || '', url: clean(x.url), thumb: x.thumbnail || x.url, largura: x.width || 0, altura: x.height || 0,
      exige_credito: !(lic === 'cc0' || lic === 'pdm'), credito: credit(stripHtml(x.creator), fonte, licenca), atribuicao: x.attribution || '',
      aviso: lic.endsWith('sa') ? 'CC BY-SA: a arte adaptada deve seguir a mesma licença' : '',
    };
  });
}

async function commons(q, { n }) {
  const p = new URLSearchParams({ action: 'query', generator: 'search', gsrsearch: `filetype:bitmap ${q}`, gsrnamespace: '6', gsrlimit: String(Math.min(50, n * 5)),
    prop: 'imageinfo', iiprop: 'url|size|extmetadata|mime', iiurlwidth: '1920', format: 'json', origin: '*' });
  const js = await getJson('https://commons.wikimedia.org/w/api.php?' + p);
  const pages = Object.values((js.query || {}).pages || {}).sort((a, b) => (a.index || 0) - (b.index || 0));
  const out = [];
  for (const pg of pages) {
    const ii = (pg.imageinfo || [{}])[0], em = ii.extmetadata || {};
    if (ii.mime !== 'image/jpeg' || BAD.test(pg.title || '')) continue;
    const lic = (em.LicenseShortName || {}).value || '', l = lic.toLowerCase();
    const free = l.startsWith('cc0') || l.includes('public domain') || l.startsWith('pd') || l.startsWith('cc by');
    if (!free || /[-\s](nc|nd)\b/.test(l)) continue;
    const autor = stripHtml((em.Artist || {}).value) || 'autor não informado';
    const titulo = stripHtml((em.ObjectName || {}).value) || String(pg.title || '').replace(/^File:/, '');
    const pd = l.startsWith('cc0') || l.includes('public domain') || l.startsWith('pd');
    out.push({
      fonte: 'commons', titulo, autor, licenca: lic, licenca_url: (em.LicenseUrl || {}).value || '', pagina: ii.descriptionurl || '',
      url: clean(ii.thumburl || ii.url), thumb: clean(ii.thumburl || ii.url).replace(/\/\d+px-/, '/500px-'), largura: ii.thumbwidth || ii.width || 0, altura: ii.thumbheight || ii.height || 0,
      exige_credito: !pd, credito: credit(autor, 'Wikimedia Commons', lic), atribuicao: `"${titulo}" por ${autor}, ${lic}, via Wikimedia Commons (${ii.descriptionurl || ''})`,
      aviso: /\bsa\b/.test(l) ? 'CC BY-SA: a arte adaptada deve seguir a mesma licença' : '',
    });
  }
  return out;
}

function score(c, tall) {
  const w = c.largura || 0, h = c.altura || 1, asp = w / h;
  const shape = tall ? (asp <= 0.85 ? 1 : asp <= 1.05 ? 0.8 : 0.45) : (asp >= 0.72 && asp <= 1.05 ? 1 : asp <= 1.5 ? 0.75 : 0.4);
  const res = Math.min(1, w / 1080);
  return shape * 0.6 + res * 0.4;
}

// A foto tem que combinar com o estudo: o público (idosos, crianças, gestantes…)
// é o primeiro critério de adequação, antes de resolução e ordem de busca.
// audience = chaves de populationTerms (compose.js): 'elderly', 'children', 'pregnant', 'women', 'men', 'athletes'.
const AUDIENCE_MATCH = {
  elderly: ['elderly', 'senior', 'older adult', 'older people', 'ageing', 'aging', 'retirement', 'grandmother', 'grandfather'],
  children: ['child', 'children', 'kid', 'baby', 'infant', 'toddler', 'school'],
  pregnant: ['pregnant', 'pregnancy', 'expecting mother'],
  women: ['woman', 'women', 'female'],
  men: ['man', 'men', 'male'],
  athletes: ['athlete', 'gym', 'workout', 'training', 'runner', 'sport'],
};
const AUDIENCE_AVOID = {
  elderly: ['young adult', 'teen', 'young woman', 'young man', 'young people'],
  children: ['adult', 'elderly', 'senior'],
  pregnant: [],
  women: ['man', 'men', 'male'],
  men: ['woman', 'women', 'female'],
  athletes: [],
};
// Mais de uma pessoa no quadro (segunda pessoa na borda, casal, turma): a arte recorta
// e a segunda pessoa vira um pedaço desfocado — penaliza forte.
const MULTI_PERSON = /group|crowd|team|couple|two women|two men|two people|friends|family|class|audience|together/i;
/** scoreAudience(foto, ['elderly']): +0.25 por público que bate, −0.25 por público que desencontra, −0.35 se há mais de uma pessoa. */
export function scoreAudience(foto, audience) {
  if (!audience || !audience.length) return 0;
  const t = ((foto.titulo || '') + ' ' + (foto.autor || '')).toLowerCase();
  let s = 0;
  for (const a of audience) {
    if ((AUDIENCE_MATCH[a] || []).some((w) => t.includes(w))) s += 0.25;
    if ((AUDIENCE_AVOID[a] || []).some((w) => t.includes(w))) s -= 0.25;
  }
  if (MULTI_PERSON.test(t)) s -= 0.35;
  return s;
}

/**
 * searchPhotos("strength training woman|gym dumbbells", 8, { tall:false })
 * Consultas em inglês rendem bem mais; use "|" para combinar várias.
 */
export async function searchPhotos(query, n = 8, opts = {}) {
  n = Math.max(1, Math.min(20, n | 0 || 8));
  const tall = !!opts.tall, queries = String(query).split('|').map((s) => s.trim()).filter(Boolean).slice(0, 4);
  const errors = [], all = [];
  await Promise.all(queries.flatMap((q) => [
    openverse(q, { tall, n }).then((r) => all.push(...r), (e) => errors.push(`openverse "${q}": ${e.message}`)),
    commons(q, { n }).then((r) => all.push(...r), (e) => errors.push(`commons "${q}": ${e.message}`)),
  ]));
  const seen = new Set(), uniq = [];
  for (const c of all) { const k = (c.url || '').split('?')[0]; if (!k || seen.has(k)) continue; seen.add(k); uniq.push(c); }
  uniq.forEach((c) => { c._s = score(c, tall) + (c.fonte === 'commons' ? 0.02 : 0); });
  // intercala as fontes para variedade e ordena por adequação ao 4:5 / 1080 px
  uniq.sort((a, b) => b._s - a._s);
  const res = uniq.slice(0, n).map((c, i) => { const { _s, ...rest } = c; return { n: i + 1, ...rest, aviso_resolucao: c.largura && c.largura < 1080 ? `largura ${c.largura}px < 1080: sai ampliada` : '' }; });
  return { query, total: res.length, fotos: res, erros: errors };
}
