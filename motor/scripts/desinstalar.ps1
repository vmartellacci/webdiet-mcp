# Para o motor e remove a Tarefa Agendada. NÃO apaga a pasta de estado (logs, cache, segredos) nem o código.
. "$PSScriptRoot\comum.ps1"; Ler-Config
& "$PSScriptRoot\parar.ps1"
Unregister-ScheduledTask -TaskName $script:Tarefa -Confirm:$false -ErrorAction SilentlyContinue
Unregister-ScheduledTask -TaskName ($script:Tarefa + '-Inicializacao') -Confirm:$false -ErrorAction SilentlyContinue
Ok 'Tarefa Agendada removida'
Escreva ("Para apagar tudo de vez, apague à mão a pasta {0} (código, segredos, logs e cache deste motor)" -f $script:Estado) Yellow
