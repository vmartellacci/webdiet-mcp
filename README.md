# WebDiet MCP · artigo científico → post pronto no design WebDiet

Servidor **MCP** que deixa qualquer IA (Claude, ChatGPT, Grok, Cursor, Muse Code e outras) pegar um **artigo científico**, ou buscar um, e devolver o **post do Instagram da WebDiet já montado** no app [WebDiet posts](https://vmartellacci.github.io/texto-no-traco/). Ela entrega o link do app com o carrossel desenhado e a legenda com citação e crédito da foto.

> **MCP em uma frase:** é uma "tomada universal" para IAs. Em vez de cada IA ter um plugin próprio, a gente faz uma tomada só (este servidor) e qualquer IA compatível encaixa nela.

Nada é publicado no Instagram. O link abre o app para você revisar, ajustar e exportar o PNG.

---

## O que a IA ganha (ferramentas)

| Ferramenta | O que faz |
|---|---|
| `search_articles(query, since_months, n)` | Busca artigos recentes no **PubMed**, no **Europe PMC** e no **Crossref**, sem chave. Ordena pelo desenho do estudo (meta-análise e ensaio randomizado primeiro, revisão narrativa e estudo animal por último), pela data e pela relevância. |
| `read_article(id ou text)` | Lê o artigo por DOI, PMID, PMCID ou link, ou pelo texto colado de um PDF. Quando o artigo é aberto (PMC), traz o **texto completo**. Devolve a citação pronta, a etiqueta da capa, o desenho do estudo e **trechos literais**: n, duração, população, intervenção, resultados com números e IC, e limitações. Também devolve a lista de números do artigo, para a IA não inventar nenhum. |
| `create_post(type, spec, article, …)` | **O caminho feliz.** Recebe o texto em pt-BR e o artigo e, sozinho: escolhe a **foto de licença livre**, escolhe o layout, completa a etiqueta e o slide de fonte com a citação, **confere se cada texto cabe** (o erro diz o campo e quanto cortar) e **confere se os números batem com o artigo**. Depois devolve o **link do app** e a **legenda**. Se você mandar só o artigo, ele devolve um rascunho pré-preenchido para a IA escrever. |
| `search_photos(query, n)` | Busca fotos CC0, CC BY e CC BY-SA no Openverse e no Wikimedia Commons, já com o crédito pronto. |
| `render_post(link ou type+spec, formato, png)` | Devolve as **artes finais** (JPEG 1080 para o Instagram; PNG se pedir), desenhadas pelo [motor de imagens do PC do Victor](motor/README.md) com o mesmo código do app (pixel a pixel igual ao Exportar). `formato: "story"` = 1080×1920; cartão com foto = post de foto única. Com o motor desligado, devolve o link do app. |
| `render_reels(cenas, handle)` | **Reels** do tema VivioMed: MP4 H.264 1080×1920 a 30 fps, com o movimento da marca, mais a capa em JPEG. Só o motor VivioMed desenha vídeo. Desligado, devolve o roteiro como carrossel Story no app. Nada é publicado. |
| `status_motor` | Diz se o motor de imagens está ligado (e a versão do app que ele usa). Com ele ligado, o `create_post` já devolve as artes finais junto com o link. |
| `ver_post(link ou spec)` / `editar_post(link, alteracoes)` | Lê um post já criado (tipo, resumo, foto, legenda, spec) e edita sem recriar, devolvendo um link novo. Só busca specs em endereços permitidos (o próprio Worker, o app e gists do Victor). |
| `ultimo_tipo_post` | Diz o tipo do último post e sugere o próximo na rotação carrossel → cartão → texto. |
| `instagram_status` / `instagram_feed` / `instagram_apagar_post` | Estado da conexão da @vivio.med, perfil e posts recentes, e apagar um post (só com confirmação "APAGAR" e só se o post for da @vivio.med). **Publicar não é ferramenta do MCP**: só pelo botão Publicar do app, com a aprovação do Victor. |
| `webdiet_style_guide` | Traz a marca, o estilo editorial (inspirado no @ofitfeed), as regras de texto, o esquema do spec e os limites de tamanho. |
| `caption_template` | Monta a legenda no padrão WebDiet. O `create_post` já devolve a legenda pronta. |

Há também dois **prompts** ("receitas prontas" que aparecem no menu do cliente): **`artigo_carrossel`** (cole ou busque o artigo, e no fim sai o link e a legenda) e **`post_cientifico`** (o mesmo fluxo, partindo de um tema). Os **recursos** `webdiet://guia`, `webdiet://esquema`, `webdiet://exemplos/glp1` e `webdiet://legenda` ficam disponíveis para leitura.

### Como fica uma conversa
> **Você:** Faz um carrossel do 10.1038/s41591-026-04752-5
>
> **IA:** lê o artigo, escreve em pt-BR, chama o `create_post` e responde: "Pronto: [link do app]. Legenda: …"

Você abre o link no celular, vê o carrossel desenhado, ajusta o que quiser e exporta.

---

## Duas formas de ligar (transportes)

- **Local (stdio):** a IA liga o servidor no seu próprio computador, como um programa. Funciona com Claude Desktop, Claude Code, Cursor e Muse Code. É grátis e não precisa de internet pública. A prévia em imagem funciona se você tiver Chrome.
- **Remoto (HTTP):** o servidor fica num endereço `https://…/mcp` na internet. É o que o **ChatGPT, o Claude.ai (site e app), o Grok e a API do xAI** exigem, porque eles rodam na nuvem e não enxergam o seu PC. O transporte é o **Streamable HTTP** em `/mcp`, e há um **SSE** legado em `/sse` para clientes antigos.

Analogia: o stdio é um **carregador ligado direto no celular**. O remoto é uma **tomada no corredor do prédio**, que qualquer morador (qualquer IA na nuvem) consegue usar.

---

## Receita 1 · Instalar no seu computador (uma vez)

Você precisa do **Node.js 18 ou mais novo** ([nodejs.org](https://nodejs.org), botão LTS) e do **git**.

```bash
git clone https://github.com/vmartellacci/webdiet-mcp.git
cd webdiet-mcp
npm install
npm run check        # node --check em todos os arquivos JS
npm test             # liga o servidor, chama todas as ferramentas e roda os fluxos DOI e busca
```

Para atualizar depois:
```bash
cd webdiet-mcp && git pull && npm install
```

Atalho sem clonar: `npx -y github:vmartellacci/webdiet-mcp` liga o servidor stdio direto do GitHub.

### Modelo local, sem consumir token (Ollama / LM Studio)

Dá para gerar o post inteiro com um modelo rodando na sua máquina, sem Claude/ChatGPT e sem custo de API. O programa orquestra o MCP local (artigo, foto, validação, link) e o modelo local só escreve o texto em JSON fechado; se não couber ou um número não bater, ele corrige sozinho.

```bash
ollama pull qwen3:8b
npm run local -- --doctor --test-model
npm run local -- --assunto "creatina em idosos"
```

Guia completo: [LOCAL.md](LOCAL.md).

---

## Receita 2 · Cada cliente

Nos exemplos, troque `/CAMINHO/webdiet-mcp` pela pasta onde você clonou (no Mac, algo como `/Users/victor/webdiet-mcp`; no Windows, `C:\\Users\\Victor\\webdiet-mcp`). `https://SEU-ENDERECO/mcp` é o endereço remoto da Receita 3.

> **Já no ar para os testadores:** `https://webdiet-mcp.vmartellacci.workers.dev/mcp/<CHAVE>`. A chave vem no link de convite, que abre a tela **Conectar com minha IA** do app com tudo pronto. Guia curto: [TESTE.md](TESTE.md). Sem chave, o servidor responde 401.

### Claude Desktop (local)
1. Abra **Configurações → Desenvolvedor → Editar configuração**. Isso abre o arquivo `claude_desktop_config.json`.
2. Cole o bloco abaixo e salve:
```json
{
  "mcpServers": {
    "webdiet": {
      "command": "node",
      "args": ["/CAMINHO/webdiet-mcp/bin/stdio.js"]
    }
  }
}
```
3. Feche o Claude Desktop **por completo** e abra de novo. O ícone de ferramentas mostra "webdiet".

Sem clonar, use `"command": "npx", "args": ["-y", "github:vmartellacci/webdiet-mcp"]`.

### Claude.ai (site e app) e Claude Desktop (remoto)
**Customize → Connectors → + Add → Add custom connector**. Dê o nome **WebDiet**, cole a URL (`…/mcp/<CHAVE>`), toque em **Continue**, deixe **No sign-in** e toque em **Add**. Na conversa, toque em **+ → Connectors** e ligue o WebDiet. Atalho com tudo preenchido: `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=WebDiet&connectorUrl=<URL codificada>`, que é o botão **Adicionar ao Claude** do app. Funciona no Pro, Max, Team e Enterprise. No plano grátis, só 1 conector personalizado.

### Claude Code (terminal)
```bash
# local
claude mcp add webdiet -- node /CAMINHO/webdiet-mcp/bin/stdio.js
# ou remoto
claude mcp add --transport http webdiet https://SEU-ENDERECO/mcp
claude mcp list
```

### ChatGPT (remoto)
1. Em chatgpt.com, abra **Plugins** (chatgpt.com/plugins), clique em **+** e depois em **Add custom MCP server**. Desde out/2026 não precisa mais ligar o "Developer mode".
2. Preencha o nome **WebDiet posts**, a conexão `https://SEU-ENDERECO/mcp` e a autenticação **No authentication**.
3. Marque **I understand and want to continue**, clique em **Create as a plugin**, confira as ferramentas e instale.
4. Na conversa, digite **@** e escolha WebDiet posts.

**Atenção ao plano:** a OpenAI libera MCP completo em Business, Enterprise e Edu. No Pro, só ferramentas de leitura; todas as nossas são marcadas como leitura (`readOnlyHint`), então devem funcionar. Plus e Free variam. No app de celular não dá para adicionar, só para usar depois. O ChatGPT não aceita chave fixa no cabeçalho, então use a chave dentro da URL: `…/mcp/<CHAVE>`.

### Grok (grok.com)
1. Abra **grok.com/connectors**, clique em **New Connector** e depois em **Custom**.
2. Cole `https://SEU-ENDERECO/mcp` e conclua. O Grok descobre as ferramentas sozinho.

O Grok recusa endereços locais (`localhost`, `192.168…`), então precisa da Receita 3.

### Grok pela API do xAI
```python
from xai_sdk import Client
from xai_sdk.chat import user
from xai_sdk.tools import mcp
chat = Client().chat.create(
    model="grok-4",  # ou o modelo Grok mais novo
    tools=[mcp(server_url="https://SEU-ENDERECO/mcp", server_label="webdiet")],
)
chat.append(user("Faz um carrossel WebDiet do DOI 10.1038/s41591-026-04752-5"))
print(chat.sample().content)
```
Na API compatível com OpenAI (Responses), use `tools=[{"type":"mcp","server_url":"https://SEU-ENDERECO/mcp","server_label":"webdiet"}]`.

### Cursor
Abra **Settings → MCP → Add new MCP server**, ou edite `~/.cursor/mcp.json`:
```json
{
  "mcpServers": {
    "webdiet": { "command": "node", "args": ["/CAMINHO/webdiet-mcp/bin/stdio.js"] },
    "webdiet-remoto": { "url": "https://SEU-ENDERECO/mcp" }
  }
}
```

### Meta Muse
- **Muse Code (terminal):** declare no arquivo de configurações do Muse Code (bloco de servidores MCP, com stdio `command`/`args` ou `streamable_http` com `url`), conforme a documentação em dev.meta.ai/docs/muse-code/extending. Depois use `/mcp` para conferir.
- **App Muse:** a Meta não documenta MCP no app. Ele cria *Custom Connectors* quando você pede numa conversa, e guias de terceiros relatam que isso funciona com MCP remoto, mas sem confirmação oficial. A aba **Muse** do app tem o pedido pronto e um plano B por JSON que sempre funciona.

### Qualquer outro cliente MCP
- **Local:** comando `node /CAMINHO/webdiet-mcp/bin/stdio.js`.
- **Remoto:** URL `https://SEU-ENDERECO/mcp` (Streamable HTTP). Se o cliente for antigo e só falar SSE, use `https://SEU-ENDERECO/sse`; essa rota existe só na versão Node/Docker.
- **Testar na mão:** `npx @modelcontextprotocol/inspector` abre o **MCP Inspector**, um painel para ver e chamar as ferramentas.

---

## Receita 3 · Endereço público grátis (para ChatGPT, Claude.ai e Grok)

Escolha **uma** das duas opções. Nenhuma pede cartão. As duas pedem uma conta grátis, que só você pode criar.

### Opção A · Cloudflare Workers (recomendada: grátis, não dorme, 100 mil chamadas/dia)
Tem todas as ferramentas, **menos `render_post`**, porque o Worker não roda Chromium. A checagem de caber usa os limites de caracteres medidos no desenhador.

1. Crie a conta grátis em **dash.cloudflare.com/sign-up** (e-mail e senha).
2. No seu computador, dentro da pasta `webdiet-mcp`:
```bash
npx -y wrangler@4 login      # abre o navegador: clique em "Allow"
npx -y wrangler@4 deploy     # publica e mostra a URL
```
3. A URL aparece no fim, algo como `https://webdiet-mcp.SEU-SUBDOMINIO.workers.dev`. O endereço MCP é essa URL **+ `/mcp`**.
4. Teste: abra `https://webdiet-mcp.SEU-SUBDOMINIO.workers.dev/` no navegador. Deve aparecer `{"name":"webdiet-mcp",…}`.

**Links curtos** (opcional, para quando o link passa de ~6 mil caracteres):
```bash
npx -y wrangler@4 kv namespace create SPECS
```
Cole o `id` que aparecer no `wrangler.toml` (o bloco `[[kv_namespaces]]` está comentado lá; tire os `#`) e rode `npx -y wrangler@4 deploy` de novo.

**Chave** (opcional, para o servidor não ficar aberto): rode `npx -y wrangler@4 secret put MCP_KEY` e use `https://…/mcp?key=SUA-CHAVE` nos clientes. As ferramentas só leem dados públicos, então o servidor aberto não expõe nada seu.

### Opção B · Render (grátis, com prévia em imagem via Docker)
O plano grátis **dorme após 15 min sem uso** (a primeira chamada leva ~1 min para acordar) e tem 512 MB de RAM.

1. Crie a conta em **render.com** com **Sign in with GitHub**.
2. Clique em **New + → Blueprint**, escolha o repositório **vmartellacci/webdiet-mcp** e clique em **Apply**. O arquivo `render.yaml` já configura tudo. No campo `MCP_KEY`, deixe vazio ou ponha uma chave.
3. A URL fica algo como `https://webdiet-mcp.onrender.com`. O endereço MCP é `https://webdiet-mcp.onrender.com/mcp`.

No plano grátis os links curtos (`/s/…json`) se apagam quando o servidor reinicia. Os links normais (com o spec dentro) nunca expiram.

Outros hosts Docker grátis servem igual: Hugging Face Spaces (Docker, porta 8787), Koyeb e similares.

### Quebra-galho: túnel a partir do seu PC
```bash
npm start                                   # servidor HTTP em http://localhost:8787
cloudflared tunnel --url http://localhost:8787
```
O `cloudflared` gera uma URL `https://….trycloudflare.com` sem pedir conta. Ela **muda toda vez** e só funciona com o PC ligado. O túnel rápido não suporta SSE; use `/mcp`.

---

## Variáveis (tudo opcional)

| Variável | Para quê |
|---|---|
| `APP_URL` | Endereço do app (padrão: https://vmartellacci.github.io/texto-no-traco/) |
| `PORT`, `HOST` | Porta e endereço do servidor HTTP (padrão 8787, 0.0.0.0) |
| `MCP_KEY` | Exige a chave: `Authorization: Bearer <chave>` ou a URL `/mcp/<chave>` (no Node também `?key=`). No Worker: `npx wrangler secret put MCP_KEY` |
| `RATE_PER_MIN` | Limite de chamadas por IP por minuto no Worker (padrão 120) |
| `PUBLIC_URL` | Endereço https público do servidor Node, para links curtos (no Render vem sozinho) |
| `SPEC_DIR` | Pasta onde os specs dos links curtos ficam guardados (padrão `./data/specs`) |
| `GITHUB_TOKEN` | Token com escopo `gist`: encurta links longos com um gist secreto (útil no modo local) |
| `LINK_MAX` | A partir de quantos caracteres o link é encurtado (padrão 6000) |
| `CHROME_PATH` | Caminho do Chrome/Chromium para `render_post` |
| `WEBDIET_NO_RENDER=1` | Desliga a prévia em imagem |
| `MOTOR_SECRET` (Worker) | Segredo compartilhado com o motor de imagens do PC (`npx wrangler secret put MOTOR_SECRET`). Sem ele, o motor fica desligado e tudo funciona como link. |
| `LOCAL_MODEL`, `LOCAL_MODEL_URL`, `LOCAL_MODEL_PROVIDER` | Modelo local do `npm run local` (ver [LOCAL.md](LOCAL.md)) |

---

## Limites (para o post sair "perfeitamente lindo")

O `create_post` **recusa** o texto que não cabe e diz o campo e quanto cortar. Os limites foram medidos no desenhador do app em 1080×1350 e contam caracteres sem os `*asteriscos*`:

- **Capa:** tag ≤ 34 · manchete ≤ 75 (≤ 95 no layout cartão; ideal ≤ 12 palavras) · sub ≤ 110
- **Texto:** título ≤ 70 · corpo ≤ 380 com foto (≤ 650 sem)
- **Dado:** número ≤ 10 · rótulo ≤ 80 · barras ≤ 4. O corpo cabe ≤ 220 com 2 barras, ≤ 100 com 3 e nada com 4. Com tabela, ≤ 60 com 3 linhas. Use barras **ou** tabela.
- **Lista:** 2 a 5 itens de ≤ 95
- **Fonte:** citação ≤ 280 (encurtada sozinha; a completa vai na legenda) · até 4 limitações de ≤ 90
- **Link:** o spec vai dentro do link (base64url). Um carrossel completo dá ~3,7 mil caracteres e abre bem no Safari, no Chrome, no WhatsApp e no Instagram. Acima de `LINK_MAX` (6 mil), o servidor hospeda o JSON e devolve `#carrossel?specUrl=…` com ~130 caracteres. O app aceita até 200 KB de JSON.

Onde há Chromium, o `create_post` também **renderiza e procura texto vazando** antes de devolver o link.

---

## Para desenvolvedores

```
bin/local.js        modo local sem token: modelo na máquina (Ollama/LM Studio) + MCP local guiado
bin/stdio.js        servidor local (stdio)
bin/http.js         servidor HTTP: /mcp (Streamable HTTP, sem estado), /sse + /messages (SSE legado), /s/<id>.json
worker/index.js     versão Cloudflare Workers (/mcp sem estado, /s/<id>.json via KV)
src/server.js       definição única das ferramentas, prompts e recursos
src/articles.js     PubMed, Europe PMC, Crossref; leitura, desenho do estudo, extração literal
src/compose.js      create_post num tiro: foto, layout, fonte, caber, números, link, legenda
src/schema.js       esquema (zod) igual ao do app + limites de caber
src/photos.js       Openverse + Wikimedia Commons
src/render-node.js  prévia com Chromium (puppeteer-core) + vendor/gerador.js do app
src/local-*.js      modo local: descoberta do modelo, prompt enxuto, loop de correção, host MCP
test/               client-test.mjs (SDK), deeplink-check.mjs (abre o link no app e fotografa), specurl-test.mjs
```

```bash
npm run check                                   # node --check em tudo
npm test                                        # stdio: ferramentas + fluxos DOI e busca
npm start & node test/client-test.mjs http://localhost:8787/mcp
node test/client-test.mjs http://localhost:8787/sse
node test/deeplink-check.mjs test/resultados/stdio/link-doi-glp1.txt test/resultados/app
npx -y wrangler@4 dev                            # Worker local em http://localhost:8787/mcp
```

Para mandar mudanças para o GitHub:
```bash
git add -A && git commit -m "descreva a mudança" && git push
```

Quando o desenhador do app mudar, copie o `gerador.js` novo para `vendor/gerador.js`. O contrato do link está em `SPEC.md` e `spec.js` no repositório [texto-no-traco](https://github.com/vmartellacci/texto-no-traco).

Licença MIT. Código aberto, sem dependência paga.
