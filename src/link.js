// Deep link para o app: <APP_URL>#<tipo>?spec=<base64url(JSON UTF-8)>
export const DEFAULT_APP_URL = 'https://vmartellacci.github.io/texto-no-traco/';

function b64urlFromBytes(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function encodeSpec(spec) { return b64urlFromBytes(new TextEncoder().encode(JSON.stringify(spec))); }
export function decodeSpec(s) {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(b, (c) => c.charCodeAt(0))));
}
export function buildLink(type, spec, appUrl) {
  const base = (appUrl || DEFAULT_APP_URL).replace(/#.*$/, '');
  return `${base}#${type}?spec=${encodeSpec(spec)}`;
}
/** Link curto: o app baixa o JSON de uma URL https pública com CORS liberado. */
export function buildSpecUrlLink(type, specUrl, appUrl) {
  const base = (appUrl || DEFAULT_APP_URL).replace(/#.*$/, '');
  return `${base}#${type}?specUrl=${encodeURIComponent(specUrl)}`;
}
