// Log estruturado (uma linha JSON por evento) com rotação diária + por tamanho e limpeza por idade.
// Nunca registra segredos: chaves conhecidas são mascaradas e o texto passa por um filtro.
import fs from 'node:fs';
import path from 'node:path';

const SECRET_KEYS = /(secret|senha|password|token|authorization|chave|key)$/i;
let dir = null, keepDays = 14, maxBytes = 20 * 1024 * 1024, stream = null, curName = '', curSize = 0, part = 0;
const redactors = [];

export function initLog(opts) {
  dir = path.join(opts.stateDir, 'logs'); keepDays = opts.logKeepDays || 14; maxBytes = (opts.logMaxMB || 20) * 1024 * 1024;
  fs.mkdirSync(dir, { recursive: true }); cleanup();
  setInterval(cleanup, 6 * 3600e3).unref();
}
/** Registra um valor secreto para nunca aparecer no log (mesmo dentro de mensagens de erro). */
export function redact(value) { if (value && String(value).length >= 6) redactors.push(String(value)); }

function scrub(s) { let o = String(s); for (const r of redactors) o = o.split(r).join('«oculto»'); return o.replace(/Bearer\s+[A-Za-z0-9._~+\/-]+=*/gi, 'Bearer «oculto»'); }
function clean(v, depth = 0) {
  if (v == null || depth > 4) return v;
  if (typeof v === 'string') return scrub(v).slice(0, 4000);
  if (v instanceof Error) return { erro: scrub(v.message), stack: scrub((v.stack || '').split('\n').slice(0, 6).join('\n')) };
  if (Array.isArray(v)) return v.slice(0, 50).map((x) => clean(x, depth + 1));
  if (typeof v === 'object') { const o = {}; for (const [k, x] of Object.entries(v)) o[k] = SECRET_KEYS.test(k) ? '«oculto»' : clean(x, depth + 1); return o; }
  return v;
}
function day() { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; }
let curDay = '';
function out() {
  if (!dir) return null;
  const d = day();
  if (d !== curDay) { curDay = d; part = 0; }
  if (stream && curSize > maxBytes) part++;
  const name = 'motor-' + d + (part ? '.' + part : '') + '.log';
  if (!stream || curName !== name) {
    if (stream) stream.end();
    curName = name; stream = fs.createWriteStream(path.join(dir, name), { flags: 'a' });
    try { curSize = fs.statSync(path.join(dir, name)).size; } catch (e) { curSize = 0; }
  }
  return stream;
}
function cleanup() {
  if (!dir) return;
  const lim = Date.now() - keepDays * 86400e3;
  for (const f of fs.readdirSync(dir)) { if (!/^motor-.*\.log$/.test(f)) continue; const p = path.join(dir, f); try { if (fs.statSync(p).mtimeMs < lim) fs.unlinkSync(p); } catch (e) {} }
}
function write(level, msg, data) {
  const rec = Object.assign({ t: new Date().toISOString(), nivel: level, msg: scrub(msg) }, data ? clean(data) : {});
  const line = JSON.stringify(rec) + '\n';
  const s = out(); if (s) { s.write(line); curSize += Buffer.byteLength(line); }
  if (process.stdout.isTTY || process.env.MOTOR_LOG_STDOUT === '1') process.stdout.write(line);
}
export const log = {
  info: (m, d) => write('info', m, d),
  warn: (m, d) => write('aviso', m, d),
  error: (m, d) => write('erro', m, d),
  debug: (m, d) => { if (process.env.MOTOR_DEBUG === '1') write('debug', m, d); },
};
export function closeLog() { return new Promise((r) => { if (stream) stream.end(r); else r(); }); }
