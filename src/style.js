// Guia de estilo, esquema do spec, modelo de legenda e prompt "post científico".
// Fonte: /workspace/referencias/webdiet/estilo.md, /workspace/referencias/ofitfeed/estilo.md e o README do webdiet-gerador.

export const BRAND = `# WebDiet · identidade (campanha 2026)
- Paleta (UM sistema, capa e miolo são a mesma marca): grafite #343839 (fundo padrão), lima #DBE826 (o acento da marca — destaque, pílulas, palavra-chave; no papel claro vira marca-texto lima com tinta escura), off-white #F2EFEF (texto no escuro), tinta #1E2423 (texto no claro/lima), papel claro #F4EFE6 (miolo). Coral #E4482B é SÓ dados (número gigante, barra em destaque, numerais da lista "Na prática") — nunca palavra-chave, pílula ou CTA. Apoio: verde institucional #0F6C53 com amarelo #F3D93E. O pêssego #FFEFE5 e o petróleo #126064 saíram do sistema.
- Swatches do app (um toque acerta fundo, texto, acento e logo): grafite (padrão), lima, verde, claro.
- Tipografia: Fraunces (serifa de display) nos títulos, regular na frase e **bold** na palavra-chave; DM Sans no corpo, nas etiquetas e no @handle.
- Logo: o símbolo da WebDiet no canto superior direito (o app desenha sozinho). @handle: @webdiet.com.br.
- Tema = identidade (cores, fonte, logo, composição). Nunca um fundo fixo: a identidade roda sobre a foto ou uma cor lisa da marca.
- Layouts: sobre (texto sobre a foto, degradê no pé), cartao (cartão arredondado na cor da marca sobre a foto), faixa (bloco de cor embaixo), tipografico (campo de cor liso, serifa grande).
`;

export const OFIT = `# Linguagem editorial (inspirada no @ofitfeed, "jornal do bem-estar")
- Carrossel = jornal: capa + miolo de leitura, 4 a 7 lâminas no total.
- Capa: foto sangrada 4:5, degradê escuro no pé, pílula de etiqueta (ex.: "Estudo · Nature Medicine 2026"), título com a palavra-chave em lima, sub curto, rodapé "Arraste para o lado".
- Miolo: papel claro #F4EFE6 (miolo "claro"), título serifado no topo, 1–3 parágrafos curtos, foto em cartão arredondado, régua fina com contador 02/05.
- Slide de texto sem foto (ou com a foto que não coube): o conteúdo distribui na altura — nada de aviso e nada de 35–40% vazio embaixo; a lâmina tem que parecer acabada.
- Slide de dados: barras estritamente proporcionais aos valores, escala ancorada no maior; o destaque é só cor (coral) + rótulo, nunca comprimento — se a barra em destaque não for a maior, as demais afinam; o número gigante com vírgula encolhe e ganha folga para a vírgula não encostar no rótulo.
- Hierarquia sempre em 3 níveis: etiqueta → título com palavra-chave → corpo/rodapé. Uma única cor de ênfase por peça.
- Bandeira à esquerda, nada centralizado. Título ≤ 12 palavras, afirmativo ou pergunta direta.
- Slide de número grande (tipo "dado") para o achado principal; lista prática ("O que levar pro *consultório*"); último slide sempre "fonte" com referência e limitações.
`;

export const COPY_RULES = `# Regras de texto (obrigatórias)
1. Português do Brasil, tom de jornal científico para nutricionistas e médicos: claro, direto, sem clichê, sem promessa milagrosa, sem emoji na arte.
2. Estudo recente (≤ ~6 meses), aberto na fonte real (revista, PubMed ou DOI) antes de escrever. Prefira ensaio clínico randomizado, meta-análise ou coorte grande.
3. Só números reais, copiados do artigo (efeito, IC 95%, P, n, duração). Nunca invente, arredonde a favor ou extrapole. Na dúvida, não ponha o número.
4. Cite a fonte no slide "fonte": Autores. Título. Revista, mês/ano. doi:...
5. Declare as limitações (2–4) que o próprio artigo reconhece: desenho observacional não prova causa, amostra, população, duração, financiamento.
6. Crédito da foto: CC BY e CC BY-SA exigem crédito ("Foto: Autor / Wikimedia Commons, CC BY 2.0") no campo "credito" E na capa ("creditoNaArte": true — o app desenha o crédito no rodapé da capa; o servidor liga sozinho quando escolhe a foto). CC0/domínio público não exigem, mas é elegante creditar. Nada de foto NC/ND nem de terceiros do Instagram sem autorização.
7. GOSTO DE FOTO DO VICTOR (referência: capa do carrossel da tirzepatida — close-up da caneta aplicadora azul, fundo desfocado): prefira close-up editorial do OBJETO do tema (caneta, alimento, equipamento, detalhe do corpo em ação), profundidade de campo rasa, fundo limpo, luz premium de banco profissional, cor conversando com a marca e espaço para o texto. Evite pessoa genérica sorrindo para a câmera, foto de rua amadora, cena poluída e grupo. Monte a photo_query nesse espírito: objeto + close-up + fundo limpo (ex.: "glp-1 injection pen close up", "healthy meal bowl top view minimal", "dumbbell rack gym close up"). Pessoa só quando o público do estudo é o assunto — e aí, ação real, não pose.
8. Foto coerente com o estudo: tem que combinar com a população (idosos para estudo com 60+, crianças para estudo pediátrico…), sujeito no quadro (rosto visível, nunca cortado), uma só pessoa (sem segunda pessoa na borda). Se a foto não couber com corte seguro, o slide sai sem foto e o texto distribui — nunca aviso + vazio.
8. Ênfase: *palavra* entre asteriscos vira negrito/lima. No Texto no Traço em modo bloco, "|" força quebra de linha.
9. Números no padrão brasileiro: vírgula decimal (1,09 kg), sinal de menos tipográfico (−4,1 kg), espaço antes da unidade.
10. Nada é publicado automaticamente: o link abre o app para revisão humana; quem posta é o Victor.
`;

export const SCHEMA_DOC = `# Esquema do spec (deep link: <app>#<tipo>?spec=<base64url do JSON>  ou  #<tipo>?specUrl=<https://…json>)

## carrossel e cartao (mesmo objeto; "cartao" = só a capa, sem slides)
{
  "layout": "sobre" | "cartao" | "faixa" | "tipografico",   // padrão: carrossel "sobre", cartao "cartao"; sem foto: "tipografico"
  "tema": "webdiet" | "viviomed",                           // padrão "viviomed", sempre — só "webdiet" se o usuário pedir outro tema explicitamente. "viviomed" é protegido por senha no app (o link pede a senha; sem ela, abre em WebDiet). Não pergunte o tema.
  "swatch": "grafite" | "lima" | "verde" | "claro",         // padrão "grafite"
  "miolo": "claro" | "escuro",                               // só carrossel: papel claro (padrão) ou escuro
  "formato": "post" (1080×1350) | "story" (1080×1920),
  "textoModo": "auto" | "claro" | "escuro",                  // cor do texto da capa sobre a foto
  "posicao": "base" | "topo",                                // opcional: força o bloco da capa
  "ajusteY": número de −15 a 15 (% da altura, + desce),
  "handle": "@webdiet.com.br",
  "foto": "https://…jpg",                                     // URL https pública (o "url" de search_photos) ou data:image/jpeg;base64,…
  "credito": "Foto: Autor / Wikimedia Commons, CC BY 2.0",
  "creditoNaArte": true,                                     // crédito também na capa — true quando a foto é CC BY/BY-SA (o servidor liga sozinho ao escolher a foto)
  "capa": { "tag": "Estudo · Revista 2026", "headline": "Frase com *palavra-chave*", "sub": "quem, quantos, quanto tempo", "rodape": "Arraste para o lado" },
  "slides": [                                                 // carrossel: 1 a 9 slides; cartao: omita
    { "tipo": "texto", "tag": "O achado", "titulo": "…*ênfase*…", "corpo": "parágrafos separados por \\n\\n", "foto": true },
    { "tipo": "dado", "tag": "Os números", "numero": "1,09 kg", "rotulo": "o que o número significa",
      "barras": [ { "rotulo": "Grupo A", "valor": 4.67, "texto": "−4,67 kg" }, { "rotulo": "Grupo B", "valor": 3.57, "texto": "−3,57 kg", "destaque": true } ],
      "corpo": "nota curta: método, IC 95%, P" },
    { "tipo": "dado", "tag": "Força", "numero": "+4,7 kg", "rotulo": "…", "tabela": { "cols": ["Coluna 1", "Coluna 2"], "linhas": [ ["Linha", "valor 1", "valor 2"] ] } },
    { "tipo": "lista", "tag": "Na prática", "titulo": "O que levar pro *consultório*", "itens": ["…", "…", "…"] },
    { "tipo": "fonte", "tag": "Fonte e limites", "titulo": "De onde vem *isso*", "citacao": "Autores. Título. Revista, mês/ano. doi:…",
      "limites": ["…", "…"], "cta": "Salve e envie pra um colega" }   // sempre o último
  ]
}

## Visual: varie a cada post
Nunca repita o combo padrão (layout "sobre", swatch "grafite", miolo "claro", formato "post") por preguiça: escolha layout, swatch, formato e miolo de acordo com a foto e o conteúdo, e varie de um post para o outro. Valores válidos — layout: "sobre" | "cartao" | "faixa" | "tipografico"; swatch: "grafite" | "lima" | "verde" | "claro"; formato: "post" (1080×1350) | "story" (1080×1920); miolo: "claro" | "escuro". No texto: layout "sobre" | "cartao" | "faixa" | "limpo", variant igual ao swatch, format "story" | "post" | "square" (1080×1080, só no texto).

## Foto e paleta (refinamento)
- A foto da capa e do slide "O achado" tem que combinar com a população do estudo (idosos, crianças, gestantes, atletas…), com o sujeito no quadro (rosto visível, nunca cortado) e uma só pessoa (sem segunda pessoa na borda). O servidor busca e prefere fotos do público do estudo; se a foto não couber com corte seguro, o slide sai sem foto e o texto distribui na altura.
- Paleta: UM sistema só. Lima #DBE826 = acento da marca (palavra-chave, pílulas, CTA); coral #E4482B = SÓ dados (número gigante, barra em destaque, numerais da lista); papel claro do miolo #F4EFE6 com tinta #1E2423. Nada de pêssego + petróleo no miolo.
- Slide de dados: barras proporcionais aos valores, escala ancorada no máximo; destaque por cor + rótulo, nunca por comprimento. Número gigante com vírgula: corpo menor e folga para a vírgula não encostar no rótulo.
- Texto por slide dentro da capacidade (limites abaixo): texto que não cabe é recusado — nunca lâmina com aviso e metade vazia.

## Limites para caber (create_post recusa acima disso e diz quanto cortar; contam caracteres sem os *asteriscos*)
- capa: tag ≤ 34 · headline ≤ 75 (≤ 95 no layout cartao; ideal ≤ 12 palavras) · sub ≤ 110 · rodape ≤ 40
- texto: tag ≤ 28 · titulo ≤ 70 · corpo ≤ 380 com foto (≤ 650 com "foto": false)
- dado: numero ≤ 10 · rotulo ≤ 80 · corpo ≤ 180 com barras/tabela (≤ 420 sem) · barras ≤ 4 (rótulo ≤ 28, texto ≤ 12) · tabela ≤ 5 linhas × ≤ 3 colunas, célula ≤ 22 · barras OU tabela, não os dois
- lista: titulo ≤ 50 · 2 a 5 itens · item ≤ 95 (≤ 80 com 5 itens)
- fonte: titulo ≤ 50 · citacao ≤ 280 · até 4 limites de ≤ 90 · citação + limites ≤ 560 · cta ≤ 34
- até 9 slides além da capa (Instagram: 10 imagens)

## texto (Texto no Traço: frase em bloco ou correndo numa curva sobre a foto)
{
  "text": "a frase (≤ 220 em bloco, ≤ 120 na curva; em bloco, *palavra* = negrito e | = quebra de linha)",
  "mode": "block" | "curve",               // padrão "block"; "curve" sem "auto" = o usuário desenha a curva com o dedo
  "auto": true,                            // curva automática em volta do assunto da foto (contorno)
  "theme": "webdiet" | "nanquim" | "viviomed",          // padrão "viviomed" (nanquim = Instagram pessoal do Victor; viviomed = tema protegido por senha no app)
  "variant": "grafite" | "lima" | "verde" | "claro",
  "layout": "sobre" | "cartao" | "faixa" | "limpo",
  "format": "story" | "post" | "square",   // padrão "story"
  "upper": false, "handle": "@webdiet.com.br", "foto": "https://…", "credito": "…"
}

## Tamanho do link
O spec vai inteiro no link (base64url). Um carrossel completo dá ~3–5 mil caracteres: abre bem no Safari, Chrome e nos apps.
Acima de ~6 mil caracteres (ou com foto em data:), o create_post hospeda o JSON e devolve #tipo?specUrl=… (curto), se o servidor tiver PUBLIC_URL (loja própria) ou GITHUB_TOKEN (gist secreto). Limite do app: 200 KB de JSON.
`;

export const EXAMPLE_GLP1 = {
  layout: 'sobre', swatch: 'grafite', miolo: 'claro', handle: '@webdiet.com.br',
  foto: 'https://upload.wikimedia.org/wikipedia/commons/thumb/e/e3/Strong_woman_lifting_weights_in_a_gym_focused_on_fitness_and_strength_training.jpg/1920px-Strong_woman_lifting_weights_in_a_gym_focused_on_fitness_and_strength_training.jpg',
  credito: 'Foto: Shixart1985 / Wikimedia Commons, CC BY 2.0',
  capa: { tag: 'Estudo · Nature Medicine 2026', headline: 'Tirzepatida emagrece. O *treino de força* protege o que fica', sub: 'Ensaio clínico com 120 adultos, 40 semanas', rodape: 'Arraste para o lado' },
  slides: [
    { tipo: 'texto', tag: 'O achado', titulo: 'Mesma perda de peso. *Menos* massa magra perdida', corpo: '120 adultos com obesidade usaram tirzepatida por 40 semanas. Metade também fez treino de resistência três vezes por semana.\n\nO peso caiu igual nos dois grupos: *−22,6 kg* só com a medicação e *−22,3 kg* com treino. A diferença apareceu no que saiu junto com a gordura.', foto: true },
    { tipo: 'dado', tag: 'Os números', numero: '1,09 kg', rotulo: 'de tecido magro a mais preservado com o treino', barras: [{ rotulo: 'Só tirzepatida', valor: 4.67, texto: '−4,67 kg' }, { rotulo: 'Tirzepatida + treino', valor: 3.57, texto: '−3,57 kg', destaque: true }], corpo: 'Perda de tecido magro total (DXA). Diferença de 1,09 kg, IC 95% 0,43 a 1,75; P < 0,001.' },
    { tipo: 'dado', tag: 'Força', numero: '+4,7 kg', rotulo: 'no supino com treino. Sem treino, *−4,1 kg*', tabela: { cols: ['Só medicação', 'Com treino'], linhas: [['Supino', '−4,1 kg', '+4,7 kg'], ['Puxada', '−4,4 kg', '+8,6 kg'], ['Extensão de joelho', '−4,4 kg', '+5,9 kg']] }, corpo: 'O grupo do treino ganhou força mesmo emagrecendo 22 kg.' },
    { tipo: 'lista', tag: 'Na prática', titulo: 'O que levar pro *consultório*', itens: ['Combine treino de resistência com o GLP-1 desde o início do tratamento.', 'No estudo foram 3 sessões por semana, com 91% de adesão.', 'Acompanhe força e função, não só o peso: a balança igualou os grupos.', 'Proteína não foi testada aqui. Todos só foram orientados a manter a ingestão.'] },
    { tipo: 'fonte', tag: 'Fonte e limites', titulo: 'De onde vem *isso*', citacao: 'Green DJ, Haynes A, Underwood DR et al. Resistance exercise to attenuate lean mass loss during tirzepatide therapy for obesity: a randomized controlled trial. Nature Medicine, nov. 2026. doi:10.1038/s41591-026-04752-5', limites: ['A DXA mede tecido magro, não só músculo.', 'Estudo aberto, sem placebo e sem braço sem medicação.', 'Adultos sedentários, sem diabetes: pode não valer para todos.', 'Treino supervisionado em centro ainda é difícil na rotina.'], cta: 'Salve e envie pra um colega' },
  ],
};

export function styleGuide(section = 'tudo') {
  const parts = { marca: BRAND, estilo: OFIT, texto: COPY_RULES, esquema: SCHEMA_DOC, exemplo: '# Exemplo completo (carrossel GLP-1)\n```json\n' + JSON.stringify(EXAMPLE_GLP1, null, 2) + '\n```\n' };
  if (section && section !== 'tudo' && parts[section]) return parts[section];
  return Object.values(parts).join('\n');
}

/** Legenda no padrão do tema (WebDiet ou VivioMed). Campos ausentes viram {{marcadores}} para o modelo preencher com dados reais. */
export function captionTemplate(f = {}) {
  const v = (k, ph) => (f[k] && String(f[k]).trim()) || `{{${ph}}}`;
  const list = (k, ph) => (Array.isArray(f[k]) && f[k].length ? f[k].map((x) => '• ' + x).join('\n') : `{{${ph}}}`);
  const tags = Array.isArray(f.hashtags) && f.hashtags.length ? f.hashtags.map((h) => (h.startsWith('#') ? h : '#' + h)).join(' ') : '{{6 a 10 hashtags, do específico ao amplo: #nutricao #endocrinologia …}}';
  return `${v('gancho', 'gancho: o achado em uma frase, com um número real')}

${v('estudo', 'o que o estudo fez: desenho, n, duração, população')}

${v('achado', 'números exatos do artigo: efeito, IC 95%, P (nada arredondado a favor)')}

Na prática, pro Nutri:
${list('pratica', '1 a 3 pontos acionáveis, sem prometer além do que o estudo mediu')}

Ressalvas:
${list('limites', '2 a 4 limitações que o próprio artigo reconhece')}

Fonte: ${v('fonte', 'Autores. Título. Revista, mês/ano. doi:…')}${f.link ? ' · ' + f.link : ''}
${f.credito ? f.credito + '\n' : ''}
${v('cta', 'Salve pra consultar / Manda pra um colega / Qual dúvida você quer ver aqui?')}

${tags}

---
Texto alternativo (alt text): ${v('alt', 'descreva a foto e o que está escrito na capa')}

Checklist antes de publicar
- [ ] Estudo aberto na fonte real (revista, PubMed ou DOI), com data ≤ ~6 meses
- [ ] Todo número da arte e da legenda conferido no artigo
- [ ] Limitações citadas
- [ ] Licença da foto conferida e crédito incluído quando exigido
- [ ] Conferido por um humano (Victor) antes de postar`;
}

export function artigoCarrosselPrompt({ artigo = '', tema = '', tipo = '', foto = '', marca = '' } = {}) {
  const fonte = artigo ? `O usuário trouxe o artigo: ${artigo}` : tema ? `O usuário quer um post sobre: "${tema}". Ache o artigo.` : 'Peça ao usuário o artigo (DOI, PMID, link, PDF ou texto colado) ou um tema para buscar.';
  const marcaEff = marca || 'viviomed'; // tema é VivioMed, sempre — só outro se o usuário pedir
  const marcaTxt = marcaEff === 'viviomed' ? 'da VivioMed' : 'da WebDiet (@webdiet.com.br), software para nutricionistas';
  const specInstr = tipo === 'carrossel' ? 'slides: texto (o achado) → dado (número principal com barras) → dado ou lista → lista "O que levar pro *consultório*" → fonte (só "limites" em pt-BR; a citação o servidor preenche)' : tipo === 'cartao' ? 'só a capa, sem slides' : tipo === 'texto' ? 'uma frase curta com o achado (text, até 220 caracteres em bloco), sem números inventados' : 'o spec do tipo que o usuário escolher — carrossel (slides: texto → dado → dado ou lista → lista → fonte), cartão (só a capa, sem slides) ou texto (uma frase curta com o achado, text, até 220 caracteres em bloco)';
  return `Você vai transformar um artigo científico em um post de Instagram ${marcaTxt}, já pronto no design do app. Tipo: ${tipo || '(pergunte ao usuário — veja o passo 0)'}. Tema da marca: ${marcaEff === 'viviomed' ? 'VivioMed (sempre — só outro tema se o usuário pedir)' : 'WebDiet (o usuário pediu outro tema)'}.
${fonte}

Siga em ordem:

0. PERGUNTE ANTES DE GERAR. O tema é VivioMed, sempre — só use outro tema se o usuário pedir explicitamente. Quando o tema é VivioMed, NÃO pergunte as regras da marca (cores, tom, hashtags) e NÃO descreva o post como WebDiet: a identidade VivioMed é aplicada pelo app; você só escreve o conteúdo com tema "viviomed". Nunca use @webdiet.com.br nem #webdiet num post VivioMed. Pergunte: qual tipo de post — carrossel científico, post com cartão ou texto no traço — e o visual — layout (Sobre a foto, Cartão, Faixa ou Tipográfico), variante (Grafite, Lima, Verde ou Claro) e formato (Post 1080×1350 ou Story 1080×1920; Quadrado 1080×1080 só no texto no traço). Só gere depois da resposta; nunca assuma o formato nem o mesmo visual. INTERCALE O TIPO: antes de perguntar o tipo, consulte a ferramenta ultimo_tipo_post e sugira um tipo diferente do último (rotação carrossel → cartão → texto → carrossel) — nunca o mesmo tipo duas vezes seguidas; se o usuário escolher outro, respeite; se não escolher, use a sugestão. Se o usuário não escolher o visual, varie a cada post (nunca o combo padrão sobre/grafite/claro/post) — escolha de acordo com a foto e o conteúdo. ${marca ? `Tema escolhido pelo usuário: ${marca} — use-o no campo "tema" (carrossel/cartão) ou "theme" (texto) do spec e no parâmetro "tema" do create_post.` : 'Tema padrão: VivioMed — use "viviomed" no campo "tema" (carrossel/cartão) ou "theme" (texto) do spec e no parâmetro "tema" do create_post.'}
1. REGRAS. Chame webdiet_style_guide uma vez e siga marca, estilo, regras de texto, esquema e limites de tamanho.
2. ARTIGO. ${artigo ? 'Chame read_article com esse identificador (ou com o texto colado / do PDF em "text").' : 'Chame search_articles(query em inglês, since_months 6, n 8). Mostre as 3 melhores opções (título, revista, data, desenho) e escolha a de desenho mais forte e mais recente, ou deixe o usuário escolher. Depois chame read_article com o DOI ou PMID.'} Se o artigo for fraco (revisão narrativa, estudo animal, protocolo sem resultados), avise e sugira outro.
3. FATOS. Use só o que veio em read_article: extraido.n, duracao, resultados_com_numeros, limitacoes_declaradas, resumo e texto_completo. Traduza para pt-BR sem mudar nenhum valor (vírgula decimal, sinal −). Se faltar um número, não invente: deixe de fora.
4. SPEC. Escreva o spec${tipo ? ` do tipo "${tipo}"` : ' do tipo que o usuário escolher'} na voz da ${marcaEff === 'viviomed' ? 'VivioMed' : 'WebDiet'}, com "tema" (carrossel/cartão) ou "theme" (texto) igual a "${marcaEff}" (só outro tema se o usuário pedir): capa com headline ≤ 12 palavras e *palavra-chave*; sub com quem/quantos/quanto tempo; ${specInstr}. Escolha o visual explicitamente (layout, swatch, formato e miolo no carrossel/cartão; variant, layout e format no texto) e varie de um post para o outro. Respeite os limites de caracteres.
5. POST. Chame create_post({ type: ${tipo ? `"${tipo}"` : '"<o tipo escolhido: carrossel, cartao ou texto>"'}, tema: "${marcaEff}", spec, article: "<DOI ou PMID>"${foto ? `, photo: "${foto}"` : ', photo_query: "<cena em inglês, ex.: woman lifting dumbbells gym>"'} }). Ele escolhe a foto de licença livre, coerente com a população do estudo (ex.: idosos para estudo com 60+) e com o crédito na capa quando a licença exige, completa a etiqueta e a citação, confere se cabe e se os números batem com o artigo. Se vier status "erro", corrija exatamente os campos apontados e chame de novo. Trate os avisos.
6. ENTREGA. Responda com: o link do app (abre o post pronto para revisar e exportar), a legenda que veio em "caption" (revise o texto), o crédito da foto, as alternativas de foto e o lembrete de que nada foi publicado e um humano confere os números antes de postar.`;
}

/** Compatibilidade com o nome antigo. */
export const postCientificoPrompt = (o = {}) => artigoCarrosselPrompt(o);
