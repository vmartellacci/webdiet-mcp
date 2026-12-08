# Arquitetura do motor de imagens (1 página)

**Dois motores isolados.** O motor **VivioMed** fica em `C:\Users\marte\motor-viviomed` e desenha só o tema VivioMed. O motor **pessoal** fica em `C:\Users\marte\motor-pessoal`, desenha o resto e recusa VivioMed. Os dois não compartilham nada:
* Cada um tem cópia própria do código (o nome do motor vem da pasta) e processo, Tarefa Agendada e porta local próprios (47615 / 47616).
* Logs, cache do app e cofre DPAPI também são separados, e cada cofre usa uma entropia própria (`motor-webdiet/v2/<motor>`).
* No Worker, cada motor tem segredo próprio (`MOTOR_SECRET_VIVIOMED` ≠ `MOTOR_SECRET_PESSOAL`), Durable Object próprio (`idFromName('motor:<motor>')`), rotas `/motor/<motor>/…` e prefixo próprio no KV (`motor:<motor>:<uuid>/…`).
* O nome do motor entra em toda mensagem assinada, e o DO grava a qual motor pertence e recusa outro. Por isso, a credencial válida de um motor **não** abre o outro: isso é testado em `test/motor-isolamento.mjs` (Worker) e, ao vivo, em `ponta-a-ponta.mjs`.
* O motor pessoal **nunca** carrega a senha do VivioMed. O instalador a ignora, `loadSecrets` não a lê e o desenhador não deriva a chave nem tem páginas protegidas.
* O MCP escolhe o motor pelo tema (`engineFor`), e cada motor cai para o link de forma independente.

**Objetivo.** As IAs recebem as artes finais (JPEG 1080 para o Instagram; PNG se pedirem), idênticas às do app, sem nenhuma porta aberta no PC e sem quebrar nada quando o PC está desligado.

```
 Claude / Cursor ──(MCP, chave Bearer)──▶ Worker webdiet-mcp ──▶ Durable Object "MotorHub" (1 por motor)
                                            │   ▲                     │  WebSocket iniciado PELO PC (wss, saída)
                                            │   │ PUT /motor/arquivo   ▼  assinado: HMAC(segredo do motor, motor|ts|nonce)
                                            │   └──────────────── motor (PC do Victor, Node 20+)
                                            │      HMAC por arquivo      ├ supervisor (trava única, reinício, parada elegante)
                                            ▼                             ├ fila (3 simultâneos, 30 na fila, prazo 40 s)
                         KV: motor:<motor>:<uuid>/<n>.jpg (7 dias)                ├ Chrome sem tela (Playwright) + páginas pré-aquecidas
                         GET /motor/img/<motor>/<uuid>/<n>.jpg (público, id aleatório)  └ cópia do app publicada (servida na origem real)
```

**Por que WebSocket de saída e não Cloudflare Tunnel.** A conta não tem domínio próprio, e um túnel nomeado precisa de um. O PC não tem `cloudflared` nem direitos de administrador. Com WebSocket de saída, o PC não tem **nenhuma superfície de entrada**: nada escuta na internet, só `127.0.0.1:47615/47616`. O Worker fala apenas com quem prova conhecer o segredo, numa janela de ±120 s e com nonce de uso único. Um motor novo substitui o antigo, e só um fica ativo por vez.

**Por que as imagens não voltam pelo WebSocket.** Um carrossel tem cerca de 3 MB, e mandar isso pela ponte esbarraria no limite de CPU e de tamanho de mensagem do plano gratuito. Por isso o motor envia cada arquivo direto ao Worker (PUT assinado com HMAC sobre `arquivo|motor|id|nome|ts`, ±300 s). Pela ponte só passam metadados e prévias de 480 px.

**Mesmo resultado do navegador, por construção.**
* O motor roda **o código publicado do app**. Ele baixa os arquivos do GitHub Pages, guarda cada versão por hash e a serve ao Chrome **na origem real** (`vmartellacci.github.io`). Fontes, CORS e `localStorage` se comportam igual.
* Abre o post pelo **mesmo deep link** (`#tipo?spec=`) e exporta pelo **mesmo caminho do botão Exportar**: `TNTEngine.render()` chama `WD.renderAll(exportSpec(), photo)` / `renderPNG()`. O JPEG é `toBlob('image/jpeg', 0.92)`, igual ao Publicar.
* O teste `golden.mjs` prova isso a cada versão. Num Chrome separado, **sem interceptação**, uma "pessoa" abre o link, digita a senha do VivioMed na tela do app, toca em Exportar, e a comparação exige **0 pixels diferentes**. O JPEG também precisa ser byte a byte idêntico. Há um controle negativo para garantir que a comparação acusa diferenças.
* Versão nova do app só entra depois de um desenho de fumaça. As 3 últimas ficam guardadas.

**VivioMed (tema protegido).** A senha fica em `segredos\motor.dpapi`, cifrada com DPAPI no escopo da máquina (com entropia própria) e numa pasta com ACL restrita. O escopo é da máquina, e não do usuário, para funcionar também na tarefa de inicialização sem login (S4U). O motor deriva a chave como o app faz (PBKDF2-SHA256, mesmas voltas e sal do pacote) e a injeta **só** no contexto isolado de cada pedido VivioMed. A senha nunca sai do PC, nunca vai ao Worker e nunca vai ao log: o log mascara valores registrados, campos `senha|token|key|…` e `Bearer …`.

**Formatos e Reels.** Carrossel, card, post de foto única e Story (1080×1920) saem do app, pelo mesmo caminho do Exportar. O **Reels** é desenhado pelo próprio motor VivioMed. A página `pagina/reels.js` roda num contexto isolado em `https://motor.local`, **sem acesso à internet**: o código, a marca e as fotos chegam pelo motor. Ela desenha cada quadro num canvas 1080×1920. O tempo vem do número do quadro, então o vídeo é determinístico. Os quadros vão em JPEG por um cano para o `ffmpeg` da pasta do motor (libx264 High, yuv420p BT.709, 30 fps, `+faststart`, áudio AAC mudo). A fila do Reels é própria (1 por vez, prazo de 80 s) para não atrasar as imagens.
* O movimento segue os tokens da marca: entradas em 220 ms com ease-out, transições de 480 ms com ease-standard, barras crescendo e número contando. O fecho tem o momento de marca: o "v" desenhado em 300 ms e o ponto lançado pelo braço direito em 180 ms, com assentamento. A geometria do "v" é lida do SVG oficial.
* A marca é **dado privado**, não código. Ela fica em `motor-viviomed\marca`, é conferida por SHA-256 a cada início e só o motor VivioMed a carrega. O motor pessoal recusa, mesmo que alguém copie a pasta. `test/sem-marca.mjs` impede que qualquer valor dela entre no repositório público.
* As fotos do Reels são só URLs https públicas. Localhost, a rede da casa e IPs internos são recusados (contra SSRF), com até 25 MB, só `image/*` e cache em disco.
* Plano B: com o motor desligado, `render_reels` devolve o roteiro como carrossel Story no app.

**Fundos de textura (opt-in).** Posts e Reels do tema VivioMed aceitam um campo opcional `fundo`. Sem ele, nada muda: a arte sai byte a byte igual à de antes (`test/fundos.mjs` prova).
* **IA só para fundo abstrato.** A biblioteca é gerada no ComfyUI local (SDXL, grátis) por `viviomed-comfy\scripts\biblioteca.py`: grafite abstrato, papel claro, material escuro (madeira, pedra) e campo geométrico com um acento Lima. Nunca pessoas, rostos, corpos, personagens, comida, balança ou fita. Cada fundo passa por um pós-processo que o traz para a paleta da marca e confere o Lima (< 10%).
* **Pré-gerada: renderizar nunca espera o ComfyUI.** O motor só lê `fundosDir\indice.json` e os JPEG (post 1080×1350 e story/Reels 1080×1920). `fundosDir` fica no `motor.config.json` (ou `MOTOR_FUNDOS_DIR`); sem ele, `<pasta do motor>\fundos`. Só ids do índice viram arquivo (caminho, `..` e pasta nunca vêm do pedido); itens com Lima ≥ 10%, arquivo ausente ou medidas inválidas são descartados na leitura.
* **O pedido.** `fundo: "auto"` (grafite-abstrato nas peças escuras, papel-claro nas claras), `"grafite-abstrato"`, `"material/madeira-escura"`, `"geometrico-lima/arco"`, um id, `{ arquivo: "…jpg" }` (só arquivos listados no índice), `{ preset, variante, acento, indice }` ou `false`. A escolha dentro do preset é estável (depende do texto da peça); `indice` fixa uma. No Reels o `fundo` do pedido vale para as cenas `capa` e `texto` (cenas seguidas trocam de fundo); cada cena pode ter o próprio `fundo` ou `false`. Fundo que não existe, ou do tema errado, vira aviso e a peça sai lisa.
* **Leitura do texto.** O motor calcula, para cada fundo e tema, o MENOR véu (na cor de fundo do tema, 0 a 0,75) que mantém o texto secundário em contraste ≥ 4,5:1 e o principal em ≥ 7:1 no pior bloco de 8×8 px do fundo. Se nem o véu máximo resolve, o fundo é recusado (aviso, peça lisa). As cores vêm do `tokens.json` da marca privada, nunca do código.
* **Lima.** A arte pronta é medida (`pagina/lima.js`): acima de 10% do quadro vira aviso. Nos posts, `info.lima_pct` e `info.fundo` acompanham cada lâmina; no Reels, `info.fundos` e `info.lima_pct`.
* **Como desenha.** Posts: o app (v1.10) recebe o `fundo` já resolvido (`{ itens: [{ id, tema, veu }] }`), carrega a textura em `https://motor.local/fundo/<id>.jpg` (servida só pelo motor) e a pinta no lugar do fundo chapado do tema; o tema protegido não muda. Fora do motor o app ignora o campo. Reels: `pagina/reels.js` pinta textura + véu antes de cada cena, com a transição entre fundos; capa com foto funciona (a foto se dissolve na textura).

**Robustez.**
* Cada pedido usa um contexto novo e isolado, tirado de um estoque pré-aquecido (2 por modo) e descartado no fim.
* O prazo cancela de verdade, fechando o contexto.
* Se o navegador cair, ele reabre sozinho.
* A ponte tem reconexão com backoff, um batimento a cada 20 s (respondido pelo runtime, sem acordar o DO) e corte após 75 s sem resposta. O Worker considera o motor desligado após 70 s sem batimento, e o plano B entra na hora.
* A parada é elegante também no Windows: arquivo de pedido → IPC → termina a fila → fecha o Chrome.
* Uma Tarefa Agendada liga o motor ao entrar no Windows (opcional: na inicialização, via S4U) e o reinicia se cair. O supervisor também reinicia, com backoff.

**No Worker.**
* `create_post` desenha **uma vez** e usa o mesmo resultado para conferir se o texto coube e para devolver as artes.
* `render_post` devolve as artes ou o link. `status_motor` informa o estado.
* Há um cache por conteúdo e versão do app (KV, cerca de 7 dias), então repetir um post não acorda o PC.
* `/healthz` mostra `motor.online`. O motor bloqueia, dentro da página, chamadas a `/instagram/*` e `/mcp`: **ele nunca publica**.

**Limites conhecidos.**
* Se o PC dormir ou desligar, as IAs recebem o link até ele voltar.
* As URLs das imagens são públicas para quem tiver o link (UUID aleatório) e expiram em 7 dias.
* O KV é eventualmente consistente: a imagem pode levar ~1 s para aparecer em outra região.
