// Reels do motor VivioMed: quadros desenhados no Chrome do motor (pagina/reels.js + marca privada) e codificados
// em MP4 H.264 1080×1920 30 fps pelo ffmpeg que mora na pasta do motor (sem administrador).
// - A página do Reels não acessa a internet: só https://motor.local (código, marca e fotos que o próprio motor baixou).
// - Fotos: só https público (nada de localhost/rede interna), até 25 MB, tipo image/*; cache em disco.
// - Cancelável: o prazo da fila fecha a página e mata o ffmpeg.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { log } from './log.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PAGE_JS = path.resolve(HERE, '..', 'pagina', 'reels.js'), PAGE_ESCALA = path.resolve(HERE, '..', 'pagina', 'escala.js'), PAGE_LIMA = path.resolve(HERE, '..', 'pagina', 'lima.js');
const ORIGIN = 'https://motor.local';
const PAGE_HTML = '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>reels</title><body style="margin:0;background:#000"><canvas id="c"></canvas><script src="/escala.js"></script><script src="/lima.js"></script><script src="/reels.js"></script></body></html>';
export const REELS = { width: 1080, height: 1920, fps: 30 };

/** URL de foto aceitável: https, host público (barra SSRF para a rede da casa/PC). */
export function fotoUrlOk(u) {
  let url; try { url = new URL(String(u)); } catch (e) { return false; }
  if (url.protocol !== 'https:' || url.username || url.password) return false;
  const h = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal') || h.endsWith('.lan') || h.endsWith('.home')) return false;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) { const [a, b] = h.split('.').map(Number); if (a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224) return false; }
  if (h.includes(':')) return false; // IPv6 literal: não precisamos e evita fe80::/fc00::/::1
  return true;
}

export function findFfmpeg(cfg) {
  const exe = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  const cands = [cfg.ffmpegPath, process.env.MOTOR_FFMPEG, path.join(cfg.stateDir, 'ffmpeg', exe)].filter(Boolean);
  for (const c of cands) if (fs.existsSync(c)) return c;
  if (process.platform !== 'win32') { const r = spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' }); if (r.status === 0) return 'ffmpeg'; }
  return null;
}
export function ffmpegVersion(bin) { try { const r = spawnSync(bin, ['-hide_banner', '-version'], { encoding: 'utf8', timeout: 10000, windowsHide: true }); return r.status === 0 ? String(r.stdout).split('\n')[0].trim() : null; } catch (e) { return null; } }

export class ReelsRenderer {
  constructor(cfg, renderer, marca, fundos) {
    this.cfg = cfg; this.renderer = renderer; this.marca = marca; this.fundos = fundos || null; // fundos: biblioteca de texturas (opcional)
    this.ffmpeg = marca && marca.ok ? findFfmpeg(cfg) : null;
    this.ffmpegVersao = this.ffmpeg ? ffmpegVersion(this.ffmpeg) : null;
    this.fotoDir = path.join(cfg.stateDir, 'cache', 'fotos'); fs.mkdirSync(this.fotoDir, { recursive: true });
    this.tmpDir = path.join(cfg.stateDir, 'cache', 'reels-tmp'); fs.mkdirSync(this.tmpDir, { recursive: true });
    for (const f of fs.readdirSync(this.tmpDir)) fs.rmSync(path.join(this.tmpDir, f), { force: true }); // sobras de uma queda
  }
  disponivel() { return !!(this.marca && this.marca.ok && this.ffmpeg && this.ffmpegVersao); }
  motivo() { if (!this.marca || !this.marca.ok) return (this.marca && this.marca.motivo) || 'sem marca'; if (!this.ffmpeg) return 'ffmpeg não encontrado (rode scripts\\baixar-ffmpeg.ps1)'; if (!this.ffmpegVersao) return 'ffmpeg não roda'; return null; }
  info() { return { disponivel: this.disponivel(), motivo: this.motivo(), ffmpeg: this.ffmpegVersao }; }

  async _foto(url) {
    if (!fotoUrlOk(url)) throw new Error('foto recusada (use uma URL https pública)');
    const key = crypto.createHash('sha256').update(url).digest('hex'), f = path.join(this.fotoDir, key + '.bin'), m = f.replace(/\.bin$/, '.json');
    try { const meta = JSON.parse(fs.readFileSync(m, 'utf8')); const body = fs.readFileSync(f); const now = new Date(); fs.utimes(f, now, now, () => {}); return { body, contentType: meta.ct }; } catch (e) { /* baixa */ }
    const r = await fetch(url, { headers: { 'User-Agent': 'motor-webdiet-reels/1.0 (+https://vmartellacci.github.io/texto-no-traco/)' }, redirect: 'follow', signal: AbortSignal.timeout(25000) });
    if (!fotoUrlOk(r.url || url)) throw new Error('foto redirecionou para endereço não permitido');
    if (!r.ok) throw new Error('foto: HTTP ' + r.status);
    const ct = String(r.headers.get('content-type') || '').split(';')[0].trim();
    if (!/^image\/(jpeg|png|webp|gif|avif)$/.test(ct)) throw new Error('foto: tipo não aceito (' + ct + ')');
    const body = Buffer.from(await r.arrayBuffer()); if (body.length > 25e6) throw new Error('foto grande demais');
    try { fs.writeFileSync(f, body); fs.writeFileSync(m, JSON.stringify({ url: url.slice(0, 500), ct, at: Date.now() })); this._prune(); } catch (e) {}
    return { body, contentType: ct };
  }
  _prune() {
    try { const all = fs.readdirSync(this.fotoDir).filter((x) => x.endsWith('.bin')).map((x) => { const p = path.join(this.fotoDir, x), st = fs.statSync(p); return { p, t: st.mtimeMs, b: st.size }; });
      let tot = all.reduce((a, x) => a + x.b, 0), cap = (this.cfg.photoCacheMB || 400) * 1048576 / 2; if (tot <= cap) return; all.sort((a, b) => a.t - b.t);
      for (const x of all) { if (tot <= cap * 0.8) break; fs.rmSync(x.p, { force: true }); fs.rmSync(x.p.replace(/\.bin$/, '.json'), { force: true }); tot -= x.b; } } catch (e) {}
  }

  /** job: { spec (já validado), previewWidth, maxPreviews, frames: [segundos] } */
  async render(job, signal) {
    if (!this.disponivel()) throw Object.assign(new Error('Reels indisponível neste motor: ' + this.motivo()), { code: 'reels' });
    const t0 = Date.now(), tempos = {}; let spec = job.spec; const avisosFundo = []; let fundoArq = [];
    if (spec.fundo !== undefined || (spec.cenas || []).some((c) => c.fundo !== undefined)) { // fundo de textura (opt-in): escolhe na biblioteca pré-gerada, véu de leitura por cena
      if (this.fundos) { const r = this.fundos.paraReels(spec); spec = r.spec; avisosFundo.push(...r.avisos); fundoArq = r.arquivos; }
      else { spec = { ...spec, cenas: spec.cenas.map((c) => { const o = { ...c }; delete o.fundo; return o; }) }; delete spec.fundo; avisosFundo.push('fundo pedido, mas este motor não tem biblioteca de fundos; o Reels saiu liso'); }
    }
    const b = await this.renderer.ensureBrowser();
    const ctx = await b.newContext({ viewport: { width: 400, height: 400 }, deviceScaleFactor: 1, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', serviceWorkers: 'block', acceptDownloads: false });
    let ff = null, out = null; const kill = () => { ctx.close().catch(() => {}); if (ff) try { ff.kill('SIGKILL'); } catch (e) {} };
    if (signal) { if (signal.aborted) kill(); signal.addEventListener('abort', kill, { once: true }); }
    try {
      const fotos = (spec.cenas || []).map((c) => c.foto || null);
      await ctx.route('**/*', async (route) => {
        const u = new URL(route.request().url());
        if (u.origin !== ORIGIN) return route.abort('blockedbyclient');
        if (u.pathname === '/' ) return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: PAGE_HTML });
        if (u.pathname === '/reels.js') return route.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', body: fs.readFileSync(PAGE_JS) });
        if (u.pathname === '/escala.js') return route.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', body: fs.readFileSync(PAGE_ESCALA) });
        if (u.pathname === '/lima.js') return route.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', body: fs.readFileSync(PAGE_LIMA) });
        let m = u.pathname.match(/^\/marca\/([\w.-]+)$/);
        if (m) { const f = this.marca.serve(m[1]); return f ? route.fulfill({ status: 200, contentType: f.contentType, body: f.body }) : route.fulfill({ status: 404, body: '' }); }
        m = u.pathname.match(/^\/foto\/(\d{1,2})$/);
        if (m && fotos[+m[1]]) { try { const f = await this._foto(fotos[+m[1]]); return route.fulfill({ status: 200, contentType: f.contentType, body: f.body }); } catch (e) { log.warn('reels: foto falhou', { erro: e.message }); return route.fulfill({ status: 502, body: '' }); } }
        m = u.pathname.match(/^\/fundo\/(\d{1,2})$/); // fundo de textura da cena n (só da biblioteca; a página não escolhe arquivo)
        if (m && fundoArq[+m[1]] && this.fundos) { const f = this.fundos.ler(fundoArq[+m[1]].id); return f ? route.fulfill({ status: 200, contentType: f.contentType, body: f.body }) : route.fulfill({ status: 404, body: '' }); }
        return route.fulfill({ status: 404, body: '' });
      });
      const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(String(e && e.message || e)));
      await page.goto(ORIGIN + '/', { waitUntil: 'load', timeout: 20000 });
      await page.waitForFunction(() => window.MotorReels, null, { timeout: 10000 });
      const t1 = Date.now();
      const plan = await page.evaluate((s) => window.MotorReels.preparar(s), spec);
      tempos.preparar = Date.now() - t1;
      const tmp = path.join(this.tmpDir, crypto.randomUUID() + '.mp4');
      const args = ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'image2pipe', '-framerate', String(REELS.fps), '-c:v', 'mjpeg', '-i', 'pipe:0',
        '-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000', '-map', '0:v:0', '-map', '1:a:0', '-shortest',
        '-vf', 'scale=in_range=pc:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709:flags=bicubic+accurate_rnd+full_chroma_int,format=yuv420p', '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
        '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-level:v', '4.1', '-r', String(REELS.fps), '-g', String(REELS.fps * 2), '-threads', '4',
        '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', '-map_metadata', '-1', '-fflags', '+bitexact', '-flags:v', '+bitexact', '-flags:a', '+bitexact', tmp];
      ff = spawn(this.ffmpeg, args, { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true });
      let ferr = ''; ff.stderr.on('data', (d) => { ferr = (ferr + d).slice(-2000); });
      const done = new Promise((res, rej) => { ff.on('error', rej); ff.on('close', (code) => (code === 0 ? res() : rej(new Error('ffmpeg saiu com código ' + code + (ferr ? ': ' + ferr.trim().split('\n').pop() : ''))))); });
      done.catch(() => {});
      let stdinErr = null; ff.stdin.on('error', (e) => { stdinErr = e; });
      const write = (buf) => { if (stdinErr) throw new Error('ffmpeg parou de receber quadros: ' + stdinErr.message); return ff.stdin.write(buf) ? null : Promise.race([new Promise((r) => ff.stdin.once('drain', r)), done]); };
      const t2 = Date.now(), N = plan.quadros, B = 15, q = 0.94;
      let next = page.evaluate(([i, n, qq]) => window.MotorReels.lote(i, n, qq), [0, B, q]);
      for (let i = 0; i < N; i += B) {
        const cur = await next;
        if (i + B < N) next = page.evaluate(([a, n, qq]) => window.MotorReels.lote(a, n, qq), [i + B, B, q]);
        for (const b64 of cur) { const w = write(Buffer.from(b64, 'base64')); if (w) await w; }
      }
      ff.stdin.end();
      tempos.quadros = Date.now() - t2;
      await done; tempos.codificar_ate = Date.now() - t2;
      const mp4 = fs.readFileSync(tmp); fs.rmSync(tmp, { force: true });
      // capa do Reels (JPEG 0,92, mesmo padrão das artes): a 1ª cena já montada
      const c0 = plan.cenas[0], posterAt = Math.round(Math.min(c0.ini + 1.6, Math.max(c0.ini, c0.fim - 0.7)) * REELS.fps);
      const poster = Buffer.from((await page.evaluate(([i, qq]) => window.MotorReels.lote(i, 1, qq), [posterAt, 0.92]))[0], 'base64');
      const slides = [{ n: 1, width: REELS.width, height: REELS.height, mp4, jpg: poster,
        info: { tipo: 'reels', duracao_s: +plan.duracao.toFixed(2), fps: plan.fps, quadros: plan.quadros, cenas: plan.cenas.length, video: 'MP4 H.264 1080×1920 30 fps', capa: 'JPEG (quadro ' + posterAt + ')', blocos: plan.cenas.map((c) => c.bloco) } }];
      const maxP = job.maxPreviews ?? this.cfg.maxPreviews, pw = job.previewWidth ?? this.cfg.previewWidth;
      if (maxP > 0) slides[0].preview = Buffer.from(await page.evaluate(([i, w]) => window.MotorReels.previa(i, w, 0.85), [posterAt, Math.min(pw, 540)]), 'base64');
      for (const [k, sec] of (job.frames || []).entries()) {
        const i = Math.max(0, Math.min(N - 1, Math.round(sec * REELS.fps)));
        slides.push({ n: k + 2, width: REELS.width, height: REELS.height, jpg: Buffer.from((await page.evaluate(([a, qq]) => window.MotorReels.lote(a, 1, qq), [i, 0.92]))[0], 'base64'), info: { tipo: 'quadro', t: sec, quadro: i } });
      }
      const temFundo = fundoArq.some(Boolean);
      if (temFundo) { // Lima da arte pronta (poster + quadros de conferência): regra da marca, abaixo de 10%
        slides[0].info.fundos = plan.cenas.map((c, i) => (fundoArq[i] ? { id: fundoArq[i].id, veu: fundoArq[i].veu, contraste: fundoArq[i].contraste } : null));
        const pcs = await page.evaluate((is) => is.map((i) => window.MotorReels.limaPct(i)), [posterAt, ...(job.frames || []).map((sec) => Math.max(0, Math.min(N - 1, Math.round(sec * REELS.fps))))]);
        slides[0].info.lima_pct = +Math.max(...pcs).toFixed(3);
        if (slides[0].info.lima_pct > 10) avisosFundo.push('Lima acima de 10% num quadro do Reels (' + slides[0].info.lima_pct + '%)');
      }
      const avisos = avisosFundo.concat(await page.evaluate(() => window.MotorReels.avisos())).concat(errors.length ? ['erro de script na página do Reels: ' + errors[0]] : []);
      tempos.total = Date.now() - t0;
      out = { slides, tema: 'viviomed', modo: 'reels', app: { versao: 'reels', motor: 'pagina/reels.js', ffmpeg: this.ffmpegVersao }, avisos: [...new Set(avisos)], tempos };
      return out;
    } catch (e) {
      if (signal && signal.aborted) throw Object.assign(new Error('prazo estourado'), { code: 'prazo' });
      throw e;
    } finally {
      if (signal) signal.removeEventListener('abort', kill);
      if (ff && ff.exitCode == null) try { ff.kill('SIGKILL'); } catch (e) {}
      ctx.close().catch(() => {});
    }
  }
}
