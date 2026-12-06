# Teste do WebDiet MCP · guia para Victor, Rodrigo e Gabriel

**O que é:** um conector para a sua IA (Claude, ChatGPT, Grok ou Cursor). Você manda um artigo científico, ou pede para ela buscar um, e recebe o **link do post da WebDiet já desenhado** no app, junto com a **legenda** com a citação. Nada é publicado: você abre o link, confere e exporta.

**O jeito fácil:** abra no celular ou no computador o **link de convite** que o Victor te mandou. O app abre na tela **Conectar com minha IA**, já com o seu endereço, e um botão **Copiar endereço**. Escolha a aba da sua IA e siga os passos dela. São 3 ou 4 toques.

O endereço tem este formato: `https://webdiet-mcp.vmartellacci.workers.dev/mcp/<CHAVE>`. `<CHAVE>` é a sua chave de acesso, que vem no convite. **Não poste o convite nem o endereço em grupo ou em print.** Eles funcionam como a senha do Wi-Fi: quem tem, usa. Se vazar, avise o Victor e a gente troca.

---

## 1. Conectar (se preferir fazer à mão)

### Claude (site, Claude Desktop e app do celular)
1. Na tela **Conectar**, toque em **Adicionar ao Claude**. O claude.ai abre a janela **Add custom connector** já preenchida.
   À mão: **Customize → Connectors → + Add → Add custom connector** e cole o endereço.
2. Confira o nome **WebDiet**, toque em **Continue**, deixe **No sign-in** e toque em **Add**.
3. Na conversa, toque em **+ → Connectors** e ligue **WebDiet**. O conector vale para a conta toda: site, Desktop e celular.

### ChatGPT (pelo site, no computador)
1. Abra **chatgpt.com/plugins**, toque em **+** e depois em **Add custom MCP server**. Não precisa ligar o Developer mode.
2. Name: `WebDiet`. Em **Connection**, cole o endereço. Authentication: **No authentication**.
3. Marque **I understand and want to continue**, toque em **Create as a plugin** e depois em **Install**.
4. Na conversa, digite **@** e escolha **WebDiet**.

A OpenAI libera no Pro (só ferramentas de leitura, que são todas as nossas) e no Business, Enterprise e Edu (no Business, quem adiciona é admin ou owner). O Plus não aparece na lista da OpenAI. Se não aparecer **Add custom MCP server**, use o Claude.

### Grok (grok.com)
1. Abra **grok.com/connectors**, toque em **New Connector** e depois em **Custom**.
2. Cole o endereço e conclua.
3. Na conversa, ligue o conector WebDiet.

### Cursor
Na aba **Outros**, toque em **Adicionar ao Cursor**. À mão, cole isto em `~/.cursor/mcp.json`:
```json
{ "mcpServers": { "webdiet": { "url": "https://webdiet-mcp.vmartellacci.workers.dev/mcp/<CHAVE>" } } }
```

### Muse (Meta)
Não há caminho oficial: a Meta não documenta MCP no Muse. A aba **Muse** traz um pedido para tentar e um plano B que sempre funciona: a IA escreve o JSON do post e você cola no app.

**Deu certo se:** a IA mostra as ferramentas `search_articles`, `read_article`, `create_post`, `search_photos`, `webdiet_style_guide` e `caption_template`.

---

## 2. Prompts de teste (copie e cole)

1. **Por DOI:**
   > Use o WebDiet. Leia o artigo 10.1038/s41591-026-04752-5 e faça um carrossel científico para o Instagram da WebDiet. Me devolva o link do app e a legenda.

2. **Por tema (a IA busca o estudo):**
   > Use o WebDiet. Busque estudos recentes (últimos 6 meses) sobre creatina em idosos, escolha o de desenho mais forte, leia e faça um carrossel. Antes de montar, me diga qual estudo escolheu e por quê.

3. **Post com cartão:**
   > Use o WebDiet. Faça um post com cartão (uma imagem só) sobre o estudo 10.1186/s12916-026-05028-y, com uma manchete curta, e sugira a legenda.

4. **Seu próprio artigo:**
   > Use o WebDiet. Vou colar o resumo (ou o texto do PDF) de um artigo. Leia com read_article e faça um carrossel. [cole o texto aqui]

Se você tiver um artigo do seu dia a dia, teste com ele também: é o teste mais valioso.

---

## 3. Como é um bom resultado

- A IA responde com um **link** `https://vmartellacci.github.io/texto-no-traco/#carrossel?...` e uma **legenda**.
- No link, o app abre **direto no carrossel**: capa com foto, manchete com a palavra em destaque, slides "O achado", "Os números" (com barras ou tabela), "Na prática" e "Fonte e limites".
- **Nenhum texto cortado**, encavalado ou encostado no rodapé.
- **Números iguais aos do artigo** (confira 2 ou 3 no resumo). A citação e as limitações aparecem no último slide.
- A foto é coerente com o tema e o crédito aparece no último slide e na legenda.
- Português do Brasil, com tom de jornal científico e sem exagero.

---

## 4. Achou um problema? Mande assim

Mande para o Victor (WhatsApp ou e-mail):
1. **Qual IA** você usou (Claude, ChatGPT, Grok ou Cursor) e o plano, se souber.
2. **O prompt** que você colou.
3. **O link** que a IA devolveu e um **print** do slide com problema.
4. **O que esperava × o que aconteceu**, numa frase. Ex.: "o número 1,09 kg virou 1,9 kg" ou "o texto do slide 3 vazou".
5. Se apareceu **erro**, copie a mensagem inteira, mas **apague a chave** se ela aparecer.

Problemas comuns:
- **"401" ou "chave inválida":** a chave na URL está errada ou incompleta. Copie de novo, sem espaço no fim.
- **"429" ou "muitas chamadas":** espere um minuto.
- **A IA não chama a ferramenta:** escreva "Use o WebDiet" no começo e confira se o conector está ligado na conversa.
- **Demora:** ler artigo com texto completo pode levar até ~40 s (as bases científicas são lentas às vezes).
