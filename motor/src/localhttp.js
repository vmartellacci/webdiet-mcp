// Painel local (só 127.0.0.1): /health, /version, /render (para testes e golden). Sem autenticação
// porque só aceita conexões da própria máquina — e o Worker nunca fala por aqui.
import http from 'node:http';
import { MOTOR_VERSION } from './config.js';
import { validateJob } from './schema.js';
import { log } from './log.js';

function readJson(req, max = 2e6) {
  return new Promise((resolve, reject) => {
    const chunks = []; let n = 0;
    req.on('data', (c) => { n += c.length; if (n > max) { reject(Object.assign(new Error('corpo grande demais'), { code: 'entrada' })); req.destroy(); return; } chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch (e) { reject(Object.assign(new Error('JSON inválido'), { code: 'entrada' })); } });
    req.on('error', reject);
  });
}
function send(res, status, obj, extra = {}) {
  const body = Buffer.from(JSON.stringify(obj));
  res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': body.length }, extra));
  res.end(body);
}

export function startLocalHttp({ cfg, status, render }) {
  const server = http.createServer(async (req, res) => {
    try {
      const u = new URL(req.url || '/', 'http://127.0.0.1');
      // só a própria máquina: Host tem de ser 127.0.0.1/localhost (barra DNS rebinding) e POST só com JSON
      // (um site aberto no navegador não consegue mandar application/json para cá sem preflight, que não atendemos)
      const host = String(req.headers.host || '').replace(/:\d+$/, '');
      if (!['127.0.0.1', 'localhost', '[::1]'].includes(host) || req.headers.origin) return send(res, 403, { erro: 'só acesso local' });
      if (req.method === 'POST' && !/^application\/json\b/i.test(String(req.headers['content-type'] || ''))) return send(res, 415, { erro: 'use Content-Type: application/json' });
      if (req.method === 'GET' && (u.pathname === '/health' || u.pathname === '/healthz')) {
        const s = status(); return send(res, s.pronto ? 200 : 503, s);
      }
      if (req.method === 'GET' && u.pathname === '/version') return send(res, 200, { name: 'motor-webdiet', version: MOTOR_VERSION, ...status() });
      if (req.method === 'POST' && u.pathname === '/render') {
        const body = await readJson(req); const v = validateJob(body);
        if (!v.ok) return send(res, 400, { ok: false, erro: v.erro });
        try {
          const out = await render(v.job);
          return send(res, 200, { ok: true, slides: out.slides.map((s) => ({ n: s.n, width: s.width, height: s.height, info: s.info, jpg: s.jpg && s.jpg.toString('base64'), png: s.png && s.png.toString('base64'), mp4: s.mp4 && s.mp4.toString('base64'), preview: s.preview && s.preview.toString('base64') })), tema: out.tema, modo: out.modo, app: out.app, avisos: out.avisos, tempos: out.tempos });
        } catch (e) {
          const code = e.code === 'ocupado' ? 503 : e.code === 'prazo' ? 504 : e.code === 'entrada' ? 400 : 500;
          return send(res, code, { ok: false, erro: { code: e.code || 'falha', message: e.message } });
        }
      }
      send(res, 404, { erro: 'use /health, /version ou POST /render' });
    } catch (e) { log.error('painel local', { erro: e.message }); send(res, 500, { erro: 'falha interna' }); }
  });
  server.listen(cfg.httpPort, '127.0.0.1', () => log.info('painel local', { url: 'http://127.0.0.1:' + cfg.httpPort }));
  server.on('error', (e) => log.error('painel local não abriu', { erro: e.message }));
  return server;
}
