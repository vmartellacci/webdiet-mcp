// Ponte com o Worker: o PC conecta PARA FORA (WebSocket) num Durable Object do Worker.
// Sem túnel Cloudflare, sem abrir porta no roteador. O Worker só fala com um motor
// autenticado (HMAC do MOTOR_SECRET). Heartbeat + reconexão com backoff.
import crypto from 'node:crypto';
import { WebSocket } from 'ws';
import { log } from './log.js';
import { MOTOR_VERSION } from './config.js';

// O nome do motor entra em toda mensagem assinada: uma assinatura do motor VivioMed nunca vale para o pessoal (e vice-versa),
// além de cada motor ter o próprio segredo.
export function sign(secret, id, ts, nonce) {
  return crypto.createHmac('sha256', secret).update(`motor-v1|${id}|${ts}|${nonce}`).digest('base64url');
}
export function signFile(secret, id, uuid, name, ts) {
  return crypto.createHmac('sha256', secret).update(`arquivo|${id}|${uuid}|${name}|${ts}`).digest('base64url');
}

export class Bridge {
  constructor({ cfg, secrets, onJob, status }) {
    this.cfg = cfg; this.secrets = secrets; this.onJob = onJob; this.status = status;
    this.ws = null; this.closed = false; this.attempt = 0; this.timer = null; this.ping = null; this.lastOk = 0;
  }
  start() { if (this.cfg.offline) { log.info('ponte desligada (modo offline)'); return; } this._connect(); }
  stop() { this.closed = true; clearTimeout(this.timer); clearInterval(this.ping); if (this.ws) try { this.ws.close(1000, 'parar'); } catch (e) {} }
  online() { return !!(this.ws && this.ws.readyState === WebSocket.OPEN); }
  _url() {
    const u = new URL(this.cfg.workerUrl); u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
    u.pathname = '/motor/' + this.cfg.engineId + '/v1'; u.search = '';
    const ts = String(Math.floor(Date.now() / 1000)), nonce = crypto.randomBytes(16).toString('base64url');
    u.searchParams.set('ts', ts); u.searchParams.set('nonce', nonce); u.searchParams.set('sig', sign(this.secrets.engineSecret, this.cfg.engineId, ts, nonce));
    u.searchParams.set('v', MOTOR_VERSION);
    return u.toString();
  }
  _connect() {
    if (this.closed) return;
    let url; try { url = this._url(); } catch (e) { log.error('ponte: não consegui montar a URL', { erro: e.message }); return this._retry(); }
    log.info('ponte: conectando…');
    let ws;
    try { ws = new WebSocket(url, { handshakeTimeout: 15000, headers: { 'User-Agent': 'motor-webdiet/' + MOTOR_VERSION } }); }
    catch (e) { log.error('ponte: falha ao abrir', { erro: e.message }); return this._retry(); }
    this.ws = ws;
    const to = setTimeout(() => { try { ws.terminate(); } catch (e) {} }, 20000);
    ws.on('open', () => { clearTimeout(to); this.attempt = 0; this.lastOk = Date.now(); log.info('ponte: ligada'); this._hello(); this.ping = setInterval(() => { if (ws.readyState !== WebSocket.OPEN) return; ws.send('{"tipo":"vivo"}'); if (Date.now() - this.lastOk > 75000) { log.warn('ponte: sem resposta do Worker há 75 s; reconectando'); try { ws.terminate(); } catch (e) {} } }, 20000); this.ping.unref(); });
    ws.on('message', (raw) => this._onMsg(raw).catch((e) => log.error('ponte: mensagem', { erro: e.message })));
    ws.on('close', (code, reason) => { clearTimeout(to); clearInterval(this.ping); log.warn('ponte: caiu', { code, motivo: String(reason || '') }); this.ws = null; if (code === 4000) this.attempt = Math.max(this.attempt, 9); /* outro motor assumiu: não brigar pela vaga */ this._retry(); });
    ws.on('unexpected-response', (req, res) => { log.error('ponte: o Worker recusou a conexão', { status: res.statusCode, dica: res.statusCode === 401 ? 'segredo do motor diferente do Worker ou relógio do PC fora da hora' : undefined }); if (res.statusCode === 401) this.attempt = Math.max(this.attempt, 6); try { ws.terminate(); } catch (e) {} });
    ws.on('error', (e) => { log.warn('ponte: erro', { erro: e.message }); });
  }
  _retry() {
    if (this.closed) return;
    this.attempt++;
    const ms = Math.min(60000, 1000 * Math.pow(1.7, Math.min(this.attempt, 10))) + Math.floor(Math.random() * 500);
    log.info('ponte: reconectando em ' + Math.round(ms / 1000) + ' s', { tentativa: this.attempt });
    this.timer = setTimeout(() => this._connect(), ms); this.timer.unref();
  }
  _send(obj) { if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(obj)); }
  _hello() { this._send({ tipo: 'hello', versao: MOTOR_VERSION, status: this.status() }); }
  async _onMsg(raw) {
    this.lastOk = Date.now();
    let m; try { m = JSON.parse(String(raw)); } catch (e) { return; }
    if (m.tipo === 'vivo-ok' || m.tipo === 'bemvindo') return;
    if (m.tipo === 'ping') { this._send({ tipo: 'pong', t: Date.now() }); return; }
    if (m.tipo === 'status?') { this._send({ tipo: 'status', status: this.status() }); return; }
    if (m.tipo === 'render') {
      const id = m.id; if (!/^[0-9a-f-]{36}$/.test(String(id || ''))) return;
      const t0 = Date.now();
      try {
        const out = await this.onJob(m.pedido || {});
        // imagens finais: enviadas direto para o armazenamento do Worker (KV), uma requisição por arquivo,
        // assinadas com HMAC; pela ponte só vão os metadados e as prévias pequenas.
        const tUp = Date.now(); const files = [];
        for (const s of out.slides) { if (s.jpg) files.push([s.n + '.jpg', s.jpg, 'image/jpeg']); if (s.png) files.push([s.n + '.png', s.png, 'image/png']); if (s.mp4) files.push([s.n + '.mp4', s.mp4, 'video/mp4']); }
        await this._uploadAll(id, files);
        out.tempos.envio = Date.now() - tUp; out.tempos.motor_total = Date.now() - t0;
        this._send({ tipo: 'resultado', id, ok: true, resultado: {
          slides: out.slides.map((s) => ({ n: s.n, width: s.width, height: s.height, info: s.info, jpg: s.jpg ? s.n + '.jpg' : undefined, png: s.png ? s.n + '.png' : undefined, mp4: s.mp4 ? s.n + '.mp4' : undefined, bytes: { jpg: s.jpg ? s.jpg.length : 0, png: s.png ? s.png.length : 0, mp4: s.mp4 ? s.mp4.length : 0 }, preview: s.preview ? s.preview.toString('base64') : undefined })),
          tema: out.tema, modo: out.modo, app: out.app, avisos: out.avisos, tempos: out.tempos,
        } });
        log.info('pedido entregue', { id, slides: out.slides.length, tempos: out.tempos });
      } catch (e) {
        log.warn('pedido falhou', { id, code: e.code, erro: e.message });
        this._send({ tipo: 'resultado', id, ok: false, erro: { code: e.code || 'falha', message: e.message || String(e) } });
      }
    }
  }
  async _uploadAll(id, files) {
    const queue = files.slice(); const workers = [];
    for (let k = 0; k < Math.min(4, queue.length); k++) workers.push((async () => { while (queue.length) { const f = queue.shift(); await this._upload(id, ...f); } })());
    await Promise.all(workers);
  }
  async _upload(id, name, buf, type) {
    for (let attempt = 1; ; attempt++) {
      const ts = String(Math.floor(Date.now() / 1000));
      const sig = signFile(this.secrets.engineSecret, this.cfg.engineId, id, name, ts);
      const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), type === 'video/mp4' ? 120000 : 30000);
      try {
        const r = await fetch(`${this.cfg.workerUrl}/motor/${this.cfg.engineId}/arquivo/${id}/${name}`, { method: 'PUT', body: buf, headers: { 'Content-Type': type, 'X-Motor-Assinatura': ts + '.' + sig }, signal: ctl.signal });
        if (r.ok) return;
        if (r.status < 500 || attempt >= 3) throw new Error('envio da imagem recusado (' + r.status + ')');
      } catch (e) { if (attempt >= 3) throw Object.assign(new Error('não consegui enviar a imagem: ' + e.message), { code: 'envio' }); }
      finally { clearTimeout(to); }
      await new Promise((r) => setTimeout(r, 400 * attempt));
    }
  }
  pushStatus() { if (this.online()) this._send({ tipo: 'status', status: this.status() }); }
}
