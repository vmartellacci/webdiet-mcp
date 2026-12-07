// Teste "golden": a arte do motor tem de ser IGUAL, pixel a pixel, à que o próprio app gera quando
// uma pessoa abre o mesmo link no navegador e toca em "Exportar PNG" (VivioMed destravado pela tela de senha).
// Referência: um Chrome separado, SEM nenhuma interceptação, no site publicado de verdade.
//   node test/golden.mjs                 (motor em processo — não precisa do serviço rodando)
//   node test/golden.mjs --servico       (usa o motor que já está rodando, pelo painel local)
//   node test/golden.mjs --so cartao     (só os casos cujo nome contém "cartao")
//   node test/golden.mjs --saida <pasta> (onde salvar as artes e o relatório; padrão <estado>\testes\golden-<data>)
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { encodeSpec, themeOf } from '../src/renderer.js';
import { casosDo, arg, engine, localRender, serviceUp, stamp } from './comum.mjs';

const { cfg, secrets, renderer } = await engine();
const CASOS = casosDo(cfg);
const useService = !!arg('servico', false);
if (useService && !(await serviceUp(cfg))) { console.error('o motor não está rodando (painel local não respondeu)'); process.exit(2); }
const only = arg('so', null);
const out = path.resolve(String(arg('saida', path.join(cfg.stateDir, 'testes', 'golden-' + stamp()))));
fs.mkdirSync(out, { recursive: true });

const refBrowser = await chromium.launch(Object.assign({ headless: true, args: process.platform === 'linux' ? ['--no-sandbox'] : [] }, cfg.browserPath ? { executablePath: cfg.browserPath } : { channel: cfg.browserChannel }));
const PROTECTED = new Set(['viviomed']);

/** O caminho de uma pessoa: abre o link, digita a senha se pedir, toca em Exportar e pega os PNGs do app. */
async function reference(caso) {
  const ctx = await refBrowser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 1, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
  const page = await ctx.newPage(); const dialogs = [], errors = [];
  page.on('dialog', (d) => { dialogs.push(d.message()); d.dismiss().catch(() => {}); });
  page.on('pageerror', (e) => errors.push(String(e.message || e)));
  try {
    await page.goto(cfg.appUrl + '#' + caso.type + '?spec=' + encodeSpec(caso.spec), { waitUntil: 'load', timeout: 45000 });
    if (PROTECTED.has(themeOf(caso.type, caso.spec))) {
      if (!secrets.viviomedSenha) throw new Error('sem a senha do VivioMed para destravar a referência');
      await page.waitForSelector('#vaultPw', { timeout: 20000 });
      await page.fill('#vaultPw', secrets.viviomedSenha); await page.click('#vaultGo');
      await page.waitForSelector('#vaultBox', { state: 'detached', timeout: 30000 });
    }
    await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(1500); // o tempo de uma pessoa olhar a prévia antes de exportar
    const isText = caso.type === 'texto';
    await page.click(isText ? '#bPng' : '#gExport');
    const sel = isText ? '#pv img' : '#gGal img';
    await page.waitForFunction((s) => document.querySelectorAll(s).length > 0, sel, { timeout: 30000 });
    const pngs = await page.evaluate(async (s) => {
      const imgs = [...document.querySelectorAll(s)]; const outp = [];
      for (const im of imgs) { const b = await (await fetch(im.src)).blob(); outp.push(await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(String(fr.result).split(',')[1]); fr.readAsDataURL(b); })); }
      return outp;
    }, sel);
    return { pngs: pngs.map((b) => Buffer.from(b, 'base64')), dialogs, errors, page, ctx };
  } catch (e) { await ctx.close().catch(() => {}); throw e; }
}

/** Compara dois PNGs pixel a pixel dentro de um navegador (sem dependências) e também o JPEG 0,92 do botão Publicar. */
async function compare(page, refPng, engPng, engJpg) {
  return page.evaluate(async ({ a, b, j }) => {
    const bmp = async (b64, mime) => createImageBitmap(await (await fetch('data:' + mime + ';base64,' + b64)).blob());
    const px = (bm) => { const c = new OffscreenCanvas(bm.width, bm.height); const g = c.getContext('2d'); g.drawImage(bm, 0, 0); return { c, d: g.getImageData(0, 0, bm.width, bm.height).data, w: bm.width, h: bm.height }; };
    const A = px(await bmp(a, 'image/png')), B = px(await bmp(b, 'image/png'));
    if (A.w !== B.w || A.h !== B.h) return { size: false, wa: A.w, ha: A.h, wb: B.w, hb: B.h };
    let diff = 0, max = 0; const dc = new OffscreenCanvas(A.w, A.h), dg = dc.getContext('2d'), di = dg.createImageData(A.w, A.h);
    for (let i = 0; i < A.d.length; i += 4) {
      const m = Math.max(Math.abs(A.d[i] - B.d[i]), Math.abs(A.d[i + 1] - B.d[i + 1]), Math.abs(A.d[i + 2] - B.d[i + 2]), Math.abs(A.d[i + 3] - B.d[i + 3]));
      if (m) { diff++; if (m > max) max = m; di.data[i] = 255; di.data[i + 3] = 255; } else { di.data[i] = di.data[i + 1] = di.data[i + 2] = A.d[i] * 0.15 + 200; di.data[i + 3] = 255; }
    }
    let diffPng = null; if (diff) { dg.putImageData(di, 0, 0); const bl = await dc.convertToBlob({ type: 'image/png' }); diffPng = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(String(fr.result).split(',')[1]); fr.readAsDataURL(bl); }); }
    // JPEG: o app (botão Publicar) codifica o MESMO canvas com toBlob('image/jpeg', 0.92)
    const refJ = await A.c.convertToBlob({ type: 'image/jpeg', quality: 0.92 }); const refJb = new Uint8Array(await refJ.arrayBuffer());
    const engJb = Uint8Array.from(atob(j), (ch) => ch.charCodeAt(0));
    let jpegSame = refJb.length === engJb.length; if (jpegSame) for (let i = 0; i < refJb.length; i++) if (refJb[i] !== engJb[i]) { jpegSame = false; break; }
    let psnr = null; if (!jpegSame) { const J = px(await bmp(j, 'image/jpeg')), R = px(await createImageBitmap(refJ)); let se = 0; for (let i = 0; i < J.d.length; i += 4) for (let k = 0; k < 3; k++) se += (J.d[i + k] - R.d[i + k]) ** 2; const mse = se / (J.w * J.h * 3); psnr = mse ? 10 * Math.log10(255 * 255 / mse) : Infinity; }
    return { size: true, w: A.w, h: A.h, pixels: A.w * A.h, diff, max, diffPng, jpegSame, jpegBytes: engJb.length, psnr };
  }, { a: refPng.toString('base64'), b: engPng.toString('base64'), j: engJpg.toString('base64') });
}

const rows = []; let fail = 0, controlDone = false;
for (const caso of CASOS) {
  if (only && !caso.nome.includes(only)) continue;
  const t0 = Date.now();
  try {
    const job = { type: caso.type, spec: caso.spec, formats: ['png', 'jpg'], maxPreviews: 0 };
    const eng = useService ? await localRender(cfg, job) : await renderer.render(job);
    const tEng = Date.now() - t0;
    const ref = await reference(caso);
    if (ref.pngs.length !== eng.slides.length) throw new Error(`quantidade de artes diferente: app ${ref.pngs.length}, motor ${eng.slides.length}`);
    for (let i = 0; i < ref.pngs.length; i++) {
      const s = eng.slides[i]; const c = await compare(ref.page, ref.pngs[i], s.png, s.jpg);
      const name = `${caso.nome}-${String(i + 1).padStart(2, '0')}`;
      fs.writeFileSync(path.join(out, name + '.jpg'), s.jpg);
      if (c.diffPng) { fs.writeFileSync(path.join(out, name + '.diferenca.png'), Buffer.from(c.diffPng, 'base64')); fs.writeFileSync(path.join(out, name + '.app.png'), ref.pngs[i]); fs.writeFileSync(path.join(out, name + '.motor.png'), s.png); }
      const ok = c.size && c.diff === 0;
      if (!ok) fail++;
      rows.push({ caso: caso.nome, arte: i + 1, ok, tamanho: c.size ? `${c.w}×${c.h}` : `app ${c.wa}×${c.ha} ≠ motor ${c.wb}×${c.hb}`, pixels_diferentes: c.diff ?? null, maior_diferenca: c.max ?? null, jpeg_identico: c.jpegSame ?? null, jpeg_psnr: c.psnr == null ? null : (c.psnr === Infinity ? 'inf' : +c.psnr.toFixed(1)), jpeg_kb: c.jpegBytes ? Math.round(c.jpegBytes / 1024) : null, motor_ms: i === 0 ? tEng : null, avisos: [...(eng.avisos || []), ...ref.dialogs.map((d) => 'diálogo no app: ' + d), ...ref.errors.map((e) => 'erro no app: ' + e)] });
      console.log(`${ok ? 'OK   ' : 'FALHA'} ${name}  ${c.size ? c.w + '×' + c.h : 'tamanho diferente'}  pixels diferentes: ${c.diff ?? '-'}  JPEG idêntico: ${c.jpegSame ? 'sim' : 'não (PSNR ' + (c.psnr === Infinity ? '∞' : c.psnr && c.psnr.toFixed(1)) + ' dB)'}`);
    }
    if (!controlDone && eng.slides.length > 1) { // controle negativo: a comparação PRECISA acusar artes diferentes
      const c = await compare(ref.page, ref.pngs[0], eng.slides[1].png, eng.slides[1].jpg); controlDone = true;
      const ok = c.size && c.diff > 0; if (!ok) fail++;
      console.log(`${ok ? 'OK   ' : 'FALHA'} controle negativo: arte 1 do app × arte 2 do motor → ${c.diff} pixels diferentes (tem de ser > 0)`);
      rows.push({ caso: 'controle-negativo', ok, pixels_diferentes: c.diff });
    }
    await ref.ctx.close().catch(() => {});
  } catch (e) { fail++; rows.push({ caso: caso.nome, ok: false, erro: e.message }); console.log(`FALHA ${caso.nome}: ${e.message}`); }
}
const rel = { quando: new Date().toISOString(), motor: useService ? 'serviço (painel local)' : 'em processo', app: renderer.info().app, navegador: renderer.info().navegador, casos: rows };
fs.writeFileSync(path.join(out, 'relatorio.json'), JSON.stringify(rel, null, 1));
const artes = rows.filter((r) => r.caso !== "controle-negativo"); console.log(`\n${artes.filter((r) => r.ok).length}/${artes.length} artes idênticas ao app · relatório: ${path.join(out, 'relatorio.json')}`);
await refBrowser.close(); await renderer.close(); process.exit(fail ? 1 : 0);
