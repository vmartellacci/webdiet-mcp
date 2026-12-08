/* Motor VivioMed · conferência do Lima (o verde-limão da marca): quanto do quadro está em Lima (regra da marca: abaixo de 10%).
   Função pura sobre os bytes RGBA de um canvas (ImageData.data). Sem marca, sem cores da marca no código:
   "Lima" = matiz entre 50° e 105° com saturação ≥ 0,28 e brilho ≥ 0,35 (o mesmo critério do gerador de fundos).
   Roda na página do motor (window.MotorLima) e em Node (globalThis.MotorLima) nos testes. */
'use strict';
(function (root) {
  /** Percentual (0–100) de pixels em Lima. `passo` = amostragem (1 = todos os pixels; 3 = um a cada 3). */
  function pct(rgba, passo) {
    const step = 4 * Math.max(1, passo | 0 || 1); let n = 0, lima = 0;
    for (let i = 0; i + 2 < rgba.length; i += step) {
      const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
      n++;
      if (mx < 0.35 * 255 || d === 0 || d / mx < 0.28) continue;
      let h;
      if (mx === r) h = 60 * (((g - b) / d) % 6); else if (mx === g) h = 60 * ((b - r) / d + 2); else h = 60 * ((r - g) / d + 4);
      if (h < 0) h += 360;
      if (h >= 50 && h <= 105) lima++;
    }
    return n ? (lima / n) * 100 : 0;
  }
  root.MotorLima = { pct, LIMITE: 10 };
})(typeof window !== 'undefined' ? window : globalThis);
