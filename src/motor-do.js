// Durable Object: um hub POR MOTOR (idFromName('viviomed') / idFromName('pessoal')) que mantém o WebSocket daquele motor.
// O Worker (sem estado) encaminha os pedidos de renderização para cá e espera o resultado.
// Autenticação na abertura do socket: HMAC-SHA256(segredo DESTE motor, "motor-v1|<motor>|<ts>|<nonce>"), janela de 2 min, nonce de uso único.
import { isEngine, engineSecret, wsMessage, hmac, safeEq } from './motor-engines.js';

const WINDOW = 120; // segundos
const JOB_TTL_MS = 90000;

const VIVO_MS = 70000;

export class MotorHub {
  constructor(ctx, env) {
    this.ctx = ctx; this.env = env;
    // Hibernação: a lista de sockets vem de ctx.getWebSockets() (sobrevive ao DO dormir);
    // o último status do motor fica no storage do DO.
    this.pending = new Map(); // id → { resolve, reject, timer }
    // Batimento sem acordar o DO: o motor manda {"tipo":"vivo"} a cada 20 s e o próprio runtime responde;
    // um motor que sumiu sem fechar (PC dormiu, rede caiu) deixa de contar como ligado em 70 s.
    try { this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('{"tipo":"vivo"}', '{"tipo":"vivo-ok"}')); } catch (e) {}
  }

  async fetch(request) {
    const url = new URL(request.url);

    // WebSocket do PC
    if (url.pathname === '/ws') {
      if (request.headers.get('Upgrade') !== 'websocket') return new Response('esperado WebSocket', { status: 426 });
      // o nome do motor vem do Worker (rota /motor/<motor>/v1), nunca do PC; o DO guarda o seu e recusa outro
      const eng = request.headers.get('x-motor-id') || '';
      if (!isEngine(eng)) return new Response('motor desconhecido', { status: 404 });
      const mine = await this.ctx.storage.get('motor');
      if (mine && mine !== eng) return new Response('motor trocado', { status: 403 });
      if (!mine) await this.ctx.storage.put('motor', eng);
      const secret = engineSecret(this.env, eng);
      if (!secret) return new Response('segredo deste motor não configurado', { status: 503 });
      const ts = url.searchParams.get('ts') || '', nonce = url.searchParams.get('nonce') || '', sig = url.searchParams.get('sig') || '';
      const now = Math.floor(Date.now() / 1000);
      if (!/^\d+$/.test(ts) || Math.abs(now - +ts) > WINDOW) return new Response('relógio fora da janela', { status: 401 });
      if (!/^[A-Za-z0-9_-]{8,64}$/.test(nonce)) return new Response('nonce inválido', { status: 401 });
      const want = await hmac(secret, wsMessage(eng, ts, nonce));
      if (!safeEq(sig, want)) return new Response('assinatura inválida', { status: 401 });
      // cada nonce vale uma vez só (uma URL assinada copiada não serve de novo dentro da janela de tempo)
      const seen = (await this.ctx.storage.get('nonces')) || {};
      for (const [k, t] of Object.entries(seen)) if (now - t > 2 * WINDOW) delete seen[k];
      if (seen[nonce]) return new Response('nonce repetido', { status: 401 });
      seen[nonce] = now; await this.ctx.storage.put('nonces', seen);

      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server);
      // um motor por vez: o novo substitui o antigo
      for (const old of this.ctx.getWebSockets()) if (old !== server) try { old.close(4000, 'outro motor conectou'); } catch (e) {}
      server.serializeAttachment({ desde: Date.now(), versao: (url.searchParams.get('v') || '?').slice(0, 20) });
      await this.ctx.storage.put('conectado', Date.now());
      server.send(JSON.stringify({ tipo: 'bemvindo', t: Date.now() }));
      return new Response(null, { status: 101, webSocket: client });
    }

    // API interna do Worker → DO
    if (url.pathname === '/status' && request.method === 'GET') {
      const ws = this.socket(); const att = ws ? ws.deserializeAttachment() || {} : {};
      const st = (await this.ctx.storage.get('status')) || null;
      return Response.json({ online: !!ws, desde: att.desde || null, versao: att.versao || null, motor: ws ? st : null, visto: (await this.ctx.storage.get('visto')) || null, fila: this.pending.size });
    }
    if (url.pathname === '/render' && request.method === 'POST') {
      if (!this.socket()) return Response.json({ ok: false, erro: { code: 'offline', message: 'motor desligado' } }, { status: 503 });
      let body; try { body = await request.json(); } catch (e) { return Response.json({ ok: false, erro: { code: 'entrada', message: 'JSON inválido' } }, { status: 400 }); }
      const id = body.id || crypto.randomUUID();
      const timeoutMs = Math.min(90000, Math.max(5000, +body.timeoutMs || 45000));
      const result = await new Promise((resolve) => {
        const timer = setTimeout(() => { this.pending.delete(id); resolve({ ok: false, erro: { code: 'prazo', message: 'o motor demorou demais' } }); }, timeoutMs);
        this.pending.set(id, { resolve, timer });
        try { this.socket().send(JSON.stringify({ tipo: 'render', id, pedido: body.pedido || body })); }
        catch (e) { clearTimeout(timer); this.pending.delete(id); resolve({ ok: false, erro: { code: 'offline', message: 'motor desconectado' } }); }
      });
      return Response.json(result, { status: result.ok ? 200 : (result.erro && result.erro.code === 'offline' ? 503 : 500) });
    }
    return new Response('não encontrado', { status: 404 });
  }

  socket() {
    const now = Date.now();
    const a = this.ctx.getWebSockets().filter((w) => {
      if (w.readyState !== 1) return false;
      let last = 0; try { last = (this.ctx.getWebSocketAutoResponseTimestamp(w) || 0).valueOf(); } catch (e) {}
      const att = w.deserializeAttachment() || {};
      return now - Math.max(last, att.desde || 0) < VIVO_MS;
    });
    return a.length ? a[a.length - 1] : null;
  }

  async webSocketMessage(ws, message) {
    let m; try { m = JSON.parse(typeof message === 'string' ? message : new TextDecoder().decode(message)); } catch (e) { return; }
    if (m.tipo === 'hello' || m.tipo === 'status') {
      const st = m.status || {}; await this.ctx.storage.put({ status: { versao: m.versao || st.versao, pronto: !!st.pronto, app: st.navegador && st.navegador.app, navegador: st.navegador && st.navegador.navegador, temaProtegido: !!(st.navegador && st.navegador.temaProtegido), temas: (st.navegador && st.navegador.temas) || null, formatos: st.formatos || null, fila: st.fila }, visto: Date.now() }); return;
    }
    if (m.tipo === 'pong') return;
    if (m.tipo === 'resultado' && m.id) {
      const p = this.pending.get(m.id); if (!p) return;
      clearTimeout(p.timer); this.pending.delete(m.id);
      p.resolve(m.ok ? { ok: true, resultado: m.resultado } : { ok: false, erro: m.erro || { code: 'falha', message: 'falhou' } });
    }
  }
  async webSocketClose(ws) {
    try { ws.close(); } catch (e) {}
    if (this.ctx.getWebSockets().some((x) => x !== ws && x.readyState === 1)) return; // ainda há um motor ligado
    for (const [id, p] of this.pending) { clearTimeout(p.timer); p.resolve({ ok: false, erro: { code: 'offline', message: 'motor desconectou no meio' } }); }
    this.pending.clear();
  }
  async webSocketError(ws) { return this.webSocketClose(ws); }
}

/** Stub do DO de UM motor (cada motor tem o seu: idFromName('viviomed') ≠ idFromName('pessoal')). */
export function motorStub(env, id) {
  if (!env.MOTOR || !isEngine(id)) return null;
  return env.MOTOR.get(env.MOTOR.idFromName('motor:' + id));
}
