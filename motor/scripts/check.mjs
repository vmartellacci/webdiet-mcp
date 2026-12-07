// node --check em todo JavaScript do motor (src, test, scripts, pagina).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let n = 0;
for (const d of ['src', 'test', 'scripts', 'pagina']) for (const f of fs.readdirSync(path.join(root, d))) if (/\.(m?js)$/.test(f)) { execFileSync(process.execPath, ['--check', path.join(root, d, f)], { stdio: 'inherit' }); n++; }
console.log(`node --check ok (${n} arquivos)`);
