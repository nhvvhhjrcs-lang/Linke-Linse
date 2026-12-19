// Zeichnet eine Story/einen Post auf ein Canvas.
// Vorschau und Export nutzen dieselbe Funktion – was man sieht, wird gespeichert.
// Reihenfolge: Bild → Einfärbung → Verläufe → Keil → Texte → Störer → Logo

import { W, FONTS, fontString } from './brand.js';

export const HANDLE = 44;
const KEIL_SLOPE = Math.tan((10 * Math.PI) / 180); // Neigung wie die Logo-Flagge
const STOERER_TILT = (-8 * Math.PI) / 180;

// ---------- Geometrie ----------

export function layoutText(ctx, t) {
  const f = FONTS[t.font];
  ctx.font = fontString(t.font, t.size);
  const lines = t.text.split('\n');
  const banner = !!t.banner;
  const lh = t.size * (banner ? Math.max(f.lh, 1.18) : f.lh);
  const padX = banner ? t.size * 0.28 : 0;
  const widths = lines.map((l) => ctx.measureText(l).width);
  const boxW = Math.max(...widths, t.size * 0.5) + 2 * padX;
  const boxH = lines.length * lh;
  const rows = lines.map((text, i) => {
    const rw = widths[i] + 2 * padX;
    let rx = t.x;
    if (t.align === 'center') rx = t.x + (boxW - rw) / 2;
    if (t.align === 'right') rx = t.x + boxW - rw;
    return { text, x: rx, y: t.y + i * lh, w: rw, h: lh, empty: text.trim() === '' };
  });
  return { x: t.x, y: t.y, w: boxW, h: boxH, rows, padX, lh };
}

export function logoRect(logo, img) {
  const w = (logo.widthPct / 100) * W;
  const ratio = img && img.naturalWidth ? img.naturalHeight / img.naturalWidth : 0.65;
  const h = w * ratio;
  // Schutzraum: Innenabstand der Flagge = Außenabstand (ca. 8 % der Logobreite)
  const pad = w * 0.08;
  return { x: logo.x, y: logo.y, w, h, zone: { x: logo.x - pad, y: logo.y - pad, w: w + 2 * pad, h: h + 2 * pad } };
}

export function keilPoints(k) {
  const rise = k.w * KEIL_SLOPE;
  if (k.dir === 'down') {
    return [[k.x, k.y], [k.x + k.w, k.y + rise], [k.x + k.w, k.y + rise + k.h], [k.x, k.y + k.h]];
  }
  return [[k.x, k.y + rise], [k.x + k.w, k.y], [k.x + k.w, k.y + k.h], [k.x, k.y + rise + k.h]];
}
export function keilBox(k) {
  return { x: k.x, y: k.y, w: k.w, h: k.h + k.w * KEIL_SLOPE };
}

export function layoutStoerer(ctx, s) {
  const f = FONTS[s.font];
  const lines = s.text.split('\n');
  ctx.font = fontString(s.font, 100);
  const maxW = Math.max(...lines.map((l) => ctx.measureText(l).width), 1);
  const lh = f.lh;
  // Schrift so groß wie möglich, aber innerhalb des Kreises
  const size = Math.max(10, Math.min((2 * s.r * 0.8 * 100) / maxW, (2 * s.r * 0.62) / (lines.length * lh)));
  return { lines, size, lh: size * lh, box: { x: s.cx - s.r, y: s.cy - s.r, w: 2 * s.r, h: 2 * s.r } };
}

// Bild füllt das Format („cover“), Zoom und Verschiebung werden begrenzt
export function imageTransform(img, view, fmt) {
  const iw = img.naturalWidth;
  const ih = img.naturalHeight;
  const s = Math.max(W / iw, fmt.H / ih) * view.zoom;
  const dw = iw * s;
  const dh = ih * s;
  const maxX = (dw - W) / 2;
  const maxY = (dh - fmt.H) / 2;
  view.offX = Math.max(-maxX, Math.min(maxX, view.offX));
  view.offY = Math.max(-maxY, Math.min(maxY, view.offY));
  return { dx: (W - dw) / 2 + view.offX, dy: (fmt.H - dh) / 2 + view.offY, dw, dh };
}

// Gesicht im Format (aus der normierten Box der Bildanalyse)
export function faceRect(page, fmt) {
  if (!page.image || !page.faceBox) return null;
  const t = imageTransform(page.image, page.view, fmt);
  const b = page.faceBox;
  return { x: t.dx + b.x * t.dw, y: t.dy + b.y * t.dh, w: b.w * t.dw, h: b.h * t.dh };
}

export function intersects(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

// ---------- Zeichnen ----------

function desaturated(page) {
  const img = page.image;
  if (page._desat && page._desatSrc === img.src) return page._desat;
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(img, 0, 0);
  const d = x.getImageData(0, 0, c.width, c.height);
  const p = d.data;
  for (let i = 0; i < p.length; i += 4) {
    const l = 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2];
    p[i] = l + 0.25 * (p[i] - l); // Sättigung 25 % (Lissi-Rezept)
    p[i + 1] = l + 0.25 * (p[i + 1] - l);
    p[i + 2] = l + 0.25 * (p[i + 2] - l);
  }
  x.putImageData(d, 0, 0);
  Object.defineProperty(page, '_desat', { value: c, writable: true, enumerable: false, configurable: true });
  Object.defineProperty(page, '_desatSrc', { value: img.src, writable: true, enumerable: false, configurable: true });
  return c;
}

function drawImage(ctx, page, fmt) {
  const t = imageTransform(page.image, page.view, fmt);
  ctx.drawImage(page.image, t.dx, t.dy, t.dw, t.dh);
  if (page.tint.on) {
    // Einfärben nach Lissi: entsättigtes Bild auf Farbfläche multiplizieren
    const layer = document.createElement('canvas');
    layer.width = W;
    layer.height = fmt.H;
    const l = layer.getContext('2d');
    l.fillStyle = page.tint.color;
    l.fillRect(0, 0, W, fmt.H);
    l.globalCompositeOperation = 'multiply';
    l.drawImage(desaturated(page), t.dx, t.dy, t.dw, t.dh);
    ctx.save();
    ctx.globalAlpha = page.tint.strength / 100;
    ctx.drawImage(layer, 0, 0);
    ctx.restore();
  }
}

function drawGradient(ctx, edge, g, fmt) {
  if (!g.on) return;
  const h = (g.height / 100) * fmt.H;
  const rgb = g.color === 'white' ? '255,255,255' : '0,0,0';
  const a = g.strength / 100;
  const y0 = edge === 'top' ? 0 : fmt.H;
  const y1 = edge === 'top' ? h : fmt.H - h;
  const grad = ctx.createLinearGradient(0, y0, 0, y1);
  grad.addColorStop(0, `rgba(${rgb},${a})`);
  grad.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, edge === 'top' ? 0 : fmt.H - h, W, h);
}

function drawKeil(ctx, k) {
  if (!k.on) return;
  const pts = keilPoints(k);
  ctx.beginPath();
  ctx.moveTo(...pts[0]);
  for (const p of pts.slice(1)) ctx.lineTo(...p);
  ctx.closePath();
  ctx.fillStyle = k.color;
  ctx.fill();
}

function drawText(ctx, t) {
  if (!t.text.trim()) return null;
  const L = layoutText(ctx, t);
  ctx.font = fontString(t.font, t.size);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  for (const r of L.rows) {
    if (r.empty) continue;
    if (t.banner) {
      ctx.fillStyle = t.banner;
      ctx.fillRect(r.x, r.y, r.w, r.h);
    }
    ctx.fillStyle = t.color;
    ctx.fillText(r.text, r.x + L.padX, r.y + r.h / 2 + t.size * 0.04);
  }
  return L;
}

function drawStoerer(ctx, s) {
  if (!s.on) return null;
  const L = layoutStoerer(ctx, s);
  ctx.save();
  ctx.translate(s.cx, s.cy);
  if (s.tilt) ctx.rotate(STOERER_TILT);
  ctx.beginPath();
  ctx.arc(0, 0, s.r, 0, Math.PI * 2);
  ctx.fillStyle = s.fill;
  ctx.fill();
  ctx.font = fontString(s.font, L.size);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = s.color;
  const top = -((L.lines.length - 1) * L.lh) / 2;
  L.lines.forEach((line, i) => ctx.fillText(line, 0, top + i * L.lh + L.size * 0.04));
  ctx.restore();
  return L;
}

// env: { fmt, logoImg, ui }
export function render(ctx, page, env) {
  const { fmt, logoImg, ui } = env;
  ctx.save();
  ctx.clearRect(0, 0, W, fmt.H);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, fmt.H);
  if (page.image) drawImage(ctx, page, fmt);
  drawGradient(ctx, 'top', page.grad.top, fmt);
  drawGradient(ctx, 'bottom', page.grad.bottom, fmt);
  drawKeil(ctx, page.keil);

  const boxes = {};
  for (const t of page.texts) {
    const L = drawText(ctx, t);
    if (L) boxes['text:' + t.id] = L;
  }
  const S = drawStoerer(ctx, page.stoerer);
  if (S) boxes.stoerer = S.box;
  if (page.keil.on) boxes.keil = keilBox(page.keil);

  const lr = logoRect(page.logo, logoImg);
  if (page.logo.on) {
    if (logoImg) ctx.drawImage(logoImg, lr.x, lr.y, lr.w, lr.h);
    boxes.logo = lr;
  }

  if (ui) drawUi(ctx, page, env, boxes, lr);
  ctx.restore();
  return { boxes, logo: lr };
}

function drawUi(ctx, page, env, boxes, lr) {
  const { fmt, ui } = env;
  ctx.save();
  if (fmt.id === 'story') {
    // Bereich, den Instagram überdeckt
    ctx.setLineDash([18, 14]);
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath();
    ctx.moveTo(0, fmt.safeTop);
    ctx.lineTo(W, fmt.safeTop);
    ctx.moveTo(0, fmt.safeBottom);
    ctx.lineTo(W, fmt.safeBottom);
    ctx.stroke();
  }

  if (ui.guides && ui.guides.length) {
    ctx.setLineDash([]);
    ctx.strokeStyle = '#00E0FF';
    ctx.lineWidth = 3;
    for (const gx of ui.guides) {
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, fmt.H);
      ctx.stroke();
    }
  }

  if (ui.logoOverlap && page.logo.on) {
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(255,0,0,0.25)';
    ctx.fillRect(lr.zone.x, lr.zone.y, lr.zone.w, lr.zone.h);
    ctx.strokeStyle = '#FF0000';
    ctx.lineWidth = 6;
    ctx.strokeRect(lr.zone.x, lr.zone.y, lr.zone.w, lr.zone.h);
  }

  if (ui.faceOverlap && ui.face) {
    ctx.setLineDash([10, 8]);
    ctx.strokeStyle = '#FFD400';
    ctx.lineWidth = 5;
    const f = ui.face;
    ctx.strokeRect(f.x, f.y, f.w, f.h);
  }

  const sel = ui.selected && boxes[ui.selected];
  if (sel) {
    ctx.setLineDash([12, 8]);
    ctx.strokeStyle = '#00E0FF';
    ctx.lineWidth = 4;
    ctx.strokeRect(sel.x - 8, sel.y - 8, sel.w + 16, sel.h + 16);
    ctx.setLineDash([]);
    ctx.fillStyle = '#00E0FF';
    ctx.fillRect(sel.x + sel.w + 8 - HANDLE / 2, sel.y + sel.h + 8 - HANDLE / 2, HANDLE, HANDLE);
  }
  ctx.restore();
}
