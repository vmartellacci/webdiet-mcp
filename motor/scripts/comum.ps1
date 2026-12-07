# (arquivo em ASCII de proposito: o PowerShell 5.1 le .ps1 sem BOM como ANSI)
# Funcoes comuns dos scripts do motor (carregado com ". $PSScriptRoot\comum.ps1").
$ErrorActionPreference = 'Stop'
# Cada motor e uma instalacao isolada: ...\motor-viviomed\codigo\motor  ou  ...\motor-pessoal\codigo\motor.
# O nome do motor vem da pasta; porta, Tarefa Agendada, cofre de segredos, logs e cache sao todos dele.
$script:Motor    = Split-Path -Parent $PSScriptRoot                     # ...\motor-<nome>\codigo\motor
$script:Estado   = Split-Path -Parent (Split-Path -Parent $script:Motor) # ...\motor-<nome>
$script:MotorId  = ((Split-Path -Leaf $script:Estado) -replace '^motor-', '').ToLower()
$cfgMotores = @{ viviomed = @{ Porta = 47615; Tarefa = 'Motor-VivioMed'; Nome = 'motor VivioMed'; Protegido = $true }; pessoal = @{ Porta = 47616; Tarefa = 'Motor-Pessoal'; Nome = 'motor pessoal'; Protegido = $false } }
if (-not $cfgMotores.ContainsKey($script:MotorId)) { Write-Host ("  XX  o codigo precisa estar em ...\motor-viviomed\codigo ou ...\motor-pessoal\codigo (esta em {0})" -f $script:Motor) -ForegroundColor Red; exit 1 }
$script:Porta     = $cfgMotores[$script:MotorId].Porta
$script:Tarefa    = $cfgMotores[$script:MotorId].Tarefa
$script:NomeMotor = $cfgMotores[$script:MotorId].Nome
$script:Protegido = $cfgMotores[$script:MotorId].Protegido
$script:Entropia  = 'motor-webdiet/v2/' + $script:MotorId

function Escreva([string]$texto, [string]$cor = 'Gray') { Write-Host $texto -ForegroundColor $cor }
function Ok([string]$t)    { Write-Host ('  OK  ' + $t) -ForegroundColor Green }
function Aviso([string]$t) { Write-Host ('  !!  ' + $t) -ForegroundColor Yellow }
function Falha([string]$t) { Write-Host ('  XX  ' + $t) -ForegroundColor Red; exit 1 }

function Ler-Config {
  $p = Join-Path $script:Estado 'motor.config.json'
  if (Test-Path $p) { try { $c = Get-Content $p -Raw | ConvertFrom-Json; if ($c.httpPort) { $script:Porta = [int]$c.httpPort } } catch { } }
}
function Saude {
  try { return Invoke-RestMethod -Uri ("http://127.0.0.1:{0}/health" -f $script:Porta) -TimeoutSec 4 -UseBasicParsing } catch { return $null }
}
function Esperar-Saude([int]$segundos = 60) {
  $fim = (Get-Date).AddSeconds($segundos)
  while ((Get-Date) -lt $fim) { $s = Saude; if ($s -and $s.pronto) { return $s }; Start-Sleep -Milliseconds 800 }
  return $null
}
function Rodando {
  $t = Join-Path $script:Estado 'motor.trava'
  if (-not (Test-Path $t)) { return $false }
  $procId = 0; [void][int]::TryParse((Get-Content $t -Raw).Trim(), [ref]$procId)
  return [bool]($procId -and (Get-Process -Id $procId -ErrorAction SilentlyContinue))
}
function Esperar-Parar([int]$segundos = 60) {
  $fim = (Get-Date).AddSeconds($segundos)
  while ((Get-Date) -lt $fim) { if (-not (Rodando)) { return $true }; Start-Sleep -Milliseconds 500 }
  return $false
}
function Mostrar-Status($s) {
  if (-not $s) { Aviso 'motor nao respondeu no painel local'; return }
  $app = $s.navegador.app
  Ok ("{0} v{1} pronto - ponte com o Worker: {2}" -f $script:NomeMotor, $s.versao, $(if ($s.ponte) { 'LIGADA' } else { 'desligada' }))
  Ok ("app {0} (copia {1}) - Chrome {2} - VivioMed: {3}" -f $app.versao, $app.copia, $s.navegador.navegador, $(if ($s.navegador.temaProtegido) { 'destravado' } else { 'indisponivel' }))
  Ok ("fila: {0} rodando, {1} esperando - feitos {2}, falhas {3}" -f $s.fila.rodando, $s.fila.esperando, $s.fila.feitos, $s.fila.falhas)
  if ($s.formatos) { Ok ("formatos: {0}" -f ($s.formatos -join ', ')) }
  if ($s.reels) { if ($s.reels.disponivel) { Ok ("Reels: pronto ({0})" -f $s.reels.ffmpeg) } else { Aviso ("Reels desligado: {0}" -f $s.reels.motivo) } }
}
