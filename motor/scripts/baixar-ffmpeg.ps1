# Baixa o ffmpeg (build "essentials" do gyan.dev, publicado no GitHub GyanD/codexffmpeg) para a pasta do motor.
# Versao fixa e conferida por SHA-256: se o arquivo baixado nao bater, nada e instalado.
# Uso: powershell -ExecutionPolicy Bypass -File baixar-ffmpeg.ps1 [-Pasta C:\Users\<voce>\motor-viviomed] [-Forcar]
# Nao precisa de administrador: tudo fica em <Pasta>\ffmpeg (ffmpeg.exe e ffprobe.exe).
param([string]$Pasta = '', [switch]$Forcar)
$ErrorActionPreference = 'Stop'
$Versao = '9.1'
$Url = 'https://github.com/GyanD/codexffmpeg/releases/download/9.1/ffmpeg-9.1-essentials_build.zip'
$Sha256 = 'B9BBBB3ACECE000CBEEC994F856649354E52C773807841E78908374B24D658FD'
if (-not $Pasta) { $Pasta = (Resolve-Path (Join-Path $PSScriptRoot '..\..\..')).Path }
$Destino = Join-Path $Pasta 'ffmpeg'
$Exe = Join-Path $Destino 'ffmpeg.exe'
$Marca = Join-Path $Destino 'versao.txt'
if ((Test-Path $Exe) -and (Test-Path $Marca) -and -not $Forcar) {
  if ((Get-Content $Marca -Raw).Trim() -eq $Versao) { Write-Host "ffmpeg $Versao ja instalado em $Destino"; exit 0 }
}
New-Item -ItemType Directory -Force -Path $Destino | Out-Null
$Zip = Join-Path $env:TEMP ("ffmpeg-" + $Versao + "-" + [guid]::NewGuid().ToString('N') + ".zip")
$Tmp = Join-Path $env:TEMP ("ffmpeg-x-" + [guid]::NewGuid().ToString('N'))
try {
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  Write-Host "Baixando ffmpeg $Versao (cerca de 120 MB)..."
  $ProgressPreference = 'SilentlyContinue'
  Invoke-WebRequest -Uri $Url -OutFile $Zip -UseBasicParsing
  $h = (Get-FileHash -Algorithm SHA256 -Path $Zip).Hash
  if ($h -ne $Sha256) { throw "SHA-256 nao confere (veio $h). Nada foi instalado." }
  Write-Host 'SHA-256 conferido.'
  Expand-Archive -Path $Zip -DestinationPath $Tmp -Force
  $bin = Get-ChildItem -Path $Tmp -Recurse -Filter 'ffmpeg.exe' | Select-Object -First 1
  if (-not $bin) { throw 'ffmpeg.exe nao encontrado no pacote' }
  Copy-Item -Force (Join-Path $bin.DirectoryName 'ffmpeg.exe') $Destino
  Copy-Item -Force (Join-Path $bin.DirectoryName 'ffprobe.exe') $Destino
  $lic = Get-ChildItem -Path $Tmp -Recurse -Filter 'LICENSE*' | Select-Object -First 1
  if ($lic) { Copy-Item -Force $lic.FullName (Join-Path $Destino 'LICENSE.txt') }
  Set-Content -Path $Marca -Value $Versao -Encoding ASCII
  & $Exe -hide_banner -version | Select-Object -First 1
  Write-Host "ffmpeg pronto em $Destino"
} finally {
  Remove-Item -Force -ErrorAction SilentlyContinue $Zip
  Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $Tmp
}
