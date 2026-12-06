// Prévia em imagem no servidor: Chromium sem tela (puppeteer-core) + o mesmo gerador.js do app.
// Precisa de um Chrome/Chromium instalado (CHROME_PATH). Não roda no Cloudflare Worker.
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { buildLink, DEFAULT_APP_URL } from './link.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const RENDER_HTML = path.join(HERE, '..', 'vendor', 'render.html');
const CANDIDATES = [process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'];

export function findChrome() { return CANDIDATES.find((p) => p && existsSync(p)) || null; }

let browserP = null;
async function browser() {
  if (browserP) { const b = await browserP; if (b.connected) return b; }
  const exe = findChrome();
  if (!exe) throw new Error('Chrome/Chromium não encontrado (defina CHROME_PATH)');
  const puppeteer = (await import('puppeteer-core')).default;
  browserP = puppeteer.launch({ executablePath: exe, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none'] });
  return browserP;
}
export async function closeRenderer() { if (browserP) { try { (await browserP).close(); } catch (e) {} browserP = null; } }

async function photoDataUrl(url) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 30000);
  try {
    const r = await fetch(url, { headers: { 'User-Agent': 'webdiet-mcp/1.0 (render preview)' }, signal: ctl.signal });
    if (!r.ok) throw new Error(`foto HTTP ${r.status}`);
    const mime = (r.headers.get('content-type') || 'image/jpeg').split(';')[0];
    if (!/^image\//.test(mime)) throw new Error('fotoUrl não é imagem (' + mime + ')');
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > 15e6) throw new Error('foto grande demais (> 15 MB)');
    return `data:${mime};base64,${buf.toString('base64')}`;
  } finally { clearTimeout(t); }
}

/** Devolve [{ mime, data(base64), width, height, info }] */
export function makeRenderer({ appUrl = DEFAULT_APP_URL, timeoutMs = 60000 } = {}) {
  return async function render(type, spec, { format, imageType = 'jpeg', maxWidth = 540, checkFit = true } = {}) {
    const b = await browser();
    const page = await b.newPage();
    const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
    page.setDefaultTimeout(timeoutMs);
    const mime = imageType === 'png' ? 'image/png' : 'image/jpeg';
    try {
      if (type === 'texto') {
        // Texto no Traço vive no index.html do app: abre o deep link e captura o canvas.
        const s = Object.assign({}, spec, format ? { format } : {});
        await page.setViewport({ width: 430, height: 900, deviceScaleFactor: 1 });
        await page.goto(buildLink('texto', s, appUrl), { waitUntil: 'networkidle2' });
        await page.waitForSelector('#cv');
        await new Promise((r) => setTimeout(r, 2500));
        const out = await page.evaluate(async (mime, maxW) => {
          if (document.fonts) await document.fonts.ready;
          const cv = document.querySelector('#cv');
          const k = Math.min(1, maxW / cv.width), c = document.createElement('canvas');
          c.width = Math.round(cv.width * k); c.height = Math.round(cv.height * k);
          c.getContext('2d').drawImage(cv, 0, 0, c.width, c.height);
          return [{ data: c.toDataURL(mime, 0.88).split(',')[1], width: cv.width, height: cv.height, info: { tipo: 'texto' } }];
        }, mime, maxWidth);
        return out.map((o) => ({ mime, ...o }));
      }
      const s = Object.assign({}, spec, format && format !== 'square' ? { formato: format } : {});
      const foto = s.foto ? (/^data:/.test(s.foto) ? s.foto : await photoDataUrl(s.foto)) : null;
      await page.goto(pathToFileURL(RENDER_HTML).href, { waitUntil: 'networkidle2' });
      await page.waitForFunction('window.WD && window.WD.renderAll');
      const out = await page.evaluate(async (spec, foto, mime, maxW, checkFit) => {
        const img = foto ? await WD.loadImage(foto) : null;
        const res = await WD.renderAll(spec, img);
        const fonts = document.fonts.check('700 40px "Fraunces"');
        // vazamento: no miolo, a faixa entre o fim da área útil e a régua do rodapé deve ficar só com a cor do papel
        const overflow = (cv, tipo) => {
          if (tipo === 'capa' || tipo === 'fonte') return false;
          const W = cv.width, H = cv.height, footY = H - Math.round(H * 0.066), bottom = footY - Math.round(H * 0.05), M = Math.round(W * 0.068);
          const y0 = bottom + 6, y1 = footY - 8; if (y1 <= y0) return false;
          const d = cv.getContext('2d').getImageData(M, y0, W - 2 * M, y1 - y0).data, bg = cv.getContext('2d').getImageData(4, y0, 1, 1).data;
          let n = 0; for (let i = 0; i < d.length; i += 16) if (Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]) > 90) n++;
          return n / (d.length / 16) > 0.003;
        };
        return res.map((o) => {
          if (checkFit && overflow(o.canvas, o.info && o.info.tipo)) o.info.overflow = true;
          const k = Math.min(1, maxW / o.canvas.width), c = document.createElement('canvas');
          c.width = Math.round(o.canvas.width * k); c.height = Math.round(o.canvas.height * k);
          c.getContext('2d').drawImage(o.canvas, 0, 0, c.width, c.height);
          return { data: c.toDataURL(mime, 0.88).split(',')[1], width: o.canvas.width, height: o.canvas.height, info: Object.assign({ fontes: fonts }, o.info) };
        });
      }, s, foto, mime, maxWidth, checkFit);
      if (!out.length) throw new Error('nada renderizado' + (errs.length ? ': ' + errs.join('; ') : ''));
      return out.map((o) => ({ mime, ...o }));
    } finally { await page.close().catch(() => {}); }
  };
}
