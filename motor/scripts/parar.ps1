# Para o motor com elegância: termina os pedidos em andamento, fecha o Chrome e sai.
. "$PSScriptRoot\comum.ps1"; Ler-Config
if (-not (Rodando)) { Ok 'o motor já está parado'; exit 0 }
New-Item -ItemType File -Force -Path (Join-Path $script:Estado 'parar.pedido') | Out-Null
if (Esperar-Parar 60) { Ok 'motor parado (as IAs voltam a receber só o link do app)' } else { Aviso 'não parou em 60 s; encerrando a tarefa'; Stop-ScheduledTask -TaskName $script:Tarefa -ErrorAction SilentlyContinue }
