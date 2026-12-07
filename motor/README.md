# Motores de imagens (no PC do Victor): VivioMed e pessoal

São **dois motores separados**, cada um com a própria pasta, código, segredo, cofre, porta, Tarefa Agendada, logs e cache:

| | Motor **VivioMed** | Motor **pessoal** |
|---|---|---|
| Pasta | `C:\Users\marte\motor-viviomed` | `C:\Users\marte\motor-pessoal` |
| Desenha | **só** o tema VivioMed | WebDiet, Nanquim, @vicmartellacci… (**recusa** VivioMed) |
| Senha do tema VivioMed | guardada (DPAPI) | **nunca** recebe nem guarda |
| Segredo no Worker | `MOTOR_SECRET_VIVIOMED` | `MOTOR_SECRET_PESSOAL` |
| Rotas no Worker | `/motor/viviomed/…` | `/motor/pessoal/…` |
| Painel local | `127.0.0.1:47615` | `127.0.0.1:47616` |
| Tarefa Agendada | `Motor-VivioMed` | `Motor-Pessoal` |

O MCP escolhe o motor pelo tema do post. Se um motor estiver desligado, só os posts **daquele** tema voltam a sair como link. A assinatura de um motor nunca autentica o outro, e isso é testado.

Cada motor desenha as **artes finais** dos posts (carrossel, cartão e Texto no Traço; WebDiet e VivioMed) com **o mesmo código do app** publicado. O resultado é igual, pixel a pixel, ao botão **Exportar PNG**, e o JPEG é o mesmo do botão **Publicar**. Ele entrega essas artes às IAs pelo MCP.

Quando o PC está desligado, nada quebra: as IAs recebem o **link do app** como antes, com um aviso.

```
IA (Claude/Cursor) ──MCP──▶ Worker (Cloudflare) ◀──WebSocket de saída── motor (este PC)
                                │  arquivos: /motor/img/<motor>/<id>/<n>.jpg (7 dias) │ Chrome sem tela
                                └──────────── upload assinado (HMAC) ◀────────────────┘ + cópia do app
```

---

## Receita de bolo: instalar (uma vez, ~5 min, sem administrador)

**Ingredientes:** Windows 10/11, Node.js 20 ou mais novo, Google Chrome (ou Edge) e Git. Você também precisa do **segredo daquele motor** (`MOTOR_SECRET_VIVIOMED` ou `MOTOR_SECRET_PESSOAL`, do Worker) e, **só para o VivioMed**, da **senha do tema VivioMed**.

O exemplo abaixo é o motor VivioMed. Para o pessoal, troque `motor-viviomed` por `motor-pessoal`.

1. Abra o **PowerShell** (não precisa ser como administrador).
2. Baixe o código:
   ```powershell
   git clone https://github.com/vmartellacci/webdiet-mcp "$env:USERPROFILE\motor-viviomed\codigo"
   cd "$env:USERPROFILE\motor-viviomed\codigo\motor"
   ```
3. Instale:
   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\instalar.ps1
   ```
   O script pede o segredo e a senha. O que você digita não aparece na tela, e os dois ficam guardados **cifrados** (DPAPI do Windows).
   Também dá para passar um arquivo com `-Segredos C:\caminho\segredos.json`, no formato `{"engineSecret":"…","viviomedSenha":"…"}`. O script **sobrescreve e apaga** esse arquivo depois de usar.
4. Pronto quando aparecer: `motor VivioMed v1.1.0 pronto · ponte com o Worker: LIGADA`.

A partir daí, o motor **liga sozinho** sempre que você entra no Windows (Tarefa Agendada "Motor-VivioMed", sem janela). Se cair, ele **volta sozinho**.

**Opcional: ligar junto com o PC, antes do login.** Precisa de 1 clique de administrador. Abra o PowerShell **como administrador** e rode:
```powershell
powershell -ExecutionPolicy Bypass -File C:\Users\marte\motor-viviomed\codigo\motor\scripts\ligar-sem-login-admin.ps1 -Usuario marte
```

## Dia a dia (dentro de `C:\Users\marte\motor-viviomed\codigo\motor`; cada motor tem os seus scripts)

| Quero… | Comando |
|---|---|
| ver se está tudo certo | `powershell -File scripts\status.ps1` |
| parar (as IAs voltam a receber só o link) | `powershell -File scripts\parar.ps1` |
| ligar | `powershell -File scripts\iniciar.ps1` |
| reiniciar sem perder pedidos | `powershell -File scripts\reiniciar.ps1` |
| ver o log ao vivo | `powershell -File scripts\logs.ps1` |
| atualizar o motor | `powershell -File scripts\atualizar.ps1` |
| remover a tarefa (não apaga nada) | `powershell -File scripts\desinstalar.ps1` |

* **O app se atualiza sozinho.** A cada 5 min o motor confere se o site mudou. Quando mudou, baixa a versão nova, desenha um post de teste e só então troca. Se o teste falhar, ele continua na versão anterior e registra no log.
* **Painel local** (só neste PC): http://127.0.0.1:47615/health (VivioMed) e http://127.0.0.1:47616/health (pessoal).
* **Pelo celular / IA:** a ferramenta `status_motor` do MCP diz se o motor está ligado. A tela **Conectar** do app também mostra.

## Testes

```powershell
node test\unit.mjs                 # validação, fila, log sem segredos, painel só-local, assinatura
node test\golden.mjs               # cada tipo × tema: motor == "Exportar PNG" do app, pixel a pixel (VivioMed destravado pela tela de senha)
node test\carga.mjs                # 10 pedidos ao mesmo tempo + fila cheia + prazo
node test\ponta-a-ponta.mjs        # no Worker de verdade: recusas sem autorização, artes pelo MCP (com a chave do MCP)
node test\ponta-a-ponta.mjs --esperado desligado   # com o motor parado: plano B (link + aviso)
```
O golden e a carga usam um motor próprio, dentro do teste, então não atrapalham o serviço. Para testar o próprio serviço, acrescente `--servico`. Os relatórios e as artes ficam em `C:\Users\marte\motor-viviomed\testes\`.

## Onde fica cada coisa

| Pasta | O quê |
|---|---|
| `…\motor-viviomed\codigo\motor` | código (git, cópia própria deste motor). `atualizar.ps1` só mexe aqui. |
| `…\motor-viviomed\segredos\motor.dpapi` | segredo do motor + senha do VivioMed, cifrados com DPAPI e entropia própria do motor. A pasta só é acessível por você, pelo SYSTEM e pelos administradores. No motor pessoal, só o segredo dele. |
| `…\motor-viviomed\logs` | `motor-AAAA-MM-DD.log` (JSON, 1 linha por evento; troca por dia e a cada 20 MB; guarda 14 dias) e `supervisor.log`. Nenhum segredo vai para o log. |
| `…\motor-viviomed\cache\app` | as 3 últimas cópias do app (para voltar atrás). |
| `…\motor-viviomed\cache\rede` | fontes e fotos já baixadas (até 400 MB). |
| `…\motor-viviomed\motor.config.json` | opcional: `concurrency`, `queueMax`, `jobTimeoutMs`, `httpPort`, `appPin`, … (valores em `src/config.js`) |

## Quando algo dá errado

| Sintoma | O que fazer |
|---|---|
| `status.ps1` diz "o Worker NÃO enxerga o motor" | `reiniciar.ps1`. Se continuar, veja `logs.ps1`. Se aparecer "o Worker recusou a conexão (401)", o relógio do PC está errado ou o segredo mudou: acerte a hora do Windows, ou rode `instalar.ps1` de novo com o segredo novo. |
| VivioMed "indisponível" | Trocaram a senha do tema. Rode `instalar.ps1` de novo, apague o `segredos\motor.dpapi` antes, e digite a senha nova. |
| Motor não liga ao entrar no Windows | Abra o Agendador de Tarefas e confira a tarefa "Motor-VivioMed". Ou rode `instalar.ps1` de novo, que não perde nada. |
| PC em bateria dorme e o motor some | É esperado. As IAs recebem o link do app até o PC acordar. Ligado na tomada, o PC está configurado para não dormir. |
