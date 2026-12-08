// WebDiet MCP · validação, normalização e limites de "caber no slide" dos três tipos de post.
// Contrato do app: /SPEC.md e spec.js do repositório texto-no-traco (v1.5): campo da foto = "foto",
// miolo = claro|escuro, ajusteY −15..15, Texto no Traço com text/theme/mode/format/variant/layout/upper/handle/foto/auto/credito.
import { z } from 'zod';

export const TYPES = ['texto', 'cartao', 'carrossel'];
export const TYPE_TITLES = { texto: 'Texto no Traço', cartao: 'Post com cartão', carrossel: 'Carrossel científico' };
export const SWATCHES = ['grafite', 'lima', 'verde', 'claro'];
export const LAYOUTS = ['sobre', 'cartao', 'faixa', 'tipografico'];
export const TEXTO_LAYOUTS = ['sobre', 'cartao', 'faixa', 'limpo'];

// Limites de design (o que cabe sem cortar nem encolher a fonte, medido no renderizador do app em 1080×1350).
// Os limites duros do app (spec.js LIM) são maiores; estes são os que deixam a peça "perfeitamente linda".
export const FIT = {
  capa: { tag: 34, headline: 75, headlineCartao: 95, sub: 110, rodape: 40 },
  texto: { tag: 28, titulo: 70, corpoComFoto: 380, corpoSemFoto: 650 },
  dado: { tag: 28, numero: 10, rotulo: 80, corpoSemGrafico: 420, corpoBarras: { 1: 300, 2: 220, 3: 100, 4: 0 }, corpoTabela: { 1: 200, 2: 120, 3: 60, 4: 0, 5: 0 }, rotuloLongo: 50, barras: 4, barraRotulo: 28, barraTexto: 12, tabLinhas: 5, tabCols: 3, tabCell: 22 },
  lista: { tag: 28, titulo: 50, itensMin: 2, itensMax: 5, item: 95 },
  fonte: { tag: 28, titulo: 50, citacao: 280, limites: 4, limite: 90, total: 560, cta: 34 },
  slidesMax: 9,
  tnt: { curve: 120, block: 220 },
};

const str = (max) => z.string().max(max);
const photo = z.string().max(1500000).refine((u) => /^https:\/\//i.test(u) || /^data:image\/(png|jpe?g|webp);base64,/i.test(u), 'foto: use URL https:// (ex.: "url" de search_photos) ou data:image/...;base64');

const Capa = z.object({ tag: str(60).optional(), headline: z.string().min(1, 'capa.headline é obrigatório').max(220), sub: str(200).optional(), rodape: str(60).optional() }).strict();
const rodape = str(60).optional();
const SlideTexto = z.object({ tipo: z.literal('texto'), tag: str(60).optional(), titulo: str(160), corpo: str(900).optional(), foto: z.boolean().optional(), rodape }).strict();
const Barra = z.object({ rotulo: str(60), valor: z.number().finite(), texto: str(24).optional(), destaque: z.boolean().optional() }).strict();
const Tabela = z.object({ cols: z.array(str(40)).min(1).max(3), linhas: z.array(z.array(str(40)).min(2).max(4)).min(1).max(8) }).strict()
  .refine((t) => t.linhas.every((l) => l.length === t.cols.length + 1), 'tabela: cada linha = rótulo + um valor por coluna (cols.length + 1 itens)');
const SlideDado = z.object({ tipo: z.literal('dado'), tag: str(60).optional(), numero: str(24), rotulo: str(160).optional(), barras: z.array(Barra).max(6).optional(), tabela: Tabela.nullable().optional(), corpo: str(900).optional(), rodape }).strict();
const SlideLista = z.object({ tipo: z.literal('lista'), tag: str(60).optional(), titulo: str(160), itens: z.array(str(220)).min(1).max(8), rodape }).strict();
const SlideFonte = z.object({ tipo: z.literal('fonte'), tag: str(60).optional(), titulo: str(160).optional(), citacao: z.string().min(10, 'citacao: cite a referência completa').max(600), limites: z.array(str(160)).max(6).optional(), cta: str(80).optional(), rodape }).strict();
export const Slide = z.discriminatedUnion('tipo', [SlideTexto, SlideDado, SlideLista, SlideFonte]);

// Fundo de textura (opt-in; só o motor de imagens do PC desenha). IA só para fundo/textura abstrata, nunca pessoas/rostos/corpos.
// "auto" = o que combina com o tema; "grafite-abstrato" / "material/madeira" = preset (e variante); id ou arquivo da biblioteca; false = liso.
export const Fundo = z.union([
  z.boolean(),
  z.string().max(90).regex(/^[A-Za-z0-9._/-]+$/, 'fundo: use "auto", um preset ("grafite-abstrato", "material/madeira") ou um arquivo/id da biblioteca').refine((v) => !v.includes('..'), 'fundo: nome inválido'),
  z.object({
    preset: str(60).regex(/^[a-z0-9][a-z0-9._-]*$/i).optional(), variante: str(60).regex(/^[a-z0-9][a-z0-9._-]*$/i).optional(), acento: str(60).regex(/^[a-z0-9][a-z0-9._-]*$/i).optional(),
    indice: z.number().int().min(0).max(999).optional(), arquivo: str(120).regex(/^[\w.-]+\.(jpe?g|png)$/i, 'arquivo: só o nome do arquivo da biblioteca (.jpg/.png), sem pasta').optional(), id: str(90).regex(/^[a-z0-9][a-z0-9._-]{2,}$/i).optional(),
  }).strict(),
]).describe('Fundo de textura gerado no ComfyUI (só abstrato): "auto", um preset (grafite-abstrato | papel-claro | material/madeira | material/pedra | geometrico-lima/arco), um id/arquivo da biblioteca, ou false. Opcional; sem ele a arte sai lisa.');
const Common = {
  estilo: z.literal('ofit').optional(), tema: z.enum(['webdiet', 'viviomed']).optional(), layout: z.enum(LAYOUTS).optional(), swatch: z.enum(SWATCHES).optional(), miolo: z.enum(['claro', 'escuro']).optional(),
  formato: z.enum(['post', 'story']).optional(), textoModo: z.enum(['auto', 'claro', 'escuro']).optional(), posicao: z.enum(['base', 'topo']).optional(),
  ajusteY: z.number().min(-15).max(15).optional(), handle: str(40).optional(), credito: str(200).optional(), creditoNaArte: z.boolean().optional(), foto: photo.optional(), fundo: Fundo.optional(),
};
export const CartaoSpec = z.object({ ...Common, capa: Capa, slides: z.array(Slide).max(0, 'post com cartão não tem slides (use carrossel)').optional() }).strict();
export const CarrosselSpec = z.object({ ...Common, capa: Capa, slides: z.array(Slide).min(1, 'carrossel precisa de pelo menos 1 slide além da capa').max(9) }).strict();
export const TextoSpec = z.object({
  text: z.string().min(1, 'text é obrigatório').max(280), theme: z.enum(['webdiet', 'nanquim', 'viviomed']).optional(), mode: z.enum(['curve', 'block']).optional(),
  format: z.enum(['story', 'post', 'square']).optional(), variant: z.enum(SWATCHES).optional(), layout: z.enum(TEXTO_LAYOUTS).optional(),
  upper: z.boolean().optional(), handle: str(40).optional(), foto: photo.optional(), auto: z.boolean().optional(), credito: str(200).optional(),
}).strict();
export const SCHEMAS = { texto: TextoSpec, cartao: CartaoSpec, carrossel: CarrosselSpec };

/** Aceita apelidos comuns que os modelos escrevem (fotoUrl, wdVariant, miolo "igual"...) e converte para o contrato do app. */
export function coerce(type, spec) {
  const s = JSON.parse(JSON.stringify(spec || {}));
  if (s.fotoUrl && !s.foto) s.foto = s.fotoUrl; delete s.fotoUrl;
  if (s.photo && !s.foto) s.foto = s.photo; delete s.photo;
  if (type === 'texto') {
    if (s.wdVariant && !s.variant) s.variant = s.wdVariant; delete s.wdVariant;
    if (typeof s.auto === 'string') s.auto = true;
    if (s.layout === 'tipografico') s.layout = 'limpo';
    ['font', 'size', 'spacing', 'repeat', 'sep', 'color', 'logoOn', 'emAccent', 'lh', 'blockW'].forEach((k) => delete s[k]);
    return s;
  }
  if (s.miolo && !['claro', 'escuro'].includes(s.miolo)) s.miolo = s.miolo === 'igual' ? (s.swatch === 'claro' || s.swatch === 'lima' ? 'claro' : 'escuro') : (['grafite', 'verde'].includes(s.miolo) ? 'escuro' : 'claro');
  if (s.layout === 'limpo') s.layout = 'tipografico';
  if (s.posicao === '') delete s.posicao;
  if (typeof s.ajusteY === 'number') s.ajusteY = Math.max(-15, Math.min(15, Math.round(s.ajusteY)));
  if (Array.isArray(s.slides)) s.slides.forEach((x) => { if (x && !x.tipo) x.tipo = x.citacao ? 'fonte' : x.numero ? 'dado' : Array.isArray(x.itens) ? 'lista' : 'texto'; });
  return s;
}

export function normalize(type, spec) {
  const s = JSON.parse(JSON.stringify(spec));
  if (type === 'texto') {
    const out = Object.assign({ theme: 'webdiet', variant: 'grafite', mode: 'block', format: 'story', layout: 'sobre' }, s);
    if (out.theme === 'viviomed' && (out.handle === '@webdiet.com.br' || /^@viviomed$/i.test(out.handle))) delete out.handle; // a arroba é do tema (@vivio.med); a grafia antiga @viviomed também sai
    return out;
  }
  const out = Object.assign({ estilo: 'ofit', layout: type === 'cartao' ? 'cartao' : 'sobre', swatch: 'grafite', miolo: 'claro', formato: 'post', textoModo: 'auto', handle: '@webdiet.com.br' }, s);
  if (out.tema === 'viviomed' && (out.handle === '@webdiet.com.br' || /^@viviomed$/i.test(out.handle))) delete out.handle; // a arroba é do tema (@vivio.med); a grafia antiga @viviomed também sai
  if (out.tema === 'viviomed' && !s.miolo) out.miolo = 'escuro'; // VivioMed: miolo escuro por padrão (o tema decide o visual; claro continua opção)
  if (type === 'cartao') out.slides = [];
  if (type === 'carrossel' && !out.capa.rodape) out.capa.rodape = 'Arraste para o lado';
  if (type === 'carrossel') out.slides.forEach((x) => { if (x.tipo === 'fonte') { if (!x.titulo) x.titulo = 'De onde vem *isso*'; if (!x.cta) x.cta = 'Salve e envie pra um colega'; if (!x.tag) x.tag = 'Fonte e limites'; } });
  return out;
}

const plain = (t) => String(t || '').replace(/[*|]/g, '');
const len = (t) => plain(t).length;
const words = (s) => plain(s).trim().split(/\s+/).filter(Boolean).length;

/** Erros de "não cabe": mensagens acionáveis (campo, tamanho, máximo, quanto cortar). */
export function fitErrors(type, s) {
  const e = [];
  const chk = (path, v, max) => { const n = len(v); if (v && n > max) e.push(`${path}: ${n} caracteres, máximo ${max} para caber no slide; corte ~${n - max} (mantenha os números).`); };
  if (type === 'texto') { chk('text', s.text, s.mode === 'curve' ? FIT.tnt.curve : FIT.tnt.block); return e; }
  const c = s.capa, F = FIT.capa;
  chk('capa.tag', c.tag, F.tag); chk('capa.headline', c.headline, s.layout === 'cartao' ? F.headlineCartao : F.headline); chk('capa.sub', c.sub, F.sub); chk('capa.rodape', c.rodape, F.rodape);
  (s.slides || []).forEach((x, i) => {
    const p = `slides[${i}]`;
    if (x.tipo === 'texto') { const T = FIT.texto; chk(p + '.tag', x.tag, T.tag); chk(p + '.titulo', x.titulo, T.titulo); chk(p + '.corpo', x.corpo, x.foto === false ? T.corpoSemFoto : T.corpoComFoto); }
    if (x.tipo === 'dado') {
      const D = FIT.dado, nb = (x.barras || []).length, nt = x.tabela ? x.tabela.linhas.length : 0;
      chk(p + '.tag', x.tag, D.tag); chk(p + '.numero', x.numero, D.numero); chk(p + '.rotulo', x.rotulo, D.rotulo);
      // o espaço do corpo depende de quantas barras/linhas e de o rótulo ocupar 1 ou 2 linhas (medido no renderizador)
      let cmax = nb ? (D.corpoBarras[Math.min(nb, 4)]) : nt ? (D.corpoTabela[Math.min(nt, 5)]) : D.corpoSemGrafico;
      if ((nb || nt) && len(x.rotulo) > D.rotuloLongo) cmax = Math.max(0, cmax - (nb ? 100 : 60));
      if (x.corpo && len(x.corpo) > cmax) e.push(cmax ? `${p}.corpo: ${len(x.corpo)} caracteres, máximo ${cmax} com ${nb ? nb + ' barras' : nt + ' linhas de tabela'}${len(x.rotulo) > D.rotuloLongo ? ' e rótulo longo' : ''}; corte ~${len(x.corpo) - cmax} ou tire uma ${nb ? 'barra' : 'linha'}.` : `${p}.corpo: não sobra espaço com ${nb ? nb + ' barras' : nt + ' linhas de tabela'}${len(x.rotulo) > D.rotuloLongo ? ' e rótulo longo' : ''}; tire o corpo (vai pra legenda) ou use menos ${nb ? 'barras' : 'linhas'}.`);
      if (x.barras && x.barras.length > D.barras) e.push(`${p}.barras: ${x.barras.length} barras, máximo ${D.barras}.`);
      (x.barras || []).forEach((b, j) => { chk(`${p}.barras[${j}].rotulo`, b.rotulo, D.barraRotulo); chk(`${p}.barras[${j}].texto`, b.texto, D.barraTexto); });
      if (x.barras && x.barras.length && x.tabela) e.push(`${p}: use barras OU tabela no mesmo slide (os dois não cabem); separe em dois slides "dado".`);
      if (x.tabela) {
        if (x.tabela.linhas.length > D.tabLinhas) e.push(`${p}.tabela: ${x.tabela.linhas.length} linhas, máximo ${D.tabLinhas}.`);
        x.tabela.cols.forEach((t, j) => chk(`${p}.tabela.cols[${j}]`, t, D.tabCell));
        x.tabela.linhas.forEach((l, j) => l.forEach((t, k) => chk(`${p}.tabela.linhas[${j}][${k}]`, t, D.tabCell)));
      }
    }
    if (x.tipo === 'lista') {
      const L = FIT.lista; chk(p + '.tag', x.tag, L.tag); chk(p + '.titulo', x.titulo, L.titulo);
      if (x.itens.length > L.itensMax) e.push(`${p}.itens: ${x.itens.length} itens, máximo ${L.itensMax}; junte ou corte.`);
      x.itens.forEach((t, j) => chk(`${p}.itens[${j}]`, t, L.item));
    }
    if (x.tipo === 'fonte') {
      const S = FIT.fonte; chk(p + '.tag', x.tag, S.tag); chk(p + '.titulo', x.titulo, S.titulo); chk(p + '.citacao', x.citacao, S.citacao); chk(p + '.cta', x.cta, S.cta);
      const lim = x.limites || [];
      if (lim.length > S.limites) e.push(`${p}.limites: ${lim.length} itens, máximo ${S.limites}.`);
      lim.forEach((t, j) => chk(`${p}.limites[${j}]`, t, S.limite));
      const tot = len(x.citacao) + lim.reduce((a, t) => a + len(t), 0);
      if (tot > S.total) e.push(`${p}: citação + limites somam ${tot} caracteres, máximo ${S.total}; encurte as limitações.`);
    }
  });
  return e;
}

/** Valida e devolve { ok, spec, errors[], warnings[] }. errors bloqueiam (esquema ou "não cabe"); warnings são regras editoriais. */
export function validate(type, spec, { fit = true } = {}) {
  if (!TYPES.includes(type)) return { ok: false, errors: [`type deve ser um de: ${TYPES.join(', ')}`], warnings: [] };
  if (typeof spec === 'string') { try { spec = JSON.parse(spec); } catch (e) { return { ok: false, errors: ['spec não é JSON válido: ' + e.message], warnings: [] }; } }
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) return { ok: false, errors: ['spec deve ser um objeto JSON'], warnings: [] };
  const r = SCHEMAS[type].safeParse(coerce(type, spec));
  if (!r.success) return { ok: false, errors: r.error.issues.map((i) => `${i.path.join('.') || '(raiz)'}: ${i.message}`), warnings: [] };
  const n = normalize(type, r.data);
  const errors = fit ? fitErrors(type, n) : [];
  const w = [];
  if (type !== 'texto') {
    const hl = n.capa.headline;
    if (words(hl) > 12) w.push(`capa.headline tem ${words(hl)} palavras; o estilo pede ≤ 12.`);
    if (!/\*[^*]+\*/.test(hl)) w.push('capa.headline sem *palavra-chave* entre asteriscos (ênfase em lima/negrito).');
    if (n.foto && !n.credito) w.push('foto sem "credito": CC BY/BY-SA exige crédito ("Foto: Autor / Wikimedia Commons, CC BY 2.0").');
    if (!n.foto && n.layout !== 'tipografico') w.push('sem foto: o app abre sem imagem (use search_photos, deixe o create_post escolher, ou envie a sua no app).');
  }
  if (type === 'carrossel') {
    const tipos = n.slides.map((x) => x.tipo);
    if (!tipos.includes('fonte')) w.push('carrossel sem slide "fonte": cite a referência e as limitações no último slide.');
    else if (tipos[tipos.length - 1] !== 'fonte') w.push('o slide "fonte" deve ser o último.');
    const f = n.slides.find((x) => x.tipo === 'fonte');
    if (f && (!f.limites || !f.limites.length)) w.push('slide "fonte" sem "limites": declare as limitações do estudo.');
    if (f && !/doi|https?:\/\/|pmid/i.test(f.citacao)) w.push('citação sem DOI/PMID/link.');
    if (!tipos.includes('dado')) w.push('nenhum slide "dado": destaque o número principal do estudo.');
    n.slides.forEach((x, i) => { if (x.tipo === 'dado' && !/\d/.test(x.numero)) w.push(`slides[${i}].numero sem número.`); });
  }
  return { ok: errors.length === 0, spec: n, errors, warnings: w };
}

export function summarize(type, spec) {
  if (type === 'texto') return `${TYPE_TITLES.texto} · "${plain(spec.text).slice(0, 80)}" · ${spec.mode === 'curve' ? 'curva' + (spec.auto ? ' automática' : '') : 'bloco'} · tema ${spec.theme}/${spec.variant} · ${spec.format}`;
  const parts = [`${TYPE_TITLES[type]} · "${plain(spec.capa.headline)}"`, `tema ${spec.tema || 'webdiet'}`, `layout ${spec.layout}`, `cor ${spec.swatch}`, spec.formato];
  if (type === 'carrossel') parts.push(`${spec.slides.length + 1} lâminas (capa + ${spec.slides.map((s) => s.tipo).join(', ')})`);
  parts.push(spec.foto ? 'com foto' : 'sem foto');
  return parts.join(' · ');
}
