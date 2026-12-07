// Fotos excelentes + MCP que enxerga/edita (pedidos do Victor, 2026-12-07).
import { scorePhoto, bankRank, QUALITY_BAR } from '../src/photos.js';
import { pickPhoto } from '../src/compose.js';
import { parsePostLink, patchSpec } from '../src/server.js';
import { buildLink } from '../src/link.js';

let n = 0, fail = 0;
const ok = (c, msg) => { n++; if (!c) { fail++; console.log('FALHOU:', msg); } };

const pexels = { fonte: 'pexels', banco: 'Pexels', titulo: 'Elderly woman lifting dumbbells in gym', autor: 'A', licenca: 'Pexels License', largura: 2400, altura: 3000 };
const flickrPequena = { fonte: 'openverse/flickr', banco: 'Flickr', titulo: 'Woman Lifting Dumbbells with Wrist Sprain', autor: 'B', licenca: 'CC BY 2.0', largura: 766, altura: 1024 };
const commons = { fonte: 'commons', banco: 'Wikimedia Commons', titulo: 'Woman lifting dumbbells in a modern gym', autor: 'C', licenca: 'CC BY 2.0', largura: 1920, altura: 2877 };

ok(bankRank('pexels') > bankRank('openverse/flickr') && bankRank('openverse/flickr') > bankRank('commons'), 'banco profissional vale mais que amador');
ok(scorePhoto(pexels, 'elderly woman lifting dumbbells gym', false) >= 85, 'foto Pexels relevante e grande pontua alto');
ok(scorePhoto(flickrPequena, 'woman lifting dumbbells gym', false) < QUALITY_BAR, 'foto pequena do Flickr fica abaixo da barra');
ok(scorePhoto(commons, 'woman lifting dumbbells gym', false) >= QUALITY_BAR, 'Commons grande e relevante passa na barra');

const escolhida = pickPhoto([{ ...flickrPequena, qualidade: scorePhoto(flickrPequena, 'woman lifting dumbbells gym', false) },
  { ...pexels, qualidade: scorePhoto(pexels, 'elderly woman lifting dumbbells gym', false) }], false, ['elderly']);
ok(escolhida && escolhida.fonte === 'pexels', 'pickPhoto escolhe a excelente, não a primeira');
ok(pickPhoto([{ ...flickrPequena, qualidade: 30 }], false, []) === null, 'sem foto excelente, pickPhoto devolve null (tipográfico, não foto ruim)');
ok(pickPhoto([{ titulo: 'Elderly woman gym', autor: 'X', licenca: 'CC BY 2.0', largura: 1920, altura: 2400 },
  { titulo: 'Young woman gym', autor: 'X', licenca: 'CC BY 2.0', largura: 1920, altura: 2400 }], false, ['elderly']).titulo.startsWith('Elderly'), 'público do estudo continua mandando na escolha');

// ver/editar post pelo link
const spec = { tema: 'viviomed', capa: { tag: 'Estudo', headline: 'Manchete *velha*', sub: 'sub' }, layout: 'sobre', swatch: 'verde', formato: 'post', foto: 'https://exemplo/f.jpg', credito: 'Foto: X' };
const link = buildLink('cartao', spec);
const lido = await parsePostLink(link);
ok(lido.type === 'cartao' && lido.spec.capa.headline.includes('velha'), 'ver_post lê o spec de dentro do link');
const editado = patchSpec(lido.spec, { capa: { headline: 'Manchete *nova*' }, layout: 'cartao', credito: null });
ok(editado.capa.headline.includes('nova') && editado.capa.sub === 'sub', 'editar_post muda a manchete e mantém o resto');
ok(editado.layout === 'cartao' && !('credito' in editado), 'editar_post troca layout e null apaga campo');
ok(spec.capa.headline.includes('velha'), 'patch não mexe no spec original');

console.log(fail ? `${fail}/${n} FALHARAM` : `fotos-mcp-tudo: ${n} checks OK`);
process.exit(fail ? 1 : 0);
