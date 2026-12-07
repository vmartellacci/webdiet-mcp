// Cópia local do app (o mesmo site que o Victor e os testadores abrem), servida ao Chrome sem tela
// na MESMA origem do site (https://vmartellacci.github.io/texto-no-traco/). Assim o motor usa exatamente
// o código publicado, funciona mesmo com o GitHub fora do ar e troca de versão de forma atômica.
// Atualização: confere o site a cada N minutos (ETag → 304, quase sem tráfego); versão nova só entra
// depois de passar no teste de fumaça (quem chama decide); as 3 últimas ficam guardadas para voltar atrás.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { log } from './log.js';

const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
const MIME = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', json: 'application/json', svg: 'image/svg+xml', css: 'text/css' };

export class AppCache {
  constructor(cfg) {
    this.cfg = cfg; this.root = path.join(cfg.stateDir, 'cache', 'app');
    this.current = null; // { version, dir, files: Map(name → Buffer), meta }
  }
  /** Carrega a versão em uso do disco (sem rede). */
  loadLocal() {
    const want = this.cfg.appPin || this._readPointer();
    if (!want) return null;
    const snap = this._readSnapshot(want);
    if (snap) this.current = snap;
    return snap;
  }
  _readPointer() { try { return JSON.parse(fs.readFileSync(path.join(this.root, 'atual.json'), 'utf8')).version; } catch (e) { return null; } }
  _readSnapshot(version) {
    const dir = path.join(this.root, version);
    try {
      const meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8'));
      const files = new Map();
      for (const f of meta.files) { const b = fs.readFileSync(path.join(dir, f.name)); if (sha256(b) !== f.sha256) throw new Error('arquivo alterado: ' + f.name); files.set(f.name, b); }
      return { version, dir, files, meta };
    } catch (e) { log.warn('cópia do app inválida', { version, erro: e.message }); return null; }
  }
  /** Baixa o site publicado. Devolve { changed, snap } — snap ainda NÃO é a versão em uso. */
  async fetchRemote() {
    if (this.cfg.appDir) return this._fromDir(this.cfg.appDir); // testes: cópia de uma pasta local (ex.: clone do repositório)
    const base = this.cfg.appUrl, prev = this.current;
    const files = new Map(), metaFiles = []; let changed = !prev;
    for (const name of this.cfg.appFiles) {
      const prevF = prev && prev.meta.files.find((f) => f.name === name);
      const headers = { 'User-Agent': 'motor-webdiet', 'Cache-Control': 'no-cache' };
      if (prevF && prevF.etag) headers['If-None-Match'] = prevF.etag;
      const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 20000);
      let r; try { r = await fetch(base + name, { headers, signal: ctl.signal }); } finally { clearTimeout(to); }
      if (r.status === 304 && prev) { files.set(name, prev.files.get(name)); metaFiles.push(prevF); continue; }
      if (!r.ok) { if (name === 'manifest.json' || name === 'icon.svg') continue; throw new Error(`site respondeu ${r.status} em ${name}`); }
      const b = Buffer.from(await r.arrayBuffer());
      const h = sha256(b);
      if (!prevF || prevF.sha256 !== h) changed = true;
      files.set(name, b); metaFiles.push({ name, sha256: h, bytes: b.length, etag: r.headers.get('etag') || null });
    }
    if (!changed) return { changed: false, snap: prev };
    const version = sha256(metaFiles.map((f) => f.name + ':' + f.sha256).join('|')).slice(0, 12);
    const html = files.get('index.html').toString('utf8'), ui = (files.get('gerador-ui.js') || Buffer.alloc(0)).toString('utf8');
    const appVersion = (html.match(/const VERSION = '([^']+)'/) || [])[1] || '?';
    const engineApi = /window\.TNTEngine\s*=\s*\{\s*api:\s*(\d+)/.exec(ui);
    const meta = { version, appVersion, engineApi: engineApi ? +engineApi[1] : 0, fetchedAt: new Date().toISOString(), source: base, files: metaFiles, commit: await this._commit().catch(() => null) };
    const dir = path.join(this.root, version);
    fs.mkdirSync(dir, { recursive: true });
    for (const f of metaFiles) fs.writeFileSync(path.join(dir, f.name), files.get(f.name));
    fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 1));
    return { changed: true, snap: { version, dir, files, meta } };
  }
  _fromDir(dir) {
    const files = new Map(), metaFiles = [];
    for (const name of this.cfg.appFiles) { const p = path.join(dir, name); if (!fs.existsSync(p)) continue; const b = fs.readFileSync(p); files.set(name, b); metaFiles.push({ name, sha256: sha256(b), bytes: b.length, etag: null }); }
    const version = sha256(metaFiles.map((f) => f.name + ':' + f.sha256).join('|')).slice(0, 12);
    if (this.current && this.current.version === version) return { changed: false, snap: this.current };
    const html = files.get('index.html').toString('utf8'), ui = files.get('gerador-ui.js').toString('utf8');
    const engineApi = /window\.TNTEngine\s*=\s*\{\s*api:\s*(\d+)/.exec(ui);
    const meta = { version, appVersion: (html.match(/const VERSION = '([^']+)'/) || [])[1] || '?', engineApi: engineApi ? +engineApi[1] : 0, fetchedAt: new Date().toISOString(), source: 'pasta:' + dir, files: metaFiles, commit: 'local' };
    const out = path.join(this.root, version); fs.mkdirSync(out, { recursive: true });
    for (const f of metaFiles) fs.writeFileSync(path.join(out, f.name), files.get(f.name));
    fs.writeFileSync(path.join(out, 'meta.json'), JSON.stringify(meta, null, 1));
    return { changed: true, snap: { version, dir: out, files, meta } };
  }
  async _commit() {
    const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 8000);
    try {
      const r = await fetch('https://api.github.com/repos/vmartellacci/texto-no-traco/commits/main', { headers: { 'User-Agent': 'motor-webdiet', Accept: 'application/vnd.github+json' }, signal: ctl.signal });
      if (!r.ok) return null; const j = await r.json(); return j.sha ? j.sha.slice(0, 7) : null;
    } finally { clearTimeout(to); }
  }
  /** Coloca uma versão em uso (atômico: um ponteiro) e limpa as antigas (fica com 3). */
  activate(snap) {
    this.current = snap;
    const tmp = path.join(this.root, 'atual.json.tmp');
    fs.writeFileSync(tmp, JSON.stringify({ version: snap.version, at: new Date().toISOString() }));
    fs.renameSync(tmp, path.join(this.root, 'atual.json'));
    const dirs = fs.readdirSync(this.root).filter((d) => /^[a-f0-9]{12}$/.test(d)).map((d) => ({ d, t: fs.statSync(path.join(this.root, d)).mtimeMs })).sort((a, b) => b.t - a.t);
    for (const x of dirs.slice(3)) if (x.d !== snap.version) { try { fs.rmSync(path.join(this.root, x.d), { recursive: true, force: true }); } catch (e) {} }
  }
  /** Resposta para uma URL do app (ou null se não for arquivo do app). */
  serve(snap, url) {
    const u = new URL(url);
    const base = new URL(this.cfg.appUrl);
    if (u.origin !== base.origin || !u.pathname.startsWith(base.pathname)) return null;
    let name = u.pathname.slice(base.pathname.length) || 'index.html';
    if (!snap.files.has(name)) return { status: 404, contentType: 'text/plain', body: Buffer.from('não encontrado') };
    const ext = name.split('.').pop();
    return { status: 200, contentType: MIME[ext] || 'application/octet-stream', body: snap.files.get(name) };
  }
  /** Sal e voltas do pacote do tema protegido (para derivar a chave como o app faz). */
  packParams(snap) {
    const s = (snap.files.get('pack.js') || Buffer.alloc(0)).toString('utf8');
    const m = s.match(/window\.__TNT_PACK\s*=\s*(\{[\s\S]*\})\s*;?\s*$/);
    if (!m) return null;
    try { const j = JSON.parse(m[1]); return { salt: j.salt, it: j.it, kdf: j.kdf }; } catch (e) { return null; }
  }
}
