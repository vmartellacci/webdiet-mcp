// Fila com limite de simultaneidade, tamanho máximo e prazo por pedido (o prazo cancela o trabalho de verdade).
export class Queue {
  constructor({ concurrency, max, timeoutMs }) { this.c = concurrency; this.max = max; this.timeoutMs = timeoutMs; this.running = 0; this.waiting = []; this.done = 0; this.failed = 0; this.rejected = 0; }
  size() { return { rodando: this.running, esperando: this.waiting.length, limite: this.c, fila_max: this.max, feitos: this.done, falhas: this.failed, recusados: this.rejected }; }
  /** fn(signal) → Promise. Lança {code:'ocupado'} se a fila estiver cheia, {code:'prazo'} se estourar o tempo. */
  run(fn, { timeoutMs } = {}) {
    if (this.waiting.length >= this.max) { this.rejected++; return Promise.reject(Object.assign(new Error('motor ocupado: fila cheia'), { code: 'ocupado' })); }
    const limit = timeoutMs || this.timeoutMs, born = Date.now();
    return new Promise((resolve, reject) => {
      const task = { fn, resolve, reject, born, limit };
      this.waiting.push(task); this._pump();
    });
  }
  _pump() {
    while (this.running < this.c && this.waiting.length) {
      const t = this.waiting.shift();
      const left = t.limit - (Date.now() - t.born);
      if (left <= 0) { this.failed++; t.reject(Object.assign(new Error('prazo estourado na fila'), { code: 'prazo' })); continue; }
      this.running++;
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), left);
      let settled = false;
      const finish = (ok, v) => { if (settled) return; settled = true; clearTimeout(timer); this.running--; ok ? this.done++ : this.failed++; ok ? t.resolve(v) : t.reject(v); this._pump(); };
      ctl.signal.addEventListener('abort', () => finish(false, Object.assign(new Error('prazo estourado (' + Math.round(t.limit / 1000) + ' s)'), { code: 'prazo' })), { once: true });
      Promise.resolve().then(() => t.fn(ctl.signal)).then((v) => finish(true, v), (e) => finish(false, e));
    }
  }
  drain() { return new Promise((r) => { const tick = () => (this.running === 0 && this.waiting.length === 0 ? r() : setTimeout(tick, 100)); tick(); }); }
}
