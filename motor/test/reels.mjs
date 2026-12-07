// Teste do Reels (motor VivioMed): gera o MP4 em processo, confere com ffprobe (H.264, 1080×1920, 30 fps,
// yuv420p, duração, áudio AAC mudo) e compara quadros-chave com o "golden" local (determinismo pixel a pixel).
//   node test/reels.mjs                  confere contra o golden (cria na 1ª vez)
//   node test/reels.mjs --novo           regrava o golden
//   node test/reels.mjs --saida <pasta>  copia MP4, capa e quadros para a pasta (amostras)
// Precisa: pasta da marca (MOTOR_MARCA_DIR ou <motor>\marca) e ffmpeg (MOTOR_FFMPEG ou <motor>\ffmpeg).
// O golden fica na pasta de estado do motor (testes/golden-reels), NUNCA no repositório (a marca é privada).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config.js';
import { initLog } from '../src/log.js';
import { Renderer } from '../src/renderer.js';
import { loadMarca } from '../src/marca.js';
import { ReelsRenderer } from '../src/reels.js';
import { validateJob } from '../src/schema.js';
import { arg } from './comum.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const casos = JSON.parse(fs.readFileSync(path.join(HERE, 'casos-reels.json'), 'utf8'));
const cfg = loadConfig(); initLog(cfg);
let falhas = 0; const ok = (c, m) => { console.log((c ? '  ok  ' : '  FALHA ') + m); if (!c) falhas++; };

const marca = loadMarca(cfg);
if (!marca.ok) { console.log('Reels: ' + marca.motivo); process.exit(2); }
const renderer = new Renderer(cfg, null, null, {});
const reels = new ReelsRenderer(cfg, renderer, marca);
if (!reels.disponivel()) { console.log('Reels indisponível: ' + reels.motivo()); process.exit(2); }
const ffprobe = reels.ffmpeg.replace(/ffmpeg(\.exe)?$/i, (m, e) => 'ffprobe' + (e || ''));
const goldDir = path.join(cfg.stateDir, 'testes', 'golden-reels'); fs.mkdirSync(goldDir, { recursive: true });
const saida = arg('saida', null); if (saida) fs.mkdirSync(saida, { recursive: true });

for (const caso of casos) {
  console.log(`\n${caso.nome}`);
  const v = validateJob({ type: caso.type, spec: caso.spec, frames: caso.frames }); ok(v.ok, 'spec válido' + (v.ok ? '' : ': ' + v.erro));
  if (!v.ok) continue;
  const t0 = Date.now(); const out = await reels.render(v.job); const ms = Date.now() - t0;
  const s = out.slides[0];
  ok(!!s.mp4 && s.mp4.length > 100e3, `MP4 ${(s.mp4.length / 1048576).toFixed(2)} MB em ${ms} ms (quadros ${out.tempos.quadros} ms, total ${out.tempos.total} ms)`);
  ok(s.jpg && s.jpg[0] === 0xff && s.jpg[1] === 0xd8, 'capa em JPEG');
  const tmp = path.join(cfg.stateDir, 'cache', 'reels-teste.mp4'); fs.writeFileSync(tmp, s.mp4);
  const pr = spawnSync(ffprobe, ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,width,height,r_frame_rate,pix_fmt,profile,sample_rate:format=duration,format_name', '-of', 'json', tmp], { encoding: 'utf8' });
  const j = JSON.parse(pr.stdout || '{}'), vs = (j.streams || []).find((x) => x.codec_type === 'video'), as = (j.streams || []).find((x) => x.codec_type === 'audio');
  ok(vs && vs.codec_name === 'h264' && vs.profile === 'High', 'vídeo H.264 High');
  ok(vs && vs.width === 1080 && vs.height === 1920, '1080×1920');
  ok(vs && vs.r_frame_rate === '30/1', '30 fps');
  ok(vs && vs.pix_fmt === 'yuv420p', 'yuv420p (compatível com Instagram)');
  ok(as && as.codec_name === 'aac', 'faixa de áudio AAC (muda)');
  const dur = +(j.format && j.format.duration); ok(Math.abs(dur - s.info.duracao_s) < 0.1, `duração ${dur.toFixed(2)} s (esperado ${s.info.duracao_s} s)`);
  const head = s.mp4.subarray(0, 64).toString('latin1'); ok(head.indexOf('moov') > 0 || s.mp4.indexOf('moov') < s.mp4.indexOf('mdat'), 'moov antes do mdat (+faststart)');
  ok(out.avisos.length === 0, 'sem avisos' + (out.avisos.length ? ': ' + out.avisos.join('; ') : ''));
  // determinismo: quadros-chave idênticos ao golden
  const quadros = out.slides.slice(1);
  ok(quadros.length === caso.frames.length, `${quadros.length} quadros-chave`);
  const novo = arg('novo', false) || !fs.existsSync(path.join(goldDir, caso.nome + '-q0.jpg'));
  quadros.forEach((q, k) => {
    const g = path.join(goldDir, `${caso.nome}-q${k}.jpg`);
    if (novo) fs.writeFileSync(g, q.jpg); else ok(Buffer.compare(fs.readFileSync(g), q.jpg) === 0, `quadro t=${q.info.t}s idêntico ao golden`);
  });
  if (novo) console.log('  (golden gravado em ' + goldDir + ')');
  // repetição: o mesmo pedido gera exatamente o mesmo vídeo
  if (arg('repetir', false)) { const o2 = await reels.render(v.job); const same = Buffer.compare(o2.slides[0].mp4, s.mp4) === 0; if (!same) fs.writeFileSync(path.join(cfg.stateDir, 'cache', 'reels-repetido.mp4'), o2.slides[0].mp4); ok(same, 'MP4 idêntico na 2ª geração (determinístico)'); }
  if (saida) { fs.writeFileSync(path.join(saida, caso.nome + '.mp4'), s.mp4); fs.writeFileSync(path.join(saida, caso.nome + '-capa.jpg'), s.jpg); quadros.forEach((q, k) => fs.writeFileSync(path.join(saida, `${caso.nome}-quadro-${String(q.info.t).replace('.', ',')}s.jpg`), q.jpg)); }
  fs.rmSync(tmp, { force: true });
}
// recusas
console.log('\nrecusas');
ok(!validateJob({ type: 'reels', spec: { tema: 'webdiet', cenas: [{ tipo: 'capa', headline: 'x' }] } }).ok, 'tema que não é viviomed');
ok(!validateJob({ type: 'reels', spec: { tema: 'viviomed', cenas: [{ tipo: 'texto', headline: 'x' }] } }).ok, '1ª cena que não é capa');
ok(!validateJob({ type: 'reels', spec: { tema: 'viviomed', cenas: [{ tipo: 'capa', headline: 'x', foto: 'http://192.168.0.1/a.jpg', credito: 'c' }] } }).ok, 'foto em rede interna (SSRF)');
ok(!validateJob({ type: 'reels', spec: { tema: 'viviomed', cenas: [{ tipo: 'capa', headline: 'x', foto: 'https://localhost/a.jpg', credito: 'c' }] } }).ok, 'foto em localhost');
ok(!validateJob({ type: 'reels', spec: { tema: 'viviomed', cenas: [{ tipo: 'capa', headline: 'x', foto: 'https://upload.wikimedia.org/a.jpg' }] } }).ok, 'foto sem crédito');
ok(!validateJob({ type: 'reels', spec: { tema: 'viviomed', cenas: Array.from({ length: 6 }, (_, i) => ({ tipo: i ? 'texto' : 'capa', headline: 'x', duracao: 9 })) } }).ok, 'mais de 45 s');
await renderer.close();
console.log(falhas ? `\n${falhas} FALHA(S)` : '\nReels: tudo certo');
process.exit(falhas ? 1 : 0);
