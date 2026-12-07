// Cache em disco das fontes (Google Fonts) e das fotos que os posts usam. Deixa o motor rápido e
// estável (a mesma foto não é baixada de novo a cada prévia) e mantém os cabeçalhos de CORS originais,
// para o canvas continuar "limpo" exatamente como no navegador do usuário.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { log } from './log.js';

const KEEP_HEADERS = ['content-type', 'access-control-allow-origin', 'timing-allow-origin', 'access-control-expose-headers'];
const isFont = (u) => /^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(u);

export class NetCache {
  constructor(cfg) {
    this.dir = path.join(cfg.stateDir, 'cache', 'rede'); this.maxBytes = (cfg.photoCacheMB || 400) * 1024 * 1024;
    this.hits = 0; this.misses = 0;
    fs.mkdirSync(this.dir, { recursive: true });
    setInterval(() => this.prune(), 30 * 60e3).unref();
  }
  wants(req) {
    const u = req.url(); if (!/^https:\/\//.test(u)) return false;
    if (req.method() !== 'GET') return false;
    return isFont(u) || req.resourceType() === 'image';
  }
  _paths(u, req) {
    // Google Fonts muda o CSS conforme o navegador: o User-Agent entra na chave do CSS
    const k = crypto.createHash('sha256').update(u + (u.includes('fonts.googleapis.com') ? '|' + (req.headers()['user-agent'] || '') : '')).digest('hex');
    const sub = path.join(this.dir, k.slice(0, 2)); return { sub, body: path.join(sub, k + '.bin'), meta: path.join(sub, k + '.json') };
  }
  async handle(route) {
    const req = route.request(), u = req.url(), p = this._paths(u, req);
    try {
      const meta = JSON.parse(await fs.promises.readFile(p.meta, 'utf8'));
      const body = await fs.promises.readFile(p.body);
      const now = new Date(); fs.promises.utimes(p.body, now, now).catch(() => {});
      this.hits++;
      return route.fulfill({ status: 200, headers: meta.headers, body });
    } catch (e) { /* não está no cache */ }
    this.misses++;
    let resp;
    try { resp = await route.fetch({ timeout: 25000 }); }
    catch (e) { return route.abort('failed').catch(() => {}); }
    const status = resp.status();
    const body = await resp.body().catch(() => null);
    const h = resp.headers(), headers = {};
    for (const k of KEEP_HEADERS) if (h[k]) headers[k] = h[k];
    if (status === 200 && body && body.length < 25e6) {
      try { await fs.promises.mkdir(p.sub, { recursive: true }); await fs.promises.writeFile(p.body, body); await fs.promises.writeFile(p.meta, JSON.stringify({ url: u.slice(0, 500), headers, at: Date.now() })); } catch (e) {}
    }
    return route.fulfill({ status, headers: Object.assign({}, h), body: body || Buffer.alloc(0) });
  }
  prune() {
    try {
      const all = [];
      for (const s of fs.readdirSync(this.dir)) { const d = path.join(this.dir, s); for (const f of fs.readdirSync(d)) if (f.endsWith('.bin')) { const st = fs.statSync(path.join(d, f)); all.push({ f: path.join(d, f), t: st.mtimeMs, b: st.size }); } }
      let total = all.reduce((a, x) => a + x.b, 0); if (total <= this.maxBytes) return;
      all.sort((a, b) => a.t - b.t);
      for (const x of all) { if (total <= this.maxBytes * 0.8) break; try { fs.unlinkSync(x.f); fs.unlinkSync(x.f.replace(/\.bin$/, '.json')); total -= x.b; } catch (e) {} }
      log.info('cache de rede enxugado', { mb: Math.round(total / 1048576) });
    } catch (e) {}
  }
  stats() { return { acertos: this.hits, faltas: this.misses }; }
}
