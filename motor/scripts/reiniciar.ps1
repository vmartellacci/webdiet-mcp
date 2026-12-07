# Reinício elegante (sem perder pedidos em andamento). Se estiver parado, liga.
. "$PSScriptRoot\comum.ps1"; Ler-Config
if (-not (Rodando)) { & "$PSScriptRoot\iniciar.ps1"; exit $LASTEXITCODE }
New-Item -ItemType File -Force -Path (Join-Path $script:Estado 'reiniciar.pedido') | Out-Null
Start-Sleep -Seconds 3
$s = Esperar-Saude 90
if (-not $s) { Aviso 'não voltou em 90 s; veja scripts\logs.ps1'; exit 1 }
Ok 'motor reiniciado'; Mostrar-Status $s
