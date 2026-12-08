// O coração do motor: um Chrome sem tela, sempre aquecido, que abre o post pelo MESMO caminho do link
// do app e exporta pelo MESMO caminho dos botões Exportar (PNG) e Publicar (JPEG 0,92).
// - Cada pedido usa um contexto novo e isolado (nada vaza de um post para o outro), tirado de um
//   estoque de páginas já carregadas (rápido) e descartado no fim.
// - Tema protegido (VivioMed): a chave é derivada aqui da senha, igual ao app (PBKDF2-SHA256, mesmas
//   voltas e sal do pacote), e entra só na memória do contexto daquele pedido. A senha nunca vai ao log.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { log } from './log.js';

const LIMA_JS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'pagina', 'lima.js');
export const FUNDO_ORIGEM = 'https://motor.local';
const VAULT_KEY = 'tnt.vk.v1';
const LOCKABLE = new Set(['viviomed']);
const TYPES = new Set(['carrossel', 'cartao', 'texto']);

export function encodeSpec(spec) { return Buffer.from(JSON.stringify(spec), 'utf8').toString('base64url'); }
export function themeOf(type, spec) { return String((type === 'texto' ? (spec.theme || spec.tema) : (spec.tema || spec.theme)) || '').toLowerCase(); }

export class Renderer {
  constructor(cfg, appCache, netCache, secrets, fundos) {
    this.cfg = cfg; this.app = appCache; this.net = netCache; this.secrets = secrets; this.fundos = fundos || null; // biblioteca de fundos de textura (opcional)
    this.browser = null; this.launching = null; this.pools = { aberto: [], protegido: [] };
    this.snap = null; this.vaultKeyB64 = null; this.filling = { aberto: false, protegido: false };
    this.stats = { pedidos: 0, ok: 0, falhas: 0, ms: [] };
    this.closed = false;
  }
  info() {
    return { navegador: this.browser ? this.browser.version() : null, app: this.snap ? { versao: this.snap.meta.appVersion, copia: this.snap.version, commit: this.snap.meta.commit, api: this.snap.meta.engineApi } : null,
      temaProtegido: !!this.vaultKeyB64, motor: this.cfg.engineId, temas: this.cfg.engine.temas || ['todos menos ' + this.cfg.engine.recusa.join('/')], estoque: { aberto: this.pools.aberto.length, protegido: this.pools.protegido.length } };
  }
  /** Troca a cópia do app em uso (páginas antigas são descartadas). */
  async useSnapshot(snap) {
    if (!snap || !snap.meta.engineApi) throw new Error('esta versão do app não tem o gancho do motor (TNTEngine)');
    this.snap = snap;
    this.vaultKeyB64 = this._deriveVaultKey(snap);
    for (const k of Object.keys(this.pools)) { const old = this.pools[k]; this.pools[k] = []; old.forEach((w) => w.ctx.close().catch(() => {})); }
    this.refill();
  }
  _deriveVaultKey(snap) {
    if (!this.cfg.engine.protegido) return null; // motor pessoal: nunca deriva a chave do tema protegido
    const pw = this.secrets.viviomedSenha; if (!pw) return null;
    const pp = this.app.packParams(snap); if (!pp || pp.kdf !== 'PBKDF2-SHA256') return null;
    return crypto.pbkdf2Sync(Buffer.from(pw, 'utf8'), Buffer.from(pp.salt, 'base64'), pp.it, 32, 'sha256').toString('base64');
  }
  async ensureBrowser() {
    if (this.browser && this.browser.isConnected()) return this.browser;
    if (this.launching) return this.launching;
    this.launching = (async () => {
      const opts = { headless: true, args: [] };
      if (this.cfg.browserPath) opts.executablePath = this.cfg.browserPath; else opts.channel = this.cfg.browserChannel;
      if (process.platform === 'linux') opts.args.push('--no-sandbox');
      let b;
      try { b = await chromium.launch(opts); }
      catch (e) {
        if (!this.cfg.browserPath && this.cfg.browserChannel === 'chrome') { log.warn('Chrome não abriu; tentando o Edge', { erro: e.message }); b = await chromium.launch(Object.assign({}, opts, { channel: 'msedge' })); }
        else throw e;
      }
      b.on('disconnected', () => { if (this.closed) return; log.error('o navegador caiu; vou reabrir'); this.browser = null; this.pools = { aberto: [], protegido: [] }; setTimeout(() => this.ensureBrowser().then(() => this.refill()).catch((err) => log.error('não reabriu o navegador', { erro: err.message })), 1000); });
      this.browser = b; log.info('navegador pronto', { versao: b.version() });
      return b;
    })().finally(() => { this.launching = null; });
    return this.launching;
  }
  async _newWarm(mode) {
    const snap = this.snap, b = await this.ensureBrowser();
    if (!this.modes().includes(mode)) throw new Error('modo ' + mode + ' não existe no motor ' + this.cfg.engineId);
    if (mode === 'protegido' && !this.vaultKeyB64) throw new Error('tema protegido indisponível no motor (falta a senha do VivioMed)');
    const ctx = await b.newContext({ viewport: { width: 430, height: 900 }, deviceScaleFactor: 1, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', serviceWorkers: 'block', acceptDownloads: false });
    const origin = new URL(this.cfg.appUrl).origin;
    if (mode === 'protegido') await ctx.addInitScript(({ k, v, o }) => { try { if (location.origin === o) localStorage.setItem(k, v); } catch (e) {} }, { k: VAULT_KEY, v: this.vaultKeyB64, o: origin });
    // conferência do Lima (página) e aviso ao app de que os fundos de textura do motor existem (só aqui; no navegador comum o app os ignora)
    await ctx.addInitScript({ content: fs.readFileSync(LIMA_JS, 'utf8') + '\n;window.TNTMotor = { fundos: ' + (this.fundos && this.fundos.disponivel() ? 'true' : 'false') + ' };' });
    await ctx.route('**/*', async (route) => {
      const req = route.request(), url = req.url();
      if (url.startsWith(FUNDO_ORIGEM + '/fundo/')) { // fundo de textura da biblioteca local (só ids do indice.json; nunca um caminho)
        const m = /^\/fundo\/([a-z0-9][a-z0-9._-]{2,90})\.(jpg|png)$/.exec(new URL(url).pathname), f = m && this.fundos ? this.fundos.ler(m[1]) : null;
        return f ? route.fulfill({ status: 200, contentType: f.contentType, body: f.body, headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' } }) : route.fulfill({ status: 404, body: '' });
      }
      const own = this.app.serve(snap, url);
      if (own) return route.fulfill({ status: own.status, contentType: own.contentType, body: own.body, headers: { 'Cache-Control': 'no-store' } });
      if (url.startsWith(this.cfg.workerUrl + '/instagram') || url.startsWith(this.cfg.workerUrl + '/mcp')) return route.abort('blockedbyclient'); // o motor nunca publica nem chama o MCP
      if (this.net.wants(req)) return this.net.handle(route);
      return route.continue();
    });
    const page = await ctx.newPage();
    const errors = []; page.on('pageerror', (e) => errors.push(String(e && e.message || e)));
    page.on('dialog', (d) => d.dismiss().catch(() => {})); // nenhuma janela de confirmação pode travar o motor
    await page.goto(this.cfg.appUrl, { waitUntil: 'load', timeout: 30000 });
    await page.waitForFunction(() => window.TNTEngine && window.TNTVault && window.WD && window.TNTShell, null, { timeout: 20000 });
    const unlocked = await page.evaluate(async () => { try { await window.TNTVault.ready(); } catch (e) {} return window.TNTVault.isUnlocked(); });
    if (mode === 'protegido' && !unlocked) { await ctx.close().catch(() => {}); throw new Error('a senha do VivioMed guardada no motor não abre o tema (trocaram a senha?)'); }
    return { ctx, page, errors, mode, version: snap.version, born: Date.now() };
  }
  /** Modos de página deste motor: VivioMed só tem o protegido; o pessoal só o aberto. */
  modes() { return this.cfg.engine.protegido ? ['protegido'] : ['aberto']; }
  /** Recusa cedo o que não é deste motor (antes de abrir qualquer página). */
  checkTheme(type, spec) {
    const tema = themeOf(type, spec), e = this.cfg.engine;
    if (e.temas && !e.temas.includes(tema)) throw Object.assign(new Error(`este é o motor ${this.cfg.engineId}: só desenha o tema ${e.temas.join('/')} (veio "${tema || 'sem tema'}")`), { code: 'tema' });
    if (e.recusa && e.recusa.includes(tema)) throw Object.assign(new Error(`o motor ${this.cfg.engineId} não desenha o tema ${tema}`), { code: 'tema' });
    return tema;
  }
  refill() {
    if (!this.snap || this.closed) return;
    for (const mode of this.modes()) {
      if (mode === 'protegido' && !this.vaultKeyB64) continue;
      if (this.filling[mode]) continue;
      this.filling[mode] = true;
      (async () => {
        try { while (!this.closed && this.pools[mode].length < this.cfg.warmPages) this.pools[mode].push(await this._newWarm(mode)); }
        catch (e) { log.warn('não consegui aquecer página', { modo: mode, erro: e.message }); }
        finally { this.filling[mode] = false; }
      })();
    }
  }
  async _take(mode) {
    while (this.pools[mode].length) {
      const w = this.pools[mode].shift();
      if (w.version === this.snap.version && !w.page.isClosed()) { this.refill(); return w; }
      w.ctx.close().catch(() => {});
    }
    const w = await this._newWarm(mode); this.refill(); return w;
  }
  /**
   * Renderiza um post. job: { type, spec, formats: ['jpg'] | ['jpg','png'], previewWidth, maxPreviews, checkFit }
   * Devolve { slides: [{ n, width, height, info, jpg?, png?, preview? }], tema, tempos }
   */
  async render(job, signal) {
    const t0 = Date.now();
    if (!this.snap) throw Object.assign(new Error('motor ainda sem cópia do app'), { code: 'sem_app' });
    if (!TYPES.has(job.type)) throw Object.assign(new Error('tipo inválido'), { code: 'entrada' });
    if (!job.spec || typeof job.spec !== 'object' || Array.isArray(job.spec)) throw Object.assign(new Error('spec inválido'), { code: 'entrada' });
    const tema = this.checkTheme(job.type, job.spec);
    const mode = LOCKABLE.has(tema) ? 'protegido' : 'aberto';
    if (!this.modes().includes(mode)) throw Object.assign(new Error('modo não disponível neste motor'), { code: 'tema' });
    const w = await this._take(mode);
    const onAbort = () => { w.ctx.close().catch(() => {}); };
    if (signal) { if (signal.aborted) onAbort(); signal.addEventListener('abort', onAbort, { once: true }); }
    const tempos = { pagina: Date.now() - t0 };
    try {
      let spec = job.spec; const avisosFundo = []; let fundoUsado = false;
      if (spec.fundo != null && spec.fundo !== false) { // fundo de textura (opt-in): o motor escolhe na biblioteca e calcula o véu de leitura; sem fundo, nada muda
        if (this.fundos) { const r = this.fundos.paraPost(job.type, spec); spec = r.spec; avisosFundo.push(...r.avisos); fundoUsado = r.usado; }
        else { spec = { ...spec }; delete spec.fundo; avisosFundo.push('fundo pedido, mas este motor não tem biblioteca de fundos; a peça saiu lisa'); }
      }
      const hash = '#' + job.type + '?spec=' + encodeSpec(spec);
      const t1 = Date.now();
      const opened = await w.page.evaluate((h) => window.TNTEngine.open(h), hash);
      tempos.abrir = Date.now() - t1;
      const t2 = Date.now();
      const formats = new Set(job.formats && job.formats.length ? job.formats : ['jpg']);
      const res = await w.page.evaluate(async (o) => {
        const outs = await window.TNTEngine.render();
        const enc = (c, mime, q) => new Promise((res, rej) => c.toBlob((b) => {
          if (!b) return rej(new Error('toBlob'));
          const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.onerror = () => rej(new Error('leitura')); fr.readAsDataURL(b);
        }, mime, q));
        // mesma conferência do render do MCP: texto passando da área útil no miolo do carrossel
        const overflow = (cv, tipo) => {
          if (tipo === 'capa' || tipo === 'fonte' || tipo === 'texto') return false;
          const W = cv.width, H = cv.height, footY = H - Math.round(H * 0.066), bottom = footY - Math.round(H * 0.05), M = Math.round(W * 0.068);
          const y0 = bottom + 6, y1 = footY - 8; if (y1 <= y0) return false;
          const g = cv.getContext('2d'); const d = g.getImageData(M, y0, W - 2 * M, y1 - y0).data, bg = g.getImageData(4, y0, 1, 1).data;
          let n = 0; for (let i = 0; i < d.length; i += 16) if (Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]) > 90) n++;
          return n / (d.length / 16) > 0.003;
        };
        const slides = [];
        for (let i = 0; i < outs.length; i++) {
          const cv = outs[i].canvas, info = Object.assign({}, outs[i].info || {});
          if (o.checkFit && overflow(cv, info.tipo)) info.overflow = true;
          if (o.lima && window.MotorLima) { const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data; info.lima_pct = +window.MotorLima.pct(d, 3).toFixed(3); }
          const s = { n: i + 1, width: cv.width, height: cv.height, info };
          if (o.formats.includes('png')) s.png = await enc(cv, 'image/png');
          if (o.formats.includes('jpg')) s.jpg = await enc(cv, 'image/jpeg', o.q);
          if (i < o.maxPreviews && o.previewWidth) {
            const k = Math.min(1, o.previewWidth / cv.width), c = document.createElement('canvas');
            c.width = Math.round(cv.width * k); c.height = Math.round(cv.height * k);
            const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(cv, 0, 0, c.width, c.height);
            s.preview = await enc(c, 'image/jpeg', 0.82);
          }
          slides.push(s);
        }
        const fontsOk = document.fonts ? [...document.fonts].every((f) => f.status !== 'error') : true;
        return { slides, fontsOk, version: window.TNTEngine.version };
      }, { formats: [...formats], q: this.cfg.jpegQuality, previewWidth: job.previewWidth ?? this.cfg.previewWidth, maxPreviews: job.maxPreviews ?? this.cfg.maxPreviews, checkFit: job.checkFit !== false && mode === 'aberto', lima: !!fundoUsado }); // a régua de vazamento é calibrada no rodapé WebDiet; no VivioMed vale o aviso do próprio desenhador
      tempos.desenhar = Date.now() - t2;
      if (!res.slides.length) throw new Error('nada foi desenhado' + (w.errors.length ? ': ' + w.errors[0] : ''));
      const avisos = [...avisosFundo];
      if (fundoUsado) { // conferência final: Lima da arte pronta e se o fundo realmente entrou
        for (const sl of res.slides) { if (sl.info && sl.info.lima_pct > 10) avisos.push(`lâmina ${sl.n}: Lima em ${sl.info.lima_pct}% da arte (limite 10%)`); if (sl.info && sl.info.fundo_aviso) avisos.push(`lâmina ${sl.n}: ${sl.info.fundo_aviso}`); }
        if (!res.slides.some((sl) => sl.info && sl.info.fundo)) avisos.push('o fundo não foi aplicado em nenhuma lâmina (capa com foto, ou tema da peça sem fundo compatível)');
      }
      if (opened && opened.note && opened.note.photoFailed) avisos.push('a foto do post não carregou (saiu sem foto)');
      if (opened && opened.note && opened.note.warnings && opened.note.warnings.length) avisos.push(...opened.note.warnings.map(String));
      if (!res.fontsOk) avisos.push('alguma fonte não carregou');
      if (w.errors.length) avisos.push('erro de script na página: ' + w.errors[0]);
      tempos.total = Date.now() - t0;
      return { slides: res.slides.map((s) => ({ ...s, jpg: s.jpg ? Buffer.from(s.jpg, 'base64') : undefined, png: s.png ? Buffer.from(s.png, 'base64') : undefined, preview: s.preview ? Buffer.from(s.preview, 'base64') : undefined })),
        tema: tema || (job.type === 'texto' ? 'webdiet' : 'webdiet'), modo: mode, app: { versao: res.version, copia: this.snap.version, commit: this.snap.meta.commit }, avisos, tempos };
    } finally {
      if (signal) signal.removeEventListener('abort', onAbort);
      w.ctx.close().catch(() => {});
    }
  }
  async close() { this.closed = true; for (const k of Object.keys(this.pools)) for (const w of this.pools[k]) await w.ctx.close().catch(() => {}); if (this.browser) await this.browser.close().catch(() => {}); }
}
