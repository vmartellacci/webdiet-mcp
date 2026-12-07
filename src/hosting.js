// Hospedagem do spec para links curtos (#tipo?specUrl=https://...). Usada quando o link base64 passa de LINK_MAX.
// Ordem: (1) loja própria do servidor (Node: pasta em disco; Worker: KV), servida em <PUBLIC_URL>/s/<id>.json com CORS;
// (2) GitHub Gist secreto, se houver GITHUB_TOKEN (escopo "gist"); (3) sem hospedagem: devolve o link longo com aviso.
export const DEFAULT_LINK_MAX = 6000;

export async function sha(text) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].slice(0, 9).map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Loja em disco para o servidor Node (pasta persistente, fora de nomes que a caixa apaga). */
export async function diskStore(dir) {
  const fs = await import('node:fs/promises');
  const path = await import('node:path');
  await fs.mkdir(dir, { recursive: true });
  return {
    async put(id, json) { await fs.writeFile(path.join(dir, id + '.json'), json); },
    async get(id) { if (!/^([a-f0-9]{8,64}|ultimo-tipo-post|foto-cache-[a-f0-9]{18})$/.test(id)) return null; try { return await fs.readFile(path.join(dir, id + '.json'), 'utf8'); } catch (e) { return null; } },
  };
}
/** Loja KV no Cloudflare Worker (binding opcional SPECS). */
export function kvStore(kv) {
  return { put: (id, json) => kv.put(id, json, { expirationTtl: 60 * 60 * 24 * 180 }), get: (id) => kv.get(id) };
}

// Intercalação do tipo de post: o feed não pode repetir o mesmo tipo duas
// vezes seguidas (só carrossel, só cartão ou só texto). A rotação é fixa —
// carrossel → cartao → texto → carrossel — e o servidor SUGERE o próximo
// tipo quando pergunta o formato; se o usuário escolher outro, respeite.
export const ROTACAO_TIPOS = ['carrossel', 'cartao', 'texto'];
export const LAST_TYPE_KEY = 'ultimo-tipo-post';
/** Próximo tipo na rotação (null sem histórico ou com valor inválido). */
export function proximoTipo(ultimo) {
  if (!ultimo) return null;
  const i = ROTACAO_TIPOS.indexOf(ultimo);
  return i < 0 ? null : ROTACAO_TIPOS[(i + 1) % ROTACAO_TIPOS.length];
}
/** Registra o tipo do último post gerado/publicado (nunca quebra o fluxo). */
export async function recordLastType(store, type) {
  if (!store || !ROTACAO_TIPOS.includes(type)) return;
  try { await store.put(LAST_TYPE_KEY, JSON.stringify({ tipo: type, at: new Date().toISOString() })); } catch (e) {}
}
/** Lê o tipo do último post gerado/publicado (null sem histórico). */
export async function readLastType(store) {
  if (!store) return null;
  try {
    const raw = await store.get(LAST_TYPE_KEY);
    if (!raw) return null;
    const j = JSON.parse(raw);
    return ROTACAO_TIPOS.includes(j.tipo) ? j.tipo : null;
  } catch (e) { return null; }
}

async function gist(json, token) {
  const r = await fetch('https://api.github.com/gists', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'User-Agent': 'webdiet-mcp', 'Content-Type': 'application/json' },
    body: JSON.stringify({ description: 'WebDiet posts · spec', public: false, files: { 'spec.json': { content: json } } }),
  });
  if (!r.ok) throw new Error('gist HTTP ' + r.status);
  const js = await r.json();
  return js.files['spec.json'].raw_url;
}

/** Devolve { url, via } ou null. */
export async function hostSpec(spec, { store, publicUrl, githubToken } = {}) {
  const json = JSON.stringify(spec);
  const errs = [];
  if (store && publicUrl && /^https:\/\//.test(publicUrl)) {
    try { const id = await sha(json); await store.put(id, json); return { url: publicUrl.replace(/\/$/, '') + '/s/' + id + '.json', via: 'servidor' }; } catch (e) { errs.push('loja: ' + e.message); }
  }
  if (githubToken) { try { return { url: await gist(json, githubToken), via: 'gist' }; } catch (e) { errs.push(e.message); } }
  return errs.length ? { url: null, via: null, erro: errs.join('; ') } : null;
}
