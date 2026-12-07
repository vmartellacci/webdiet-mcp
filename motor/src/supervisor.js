// Supervisor do motor (é ele que a Tarefa Agendada do Windows inicia).
// - Uma instância só por PC (trava em <estado>\motor.trava com o PID; trava de processo morto é retomada).
// - Se o motor cair, sobe de novo (espera crescente; 10 quedas em 10 min → pausa de 5 min).
// - Parada e reinício ELEGANTES também no Windows (onde não existe SIGTERM de verdade): os scripts criam
//   <estado>\parar.pedido ou <estado>\reiniciar.pedido; o supervisor avisa o motor pelo canal IPC, o motor
//   termina os pedidos em andamento, fecha o Chrome e sai. Só depois de 45 s sem sair é que ele é encerrado à força.
// - Registro próprio em logs\supervisor.log (com rotação simples por tamanho).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stateDir } from './config.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MAIN = path.join(HERE, 'main.js');
const DIR = stateDir();
const LOCK = path.join(DIR, 'motor.trava');
const STOP = path.join(DIR, 'parar.pedido');
const RESTART = path.join(DIR, 'reiniciar.pedido');
const LOGF = path.join(DIR, 'logs', 'supervisor.log');
fs.mkdirSync(path.join(DIR, 'logs'), { recursive: true });

function slog(msg, extra) {
  const line = JSON.stringify(Object.assign({ t: new Date().toISOString(), msg }, extra || {})) + '\n';
  try { if (fs.existsSync(LOGF) && fs.statSync(LOGF).size > 5 * 1024 * 1024) fs.renameSync(LOGF, LOGF + '.1'); fs.appendFileSync(LOGF, line); } catch (e) {}
  if (process.stdout.isTTY) process.stdout.write(line);
}
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
function takeLock() {
  for (let i = 0; i < 2; i++) {
    try { fs.writeFileSync(LOCK, String(process.pid), { flag: 'wx' }); return true; }
    catch (e) {
      if (e.code !== 'EEXIST') throw e;
      const pid = parseInt(fs.readFileSync(LOCK, 'utf8'), 10);
      if (pid && pid !== process.pid && alive(pid)) return false;
      try { fs.unlinkSync(LOCK); } catch (_) {}
    }
  }
  return false;
}
if (!takeLock()) { slog('supervisor: já existe um motor rodando neste PC; saindo'); process.exit(0); }
const releaseLock = () => { try { if (fs.readFileSync(LOCK, 'utf8').trim() === String(process.pid)) fs.unlinkSync(LOCK); } catch (e) {} };
for (const f of [STOP, RESTART]) try { fs.unlinkSync(f); } catch (e) {}

let child = null, stopping = false, restarting = false, hits = [], killTimer = null;
function start() {
  if (stopping) return;
  slog('supervisor: subindo o motor');
  child = spawn(process.execPath, [MAIN], { stdio: ['ignore', 'ignore', 'pipe', 'ipc'], env: process.env, windowsHide: true });
  let errTail = '';
  child.stderr.on('data', (d) => { errTail = (errTail + d).slice(-2000); });
  child.on('exit', (code, signal) => {
    clearTimeout(killTimer); child = null;
    if (stopping) { slog('supervisor: motor parado', { code }); releaseLock(); process.exit(0); }
    if (restarting) { restarting = false; slog('supervisor: reiniciando o motor (pedido)'); return start(); }
    const now = Date.now(); hits = hits.filter((t) => now - t < 10 * 60e3); hits.push(now);
    const wait = hits.length >= 10 ? 5 * 60e3 : Math.min(30000, Math.round(1000 * Math.pow(1.5, hits.length)));
    slog('supervisor: motor caiu; subindo de novo', { code, signal, espera_ms: wait, quedas_10min: hits.length, stderr: errTail.split('\n').slice(-6).join('\n') });
    setTimeout(start, wait);
  });
}
function gracefulChild() {
  if (!child) return false;
  try { child.send({ cmd: 'desligar' }); } catch (e) { child.kill(); }
  killTimer = setTimeout(() => { if (child) { slog('supervisor: motor não saiu em 45 s; encerrando à força'); child.kill('SIGKILL'); } }, 45000);
  return true;
}
function stop(why) {
  if (stopping) return; stopping = true; slog('supervisor: parando', { motivo: why });
  if (!gracefulChild()) { releaseLock(); process.exit(0); }
}
process.on('SIGINT', () => stop('SIGINT')); process.on('SIGTERM', () => stop('SIGTERM'));
process.on('exit', releaseLock);
setInterval(() => {
  if (fs.existsSync(STOP)) { try { fs.unlinkSync(STOP); } catch (e) {} stop('parar.pedido'); }
  else if (fs.existsSync(RESTART)) { try { fs.unlinkSync(RESTART); } catch (e) {} if (!restarting && child) { restarting = true; slog('supervisor: reinício elegante pedido'); gracefulChild(); } }
}, 1000);
start();
