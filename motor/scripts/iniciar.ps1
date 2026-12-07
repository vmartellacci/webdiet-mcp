# Liga o motor (pela Tarefa Agendada) e espera ficar pronto.
. "$PSScriptRoot\comum.ps1"; Ler-Config
if (Rodando) { Ok 'o motor já está ligado'; Mostrar-Status (Saude); exit 0 }
Start-ScheduledTask -TaskName $script:Tarefa
$s = Esperar-Saude 90
if (-not $s) { Aviso 'não ficou pronto em 90 s; veja scripts\logs.ps1'; exit 1 }
Mostrar-Status $s
