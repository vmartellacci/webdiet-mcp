// Busca de fotos EXCELENTES para a capa (pedido do Victor, 2026-12-07: "os bancos
// de imagens têm que ser EXCELENTES; ainda acho ruins, limitados").
// Bancos profissionais primeiro — Pexels, Unsplash e Pixabay, quando as chaves
// gratuitas estão no servidor (PEXELS_API_KEY / UNSPLASH_ACCESS_KEY / PIXABAY_API_KEY);
// sem chave, Openverse (só fotografia, tamanho grande) + Wikimedia Commons.
// A escolha é do MCP, aqui: muitos candidatos, nota de qualidade (banco, relevância
// da cena, resolução, corte para 4:5/9:16, licença) e uma barra mínima — foto abaixo
// da barra NÃO entra; melhor post tipográfico do que foto ruim.
// Só fetch: roda igual em Node 18+ e no Cloudflare Workers.
const UA = 'webdiet-mcp/1.0 (https://github.com/vmartellacci/webdiet-mcp; uso editorial VivioMed)';
const BAD = /diagram|flow ?chart|chart|graph|table|figure|fig\.|logo|map|screenshot|forest plot|svg|infographic|poster|scheme|watermark|mockup|illustration|cartoon|vector|clipart|collage|banner|advertis|colorized|sepia|vintage photo|black and white photo|drawing|painting|oil painting|oil on canvas|, oil|render|3d model|military|army|soldier|navy|air force|police officer|warfare|combat/i;

// Regras do pack Vivio Med (fotografia): nada de "antes e depois", corpos, balança, fita métrica na cintura,
// salada sorridente nem jaleco/estetoscópio em fundo branco de banco de imagem.
export const PACK_PROIBIDO = /before and after|before-and-after|before\/after|transformation|weight loss journey|\bscale\b|weighing|bathroom scale|measuring tape|tape measure|waist|belly|abdomen|stomach fat|body fat|naked|nude|topless|shirtless|underwear|lingerie|bikini|swimsuit|muscular back|six pack|obese (man|woman|person)|fat (man|woman)|sexy|nipples?|erotic|porn|nsfw|boudoir|amateur model|nightgown|mirror selfie|stethoscope on white|smiling salad|woman laughing alone with salad/i;
// Comida/fruta só combina com tema de dieta; para remédio, treino ou clínica é um absurdo (ex.: banana na capa da tirzepatida).
export const COMIDA = /banana|apple|orange|lemon|fruit|vegetable|veggie|salad|broccoli|carrot|tomato|avocado|berry|berries|food|meal|plate|dish|pizza|burger|fries|cake|bread|snack|breakfast|lunch|dinner|cooking|kitchen|restaurant|bowl|smoothie|juice|candy|chocolate|cookie|donut|sandwich/i;
const PESSOA_GENERICA = /\b(woman|women|man|men|girl|boy|elderly|senior|people|person|lady|couple|model|portrait|smiling|selfie|crowd|group)\b/i;
export function packRejeita(foto, { objeto = false, comidaOk = false } = {}) {
  const t = (foto.titulo || '') + ' ' + (foto.autor || '');
  if (PACK_PROIBIDO.test(t)) return 'pack: ' + (t.match(PACK_PROIBIDO) || [''])[0];
  if (!comidaOk && COMIDA.test(foto.titulo || '')) return 'absurdo: comida/fruta para tema de remédio, treino ou clínica';
  if (/\bnebula\b|telescope|galaxy|astronomy|hubble|\bbridge\b|\bchurch\b|manuscript|engraving|painting|poster|book cover|coin|stamp|railway|locomotive|aircraft/i.test(t)) return 'absurdo: assunto sem relação com saúde';
  if (/\b1[6-9]\d\d\b/.test(foto.titulo || '')) return 'foto histórica (anterior a 1950)';
  return '';
}

/** Barra mínima de qualidade (0–100) para uma foto poder virar capa. */
export const QUALITY_BAR = 55;

const stripHtml = (s) => String(s || '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
const clean = (u) => String(u || '').replace(/[?&]utm_[^&#]*/g, '').replace(/\?&/, '?').replace(/\?$/, '');
const licOk = (code) => { const parts = String(code || '').toLowerCase().split(/[-\s]/); return !parts.includes('nc') && !parts.includes('nd'); };

async function getJson(url, { timeoutMs = 20000, headers = {} } = {}) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json', ...headers }, signal: ctl.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}

function credit(autor, fonte, licenca) { return `Foto: ${autor || 'autor não informado'} / ${fonte}, ${licenca}`; }

// ---- bancos profissionais (chave gratuita no servidor) ----
async function pexels(q, { tall, n, key }) {
  const p = new URLSearchParams({ query: q, per_page: String(Math.min(30, n * 2)), orientation: tall ? 'portrait' : 'landscape', size: 'large' });
  const js = await getJson('https://api.pexels.com/v1/search?' + p, { headers: { Authorization: key } });
  return (js.photos || []).map((x) => ({
    fonte: 'pexels', banco: 'Pexels', titulo: x.alt || q, autor: x.photographer || 'autor não informado',
    licenca: 'Pexels License', licenca_url: 'https://www.pexels.com/license/', pagina: x.url || '',
    url: (x.src && (x.src.large2x || x.src.large || x.src.original)) || '', thumb: (x.src && x.src.medium) || '',
    largura: x.width || 0, altura: x.height || 0, exige_credito: false,
    credito: credit(x.photographer, 'Pexels', 'Pexels License'), atribuicao: '', aviso: '',
  })).filter((f) => f.url);
}

async function unsplash(q, { tall, n, key }) {
  const p = new URLSearchParams({ query: q, per_page: String(Math.min(30, n * 2)), orientation: tall ? 'portrait' : 'squarish', content_filter: 'high' });
  const js = await getJson('https://api.unsplash.com/search/photos?' + p, { headers: { Authorization: 'Client-ID ' + key, 'Accept-Version': 'v1' } });
  return (js.results || []).map((x) => ({
    fonte: 'unsplash', banco: 'Unsplash', titulo: x.alt_description || x.description || q,
    autor: (x.user && x.user.name) || 'autor não informado',
    licenca: 'Unsplash License', licenca_url: 'https://unsplash.com/license',
    pagina: (x.links && x.links.html) || '',
    url: (x.urls && (x.urls.regular || x.urls.full)) || '', thumb: (x.urls && x.urls.small) || '',
    largura: x.width || 0, altura: x.height || 0, exige_credito: false,
    credito: credit(x.user && x.user.name, 'Unsplash', 'Unsplash License'), atribuicao: '', aviso: '',
    download_location: (x.links && x.links.download_location) || '',
  })).filter((f) => f.url);
}

async function pixabay(q, { tall, n, key }) {
  const p = new URLSearchParams({ key, q, image_type: 'photo', orientation: tall ? 'vertical' : 'horizontal', per_page: String(Math.min(50, Math.max(20, n * 2))), safesearch: 'true', order: 'popular' });
  const js = await getJson('https://pixabay.com/api/?' + p);
  return (js.hits || []).map((x) => ({
    fonte: 'pixabay', banco: 'Pixabay', titulo: x.tags || q, autor: x.user || 'autor não informado',
    licenca: 'Pixabay License', licenca_url: 'https://pixabay.com/service/license-summary/', pagina: x.pageURL || '',
    url: x.largeImageURL || x.webformatURL || '', thumb: x.webformatURL || '',
    largura: x.imageWidth || 0, altura: x.imageHeight || 0, exige_credito: false,
    credito: credit(x.user, 'Pixabay', 'Pixabay License'), atribuicao: '', aviso: '',
  })).filter((f) => f.url && !BAD.test(f.titulo));
}

// ---- bancos livres sem chave ----
async function openverse(q, { tall, n }) {
  const p = new URLSearchParams({ q, license_type: 'commercial', mature: 'false', category: 'photograph', filter_dead: 'false', page_size: '20' });
  if (tall) p.set('aspect_ratio', 'tall');
  const js = await getJson('https://api.openverse.org/v1/images/?' + p);
  return (js.results || []).filter((x) => licOk(x.license) && x.url && !BAD.test(x.title || '')).map((x) => {
    const lic = String(x.license || '').toLowerCase(), ver = x.license_version || '';
    const licenca = lic === 'cc0' || lic === 'pdm' ? lic.toUpperCase() : `CC ${lic.toUpperCase()}${ver ? ' ' + ver : ''}`;
    const src = (x.source || x.provider || 'openverse');
    const fonte = src === 'wikimedia' ? 'Wikimedia Commons' : src.charAt(0).toUpperCase() + src.slice(1);
    return {
      fonte: 'openverse/' + src, banco: fonte, titulo: stripHtml(x.title), autor: stripHtml(x.creator) || 'autor não informado', licenca, licenca_url: x.license_url || '',
      pagina: x.foreign_landing_url || '', url: clean(x.url), thumb: x.thumbnail || x.url, largura: x.width || 0, altura: x.height || 0,
      exige_credito: !(lic === 'cc0' || lic === 'pdm'), credito: credit(stripHtml(x.creator), fonte, licenca), atribuicao: x.attribution || '',
      tags: (x.tags || []).map((t) => (t && t.name) || t).filter(Boolean).slice(0, 40),
      aviso: lic.endsWith('sa') ? 'CC BY-SA: a arte adaptada deve seguir a mesma licença' : '',
    };
  });
}

const MODIF = /\b(close[- ]?up|macro|detail|editorial|shallow|depth|field|bokeh|soft|light|natural|photo|photograph|premium|clinic|high|quality)\b/gi;
async function commons(q, { n }) {
  const r1 = await commons1(q, { n });
  if (r1.length >= 3) return r1;
  const q2 = q.replace(MODIF, ' ').replace(/\s+/g, ' ').trim(); // o Commons usa E entre as palavras: modificadores zeram a busca
  if (!q2 || q2.toLowerCase() === q.toLowerCase()) return r1;
  const r2 = await commons1(q2, { n }); const seen = new Set(r1.map((x) => x.url));
  return r1.concat(r2.filter((x) => !seen.has(x.url)));
}
async function commons1(q, { n }) {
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
    if (BAD.test(titulo)) continue;
    const pd = l.startsWith('cc0') || l.includes('public domain') || l.startsWith('pd');
    out.push({
      fonte: 'commons', banco: 'Wikimedia Commons', titulo, autor, licenca: lic, licenca_url: (em.LicenseUrl || {}).value || '', pagina: ii.descriptionurl || '',
      url: clean(ii.thumburl || ii.url), thumb: clean(ii.thumburl || ii.url).replace(/\/\d+px-/, '/500px-'), largura: ii.thumbwidth || ii.width || 0, altura: ii.thumbheight || ii.height || 0,
      exige_credito: !pd, credito: credit(autor, 'Wikimedia Commons', lic), atribuicao: `"${titulo}" por ${autor}, ${lic}, via Wikimedia Commons (${ii.descriptionurl || ''})`,
      aviso: /\bsa\b/.test(l) ? 'CC BY-SA: a arte adaptada deve seguir a mesma licença' : '',
      // categorias e descrição do Commons: dizem se há gente na foto mesmo quando o título não diz
      categorias: String((em.Categories || {}).value || '').split('|').filter(Boolean), descricao: stripHtml((em.ImageDescription || {}).value).slice(0, 400),
    });
  }
  return out;
}

// ---- nota de qualidade: o MCP escolhe, não o acaso da busca ----
// Banco profissional vale mais que acervo amador; relevância = palavras da cena no
// título/tags; resolução e corte para o formato fecham a nota.
const BANK_RANK = { pexels: 30, unsplash: 30, pixabay: 27, 'openverse/stocksnap': 24, 'openverse/rawpixel': 24, 'openverse/flickr': 14, commons: 12, 'openverse/wikimedia': 12 };
export function bankRank(fonte) { return BANK_RANK[fonte] != null ? BANK_RANK[fonte] : 16; }

// Gosto do Victor (referência: capa do carrossel da tirzepatida, 2026-12-07):
// close-up editorial do OBJETO do tema (caneta aplicadora, alimento, equipamento),
// profundidade de campo rasa, fundo limpo e desfocado, luz premium de banco
// profissional, cor que conversa com a marca. Evitar: pessoa genérica sorrindo
// para a câmera, foto de rua amadora, cena poluída, grupo.
const TASTE_GOOD = /close.?up|macro|detail|pen\b|injection|syringe|device|product|still life|minimal|bokeh|blurred|shallow|soft light|natural light|clinic|consultation|doctor.{0,20}(patient|office)/i;
const TASTE_CATALOGO = /white background|isolated on white|cutout|clipart|stock photo/i;
const TASTE_BAD = /street|festival|parade|tourist|selfie|smiling at camera|posing|group photo|snapshot/i;
export function tasteScore(foto) {
  const t = (foto.titulo || '') + ' ' + (foto.banco || '');
  return (TASTE_GOOD.test(t) ? 8 : 0) + (TASTE_BAD.test(t) ? -10 : 0) + (TASTE_CATALOGO.test(t) ? -6 : 0);
}

const tokens = (s) => String(s || '').toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter((w) => w.length > 2);
export function scorePhoto(foto, query, tall) {
  const w = foto.largura || 0, h = foto.altura || 1, asp = w / h;
  const target = tall ? 9 / 16 : 4 / 5;
  const crop = Math.max(0, 1 - Math.abs(Math.log(asp / target)) / Math.log(3)); // 1 = corte perfeito
  const res = Math.min(1, Math.max(w / 1600, h / 2000));
  const qt = [...new Set(tokens(query))];
  const tt = new Set(tokens((foto.titulo || '') + ' ' + (foto.autor || '')));
  const rel = qt.length ? qt.filter((t) => tt.has(t)).length / qt.length : 0.5;
  const lic = /CC0|PDM|public domain|Pexels|Unsplash|Pixabay/i.test(foto.licenca || '') ? 5 : /BY-SA/i.test(foto.licenca || '') ? 0 : 3;
  let s = bankRank(foto.fonte) + rel * 30 + res * 20 + crop * 15 + lic + tasteScore(foto);
  if (w && w < 1080 && h < 1350) s -= 25; // abaixo do tamanho do post: amplia e borra
  if (BAD.test(foto.titulo || '')) s -= 40;
  return Math.round(Math.max(0, Math.min(100, s)));
}

// A foto tem que combinar com o estudo: o público (idosos, crianças, gestantes…)
// é o primeiro critério de adequação, antes de resolução e ordem de busca.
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
 * searchPhotos("woman lifting dumbbells gym|strength training", 12, { tall, keys })
 * Busca em TODOS os bancos disponíveis ao mesmo tempo, pontua cada candidata e
 * devolve as melhores primeiro, com "qualidade" (0–100) e "banco" em cada uma.
 * keys: { pexels, unsplash, pixabay } — sem chave, só Openverse + Commons.
 */
const MEM_CACHE = new Map(); // por instância do Worker/Node: evita repetir busca igual
async function cacheKey(query, tall) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(query + '|' + (tall ? 'tall' : 'post')));
  return 'foto-cache-' + [...new Uint8Array(d)].slice(0, 9).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function searchPhotos(query, n = 8, opts = {}) {
  n = Math.max(1, Math.min(30, n | 0 || 8));
  const tall = !!opts.tall, keys = opts.keys || {};
  const queries = String(query).split('|').map((s) => s.trim()).filter(Boolean).slice(0, 4);
  // Cache: mesma cena não busca de novo (Openverse anônimo limita requisições: 429).
  // Fresco por 7 dias; vencido ainda serve de reserva quando os bancos limitam.
  const ck = await cacheKey(queries.join('|'), tall);
  let stale = MEM_CACHE.get(ck) || null;
  if (!stale && opts.cache) { try { const raw = await opts.cache.get(ck); if (raw) stale = JSON.parse(raw); } catch (e) {} }
  if (stale && Date.now() - stale.at < 7 * 24 * 3600e3 && stale.fotos.length >= Math.min(n, 6)) {
    return { query, total: Math.min(n, stale.fotos.length), bancos: stale.bancos, candidatos: stale.candidatos, fotos: stale.fotos.slice(0, n), erros: [], nota: 'Fotos do cache (mesma cena buscada há pouco) — sem gastar requisição dos bancos.' };
  }
  const errors = [], all = [];
  // Busca econômica: uma consulta por vez, todos os bancos dela em paralelo;
  // se já há candidatas excelentes suficientes, não gasta as outras consultas.
  for (const q of queries) {
    const jobs = [];
    if (keys.pexels) jobs.push(pexels(q, { tall, n, key: keys.pexels }).then((r) => all.push(...r.map((f) => ({ ...f, _q: q }))), (e) => errors.push(`pexels "${q}": ${e.message}`)));
    if (keys.unsplash) jobs.push(unsplash(q, { tall, n, key: keys.unsplash }).then((r) => all.push(...r.map((f) => ({ ...f, _q: q }))), (e) => errors.push(`unsplash "${q}": ${e.message}`)));
    if (keys.pixabay) jobs.push(pixabay(q, { tall, n, key: keys.pixabay }).then((r) => all.push(...r.map((f) => ({ ...f, _q: q }))), (e) => errors.push(`pixabay "${q}": ${e.message}`)));
    jobs.push(openverse(q, { tall, n }).then((r) => all.push(...r.map((f) => ({ ...f, _q: q }))), (e) => errors.push(`openverse "${q}": ${e.message}`)));
    jobs.push(commons(q, { n }).then((r) => all.push(...r.map((f) => ({ ...f, _q: q }))), (e) => errors.push(`commons "${q}": ${e.message}`)));
    await Promise.all(jobs);
    const boas = all.filter((f) => scorePhoto(f, q, tall) >= QUALITY_BAR).length;
    if (boas >= 6) break;
  }
  const seen = new Set(), uniq = [];
  for (const c of all) { const k = (c.url || '').split('?')[0]; const t = (c.titulo || '').toLowerCase().replace(/\W+/g, '').slice(0, 40);
    if (!k || seen.has(k) || (t && seen.has('t:' + t))) continue; seen.add(k); if (t) seen.add('t:' + t); uniq.push(c); }
  for (const c of uniq) c.qualidade = scorePhoto(c, c._q, tall);
  uniq.sort((a, b) => b.qualidade - a.qualidade);
  const bancos = [...new Set(uniq.map((c) => c.banco))];
  const res = uniq.slice(0, n).map((c, i) => { const { _q, ...rest } = c; return { n: i + 1, ...rest, aviso_resolucao: c.largura && c.largura < 1080 ? `largura ${c.largura}px < 1080: sai ampliada` : '' }; });
  const nota = (keys.pexels || keys.unsplash || keys.pixabay) ? '' : 'Bancos profissionais (Pexels/Unsplash/Pixabay) sem chave no servidor: busca só no Openverse/Wikimedia, que é limitado. Com as chaves gratuitas, a qualidade sobe muito.';
  if (!res.length && stale && stale.fotos.length) {
    return { query, total: Math.min(n, stale.fotos.length), bancos: stale.bancos, candidatos: stale.candidatos, fotos: stale.fotos.slice(0, n), erros: errors, nota: 'Bancos limitaram as requisições agora; usando as fotos em cache desta cena.' };
  }
  if (res.length) {
    const entry = { at: Date.now(), bancos, candidatos: uniq.length, fotos: uniq.slice(0, 30).map((c) => { const { _q, ...rest } = c; return rest; }) };
    MEM_CACHE.set(ck, entry);
    if (opts.cache) { try { await opts.cache.put(ck, JSON.stringify(entry)); } catch (e) {} }
  }
  return { query, total: res.length, bancos, candidatos: uniq.length, fotos: res, erros: errors, nota };
}
