// Motores de imagem isolados: cada um tem segredo próprio, Durable Object próprio, rotas próprias
// e prefixo próprio no KV. Uma assinatura de um motor nunca autentica o outro (segredos diferentes
// E o nome do motor entra na mensagem assinada).
//   viviomed → só o tema VivioMed (guarda a senha do tema protegido no PC)
//   pessoal  → todo o resto (WebDiet, Nanquim, @vicmartellacci); recusa VivioMed e nunca tem a senha
export const ENGINES = {
  viviomed: { secretVar: 'MOTOR_SECRET_VIVIOMED', nome: 'motor VivioMed' },
  pessoal: { secretVar: 'MOTOR_SECRET_PESSOAL', nome: 'motor pessoal' },
};
export const ENGINE_IDS = Object.keys(ENGINES);
export const isEngine = (id) => Object.prototype.hasOwnProperty.call(ENGINES, id);
export const engineSecret = (env, id) => (isEngine(id) && env[ENGINES[id].secretVar]) || '';
export function themeOf(type, spec) { spec = spec || {}; return String((type === 'texto' ? (spec.theme || spec.tema) : (spec.tema || spec.theme)) || '').toLowerCase(); }
/** Qual motor desenha este post: VivioMed vai para o motor VivioMed; qualquer outro tema, para o pessoal. */
export function engineFor(type, spec) { return themeOf(type, spec) === 'viviomed' ? 'viviomed' : 'pessoal'; }

// mensagens assinadas (o motor do PC assina exatamente estas strings)
export const wsMessage = (id, ts, nonce) => `motor-v1|${id}|${ts}|${nonce}`;
export const fileMessage = (id, uuid, name, ts) => `arquivo|${id}|${uuid}|${name}|${ts}`;

export function b64url(buf) { const b = buf instanceof ArrayBuffer ? new Uint8Array(buf) : buf; let s = ''; for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
export async function hmac(secret, msg) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(msg)));
}
export function safeEq(a, b) { a = String(a || ''); b = String(b || ''); if (!a || !b || a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }
