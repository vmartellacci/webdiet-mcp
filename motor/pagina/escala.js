/* Motor VivioMed · Reels: escala automática do texto.
   Função pura (sem canvas, sem marca): acha a MAIOR escala de fonte em que o bloco ainda cabe.
   Usada pela página do Reels (window.MotorEscala) e testada em Node (globalThis.MotorEscala). */
'use strict';
(function (root) {
  /** maior(cabe, smax): cabe(s) → true/false é monótona (se cabe em s, cabe em qualquer s menor).
      Devolve 1 se nem a escala 1,0x cabe (quem chama já decide), smax se cabe inteiro, senão a maior escala
      (arredondada para baixo, centésimos) em que cabe — nunca passa de smax e nunca fica abaixo de 1. */
  function maior(cabe, smax, iter) {
    const top = Math.max(1, +smax || 1);
    if (top === 1 || !cabe(1)) return 1;
    if (cabe(top)) return top;
    let lo = 1, hi = top;
    for (let i = 0; i < (iter || 18); i++) { const mid = (lo + hi) / 2; if (cabe(mid)) lo = mid; else hi = mid; }
    return Math.max(1, Math.floor(lo * 100) / 100);
  }
  root.MotorEscala = { maior };
})(typeof window !== 'undefined' ? window : globalThis);
