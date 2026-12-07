<#
  OPCIONAL (precisa de administrador; 1 clique no UAC): faz o motor ligar quando o PC liga,
  mesmo antes de alguem entrar no Windows. Sem isso o motor liga ao entrar no Windows (ja configurado).
  Uso: clique com o botao direito no PowerShell > "Executar como administrador" e rode:
    powershell -ExecutionPolicy Bypass -File C:\Users\marte\motor-viviomed\codigo\motor\scripts\ligar-sem-login-admin.ps1 -Usuario marte
#>
param([string]$Usuario = $env:USERNAME)
. "$PSScriptRoot\comum.ps1"
$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) { Falha 'abra o PowerShell como administrador' }
$node = (Get-Command node).Source
$sup = Join-Path $script:Motor 'src\supervisor.js'
if (-not (Test-Path $sup)) { Falha "motor nao encontrado em $sup" }
$acao = New-ScheduledTaskAction -Execute $node -Argument ("`"{0}`"" -f $sup) -WorkingDirectory (Split-Path -Parent (Split-Path -Parent $sup))
$gat  = New-ScheduledTaskTrigger -AtStartup; $gat.Delay = 'PT45S'
# S4U: roda como o proprio usuario, sem guardar senha, sem janela (sessao 0), sem privilegio de administrador
$prin = New-ScheduledTaskPrincipal -UserId "$env:COMPUTERNAME\$Usuario" -LogonType S4U -RunLevel Limited
$conf = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName ($script:Tarefa + '-Inicializacao') -Action $acao -Trigger $gat -Principal $prin -Settings $conf -Description ("{0}: liga junto com o PC (antes do login). A trava do motor impede duas copias." -f $script:NomeMotor) -Force | Out-Null
Ok "tarefa '$($script:Tarefa)-Inicializacao' criada: o motor liga junto com o PC, mesmo sem login"
