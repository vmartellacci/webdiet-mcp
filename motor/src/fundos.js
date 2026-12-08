// Fundos de textura do motor VivioMed (IA só para fundo/textura abstrata; nunca pessoas, rostos, corpos ou personagens).
// A biblioteca é PRÉ-GERADA no PC (ComfyUI, scripts\biblioteca.py) e fica fora do repositório: o motor só lê
// <fundosDir>\indice.json + os JPEG. Renderizar NUNCA espera o ComfyUI.
//
// O campo opcional `fundo` do pedido (posts e Reels) é sempre "opt-in": sem ele nada muda.
//   fundo: "auto"                     → o fundo que combina com o tema da peça (escuro: grafite-abstrato; claro: papel-claro)
//   fundo: "grafite-abstrato"         → um fundo desse preset (escolha estável pelo texto da peça)
//   fundo: "material/madeira"         → preset/variante (ou preset/acento, ex.: "geometrico-lima/arco")
//   fundo: "<id da biblioteca>"       → um fundo exato (o motor troca pelo irmão do formato certo)
//   fundo: { arquivo: "x.jpg" }       → um arquivo DA biblioteca (só os listados no indice.json)
//   fundo: { preset, variante, acento, indice }  → o mesmo, em objeto (indice escolhe um específico)
//   fundo: false                      → sem fundo (útil numa cena de Reels)
// Leitura do texto: cada fundo ganha um VÉU na cor de fundo do tema, calculado para que o texto secundário (ink-muted)
// mantenha contraste ≥ 4,5:1 e o texto principal ≥ 7:1 mesmo no pior bloco do fundo. Se nem o véu máximo resolve, o fundo é
// recusado (a peça sai lisa, com aviso). Lima: só fundo com Lima < 10% entra na biblioteca; a peça final é medida de novo.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const FORMATOS_FUNDO = ['post', 'story'];
export const TEMAS_FUNDO = ['escuro', 'claro', 'neutro'];
export const AUTO = { escuro: 'grafite-abstrato', claro: 'papel-claro' };
export const CONTRASTE = { muted: 4.5, ink: 7 };
export const VEU = { max: 0.75, neutroMin: 0.3 };
export const LIMA_MAX_PCT = 10;
const ID_RE = /^[a-z0-9][a-z0-9._-]{2,90}$/;
const NOME_RE = /^[\w.-]{1,120}\.(jpe?g|png)$/i;
const PARTE_RE = /^[a-z0-9][a-z0-9._-]{0,89}$/i;
const SEL_CHAVES = ['preset', 'variante', 'acento', 'indice', 'arquivo', 'id'];

// ---------- cor e contraste (WCAG)
export function lumHex(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '')); if (!m) throw new Error('cor inválida: ' + hex);
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => dec(v / 255)).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
}
const dec = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const enc = (L) => (L <= 0.0031308 ? 12.92 * L : 1.055 * Math.pow(L, 1 / 2.4) - 0.055);
export function contraste(L1, L2) { const a = Math.max(L1, L2), b = Math.min(L1, L2); return (a + 0.05) / (b + 0.05); }

/** Cores do tema (bg, ink, ink-muted) a partir do tokens.json da marca (privado; nada disso mora no código). */
export function coresDeTokens(tokens) {
  const lista = tokens && tokens.color && tokens.color.tokens; if (!Array.isArray(lista)) return null;
  const get = (nome, tema) => { const t = lista.find((k) => k.name === nome); return t && t.value && t.value[tema]; };
  const out = {};
  for (const [tema, chave] of [['dark', 'dark'], ['light', 'light']]) {
    const c = { bg: get('bg', chave), ink: get('ink', chave), muted: get('ink-muted', chave) };
    if (!c.bg || !c.ink || !c.muted) return null; out[tema] = c;
  }
  return out;
}

/**
 * Véu mínimo (0–0,75) que garante a leitura do texto sobre este fundo, no tema pedido ('escuro' | 'claro').
 * O pior caso é o bloco de 8×8 px mais claro (tema escuro) ou mais escuro (tema claro) do fundo: o texto pode cair nele.
 * A mistura do véu acontece no espaço sRGB, igual ao canvas.
 */
export function calcularVeu({ tema, item, cores, minimo }) {
  const c = cores[tema === 'escuro' ? 'dark' : 'light']; if (!c) throw new Error('sem cores do tema ' + tema);
  const Lbg = lumHex(c.bg), Lm = lumHex(c.muted), Li = lumHex(c.ink);
  const pior = tema === 'escuro' ? item.lum_bloco_max : item.lum_bloco_min;
  const vp = enc(pior), vb = enc(Lbg), base = Math.max(minimo || 0, item.tema === 'neutro' ? VEU.neutroMin : 0);
  let ult = null;
  for (let k = Math.round(base * 100); k <= Math.round(VEU.max * 100); k++) {
    const a = k / 100, L = dec((1 - a) * vp + a * vb), cm = contraste(L, Lm), ci = contraste(L, Li);
    ult = { veu: a, contraste: { muted: +cm.toFixed(2), ink: +ci.toFixed(2) } };
    if (cm >= CONTRASTE.muted && ci >= CONTRASTE.ink) return { ok: true, ...ult };
  }
  return { ok: false, ...ult };
}

// ---------- seletor `fundo` (sintaxe; a existência é conferida na biblioteca)
export function parseSeletor(v) {
  if (v === undefined || v === null || v === false) return { ok: true, sel: null };
  if (v === true) return { ok: true, sel: { modo: 'auto' } };
  if (typeof v === 'string') {
    const s = v.trim(); if (!s) return { ok: true, sel: null };
    const low = s.toLowerCase();
    if (low === 'auto') return { ok: true, sel: { modo: 'auto' } };
    if (['nenhum', 'sem', 'none', 'off'].includes(low)) return { ok: true, sel: null };
    if (NOME_RE.test(s)) return { ok: true, sel: { modo: 'arquivo', arquivo: s } };
    if (low.length > 90 || !/^[a-z0-9._/-]+$/.test(low) || low.includes('..')) return { ok: false, erro: 'fundo: use "auto", um preset ("grafite-abstrato"), "preset/variante", um id ou um arquivo da biblioteca' };
    const [preset, sub, ...resto] = low.split('/'); if (resto.length || !PARTE_RE.test(preset) || (sub && !PARTE_RE.test(sub))) return { ok: false, erro: 'fundo: use "preset" ou "preset/variante"' };
    return { ok: true, sel: { modo: 'preset', preset, sub: sub || null } };
  }
  if (typeof v === 'object' && !Array.isArray(v)) {
    const ruim = Object.keys(v).filter((k) => !SEL_CHAVES.includes(k)); if (ruim.length) return { ok: false, erro: 'fundo: campo desconhecido (' + ruim.join(', ') + '); use ' + SEL_CHAVES.join(', ') };
    for (const k of SEL_CHAVES) if (v[k] != null && k !== 'indice' && (typeof v[k] !== 'string' || v[k].length > 120)) return { ok: false, erro: 'fundo.' + k + ' precisa ser texto' };
    if (v.indice != null && !(Number.isInteger(v.indice) && v.indice >= 0 && v.indice < 1000)) return { ok: false, erro: 'fundo.indice: inteiro ≥ 0' };
    if (v.arquivo != null && !NOME_RE.test(v.arquivo)) return { ok: false, erro: 'fundo.arquivo: só o nome do arquivo da biblioteca (.jpg/.png), sem pasta' };
    if (v.id != null && !ID_RE.test(v.id)) return { ok: false, erro: 'fundo.id inválido' };
    if (v.arquivo) return { ok: true, sel: { modo: 'arquivo', arquivo: v.arquivo } };
    if (v.id) return { ok: true, sel: { modo: 'id', id: v.id } };
    for (const k of ['preset', 'variante', 'acento']) if (v[k] != null && !PARTE_RE.test(v[k])) return { ok: false, erro: 'fundo.' + k + ' inválido' };
    if (v.preset) return { ok: true, sel: { modo: 'preset', preset: String(v.preset).toLowerCase(), sub: (v.variante || v.acento || '').toLowerCase() || null, indice: v.indice } };
    if (Object.keys(v).length === 0) return { ok: true, sel: { modo: 'auto' } };
    return { ok: false, erro: 'fundo: informe preset, id ou arquivo' };
  }
  return { ok: false, erro: 'fundo: use "auto", um nome de preset, um arquivo da biblioteca ou false' };
}

const hash32 = (s) => crypto.createHash('sha1').update(String(s)).digest().readUInt32BE(0);
const temasDe = (item) => (item.tema === 'neutro' ? ['escuro', 'claro'] : [item.tema]);

export class Fundos {
  /** cfg.fundosDir = pasta da biblioteca; `marca` = pacote da marca (para as cores do tema) ou { cores } nos testes. */
  constructor(cfg, marca) {
    this.dir = cfg && cfg.fundosDir ? path.resolve(cfg.fundosDir) : null; this.marca = marca || null;
    this._idx = null; this._mtime = 0; this._motivo = null; this._img = new Map(); this._cores = null;
  }
  cores() {
    if (this._cores) return this._cores;
    if (this.marca && this.marca.cores) return (this._cores = this.marca.cores);
    try { const t = this.marca && this.marca.ok && this.marca.serve && this.marca.serve('tokens.json'); if (t) this._cores = coresDeTokens(JSON.parse(t.body.toString('utf8'))); } catch (e) { this._cores = null; }
    return this._cores;
  }
  /** Lê (e relê quando muda) o indice.json; descarta item inválido, sem arquivo ou com Lima ≥ 10%. */
  itens() {
    if (!this.dir) { this._motivo = 'fundosDir não configurado'; return []; }
    const f = path.join(this.dir, 'indice.json'); let st;
    try { st = fs.statSync(f); } catch (e) { this._motivo = 'sem indice.json em ' + this.dir; this._idx = null; return []; }
    if (this._idx && st.mtimeMs === this._mtime) return this._idx;
    let j; try { j = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { this._motivo = 'indice.json inválido: ' + e.message; return []; }
    const lista = Array.isArray(j && j.itens) ? j.itens : [], ok = [], recusados = [];
    for (const i of lista) {
      const motivo = this._confere(i); if (motivo) { recusados.push((i && i.id) + ': ' + motivo); continue; }
      ok.push(i);
    }
    ok.sort((a, b) => (a.preset + (a.variante || '') + (a.acento || '')).localeCompare(b.preset + (b.variante || '') + (b.acento || '')) || a.seed - b.seed);
    this._idx = ok; this._mtime = st.mtimeMs; this._recusados = recusados; this._img.clear(); this._motivo = ok.length ? null : 'biblioteca vazia';
    return ok;
  }
  _confere(i) {
    if (!i || typeof i !== 'object') return 'item inválido';
    if (typeof i.id !== 'string' || !ID_RE.test(i.id)) return 'id inválido';
    if (!FORMATOS_FUNDO.includes(i.formato)) return 'formato desconhecido';
    if (!TEMAS_FUNDO.includes(i.tema)) return 'tema desconhecido';
    if (typeof i.arquivo !== 'string' || path.basename(i.arquivo) !== i.arquivo || !NOME_RE.test(i.arquivo)) return 'arquivo inválido (só o nome, sem pasta)';
    for (const k of ['lum_bloco_min', 'lum_bloco_max', 'lima_pct']) if (!Number.isFinite(i[k]) || i[k] < 0) return 'falta ' + k;
    if (i.lum_bloco_min > 1 || i.lum_bloco_max > 1 || i.lum_bloco_min > i.lum_bloco_max) return 'luminância fora de 0–1';
    if (i.lima_ok === false || i.lima_pct >= LIMA_MAX_PCT) return 'Lima ≥ ' + LIMA_MAX_PCT + '%';
    if (!fs.existsSync(path.join(this.dir, i.arquivo))) return 'arquivo não existe';
    return null;
  }
  disponivel() { return this.itens().length > 0 && !!this.cores(); }
  info() {
    const it = this.itens(), por = {}; for (const i of it) por[i.formato] = (por[i.formato] || 0) + 1;
    return { ativo: it.length > 0 && !!this.cores(), pasta: this.dir, itens: it.length, por_formato: por, presets: [...new Set(it.map((i) => i.preset + (i.variante ? '/' + i.variante : '')))], motivo: this._motivo || (this.cores() ? null : 'sem as cores do tema (marca)'), recusados: (this._recusados || []).length };
  }
  _porId(id) { return this.itens().find((i) => i.id === id) || null; }
  _irmao(item, formato) { return item.formato === formato ? item : this.itens().find((i) => i.formato === formato && i.preset === item.preset && i.variante === item.variante && i.seed === item.seed && i.acento === item.acento) || null; }

  /** Candidatos do seletor no formato pedido (ordem estável). */
  candidatos(sel, formato, tema) {
    const todos = this.itens(); if (!todos.length) return [];
    const doFormato = todos.filter((i) => i.formato === formato);
    if (sel.modo === 'auto') { const p = AUTO[tema]; return p ? doFormato.filter((i) => i.preset === p) : []; }
    if (sel.modo === 'arquivo') { const base = todos.find((i) => i.arquivo.toLowerCase() === sel.arquivo.toLowerCase()); const x = base && this._irmao(base, formato); return x ? [x] : []; }
    if (sel.modo === 'id') { const base = this._porId(sel.id); const x = base && this._irmao(base, formato); return x ? [x] : []; }
    let c = doFormato.filter((i) => i.preset === sel.preset && (!sel.sub || i.variante === sel.sub || (i.variante && i.variante.startsWith(sel.sub + '-')) || i.acento === sel.sub)); // "material/madeira" acha "madeira-escura"
    if (!c.length && !sel.sub) { const base = this._porId(sel.preset); const x = base && this._irmao(base, formato); if (x) c = [x]; } // "preset" que na verdade é um id
    return c;
  }
  /**
   * Resolve o seletor em fundos concretos para UMA peça. opts: { formato: 'post'|'story', chave: texto estável, passo: n (variar de cena em cena),
   * temas: ['escuro'] (Reels) ou ['escuro','claro'] (posts) }.
   * Devolve { itens: [{ id, tema, veu, contraste }], avisos: [] }.
   */
  resolver(sel, opts) {
    const formato = opts.formato, avisos = [], saida = [], temas = opts.temas || ['escuro', 'claro'];
    if (!sel) return { itens: [], avisos };
    if (!this.itens().length) return { itens: [], avisos: ['fundo pedido, mas a biblioteca de fundos não está disponível (' + (this._motivo || 'vazia') + '); a peça saiu lisa'] };
    const cores = this.cores(); if (!cores) return { itens: [], avisos: ['fundo pedido, mas o motor está sem as cores da marca; a peça saiu lisa'] };
    const pick = (c) => (c.length ? c[((sel.indice != null ? sel.indice : hash32(opts.chave || '') + (opts.passo || 0)) % c.length + c.length) % c.length] : null);
    const escolhidos = new Map(); // id → item
    if (sel.modo === 'auto') {
      for (const t of temas) { const it = pick(this.candidatos(sel, formato, t)); if (it) escolhidos.set(it.id, it); }
    } else { const it = pick(this.candidatos(sel, formato)); if (it) escolhidos.set(it.id, it); }
    if (!escolhidos.size) return { itens: [], avisos: ['fundo "' + descreve(sel) + '" não existe na biblioteca (' + formato + '); a peça saiu lisa'] };
    for (const it of escolhidos.values()) {
      const ok = temasDe(it).filter((t) => temas.includes(t));
      if (!ok.length) avisos.push(`fundo ${it.id} é do tema ${it.tema}; esta peça é do tema ${temas.join('/')} e ficou lisa`);
      for (const t of ok) {
        const v = calcularVeu({ tema: t, item: it, cores });
        if (!v.ok) { avisos.push(`fundo ${it.id} recusado no tema ${t}: nem o véu máximo (${VEU.max}) garante a leitura (contraste ${v.contraste.muted}:1)`); continue; }
        saida.push({ id: it.id, tema: t, veu: v.veu, contraste: v.contraste });
      }
    }
    return { itens: saida, avisos };
  }

  /** Aplica `fundo` a um spec de post (carrossel/cartão). Devolve { spec, avisos, usado } — o spec original não é alterado. */
  paraPost(type, spec) {
    const avisos = [];
    if (spec.fundo == null || spec.fundo === false) { if (spec.fundo === false) { const s = { ...spec }; delete s.fundo; return { spec: s, avisos, usado: false }; } return { spec, avisos, usado: false }; }
    const out = { ...spec }; delete out.fundo;
    if (type === 'texto') { avisos.push('fundo não vale no tipo "texto" (só carrossel e cartão); a peça saiu lisa'); return { spec: out, avisos, usado: false }; }
    const p = parseSeletor(spec.fundo); if (!p.ok) { avisos.push(p.erro); return { spec: out, avisos, usado: false }; }
    const formato = spec.formato === 'story' ? 'story' : 'post';
    const chave = String((spec.capa && spec.capa.headline) || spec.titulo || JSON.stringify(spec.capa || '')).slice(0, 200);
    const r = this.resolver(p.sel, { formato, chave });
    avisos.push(...r.avisos);
    if (r.itens.length) out.fundo = { itens: r.itens.map((i) => ({ id: i.id, tema: i.tema, veu: i.veu })) };
    return { spec: out, avisos, usado: r.itens.length ? r.itens : false };
  }

  /** Aplica `fundo` ao spec do Reels (já validado): padrão do pedido em capa e texto; cada cena pode trocar ou desligar. */
  paraReels(spec) {
    const avisos = [], arquivos = [], cenas = [];
    const pTop = parseSeletor(spec.fundo); if (!pTop.ok) avisos.push(pTop.erro);
    const chave = String(((spec.cenas || [])[0] || {}).headline || '').slice(0, 200);
    (spec.cenas || []).forEach((c, i) => {
      const o = { ...c }; delete o.fundo;
      let sel = null;
      if (c.fundo !== undefined) { const p = parseSeletor(c.fundo); if (p.ok) sel = p.sel; else avisos.push(`cenas[${i}].` + p.erro); }
      else if (pTop.ok && ['capa', 'texto'].includes(c.tipo)) sel = pTop.sel;
      if (sel) {
        const r = this.resolver(sel, { formato: 'story', chave, passo: i, temas: ['escuro'] });
        avisos.push(...r.avisos.map((a) => (cenas.length || i ? `cena ${i + 1}: ` : '') + a));
        if (r.itens[0]) { o.fundo = { veu: r.itens[0].veu }; arquivos[i] = r.itens[0]; }
      }
      cenas.push(o);
    });
    const s = { ...spec, cenas }; delete s.fundo;
    return { spec: s, avisos: [...new Set(avisos)], arquivos };
  }

  /** Bytes do fundo, só de itens do indice.json (nunca um caminho vindo do pedido). */
  ler(id) {
    const it = this._porId(id); if (!it) return null;
    const hit = this._img.get(id); if (hit) return hit;
    const p = path.resolve(this.dir, it.arquivo), rel = path.relative(this.dir, p);
    if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
    let st; try { st = fs.statSync(p); } catch (e) { return null; }
    if (!st.isFile() || st.size > 6e6) return null;
    const body = fs.readFileSync(p), png = /\.png$/i.test(it.arquivo);
    const r = { body, contentType: png ? 'image/png' : 'image/jpeg' };
    if (this._img.size > 40) this._img.delete(this._img.keys().next().value);
    this._img.set(id, r); return r;
  }
}
function descreve(sel) { return sel.modo === 'auto' ? 'auto' : sel.arquivo || sel.id || sel.preset + (sel.sub ? '/' + sel.sub : ''); }
