#!/usr/bin/env node
// Modo LOCAL, sem consumir token de API:
//   modelo rodando na sua máquina (Ollama ou LM Studio) escreve o texto;
//   o MCP local busca o artigo, escolhe a foto, valida e devolve o link.
//
//   npm run local -- --doctor
//   npm run local -- --doi 10.1038/s41591-026-04752-5
//   npm run local -- --assunto "creatina em idosos"
//   npm run local -- --arquivo artigo.txt --tipo cartao --visual variar
import { createInterface } from 'node:readline/promises';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { detectLocalModel, createLocalModelClient } from '../src/local-model.js';
import { connectLocalMcp } from '../src/local-mcp.js';
import { generateLocalPost, translateTopicQuery, compactArticle } from '../src/local-agent.js';

const HELP = `WebDiet/VivioMed local — post pronto sem consumir token de API

Uso:
  npm run local -- --doctor
  npm run local -- --doi 10.1038/s41591-026-04752-5
  npm run local -- --assunto "creatina em idosos"
  npm run local -- --arquivo artigo.txt --tipo cartao --visual variar

Modelo local (um dos dois):
  Ollama:    instale o Ollama e rode: ollama pull qwen3:8b
  LM Studio: baixe um modelo e ligue Developer → Start Server

Opções:
  --doctor                 confere modelo local + MCP local (não gera post)
  --test-model             no --doctor, testa também uma resposta JSON do modelo
  --list-models            lista os modelos instalados no servidor local
  --provider ollama|lmstudio|openai|auto
  --model NOME             ex.: qwen3:8b (sem isso, escolhe o melhor instalado)
  --url URL                ex.: http://127.0.0.1:11434 ou http://127.0.0.1:1234/v1
  --doi DOI|--artigo ID    DOI, PMID, PMCID ou URL do artigo
  --assunto TEXTO          tema em português (o modelo traduz para a busca)
  --busca TEXTO            consulta científica já em inglês
  --arquivo CAMINHO        texto/resumo do artigo num arquivo .txt/.md
  --meses N                janela da busca por tema (padrão 6)
  --escolha N              escolhe o N-ésimo artigo da busca sem perguntar
  --tipo carrossel|cartao|texto
  --tema viviomed|webdiet  padrão viviomed; webdiet só se você pedir
  --visual variar          deixa o visual variar sozinho
  --layout sobre|cartao|faixa|tipografico|limpo
  --variante grafite|lima|verde|claro
  --formato post|story|square
  --miolo claro|escuro     só carrossel
  --foto-query TEXTO       cena da foto em inglês (senão o modelo sugere)
  --sem-foto               post tipográfico/limpo, sem buscar foto
  --fotos-pro              usa chaves Pexels/Unsplash/Pixabay do ambiente, se existirem
  --sem-render             não confere o caber renderizando (mais rápido)
  --tentativas N           correções automáticas do modelo (padrão 3)
  --sim                    aceita sugestões (tipo sugerido, visual variar, 1º artigo)
  --out PASTA              onde salvar link/legenda/spec (padrão ./saida-local/…)
  --sem-salvar             não salva arquivos
  --abrir                  abre o link do app no navegador ao terminar
  --json                   saída final em JSON (logs vão para stderr)
  --allow-remote-model     permite modelo fora de localhost (rede local; pode custar)
`;

function parseArgs(argv) {
  const o = { _: [] };
  const flags = new Set(['doctor', 'test-model', 'list-models', 'sem-foto', 'fotos-pro', 'sem-render', 'sim', 'sem-salvar', 'abrir', 'open', 'json', 'allow-remote-model', 'help']);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') { o.help = true; continue; }
    if (!a.startsWith('--')) { o._.push(a); continue; }
    const eq = a.indexOf('=');
    const k = eq >= 0 ? a.slice(2, eq) : a.slice(2);
    if (flags.has(k)) { o[k] = true; continue; }
    const v = eq >= 0 ? a.slice(eq + 1) : argv[++i];
    if (v == null || v.startsWith('--')) throw new Error(`Falta o valor de --${k}. Veja --help.`);
    o[k] = v;
  }
  return o;
}

const log = (...a) => console.error(...a);
const norm = (s) => String(s || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
function normType(v) {
  const t = norm(v);
  if (['carrossel', 'carousel'].includes(t)) return 'carrossel';
  if (['cartao', 'card', 'post'].includes(t)) return 'cartao';
  if (['texto', 'text'].includes(t)) return 'texto';
  return null;
}
function oneOf(label, v, allowed) {
  if (v == null) return undefined;
  const x = norm(v);
  if (!allowed.includes(x)) throw new Error(`--${label} inválido: "${v}". Use: ${allowed.join(' | ')}`);
  return x;
}
function slug(s) {
  return norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'post';
}
function stamp() {
  const d = new Date(), p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}
function looksLikeArticleId(s) {
  return /10\.\d{4,9}\//.test(s) || /^PMC\d+$/i.test(s) || /^\d{5,9}$/.test(s) || /^https?:\/\//i.test(s);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) { console.log(HELP); return; }
  const interactive = !!(process.stdin.isTTY && process.stdout.isTTY);
  const rl = interactive ? createInterface({ input: process.stdin, output: args.json ? process.stderr : process.stdout }) : null;
  const ask = async (q) => (await rl.question(q)).trim();
  const choose = async (title, options, defIndex = 0) => {
    log('\n' + title);
    options.forEach((op, i) => log(`  ${i + 1}. ${op.label}${i === defIndex ? '  (sugerido)' : ''}`));
    for (;;) {
      const a = await ask(`Escolha [${defIndex + 1}]: `);
      if (!a) return options[defIndex].value;
      const n = parseInt(a, 10);
      if (n >= 1 && n <= options.length) return options[n - 1].value;
      const byName = options.find((op) => norm(op.value) === norm(a) || norm(op.label) === norm(a));
      if (byName) return byName.value;
      log('Não entendi. Digite o número da opção.');
    }
  };
  const yesNo = async (q, def = true) => {
    const a = norm(await ask(`${q} [${def ? 'S/n' : 's/N'}]: `));
    if (!a) return def;
    return ['s', 'sim', 'y', 'yes'].includes(a);
  };

  let tools = null;
  try {
    const providerRaw = norm(args.provider || process.env.LOCAL_MODEL_PROVIDER || 'auto');
    const provider = providerRaw === 'lmstudio' || providerRaw === 'lm-studio' ? 'openai' : providerRaw;
    if (!['auto', 'ollama', 'openai'].includes(provider)) throw new Error('--provider inválido. Use ollama, lmstudio, openai ou auto.');
    const modelConfig = await detectLocalModel({
      provider,
      baseUrl: args.url || args['base-url'] || process.env.LOCAL_MODEL_URL || '',
      model: args['list-models'] ? '' : (args.model || process.env.LOCAL_MODEL || ''),
      apiKey: process.env.LOCAL_MODEL_API_KEY || '',
      allowRemote: !!args['allow-remote-model'],
    });
    const model = createLocalModelClient(modelConfig, {
      timeoutMs: Math.max(30, parseInt(args.timeout || '600', 10) || 600) * 1000,
    });
    log(`Modelo local: ${modelConfig.model} · ${modelConfig.label} em ${modelConfig.baseUrl} · custo de API: zero`);

    if (args['list-models']) {
      console.log(modelConfig.models.map((m) => m.name || m.id).join('\n'));
      return;
    }

    tools = await connectLocalMcp({
      appUrl: args['app-url'] || process.env.APP_URL || undefined,
      specDir: process.env.SPEC_DIR || undefined,
      noRender: !!args['sem-render'],
      photoKeys: !!args['fotos-pro'],
    });
    log('MCP local: ligado (stdio, na sua máquina)');

    if (args.doctor) {
      const u = await tools.ultimoTipo().catch(() => null);
      if (u) log(u._text || `Último tipo: ${u.ultimo_tipo || '—'} · sugestão: ${u.sugestao || 'variar'}`);
      if (args['test-model']) {
        const { data } = await model.chatJson({
          system: 'Responda somente com JSON válido.',
          user: 'Devolva {"ok":true,"idioma":"pt-BR"}',
          schema: { type: 'object', properties: { ok: { type: 'boolean' }, idioma: { type: 'string' } }, required: ['ok', 'idioma'] },
          temperature: 0, maxTokens: 80, context: 4096,
        });
        log('Teste do modelo: ' + JSON.stringify(data));
      }
      console.log('Pronto para gerar sem token. Exemplo: npm run local -- --assunto "creatina em idosos"');
      return;
    }

    const tema = oneOf('tema', args.tema || 'viviomed', ['viviomed', 'webdiet']);
    const ultimo = await tools.ultimoTipo().catch(() => ({}));
    let type = args.tipo ? normType(args.tipo) : null;
    if (args.tipo && !type) throw new Error('--tipo inválido. Use carrossel, cartao ou texto.');
    if (!type) {
      if (interactive && !args.sim) {
        const opts = [
          { value: 'carrossel', label: 'Carrossel científico' },
          { value: 'cartao', label: 'Post com cartão (uma imagem)' },
          { value: 'texto', label: 'Texto no traço (frase)' },
        ];
        const def = Math.max(0, opts.findIndex((o) => o.value === ultimo.sugestao));
        if (ultimo.ultimo_tipo) log(`Último post: ${ultimo.ultimo_tipo}. Para intercalar, sugiro: ${ultimo.sugestao}.`);
        type = await choose('Qual formato de post?', opts, def);
      } else if (args.sim && ultimo.sugestao) {
        type = ultimo.sugestao;
        log(`Formato (sugestão da rotação): ${type}`);
      } else {
        throw new Error('Diga o formato com --tipo carrossel|cartao|texto (ou rode num terminal para eu perguntar, ou use --sim para aceitar a sugestão).');
      }
    }

    const visual = {};
    if (norm(args.visual) === 'variar') {
      visual.layout = visual.swatch = visual.formato = visual.miolo = 'variar';
    } else if (args.visual) {
      throw new Error('--visual só aceita "variar". Para escolher, use --layout, --variante, --formato e --miolo.');
    }
    if (args.layout) visual.layout = oneOf('layout', args.layout, ['sobre', 'cartao', 'faixa', 'tipografico', 'limpo', 'variar']);
    if (args.variante || args.swatch) visual.swatch = oneOf('variante', args.variante || args.swatch, ['grafite', 'lima', 'verde', 'claro', 'variar']);
    if (args.formato) visual.formato = oneOf('formato', args.formato, ['post', 'story', 'square', 'variar']);
    if (args.miolo) visual.miolo = oneOf('miolo', args.miolo, ['claro', 'escuro', 'variar']);
    const visualChosen = Object.keys(visual).length > 0;
    if (!visualChosen) {
      if (interactive && !args.sim) {
        const mode = await choose('Visual do post?', [
          { value: 'variar', label: 'Variar sozinho (recomendado)' },
          { value: 'escolher', label: 'Escolher layout, variante e formato' },
        ]);
        if (mode === 'variar') {
          visual.layout = visual.swatch = visual.formato = visual.miolo = 'variar';
        } else if (type === 'texto') {
          visual.layout = await choose('Layout?', ['sobre', 'cartao', 'faixa', 'limpo'].map((v) => ({ value: v, label: v })));
          visual.swatch = await choose('Variante?', ['grafite', 'lima', 'verde', 'claro'].map((v) => ({ value: v, label: v })));
          visual.formato = await choose('Formato?', [
            { value: 'story', label: 'Story 1080×1920' }, { value: 'post', label: 'Post 1080×1350' }, { value: 'square', label: 'Quadrado 1080×1080' },
          ]);
        } else {
          visual.layout = await choose('Layout?', [
            { value: 'sobre', label: 'Sobre a foto' }, { value: 'cartao', label: 'Cartão' },
            { value: 'faixa', label: 'Faixa' }, { value: 'tipografico', label: 'Tipográfico (sem foto)' },
          ]);
          visual.swatch = await choose('Variante?', ['grafite', 'lima', 'verde', 'claro'].map((v) => ({ value: v, label: v })));
          visual.formato = await choose('Formato?', [
            { value: 'post', label: 'Post 1080×1350' }, { value: 'story', label: 'Story 1080×1920' },
          ]);
          if (type === 'carrossel') visual.miolo = await choose('Miolo?', [
            { value: 'claro', label: 'Claro' }, { value: 'escuro', label: 'Escuro' },
          ]);
        }
      } else if (args.sim) {
        visual.layout = visual.swatch = visual.formato = visual.miolo = 'variar';
      } else {
        throw new Error('Diga o visual com --visual variar (ou --layout/--variante/--formato), rode num terminal para eu perguntar, ou use --sim.');
      }
    }
    const noPhoto = !!args['sem-foto'] || visual.layout === 'tipografico' || visual.layout === 'limpo';
    if (noPhoto && visual.layout && !['tipografico', 'limpo', 'variar'].includes(visual.layout)) {
      visual.layout = type === 'texto' ? 'limpo' : 'tipografico';
      log('Sem foto: layout ajustado para ' + visual.layout + '.');
    }

    let articleId = args.doi || args.artigo || '';
    let subject = args.assunto || '';
    let query = args.busca || '';
    const positional = args._.join(' ').trim();
    if (!articleId && !subject && !query && !args.arquivo && positional) {
      if (looksLikeArticleId(positional)) articleId = positional; else subject = positional;
    }
    if (!articleId && !subject && !query && !args.arquivo) {
      if (!interactive) throw new Error('Informe --doi, --assunto, --busca ou --arquivo. Veja --help.');
      const a = await ask('\nDOI/PMID/link do artigo — ou um tema para buscar: ');
      if (!a) throw new Error('Nada informado.');
      if (looksLikeArticleId(a)) articleId = a; else subject = a;
    }

    let article;
    if (args.arquivo) {
      const text = await readFile(args.arquivo, 'utf8');
      if (text.length > 400000) throw new Error('Arquivo grande demais (máx. 400 mil caracteres). Cole só o resumo + resultados + limitações.');
      log('Lendo o artigo do arquivo…');
      article = await tools.readArticle({ text });
    } else if (articleId) {
      log('Lendo o artigo…');
      article = await tools.readArticle({ id: articleId });
    } else {
      if (!query) {
        log('Traduzindo o tema para a busca científica…');
        query = await translateTopicQuery(model, subject);
      }
      const months = Math.max(1, Math.min(60, parseInt(args.meses || '6', 10) || 6));
      log(`Buscando estudos: "${query}" (últimos ${months} meses)…`);
      const found = await tools.searchArticles(query, months, 8);
      if (found._isError) throw new Error(found._text || 'busca de artigos falhou');
      const arts = found.artigos || [];
      if (!arts.length) throw new Error(`Nenhum artigo para "${query}". Amplie --meses ou mude o tema.`);
      let pick = null;
      if (args.escolha) pick = arts[(parseInt(args.escolha, 10) || 1) - 1];
      else if (interactive && !args.sim) {
        const top = arts.slice(0, 5);
        const idx = await choose('Qual estudo?', top.map((a, i) => ({
          value: i, label: `[${a.desenho}] ${a.titulo} — ${a.revista}, ${a.data}`,
        })));
        pick = top[idx];
      } else pick = arts[0];
      if (!pick) throw new Error('--escolha fora da lista de artigos encontrados.');
      log(`Estudo escolhido: [${pick.desenho}] ${pick.titulo} (${pick.revista}, ${pick.data})`);
      article = await tools.readArticle({ id: pick.doi || pick.pmid || pick.url });
    }
    if (article._isError) throw new Error(article._text || 'não consegui ler o artigo');
    log(`Artigo: ${article.titulo} · ${article.revista} · ${article.desenho}`);
    for (const w of article.avisos || []) log('Aviso do artigo: ' + w);
    if ((article.forca_evidencia || 0) <= 2) {
      log('Atenção: desenho de evidência fraca para post científico.');
      if (interactive && !args.sim && !(await yesNo('Continuar mesmo assim?', false))) {
        log('Parado. Rode de novo com outro tema/artigo.');
        return;
      }
    }

    const attempts = Math.max(1, Math.min(5, parseInt(args.tentativas || '3', 10) || 3));
    const { result, content, attemptsUsed } = await generateLocalPost({
      model, tools, type, tema, visual, article,
      photoQuery: args['foto-query'] || '', noPhoto, attempts, log,
    });
    if (!result || result.status !== 'ok' || !result.link) throw new Error((result && result._text) || 'o MCP local não devolveu o link do post');

    let savedTo = null;
    if (!args['sem-salvar']) {
      savedTo = path.resolve(args.out || path.join('saida-local', `${stamp()}-${slug(result.summary || article.titulo)}`));
      await mkdir(savedTo, { recursive: true });
      await writeFile(path.join(savedTo, 'link.txt'), result.link + '\n');
      await writeFile(path.join(savedTo, 'legenda.md'), result.caption + '\n');
      await writeFile(path.join(savedTo, 'spec.json'), JSON.stringify(result.spec, null, 2) + '\n');
      await writeFile(path.join(savedTo, 'post.json'), JSON.stringify({
        modelo_local: { provider: modelConfig.provider, model: modelConfig.model, baseUrl: modelConfig.baseUrl },
        tipo: type, tema, visual, tentativas: attemptsUsed,
        artigo: compactArticle(article), conteudo_modelo: content,
        link: result.link, legenda: result.caption, avisos: result.warnings || [], notas: result.notes || [],
        foto: result.photo || null, alternativas: result.alternatives || [],
      }, null, 2) + '\n');
    }

    if (args.json) {
      console.log(JSON.stringify({
        ok: true, custo_api: 0,
        modelo_local: { provider: modelConfig.provider, model: modelConfig.model, baseUrl: modelConfig.baseUrl },
        tipo: type, tema, tentativas: attemptsUsed,
        artigo: { titulo: article.titulo, revista: article.revista, desenho: article.desenho, doi: article.doi || null },
        link: result.link, legenda: result.caption,
        avisos: result.warnings || [], notas: result.notes || [],
        foto: result.photo || null, alternativas: result.alternatives || [],
        salvo_em: savedTo,
      }, null, 2));
    } else {
      console.log(`\nPronto: ${result.summary}`);
      console.log(`Link do app: ${result.link}`);
      if (result.warnings && result.warnings.length) console.log('\nAvisos:\n- ' + result.warnings.join('\n- '));
      if (result.notes && result.notes.length) console.log('\n' + result.notes.join('\n'));
      console.log('\nLegenda:\n' + result.caption);
      if (savedTo) console.log('\nSalvo em: ' + savedTo);
      console.log('\nNada foi publicado. Abra o link, confira os números e aprove no app.');
    }
    if (args.abrir || args.open) {
      const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open';
      const cmdArgs = process.platform === 'win32' ? ['/c', 'start', '', result.link] : [result.link];
      spawn(cmd, cmdArgs, { detached: true, stdio: 'ignore' }).unref();
    }
  } finally {
    if (rl) rl.close();
    if (tools) await tools.close();
  }
}

main().catch((e) => {
  console.error('\nErro: ' + (e && e.message ? e.message : e));
  process.exit(1);
});
