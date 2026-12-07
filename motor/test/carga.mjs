// Teste de carga: 10 pedidos ao mesmo tempo (mistura dos formatos que ESTE motor desenha).
// Confere: todos entregues, nunca mais que o limite de simultaneidade desenhando ao mesmo tempo,
// fila cheia responde "ocupado" na hora e o prazo cancela um pedido preso.
//   node test/carga.mjs            (motor em processo)
//   node test/carga.mjs --servico  (motor que já está rodando, pelo painel local)
//   node test/carga.mjs --n 20
import { Queue } from '../src/queue.js';
import { casosDo, arg, engine, localRender, serviceUp, pct } from './comum.mjs';

const N = +arg('n', 10);
const { cfg, renderer } = await engine();
const CASOS = casosDo(cfg); const CARTAO = CASOS.find((c) => c.type === 'cartao'), CARRO = CASOS.find((c) => c.type === 'carrossel');
const useService = !!arg('servico', false);
if (useService && !(await serviceUp(cfg))) { console.error('o motor não está rodando (painel local não respondeu)'); process.exit(2); }
const queue = new Queue({ concurrency: cfg.concurrency, max: cfg.queueMax, timeoutMs: cfg.jobTimeoutMs });
let running = 0, peak = 0;
const run = (job) => useService ? localRender(cfg, job) : queue.run(async (signal) => { running++; peak = Math.max(peak, running); try { return await renderer.render(job, signal); } finally { running--; } });

// aquecimento (o 1º pedido de cada tema abre as páginas): não entra na conta
await Promise.all([run({ type: 'cartao', spec: CARTAO.spec, maxPreviews: 0 }), run({ type: CARRO.type, spec: CARRO.spec, maxPreviews: 0 })]);

const jobs = Array.from({ length: N }, (_, i) => CASOS[i % CASOS.length]);
const t0 = Date.now(); const times = []; let ok = 0, slides = 0; const errs = [];
await Promise.all(jobs.map(async (c, i) => {
  const t = Date.now();
  try { const r = await run({ type: c.type, spec: c.spec, formats: ['jpg'], maxPreviews: 0 }); times.push(Date.now() - t); ok++; slides += r.slides.length; }
  catch (e) { errs.push(`${c.nome}: ${e.code || ''} ${e.message}`); }
}));
const wall = Date.now() - t0;
console.log(`${ok}/${N} pedidos entregues (${slides} artes) em ${(wall / 1000).toFixed(1)} s · por pedido: mediana ${pct(times, 0.5)} ms, p95 ${pct(times, 0.95)} ms, máx ${Math.max(...times)} ms` + (useService ? '' : ` · pico simultâneo ${peak} (limite ${cfg.concurrency})`));
errs.forEach((e) => console.log('  erro: ' + e));
let fails = (ok === N ? 0 : 1) + (!useService && peak > cfg.concurrency ? 1 : 0);

if (!useService) {
  // fila cheia → "ocupado" imediato
  const tiny = new Queue({ concurrency: 1, max: 1, timeoutMs: 5000 });
  const hold = () => new Promise((r) => setTimeout(r, 300));
  const a = tiny.run(hold), b = tiny.run(hold); let busy = null;
  try { await tiny.run(hold); } catch (e) { busy = e.code; }
  await Promise.all([a, b]);
  console.log(`${busy === 'ocupado' ? 'OK   ' : 'FALHA'} fila cheia responde "ocupado" na hora`); if (busy !== 'ocupado') fails++;
  // prazo: um pedido preso é cancelado e o motor segue atendendo
  const slow = new Queue({ concurrency: 1, max: 5, timeoutMs: 300 }); let code = null;
  try { await slow.run((signal) => new Promise((res, rej) => signal.addEventListener('abort', () => rej(new Error('abortado'))))); } catch (e) { code = e.code; }
  const after = await slow.run(async () => 'ok').catch(() => null);
  console.log(`${code === 'prazo' && after === 'ok' ? 'OK   ' : 'FALHA'} prazo cancela o pedido preso e o próximo passa`); if (!(code === 'prazo' && after === 'ok')) fails++;
  // prazo real no desenhador: um pedido com prazo curtíssimo é cancelado e a página é descartada
  const q2 = new Queue({ concurrency: 1, max: 5, timeoutMs: 30 }); let c2 = null;
  try { await q2.run((signal) => renderer.render({ type: 'carrossel', spec: CARRO.spec, formats: ['png'] }, signal)); } catch (e) { c2 = e.code; }
  const again = await run({ type: 'cartao', spec: CARTAO.spec, maxPreviews: 0 }).then(() => true, () => false);
  console.log(`${c2 === 'prazo' && again ? 'OK   ' : 'FALHA'} prazo no desenho real: cancelado, e o motor continua desenhando`); if (!(c2 === 'prazo' && again)) fails++;
}
await renderer.close(); process.exit(fails ? 1 : 0);
