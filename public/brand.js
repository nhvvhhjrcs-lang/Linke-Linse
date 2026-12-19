// Corporate Design „Lissi“ für Die Linke (lissi.die-linke.de)
// Farben, Schriften, Formate, Logos und Layout-Konstanten an einer Stelle.

export const W = 1080;

// Formate: Story 9:16 und Feed 4:5. Bei der Story überdeckt Instagram
// oben die Profilzeile und unten das Antwortfeld.
export const FORMATS = {
  story: { id: 'story', label: 'Story 9:16', W, H: 1920, safeTop: 250, safeBottom: 1920 - 280 },
  feed: { id: 'feed', label: 'Feed 4:5', W, H: 1350, safeTop: 60, safeBottom: 1350 - 60 },
};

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
export const colorName = (hex) => (COLORS.find((c) => c.hex === hex) || { name: hex }).name;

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

// Logos: Standard-Version (weiße Schrift auf roter Flagge) wann immer möglich.
// Invertierte Versionen (weiße Flagge) laut Lissi nur auf Rot oder dunklem Grund.
const L = 'assets/logos/';
export const LOGOS = [
  { id: 'fraktion-standard-dunkelgruen', group: 'Fraktion BVV Treptow-Köpenick', label: 'Standard, Kasten Dunkelgrün', src: L + 'fraktion-standard-dunkelgruen.png' },
  { id: 'fraktion-standard-dunkelrot', group: 'Fraktion BVV Treptow-Köpenick', label: 'Standard, Kasten Dunkelrot', src: L + 'fraktion-standard-dunkelrot.png' },
  { id: 'fraktion-standard-weiss-dunkelgruen', group: 'Fraktion BVV Treptow-Köpenick', label: 'Standard, Kasten Weiß (Dunkelgrün)', src: L + 'fraktion-standard-weiss-dunkelgruen.png' },
  { id: 'fraktion-standard-weiss-dunkelrot', group: 'Fraktion BVV Treptow-Köpenick', label: 'Standard, Kasten Weiß (Dunkelrot)', src: L + 'fraktion-standard-weiss-dunkelrot.png' },
  { id: 'fraktion-standard-rot', group: 'Fraktion BVV Treptow-Köpenick', label: 'Standard, Zusatz rot (für helle Flächen)', src: L + 'fraktion-standard-rot.png' },
  { id: 'fraktion-invertiert-dunkelgruen', group: 'Fraktion BVV Treptow-Köpenick', label: 'Invertiert, Kasten Dunkelgrün', src: L + 'fraktion-invertiert-dunkelgruen.png' },
  { id: 'fraktion-invertiert-dunkelrot', group: 'Fraktion BVV Treptow-Köpenick', label: 'Invertiert, Kasten Dunkelrot', src: L + 'fraktion-invertiert-dunkelrot.png' },
  { id: 'fraktion-invertiert-weiss', group: 'Fraktion BVV Treptow-Köpenick', label: 'Invertiert, Zusatz weiß (für Rot/dunkle Flächen)', src: L + 'fraktion-invertiert-weiss.png' },
  { id: 'fraktion-schwarz', group: 'Fraktion BVV Treptow-Köpenick', label: 'Schwarz-Weiß (Sonderfall)', src: L + 'fraktion-schwarz.png' },
  { id: 'eda-standard-dunkelrot', group: 'Eda Terkan (MdA)', label: 'Standard, Kasten Dunkelrot', src: L + 'eda-terkan-standard-dunkelrot.png' },
  { id: 'eda-standard-weiss-dunkelrot', group: 'Eda Terkan (MdA)', label: 'Standard, Kasten Weiß (Dunkelrot)', src: L + 'eda-terkan-standard-weiss-dunkelrot.png' },
  { id: 'eda-standard-rot', group: 'Eda Terkan (MdA)', label: 'Standard, Zusatz rot (für helle Flächen)', src: L + 'eda-terkan-standard-rot.png' },
  { id: 'eda-invertiert-weiss', group: 'Eda Terkan (MdA)', label: 'Invertiert, Zusatz weiß (für Rot/dunkle Flächen)', src: L + 'eda-terkan-invertiert-weiss.png' },
  { id: 'partei-standard', group: 'Partei Die Linke', label: 'Standard', src: L + 'partei-standard.svg' },
  { id: 'partei-invertiert', group: 'Partei Die Linke', label: 'Invertiert (nur auf Rot)', src: L + 'partei-invertiert.svg' },
];
export const DEFAULT_LOGO = 'fraktion-standard-dunkelgruen';

// Raster: 8 Spalten mit Außenrand
export const MARGIN = 60;
export const COLS = 8;
export const COL_W = (W - 2 * MARGIN) / COLS;
export const GRID_X = Array.from({ length: COLS + 1 }, (_, i) => MARGIN + i * COL_W);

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
