// Validação de entrada do motor (sem dependência externa): tipo, spec, formatos.
// Rejeita cedo o que o desenhador não conseguiria abrir (tipo errado, foto data-URI gigante, etc.).
const TYPES = new Set(['carrossel', 'cartao', 'texto']);
const FORMATS = new Set(['jpg', 'jpeg', 'png']);

export function validateJob(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, erro: 'pedido inválido' };
  const type = body.type || body.tipo;
  if (!TYPES.has(type)) return { ok: false, erro: 'type precisa ser carrossel, cartao ou texto' };
  const spec = body.spec;
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) return { ok: false, erro: 'spec inválido' };
  let s; try { s = JSON.stringify(spec); } catch (e) { return { ok: false, erro: 'spec não serializável' }; }
  if (s.length > 2e6) return { ok: false, erro: 'spec grande demais (> 2 MB)' };
  if (/^data:/.test(String(spec.foto || '')) && String(spec.foto).length > 1.5e6) return { ok: false, erro: 'foto embutida grande demais; use uma URL https' };
  let formats = body.formats || body.formatos || ['jpg'];
  if (typeof formats === 'string') formats = [formats];
  if (!Array.isArray(formats) || !formats.length) return { ok: false, erro: 'formats inválidos' };
  formats = formats.map((f) => String(f).toLowerCase() === 'jpeg' ? 'jpg' : String(f).toLowerCase());
  if (formats.some((f) => !FORMATS.has(f))) return { ok: false, erro: 'formats: use jpg e/ou png' };
  const previewWidth = body.preview_width ?? body.previewWidth ?? undefined;
  if (previewWidth != null && !(Number.isInteger(previewWidth) && previewWidth >= 120 && previewWidth <= 1080)) return { ok: false, erro: 'preview_width entre 120 e 1080' };
  const maxPreviews = body.max_previews ?? body.maxPreviews ?? undefined;
  if (maxPreviews != null && !(Number.isInteger(maxPreviews) && maxPreviews >= 0 && maxPreviews <= 20)) return { ok: false, erro: 'max_previews entre 0 e 20' };
  return { ok: true, job: { type, spec, formats: [...new Set(formats)], previewWidth, maxPreviews, checkFit: body.check_fit !== false && body.checkFit !== false, id: typeof body.id === 'string' ? body.id.slice(0, 64) : undefined } };
}
