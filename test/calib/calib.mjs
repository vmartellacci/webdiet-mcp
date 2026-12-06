import { makeRenderer, closeRenderer } from '../../src/render-node.js';
import { writeFileSync } from 'node:fs';
const L = (n) => 'Palavra comum de texto científico sobre nutrição e metabolismo humano em adultos. '.repeat(20).slice(0, n);
const spec = { estilo: 'ofit', layout: 'sobre', swatch: 'grafite', miolo: 'claro', formato: 'post', handle: '@webdiet.com.br',
  capa: { tag: 'Estudo · Revista 2026', headline: L(110) + ' *fim*', sub: L(140) },
  slides: [
    { tipo: 'texto', tag: 'O achado', titulo: L(90), corpo: L(420), foto: false },
    { tipo: 'texto', tag: 'O achado', titulo: L(60), corpo: L(300), foto: true },
    { tipo: 'dado', tag: 'Os números', numero: '1,09 kg', rotulo: L(110), barras: [{ rotulo: 'A', valor: 4, texto: '4' }, { rotulo: 'B', valor: 3, texto: '3' }], corpo: L(260) },
    { tipo: 'lista', tag: 'Na prática', titulo: L(50), itens: [L(130), L(130), L(130), L(130), L(130)] },
    { tipo: 'fonte', titulo: 'De onde vem *isso*', citacao: L(300), limites: [L(110), L(110), L(110), L(110)], cta: 'Salve' },
  ] };
const r = await makeRenderer()("carrossel", spec, { maxWidth: 540, checkFit: true });
r.forEach((o, i) => { writeFileSync(`test/calib/c${i}.jpg`, Buffer.from(o.data, 'base64')); console.log(i, JSON.stringify(o.info)); });
await closeRenderer();
