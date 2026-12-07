<#
  Instala UM motor de imagens neste PC (sem precisar de administrador). Qual motor = a pasta onde o codigo esta:
    C:\Users\<voce>\motor-viviomed\codigo  -> motor VivioMed (so o tema VivioMed; guarda a senha do tema)
    C:\Users\<voce>\motor-pessoal\codigo   -> motor pessoal (todo o resto; recusa VivioMed e nunca tem a senha)
  Uso (PowerShell, dentro de ...\motor-<nome>\codigo\motor):
    powershell -ExecutionPolicy Bypass -File scripts\instalar.ps1
    powershell -ExecutionPolicy Bypass -File scripts\instalar.ps1 -Segredos C:\caminho\segredos.json   (o arquivo e apagado depois)
    powershell -ExecutionPolicy Bypass -File scripts\instalar.ps1 -Marca C:\caminho\marca.zip   (so VivioMed: pacote PRIVADO da marca, para o Reels)
  O que faz: confere Node/Chrome, instala as dependencias, guarda os segredos cifrados (DPAPI),
  cria a Tarefa Agendada do motor (liga sozinho ao entrar no Windows e volta se cair) e liga o motor.
#>
param([string]$Segredos = '', [string]$Marca = '', [switch]$SemIniciar)
. "$PSScriptRoot\comum.ps1"
Ler-Config
Escreva ("`nMotor de imagens - instalacao do {0}" -f $script:NomeMotor) Cyan
Escreva ("  codigo: {0}`n  estado: {1}" -f $script:Motor, $script:Estado)

# 1) pre-requisitos
$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) { Falha 'Node.js nao encontrado (instale a versao LTS em nodejs.org)' }
$nv = [version]((& $node -v).TrimStart('v'))
if ($nv.Major -lt 20) { Falha "Node $nv e antigo: precisa do 20 ou mais novo" }
Ok "Node $nv"
$chrome = @("$env:ProgramFiles\Google\Chrome\Application\chrome.exe", "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe", "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
$edge = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if ($chrome) { Ok 'Google Chrome encontrado' } elseif ($edge) { Aviso 'Chrome nao encontrado: o motor vai usar o Edge' } else { Falha 'nem Chrome nem Edge encontrados' }

# 2) pastas de estado (fora do codigo: atualizar nunca apaga logs, cache nem segredos)
foreach ($d in @('', 'logs', 'cache', 'segredos', 'testes')) { New-Item -ItemType Directory -Force -Path (Join-Path $script:Estado $d) | Out-Null }
$seg = Join-Path $script:Estado 'segredos'
# so este usuario, o SYSTEM e os administradores enxergam a pasta de segredos
& icacls $seg /inheritance:r /grant:r "$($env:USERNAME):(OI)(CI)F" "*S-1-5-18:(OI)(CI)F" "*S-1-5-32-544:(OI)(CI)F" | Out-Null
Ok 'pastas de estado prontas (segredos com acesso restrito)'

# 3) dependencias
Push-Location $script:Motor
try {
  $env:PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD = '1'
  & npm ci --omit=dev --no-audit --no-fund --no-update-notifier --loglevel=error
  if ($LASTEXITCODE -ne 0) { Falha 'npm ci falhou' }
  & $node scripts\check.mjs | Out-Null; if ($LASTEXITCODE -ne 0) { Falha 'node --check falhou' }
  & $node test\unit.mjs | Out-Null; if ($LASTEXITCODE -ne 0) { Falha 'testes unitarios falharam' }
} finally { Pop-Location }
Ok 'dependencias instaladas e testes unitarios ok'

# 4) segredos (DPAPI escopo da maquina + entropia propria; o arquivo so abre neste PC)
Add-Type -AssemblyName System.Security
$dp = Join-Path $seg 'motor.dpapi'
$obj = $null
if ($Segredos) {
  if (-not (Test-Path $Segredos)) { Falha "arquivo de segredos nao encontrado: $Segredos" }
  $obj = Get-Content $Segredos -Raw | ConvertFrom-Json
} elseif (-not (Test-Path $dp)) {
  Escreva ("  Cole o segredo do {0} (o MOTOR_SECRET_{1} do Worker){2}:" -f $script:NomeMotor, $script:MotorId.ToUpper(), $(if ($script:Protegido) { ' e a senha do tema VivioMed' } else { '' })) Yellow
  $a = Read-Host '  segredo do motor' -AsSecureString
  $u = { param($s) [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)) }
  $senha = ''; if ($script:Protegido) { $senha = & $u (Read-Host '  senha do tema VivioMed' -AsSecureString) }
  $obj = [pscustomobject]@{ engineSecret = (& $u $a); viviomedSenha = $senha }
}
if ($obj) {
  if (-not $obj.engineSecret -or $obj.engineSecret.Length -lt 32) { Falha 'segredo do motor ausente ou curto demais' }
  if ($script:Protegido -and -not $obj.viviomedSenha) { Falha 'o motor VivioMed precisa da senha do tema' }
  # o motor pessoal NUNCA guarda a senha do VivioMed, mesmo que ela venha no arquivo
  $guardar = [ordered]@{ motor = $script:MotorId; engineSecret = [string]$obj.engineSecret }
  if ($script:Protegido) { $guardar.viviomedSenha = [string]$obj.viviomedSenha } elseif ($obj.viviomedSenha) { Aviso 'a senha do VivioMed veio no arquivo e foi IGNORADA (motor pessoal)' }
  $json = ([pscustomobject]$guardar | ConvertTo-Json -Compress)
  $bytes = [Text.Encoding]::UTF8.GetBytes($json)
  $cif = [Security.Cryptography.ProtectedData]::Protect($bytes, [Text.Encoding]::UTF8.GetBytes($script:Entropia), [Security.Cryptography.DataProtectionScope]::LocalMachine)
  [IO.File]::WriteAllBytes($dp, $cif)
  [Array]::Clear($bytes, 0, $bytes.Length); $json = $null; $obj = $null
  if ($Segredos) {
    $len = (Get-Item $Segredos).Length; [IO.File]::WriteAllBytes($Segredos, (New-Object byte[] $len)); Remove-Item $Segredos -Force
    Ok 'segredos cifrados (DPAPI) e o arquivo em texto foi sobrescrito e apagado'
  } else { Ok 'segredos cifrados (DPAPI)' }
} elseif (Test-Path $dp) { Ok 'segredos ja guardados (mantidos)' } else { Falha 'sem segredos' }

# 4b) Reels (so o motor VivioMed): ffmpeg fixo e conferido + pacote privado da marca (nunca vem do git)
if ($script:Protegido) {
  & "$PSScriptRoot\baixar-ffmpeg.ps1" -Pasta $script:Estado
  if ($LASTEXITCODE -ne 0) { Aviso 'ffmpeg nao instalado: o motor funciona, mas sem Reels' } else { Ok 'ffmpeg pronto (Reels)' }
  if ($Marca) {
    if (-not (Test-Path $Marca)) { Falha "pacote da marca nao encontrado: $Marca" }
    $dm = Join-Path $script:Estado 'marca'; New-Item -ItemType Directory -Force -Path $dm | Out-Null
    if ($Marca -like '*.zip') { Expand-Archive -Path $Marca -DestinationPath $dm -Force } else { Copy-Item -Force -Path (Join-Path $Marca '*') -Destination $dm }
    & icacls $dm /inheritance:r /grant:r "$($env:USERNAME):(OI)(CI)F" "*S-1-5-18:(OI)(CI)F" "*S-1-5-32-544:(OI)(CI)F" | Out-Null
    Ok 'pacote da marca copiado (acesso restrito)'
  }
  if (-not (Test-Path (Join-Path $script:Estado 'marca\manifest.json'))) { Aviso 'sem a pasta marca: o motor funciona, mas sem Reels (rode de novo com -Marca)' }
} elseif ($Marca) { Falha 'o motor pessoal nao recebe a marca VivioMed' }

# 5) Tarefa Agendada: liga ao entrar no Windows, sem janela (conhost --headless), volta se cair
$sup = Join-Path $script:Motor 'src\supervisor.js'
$acao = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\conhost.exe" -Argument ("--headless `"{0}`" `"{1}`"" -f $node, $sup) -WorkingDirectory $script:Motor
$gat  = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$gat.Delay = 'PT20S'   # deixa a rede subir
$prin = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
$conf = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew
$conf.DisallowStartIfOnBatteries = $false
Register-ScheduledTask -TaskName $script:Tarefa -Action $acao -Trigger $gat -Principal $prin -Settings $conf -Description ("{0} (artes finais para o MCP). Pasta: {1}. Scripts em codigo\motor\scripts." -f $script:NomeMotor, $script:Estado) -Force | Out-Null
Ok "Tarefa Agendada '$($script:Tarefa)' criada (liga ao entrar no Windows; reinicia se cair)"

if ($SemIniciar) { Escreva "`nInstalado. Para ligar: scripts\iniciar.ps1" Cyan; exit 0 }
if (Rodando) { & "$PSScriptRoot\reiniciar.ps1"; exit $LASTEXITCODE }
Start-ScheduledTask -TaskName $script:Tarefa
$s = Esperar-Saude 90
if (-not $s) { Aviso 'o motor nao respondeu em 90 s; veja scripts\logs.ps1'; exit 1 }
Mostrar-Status $s
Escreva "`nPronto. O motor fica ligado sozinho. Comandos: scripts\status.ps1 - parar.ps1 - iniciar.ps1 - reiniciar.ps1 - logs.ps1 - atualizar.ps1" Cyan
