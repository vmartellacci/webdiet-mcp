// Abre links do create_post no app (headless Chrome), percorre as lâminas e salva cada uma como imagem.
// Confere: tipo certo aberto, número de lâminas, manchete, foto carregada, avisos do app e texto vazando.
//   node test/deeplink-check.mjs <arquivo-com-link-ou-link> [pasta-saida] [base-do-app-para-trocar]
//   ex.: node test/deeplink-check.mjs test/resultados/stdio/link-glp1.txt test/resultados/app http://127.0.0.1:8090/
import puppeteer from 'puppeteer-core';
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { findChrome } from '../src/render-node.js';

const arg = process.argv[2]; const out = process.argv[3] || 'test/resultados/app'; const base = process.argv[4];
let link = existsSync(arg) ? readFileSync(arg, 'utf8').trim() : arg;
if (base) link = link.replace(/^https?:\/\/[^#?]*/, base);
mkdirSync(out, { recursive: true });
const b = await puppeteer.launch({ executablePath: findChrome(), headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await b.newPage();
const errs = []; page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
await page.setViewport({ width: 430, height: 932, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await page.goto(link, { waitUntil: 'networkidle2', timeout: 60000 });
await new Promise((r) => setTimeout(r, 3500));
await page.screenshot({ path: path.join(out, 'tela-1.png') });
const type = (link.match(/#(\w+)/) || [])[1];
const report = { link: link.slice(0, 120) + '…', type, errors: errs, slides: [] };
if (type === 'texto') {
  report.slides.push(await page.evaluate(() => ({ visivel: !document.querySelector('#cv').closest('[hidden]'), w: document.querySelector('#cv').width, h: document.querySelector('#cv').height })));
} else {
  const n = await page.evaluate(() => { const t = document.querySelector('#gPos').textContent; return parseInt(t.split('/')[1] || '1', 10) || 1; });
  for (let i = 0; i < n; i++) {
    const s = await page.evaluate(() => {
      const cv = document.querySelector('#gcv');
      const W = cv.width, H = cv.height, footY = H - Math.round(H * 0.066), bottom = footY - Math.round(H * 0.05), M = Math.round(W * 0.068);
      const ctx = cv.getContext('2d'); const d = ctx.getImageData(M, bottom + 6, W - 2 * M, footY - 8 - bottom - 6).data, bg = ctx.getImageData(4, bottom + 6, 1, 1).data;
      let k = 0; for (let j = 0; j < d.length; j += 16) if (Math.abs(d[j] - bg[0]) + Math.abs(d[j + 1] - bg[1]) + Math.abs(d[j + 2] - bg[2]) > 90) k++;
      const c = document.createElement('canvas'); c.width = 540; c.height = Math.round(H * 540 / W); c.getContext('2d').drawImage(cv, 0, 0, c.width, c.height);
      return { pos: document.querySelector('#gPos').textContent, aviso: document.querySelector('#gWarn').textContent, vaza: k / (d.length / 16), w: W, h: H, img: c.toDataURL('image/jpeg', 0.86).split(',')[1],
        headline: (document.querySelector('#gHead') || {}).value || '', foto: !document.querySelector('#gNoImg') || !document.querySelector('#gNoImg').hidden };
    });
    writeFileSync(path.join(out, `lamina-${String(i + 1).padStart(2, '0')}.jpg`), Buffer.from(s.img, 'base64'));
    delete s.img; report.slides.push(s);
    if (i < n - 1) { await page.click('#gNext'); await new Promise((r) => setTimeout(r, 700)); }
  }
}
report.hint = await page.evaluate(() => { const h = document.querySelector('#gHint'); return h ? h.textContent.trim().slice(0, 200) : ''; });
writeFileSync(path.join(out, 'relatorio.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
await b.close();
