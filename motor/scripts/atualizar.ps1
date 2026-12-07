# Atualiza o codigo do motor (git pull), confere e reinicia com elegancia. Logs, cache e segredos ficam.
# O APP (desenho dos posts) se atualiza sozinho: o motor confere o site a cada 5 min e so troca depois de um teste.
. "$PSScriptRoot\comum.ps1"; Ler-Config
$repo = Split-Path -Parent $script:Motor
Push-Location $repo
try {
  $antes = (& git rev-parse HEAD).Trim()
  & git pull --ff-only --quiet; if ($LASTEXITCODE -ne 0) { Falha 'git pull falhou (ha mudancas locais?)' }
  $depois = (& git rev-parse HEAD).Trim()
  if ($antes -eq $depois) { Ok 'o motor ja esta na versao mais nova'; exit 0 }
  Ok ("codigo atualizado {0} -> {1}" -f $antes.Substring(0, 7), $depois.Substring(0, 7))
  Set-Location $script:Motor
  $env:PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD = '1'
  & npm ci --omit=dev --no-audit --no-fund --no-update-notifier --loglevel=error; if ($LASTEXITCODE -ne 0) { Falha 'npm ci falhou' }
  & node scripts\check.mjs | Out-Null; if ($LASTEXITCODE -ne 0) { & git -C $repo reset --hard $antes; Falha 'node --check falhou; voltei para a versao anterior' }
  & node test\unit.mjs | Out-Null; if ($LASTEXITCODE -ne 0) { & git -C $repo reset --hard $antes; Falha 'testes falharam; voltei para a versao anterior' }
} finally { Pop-Location }
if ($script:Protegido) { & "$PSScriptRoot\baixar-ffmpeg.ps1" -Pasta $script:Estado | Out-Null; if ($LASTEXITCODE -ne 0) { Aviso 'ffmpeg nao baixou: Reels fica desligado' } }
& "$PSScriptRoot\reiniciar.ps1"
