// Cliente de modelo LOCAL (Ollama, LM Studio, llama.cpp e outros servidores
// compatíveis com OpenAI rodando na própria máquina).
//
// A promessa do modo local é simples: nenhum token de API é consumido. Por
// isso, por padrão, só aceitamos endpoints em loopback (127.0.0.1/localhost)
// e recusamos nomes de modelo "cloud". Quem quiser apontar para outra máquina
// da rede local precisa dizer isso explicitamente (--allow-remote-model).

const DEFAULT_TIMEOUT_MS = 10 * 60 * 1000;

export const LOCAL_CANDIDATES = [
  { provider: 'ollama', baseUrl: 'http://127.0.0.1:11434', label: 'Ollama' },
  { provider: 'openai', baseUrl: 'http://127.0.0.1:1234/v1', label: 'LM Studio' },
  { provider: 'openai', baseUrl: 'http://127.0.0.1:8080/v1', label: 'llama.cpp / OpenAI local' },
];

function trimSlash(u) { return String(u || '').replace(/\/+$/, ''); }

export function normalizeBaseUrl(provider, baseUrl) {
  let u = trimSlash(baseUrl);
  if (!u) return u;
  if (!/^https?:\/\//i.test(u)) u = 'http://' + u;
  // Ollama: a API nativa fica na raiz; se a pessoa colar /v1, volta para a raiz.
  if (provider === 'ollama') u = u.replace(/\/v1$/i, '');
  // OpenAI-compatível: a base precisa terminar em /v1.
  if (provider === 'openai' && !/\/v1$/i.test(u)) u += '/v1';
  return u;
}

export function isLoopbackUrl(baseUrl) {
  try {
    const h = new URL(baseUrl).hostname.toLowerCase();
    return h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]';
  } catch { return false; }
}

function assertLocalEndpoint(baseUrl, allowRemote) {
  if (!allowRemote && !isLoopbackUrl(baseUrl)) {
    throw new Error(
      `O modo local só usa modelo na própria máquina (${baseUrl} não é localhost). ` +
      'Isso evita consumir token de API sem perceber. Se o modelo roda em outra máquina da sua rede, use --allow-remote-model.'
    );
  }
}

function assertLocalModelName(model, allowRemote) {
  if (!allowRemote && /(^|[:/-])cloud($|[:/-])/i.test(String(model || ''))) {
    throw new Error(
      `O modelo "${model}" parece ser de nuvem. No modo local, baixe um modelo para a máquina ` +
      '(ex.: ollama pull qwen3:8b) ou use --allow-remote-model se você sabe o que está fazendo.'
    );
  }
}

async function fetchJson(fetchImpl, url, opts = {}, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetchImpl(url, { ...opts, signal: ctl.signal });
    const txt = await r.text();
    let j = null;
    try { j = txt ? JSON.parse(txt) : null; } catch { /* corpo não-JSON */ }
    if (!r.ok) {
      const msg = (j && (j.error && (j.error.message || j.error) || j.message)) || txt.slice(0, 300) || ('HTTP ' + r.status);
      const e = new Error(String(msg));
      e.status = r.status;
      e.body = j;
      throw e;
    }
    return j;
  } catch (e) {
    if (e && e.name === 'AbortError') throw new Error(`o modelo local demorou mais de ${Math.round(timeoutMs / 1000)}s para responder`);
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

function modelSizeB(m) {
  const raw = [m && m.name, m && m.id, m && m.details && m.details.parameter_size, m && m.parameter_size]
    .filter(Boolean).join(' ');
  const hit = raw.match(/(\d+(?:\.\d+)?)\s*b\b/i);
  return hit ? parseFloat(hit[1]) : null;
}

/** Nota para escolher sozinho um modelo instalado: português + JSON + tamanho útil. */
export function scoreLocalModel(m) {
  const name = String((m && (m.name || m.id)) || '').toLowerCase();
  if (!name) return -999;
  if (/embed|embedding|rerank|whisper|tts|stt|clip/.test(name)) return -999;
  let s = 0;
  if (/qwen/.test(name)) s += 34;
  else if (/gemma/.test(name)) s += 30;
  else if (/llama/.test(name)) s += 28;
  else if (/mistral|mixtral/.test(name)) s += 26;
  else if (/gpt-oss/.test(name)) s += 24;
  else if (/deepseek/.test(name)) s += 20;
  else if (/phi/.test(name)) s += 14;
  if (/instruct|chat|it\b/.test(name)) s += 8;
  if (/coder|code/.test(name)) s -= 4; // bom de JSON, pior de texto editorial
  if (/vision|vl\b|multimodal/.test(name)) s -= 3;
  if (/cloud/.test(name)) s -= 100;
  const size = modelSizeB(m);
  if (size != null) {
    if (size < 3) s -= 28;
    else if (size < 7) s -= 10;
    else if (size <= 9) s += 16;
    else if (size <= 16) s += 22;
    else if (size <= 35) s += 26;
    else if (size <= 80) s += 10;
    else s -= 12; // enorme: lento demais para o fluxo comum
  }
  return s;
}

export function chooseLocalModel(models, wanted) {
  const list = (models || []).map((m) => (typeof m === 'string' ? { name: m } : m)).filter((m) => m && (m.name || m.id));
  if (wanted) {
    const found = list.find((m) => (m.name || m.id) === wanted);
    if (!found && list.length) {
      throw new Error(`Modelo "${wanted}" não está instalado nesse servidor local. Instalados: ${list.map((m) => m.name || m.id).join(', ')}`);
    }
    return wanted;
  }
  if (!list.length) return null;
  return [...list].sort((a, b) => scoreLocalModel(b) - scoreLocalModel(a))[0].name || [...list].sort((a, b) => scoreLocalModel(b) - scoreLocalModel(a))[0].id;
}

async function listModels(fetchImpl, provider, baseUrl, apiKey, timeoutMs) {
  const headers = apiKey ? { Authorization: 'Bearer ' + apiKey } : {};
  if (provider === 'ollama') {
    const j = await fetchJson(fetchImpl, baseUrl + '/api/tags', { headers }, timeoutMs);
    return (j.models || []).map((m) => ({ name: m.name || m.model, size: m.size, details: m.details || {} }));
  }
  const j = await fetchJson(fetchImpl, baseUrl + '/models', { headers }, timeoutMs);
  return (j.data || []).map((m) => ({ name: m.id, id: m.id }));
}

/**
 * Descobre o servidor de modelo local.
 * opts: { provider: 'auto'|'ollama'|'openai', baseUrl, model, apiKey,
 *         allowRemote, fetchImpl, probeTimeoutMs }
 */
export async function detectLocalModel(opts = {}) {
  const fetchImpl = opts.fetchImpl || fetch;
  const allowRemote = !!opts.allowRemote;
  const wantedModel = opts.model || '';
  assertLocalModelName(wantedModel, allowRemote);

  let candidates;
  if (opts.provider && opts.provider !== 'auto') {
    const fallback = LOCAL_CANDIDATES.find((c) => c.provider === opts.provider);
    candidates = [{ provider: opts.provider, baseUrl: normalizeBaseUrl(opts.provider, opts.baseUrl || fallback.baseUrl), label: fallback.label }];
  } else if (opts.baseUrl) {
    // URL explícita sem provedor: tenta Ollama (raiz) e OpenAI-compatível (/v1).
    candidates = [
      { provider: 'ollama', baseUrl: normalizeBaseUrl('ollama', opts.baseUrl), label: 'Ollama' },
      { provider: 'openai', baseUrl: normalizeBaseUrl('openai', opts.baseUrl), label: 'OpenAI local' },
    ];
  } else {
    candidates = LOCAL_CANDIDATES;
  }

  const errors = [];
  for (const c of candidates) {
    const baseUrl = normalizeBaseUrl(c.provider, c.baseUrl);
    assertLocalEndpoint(baseUrl, allowRemote);
    try {
      const models = await listModels(fetchImpl, c.provider, baseUrl, opts.apiKey, opts.probeTimeoutMs || 2500);
      const model = chooseLocalModel(models, wantedModel);
      if (!model) {
        errors.push(`${c.label} (${baseUrl}) respondeu, mas não tem modelo instalado`);
        continue;
      }
      assertLocalModelName(model, allowRemote);
      return { provider: c.provider, label: c.label, baseUrl, model, models, apiKey: opts.apiKey || '' };
    } catch (e) {
      // Modelo pedido explicitamente e servidor alcançável: o erro é a resposta.
      if (wantedModel && /não está instalado/.test(e.message)) throw e;
      errors.push(`${c.label} (${baseUrl}): ${e.message}`);
    }
  }
  throw new Error(
    'Não achei um modelo local rodando.\n' +
    'Jeito fácil (Ollama): instale o Ollama, rode `ollama pull qwen3:8b` e tente de novo.\n' +
    'Ou abra o LM Studio, baixe um modelo, ligue o servidor local (Developer → Start Server) e tente de novo.\n' +
    'Tentativas: ' + errors.join(' · ')
  );
}

/** Extrai o primeiro objeto JSON de uma resposta de modelo (tolera cerca de código e <think>). */
export function parseModelJson(raw) {
  let t = String(raw || '').trim();
  t = t.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  t = t.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  try { return JSON.parse(t); } catch { /* procura o objeto */ }
  const start = t.indexOf('{');
  if (start < 0) throw new Error('o modelo não devolveu JSON');
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < t.length; i++) {
    const ch = t[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return JSON.parse(t.slice(start, i + 1));
    }
  }
  throw new Error('o modelo devolveu JSON incompleto');
}

export function createLocalModelClient(config, opts = {}) {
  const fetchImpl = opts.fetchImpl || fetch;
  const timeoutMs = opts.timeoutMs || DEFAULT_TIMEOUT_MS;
  const baseUrl = normalizeBaseUrl(config.provider, config.baseUrl);
  const headers = { 'Content-Type': 'application/json', ...(config.apiKey ? { Authorization: 'Bearer ' + config.apiKey } : {}) };

  async function chatRaw({ system, user, schema, temperature = 0.2, maxTokens = 2600, context = 16384 }) {
    const messages = [
      ...(system ? [{ role: 'system', content: system }] : []),
      { role: 'user', content: user },
    ];
    if (config.provider === 'ollama') {
      const j = await fetchJson(fetchImpl, baseUrl + '/api/chat', {
        method: 'POST', headers,
        body: JSON.stringify({
          model: config.model, messages, stream: false,
          format: schema || 'json',
          options: { temperature, num_ctx: context, num_predict: maxTokens },
          keep_alive: '15m',
        }),
      }, timeoutMs);
      return (j.message && j.message.content) || j.response || '';
    }
    // OpenAI-compatível (LM Studio, llama.cpp, Jan…): tenta JSON Schema,
    // depois JSON mode, depois texto puro — sempre validado do nosso lado.
    const base = { model: config.model, messages, temperature, max_tokens: maxTokens, stream: false };
    const attempts = schema
      ? [
          { ...base, response_format: { type: 'json_schema', json_schema: { name: 'webdiet_local', strict: false, schema } } },
          { ...base, response_format: { type: 'json_object' } },
          base,
        ]
      : [{ ...base, response_format: { type: 'json_object' } }, base];
    let lastErr = null;
    for (const body of attempts) {
      try {
        const j = await fetchJson(fetchImpl, baseUrl + '/chat/completions', {
          method: 'POST', headers, body: JSON.stringify(body),
        }, timeoutMs);
        const msg = j.choices && j.choices[0] && j.choices[0].message;
        return (msg && (msg.content || msg.reasoning_content)) || '';
      } catch (e) {
        lastErr = e;
        if (!/response_format|json_schema|json_object|structured|unsupported|not supported/i.test(e.message)) throw e;
      }
    }
    throw lastErr;
  }

  return {
    config: { ...config, baseUrl },
    async chatJson(args) {
      const raw = await chatRaw(args);
      try {
        return { data: parseModelJson(raw), raw };
      } catch (e) {
        const err = new Error(e.message + '. Resposta do modelo (começo): ' + String(raw).slice(0, 500));
        err.raw = raw;
        throw err;
      }
    },
  };
}
