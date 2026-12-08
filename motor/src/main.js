// Processo do motor: carrega config + segredos, mantém a cópia do app, aquecimento, fila, painel e ponte.
import { loadConfig, MOTOR_VERSION } from './config.js';
import { initLog, closeLog, log } from './log.js';
import { loadSecrets } from './secrets.js';
import { AppCache } from './appcache.js';
import { NetCache } from './netcache.js';
import { Renderer } from './renderer.js';
import { Queue } from './queue.js';
import { Bridge } from './bridge.js';
import { startLocalHttp } from './localhttp.js';
import { validateJob } from './schema.js';
import { loadMarca } from './marca.js';
import { ReelsRenderer } from './reels.js';
import { Fundos } from './fundos.js';

const startedAt = Date.now();
let stopping = false;

async function main() {
  const cfg = loadConfig(); initLog(cfg);
  log.info('motor iniciando', { motor: cfg.engineId, versao: MOTOR_VERSION, pasta: cfg.stateDir, porta: cfg.httpPort, offline: !!cfg.offline });
  const secrets = await loadSecrets(cfg);
  if (!cfg.offline && !secrets.engineSecret) throw new Error('falta o MOTOR_SECRET (rode o instalador ou defina a variável)');
  if (cfg.engine.protegido && !secrets.viviomedSenha) throw new Error('motor VivioMed sem a senha do tema (rode o instalador)');

  const app = new AppCache(cfg);
  const net = new NetCache(cfg);
  const marca = loadMarca(cfg);
  if (cfg.engine.protegido) log[marca.ok ? 'info' : 'warn']('marca VivioMed', marca.ok ? { pasta: marca.dir, versao: marca.versao } : { motivo: marca.motivo });
  // fundos de textura (opt-in por pedido): biblioteca pré-gerada no ComfyUI, só leitura; só o motor VivioMed usa (precisa das cores da marca)
  const fundos = cfg.engine.protegido ? new Fundos(cfg, marca) : null;
  if (fundos) log[fundos.disponivel() ? 'info' : 'warn']('fundos de textura', fundos.info());
  const renderer = new Renderer(cfg, app, net, secrets, fundos);
  const queue = new Queue({ concurrency: cfg.concurrency, max: cfg.queueMax, timeoutMs: cfg.jobTimeoutMs });
  // Reels: só no motor VivioMed (marca privada + ffmpeg na pasta do motor); fila própria, um vídeo por vez,
  // para um Reels nunca atrasar as imagens
  const reelsQueue = new Queue({ concurrency: 1, max: cfg.reelsQueueMax, timeoutMs: cfg.reelsTimeoutMs });

  // 1ª cópia do app
  let snap = app.loadLocal();
  if (!snap || !cfg.appPin) {
    const r = await app.fetchRemote();
    if (r.changed) { app.activate(r.snap); snap = r.snap; }
    else if (!snap) { app.activate(r.snap); snap = r.snap; }
  }
  if (!snap) throw new Error('não consegui obter uma cópia do app');
  await renderer.ensureBrowser();
  await renderer.useSnapshot(snap);
  const reels = new ReelsRenderer(cfg, renderer, marca, fundos);
  if (cfg.engine.protegido) log[reels.disponivel() ? 'info' : 'warn']('Reels', reels.info());
  log.info('app em uso', renderer.info().app);

  // atualização em segundo plano
  const updater = setInterval(async () => {
    if (stopping || cfg.appPin) return;
    try {
      const r = await app.fetchRemote();
      if (!r.changed) return;
      log.info('nova versão do app encontrada', { de: snap.version, para: r.snap.version, app: r.snap.meta.appVersion });
      // fumaça: desenha um cartão tipográfico WebDiet antes de trocar
      const probe = new Renderer(cfg, app, net, secrets, fundos);
      await probe.ensureBrowser();
      await probe.useSnapshot(r.snap);
      await probe.render({ type: 'cartao', spec: { tema: cfg.engine.protegido ? 'viviomed' : 'webdiet', capa: { tag: 'Teste', headline: 'Fumaça do *motor*', sub: 'ok' }, layout: 'tipografico' }, formats: ['jpg'], maxPreviews: 0 });
      await probe.close();
      app.activate(r.snap); snap = r.snap; await renderer.useSnapshot(snap);
      log.info('app atualizado', renderer.info().app); bridge.pushStatus();
    } catch (e) { log.warn('atualização do app adiada', { erro: e.message }); }
  }, Math.max(1, cfg.appCheckMinutes) * 60e3); updater.unref();

  const status = () => ({
    pronto: !!renderer.snap && !!renderer.browser,
    motor: cfg.engineId,
    versao: MOTOR_VERSION,
    ligado_desde: new Date(startedAt).toISOString(),
    ponte: bridge.online(),
    fila: queue.size(),
    fila_reels: reelsQueue.size(),
    formatos: ['carrossel', 'cartao', 'texto', 'story', 'foto'].concat(reels.disponivel() ? ['reels'] : []).concat(fundos && fundos.disponivel() ? ['fundo'] : []),
    fundos: fundos ? fundos.info() : undefined,
    reels: cfg.engine.protegido ? reels.info() : undefined,
    navegador: renderer.info(),
    rede: net.stats(),
  });

  async function render(job) {
    if (job.type === 'reels') {
      renderer.checkTheme(job.type, job.spec); // motor pessoal recusa (Reels é VivioMed)
      return reelsQueue.run((signal) => reels.render(job, signal));
    }
    return queue.run((signal) => renderer.render(job, signal));
  }

  const bridge = new Bridge({
    cfg, secrets, status,
    onJob: async (pedido) => {
      if (stopping) throw Object.assign(new Error('o motor está reiniciando; tente de novo em alguns segundos'), { code: 'ocupado' });
      const v = validateJob(pedido);
      if (!v.ok) throw Object.assign(new Error(v.erro), { code: 'entrada' });
      return render(v.job);
    },
  });

  const http = startLocalHttp({ cfg, status, render });
  bridge.start();
  setInterval(() => bridge.pushStatus(), 60000).unref();

  const stop = async (sig) => {
    if (stopping) return; stopping = true;
    log.info('desligando', { sinal: sig });
    clearInterval(updater); // a partir daqui onJob recusa pedido novo; os em andamento terminam e são entregues
    try { http.close(); } catch (e) {}
    await Promise.race([Promise.all([queue.drain(), reelsQueue.drain()]), new Promise((r) => setTimeout(r, Math.max(cfg.jobTimeoutMs, cfg.reelsTimeoutMs) + 2000))]);
    bridge.stop(); await renderer.close(); log.info('motor desligado'); await closeLog();
    process.exit(0);
  };
  process.on('SIGINT', () => stop('SIGINT'));
  process.on('SIGTERM', () => stop('SIGTERM'));
  // Windows: o supervisor pede a parada pelo canal IPC (SIGTERM lá é encerramento à força)
  process.on('message', (m) => { if (m && m.cmd === 'desligar') stop('supervisor'); });
  process.on('disconnect', () => stop('supervisor sumiu'));
  log.info('motor pronto', status());
}

main().catch(async (e) => { try { log.error('motor não subiu', { erro: e.message, stack: e.stack }); } catch (_) {} console.error(e); process.exit(1); });
