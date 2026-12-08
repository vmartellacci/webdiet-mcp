// Configuração do motor. Tudo que não é segredo mora em motor.config.json (ao lado da pasta "codigo")
// ou em variáveis de ambiente; segredos vêm de secrets.js (DPAPI no Windows). Valores padrão seguros.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

export const MOTOR_VERSION = '1.3.0';
const HERE = path.dirname(fileURLToPath(import.meta.url));
export const CODE_DIR = path.resolve(HERE, '..');

// Cada motor é uma instalação isolada: C:\Users\<user>\motor-viviomed  ou  C:\Users\<user>\motor-pessoal,
// com o PRÓPRIO código em <pasta>\codigo\motor, os próprios segredos, logs, cache, porta e Tarefa Agendada.
// O nome do motor sai da pasta onde o código está (ou de MOTOR_ID nos testes); nada é compartilhado.
export const ENGINES = {
  viviomed: { temas: ['viviomed'], porta: 47615, tarefa: 'Motor-VivioMed', protegido: true },
  pessoal: { temas: null, recusa: ['viviomed'], porta: 47616, tarefa: 'Motor-Pessoal', protegido: false },
};
function installDir() { const d = path.resolve(CODE_DIR, '..', '..'); return /^motor-(viviomed|pessoal)$/i.test(path.basename(d)) ? d : null; }
export function engineId() {
  const id = String(process.env.MOTOR_ID || (installDir() ? path.basename(installDir()).slice(6) : '')).toLowerCase();
  if (!ENGINES[id]) throw new Error('motor sem nome: instale em ...\\motor-viviomed ou ...\\motor-pessoal, ou defina MOTOR_ID');
  return id;
}
// Pasta de estado (logs, cache, segredos): a própria pasta da instalação, fora do código ("atualizar" nunca apaga nada disso).
export function stateDir() {
  if (process.env.MOTOR_HOME) return path.resolve(process.env.MOTOR_HOME);
  return installDir() || path.join(os.homedir(), 'motor-' + engineId());
}

const DEFAULTS = {
  workerUrl: 'https://webdiet-mcp.vmartellacci.workers.dev',
  appUrl: 'https://vmartellacci.github.io/texto-no-traco/',
  appFiles: ['index.html', 'gerador.js', 'gerador-ui.js', 'spec.js', 'vault.js', 'pack.js', 'manifest.json', 'icon.svg'],
  appPin: null,              // null = acompanha o site publicado; "<hash>" = fica numa versão já baixada
  appCheckMinutes: 5,        // de quanto em quanto tempo confere se o site mudou
  concurrency: 3,            // artes renderizando ao mesmo tempo
  warmPages: 2,              // páginas pré-aquecidas por modo (com e sem tema protegido)
  queueMax: 30,              // pedidos esperando na fila (acima disso: "ocupado")
  jobTimeoutMs: 40000,       // tempo máximo de um pedido (abrir + desenhar + enviar)
  reelsTimeoutMs: 80000,     // Reels: quadros + ffmpeg (o Worker espera até 85 s)
  reelsQueueMax: 3,          // Reels esperando (um por vez)
  ffmpegPath: null,          // null = <pasta do motor>\ffmpeg\ffmpeg.exe (scripts\baixar-ffmpeg.ps1)
  previewWidth: 480,         // largura das prévias que vão dentro da resposta do MCP
  maxPreviews: 4,
  jpegQuality: 0.92,         // mesma qualidade do botão Publicar do app (o Instagram só aceita JPEG)
  browserChannel: 'chrome',  // Chrome instalado; 'msedge' como reserva
  photoCacheMB: 400,
  fundosDir: null,           // biblioteca de fundos de textura (indice.json + JPEG), pré-gerada no ComfyUI; null = <pasta do motor>\fundos se existir
  logKeepDays: 14,
  logMaxMB: 20,
};

export function loadConfig() {
  const dir = stateDir();
  let file = {};
  const p = path.join(dir, 'motor.config.json');
  try { file = JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw new Error('motor.config.json inválido: ' + e.message); }
  const env = {};
  if (process.env.MOTOR_WORKER_URL) env.workerUrl = process.env.MOTOR_WORKER_URL;
  if (process.env.MOTOR_APP_URL) env.appUrl = process.env.MOTOR_APP_URL;
  if (process.env.MOTOR_CONCURRENCY) env.concurrency = +process.env.MOTOR_CONCURRENCY;
  if (process.env.MOTOR_HTTP_PORT) env.httpPort = +process.env.MOTOR_HTTP_PORT;
  if (process.env.MOTOR_BROWSER_PATH) env.browserPath = process.env.MOTOR_BROWSER_PATH;
  if (process.env.MOTOR_BROWSER_CHANNEL) env.browserChannel = process.env.MOTOR_BROWSER_CHANNEL;
  if (process.env.MOTOR_APP_DIR) env.appDir = process.env.MOTOR_APP_DIR;
  if (process.env.MOTOR_FFMPEG) env.ffmpegPath = process.env.MOTOR_FFMPEG;
  if (process.env.MOTOR_MARCA_DIR) env.marcaDir = process.env.MOTOR_MARCA_DIR;
  if (process.env.MOTOR_FUNDOS_DIR) env.fundosDir = process.env.MOTOR_FUNDOS_DIR;
  if (process.env.MOTOR_OFFLINE === '1') env.offline = true; // só local (testes): não conecta no Worker
  const c = Object.assign({}, DEFAULTS, file, env);
  c.stateDir = dir;
  if (!c.fundosDir && fs.existsSync(path.join(dir, 'fundos', 'indice.json'))) c.fundosDir = path.join(dir, 'fundos');
  if (c.fundosDir) c.fundosDir = path.resolve(String(c.fundosDir));
  c.engineId = engineId(); c.engine = ENGINES[c.engineId];
  if (!c.httpPort) c.httpPort = c.engine.porta; // painel local: só 127.0.0.1 (portas incomuns: 8787 é a do wrangler dev)
  c.concurrency = Math.max(1, Math.min(8, c.concurrency | 0));
  c.warmPages = Math.max(0, Math.min(6, c.warmPages | 0));
  c.appUrl = c.appUrl.replace(/#.*$/, '').replace(/\/?$/, '/');
  c.workerUrl = c.workerUrl.replace(/\/$/, '');
  for (const d of ['logs', 'cache', 'cache/app', 'cache/rede', 'segredos']) fs.mkdirSync(path.join(dir, d), { recursive: true });
  return c;
}
