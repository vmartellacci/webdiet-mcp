// Validação de entrada do motor (sem dependência externa): tipo, spec, formatos.
// Rejeita cedo o que o desenhador não conseguiria abrir (tipo errado, foto data-URI gigante, etc.).
// Formatos: carrossel / cartao / texto (desenhados pelo app; story = spec.formato "story", foto = cartão com foto)
// e reels (vídeo MP4, desenhado pelo próprio motor VivioMed).
import { fotoUrlOk } from './reels.js';
import { parseSeletor } from './fundos.js';

const TYPES = new Set(['carrossel', 'cartao', 'texto', 'reels']);
const FORMATS = new Set(['jpg', 'jpeg', 'png']);
export const CENA_TIPOS = ['capa', 'texto', 'barras', 'numero', 'fim'];
const LIM = { tag: 40, headline: 110, titulo: 90, sub: 160, texto: 280, nota: 200, numero: 12, fonte: 90, credito: 90, rotulo: 40, valorTexto: 14, handle: 30 };
const DUR = { min: 2.5, max: 10, total: 45 };

function str(v, max, campo, errs, obrig) {
  if (v == null || v === '') { if (obrig) errs.push(campo + ' é obrigatório'); return undefined; }
  if (typeof v !== 'string') { errs.push(campo + ' precisa ser texto'); return undefined; }
  const s = v.trim(); if (s.length > max) errs.push(`${campo} tem ${s.length} caracteres (máximo ${max})`);
  return s;
}

/** Valida e normaliza o spec do Reels. Devolve { ok, spec, erros }. */
export function validateReels(spec) {
  const errs = [];
  if ((spec.tema || spec.theme) !== 'viviomed') errs.push('Reels só no tema viviomed');
  const cenas = spec.cenas;
  if (!Array.isArray(cenas) || cenas.length < 1 || cenas.length > 8) return { ok: false, erros: ['cenas: de 1 a 8'] };
  const out = []; let total = 0;
  cenas.forEach((c, i) => {
    const k = `cenas[${i}]`;
    if (!c || typeof c !== 'object' || Array.isArray(c)) { errs.push(k + ' inválida'); return; }
    if (!CENA_TIPOS.includes(c.tipo)) { errs.push(`${k}.tipo: use ${CENA_TIPOS.join(', ')}`); return; }
    if (i === 0 && c.tipo !== 'capa') errs.push('a 1ª cena precisa ser "capa" (o gancho)');
    if (c.tipo === 'fim' && i !== cenas.length - 1) errs.push('"fim" só pode ser a última cena');
    const o = { tipo: c.tipo };
    o.tag = str(c.tag, LIM.tag, k + '.tag', errs);
    if (c.tipo === 'capa') { o.headline = str(c.headline, LIM.headline, k + '.headline', errs, true); o.sub = str(c.sub, LIM.sub, k + '.sub', errs); }
    if (c.tipo === 'texto') { o.headline = str(c.headline || c.titulo, LIM.headline, k + '.headline', errs, true); o.texto = str(c.texto, LIM.texto, k + '.texto', errs); }
    if (c.tipo === 'barras') {
      o.titulo = str(c.titulo || c.headline, LIM.titulo, k + '.titulo', errs, true); o.nota = str(c.nota, LIM.nota, k + '.nota', errs);
      if (!Array.isArray(c.barras) || c.barras.length < 2 || c.barras.length > 4) errs.push(k + '.barras: de 2 a 4');
      else o.barras = c.barras.map((b, j) => {
        const kb = `${k}.barras[${j}]`, v = Number(b && b.valor);
        if (!Number.isFinite(v)) errs.push(kb + '.valor precisa ser número');
        return { rotulo: str(b && b.rotulo, LIM.rotulo, kb + '.rotulo', errs, true), valor: v, texto: str(b && b.texto, LIM.valorTexto, kb + '.texto', errs) || String(v).replace('.', ','), destaque: !!(b && b.destaque) };
      });
      if (o.barras && o.barras.filter((b) => b.destaque).length > 1) errs.push(k + ': só uma barra em destaque (uma cor de ênfase por peça)');
    }
    if (c.tipo === 'numero') { o.numero = str(c.numero, LIM.numero, k + '.numero', errs, true); o.texto = str(c.texto, LIM.texto, k + '.texto', errs); }
    if (c.tipo === 'fim') { o.headline = str(c.headline, LIM.headline, k + '.headline', errs); o.texto = str(c.texto, LIM.texto, k + '.texto', errs); o.fonte = str(c.fonte, LIM.fonte, k + '.fonte', errs); }
    if (c.foto != null && c.tipo !== 'fim') {
      if (!fotoUrlOk(c.foto)) errs.push(k + '.foto: use uma URL https pública');
      else { o.foto = String(c.foto); o.credito = str(c.credito, LIM.credito, k + '.credito', errs, true); }
      if (c.ajusteY != null) { const y = Number(c.ajusteY); if (!Number.isFinite(y) || y < -50 || y > 50) errs.push(k + '.ajusteY entre -50 e 50'); else o.ajusteY = y; }
    }
    if (c.fundo !== undefined) { const f = parseSeletor(c.fundo); if (!f.ok) errs.push(`${k}.` + f.erro); else o.fundo = c.fundo === null ? false : c.fundo; } // fundo de textura só desta cena (false = liso)
    if (c.escala === false) o.escala = false; // opt-out da escala automática do texto (capa e texto)
    if (c.duracao != null) { const d = Number(c.duracao); if (!Number.isFinite(d) || d < DUR.min || d > DUR.max) errs.push(`${k}.duracao entre ${DUR.min} e ${DUR.max} s`); else o.duracao = d; }
    total += o.duracao || ({ capa: 4, barras: 5, numero: 4, texto: 4.5, fim: 4 })[c.tipo];
    out.push(o);
  });
  if (total > DUR.total) errs.push(`Reels com ${total.toFixed(1)} s (máximo ${DUR.total} s)`);
  const handle = str(spec.handle, LIM.handle, 'handle', errs);
  if (handle && !/^@[\w.]{1,29}$/.test(handle)) errs.push('handle no formato @perfil');
  const fundo = spec.fundo === undefined ? undefined : parseSeletor(spec.fundo);
  if (fundo && !fundo.ok) errs.push(fundo.erro);
  if (errs.length) return { ok: false, erros: errs };
  const res = { tema: 'viviomed', handle: handle || '@vivio.med', cenas: out };
  if (fundo && fundo.sel) res.fundo = spec.fundo; // fundo de textura padrão: capa e cenas de texto (cada cena pode trocar com `fundo`)
  return { ok: true, spec: res };
}

export function validateJob(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, erro: 'pedido inválido' };
  const type = body.type || body.tipo;
  if (!TYPES.has(type)) return { ok: false, erro: 'type precisa ser carrossel, cartao, texto ou reels' };
  let spec = body.spec;
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) return { ok: false, erro: 'spec inválido' };
  let s; try { s = JSON.stringify(spec); } catch (e) { return { ok: false, erro: 'spec não serializável' }; }
  if (s.length > 2e6) return { ok: false, erro: 'spec grande demais (> 2 MB)' };
  if (/^data:/.test(String(spec.foto || '')) && String(spec.foto).length > 1.5e6) return { ok: false, erro: 'foto embutida grande demais; use uma URL https' };
  if (type !== 'reels' && spec.fundo !== undefined) { const f = parseSeletor(spec.fundo); if (!f.ok) return { ok: false, erro: f.erro }; }
  let frames;
  if (type === 'reels') {
    const r = validateReels(spec); if (!r.ok) return { ok: false, erro: 'Reels: ' + r.erros.join('; ') };
    spec = r.spec;
    if (body.frames != null) { if (!Array.isArray(body.frames) || body.frames.length > 12 || body.frames.some((x) => !Number.isFinite(+x) || +x < 0 || +x > 60)) return { ok: false, erro: 'frames: até 12 tempos em segundos' }; frames = body.frames.map(Number); }
  }
  let formats = body.formats || body.formatos || ['jpg'];
  if (typeof formats === 'string') formats = [formats];
  if (!Array.isArray(formats) || !formats.length) return { ok: false, erro: 'formats inválidos' };
  formats = formats.map((f) => String(f).toLowerCase() === 'jpeg' ? 'jpg' : String(f).toLowerCase());
  if (type === 'reels') formats = formats.filter((f) => f !== 'mp4');
  if (formats.some((f) => !FORMATS.has(f))) return { ok: false, erro: 'formats: use jpg e/ou png' };
  if (!formats.length) formats = ['jpg'];
  const previewWidth = body.preview_width ?? body.previewWidth ?? undefined;
  if (previewWidth != null && !(Number.isInteger(previewWidth) && previewWidth >= 120 && previewWidth <= 1080)) return { ok: false, erro: 'preview_width entre 120 e 1080' };
  const maxPreviews = body.max_previews ?? body.maxPreviews ?? undefined;
  if (maxPreviews != null && !(Number.isInteger(maxPreviews) && maxPreviews >= 0 && maxPreviews <= 20)) return { ok: false, erro: 'max_previews entre 0 e 20' };
  return { ok: true, job: { type, spec, formats: [...new Set(formats)], previewWidth, maxPreviews, frames, checkFit: body.check_fit !== false && body.checkFit !== false, id: typeof body.id === 'string' ? body.id.slice(0, 64) : undefined } };
}
