// Segredos do motor: o segredo compartilhado com o Worker (MOTOR_SECRET) e a senha do tema VivioMed.
// Windows: arquivo segredos\motor.dpapi cifrado com DPAPI do Windows (escopo da máquina + entropia própria),
//          dentro da pasta do usuário (só ele, o SYSTEM e administradores leem). Abre-se via PowerShell, pelo pipe,
//          sem passar por linha de comando nem por log.
// Outros sistemas (testes no box): variáveis MOTOR_SECRET / MOTOR_VIVIOMED_SENHA ou arquivos *_FILE.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { redact } from './log.js';

export const dpapiEntropy = (id) => 'motor-webdiet/v2/' + id; // entropia própria por motor: um cofre não abre com a do outro
const PS_UNPROTECT = `
# lê do pipe: 1ª linha = arquivo, 2ª = entropia
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
$p = [Console]::In.ReadLine()
$b = [IO.File]::ReadAllBytes($p)
$e = [Text.Encoding]::UTF8.GetBytes([Console]::In.ReadLine())
$u = [Security.Cryptography.ProtectedData]::Unprotect($b, $e, [Security.Cryptography.DataProtectionScope]::LocalMachine)
[Console]::Out.Write([Convert]::ToBase64String($u))
`;

function unprotectWindows(file, entropy) {
  return new Promise((resolve, reject) => {
    const ps = execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', PS_UNPROTECT],
      { windowsHide: true, timeout: 20000, maxBuffer: 1 << 20 }, (err, stdout) => {
        if (err) return reject(new Error('não consegui abrir os segredos (DPAPI)'));
        try { resolve(JSON.parse(Buffer.from(stdout.trim(), 'base64').toString('utf8'))); } catch (e) { reject(new Error('segredos corrompidos')); }
      });
    ps.stdin.end(file + '\n' + entropy + '\n');
  });
}
const readMaybe = (f) => { try { return f ? fs.readFileSync(f, 'utf8').trim() : ''; } catch (e) { return ''; } };

export async function loadSecrets(cfg) {
  let s = {};
  const dp = path.join(cfg.stateDir, 'segredos', 'motor.dpapi');
  if (process.platform === 'win32' && fs.existsSync(dp)) s = await unprotectWindows(dp, dpapiEntropy(cfg.engineId));
  if (s.motor && s.motor !== cfg.engineId) throw new Error(`o cofre de segredos é do motor ${s.motor}, não do ${cfg.engineId}`);
  const engineSecret = s.engineSecret || process.env.MOTOR_SECRET || readMaybe(process.env.MOTOR_SECRET_FILE);
  // A senha do tema protegido só existe no motor VivioMed. O motor pessoal NUNCA a carrega, mesmo que alguém a coloque lá.
  let viviomedSenha = '';
  if (cfg.engine.protegido) viviomedSenha = s.viviomedSenha || process.env.MOTOR_VIVIOMED_SENHA || readMaybe(process.env.MOTOR_VIVIOMED_SENHA_FILE);
  redact(engineSecret); redact(viviomedSenha); if (s.viviomedSenha) redact(s.viviomedSenha);
  s = null;
  return { engineSecret, viviomedSenha, fonte: fs.existsSync(dp) && process.platform === 'win32' ? 'dpapi' : 'ambiente' };
}
