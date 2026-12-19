// Corporate Design „Lissi“ für Die Linke (lissi.die-linke.de)
// Farben, Schriften und Layout-Konstanten an einer Stelle.

export const W = 1080;
export const H = 1920;

// Farbwelt: Primärfarben + vier Farbpaare (heller/dunkler Ton)
export const COLORS = [
  { name: 'Weiß', hex: '#FFFFFF' },
  { name: 'Die Linke Rot', hex: '#FF0000' },
  { name: 'Schwarz', hex: '#000000' },
  { name: 'Dunkelrot', hex: '#6F003C' },
  { name: 'Dunkelgrün', hex: '#004B5B' },
  { name: 'Türkis', hex: '#00B19C' },
  { name: 'Violett', hex: '#8100A1' },
  { name: 'Rosa', hex: '#D675D8' },
  { name: 'Blau', hex: '#2E4FC4' },
  { name: 'Hellblau', hex: '#D4D4FF' },
];
export const PALETTE_HEX = new Set(COLORS.map((c) => c.hex));

export const PAIRS = [
  { name: 'Rot & Dunkelrot', a: '#FF0000', b: '#6F003C' },
  { name: 'Dunkelgrün & Türkis', a: '#004B5B', b: '#00B19C' },
  { name: 'Violett & Rosa', a: '#8100A1', b: '#D675D8' },
  { name: 'Blau & Hellblau', a: '#2E4FC4', b: '#D4D4FF' },
];

// Typografie: Work Sans für Überschriften, Inter für Mengensatz
export const FONTS = {
  ws900: { label: 'Work Sans Black (Headline)', family: '"Work Sans"', weight: 900, lh: 1.08 },
  ws300: { label: 'Work Sans Light (Kontrast/Unterzeile)', family: '"Work Sans"', weight: 300, lh: 1.15 },
  ws400: { label: 'Work Sans Regular (Unterzeile im Kasten)', family: '"Work Sans"', weight: 400, lh: 1.15 },
  in400: { label: 'Inter Regular (Infotext)', family: '"Inter"', weight: 400, lh: 1.3 },
  in500: { label: 'Inter Medium (Auszeichnung)', family: '"Inter"', weight: 500, lh: 1.3 },
  in700: { label: 'Inter Bold (Hervorhebung)', family: '"Inter"', weight: 700, lh: 1.3 },
};

export function fontString(key, size) {
  const f = FONTS[key];
  return `${f.weight} ${size}px ${f.family}`;
}

export async function loadFonts() {
  await Promise.all(Object.keys(FONTS).map((k) => document.fonts.load(fontString(k, 40), 'ÄÖÜäöüß Ag')));
}

// Raster: 8 Spalten mit Außenrand
export const MARGIN = 60;
export const COLS = 8;
export const COL_W = (W - 2 * MARGIN) / COLS;
export const GRID_X = Array.from({ length: COLS + 1 }, (_, i) => MARGIN + i * COL_W);

// Instagram-Story: oben (Profilzeile) und unten (Antwortfeld) wird überdeckt
export const SAFE_TOP = 250;
export const SAFE_BOTTOM = H - 280;

// Kontrast nach WCAG 2.x
function lum(hex) {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}
export function contrast(a, b) {
  const la = lum(a);
  const lb = lum(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
// 'ok' = für alle Größen, 'large' = nur große Schrift, 'no' = vermeiden
export function contrastLevel(text, bg) {
  const c = contrast(text, bg);
  if (c >= 4.5) return 'ok';
  if (c >= 3) return 'large';
  return 'no';
}
export function bestTextOn(bg) {
  return contrast('#FFFFFF', bg) >= contrast('#000000', bg) ? '#FFFFFF' : '#000000';
}
