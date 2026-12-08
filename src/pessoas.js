// Vivio Med (pack): fotografia = close-up editorial do OBJETO do tema. Nada de pessoas, corpos, rostos, mãos,
// médicos ou pacientes. Sem foto que passe, a capa sai tipográfica.
// Camadas: palavras de pessoa no título/tags/descrição/categorias/nome do arquivo; para URL do Commons sem metadados,
// consulta a API do Commons (título, categorias, descrição). URL de fora do Commons sem metadados = não dá para provar que
// não há pessoa → rejeita (a capa sai tipográfica). Detecção de rosto/pele em pixel foi testada e descartada: madeira, café e
// paredes bege dão tanto "tom de pele" quanto fotos com mãos (ver NOTAS.md).

const EN = String.raw`wom[ae]n|m[ae]n|girls?|boys?|child|children|kids?|bab(?:y|ies)|infants?|toddlers?|elderly|senior|people|persons?|lady|ladies|gentle(?:man|men)|couple|model|portrait|selfie|crowd|group of|faces|facial|smiling|smile|laughing|hands?|fingers?|holding|body|bodies|torso|skin|patient|doctor|physician|nurse|practitioner|clinician|consultation|therapist|pharmacist|dietitian|nutritionist|healthcare worker|medical staff|family|mother|father|mom|dad|grandmother|grandfather|athletes?|runner|jogger|human|teenager|adults?|pregnant|pipe band|brass band|marching band|band members?|being worn|worn on|wristwatch(?:es)? (?:being )?worn|shirtless|topless|yoga|gym workout|workout with`;
const PT = String.raw`mulher(?:es)?|homem|homens|crian[çc]as?|beb[êe]s?|idosa?o?s?|pessoas?|casal|retrato|rosto|m[ãa]os?|corpo|paciente|m[ée]dic[oa]s?|enfermeir[oa]s?|consulta|fam[íi]lia|atleta`;
export const PESSOA = new RegExp(String.raw`(?:^|[^a-zà-ú])(?:` + EN + '|' + PT + String.raw`)(?:$|[^a-zà-ú])`, 'i');
// falsos positivos conhecidos: "man-made", "hand-held" equipamento? mantemos "hand" como pessoa (o objeto é o assunto).
const EXCECOES = /\bclock ?faces?\b|\bwatch ?faces?\b|\bhuman insulin\b|\bhuman growth hormone\b|\bfacemask for (?:cpap|oxygen)\b/i;

/** Texto que descreve a foto: título, tags, descrição, categorias e o nome do arquivo na URL. */
export function textoDaFoto(f) {
  if (typeof f === 'string') return decodeURIComponent(f).replace(/[_+%/-]+/g, ' ');
  const url = String(f.url || f.thumb || '');
  let nome = ''; try { nome = decodeURIComponent(url.split('?')[0].split('/').pop() || ''); } catch (e) { nome = url; }
  return [f.titulo, f.title, f.tags && (Array.isArray(f.tags) ? f.tags.map((t) => (t && t.name) || t).join(' ') : f.tags), f.descricao, f.description, f.categorias && [].concat(f.categorias).join(' '), nome.replace(/[_+%-]+/g, ' ')].filter(Boolean).join(' ');
}
/** Palavra de pessoa no texto? Devolve o termo achado ou ''. */
export function pessoaNoTexto(f) {
  let t = textoDaFoto(f);
  t = t.replace(/\b(?:clock|watch)[ -]?faces?\b/gi, ' ').replace(/\bhuman (?:insulin|growth hormone)\b/gi, ' ');
  const m = t.match(PESSOA);
  return m ? m[0].trim() : '';
}


const CACHE = new Map();
/** Nome do arquivo de uma URL do Commons (upload./thumb.wikimedia.org ou Special:FilePath), ou null. */
export function commonsFile(url) {
  let u; try { u = new URL(String(url)); } catch (e) { return null; }
  if (!/(^|\.)wikimedia\.org$/.test(u.hostname)) return null;
  const parts = u.pathname.split('/').filter(Boolean);
  let name = null;
  const ti = parts.indexOf('thumb');
  if (ti >= 0 && parts[ti + 3]) name = parts[ti + 3];
  else if (parts.includes('commons') && parts.length >= 4) name = parts[parts.length - 1];
  const fi = parts.findIndex((x) => /^Special:FilePath$/i.test(x));
  if (fi >= 0 && parts[fi + 1]) name = parts[fi + 1];
  if (!name) return null;
  try { name = decodeURIComponent(name); } catch (e) {}
  return name.replace(/_/g, ' ');
}

/** Metadados do Commons (título, categorias, descrição) de um arquivo. */
export async function metaCommons(file) {
  if (CACHE.has(file)) return CACHE.get(file);
  let out = null;
  try {
    const p = new URLSearchParams({ action: 'query', titles: 'File:' + file, prop: 'categories|imageinfo', iiprop: 'extmetadata', cllimit: '100', format: 'json', origin: '*' });
    const r = await fetch('https://commons.wikimedia.org/w/api.php?' + p, { headers: { 'User-Agent': 'webdiet-mcp/1.0 (VivioMed)' }, signal: AbortSignal.timeout(10000) });
    const js = await r.json();
    const pg = Object.values((js.query || {}).pages || {})[0];
    if (pg && !pg.missing) {
      const em = ((pg.imageinfo || [{}])[0].extmetadata) || {};
      const strip = (h) => String(h || '').replace(/<[^>]+>/g, ' ');
      out = { titulo: strip((em.ObjectName || {}).value) || String(pg.title || '').replace(/^File:/, ''), categorias: (pg.categories || []).map((c) => c.title.replace(/^Category:/, '')), descricao: strip((em.ImageDescription || {}).value).slice(0, 600) };
    }
  } catch (e) { out = null; }
  CACHE.set(file, out);
  return out;
}

/** Regra para o tema Vivio Med: a foto tem (ou pode ter) pessoa? foto = objeto de busca {titulo,url,tags,categorias,descricao} ou URL.
 *  Devolve { rejeita, motivo }. */
export async function pessoaNaFoto(foto) {
  const termo = pessoaNoTexto(foto);
  if (termo) return { rejeita: true, motivo: 'pessoa no texto/nome da foto: "' + termo + '"' };
  const url = typeof foto === 'string' ? foto : (foto.url || '');
  if (/^data:/i.test(url)) return { rejeita: true, motivo: 'foto embutida (data:) sem metadados: não dá para conferir se há pessoa' };
  const temMeta = typeof foto === 'object' && foto && ('categorias' in foto || 'descricao' in foto || 'tags' in foto);
  if (temMeta) return { rejeita: false, motivo: '' };
  const file = commonsFile(url);
  if (!file) return { rejeita: true, motivo: 'foto de fora do Commons sem metadados: não dá para conferir se há pessoa' };
  const m = await metaCommons(file);
  if (!m) return { rejeita: true, motivo: 'metadados do Commons indisponíveis: não dá para conferir se há pessoa' };
  const t2 = pessoaNoTexto({ titulo: m.titulo, categorias: m.categorias, descricao: m.descricao, url });
  if (t2) return { rejeita: true, motivo: 'pessoa nos metadados do Commons: "' + t2 + '"' };
  return { rejeita: false, motivo: '' };
}

/** true se o tema é VivioMed (padrão). */
export function ehViviomed(spec, type) {
  const t = String((type === 'texto' ? (spec && (spec.theme || spec.tema)) : (spec && (spec.tema || spec.theme))) || 'viviomed').toLowerCase();
  return t === 'viviomed' || t === 'vivio.med';
}
