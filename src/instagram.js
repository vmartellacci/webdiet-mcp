// Conexão Instagram da VivioMed (v1.7): OAuth via Worker.
// O site é estático e não pode guardar segredo de app: o backend é o Worker.
// - GET /instagram/connect → redirect 302 para o diálogo OAuth do Facebook, com
//   um state aleatório guardado brevemente em KV (anti-CSRF, TTL ~10 min).
// - GET /instagram/callback → troca o code por token curto e longo, acha a conta
//   de negócio do Instagram pela Page e guarda o token longo no KV.
// - GET /instagram/status → JSON {connected, username, ig_user_id} lendo o KV.
// Segredos (META_APP_ID / META_APP_SECRET) vivem só no ambiente do Worker
// (META_APP_SECRET é secret do wrangler, nunca vai para o repo). Nenhuma
// resposta expõe valores de token. Erros em pt-BR.
// handleInstagram devolve null para paths fora de /instagram/* (o Worker segue
// para as rotas normais, sem mudar o comportamento do MCP).
import { kvStore, recordLastType } from './hosting.js';

export const IG_KEY = 'instagram:viviomed';
export const IG_MEDIA_PREFIX = 'instagram:media:'; // imagens do publish, no mesmo KV IG_TOKENS
export const IG_STATE_PREFIX = 'instagram:state:';
export const IG_STATE_TTL = 10 * 60; // 10 min
export const IG_SCOPES = 'instagram_basic,instagram_content_publish,instagram_manage_contents,instagram_manage_comments,pages_read_engagement,pages_show_list';
export const IG_REQUIRED_PERMISSIONS = IG_SCOPES.split(',');
export const IG_PUBLISH_PERMISSION = 'instagram_content_publish';
export const IG_DELETE_PERMISSION = 'instagram_manage_contents';
export const IG_COMMENT_PERMISSION = 'instagram_manage_comments';
const GRAPH = 'https://graph.facebook.com/v21.0';
// O diálogo OAuth mora em www.facebook.com — em graph.facebook.com o caminho
// /dialog/oauth é lido como um objeto "dialog" e a API devolve erro (code 100).
const DIALOG = 'https://www.facebook.com/v21.0';

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const page = (title, body) => new Response(
  '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(title) + '</title>' +
  '<style>body{font-family:system-ui,sans-serif;max-width:560px;margin:48px auto;padding:0 20px;color:#222;line-height:1.5}h1{font-size:22px}a{color:#0b5fff}</style></head>' +
  '<body><h1>' + esc(title) + '</h1>' + body + '</body></html>',
  { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
const errPage = (title, body, status = 400) => { const r = page(title, body); return new Response(r.body, { status, headers: r.headers }); };
// v1.8 (segurança): CORS só para o app oficial — o navegador de qualquer outro site não lê as respostas.
export const IG_ALLOWED_ORIGIN = 'https://vmartellacci.github.io';
export const IG_CORS = {
  'Access-Control-Allow-Origin': IG_ALLOWED_ORIGIN,
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Max-Age': '600',
  Vary: 'Origin',
};
const corsJson = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: Object.assign({ 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }, IG_CORS) });
// comparação em tempo constante (não vaza o tamanho do prefixo certo)
function safeEq(a, b) { a = String(a || ''); b = String(b || ''); if (!a || !b || a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }
/** v1.8: as rotas do Instagram exigem a MESMA chave do MCP (Authorization: Bearer <chave>).
 *  Sem MCP_KEY no servidor, falha FECHADO (nada de publicar/apagar aberto ao mundo).
 *  Públicas: /instagram/connect e /instagram/callback — é o fluxo OAuth: o link de
 *  reconectar não carrega a chave, e quem protege é o state aleatório em KV com
 *  TTL de 10 min, de uso único, conferido no callback antes de qualquer troca de token.
 *  E /instagram/media/<id> (o Graph API precisa ler a imagem pela URL). */
export function igAuthorized(request, env) {
  if (!env || !env.MCP_KEY) return false;
  const m = (request.headers.get('authorization') || '').match(/^Bearer\s+(\S+)\s*$/i);
  return !!m && safeEq(m[1], env.MCP_KEY);
}
export const IG_PUBLIC_PATH = (p) => p === '/instagram/connect' || p === '/instagram/callback' || /^\/instagram\/media\/[A-Za-z0-9_-]+$/.test(p);
// v1.8: limite de publicar/apagar (contador por hora no KV, para a conta inteira — são 3 pessoas)
export const IG_LIMITS = { publish: { max: 10, win: 3600 }, delete: { max: 20, win: 3600 }, comment: { max: 20, win: 3600 } };
export async function igRateLimit(kv, name, now = Date.now()) {
  const L = IG_LIMITS[name]; if (!kv || !L) return { ok: true };
  const bucket = Math.floor(now / 1000 / L.win), k = 'instagram:rl:' + name + ':' + bucket;
  let n = 0; try { n = parseInt((await kv.get(k)) || '0', 10) || 0; } catch (e) {}
  if (n >= L.max) return { ok: false, retry: (bucket + 1) * L.win - Math.floor(now / 1000), max: L.max };
  try { await kv.put(k, String(n + 1), { expirationTtl: L.win * 2 }); } catch (e) {}
  return { ok: true, n: n + 1, max: L.max };
}
// v1.8: token do Instagram (Facebook Login) dura ~60 dias. Renovação diária pelo cron do Worker
// (fb_exchange_token com o token longo atual) + validade lida no debug_token; o status avisa quando faltar pouco.
export const IG_WARN_DAYS = 10;
export async function tokenInfo(fetchImpl, env, token) {
  if (!env.META_APP_ID || !env.META_APP_SECRET || !token) return null;
  try {
    const j = await graphJson(fetchImpl, '/debug_token', { input_token: token, access_token: env.META_APP_ID + '|' + env.META_APP_SECRET });
    const d = (j && j.data) || {};
    return { valid: d.is_valid !== false, expires_at: typeof d.expires_at === 'number' ? d.expires_at * 1000 : null };
  } catch (e) { return null; }
}
export function tokenHealth(rec, now = Date.now()) {
  const exp = rec && rec.expires_at;
  if (rec && rec.token_invalid) return { days_left: 0, warning: 'O acesso ao Instagram venceu ou foi revogado. Toque em Reconectar Instagram.' };
  if (!exp) return { days_left: null, warning: null }; // 0/null = sem validade conhecida (ou não expira)
  const days = Math.floor((exp - now) / 86400000);
  if (days < 0) return { days_left: days, warning: 'O acesso ao Instagram venceu. Toque em Reconectar Instagram.' };
  if (days <= IG_WARN_DAYS) return { days_left: days, warning: 'O acesso ao Instagram vence em ' + days + ' dia(s) e a renovação automática não conseguiu estender. Toque em Reconectar Instagram.' };
  return { days_left: days, warning: null };
}
/** Renova o token longo (cron diário). Nunca apaga a conexão: se falhar, só registra e o status avisa. */
export async function refreshInstagramToken(env, fetchImpl = fetch, now = Date.now()) {
  const kv = env.IG_TOKENS; if (!kv) return { ok: false, motivo: 'sem KV' };
  let rec = null; try { rec = JSON.parse((await kv.get(IG_KEY)) || 'null'); } catch (e) {}
  if (!rec || !rec.token) return { ok: false, motivo: 'não conectado' };
  let refreshed = false;
  try {
    const j = await graphJson(fetchImpl, '/oauth/access_token', { grant_type: 'fb_exchange_token', client_id: env.META_APP_ID, client_secret: env.META_APP_SECRET, fb_exchange_token: rec.token });
    if (j && j.access_token) { rec.token = j.access_token; rec.refreshed_at = now; refreshed = true; if (typeof j.expires_in === 'number') rec.expires_at = now + j.expires_in * 1000; }
  } catch (e) { rec.refresh_error_at = now; }
  const info = await tokenInfo(fetchImpl, env, rec.token);
  if (info) { if (info.expires_at !== null) rec.expires_at = info.expires_at || 0; rec.token_invalid = info.valid === false; }
  rec.checked_at = now;
  await kv.put(IG_KEY, JSON.stringify(rec));
  return { ok: true, refreshed, health: tokenHealth(rec, now) };
}
const NOKEY_MSG = 'Falta a chave de acesso. Abra neste aparelho o link de convite do WebDiet (o mesmo do MCP) e tente de novo.';

export function connectUrl({ appId, redirectUri, state, configId }) {
  // Com configuração do Login do Facebook para Empresas, o diálogo usa
  // config_id (permissões e ativos vêm da configuração) em vez de scope.
  const params = configId
    ? { client_id: appId, config_id: configId, response_type: 'code', override_default_response_type: 'true', redirect_uri: redirectUri, state }
    : { client_id: appId, redirect_uri: redirectUri, scope: IG_SCOPES, response_type: 'code', state };
  return DIALOG + '/dialog/oauth?' + new URLSearchParams(params).toString();
}

async function graphJson(fetchImpl, path, params) {
  const r = await fetchImpl(GRAPH + path + '?' + new URLSearchParams(params).toString());
  let j = null; try { j = await r.json(); } catch (e) { j = null; }
  if (!r.ok) { const err = new Error('graph HTTP ' + r.status); err.body = j; throw err; }
  return j || {};
}

// Permissões realmente concedidas ao token (GET /me/permissions).
// Com config_id, quem manda é a configuração do Login para Empresas no app
// da Meta: se instagram_content_publish não estiver nela, o token nasce sem
// ela, a leitura funciona e só o publish falha (erro #10 do Graph).
// Devolve null quando não dá para saber (rede/Graph fora): desconhecido
// nunca bloqueia — quem decide é a chamada de verdade.
export async function grantedPermissions(fetchImpl, token) {
  try {
    const j = await graphJson(fetchImpl, '/me/permissions', { access_token: token });
    if (!Array.isArray(j.data)) return null;
    return j.data.filter((p) => p && p.status === 'granted').map((p) => p.permission);
  } catch (e) { return null; }
}
export const missingPermissions = (granted) =>
  Array.isArray(granted) ? IG_REQUIRED_PERMISSIONS.filter((p) => !granted.includes(p)) : null;
const missingPublishText = (missing) =>
  'Falta permissão no Instagram (' + missing.join(', ') + '). No app da Meta, abra ' +
  'Login do Facebook para Empresas → Configurações, edite a configuração usada na conexão, ' +
  'adicione a permissão em Permissões e salve (se ela não aparecer na lista, adicione antes em ' +
  'Análise do app → Permissões e recursos → Adicionar). Depois conecte o Instagram de novo e ' +
  'autorize — o token novo nasce com a permissão.';

async function graphPost(fetchImpl, path, params) {
  const r = await fetchImpl(GRAPH + path, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(params).toString() });
  let j = null; try { j = await r.json(); } catch (e) { j = null; }
  if (!r.ok) { const err = new Error('graph HTTP ' + r.status); err.body = j; throw err; }
  return j || {};
}

async function graphDelete(fetchImpl, path, params) {
  const r = await fetchImpl(GRAPH + path + '?' + new URLSearchParams(params).toString(), { method: 'DELETE' });
  let j = null; try { j = await r.json(); } catch (e) { j = null; }
  if (!r.ok) { const err = new Error('graph HTTP ' + r.status); err.body = j; throw err; }
  return j || {};
}

export async function handleInstagram(request, env, fetchImpl = fetch, sleepImpl) {
  const wait = sleepImpl || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const url = new URL(request.url);
  if (!url.pathname.startsWith('/instagram')) return null;
  const kv = env.IG_TOKENS || null;
  const origin = url.origin;
  const redirectUri = origin + '/instagram/callback';
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: IG_CORS });
  if (!IG_PUBLIC_PATH(url.pathname) && !igAuthorized(request, env)) {
    return corsJson({ error: NOKEY_MSG, code: 'unauthorized' }, 401);
  }

  if (url.pathname === '/instagram/connect' && (request.method === 'GET' || request.method === 'POST')) {
    const asJson = request.method === 'POST'; // o app chama com POST + Bearer e abre a URL devolvida (link solto não carrega a chave)
    if (!env.META_APP_ID) {
      if (asJson) return corsJson({ error: 'Instagram ainda não configurado no servidor (falta META_APP_ID).' }, 503);
      return page('Instagram da VivioMed — falta configurar',
        '<p>Para ligar o Instagram, primeiro é preciso criar o Meta App e configurar o App ID no servidor.</p>' +
        '<p>Quem cuida do servidor: preencha <code>META_APP_ID</code> no Worker (variável no wrangler.toml) e o segredo com <code>wrangler secret put META_APP_SECRET</code>.</p>');
    }
    if (!kv) {
      if (asJson) return corsJson({ error: 'Servidor sem armazenamento da conexão do Instagram (KV).' }, 500);
      return errPage('Instagram da VivioMed — servidor incompleto',
        '<p>O servidor ainda não tem o armazenamento (KV) da conexão do Instagram. Fale com quem cuida do servidor.</p>', 500);
    }
    const state = crypto.randomUUID();
    await kv.put(IG_STATE_PREFIX + state, '1', { expirationTtl: IG_STATE_TTL });
    const dialog = connectUrl({ appId: env.META_APP_ID, redirectUri, state, configId: env.META_CONFIG_ID });
    if (asJson) return corsJson({ url: dialog, expires_in: IG_STATE_TTL });
    return new Response(null, { status: 302, headers: { Location: dialog } });
  }

  if (url.pathname === '/instagram/callback' && request.method === 'GET') {
    const code = url.searchParams.get('code'), state = url.searchParams.get('state');
    const fbError = url.searchParams.get('error');
    if (fbError) {
      return errPage('Instagram da VivioMed — conexão cancelada',
        '<p>A conexão foi cancelada ou recusada no Facebook. Volte ao app e toque em <b>Conectar Instagram</b> de novo para tentar outra vez.</p>');
    }
    if (!code || !state || !kv || (await kv.get(IG_STATE_PREFIX + state)) === null) {
      return errPage('Instagram da VivioMed — link inválido',
        '<p>Este link de retorno não é válido ou já expirou. Volte ao app e toque em <b>Conectar Instagram</b> de novo para começar outra vez.</p>');
    }
    try { await kv.delete(IG_STATE_PREFIX + state); } catch (e) {}
    try {
      // code → token curto → token longo (~60 dias)
      const short = await graphJson(fetchImpl, '/oauth/access_token', { client_id: env.META_APP_ID, redirect_uri: redirectUri, client_secret: env.META_APP_SECRET, code });
      if (!short.access_token) throw new Error('sem access_token curto');
      const long = await graphJson(fetchImpl, '/oauth/access_token', { grant_type: 'fb_exchange_token', client_id: env.META_APP_ID, client_secret: env.META_APP_SECRET, fb_exchange_token: short.access_token });
      if (!long.access_token) throw new Error('sem access_token longo');
      const longToken = long.access_token;
      // Pages do usuário → conta de negócio do Instagram de cada Page
      const accounts = await graphJson(fetchImpl, '/me/accounts', { fields: 'id,name,access_token', access_token: longToken });
      const pageNames = [];
      for (const pg of (accounts.data || [])) {
        pageNames.push(pg.name || pg.id);
        const detail = await graphJson(fetchImpl, '/' + pg.id, { fields: 'instagram_business_account', access_token: pg.access_token || longToken });
        const igId = detail && detail.instagram_business_account && detail.instagram_business_account.id;
        if (!igId) continue;
        const ig = await graphJson(fetchImpl, '/' + igId, { fields: 'username', access_token: pg.access_token || longToken });
        // Confere o que o token realmente ganhou: conectado sem a permissão
        // de publicar NÃO é sucesso — é o erro #10 esperando no Publicar.
        const granted = await grantedPermissions(fetchImpl, longToken);
        const missing = missingPermissions(granted);
        const rec = { ig_user_id: igId, username: ig.username || '', page_id: pg.id, token: longToken, obtained_at: Date.now() };
        if (Array.isArray(granted)) rec.permissions = granted;
        if (typeof long.expires_in === 'number') rec.expires_at = Date.now() + long.expires_in * 1000;
        { const ti = await tokenInfo(fetchImpl, env, longToken); if (ti && ti.expires_at !== null) rec.expires_at = ti.expires_at || 0; }
        await kv.put(IG_KEY, JSON.stringify(rec));
        if (missing && missing.length) {
          return page('Instagram da VivioMed conectado, mas sem permissão de publicar',
            '<p>O Instagram da VivioMed foi conectado como <b>@' + esc(rec.username) + '</b>, mas ainda <b>não dá para publicar</b> por ele.</p>' +
            '<p>' + esc(missingPublishText(missing)) + '</p>' +
            '<p>Depois de salvar a permissão na configuração, volte ao app e toque em <b>Reconectar Instagram</b>.</p>');
        }
        return page('Instagram da VivioMed conectado ✓',
          '<p>O Instagram da VivioMed foi conectado como <b>@' + esc(rec.username) + '</b>.</p>' +
          '<p>Já pode fechar esta aba e voltar ao app: os posts VivioMed poderão ser publicados automaticamente nessa conta.</p>');
      }
      const found = pageNames.length
        ? '<p><small>Páginas encontradas nessa conta: ' + pageNames.map(esc).join(', ') + ' (nenhuma com Instagram ligado).</small></p>'
        : '<p><small>Nenhuma Página do Facebook foi encontrada nessa conta.</small></p>';
      return errPage('Instagram da VivioMed — nenhuma conta encontrada',
        '<p>Não achei nenhuma conta de negócio do Instagram ligada a uma Página do Facebook dessa conta.</p>' +
        found +
        '<p>Antes de conectar: no Meta Business Suite, ligue a conta de negócio do Instagram da VivioMed a uma Página do Facebook. Depois volte ao app e toque em <b>Conectar Instagram</b> de novo.</p>', 200);
    } catch (e) {
      // Mostra o detalhe do erro do Graph (mensagem + código, nunca token) para
      // a próxima tentativa já vir diagnosticada na própria página.
      const g = e && e.body && e.body.error;
      const detail = g && g.message
        ? '<p><small>Detalhe do erro: ' + esc(g.message) + (g.code ? ' (código ' + esc(g.code) + (g.error_subcode ? '/' + esc(g.error_subcode) : '') + ')' : '') + '</small></p>'
        : '';
      return errPage('Instagram da VivioMed — não consegui conectar',
        '<p>Não foi possível concluir a conexão com o Instagram agora. Pode ser a senha do app, a rede ou o link expirado. Volte ao app e toque em <b>Conectar Instagram</b> de novo.</p>' +
        detail +
        '<p>Se o erro continuar, fale com quem cuida do servidor.</p>', 502);
    }
  }

  if (url.pathname === '/instagram/status' && request.method === 'GET') {
    const raw = kv ? await kv.get(IG_KEY) : null;
    if (!raw) return corsJson({ connected: false });
    try {
      const rec = JSON.parse(raw);
      if (!rec || !rec.ig_user_id) return corsJson({ connected: false });
      // can_publish de verdade, conferido no Graph com o token guardado:
      // true/false quando dá para saber, null quando não dá (rede fora).
      // Conectado sem instagram_content_publish lê o feed, mas não publica.
      const granted = rec.token ? await grantedPermissions(fetchImpl, rec.token) : null;
      const missing = missingPermissions(granted);
      const health = tokenHealth(rec);
      return corsJson({
        connected: true, username: rec.username || '', ig_user_id: rec.ig_user_id,
        token_days_left: health.days_left, token_warning: health.warning,
        can_publish: Array.isArray(granted) ? granted.includes(IG_PUBLISH_PERMISSION) : null,
        can_comment: Array.isArray(granted) ? granted.includes(IG_COMMENT_PERMISSION) : null,
        missing_permissions: missing || [],
      });
    } catch (e) { return corsJson({ connected: false }); }
  }

  if (url.pathname === '/instagram/feed' && request.method === 'GET') {
    // Aba Instagram do app: perfil + últimos posts, lidos do Graph API com o
    // token guardado. Sem token, connected:false (o app mostra só o botão).
    // /instagram/status confere can_publish no Graph (uma chamada leve).
    const raw = kv ? await kv.get(IG_KEY) : null;
    let rec = null; try { rec = raw && JSON.parse(raw); } catch (e) {}
    if (!rec || !rec.token || !rec.ig_user_id) return corsJson({ connected: false });
    try {
      const ig = rec.ig_user_id, token = rec.token;
      const p = await graphJson(fetchImpl, '/' + ig, { fields: 'username,name,biography,profile_picture_url,followers_count,media_count', access_token: token });
      const m = await graphJson(fetchImpl, '/' + ig + '/media', { fields: 'id,media_type,caption,thumbnail_url,media_url,permalink,timestamp', limit: '12', access_token: token });
      return corsJson({
        connected: true,
        profile: { username: p.username || '', name: p.name || '', biography: p.biography || '', profile_picture_url: p.profile_picture_url || '',
          followers_count: typeof p.followers_count === 'number' ? p.followers_count : null,
          media_count: typeof p.media_count === 'number' ? p.media_count : null },
        media: (m.data || []).map((x) => ({ id: x.id, media_type: x.media_type || '', caption: x.caption || '', thumbnail_url: x.thumbnail_url || '', media_url: x.media_url || '', permalink: x.permalink || '', timestamp: x.timestamp || '' })),
      });
    } catch (e) {
      return corsJson({ error: 'Não consegui carregar o Instagram agora. Tente de novo em instantes.' }, 502);
    }
  }

  if (url.pathname === '/instagram/publish' && request.method === 'POST') {
    // Publicar (só com o toque do Victor no app, depois de revisar): imagens em
    // multipart (campo "images", até 10) + legenda (campo "caption"). O Graph API
    // exige image_url pública: as imagens vão para o KV IG_TOKENS (chave
    // instagram:media:<id>) e são servidas em /instagram/media/<id>.
    // (Antes era R2; o R2 não está habilitado na conta e habilitar exige passo
    // no dashboard — o KV já existe e serve binário até 25 MB por valor.)
    if (!kv) return corsJson({ error: 'O servidor ainda não está configurado para guardar as imagens da publicação. Fale com quem cuida do servidor.' }, 500);
    const raw = await kv.get(IG_KEY);
    let rec = null; try { rec = raw && JSON.parse(raw); } catch (e) {}
    if (!rec || !rec.token || !rec.ig_user_id) return corsJson({ error: 'Instagram não conectado. Conecte a conta da VivioMed na tela Conectar Instagram antes de publicar.' }, 400);
    let fd; try { fd = await request.formData(); } catch (e) { return corsJson({ error: 'Não consegui ler as imagens do post. Tente de novo.' }, 400); }
    const caption = String(fd.get('caption') || '');
    const files = fd.getAll('images').filter((f) => f && typeof f.arrayBuffer === 'function' && f.size > 0);
    if (!files.length) return corsJson({ error: 'Nenhuma imagem para publicar. Gere o post primeiro.' }, 400);
    if (files.length > 10) return corsJson({ error: 'O Instagram aceita no máximo 10 imagens por carrossel.' }, 400);
    { const rl = await igRateLimit(kv, 'publish'); if (!rl.ok) return corsJson({ error: 'Limite de ' + rl.max + ' publicações por hora atingido (proteção da conta). Tente de novo em ' + Math.ceil(rl.retry / 60) + ' min.' }, 429); }
    // Pré-voo: sem a permissão de publicar, nem guarda imagem nem chama o
    // Graph de mídia — devolve o motivo e o caminho, em vez do erro #10 cru.
    const granted = await grantedPermissions(fetchImpl, rec.token);
    const missing = missingPermissions(granted);
    if (missing && missing.includes(IG_PUBLISH_PERMISSION)) {
      return corsJson({ error: 'Não foi possível publicar: ' + missingPublishText(missing), missing_permissions: missing }, 403);
    }
    try {
      const urls = [];
      for (const f of files) {
        const id = crypto.randomUUID();
        await kv.put(IG_MEDIA_PREFIX + id, await f.arrayBuffer(), { expirationTtl: 60 * 60 * 24 * 180, metadata: { contentType: f.type || 'image/png' } });
        urls.push(origin + '/instagram/media/' + id);
      }
      const token = rec.token, ig = rec.ig_user_id;
      // Criar container pode falhar nos primeiros segundos (a imagem acabou de
      // entrar no KV e ainda não propagou para a região que o Graph lê):
      // tenta de novo com pausa curta. E só publica com o container FINISHED —
      // publicar com ele IN_PROGRESS também é recusado pelo Graph.
      async function createContainer(params) {
        let lastErr;
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            const c = await graphPost(fetchImpl, '/' + ig + '/media', { ...params, access_token: token });
            if (!c.id) throw new Error('sem container');
            return c.id;
          } catch (e) {
            lastErr = e;
            if (e && e.body && e.body.error && e.body.error.code === 10) throw e; // permissão não volta com retentativa
            if (attempt < 2) await wait(1500 * (attempt + 1));
          }
        }
        throw lastErr;
      }
      async function waitFinished(containerId) {
        for (let i = 0; i < 15; i++) {
          const s = await graphJson(fetchImpl, '/' + containerId, { fields: 'status_code', access_token: token });
          if (s.status_code === 'FINISHED') return;
          if (s.status_code === 'ERROR' || s.status_code === 'EXPIRED') throw new Error('container ' + s.status_code);
          await wait(2000);
        }
      }
      let creationId;
      if (urls.length === 1) {
        creationId = await createContainer({ image_url: urls[0], caption, media_type: 'IMAGE' });
      } else {
        const children = [];
        for (const u of urls) children.push(await createContainer({ image_url: u, media_type: 'IMAGE', is_carousel_item: 'true' }));
        for (const child of children) await waitFinished(child);
        creationId = await createContainer({ media_type: 'CAROUSEL', children: children.join(','), caption });
      }
      await waitFinished(creationId);
      const pub = await graphPost(fetchImpl, '/' + ig + '/media_publish', { creation_id: creationId, access_token: token });
      if (!pub.id) throw new Error('sem media_id');
      let postUrl = null;
      try { const m = await graphJson(fetchImpl, '/' + pub.id, { fields: 'permalink', access_token: token }); postUrl = m.permalink || null; } catch (e) {}
      // Intercalação do feed: o tipo publicado vira o "último" para o próximo post.
      await recordLastType(env.SPECS ? kvStore(env.SPECS) : null, String(fd.get('type') || ''));
      return corsJson({ post_url: postUrl, media_id: pub.id });
    } catch (e) {
      const g = e && e.body && e.body.error;
      // Código 10 = permissão de publicar ausente/recusada no token.
      if (g && g.code === 10) {
        return corsJson({ error: 'Não foi possível publicar: ' + missingPublishText([IG_PUBLISH_PERMISSION]), missing_permissions: [IG_PUBLISH_PERMISSION] }, 403);
      }
      const detail = g && g.message ? ' Detalhe: ' + g.message + (g.code ? ' (código ' + g.code + (g.error_subcode ? '/' + g.error_subcode : '') + ')' : '') : '';
      return corsJson({ error: 'Não foi possível publicar no Instagram agora. Confira a conexão e tente de novo.' + detail }, 502);
    }
  }

  if (url.pathname === '/instagram/delete' && request.method === 'POST') {
    // Apagar um post publicado (só com o toque + confirmação do Victor no app).
    // DELETE /{media_id} no Graph (Facebook Login) exige instagram_basic +
    // instagram_manage_contents; o post vai para Excluídos recentes (30 dias).
    if (!kv) return corsJson({ error: 'O servidor ainda não está configurado para o Instagram. Fale com quem cuida do servidor.' }, 500);
    const raw = await kv.get(IG_KEY);
    let rec = null; try { rec = raw && JSON.parse(raw); } catch (e) {}
    if (!rec || !rec.token || !rec.ig_user_id) return corsJson({ error: 'Instagram não conectado. Conecte a conta da VivioMed antes de apagar.' }, 400);
    let body = null; try { body = await request.json(); } catch (e) {}
    const mediaId = body && typeof body.media_id === 'string' ? body.media_id.trim() : '';
    if (!/^\d+$/.test(mediaId)) return corsJson({ error: 'Não sei qual post apagar. Atualize a aba Instagram e tente de novo.' }, 400);
    { const rl = await igRateLimit(kv, 'delete'); if (!rl.ok) return corsJson({ error: 'Limite de ' + rl.max + ' exclusões por hora atingido (proteção da conta). Tente de novo em ' + Math.ceil(rl.retry / 60) + ' min.' }, 429); }
    const granted = await grantedPermissions(fetchImpl, rec.token);
    const missing = missingPermissions(granted);
    if (missing && missing.includes(IG_DELETE_PERMISSION)) {
      return corsJson({ error: 'Não foi possível apagar: ' + missingPublishText([IG_DELETE_PERMISSION]), missing_permissions: [IG_DELETE_PERMISSION] }, 403);
    }
    try {
      // Só apaga post da própria conta conectada, nunca de outra.
      // v1.8: só apaga quando o Graph CONFIRMA que o post é da conta ligada (owner.id ou username);
      // se não der para confirmar, não apaga.
      const owner = await graphJson(fetchImpl, '/' + mediaId, { fields: 'owner,username', access_token: rec.token });
      const ownerId = owner && owner.owner && owner.owner.id ? String(owner.owner.id) : '';
      const ownerUser = owner && owner.username ? String(owner.username).toLowerCase() : '';
      const mine = (ownerId && ownerId === String(rec.ig_user_id)) || (!ownerId && ownerUser && rec.username && ownerUser === String(rec.username).toLowerCase());
      if (!mine) {
        return corsJson({ error: (ownerId || ownerUser) ? 'Esse post não é da conta conectada (@' + (rec.username || '') + '), então não apaguei nada.' : 'Não consegui confirmar que esse post é da @' + (rec.username || '') + ', então não apaguei nada.' }, 403);
      }
      const del = await graphDelete(fetchImpl, '/' + mediaId, { access_token: rec.token });
      if (del.success !== true && !del.id) throw new Error('sem confirmação de exclusão');
      return corsJson({ deleted: true, media_id: mediaId });
    } catch (e) {
      const g = e && e.body && e.body.error;
      if (g && g.code === 10) {
        return corsJson({ error: 'Não foi possível apagar: ' + missingPublishText([IG_DELETE_PERMISSION]), missing_permissions: [IG_DELETE_PERMISSION] }, 403);
      }
      const detail = g && g.message ? ' Detalhe: ' + g.message + (g.code ? ' (código ' + g.code + (g.error_subcode ? '/' + g.error_subcode : '') + ')' : '') : '';
      return corsJson({ error: 'Não foi possível apagar o post agora. Confira a conexão e tente de novo.' + detail }, 502);
    }
  }

  if (url.pathname === '/instagram/comment' && request.method === 'POST') {
    // Comentar como a conta conectada (só com confirmação explícita do Victor
    // via ferramenta MCP instagram_comentar). A chave MCP já foi exigida na
    // trava global acima. Limite real do Graph (provado 2026-12-09, erro
    // 100/33 nos 3 posts de terceiros): POST /{media_id}/comments só escreve
    // em mídia da PRÓPRIA conta autorizada — a permissão
    // instagram_manage_comments cobre o que a conta que concedeu criou, não
    // post de terceiro, mesmo com o media id certo. Em post de terceiro o
    // caminho oficial é responder menção: POST /{ig_user_id}/mentions com
    // media_id (+ comment_id quando a menção foi num comentário), válido só
    // quando @vivio.med foi mencionada na legenda ou num comentário.
    // business_discovery resolve o media id do Graph a partir de
    // username+permalink/trecho da legenda (leitura pública de conta
    // profissional), mas não muda essa regra de escrita.
    if (!kv) return corsJson({ error: 'O servidor ainda não está configurado para o Instagram. Fale com quem cuida do servidor.' }, 500);
    const raw = await kv.get(IG_KEY);
    let rec = null; try { rec = raw && JSON.parse(raw); } catch (e) {}
    if (!rec || !rec.token || !rec.ig_user_id) return corsJson({ error: 'Instagram não conectado. Conecte a conta da VivioMed antes de comentar.' }, 400);
    let body = null; try { body = await request.json(); } catch (e) {}
    const str = (v) => (typeof v === 'string' ? v.trim() : '');
    let mediaId = str(body && body.media_id);
    const username = str(body && body.username).replace(/^@/, '');
    const permalink = str(body && body.permalink);
    const trecho = str(body && (body.legenda_trecho || body.caption));
    const commentId = str(body && body.comment_id);
    const mencao = !!(body && body.mencao) || !!commentId;
    const message = str(body && body.message);
    if (mediaId && !/^\d+$/.test(mediaId)) return corsJson({ error: 'Não sei em qual post comentar. Confira o media_id e tente de novo.' }, 400);
    if (commentId && !/^\d+$/.test(commentId)) return corsJson({ error: 'comment_id inválido. Confira o comentário da menção e tente de novo.' }, 400);
    if (username && !/^[A-Za-z0-9._]{1,30}$/.test(username)) return corsJson({ error: 'username inválido. Confira o @ do post e tente de novo.' }, 400);
    if (!mediaId && !(username && (permalink || trecho))) {
      return corsJson({ error: 'Não sei em qual post comentar. Passe media_id, ou username + permalink (ou trecho da legenda) do post.' }, 400);
    }
    if (!message) return corsJson({ error: 'O comentário está vazio. Escreva o texto antes de mandar.' }, 400);
    if (message.length > 2200) return corsJson({ error: 'O comentário está longo demais para o Instagram. Encurte e tente de novo.' }, 400);
    { const rl = await igRateLimit(kv, 'comment'); if (!rl.ok) return corsJson({ error: 'Limite de ' + rl.max + ' comentários por hora atingido (proteção da conta). Tente de novo em ' + Math.ceil(rl.retry / 60) + ' min.' }, 429); }
    const granted = await grantedPermissions(fetchImpl, rec.token);
    const missing = missingPermissions(granted);
    if (missing && missing.includes(IG_COMMENT_PERMISSION)) {
      return corsJson({ error: 'Não foi possível comentar: ' + missingPublishText([IG_COMMENT_PERMISSION]), missing_permissions: [IG_COMMENT_PERMISSION] }, 403);
    }
    const terceiroMsg = 'O Instagram não deixa comentar pela API em post de outra conta que não mencionou a @' + (rec.username || 'vivio.med') +
      ': a permissão de comentários só cobre posts da própria conta. Em post de terceiro, só dá para responder quando a @' + (rec.username || 'vivio.med') +
      ' foi mencionada na legenda ou num comentário (passe mencao: true, com comment_id se a menção foi num comentário). Sem menção, o comentário precisa ser feito no app do Instagram.';
    try {
      let resolvido = null;
      if (!mediaId) {
        // Resolve o media id do Graph via business_discovery (conta
        // profissional pública; não precisa de autorização do dono).
        const fields = 'business_discovery.username(' + username + '){media.limit(50){id,permalink,caption}}';
        const j = await graphJson(fetchImpl, '/' + rec.ig_user_id, { fields, access_token: rec.token });
        const medias = (((j || {}).business_discovery || {}).media || {}).data || [];
        const code = (u) => { const m = String(u || '').match(/instagram\.com\/(?:p|reel|tv)\/([A-Za-z0-9_-]+)/); return m ? m[1] : ''; };
        const alvo = code(permalink);
        const hit = medias.find((m) => alvo && code(m.permalink) === alvo)
          || medias.find((m) => trecho && String(m.caption || '').toLowerCase().includes(trecho.toLowerCase()));
        if (!hit || !hit.id) {
          return corsJson({ error: 'Não achei esse post nos recentes de @' + username + ' para resolver o media_id. Confira o permalink (ou o trecho da legenda) e tente de novo; post antigo demais pode não aparecer na busca.' }, 404);
        }
        mediaId = String(hit.id);
        resolvido = { username, permalink: hit.permalink || permalink || null };
      }
      if (mencao) {
        const params = { media_id: mediaId, message, access_token: rec.token };
        if (commentId) params.comment_id = commentId;
        const c = await graphPost(fetchImpl, '/' + rec.ig_user_id + '/mentions', params);
        if (!c.id) throw new Error('sem comment_id');
        return corsJson({ commented: true, via: 'mencao', comment_id: c.id, media_id: mediaId, ...(resolvido ? { resolvido } : {}) });
      }
      const c = await graphPost(fetchImpl, '/' + mediaId + '/comments', { message, access_token: rec.token });
      if (!c.id) throw new Error('sem comment_id');
      return corsJson({ commented: true, via: 'proprio', comment_id: c.id, media_id: mediaId, ...(resolvido ? { resolvido } : {}) });
    } catch (e) {
      const g = e && e.body && e.body.error;
      if (g && g.code === 10) {
        return corsJson({ error: 'Não foi possível comentar: ' + missingPublishText([IG_COMMENT_PERMISSION]), missing_permissions: [IG_COMMENT_PERMISSION] }, 403);
      }
      if (g && g.code === 100 && g.error_subcode === 33) {
        // 100/33 = objeto não existe PARA ESTE TOKEN: mídia de terceiro sem
        // menção (ou id que não é media id do Graph). Erro claro, sem retry.
        return corsJson({ error: 'Não comentou. ' + terceiroMsg, code: 'terceiro_sem_mencao', media_id: mediaId || null }, 403);
      }
      const detail = g && g.message ? ' Detalhe: ' + g.message + (g.code ? ' (código ' + g.code + (g.error_subcode ? '/' + g.error_subcode : '') + ')' : '') : '';
      return corsJson({ error: 'Não foi possível comentar agora. Confira a conexão e tente de novo.' + detail }, 502);
    }
  }

  const mm = url.pathname.match(/^\/instagram\/media\/([A-Za-z0-9_-]+)$/);
  if (mm && request.method === 'GET') { // imagem guardada para o publish (URL pública que o Graph API lê)
    if (!kv) return corsJson({ error: 'mídia não encontrada' }, 404);
    const { value, metadata } = await kv.getWithMetadata(IG_MEDIA_PREFIX + mm[1], 'arrayBuffer');
    if (!value) return corsJson({ error: 'mídia não encontrada' }, 404);
    return new Response(value, { headers: { 'Content-Type': (metadata && metadata.contentType) || 'image/png', 'Cache-Control': 'public, max-age=31536000, immutable', 'Access-Control-Allow-Origin': '*' } });
  }

  return corsJson({ error: 'rota do Instagram não encontrada' }, 404);
}
