# Mostra se o motor esta ligado, a versao do app em uso, a fila e os ultimos eventos.
. "$PSScriptRoot\comum.ps1"; Ler-Config
$t = Get-ScheduledTask -TaskName $script:Tarefa -ErrorAction SilentlyContinue
if ($t) { Ok ("Tarefa Agendada: {0}" -f $t.State) } else { Aviso 'Tarefa Agendada nao existe (rode scripts\instalar.ps1)' }
if (Rodando) { Mostrar-Status (Saude) } else { Aviso 'motor parado' }
try { $w = (Invoke-RestMethod -Uri 'https://webdiet-mcp.vmartellacci.workers.dev/motor/status' -TimeoutSec 8 -UseBasicParsing).motores.($script:MotorId); if ($w.online) { Ok 'o Worker enxerga o motor: LIGADO' } else { Aviso 'o Worker NAO enxerga o motor (as IAs recebem so o link)' } } catch { Aviso 'nao consegui consultar o Worker' }
$log = Get-ChildItem (Join-Path $script:Estado 'logs') -Filter 'motor-*.log' -ErrorAction SilentlyContinue | Sort-Object LastWriteTime | Select-Object -Last 1
if ($log) {
  Escreva "`nUltimos eventos ($($log.Name)):"
  Get-Content $log.FullName -Tail 8 -Encoding UTF8 | ForEach-Object { try { $j = $_ | ConvertFrom-Json; $h = ([datetime]$j.t).ToLocalTime().ToString('dd/MM HH:mm:ss'); $extra = if ($j.erro) { ' - ' + $j.erro } elseif ($j.tempos) { ' - ' + ($j.tempos | ConvertTo-Json -Compress) } else { '' }; Escreva ("  {0} {1} {2}{3}" -f $h, $j.nivel, $j.msg, $extra) } catch { Escreva "  $_" } }
}
