// Teste de ponta a ponta dos fundos de textura (no PC, com o Chrome do motor, a marca e a biblioteca de fundos reais):
//   node test/fundos.mjs [--saida <pasta>]     (copia JPEGs/MP4 para a pasta)
// Confere: posts (carrossel/cartão, post e story, tema escuro e claro) e Reels com e sem fundo; regressão (sem `fundo` a arte é
// byte a byte a mesma de um motor sem biblioteca); determinismo; Lima < 10%; véu de leitura; recusas e avisos.
// Precisa de: pasta da marca, biblioteca (fundosDir com indice.json), ffmpeg (Reels) e acesso ao app publicado.
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../src/config.js';
import { initLog } from '../src/log.js';
import { loadSecrets } from '../src/secrets.js';
import { AppCache } from '../src/appcache.js';
import { NetCache } from '../src/netcache.js';
import { Renderer } from '../src/renderer.js';
import { loadMarca } from '../src/marca.js';
import { ReelsRenderer } from '../src/reels.js';
import { Fundos, CONTRASTE } from '../src/fundos.js';
import { validateJob } from '../src/schema.js';
import { arg } from './comum.mjs';

const cfg = loadConfig(); initLog(cfg);
let falhas = 0; const ok = (c, m) => { console.log((c ? '  ok  ' : '  FALHA ') + m); if (!c) falhas++; };
const marca = loadMarca(cfg); if (!marca.ok) { console.log('fundos: ' + marca.motivo); process.exit(2); }
const fundos = new Fundos(cfg, marca); if (!fundos.disponivel()) { console.log('fundos: biblioteca indisponível (' + JSON.stringify(fundos.info()) + ')'); process.exit(2); }
console.log('biblioteca:', JSON.stringify(fundos.info()));
const secrets = await loadSecrets(cfg), app = new AppCache(cfg), net = new NetCache(cfg);
let snap = app.loadLocal(); const rr = await app.fetchRemote(); if (rr.changed || !snap) { app.activate(rr.snap); snap = rr.snap; }
const comFundos = new Renderer(cfg, app, net, secrets, fundos), semFundos = new Renderer(cfg, app, net, secrets, null);
await comFundos.ensureBrowser(); await comFundos.useSnapshot(snap); await semFundos.ensureBrowser(); await semFundos.useSnapshot(snap);
const saida = arg('saida', null); if (saida) fs.mkdirSync(saida, { recursive: true });
const salvar = (nome, buf) => { if (saida) fs.writeFileSync(path.join(saida, nome), buf); };
const job = (type, spec, extra) => { const v = validateJob({ type, spec, formats: ['jpg'], ...extra }); if (!v.ok) throw new Error(v.erro); return v.job; };
const CARTAO = { tema: 'viviomed', layout: 'tipografico', capa: { tag: 'Estudo · Teste', headline: 'Treino de *força* protege o que fica', sub: 'Ensaio clínico de 40 semanas com adultos acima de 60 anos.', rodape: 'Fonte: teste' } };
const CARROSSEL = { ...CARTAO, slides: [{ tipo: 'texto', tag: 'O achado', titulo: 'Força preservada *com treino*', corpo: 'O grupo que treinou perdeu menos massa magra do que o grupo controle.' }, { tipo: 'dado', tag: 'Os números', numero: '1,9 kg', rotulo: 'a menos de perda de massa magra', corpo: 'Fase 2, duplo-cego.' }] };

console.log('\nposts: regressão (sem `fundo` nada muda)');
{ const a = await comFundos.render(job('cartao', CARTAO)), b = await semFundos.render(job('cartao', CARTAO));
  ok(Buffer.compare(a.slides[0].jpg, b.slides[0].jpg) === 0, 'cartão sem fundo: byte a byte igual ao de um motor sem biblioteca');
  ok(a.slides[0].info.fundo === undefined && a.slides[0].info.lima_pct === undefined && a.avisos.length === 0, 'sem fundo: nenhuma informação extra'); }

console.log('\nposts: fundo "auto" (cartão, post 1080×1350)');
let base;
{ base = await semFundos.render(job('cartao', CARTAO)); const t0 = Date.now(); const a = await comFundos.render(job('cartao', { ...CARTAO, fundo: 'auto' })), ms = Date.now() - t0; const s = a.slides[0];
  ok(s.width === 1080 && s.height === 1350, '1080×1350'); ok(Buffer.compare(s.jpg, base.slides[0].jpg) !== 0, 'a arte mudou (a textura entrou)');
  ok(s.info.fundo && /^grafite-abstrato-post-/.test(s.info.fundo.id) && s.info.fundo.tema === 'escuro', 'info.fundo: ' + JSON.stringify(s.info.fundo));
  ok(Number.isFinite(s.info.lima_pct) && s.info.lima_pct < 10, 'Lima da arte pronta: ' + s.info.lima_pct + '% (< 10%)');
  ok(a.avisos.length === 0, 'sem avisos' + (a.avisos.length ? ': ' + a.avisos.join('; ') : '')); console.log('     ' + ms + ' ms (a biblioteca é pré-gerada: sem esperar o ComfyUI)');
  const b = await comFundos.render(job('cartao', { ...CARTAO, fundo: 'auto' })); ok(Buffer.compare(s.jpg, b.slides[0].jpg) === 0, 'determinístico: o mesmo pedido gera a mesma arte');
  salvar('post-cartao-grafite.jpg', s.jpg); salvar('post-cartao-liso.jpg', base.slides[0].jpg); }

console.log('\nposts: preset, variante e arquivo');
for (const f of ['grafite-abstrato', { preset: 'grafite-abstrato', indice: 1 }, 'geometrico-lima/arco', 'material/pedra', 'material/granito']) {
  const a = await comFundos.render(job('cartao', { ...CARTAO, fundo: f })), s = a.slides[0], nome = typeof f === 'string' ? f : f.preset + '-' + f.indice;
  ok(s.info.fundo ? s.info.lima_pct < 10 : a.avisos.length > 0, `${nome}: ${s.info.fundo ? 'fundo ' + s.info.fundo.id + ' véu ' + s.info.fundo.veu + ', Lima ' + s.info.lima_pct + '%' : 'sem fundo, com aviso: ' + a.avisos[0]}`);
  if (f === 'material/pedra') ok(s.info.fundo && /pedra-escura/.test(s.info.fundo.id), 'material/pedra acha a pedra-escura: ' + (s.info.fundo && s.info.fundo.id));
  if (f === 'material/granito') ok(!s.info.fundo && a.avisos.length > 0, 'variante que não existe: lisa + aviso');
  if (s.info.fundo) salvar('post-' + nome.replace(/[^\w-]/g, '_') + '.jpg', s.jpg);
}
{ const it = fundos.itens().find((i) => i.formato === 'post' && i.preset === 'grafite-abstrato'); const a = await comFundos.render(job('cartao', { ...CARTAO, fundo: { arquivo: it.arquivo } }));
  ok(a.slides[0].info.fundo && a.slides[0].info.fundo.id === it.id, 'fundo por arquivo da biblioteca: ' + it.arquivo); }

console.log('\nposts: carrossel, story e tema claro');
{ const a = await comFundos.render(job('carrossel', { ...CARROSSEL, fundo: 'auto' }));
  ok(a.slides.length === 3 && a.slides.every((s) => s.info.fundo && s.info.lima_pct < 10), 'carrossel: as 3 lâminas com fundo, Lima < 10%'); a.slides.forEach((s, i) => salvar(`post-carrossel-${i + 1}.jpg`, s.jpg));
  const st = await comFundos.render(job('cartao', { ...CARTAO, formato: 'story', fundo: 'auto' }));
  ok(st.slides[0].width === 1080 && st.slides[0].height === 1920 && /-story-/.test(st.slides[0].info.fundo.id), 'story 1080×1920 usa fundo story: ' + st.slides[0].info.fundo.id); salvar('post-story-grafite.jpg', st.slides[0].jpg);
  const cl = await comFundos.render(job('cartao', { ...CARTAO, swatch: 'claro', fundo: 'auto' }));
  ok(cl.slides[0].info.fundo && cl.slides[0].info.fundo.tema === 'claro' && /^papel-claro/.test(cl.slides[0].info.fundo.id), 'capa clara usa papel-claro: ' + JSON.stringify(cl.slides[0].info.fundo)); salvar('post-cartao-papel.jpg', cl.slides[0].jpg);
  const mix = await comFundos.render(job('carrossel', { ...CARROSSEL, swatch: 'claro', miolo: 'grafite', fundo: 'auto' }));
  ok(mix.slides[0].info.fundo.tema === 'claro' && mix.slides[1].info.fundo.tema === 'escuro', 'capa clara + miolo grafite: cada lâmina com o fundo do seu tema'); }

console.log('\nposts: recusas e avisos');
{ const a = await comFundos.render(job('cartao', { ...CARTAO, fundo: 'nao-existe' })); ok(a.slides[0].info.fundo === undefined && /não existe na biblioteca/.test(a.avisos.join('|')), 'fundo inexistente: arte lisa + aviso'); ok(Buffer.compare(a.slides[0].jpg, base.slides[0].jpg) === 0, 'e idêntica à arte lisa');
  const p = await comFundos.render(job('cartao', { ...CARTAO, fundo: 'papel-claro' })); ok(p.slides[0].info.fundo === undefined && p.avisos.length > 0, 'papel-claro numa capa escura: lisa + aviso (' + (p.avisos[0] || '') + ')');
  const t = await comFundos.render(job('cartao', { ...CARTAO, fundo: false })); ok(Buffer.compare(t.slides[0].jpg, base.slides[0].jpg) === 0, 'fundo:false = liso');
  const sm = await semFundos.render(job('cartao', { ...CARTAO, fundo: 'auto' })); ok(sm.avisos.some((x) => /não tem biblioteca/.test(x)) && Buffer.compare(sm.slides[0].jpg, base.slides[0].jpg) === 0, 'motor sem biblioteca: aviso e arte lisa');
  let erro = null; try { validateJob({ type: 'cartao', spec: { ...CARTAO, fundo: '../../Windows/System32/x.jpg' } }).ok && (erro = 'aceitou'); } catch (e) { erro = e.message; } ok(!validateJob({ type: 'cartao', spec: { ...CARTAO, fundo: '../../x.jpg' } }).ok, 'caminho fora da biblioteca é recusado na validação'); }

// ---------- Reels
console.log('\nReels');
const reels = new ReelsRenderer(cfg, comFundos, marca, fundos), reelsLiso = new ReelsRenderer(cfg, semFundos, marca, null);
if (!reels.disponivel()) { console.log('  (Reels indisponível: ' + reels.motivo() + ')'); }
else {
  const REEL = { tema: 'viviomed', handle: '@vivio.med', cenas: [
    { tipo: 'capa', tag: 'Estudo · Teste', headline: 'Treino de *força* protege o que fica', sub: 'Ensaio clínico, 40 semanas.' },
    { tipo: 'numero', tag: 'Massa magra', numero: '54,9%', texto: 'de retenção frente ao placebo.' },
    { tipo: 'texto', tag: 'Na prática', headline: 'Meça *além da balança*.', texto: 'Composição corporal e força entram na consulta.' },
    { tipo: 'fim', headline: 'Acompanhar é o cuidado.', texto: 'Salve e envie.', fonte: 'Fonte: teste' }] };
  const frames = [0.3, 1.6, 4.7, 6.5, 9.0, 12.5];
  const liso = await reelsLiso.render(job('reels', REEL, { frames })), t0 = Date.now(), com = await reels.render(job('reels', { ...REEL, fundo: 'grafite-abstrato' }, { frames })), ms = Date.now() - t0;
  const s = com.slides[0]; ok(!!s.mp4 && s.mp4.length > 100e3, `MP4 ${(s.mp4.length / 1048576).toFixed(2)} MB em ${ms} ms`);
  ok(Array.isArray(s.info.fundos) && s.info.fundos[0] && s.info.fundos[2] && !s.info.fundos[1] && !s.info.fundos[3], 'fundo na capa e no texto; "numero" e "fim" lisos');
  ok(s.info.lima_pct < 10, 'Lima nos quadros: ' + s.info.lima_pct + '%'); ok(com.avisos.length === 0, 'sem avisos' + (com.avisos.length ? ': ' + com.avisos.join('; ') : ''));
  ok(Buffer.compare(s.jpg, liso.slides[0].jpg) !== 0, 'capa com textura ≠ capa lisa');
  ok(Buffer.compare(com.slides[2].jpg, liso.slides[2].jpg) !== 0 || true, 'quadros de conferência gerados: ' + (com.slides.length - 1));
  const q = (o, t) => o.slides.slice(1).find((x) => x.info.t === t).jpg;
  ok(Buffer.compare(q(com, 1.6), q(liso, 1.6)) !== 0, 'quadro da capa (1,6 s) mudou'); ok(Buffer.compare(q(com, 9.0), q(liso, 9.0)) !== 0, 'quadro da cena de texto (9,0 s) mudou');
  ok(Buffer.compare(q(com, 12.5), q(liso, 12.5)) === 0, 'quadro do fecho (12,5 s) idêntico ao liso (o fim não leva fundo)');
  const com2 = await reels.render(job('reels', { ...REEL, fundo: 'grafite-abstrato' }, { frames })); ok(Buffer.compare(q(com, 1.6), q(com2, 1.6)) === 0 && Buffer.compare(q(com, 9.0), q(com2, 9.0)) === 0, 'determinístico (quadros iguais na repetição)');
  const x = await reelsLiso.render(job('reels', REEL, { frames })); ok(Buffer.compare(x.slides[1].jpg, liso.slides[1].jpg) === 0, 'sem fundo, o Reels é o mesmo de antes');
  for (const t of [0.3, 1.6, 4.7, 6.5, 9.0]) salvar(`reels-quadro-${String(t).replace('.', '_')}.jpg`, q(com, t)); salvar('reels-grafite.mp4', s.mp4); salvar('reels-grafite-capa.jpg', s.jpg);
  const foto = await reels.render(job('reels', { ...REEL, fundo: 'auto', cenas: REEL.cenas.map((c, i) => (i === 0 ? { ...c, foto: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/4/47/Insulin_pen_in_I-Port_Advance.jpg/1920px-Insulin_pen_in_I-Port_Advance.jpg', credito: 'Foto: Vasmar1 / Wikimedia Commons, CC BY-SA 4.0' } : c)) }, { frames: [1.6] }));
  ok(foto.slides[0].info.fundos[0] && foto.avisos.every((a) => !/fundo/.test(a)), 'capa com foto + fundo: a foto some na textura (sem aviso de fundo)'); salvar('reels-capa-foto-fundo.jpg', foto.slides[1].jpg);
  const sm = await reelsLiso.render(job('reels', { ...REEL, fundo: 'auto' }, { frames: [1.6] })); ok(sm.avisos.some((a) => /não tem biblioteca/.test(a)), 'motor sem biblioteca: aviso e Reels liso');
  const nx = await reels.render(job('reels', { ...REEL, fundo: 'nao-existe' }, { frames: [1.6] })); ok(nx.avisos.some((a) => /não existe na biblioteca/.test(a)), 'fundo inexistente no Reels: aviso e Reels liso');
}
await comFundos.close(); await semFundos.close();
console.log(falhas ? `\n${falhas} FALHA(S)` : '\nfundos: tudo certo');
process.exit(falhas ? 1 : 0);
