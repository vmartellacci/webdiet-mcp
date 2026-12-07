# Acompanha o log do motor ao vivo (Ctrl+C para sair). -Supervisor mostra o log do supervisor.
param([switch]$Supervisor, [int]$Linhas = 40)
. "$PSScriptRoot\comum.ps1"
$dir = Join-Path $script:Estado 'logs'
$f = if ($Supervisor) { Join-Path $dir 'supervisor.log' } else { (Get-ChildItem $dir -Filter 'motor-*.log' | Sort-Object LastWriteTime | Select-Object -Last 1).FullName }
if (-not $f -or -not (Test-Path $f)) { Falha 'nenhum log ainda' }
Escreva "log: $f  (Ctrl+C para sair)" Cyan
Get-Content $f -Tail $Linhas -Wait -Encoding UTF8
