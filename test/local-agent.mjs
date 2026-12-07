// Testes do modo local sem token: descoberta Ollama/LM Studio, JSON do modelo,
// loop de correção e um fluxo ponta a ponta com servidor Ollama simulado +
// MCP local de verdade (artigo em arquivo, sem foto: nada sai da máquina
// além do link do app, que é só uma URL).
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  detectLocalModel, createLocalModelClient, parseModelJson, chooseLocalModel,
} from '../src/local-model.js';
import {
  generateLocalPost, translateTopicQuery, validateContent, contentToSpec, captionOverrides,
} from '../src/local-agent.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
let fails = 0;
const ok = (c, m) => { console.log((c ? '  ✔ ' : '  ✘ ') + m); if (!c) fails++; };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m} (${JSON.stringify(a)})`);
const resp = (status, obj) => ({ ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(obj) });

const ARTICLE = {
  titulo: 'Resistance exercise during tirzepatide therapy', revista: 'Nature Medicine', data: '2026-11-01',
  desenho: 'ensaio clínico randomizado', forca_evidencia: 8, doi: '10.1038/s41591-026-04752-5',
  citacao: 'Green DJ et al. Resistance exercise. Nature Medicine, nov. 2026. doi:10.1038/s41591-026-04752-5',
  etiqueta_capa: 'Estudo · Nature Medicine 2026', resumo: '120 adults, 40 weeks. Lean mass loss differed by 1.09 kg.',
  extraido: {
    n: '120 adults', duracao: '40 weeks', populacao: ['120 adults with obesity'],
    intervencao_comparacao: ['tirzepatide plus resistance training versus tirzepatide alone'],
    resultados_com_numeros: ['Lean mass loss was 4.67 kg versus 3.57 kg; difference 1.09 kg, 95% CI 0.43 to 1.75; P < 0.001.'],
    limitacoes_declaradas: ['Open-label study.', 'DXA measures lean tissue, not only muscle.'],
  },
  numeros_do_artigo: ['120', '40', '1.09', '4.67', '3.57', '0.43', '1.75'],
  avisos: [],
};
const CONTENT = {
  capa: { headline: 'Tirzepatida emagrece. O *treino de força* protege o que fica', sub: 'Ensaio clínico com 120 adultos, 40 semanas' },
  achado: { titulo: 'Mesma perda de peso. *Menos* massa magra perdida', corpo: '120 adultos usaram tirzepatida por 40 semanas. Metade também fez treino de resistência.\n\nA diferença apareceu no tecido magro preservado.' },
  numeros: {
    numero: '1,09 kg', rotulo: 'de tecido magro a mais preservado com o treino',
    barras: [
      { rotulo: 'Só tirzepatida', valor: 4.67, texto: '−4,67 kg', destaque: false },
      { rotulo: 'Tirzepatida + treino', valor: 3.57, texto: '−3,57 kg', destaque: true },
    ],
    corpo: 'Diferença de 1,09 kg, IC 95% 0,43 a 1,75; P < 0,001.',
  },
  pratica: { titulo: 'O que levar pro *consultório*', itens: ['Combine treino de resistência com o GLP-1 desde o início.', 'Acompanhe força e função, não só o peso.'] },
  limites: ['Estudo aberto, sem placebo.', 'A DXA mede tecido magro, não só músculo.'],
  photo_query: 'glp-1 injection pen close up',
  legenda: {
    gancho: 'Tirzepatida emagrece. O treino de força protege o que fica.',
    estudo: 'Ensaio clínico com 120 adultos, 40 semanas.',
    achado: 'O treino preservou 1,09 kg de tecido magro a mais.',
    pratica: ['Combine treino de resistência com o GLP-1.'],
    limites: ['Estudo aberto, sem placebo.'],
    hashtags: ['#glp1', 'treino de força'], alt: 'Capa sobre tirzepatida e treino de força.',
  },
};

// ---- JSON tolerante
eq(parseModelJson('<think>hm</think>```json\n{"a":1}\n```'), { a: 1 }, 'parseModelJson tira think e cerca de código');
eq(parseModelJson('antes {"a":{"b":"}"}} depois'), { a: { b: '}' } }, 'parseModelJson acha o objeto no meio do texto');

// ---- escolha de modelo
eq(chooseLocalModel([{ name: 'nomic-embed-text' }, { name: 'qwen3:4b' }, { name: 'qwen3:14b' }, { name: 'llama3.1:8b' }]),
  'qwen3:14b', 'escolhe o melhor modelo instalado (ignora embedding)');
let threw = '';
try { await detectLocalModel({ provider: 'openai', baseUrl: 'https://api.openai.com/v1', fetchImpl: async () => resp(200, {}) }); }
catch (e) { threw = e.message; }
ok(/só usa modelo na própria máquina/.test(threw), 'endpoint remoto é recusado por padrão (zero token)');
threw = '';
try { await detectLocalModel({ model: 'qwen3:cloud', fetchImpl: async () => resp(200, {}) }); }
catch (e) { threw = e.message; }
ok(/parece ser de nuvem/.test(threw), 'modelo cloud é recusado por padrão');

// ---- descoberta Ollama e LM Studio
const ollamaFetch = async (url) => {
  if (String(url).endsWith('/api/tags')) return resp(200, { models: [{ name: 'qwen3:8b', details: { parameter_size: '8.2B' } }] });
  throw new Error('url inesperada ' + url);
};
let cfg = await detectLocalModel({ fetchImpl: ollamaFetch });
ok(cfg.provider === 'ollama' && cfg.model === 'qwen3:8b', 'detecta Ollama em 127.0.0.1:11434');
const lmFetch = async (url) => {
  if (String(url).includes('11434')) throw new Error('connection refused');
  if (String(url).endsWith('/v1/models')) return resp(200, { data: [{ id: 'qwen3-14b' }] });
  throw new Error('url inesperada ' + url);
};
cfg = await detectLocalModel({ fetchImpl: lmFetch });
ok(cfg.provider === 'openai' && cfg.baseUrl.endsWith(':1234/v1') && cfg.model === 'qwen3-14b', 'detecta LM Studio em 127.0.0.1:1234/v1');

// ---- cliente Ollama com schema
let seenBody = null;
const ollamaClient = createLocalModelClient(
  { provider: 'ollama', baseUrl: 'http://127.0.0.1:11434', model: 'qwen3:8b' },
  { fetchImpl: async (url, opts) => { seenBody = JSON.parse(opts.body); return resp(200, { message: { content: '{"ok":true}' } }); } },
);
eq((await ollamaClient.chatJson({ user: 'oi', schema: { type: 'object' } })).data, { ok: true }, 'cliente Ollama devolve JSON');
ok(seenBody.format && seenBody.format.type === 'object' && seenBody.stream === false, 'Ollama recebe format=JSON Schema e stream=false');

// ---- cliente OpenAI-compatível com fallback de response_format
let calls = 0;
const lmClient = createLocalModelClient(
  { provider: 'openai', baseUrl: 'http://127.0.0.1:1234/v1', model: 'qwen3-14b' },
  {
    fetchImpl: async () => {
      calls++;
      if (calls === 1) return resp(400, { error: { message: 'response_format json_schema unsupported' } });
      return resp(200, { choices: [{ message: { content: '{"ok":true}' } }] });
    },
  },
);
eq((await lmClient.chatJson({ user: 'oi', schema: { type: 'object' } })).data, { ok: true }, 'LM Studio: fallback quando json_schema não é aceito');
ok(calls === 2, 'fallback tentou de novo uma vez');

// ---- molde do conteúdo
eq(validateContent('carrossel', CONTENT), [], 'conteúdo válido passa no molde');
const spec = contentToSpec('carrossel', CONTENT, { tema: 'viviomed', visual: { layout: 'variar', swatch: 'lima', formato: 'post', miolo: 'claro' } });
ok(spec.tema === 'viviomed' && spec.swatch === 'lima' && !spec.layout && spec.slides.length === 4 && spec.slides[3].tipo === 'fonte',
  'contentToSpec monta carrossel VivioMed e omite visual "variar"');
eq(captionOverrides(CONTENT).hashtags, ['glp1', 'treinodeforça'], 'hashtags da legenda são limpas');

// ---- loop de correção: molde errado, depois certo
{
  const queue = [
    { ...CONTENT, capa: { headline: 'Sem asterisco na manchete', sub: CONTENT.capa.sub } },
    CONTENT,
  ];
  let toolCalls = 0;
  const model = { chatJson: async () => ({ data: queue.shift(), raw: '' }) };
  const tools = { createPost: async () => { toolCalls++; return { status: 'ok', link: 'https://app/#carrossel?spec=x', warnings: [] }; } };
  const r = await generateLocalPost({ model, tools, type: 'carrossel', article: ARTICLE, attempts: 3 });
  ok(r.attemptsUsed === 2 && toolCalls === 1, 'loop corrige o molde antes de chamar o MCP');
}
// ---- loop de correção: número fora do artigo
{
  let n = 0;
  const model = { chatJson: async () => ({ data: CONTENT, raw: '' }) };
  const tools = {
    createPost: async () => (++n === 1
      ? { status: 'ok', link: 'x', warnings: ['Números que não achei no artigo: capa.headline: 99'] }
      : { status: 'ok', link: 'https://app/#carrossel?spec=x', warnings: [] }),
  };
  const r = await generateLocalPost({ model, tools, type: 'carrossel', article: ARTICLE, attempts: 3 });
  ok(r.attemptsUsed === 2 && n === 2, 'loop corrige número que não está no artigo');
}
// ---- tradução do tema
eq(await translateTopicQuery({ chatJson: async () => ({ data: { query: 'creatine older adults' } }) }, 'creatina em idosos'),
  'creatine older adults', 'tema em português vira busca em inglês');

// ---- ponta a ponta: Ollama simulado + CLI + MCP local de verdade
const fakeOllama = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'qwen3:8b', details: { parameter_size: '8.2B' } }] }));
    if (req.url === '/api/chat') {
      return res.end(JSON.stringify({
        message: {
          content: JSON.stringify({
            capa: CONTENT.capa, photo_query: CONTENT.photo_query, legenda: CONTENT.legenda,
          }),
        },
      }));
    }
    res.statusCode = 404; res.end('{}');
  });
});
await new Promise((r) => fakeOllama.listen(0, '127.0.0.1', r));
const port = fakeOllama.address().port;
const dir = await mkdtemp(path.join(tmpdir(), 'webdiet-local-'));
const articleFile = path.join(dir, 'artigo.txt');
await writeFile(articleFile, [
  'Resistance training during tirzepatide therapy: a randomized controlled trial.',
  'We randomized 120 adults with obesity to tirzepatide alone or tirzepatide plus resistance training for 40 weeks.',
  'Lean mass loss was 4.67 kg versus 3.57 kg; difference 1.09 kg, 95% CI 0.43 to 1.75; P < 0.001.',
  'Limitations: open-label design and DXA measures lean tissue, not only muscle.',
].join('\n'));
const runCli = (argv) => new Promise((resolve) => {
  const p = spawn(process.execPath, [path.join(HERE, '..', 'bin', 'local.js'), ...argv], { cwd: dir });
  let out = '', err = '';
  p.stdout.on('data', (c) => { out += c; });
  p.stderr.on('data', (c) => { err += c; });
  p.on('close', (code) => resolve({ code, out, err }));
});
const doctor = await runCli(['--doctor', '--test-model', '--url', `http://127.0.0.1:${port}`, '--sem-render']);
ok(doctor.code === 0 && /Pronto para gerar sem token/.test(doctor.out), 'CLI --doctor com Ollama simulado' + (doctor.code ? ': ' + doctor.err : ''));
const gen = await runCli([
  '--arquivo', articleFile, '--tipo', 'cartao', '--visual', 'variar', '--sem-foto', '--sem-render',
  '--url', `http://127.0.0.1:${port}`, '--json', '--sem-salvar',
]);
let parsed = null;
try { parsed = JSON.parse(gen.out); } catch { /* mostra abaixo */ }
ok(gen.code === 0 && parsed && parsed.custo_api === 0 && /#cartao\?spec=/.test(parsed.link) && /1,09 kg/.test(parsed.legenda),
  'CLI gera cartão ponta a ponta sem token' + (gen.code || !parsed ? ': ' + gen.err + gen.out : ''));
await new Promise((r) => fakeOllama.close(r));

console.log(fails ? `\n${fails} falha(s)` : '\nTudo certo (modo local).');
process.exit(fails ? 1 : 0);
