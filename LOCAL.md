# Modo local · modelo na sua máquina, zero token de API

Dá para gerar o post inteiro com um **modelo local** (Ollama ou LM Studio),
sem Claude, sem ChatGPT e sem gastar token de API.

O truque é não deixar o modelo pequeno “pilotar” o MCP sozinho. Quem pilota é
um programa nosso, determinístico; o modelo só escreve o texto:

```text
Você escolhe formato + visual
        ↓
MCP local busca/lê o artigo  →  fatos + números + limitações
        ↓
Modelo local escreve o post em JSON fechado (pt-BR)
        ↓
MCP local escolhe a foto, valida tamanho e números, monta link + legenda
        ↓
Se algo não cabe ou um número não bate, o erro volta e o modelo corrige
        ↓
Você abre o link, confere e aprova no app (nada é publicado sozinho)
```

**Zero token** aqui quer dizer zero token de API/custo. O modelo ainda usa a
CPU/GPU da sua máquina — é o seu hardware trabalhando, não uma conta sendo
cobrada. Por padrão o programa só aceita modelo em `127.0.0.1`/`localhost` e
recusa modelo “cloud”, para ninguém consumir token sem perceber.

> Internet: buscar artigo e foto usa internet (bases científicas e bancos de
> foto livres, sem chave). Com `--arquivo artigo.txt --sem-foto`, a geração em
> si não precisa buscar nada; o link final abre o app no navegador.

---

## 1. Instale uma vez

Você precisa do **Node.js 18+**, do **git** e de um modelo local.

```bash
git clone https://github.com/vmartellacci/webdiet-mcp.git
cd webdiet-mcp
npm install
```

### Opção A · Ollama (mais fácil)

1. Instale o Ollama para o seu sistema.
2. Baixe um modelo:

```bash
ollama pull qwen3:8b
```

3. Confira se está tudo ligado:

```bash
npm run local -- --doctor --test-model
```

### Opção B · LM Studio

1. Instale o LM Studio e baixe um modelo instruct de 8B ou mais
   (ex.: Qwen3 8B/14B).
2. Abra **Developer → Start Server** (endereço padrão `http://127.0.0.1:1234`).
3. Confira:

```bash
npm run local -- --doctor --test-model
```

O programa detecta Ollama (`127.0.0.1:11434`) e LM Studio
(`127.0.0.1:1234/v1`) sozinho e escolhe o melhor modelo instalado. Para
forçar um modelo: `--model qwen3:14b`.

### Qual tamanho de modelo?

| Modelo | Para quê |
|---|---|
| 4B | Só para testar se liga. Português e JSON costumam falhar. |
| **8B** | Mínimo recomendado. Funciona bem no fluxo guiado. |
| **14B–32B** | Melhor português, menos correções, manchetes melhores. |

Regra prática: 8B pede uma máquina confortável com ~16 GB de RAM; 14B/32B
pedem mais memória/VRAM e demoram mais por post. O gargalo vira tempo, não
custo.

---

## 2. Gere um post

### Do jeito fácil (ele pergunta formato e visual)

```bash
npm run local
```

Ele sugere o tipo pela rotação do feed (carrossel → cartão → texto), pergunta
o visual, pede o DOI ou um tema, mostra os estudos encontrados e gera.

### Por DOI

```bash
npm run local -- --doi 10.1038/s41591-026-04752-5
```

### Por tema (ele busca o estudo)

```bash
npm run local -- --assunto "creatina em idosos"
npm run local -- --assunto "GLP-1 e massa magra" --meses 12
```

### Com o artigo em arquivo

```bash
npm run local -- --arquivo artigo.txt --tipo cartao --visual variar
```

### Sem perguntas (script)

```bash
npm run local -- \
  --doi 10.1038/s41591-026-04752-5 \
  --tipo carrossel \
  --visual variar \
  --json
```

O tema é **VivioMed sempre**. Só use `--tema webdiet` se quiser WebDiet
explicitamente. O link VivioMed pede a senha do tema no app, como sempre.

---

## 3. O que sai

No terminal: link do app, avisos, nota da foto e legenda pronta.

Numa pasta `saida-local/<data>-<post>/`:

| Arquivo | Conteúdo |
|---|---|
| `link.txt` | Link que abre o post desenhado no app |
| `legenda.md` | Legenda pronta para revisar e colar |
| `spec.json` | O post em JSON (o mesmo que vai dentro do link) |
| `post.json` | Registro completo: modelo, artigo, conteúdo, foto, avisos |

Use `--abrir` para abrir o link no navegador ao terminar, `--out PASTA` para
salvar em outro lugar e `--sem-salvar` para não salvar nada.

---

## 4. Opções úteis

```bash
npm run local -- --help          # todas as opções
npm run local -- --list-models   # modelos instalados no servidor local
npm run local -- --doctor        # confere modelo + MCP local
```

| Opção | Para quê |
|---|---|
| `--tipo carrossel\|cartao\|texto` | Formato do post |
| `--visual variar` | Visual varia sozinho a cada post |
| `--layout`, `--variante`, `--formato`, `--miolo` | Escolher o visual na mão |
| `--foto-query "glp-1 injection pen close up"` | Forçar a cena da foto (inglês) |
| `--sem-foto` | Post tipográfico/limpo, sem buscar foto |
| `--fotos-pro` | Usar chaves Pexels/Unsplash/Pixabay do ambiente, se existirem |
| `--tentativas 5` | Mais rodadas automáticas de correção do modelo |
| `--sem-render` | Pula a conferência visual com Chromium (mais rápido) |
| `--sim` | Aceita as sugestões (tipo da rotação, visual variar, 1º artigo) |
| `--url http://127.0.0.1:11434` | Endereço do modelo local, se não for o padrão |
| `--provider ollama\|lmstudio` | Forçar o tipo de servidor local |

Variáveis de ambiente equivalentes: `LOCAL_MODEL`, `LOCAL_MODEL_URL`,
`LOCAL_MODEL_PROVIDER`. `LOCAL_MODEL_API_KEY` só é necessária se o seu
servidor local pedir chave (o comum é não pedir).

Sem `--fotos-pro`, nenhuma chave de foto é usada: a busca fica nos bancos
livres (Openverse/Wikimedia), com a mesma barra de qualidade — foto abaixo da
barra não entra e o post sai tipográfico.

---

## 5. Alternativa: modelo local chamando o MCP direto

Quem preferir o chat do LM Studio pode ligar este servidor como MCP nele:
**Program → Install → Edit mcp.json** e adicionar (trocando o caminho):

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

Funciona, mas depende de o modelo saber chamar ferramentas e aguentar o guia
de estilo inteiro no contexto. Modelo pequeno costuma se perder, pular a
pergunta do formato ou inventar número. Por isso o **modo guiado**
(`npm run local`) é o caminho recomendado: mesmo MCP, mesma validação, sem
depender da habilidade do modelo de pilotar ferramentas.

O mesmo vale para Open WebUI e similares: dá para apontar para o MCP HTTP
local (`HOST=127.0.0.1 npm start`, depois `http://localhost:8787/mcp`), mas a
qualidade continua dependendo do modelo pilotando. O modo guiado existe
justamente para tirar esse peso dele.

---

## 6. Problemas comuns

**“Não achei um modelo local rodando”**
O Ollama/LM Studio não está aberto ou nenhum modelo foi baixado. Rode
`ollama pull qwen3:8b` ou ligue o servidor do LM Studio e tente
`npm run local -- --doctor` de novo.

**“Modelo X não está instalado”**
Use `--list-models` para ver os nomes exatos e passe `--model NOME`.

**Demora muito**
Modelo grande em CPU é lento mesmo. Use 8B, feche outros programas pesados ou
aceite a demora — continua custando zero. `--sem-render` ajuda um pouco.

**O modelo não acerta o JSON / o texto não cabe**
O programa já tenta corrigir sozinho (padrão: 3 tentativas). Se persistir,
suba o tamanho do modelo (8B → 14B) ou use `--tentativas 5`.

**Aviso de número fora do artigo**
Confira antes de postar. O programa tenta corrigir automaticamente, mas quem
assina o post é você: abra o link, compare com o artigo e só então aprove.

**Post saiu sem foto**
Nenhuma foto passou na barra de qualidade para aquela cena. Tente outra cena
com `--foto-query` (objeto em close-up, em inglês) ou aceite o tipográfico.

**O link pede senha**
É o tema VivioMed protegido no app. Sem a senha, ele abre em WebDiet.

---

## Para desenvolvedores

```text
bin/local.js        CLI do modo local (perguntas, saída, arquivos)
src/local-model.js  descoberta Ollama/LM Studio + JSON estruturado + trava anti-nuvem
src/local-agent.js  molde do conteúdo, prompt enxuto, mapeamento p/ spec, loop de correção
src/local-mcp.js    host MCP local (stdio) chamado de forma determinística
test/local-agent.mjs testes com Ollama simulado + MCP de verdade
```

```bash
npm run test:local
```
