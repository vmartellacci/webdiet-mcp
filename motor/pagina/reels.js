/* Motor VivioMed · Reels (roda dentro do Chrome sem tela do motor).
   Este arquivo é só o "desenhador": NÃO contém nenhuma cor, fonte ou logotipo da marca.
   Tudo da identidade (tokens, Geist, SVGs, tempos de movimento) chega em tempo de execução a partir da pasta
   PRIVADA <motor-viviomed>\marca, servida pelo motor em https://motor.local/marca/… — nunca vai para o repositório.
   Quadros determinísticos: o tempo vem do número do quadro (30 fps), nada depende do relógio. */
'use strict';
(function () {
  const W = 1080, H = 1920, FPS = 30;
  // zonas seguras do Reels (interface do Instagram em cima e embaixo)
  const SAFE = { top: 250, bottom: 380, side: 90 };
  let C, X, T, MV, MARK, WM, FOTOS = [], FUNDOS = [], CENAS = [], TOTAL = 0, AVISOS = [];

  // ---------- curvas de movimento (cubic-bezier, igual ao CSS)
  function bezier(p1x, p1y, p2x, p2y) {
    const cx = 3 * p1x, bx = 3 * (p2x - p1x) - cx, ax = 1 - cx - bx, cy = 3 * p1y, by = 3 * (p2y - p1y) - cy, ay = 1 - cy - by;
    const sx = (t) => ((ax * t + bx) * t + cx) * t, sy = (t) => ((ay * t + by) * t + cy) * t, dx = (t) => (3 * ax * t + 2 * bx) * t + cx;
    return (x) => {
      if (x <= 0) return 0; if (x >= 1) return 1;
      let t = x; for (let i = 0; i < 8; i++) { const e = sx(t) - x, d = dx(t); if (Math.abs(e) < 1e-6) break; if (Math.abs(d) < 1e-6) break; t -= e / d; }
      let lo = 0, hi = 1; for (let i = 0; i < 30 && Math.abs(sx(t) - x) > 1e-6; i++) { if (sx(t) < x) lo = t; else hi = t; t = (lo + hi) / 2; }
      return sy(t);
    };
  }
  let easeStd, easeOut;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const prog = (t, ini, dur) => clamp((t - ini) / dur, 0, 1);

  // ---------- cores
  function tok(name, theme) { const t = (T.color.tokens || []).find((k) => k.name === name); if (!t) throw new Error('token ausente: ' + name); return t.value[theme || 'dark']; }
  function rgba(hex, a) { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; }
  let K; // paleta resolvida
  const SANS = (w, s) => `${w} ${s}px "Geist"`, MONO = (w, s) => `${w} ${s}px "Geist Mono"`;

  // ---------- texto rico (*palavra* = destaque) com quebra equilibrada
  function runs(s) { const out = []; String(s || '').split('*').forEach((p, i) => { if (p) out.push({ t: p, em: i % 2 === 1 }); }); return out; }
  // palavras = grupos sem espaço; um grupo pode misturar destaque e texto normal ("*artigo*." fica colado)
  function words(s) {
    const ws = []; let cur = null, gap = true;
    for (const r of runs(s)) for (const part of r.t.split(/(\s+)/)) {
      if (!part) continue; if (/^\s+$/.test(part)) { gap = true; continue; }
      if (cur && !gap) cur.fr.push({ t: part, em: r.em }); else { cur = { fr: [{ t: part, em: r.em }] }; ws.push(cur); }
      gap = false;
    }
    return ws;
  }
  function mw(font, track, s) { X.font = font; X.letterSpacing = track + 'px'; return X.measureText(s).width - track; }
  function layout(str, o) {
    const ws = words(str); const f = (em) => (o.mono ? MONO : SANS)(em ? o.emWeight : o.weight, o.size);
    for (const w of ws) { w.fr.forEach((x) => { x.w = mw(f(x.em), o.track, x.t); }); w.w = w.fr.reduce((a, x) => a + x.w, 0) + (w.fr.length - 1) * o.track; }
    const space = mw(f(false), o.track, ' ') + o.track;
    const brk = (maxW) => { const lines = []; let cur = [], cw = 0; for (const w of ws) { const add = (cur.length ? space : 0) + w.w; if (cur.length && cw + add > maxW) { lines.push({ ws: cur, w: cw }); cur = [w]; cw = w.w; } else { cur.push(w); cw += add; } } if (cur.length) lines.push({ ws: cur, w: cw }); return lines; };
    let lines = brk(o.maxW);
    if (o.balance && lines.length > 1) { let lo = o.maxW * 0.55, hi = o.maxW, n = lines.length; for (let i = 0; i < 14; i++) { const mid = (lo + hi) / 2; if (brk(mid).length > n) lo = mid; else hi = mid; } lines = brk(hi); }
    return { lines, size: o.size, lh: o.lh, height: lines.length * o.size * o.lh, space, f, o };
  }
  function fit(str, o, maxLines, minScale) {
    let s = 1, L; for (;;) { L = layout(str, Object.assign({}, o, { size: Math.round(o.size * s), track: o.track * s })); if (L.lines.length <= maxLines || s <= (minScale || 0.7)) break; s -= 0.04; }
    if (s < 1) AVISOS.push('texto longo: fonte reduzida para caber (' + String(str).slice(0, 40) + '…)');
    return L;
  }
  function drawText(L, x, y, color, emColor, alpha) {
    X.save(); X.globalAlpha *= alpha == null ? 1 : alpha; X.textBaseline = 'alphabetic'; X.letterSpacing = L.o.track + 'px'; let by = y + L.size * 0.80 + (L.lh - 1) * L.size / 2;
    for (const ln of L.lines) { let cx = x; for (const w of ln.ws) { let fx = cx; for (const fr of w.fr) { X.font = L.f(fr.em); X.fillStyle = fr.em ? emColor : color; X.fillText(fr.t, fx, by); fx += fr.w + L.o.track; } cx += w.w + L.space; } by += L.size * L.lh; }
    X.restore();
  }
  function overline(s, x, y, a) { X.save(); X.globalAlpha *= 0.7 * a; X.font = SANS(500, 28); X.letterSpacing = '2.8px'; X.fillStyle = K.ink; X.textBaseline = 'alphabetic'; X.fillText(String(s || '').replace(/\*/g, '').toUpperCase(), x, y + 22); X.restore(); return 28; }

  // número em Geist Mono com a vírgula apertada (na fonte mono ela ocupa uma casa inteira e "abre" o número)
  function monoW(txt, size, track) { X.font = MONO(500, size); X.letterSpacing = track + 'px'; const parts = String(txt).split(','); let w = 0; parts.forEach((p, i) => { if (p) w += X.measureText(p).width; if (i < parts.length - 1) w += X.measureText(',').width - size * 0.3; }); return w; }
  function monoDraw(txt, x, base, size, track, align) {
    const w = monoW(txt, size, track); let cx = align === 'right' ? x - w : x; X.textAlign = 'left';
    String(txt).split(',').forEach((p, i, arr) => { if (p) { X.fillText(p, cx, base); cx += X.measureText(p).width; } if (i < arr.length - 1) { X.fillText(',', cx - size * 0.15, base); cx += X.measureText(',').width - size * 0.3; } });
    return w;
  }
  // ---------- foto: cobre a faixa de cima, leve aproximação (Ken Burns) e degradê para o grafite
  function cover(img, x, y, w, h, scale, ajusteY, cx) {
    const r = Math.max(w / img.naturalWidth, h / img.naturalHeight) * scale, dw = img.naturalWidth * r, dh = img.naturalHeight * r;
    const fy = clamp(0.5 + (ajusteY || 0) / 100, 0, 1);
    (cx || X).drawImage(img, x + (w - dw) / 2, y + (h - dh) * fy, dw, dh);
  }
  // ---------- fundo de textura (opt-in, pré-gerado no ComfyUI; só abstrato): textura + véu na cor de fundo do tema (véu calculado pelo motor para o texto ler bem)
  function fundoDe(c, a) {
    const im = c && FUNDOS[c.i]; if (!im || !(a > 0)) return;
    X.save(); X.globalAlpha = a; cover(im, 0, 0, W, H, 1, 0); X.fillStyle = rgba(K.bg, c.fundo.veu); X.fillRect(0, 0, W, H); X.restore();
  }
  // transição: o fundo da cena que entra aparece por cima do que sai; sem fundo na que entra, o da que sai some junto
  function fundoTransicao(c, nx, p) { if (nx) { fundoDe(c, FUNDOS[nx.i] ? 1 : 1 - p); fundoDe(nx, p); } else fundoDe(c, 1); }
  // foto sobre fundo de textura: em vez de esmaecer para o grafite liso, a foto some (máscara) e deixa a textura aparecer
  function fotoSobreFundo(c, img, PH, k) {
    const oc = document.createElement('canvas'); oc.width = W; oc.height = PH; const ox = oc.getContext('2d');
    ox.filter = 'saturate(0.92)'; cover(img, 0, 0, W, PH, 1.06 - 0.06 * k, c.ajusteY, ox); ox.filter = 'none';
    ox.globalCompositeOperation = 'destination-out';
    const g = ox.createLinearGradient(0, PH * 0.42, 0, PH); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.55, 'rgba(0,0,0,0.55)'); g.addColorStop(0.85, 'rgba(0,0,0,0.92)'); g.addColorStop(1, 'rgba(0,0,0,1)');
    ox.fillStyle = g; ox.fillRect(0, 0, W, PH + 1);
    const g2 = ox.createLinearGradient(0, 0, 0, 320); g2.addColorStop(0, 'rgba(0,0,0,0.5)'); g2.addColorStop(1, 'rgba(0,0,0,0)'); ox.fillStyle = g2; ox.fillRect(0, 0, W, 320);
    X.drawImage(oc, 0, 0);
  }
  function photo(c, t, alpha) {
    const img = FOTOS[c.i]; if (!img) return 0;
    const PH = c.tipo === 'capa' ? 1240 : 1060, k = prog(t, 0, c.dur + 0.6);
    if (FUNDOS[c.i]) { X.save(); X.globalAlpha *= alpha; fotoSobreFundo(c, img, PH, k); X.restore(); X.save(); X.globalAlpha *= alpha; }
    else {
    X.save(); X.globalAlpha *= alpha; X.filter = 'saturate(0.92)';
    X.beginPath(); X.rect(0, 0, W, PH); X.clip();
    cover(img, 0, 0, W, PH, 1.06 - 0.06 * k, c.ajusteY); X.restore();
    X.save(); X.globalAlpha *= alpha;
    const g = X.createLinearGradient(0, PH * 0.42, 0, PH); g.addColorStop(0, rgba(K.bg, 0)); g.addColorStop(0.55, rgba(K.bg, 0.55)); g.addColorStop(0.85, rgba(K.bg, 0.92)); g.addColorStop(1, rgba(K.bg, 1));
    X.fillStyle = g; X.fillRect(0, 0, W, PH + 1);
    const g2 = X.createLinearGradient(0, 0, 0, 320); g2.addColorStop(0, rgba(K.bg, 0.5)); g2.addColorStop(1, rgba(K.bg, 0)); X.fillStyle = g2; X.fillRect(0, 0, W, 320);
    }
    if (c.credito) { X.font = MONO(400, 22); X.letterSpacing = '0px'; const tw = X.measureText(c.credito).width; X.fillStyle = rgba(K.bg, 0.6); rr(SAFE.side - 14, SAFE.top - 8, tw + 28, 40, 8); X.fill(); X.fillStyle = rgba(K.ink, 0.88); X.fillText(c.credito, SAFE.side, SAFE.top + 20); }
    X.restore(); return PH;
  }
  function rr(x, y, w, h, r) { X.beginPath(); X.moveTo(x + r, y); X.arcTo(x + w, y, x + w, y + h, r); X.arcTo(x + w, y + h, x, y + h, r); X.arcTo(x, y + h, x, y, r); X.arcTo(x, y, x + w, y, r); X.closePath(); }
  // entrada: opacidade + deslocamento curto, ease-out (tokens da marca)
  function enter(t, at) { const p = easeOut(prog(t, at, MV.base / 1000)); return { a: p, dy: (1 - p) * MV.entrada.deslocamento * 2 }; }

  // ---------- números pt-BR (contagem nos dados)
  function numParts(s) { const m = String(s).match(/^(.*?)([−-]?\d{1,3}(?:\.\d{3})*(?:,\d+)?|[−-]?\d+(?:,\d+)?)(.*)$/); if (!m) return null; const dec = (m[2].split(',')[1] || '').length; return { pre: m[1], val: parseFloat(m[2].replace(/\./g, '').replace(',', '.').replace('−', '-')), dec, suf: m[3], neg: /^[−-]/.test(m[2]) }; }
  function fmt(p, k) { const v = Math.abs(p.val) * k; let s = v.toFixed(p.dec).replace('.', ','); if (!p.dec) s = s.replace(/\B(?=(\d{3})+(?!\d))/g, '.'); return p.pre + (p.neg ? '−' : '') + s + p.suf; }

  // ---------- cenas
  function blocoBase(c) { return H - SAFE.bottom; }
  // ---------- escala automática: texto curto cresce até ocupar PREENCHE da área segura (sem foto), nunca passa dela
  const PREENCHE = 0.9, ESCALA_MAX = { capa: 1.5, texto: 1.6 };
  function escalar(c, PH, base, scaled) {
    const alvo = (H - SAFE.top - SAFE.bottom) * PREENCHE;
    if (PH || c.escala === false || base.blockH >= alvo) return Object.assign({ s: 1 }, base);
    const cabe = (s) => { const k = scaled(s); return k.blockH <= alvo && k.largura <= k.maxW + 0.5; };
    const s = window.MotorEscala.maior(cabe, ESCALA_MAX[c.tipo] || 1.5);
    return s > 1.01 ? Object.assign({ s }, scaled(s)) : Object.assign({ s: 1 }, base);
  }
  const largura = (...Ls) => Math.max(0, ...Ls.filter(Boolean).flatMap((L) => L.lines.map((ln) => ln.w)));
  function posicao(c, PH, blockH) { const y0 = PH ? blocoBase(c) - blockH : (SAFE.top + H - SAFE.bottom - blockH) / 2; return y0; }
  function comporCapa(c) {
    const mx = W - 2 * SAFE.side, PH = !!FOTOS[c.i], tagH = c.tag ? 64 : 0;
    const mk = (Lh, Ls, gap) => ({ Lh, Ls, gap, blockH: (Ls ? Ls.height + gap : 0) + Lh.height + tagH, largura: largura(Lh, Ls), maxW: mx });
    const base = mk(fit(c.headline, { size: 96, weight: 560, emWeight: 560, lh: 1.08, track: -96 * 0.03, maxW: mx, balance: true }, 5),
      c.sub ? layout(c.sub, { size: 38, weight: 400, emWeight: 500, lh: 1.4, track: 0, maxW: mx * 0.94 }) : null, 30);
    const LH = (s) => layout(c.headline, { size: Math.round(96 * s), weight: 560, emWeight: 560, lh: 1.08, track: -96 * 0.03 * s, maxW: mx, balance: true });
    const hcap = window.MotorEscala.maior((x) => largura(LH(x)) <= mx + 0.5, ESCALA_MAX.capa); // a palavra mais larga do título limita só o título
    const k = escalar(c, PH, base, (s) => mk(LH(Math.min(s, hcap)),
      c.sub ? layout(c.sub, { size: Math.round(38 * s), weight: 400, emWeight: 500, lh: 1.4, track: 0, maxW: mx * 0.94 }) : null, Math.round(30 * s)));
    k.y0 = posicao(c, PH, k.blockH); return k;
  }
  function comporTexto(c) {
    const mx = W - 2 * SAFE.side, PH = !!FOTOS[c.i], tagH = c.tag ? 64 : 0, tit = c.headline || c.titulo;
    const mk = (Lh, Lb, gap) => ({ Lh, Lb, gap, blockH: (Lb ? Lb.height + gap : 0) + Lh.height + tagH, largura: largura(Lh, Lb), maxW: mx });
    const base = mk(fit(tit, { size: 80, weight: 560, emWeight: 560, lh: 1.1, track: -80 * 0.03, maxW: mx, balance: true }, 4),
      c.texto ? fit(c.texto, { size: 38, weight: 400, emWeight: 560, lh: 1.45, track: 0, maxW: mx * 0.96 }, PH ? 6 : 10) : null, 34);
    const LH = (s) => layout(tit, { size: Math.round(80 * s), weight: 560, emWeight: 560, lh: 1.1, track: -80 * 0.03 * s, maxW: mx, balance: true });
    const hcap = window.MotorEscala.maior((x) => largura(LH(x)) <= mx + 0.5, ESCALA_MAX.texto); // a palavra mais larga do título limita só o título
    const k = escalar(c, PH, base, (s) => mk(LH(Math.min(s, hcap)),
      c.texto ? layout(c.texto, { size: Math.round(38 * s), weight: 400, emWeight: 560, lh: 1.45, track: 0, maxW: mx * 0.96 }) : null, Math.round(34 * s)));
    k.y0 = posicao(c, PH, k.blockH); return k;
  }
  function cenaCapa(c, t, a) {
    const PH = photo(c, t, a), x = SAFE.side, K2 = c._cm || (c._cm = comporCapa(c)), Lh = K2.Lh, Ls = K2.Ls;
    let y = K2.y0;
    if (c.tag) { const e = enter(t, 0.12); overline(c.tag, x, y + e.dy, a * e.a); y += 64; }
    { const e = enter(t, 0.22); drawText(Lh, x, y + e.dy, K.ink, K.accT, a * e.a); y += Lh.height + K2.gap; }
    if (Ls) { const e = enter(t, 0.36); drawText(Ls, x, y + e.dy, K.muted, K.ink, a * e.a); }
  }
  function cenaTexto(c, t, a) {
    const PH = photo(c, t, a), x = SAFE.side, K2 = c._cm || (c._cm = comporTexto(c)), Lh = K2.Lh, Lb = K2.Lb;
    let y = K2.y0; // sem foto: bloco no centro óptico da área segura
    if (c.tag) { const e = enter(t, 0.12); overline(c.tag, x, y + e.dy, a * e.a); y += 64; }
    { const e = enter(t, 0.22); drawText(Lh, x, y + e.dy, K.ink, K.accT, a * e.a); y += Lh.height + K2.gap; }
    if (Lb) { const e = enter(t, 0.36); drawText(Lb, x, y + e.dy, K.muted, K.ink, a * e.a); }
  }
  function cenaBarras(c, t, a) {
    const PH = photo(c, t, a), x = SAFE.side, mx = W - 2 * SAFE.side, bars = c.barras || [];
    const Lt = c._Lt || (c._Lt = fit(c.titulo || c.headline || '', { size: 72, weight: 560, emWeight: 560, lh: 1.1, track: -72 * 0.03, maxW: mx, balance: true }, 3));
    const Ln = c.nota ? (c._Ln || (c._Ln = fit(c.nota, { size: 32, weight: 400, emWeight: 560, lh: 1.45, track: 0, maxW: mx }, 4))) : null;
    const rowH = 132, blockH = (c.tag ? 64 : 0) + Lt.height + 56 + bars.length * rowH + (Ln ? 24 + Ln.height : 0);
    let y = PH ? blocoBase(c) - blockH : (SAFE.top + H - SAFE.bottom - blockH) / 2;
    if (c.tag) { const e = enter(t, 0.12); overline(c.tag, x, y + e.dy, a * e.a); y += 64; }
    { const e = enter(t, 0.22); drawText(Lt, x, y + e.dy, K.ink, K.accT, a * e.a); y += Lt.height + 56; }
    const max = Math.max(...bars.map((b) => Math.abs(+b.valor) || 0), 1e-9);
    bars.forEach((b, i) => {
      const at = 0.36 + i * 0.12, e = enter(t, at), g = easeOut(prog(t, at + 0.06, MV.slow / 1000)), hi = !!b.destaque;
      X.save(); X.globalAlpha *= a * e.a;
      X.font = SANS(hi ? 560 : 400, 34); X.letterSpacing = '0px'; X.fillStyle = hi ? K.ink : K.muted; X.fillText(String(b.rotulo || '').replace(/\*/g, ''), x, y + 34 + e.dy);
      const p = numParts(b.texto || String(b.valor)); const txt = p ? fmt(p, g) : String(b.texto || '');
      X.fillStyle = hi ? K.ink : K.muted; monoDraw(txt, x + mx, y + 38 + e.dy, 44, -44 * 0.04, 'right');
      const by = y + 62 + e.dy, bw = mx * (Math.abs(+b.valor) || 0) / max;
      X.fillStyle = K.raised; rr(x, by, mx, 16, 8); X.fill();
      if (bw * g > 1) { X.fillStyle = hi ? K.acc : K.strong; rr(x, by, Math.max(16, bw * g), 16, 8); X.fill(); }
      X.restore(); y += rowH;
    });
    if (Ln) { const e = enter(t, 0.36 + bars.length * 0.12 + 0.1); drawText(Ln, x, y + 24 + e.dy, K.muted, K.ink, a * e.a); }
  }
  function cenaNumero(c, t, a) {
    const PH = photo(c, t, a), x = SAFE.side, mx = W - 2 * SAFE.side;
    const Lb = c.texto ? (c._Lb || (c._Lb = fit(c.texto, { size: 40, weight: 400, emWeight: 560, lh: 1.42, track: 0, maxW: mx * 0.94 }, 5))) : null;
    let ns = 260; const raw = String(c.numero || '');
    while (ns > 120 && monoW(raw, ns, -ns * 0.06) + ns * 0.4 > mx) ns -= 10;
    const blockH = (c.tag ? 64 : 0) + ns * 0.78 + 48 + (Lb ? Lb.height : 0);
    let y = PH ? blocoBase(c) - blockH : (SAFE.top + H - SAFE.bottom - blockH) / 2;
    if (c.tag) { const e = enter(t, 0.12); overline(c.tag, x, y + e.dy, a * e.a); y += 64; }
    const e = enter(t, 0.22), g = easeOut(prog(t, 0.22, MV.slow / 1000)), p = numParts(raw), txt = p ? fmt(p, g) : raw;
    X.save(); X.globalAlpha *= a * e.a; X.font = MONO(500, ns); X.letterSpacing = (-ns * 0.06) + 'px'; X.fillStyle = K.ink; const base = y + ns * 0.74 + e.dy; monoDraw(txt, x, base, ns, -ns * 0.06);
    const wFinal = monoW(raw, ns, -ns * 0.06); const d = ns * 0.22, dp = easeOut(prog(t, 0.22 + MV.slow / 1000 * 0.7, MV.base / 1000));
    X.fillStyle = K.acc; X.beginPath(); X.arc(x + wFinal + d * 0.5 + 6, base - ns * 0.12 - d / 2, (d / 2) * dp, 0, Math.PI * 2); X.fill(); X.restore();
    y += ns * 0.78 + 48;
    if (Lb) { const e2 = enter(t, 0.42); drawText(Lb, x, y + e2.dy, K.ink, K.ink, a * e2.a); }
  }
  // momento de marca: o "v" é desenhado (300 ms) e o braço direito lança o ponto (180 ms) com leve assentamento
  function marca(t0, t, x, y, size, a) {
    const s = size / 200, pts = MARK.pts, segs = [], tot = [0];
    for (let i = 1; i < pts.length; i++) { const L = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); segs.push(L); tot.push(tot[tot.length - 1] + L); }
    const len = tot[tot.length - 1], pd = easeStd(prog(t, t0, MV.marca.desenhoV / 1000)) * len;
    X.save(); X.globalAlpha *= a; X.translate(x + MARK.tx * s, y + MARK.ty * s); X.scale(s, s);
    if (pd > 0) { X.strokeStyle = MARK.stroke; X.lineWidth = MARK.sw; X.lineCap = 'round'; X.lineJoin = 'round'; X.beginPath(); X.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) { if (pd >= tot[i]) X.lineTo(pts[i][0], pts[i][1]); else { const k = (pd - tot[i - 1]) / segs[i - 1]; X.lineTo(pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * k, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * k); break; } } X.stroke(); }
    const tl = t0 + MV.marca.desenhoV / 1000, pl = prog(t, tl, MV.marca.lancamentoPonto / 1000);
    if (pl > 0) {
      const end = pts[pts.length - 1], dir = [MARK.dot[0] - end[0], MARK.dot[1] - end[1]];
      const ps = prog(t, tl + MV.marca.lancamentoPonto / 1000, MV.marca.assentamento / 1000);
      const over = 0.07 * Math.sin(Math.PI * ps) ; const k = easeOut(pl) + (pl >= 1 ? over : 0);
      X.fillStyle = MARK.dotFill; X.beginPath(); X.arc(end[0] + dir[0] * k, end[1] + dir[1] * k, MARK.r * (0.55 + 0.45 * easeOut(pl)), 0, Math.PI * 2); X.fill();
    }
    X.restore();
  }
  function cenaFim(c, t, a) {
    const x = SAFE.side, mx = W - 2 * SAFE.side;
    const Lh = c.headline ? (c._Lh || (c._Lh = fit(c.headline, { size: 80, weight: 560, emWeight: 560, lh: 1.1, track: -80 * 0.03, maxW: mx, balance: true }, 4))) : null;
    const Lb = c.texto ? (c._Lb || (c._Lb = fit(c.texto, { size: 38, weight: 400, emWeight: 560, lh: 1.42, track: 0, maxW: mx * 0.94 }, 4))) : null;
    const mark = 300, fy = H - SAFE.bottom, footTop = fy - (c.fonte ? 150 : 90);
    const blockH = mark * 0.42 + 64 + (Lh ? Lh.height + 30 : 0) + (Lb ? Lb.height : 0);
    let y = Math.max(SAFE.top + 40, (SAFE.top + footTop - blockH) / 2);
    // a caixa do SVG é 200×200; o traço visível vai de ~29% a ~71% da altura e começa a ~28% da largura
    marca(0.15, t, x - mark * 0.2845, y - mark * 0.29, mark, a); y += mark * 0.42 + 64;
    if (Lh) { const e = enter(t, 0.55); drawText(Lh, x, y + e.dy, K.ink, K.accT, a * e.a); y += Lh.height + 30; }
    if (Lb) { const e = enter(t, 0.66); drawText(Lb, x, y + e.dy, K.muted, K.ink, a * e.a); }
    const e = enter(t, 0.78);
    X.save(); X.globalAlpha *= a * e.a;
    if (c.fonte) { X.font = MONO(400, 24); X.letterSpacing = '0px'; X.fillStyle = K.muted; X.fillText(String(c.fonte).slice(0, 70), x, fy - 92 + e.dy); }
    const wh = 54, ww = wh * WM.ratio; X.drawImage(WM.img, x, fy - wh + e.dy, ww, wh);
    X.font = SANS(400, 30); X.letterSpacing = '0px'; X.textAlign = 'right'; X.globalAlpha *= 0.75; X.fillStyle = K.ink; X.fillText(c.handle, x + mx, fy - 12 + e.dy); X.restore();
  }
  const DRAW = { capa: cenaCapa, texto: cenaTexto, barras: cenaBarras, numero: cenaNumero, fim: cenaFim };

  function frame(i) {
    const t = i / FPS, XF = MV.slow / 1000;
    X.setTransform(1, 0, 0, 1, 0, 0); X.globalAlpha = 1; X.filter = 'none'; X.fillStyle = K.bg; X.fillRect(0, 0, W, H);
    const k = CENAS.findIndex((c) => t >= c.ini && t < c.fim); const c = CENAS[k < 0 ? CENAS.length - 1 : k];
    const nx = CENAS[(k < 0 ? CENAS.length - 1 : k) + 1];
    // relógio de cada cena começa quando ela começa a entrar (início da transição), então nada "recomeça" no corte
    if (nx && t > c.fim - XF) { const p = easeStd(prog(t, c.fim - XF, XF)), po = easeStd(prog(t, c.fim - XF, XF * 0.6)); fundoTransicao(c, nx, p); DRAW[c.tipo](c, t - c.t0, 1 - po); DRAW[nx.tipo](nx, t - nx.t0, p); } // a cena que sai some mais rápido: os textos não se sobrepõem
    else { fundoDe(c, 1); DRAW[c.tipo](c, t - c.t0, 1); }
  }

  async function loadImg(src) { const im = new Image(); im.src = src; try { await im.decode(); return im; } catch (e) { return null; } } // decode(): bitmap pronto antes do 1º quadro
  async function svgImg(txt) { return loadImg('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(txt)); }

  window.MotorReels = {
    async preparar(spec) {
      AVISOS = [];
      const get = async (p) => { const r = await fetch('/marca/' + p); if (!r.ok) throw new Error('marca: falta ' + p); return r; };
      T = await (await get('tokens.json')).json(); MV = await (await get('movimento.json')).json();
      easeStd = bezier(...MV.easeStandard); easeOut = bezier(...MV.easeOut);
      K = { bg: tok('bg'), raised: tok('surface-raised'), strong: tok('border-strong'), ink: tok('ink'), muted: tok('ink-muted'), acc: tok('accent'), accT: tok('accent-text') };
      for (const [fam, file] of [['Geist', 'Geist-Variable.ttf'], ['Geist Mono', 'GeistMono-Variable.ttf']]) { const ff = new FontFace(fam, await (await get(file)).arrayBuffer(), { weight: '100 900' }); await ff.load(); document.fonts.add(ff); }
      // marca (traço e ponto): geometria lida do SVG oficial, nada redesenhado à mão
      const dm = new DOMParser().parseFromString(await (await get('vivio-med-mark-on-dark.svg')).text(), 'image/svg+xml');
      const pth = dm.querySelector('path'), cir = dm.querySelector('circle'), g = dm.querySelector('g');
      const tr = (g && g.getAttribute('transform') || '').match(/translate\(([-\d.]+)[ ,]+([-\d.]+)\)/) || [0, 0, 0];
      const nums = pth.getAttribute('d').match(/-?\d+(?:\.\d+)?/g).map(Number), pts = []; for (let i = 0; i < nums.length; i += 2) pts.push([nums[i], nums[i + 1]]);
      MARK = { pts, tx: +tr[1], ty: +tr[2], sw: +pth.getAttribute('stroke-width'), stroke: pth.getAttribute('stroke'), dot: [+cir.getAttribute('cx'), +cir.getAttribute('cy')], r: +cir.getAttribute('r'), dotFill: cir.getAttribute('fill') };
      const wsvg = await (await get('vivio-med-wordmark-on-dark.svg')).text(), vb = (wsvg.match(/viewBox="([^"]+)"/) || [])[1].split(/\s+/).map(Number);
      WM = { img: await svgImg(wsvg.replace('<svg ', `<svg width="${vb[2] * 4}" height="${vb[3] * 4}" `)), ratio: vb[2] / vb[3] };
      if (!WM.img) throw new Error('logotipo não carregou');
      await document.fonts.ready;
      C = document.getElementById('c'); C.width = W; C.height = H; X = C.getContext('2d', { alpha: false, willReadFrequently: true }); // canvas em CPU desde o 1º quadro: o Chrome não troca de GPU para CPU no meio do vídeo (quadros sempre iguais)
      // linha do tempo
      const handle = spec.handle || '@vivio.med';
      let t = 0; CENAS = (spec.cenas || []).map((c, i) => { const d = +c.duracao || ({ capa: 4, barras: 5, numero: 4, texto: 4.5, fim: 4 })[c.tipo]; const o = Object.assign({}, c, { i, dur: d, ini: t, fim: t + d, t0: i ? t - MV.slow / 1000 : 0, handle }); t += d; return o; });
      TOTAL = Math.round(t * FPS);
      FOTOS = await Promise.all(CENAS.map((c) => (c.foto ? loadImg('/foto/' + c.i) : null)));
      FUNDOS = await Promise.all(CENAS.map((c) => (c.fundo ? loadImg('/fundo/' + c.i) : null)));
      CENAS.forEach((c) => { if (c.fundo && !FUNDOS[c.i]) AVISOS.push('o fundo da cena ' + (c.i + 1) + ' não carregou (saiu liso)'); });
      CENAS.forEach((c) => { if (c.tipo === 'capa') c._cm = comporCapa(c); else if (c.tipo === 'texto') c._cm = comporTexto(c); });
      CENAS.forEach((c) => { if (c.foto && !FOTOS[c.i]) AVISOS.push('a foto da cena ' + (c.i + 1) + ' não carregou (saiu sem foto)'); });
      for (let i = 0; i < Math.min(TOTAL, 3); i++) frame(i); // aquece medidas e camadas
      return { quadros: TOTAL, fps: FPS, duracao: TOTAL / FPS, largura: W, altura: H, cenas: CENAS.map((c) => ({ tipo: c.tipo, ini: c.ini, fim: c.fim, bloco: c._cm ? { y0: Math.round(c._cm.y0), y1: Math.round(c._cm.y0 + c._cm.blockH), escala: +c._cm.s.toFixed(2) } : null })), avisos: AVISOS.slice() };
    },
    /** Desenha os quadros [i0, i0+n) e devolve JPEGs em base64. */
    lote(i0, n, q) { const out = []; for (let i = i0; i < Math.min(TOTAL, i0 + n); i++) { frame(i); out.push(C.toDataURL('image/jpeg', q).split(',')[1]); } return out; },
    /** Prévia pequena (JPEG base64) do quadro i, com largura w. */
    previa(i, w, q) { frame(i); const h = Math.round(w * H / W), c2 = document.createElement('canvas'); c2.width = w; c2.height = h; const x2 = c2.getContext('2d'); x2.imageSmoothingQuality = 'high'; x2.drawImage(C, 0, 0, w, h); return c2.toDataURL('image/jpeg', q).split(',')[1]; },
    /** Percentual de Lima (0–100) do quadro i (conferência da regra da marca: < 10%). */
    limaPct(i) { frame(i); return window.MotorLima.pct(X.getImageData(0, 0, W, H).data, 3); },
    avisos() { return AVISOS.slice(); },
  };
})();
