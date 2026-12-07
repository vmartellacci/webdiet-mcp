// Guarda contra vazamento: nada do pacote PRIVADO da marca VivioMed pode estar no repositório (que é público).
// Compara os arquivos versionados (git ls-files) com a marca local (MOTOR_MARCA_DIR ou <motor>\marca):
// cores dos tokens, trechos dos SVGs e o conteúdo das fontes. Este arquivo não contém nenhum valor da marca.
//   node test/sem-marca.mjs [--repo <pasta>]   (versionados + novos não ignorados; sem a pasta da marca: pula)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ri = process.argv.indexOf('--repo');
const repo = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: ri > 0 ? process.argv[ri + 1] : HERE, encoding: 'utf8' }).trim();
const cands = [process.env.MOTOR_MARCA_DIR, process.env.MOTOR_HOME && path.join(process.env.MOTOR_HOME, 'marca'), path.resolve(repo, '..', '..', 'marca')].filter(Boolean);
const dir = cands.find((d) => fs.existsSync(path.join(d, 'manifest.json')));
if (!dir) { console.log('sem-marca: pasta da marca não encontrada aqui; nada a comparar (ok)'); process.exit(0); }
const agulhas = new Set();
const tok = JSON.parse(fs.readFileSync(path.join(dir, 'tokens.json'), 'utf8'));
JSON.stringify(tok).replace(/#[0-9a-fA-F]{6}\b/g, (h) => { if (!/^#(f{6}|0{6})$/i.test(h)) agulhas.add(h.toLowerCase()); return h; });
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.svg'))) for (const m of fs.readFileSync(path.join(dir, f), 'utf8').matchAll(/\sd="([^"]{24})/g)) agulhas.add(m[1].toLowerCase());
const fontes = new Set(fs.readdirSync(dir).filter((x) => /\.(ttf|otf|woff2?)$/.test(x)).map((x) => crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, x))).digest('hex')));
const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: repo, encoding: 'utf8' }).split('\0').filter(Boolean);
const achados = [];
for (const f of files) {
  const p = path.join(repo, f); let buf; try { buf = fs.readFileSync(p); } catch (e) { continue; }
  if (fontes.has(crypto.createHash('sha256').update(buf).digest('hex'))) { achados.push(f + ': fonte da marca'); continue; }
  if (buf.length > 5e6 || buf.includes(0)) continue;
  const s = buf.toString('utf8').toLowerCase();
  for (const a of agulhas) if (s.includes(a)) { achados.push(`${f}: contém um valor da marca`); break; }
}
if (achados.length) { console.log('VAZAMENTO DA MARCA no repositório:\n- ' + achados.join('\n- ')); process.exit(1); }
console.log(`sem-marca: ok (${files.length} arquivos versionados, ${agulhas.size} valores e ${fontes.size} fontes da marca conferidos)`);
