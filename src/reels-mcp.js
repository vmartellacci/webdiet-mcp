// Reels (vídeo) no MCP: esquema da ferramenta render_reels e o "roteiro" de reserva.
// O vídeo só sai do motor VivioMed (PC do Victor). Desligado, o MCP devolve um link do app com as
// cenas como um carrossel em formato Story (1080×1920), para revisar o texto e as fotos no navegador.
import { z } from 'zod';
import { Fundo } from './schema.js';

const foto = z.string().url().optional().describe('URL https pública da foto da cena (licença livre)');
const credito = z.string().max(90).optional().describe('Crédito da foto, ex.: "Foto: Autor / Wikimedia Commons, CC BY 2.0" (obrigatório com foto)');
export const CENA = z.object({
  tipo: z.enum(['capa', 'texto', 'barras', 'numero', 'fim']).describe('capa = gancho (1ª cena, obrigatória); texto; barras = comparação; numero = número grande; fim = fecho com a marca (última)'),
  tag: z.string().max(40).optional().describe('Etiqueta curta acima do título, ex.: "Estudo · TRIUMPH-5"'),
  headline: z.string().max(110).optional().describe('Título; *palavra* = destaque (capa, texto, fim)'),
  sub: z.string().max(160).optional(), texto: z.string().max(280).optional(),
  titulo: z.string().max(90).optional().describe('Título da cena de barras'),
  barras: z.array(z.object({ rotulo: z.string().max(40), valor: z.number(), texto: z.string().max(14).optional(), destaque: z.boolean().optional() })).min(2).max(4).optional(),
  nota: z.string().max(200).optional(), numero: z.string().max(12).optional().describe('Número grande, ex.: "7,9%"'),
  fonte: z.string().max(90).optional().describe('Linha de fonte no fecho, ex.: "Fonte: Eli Lilly, TRIUMPH-5, 7 dez 2026"'),
  fundo: Fundo.optional().describe('Fundo de textura só desta cena (substitui o padrão do Reels; false = liso). Só abstrato, nunca pessoas.'),
  foto, credito, ajusteY: z.number().min(-50).max(50).optional(), duracao: z.number().min(2.5).max(10).optional().describe('Segundos (padrão: capa 4, texto 4,5, barras 5, numero 4, fim 4)'),
});
export const REELS_INPUT = {
  cenas: z.array(CENA).min(1).max(8).describe('Cenas em ordem; até 45 s no total'),
  handle: z.string().max(30).optional().describe('Padrão @vivio.med'),
  fundo: Fundo.optional().describe('Fundo de textura padrão das cenas capa e texto (ex.: "grafite-abstrato" ou "auto"); cada cena pode trocar ou desligar com o próprio `fundo`. Opcional: sem ele o Reels sai liso, como antes.'),
  preview_width: z.number().int().min(160).max(1080).optional(),
};

/** Roteiro de reserva: as cenas como carrossel Story do tema VivioMed (abre no app, o navegador desenha). */
export function reelsToStoryboard(spec) {
  const cenas = spec.cenas || [], capa = cenas[0] || {};
  const slides = [];
  for (const c of cenas.slice(1)) {
    if (c.tipo === 'texto') slides.push({ tipo: 'texto', tag: c.tag, titulo: c.headline, corpo: c.texto || '' });
    else if (c.tipo === 'barras') slides.push({ tipo: 'dado', tag: c.tag, numero: (c.barras.find((b) => b.destaque) || c.barras[0]).texto || String(c.barras[0].valor), rotulo: c.titulo, barras: c.barras.map((b) => ({ rotulo: b.rotulo, valor: b.valor, texto: b.texto, destaque: !!b.destaque })), corpo: c.nota });
    else if (c.tipo === 'numero') slides.push({ tipo: 'dado', tag: c.tag, numero: c.numero, rotulo: c.texto || '' });
    else if (c.tipo === 'fim') slides.push({ tipo: 'fonte', titulo: c.headline || 'Fonte', citacao: c.fonte || '', limites: c.texto ? [c.texto] : [] });
  }
  const out = { tema: 'viviomed', formato: 'story', layout: capa.foto ? 'sobre' : 'tipografico', handle: spec.handle || '@vivio.med',
    capa: { tag: capa.tag, headline: capa.headline || '', sub: capa.sub }, slides };
  if (capa.foto) { out.foto = capa.foto; out.credito = capa.credito; out.creditoNaArte = true; }
  return JSON.parse(JSON.stringify(out));
}
