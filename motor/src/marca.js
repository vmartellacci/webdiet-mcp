// Identidade visual PRIVADA do motor VivioMed (pacote oficial Vivio Med: tokens, Geist, SVGs, movimento).
// Mora só em <motor-viviomed>\marca, entregue à mão (nunca pelo git: é marca em registro, o repositório é público).
// - Só o motor VivioMed carrega; o motor pessoal recusa mesmo que alguém copie a pasta para ele.
// - Cada arquivo é conferido por SHA-256 contra o manifest.json; arquivo trocado ou faltando = Reels desligado.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const MARCA_ARQUIVOS = ['tokens.json', 'movimento.json', 'Geist-Variable.ttf', 'GeistMono-Variable.ttf', 'vivio-med-mark-on-dark.svg', 'vivio-med-wordmark-on-dark.svg', 'vivio-med-wordmark-on-light.svg'];
const CT = { '.json': 'application/json', '.ttf': 'font/ttf', '.svg': 'image/svg+xml' };

export function loadMarca(cfg) {
  if (!cfg.engine.protegido) return { ok: false, motivo: 'o motor ' + cfg.engineId + ' não usa a marca VivioMed' };
  const dir = cfg.marcaDir || path.join(cfg.stateDir, 'marca');
  let man;
  try { man = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')); }
  catch (e) { return { ok: false, motivo: 'pasta da marca ausente (' + dir + '); Reels desligado' }; }
  if (man.motor !== cfg.engineId) return { ok: false, motivo: 'o pacote da marca é de outro motor (' + man.motor + ')' };
  const files = new Map();
  for (const f of MARCA_ARQUIVOS) {
    const want = man.arquivos && man.arquivos[f];
    if (!want) return { ok: false, motivo: 'manifest da marca sem ' + f };
    let buf; try { buf = fs.readFileSync(path.join(dir, f)); } catch (e) { return { ok: false, motivo: 'falta o arquivo da marca ' + f }; }
    const got = crypto.createHash('sha256').update(buf).digest('hex');
    if (got !== want) return { ok: false, motivo: 'arquivo da marca alterado: ' + f };
    files.set(f, { body: buf, contentType: CT[path.extname(f)] || 'application/octet-stream' });
  }
  return { ok: true, dir, versao: man.versao || 1, files, serve: (name) => files.get(name) || null };
}
