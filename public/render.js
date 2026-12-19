// Zeichnet die Story (1080 x 1920) auf ein Canvas.
// Vorschau und Export nutzen dieselbe Funktion – was man sieht, wird gespeichert.

import { W, H, FONTS, fontString, GRID_X, SAFE_TOP, SAFE_BOTTOM } from './brand.js';

// Geometrie eines Textfelds (Zeilen, Balken, Umrandung)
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
  const h = img ? w * (img.naturalHeight / img.naturalWidth) : w * 0.65;
  const x = logo.pos.endsWith('left') ? GRID_X[0] : GRID_X[GRID_X.length - 1] - w;
  const y = logo.pos.startsWith('top') ? SAFE_TOP : SAFE_BOTTOM - h;
  // Schutzraum: Innenabstand der Flagge = Außenabstand (ca. 8 % der Logobreite)
  const pad = w * 0.08;
  return { x, y, w, h, zone: { x: x - pad, y: y - pad, w: w + 2 * pad, h: h + 2 * pad } };
}

export function intersects(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function drawImageCover(ctx, img, view) {
  const iw = img.naturalWidth;
  const ih = img.naturalHeight;
  const base = Math.max(W / iw, H / ih);
  const s = base * view.zoom;
  const dw = iw * s;
  const dh = ih * s;
  // offX/offY: Verschiebung in Canvas-Pixeln, auf erlaubten Bereich begrenzt
  const maxX = (dw - W) / 2;
  const maxY = (dh - H) / 2;
  view.offX = Math.max(-maxX, Math.min(maxX, view.offX));
  view.offY = Math.max(-maxY, Math.min(maxY, view.offY));
  ctx.drawImage(img, (W - dw) / 2 + view.offX, (H - dh) / 2 + view.offY, dw, dh);
}

function drawGradient(ctx, edge, g) {
  if (!g.on) return;
  const h = (g.height / 100) * H;
  const rgb = g.color === 'white' ? '255,255,255' : '0,0,0';
  const a = g.strength / 100;
  const y0 = edge === 'top' ? 0 : H;
  const y1 = edge === 'top' ? h : H - h;
  const grad = ctx.createLinearGradient(0, y0, 0, y1);
  grad.addColorStop(0, `rgba(${rgb},${a})`);
  grad.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, edge === 'top' ? 0 : H - h, W, h);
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

// state: { image, view, texts, logo, logoImg, grad }, ui: { selected, guides, overlap }
export function render(ctx, state, ui = null) {
  ctx.save();
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  if (state.image) drawImageCover(ctx, state.image, state.view);
  drawGradient(ctx, 'top', state.grad.top);
  drawGradient(ctx, 'bottom', state.grad.bottom);

  const boxes = {};
  for (const t of state.texts) boxes[t.id] = drawText(ctx, t);

  const lr = logoRect(state.logo, state.logoImg);
  if (state.logoImg) ctx.drawImage(state.logoImg, lr.x, lr.y, lr.w, lr.h);

  if (ui) drawUi(ctx, state, ui, boxes, lr);
  ctx.restore();
  return { boxes, logo: lr };
}

function drawUi(ctx, state, ui, boxes, lr) {
  ctx.save();
  // Bereich, den Instagram überdeckt
  ctx.setLineDash([18, 14]);
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.beginPath();
  ctx.moveTo(0, SAFE_TOP);
  ctx.lineTo(W, SAFE_TOP);
  ctx.moveTo(0, SAFE_BOTTOM);
  ctx.lineTo(W, SAFE_BOTTOM);
  ctx.stroke();

  // Hilfslinien beim Einrasten
  if (ui.guides && ui.guides.length) {
    ctx.setLineDash([]);
    ctx.strokeStyle = '#00E0FF';
    ctx.lineWidth = 3;
    for (const gx of ui.guides) {
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, H);
      ctx.stroke();
    }
  }

  // Schutzraum des Logos rot, wenn Text hineinragt
  if (ui.overlap) {
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(255,0,0,0.25)';
    ctx.fillRect(lr.zone.x, lr.zone.y, lr.zone.w, lr.zone.h);
    ctx.strokeStyle = '#FF0000';
    ctx.lineWidth = 6;
    ctx.strokeRect(lr.zone.x, lr.zone.y, lr.zone.w, lr.zone.h);
  }

  // Auswahlrahmen + Griff zum Skalieren
  const sel = ui.selected && boxes[ui.selected];
  if (sel) {
    ctx.setLineDash([12, 8]);
    ctx.strokeStyle = '#00E0FF';
    ctx.lineWidth = 4;
    ctx.strokeRect(sel.x - 8, sel.y - 8, sel.w + 16, sel.h + 16);
    ctx.setLineDash([]);
    ctx.fillStyle = '#00E0FF';
    const hs = HANDLE;
    ctx.fillRect(sel.x + sel.w + 8 - hs / 2, sel.y + sel.h + 8 - hs / 2, hs, hs);
  }
  ctx.restore();
}

export const HANDLE = 44;
