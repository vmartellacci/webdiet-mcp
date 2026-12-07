// Peças comuns dos testes do motor: configuração, segredos, renderizador em processo e chamadas ao painel local.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config.js';
import { initLog } from '../src/log.js';
import { loadSecrets } from '../src/secrets.js';
import { AppCache } from '../src/appcache.js';
import { NetCache } from '../src/netcache.js';
import { Renderer } from '../src/renderer.js';

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const TODOS_CASOS = JSON.parse(fs.readFileSync(path.join(HERE, 'casos.json'), 'utf8'));
const temaDe = (c) => String((c.type === 'texto' ? (c.spec.theme || c.spec.tema) : (c.spec.tema || c.spec.theme)) || '').toLowerCase();
/** Casos que ESTE motor desenha (VivioMed: só VivioMed; pessoal: todo o resto). */
export function casosDo(cfg) { return TODOS_CASOS.filter((c) => cfg.engine.temas ? cfg.engine.temas.includes(temaDe(c)) : !cfg.engine.recusa.includes(temaDe(c))); }
export function casosRecusados(cfg) { const ok = new Set(casosDo(cfg)); return TODOS_CASOS.filter((c) => !ok.has(c)); }
export const arg = (name, def) => { const i = process.argv.indexOf('--' + name); if (i < 0) return def; const v = process.argv[i + 1]; return v && !v.startsWith('--') ? v : true; };
export const pct = (a, p) => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : 0; };
export const stamp = () => new Date().toLocaleString('sv-SE', { timeZone: 'America/Sao_Paulo' }).replace(' ', '_').replace(/:/g, '-').slice(0, 16);

export async function engine() {
  const cfg = loadConfig(); initLog(cfg);
  const secrets = await loadSecrets(cfg);
  const app = new AppCache(cfg); const net = new NetCache(cfg);
  let snap = app.loadLocal();
  const r = await app.fetchRemote(); if (r.changed || !snap) { app.activate(r.snap); snap = r.snap; }
  const renderer = new Renderer(cfg, app, net, secrets);
  await renderer.ensureBrowser(); await renderer.useSnapshot(snap);
  return { cfg, secrets, renderer, snap };
}
export function localUrl(cfg) { return 'http://127.0.0.1:' + cfg.httpPort; }
export async function localRender(cfg, job) {
  const r = await fetch(localUrl(cfg) + '/render', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(job) });
  const j = await r.json(); if (!j.ok) throw Object.assign(new Error((j.erro && j.erro.message) || j.erro || ('HTTP ' + r.status)), { code: j.erro && j.erro.code, status: r.status });
  return { ...j, slides: j.slides.map((s) => ({ ...s, jpg: s.jpg && Buffer.from(s.jpg, 'base64'), png: s.png && Buffer.from(s.png, 'base64') })) };
}
export async function serviceUp(cfg) { try { const r = await fetch(localUrl(cfg) + '/health', { signal: AbortSignal.timeout(2000) }); return r.ok; } catch (e) { return false; } }
