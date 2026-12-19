// Linke Linse – Bedienung: Video → Standbild → Gestalten → PNG
import {
  W, H, COLORS, PAIRS, FONTS, GRID_X, SAFE_TOP, SAFE_BOTTOM, PALETTE_HEX,
  loadFonts, contrastLevel, bestTextOn,
} from './brand.js';
import { extractFrames, scoreFrames, loadImage } from './frames.js';
import { render, layoutText, logoRect, intersects, HANDLE } from './render.js';

const $ = (s) => document.querySelector(s);
const TOP_N = 6;
const SNAP = 16;
const LARGE_TEXT = 60;

// ---------- Zustand ----------

const TEXT_META = [
  { id: 'headline', label: 'Headline', placeholder: 'Hier steht\ndie Headline' },
  { id: 'subline', label: 'Unterzeile', placeholder: 'Kurz, laut, prägnant' },
  { id: 'info', label: 'Infotext', placeholder: '' },
];

function defaultStyles() {
  return {
    headline: { font: 'ws900', size: 104, color: '#FFFFFF', banner: '#FF0000', align: 'left', x: GRID_X[0], y: SAFE_TOP + 40 },
    subline: { font: 'ws400', size: 50, color: '#FFFFFF', banner: '#6F003C', align: 'left', x: GRID_X[0], y: 0 },
    info: { font: 'in500', size: 38, color: '#FFFFFF', banner: '', align: 'left', x: GRID_X[0], y: 0 },
  };
}

const state = {
  frames: [],
  ranked: [],
  image: null,
  view: { zoom: 1, offX: 0, offY: 0 },
  texts: TEXT_META.map((m) => ({ id: m.id, text: m.placeholder })),
  logo: { pos: 'bottom-right', widthPct: 36 },
  logoImg: null,
  grad: {
    top: { on: false, color: 'black', strength: 50, height: 33 },
    bottom: { on: false, color: 'black', strength: 50, height: 33 },
  },
};
const ui = { selected: 'headline', guides: [], overlap: false };

const canvas = $('#preview');
const ctx = canvas.getContext('2d');

function textById(id) {
  return state.texts.find((t) => t.id === id);
}

function applyDefaults() {
  const d = defaultStyles();
  for (const t of state.texts) Object.assign(t, d[t.id]);
  state.view = { zoom: 1, offX: 0, offY: 0 };
  state.logo = { pos: 'bottom-right', widthPct: 36 };
  state.grad.top = { on: false, color: 'black', strength: 50, height: 33 };
  state.grad.bottom = { on: false, color: 'black', strength: 50, height: 33 };
  // Unterzeile dockt unter der Headline an, Infotext steht unten (leise Elemente von unten)
  const h = layoutText(ctx, textById('headline'));
  textById('subline').y = h.y + h.h;
  const info = textById('info');
  const lr = logoRect(state.logo, state.logoImg);
  info.y = lr.y - 40 - layoutText(ctx, { ...info, text: info.text || 'x' }).h;
}

// ---------- Schritt 1: Video ----------

const dropzone = $('#dropzone');
const input = $('#video-input');

dropzone.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropzone.classList.add('over');
});
dropzone.addEventListener('dragleave', () => dropzone.classList.remove('over'));
dropzone.addEventListener('drop', (e) => {
  e.preventDefault();
  dropzone.classList.remove('over');
  if (e.dataTransfer.files[0]) handleVideo(e.dataTransfer.files[0]);
});
input.addEventListener('change', () => {
  if (input.files[0]) handleVideo(input.files[0]);
});

function progress(p, text) {
  $('#progress').hidden = false;
  $('#progress-fill').style.width = `${Math.round(p * 100)}%`;
  $('#progress-text').textContent = text;
}

async function handleVideo(file) {
  $('#video-error').hidden = true;
  $('#step-frames').hidden = true;
  $('#step-editor').hidden = true;
  progress(0, 'Video wird gelesen …');
  try {
    const { frames, via } = await extractFrames(file, (p, t) => progress(p * 0.5, t));
    state.frames = frames;
    state.via = via;
    progress(0.5, 'Bilder werden bewertet …');
    const { ranked, anyFace } = await scoreFrames(frames, (p, t) => progress(0.5 + p * 0.5, t));
    state.ranked = ranked;
    state.anyFace = anyFace;
    progress(1, `${frames.length} Standbilder bewertet${via === 'server' ? ' (über den Server)' : ''}.`);
    showFrames();
  } catch (err) {
    console.error(err);
    $('#video-error').textContent = `Das Video konnte nicht verarbeitet werden: ${err.message}`;
    $('#video-error').hidden = false;
  }
  input.value = '';
}

// ---------- Schritt 2: Standbilder ----------

function badge(ok, yes, no) {
  return `<span class="badge ${ok ? 'ok' : 'bad'}">${ok ? '✓' : '✗'} ${ok ? yes : no}</span>`;
}

function frameButton(f, rank) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'frame';
  b.dataset.time = f.time.toFixed(2);
  let meta = `<span class="rank">#${rank}</span> · ${f.time.toFixed(1)} s<br>`;
  meta += badge(f.sharpOk, 'scharf', 'unscharf');
  if (!f.brightOk) meta += badge(false, '', 'Belichtung');
  if (state.anyFace) {
    if (f.face) meta += '<br>' + badge(f.eyesOk, 'Augen offen', 'Augen zu') + badge(f.mouthOk, 'Mund zu', 'Mund offen');
    else meta += '<br>' + badge(false, '', 'kein Gesicht');
  }
  b.innerHTML = `<img src="${f.dataUrl}" alt="Standbild bei ${f.time.toFixed(1)} Sekunden"><div class="meta">${meta}</div>`;
  b.addEventListener('click', () => selectFrame(f));
  return b;
}

function showFrames() {
  const top = $('#top-frames');
  const all = $('#all-frames');
  top.innerHTML = '';
  all.innerHTML = '';
  state.ranked.slice(0, TOP_N).forEach((f, i) => top.appendChild(frameButton(f, i + 1)));
  state.ranked.slice(TOP_N).forEach((f, i) => all.appendChild(frameButton(f, i + 1 + TOP_N)));
  $('#toggle-all').hidden = state.ranked.length <= TOP_N;
  $('#step-frames').hidden = false;
  $('#step-frames').scrollIntoView({ behavior: 'smooth' });
}

$('#toggle-all').addEventListener('click', () => {
  const all = $('#all-frames');
  all.hidden = !all.hidden;
  $('#toggle-all').textContent = all.hidden ? 'Alle Bilder zeigen' : 'Weitere Bilder ausblenden';
});

async function selectFrame(f) {
  state.image = await loadImage(f.dataUrl);
  state.selectedTime = f.time;
  state.view = { zoom: 1, offX: 0, offY: 0 };
  syncControls();
  $('#step-editor').hidden = false;
  draw();
  $('#step-editor').scrollIntoView({ behavior: 'smooth' });
}

$('#back').addEventListener('click', () => $('#step-frames').scrollIntoView({ behavior: 'smooth' }));

// ---------- Schritt 3: Gestalten ----------

function colorOptions(select, withNone) {
  select.innerHTML = '';
  if (withNone) select.add(new Option('kein Balken', ''));
  for (const c of COLORS) select.add(new Option(c.name, c.hex));
}

const cards = {};
function buildTextCards() {
  const tpl = $('#text-card-tpl');
  const wrap = $('#text-cards');
  for (const m of TEXT_META) {
    const node = tpl.content.firstElementChild.cloneNode(true);
    node.dataset.id = m.id;
    node.querySelector('legend').textContent = m.label;
    const ta = node.querySelector('textarea');
    ta.placeholder = m.placeholder ? m.placeholder.replace('\n', ' ') : 'optional, z. B. Termin oder Link';
    const fontSel = node.querySelector('[data-k=font]');
    for (const [k, f] of Object.entries(FONTS)) fontSel.add(new Option(f.label, k));
    colorOptions(node.querySelector('[data-k=color]'), false);
    colorOptions(node.querySelector('[data-k=banner]'), true);

    ta.addEventListener('input', () => {
      textById(m.id).text = ta.value;
      draw();
    });
    node.querySelectorAll('select, input[type=range]').forEach((el) => {
      el.addEventListener('input', () => {
        const t = textById(m.id);
        const k = el.dataset.k;
        const v = el.type === 'range' ? +el.value : el.value;
        // Nur Lissi-Farben und -Schriften zulassen
        const allowed = k === 'color' ? PALETTE_HEX.has(v)
          : k === 'banner' ? v === '' || PALETTE_HEX.has(v)
            : k === 'font' ? v in FONTS : true;
        if (allowed) t[k] = v;
        if (k === 'banner') fixContrast(t);
        selectText(m.id);
        syncControls();
        draw();
      });
    });
    node.addEventListener('focusin', () => {
      selectText(m.id);
      draw();
    });
    wrap.appendChild(node);
    cards[m.id] = node;
  }
}

// Unlesbare Kombinationen aus Textfarbe und Balken werden vermieden
function fixContrast(t) {
  if (t.banner && contrastLevel(t.color, t.banner) === 'no') t.color = bestTextOn(t.banner);
}

function selectText(id) {
  ui.selected = id;
  for (const [cid, node] of Object.entries(cards)) node.classList.toggle('active', cid === id);
}

function buildPairs() {
  const wrap = $('#pairs');
  for (const p of PAIRS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pair';
    b.title = p.name;
    b.setAttribute('aria-label', `Farbpaar ${p.name}`);
    b.innerHTML = `<span style="background:${p.a}"></span><span style="background:${p.b}"></span>`;
    b.addEventListener('click', () => {
      const h = textById('headline');
      const s = textById('subline');
      h.banner = p.a;
      h.color = bestTextOn(p.a);
      s.banner = p.b;
      s.color = bestTextOn(p.b);
      syncControls();
      draw();
    });
    wrap.appendChild(b);
  }
}

function bindGradients() {
  document.querySelectorAll('.grad').forEach((box) => {
    const edge = box.dataset.edge;
    box.querySelectorAll('[data-k]').forEach((el) => {
      el.addEventListener('input', () => {
        const g = state.grad[edge];
        const k = el.dataset.k;
        g[k] = el.type === 'checkbox' ? el.checked : el.type === 'range' ? +el.value : el.value;
        syncControls();
        draw();
      });
    });
  });
}

$('#logo-pos').addEventListener('input', (e) => {
  state.logo.pos = e.target.value;
  draw();
});
$('#logo-size').addEventListener('input', (e) => {
  state.logo.widthPct = +e.target.value;
  syncControls();
  draw();
});
$('#zoom').addEventListener('input', (e) => {
  state.view.zoom = +e.target.value / 100;
  syncControls();
  draw();
});
$('#reset').addEventListener('click', () => {
  applyDefaults();
  syncControls();
  draw();
});

function syncControls() {
  for (const t of state.texts) {
    const node = cards[t.id];
    const ta = node.querySelector('textarea');
    if (ta.value !== t.text) ta.value = t.text;
    node.querySelector('[data-k=font]').value = t.font;
    node.querySelector('[data-k=align]').value = t.align;
    node.querySelector('[data-k=banner]').value = t.banner;
    const colorSel = node.querySelector('[data-k=color]');
    for (const opt of colorSel.options) {
      const lvl = t.banner ? contrastLevel(opt.value, t.banner) : 'ok';
      opt.disabled = lvl === 'no';
      opt.textContent = COLORS.find((c) => c.hex === opt.value).name + (lvl === 'large' ? ' (nur große Schrift)' : '');
    }
    colorSel.value = t.color;
    const size = node.querySelector('[data-k=size]');
    size.value = t.size;
    size.previousElementSibling.textContent = `${Math.round(t.size)} px`;
    const hint = node.querySelector('.contrast-hint');
    const lvl = t.banner ? contrastLevel(t.color, t.banner) : 'ok';
    // Ab ca. 60 px auf der Story gilt Schrift als „groß“ (am Handy ≈ 20 pt)
    hint.hidden = !(lvl === 'large' && t.size < LARGE_TEXT);
    hint.textContent = 'Dieser Kontrast reicht nur für große Schrift (WCAG). Text größer machen oder Weiß/Schwarz wählen.';
  }
  document.querySelectorAll('.grad').forEach((box) => {
    const g = state.grad[box.dataset.edge];
    box.querySelector('[data-k=on]').checked = g.on;
    box.querySelector('[data-k=color]').value = g.color;
    const s = box.querySelector('[data-k=strength]');
    s.value = g.strength;
    s.previousElementSibling.textContent = `${g.strength} %`;
    const h = box.querySelector('[data-k=height]');
    h.value = g.height;
    h.previousElementSibling.textContent = `${g.height} %`;
    box.querySelectorAll('.row [data-k]').forEach((el) => { el.disabled = !g.on; });
  });
  $('#logo-pos').value = state.logo.pos;
  $('#logo-size').value = state.logo.widthPct;
  $('#logo-size-out').textContent = `${state.logo.widthPct} %`;
  $('#zoom').value = Math.round(state.view.zoom * 100);
  $('#zoom-out').textContent = `${Math.round(state.view.zoom * 100)} %`;
}

let lastLayout = { boxes: {}, logo: null };
function draw() {
  // Warnungen: Schutzraum des Logos, von Instagram überdeckter Bereich
  const lr = logoRect(state.logo, state.logoImg);
  const warnings = [];
  ui.overlap = false;
  for (const t of state.texts) {
    if (!t.text.trim()) continue;
    const b = layoutText(ctx, t);
    const name = TEXT_META.find((m) => m.id === t.id).label;
    if (intersects(b, lr.zone)) {
      ui.overlap = true;
      warnings.push(`${name} liegt im Schutzraum des Logos. Das Logo darf nicht überdeckt werden.`);
    }
    if (b.y < SAFE_TOP || b.y + b.h > SAFE_BOTTOM) {
      warnings.push(`${name} ragt in den Bereich, den Instagram überdeckt.`);
    }
    if (b.x < 0 || b.y < 0 || b.x + b.w > W || b.y + b.h > H) {
      warnings.push(`${name} ragt über den Bildrand hinaus.`);
    }
  }
  $('#warnings').innerHTML = warnings.map((w) => `<li>${w}</li>`).join('');
  lastLayout = render(ctx, state, ui);
}

// ---------- Ziehen & Skalieren auf dem Canvas ----------

function toCanvas(e) {
  const r = canvas.getBoundingClientRect();
  return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
}

let drag = null;

function hitText(p) {
  for (let i = state.texts.length - 1; i >= 0; i--) {
    const t = state.texts[i];
    const b = lastLayout.boxes[t.id];
    if (b && p.x >= b.x - 10 && p.x <= b.x + b.w + 10 && p.y >= b.y - 10 && p.y <= b.y + b.h + 10) return t;
  }
  return null;
}

function hitHandle(p) {
  const b = lastLayout.boxes[ui.selected];
  if (!b) return false;
  const hx = b.x + b.w + 8;
  const hy = b.y + b.h + 8;
  return Math.abs(p.x - hx) <= HANDLE && Math.abs(p.y - hy) <= HANDLE;
}

canvas.addEventListener('pointerdown', (e) => {
  if (!state.image) return;
  const p = toCanvas(e);
  canvas.setPointerCapture(e.pointerId);
  if (hitHandle(p)) {
    const t = textById(ui.selected);
    drag = { mode: 'resize', t, start: p, size: t.size, w: lastLayout.boxes[t.id].w };
  } else {
    const t = hitText(p);
    if (t) {
      selectText(t.id);
      drag = { mode: 'move', t, start: p, x: t.x, y: t.y };
    } else {
      drag = { mode: 'pan', start: p, offX: state.view.offX, offY: state.view.offY };
    }
  }
  canvas.style.cursor = 'grabbing';
  draw();
});

canvas.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const p = toCanvas(e);
  const dx = p.x - drag.start.x;
  const dy = p.y - drag.start.y;
  if (drag.mode === 'pan') {
    state.view.offX = drag.offX + dx;
    state.view.offY = drag.offY + dy;
    ui.guides = [];
  } else if (drag.mode === 'move') {
    const t = drag.t;
    t.x = drag.x + dx;
    t.y = drag.y + dy;
    // Einrasten am 8-Spalten-Raster und an der Mittelachse
    const b = layoutText(ctx, t);
    ui.guides = [];
    const cands = [
      ...GRID_X.map((g) => ({ g, off: 0 })),
      ...GRID_X.map((g) => ({ g, off: b.w })),
      { g: W / 2, off: b.w / 2 },
    ];
    let best = null;
    for (const c of cands) {
      const d = Math.abs(t.x + c.off - c.g);
      if (d < SNAP && (!best || d < best.d)) best = { ...c, d };
    }
    if (best) {
      t.x = best.g - best.off;
      ui.guides = [best.g];
    }
  } else if (drag.mode === 'resize') {
    const t = drag.t;
    const factor = Math.max(0.1, (drag.w + dx) / drag.w);
    t.size = Math.round(Math.max(24, Math.min(260, drag.size * factor)));
    syncControls();
  }
  draw();
});

function endDrag() {
  drag = null;
  ui.guides = [];
  canvas.style.cursor = 'grab';
  draw();
}
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);

// ---------- Export ----------

function exportCanvas() {
  const out = document.createElement('canvas');
  out.width = W;
  out.height = H;
  render(out.getContext('2d'), state, null);
  return out;
}

$('#download').addEventListener('click', () => {
  exportCanvas().toBlob((blob) => {
    const a = document.createElement('a');
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    a.download = `story-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.png`;
    a.href = URL.createObjectURL(blob);
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }, 'image/png');
});

// ---------- Start ----------

async function init() {
  await loadFonts();
  try {
    state.logoImg = await loadImage('assets/logo-fraktion.png');
  } catch {
    console.warn('Logo konnte nicht geladen werden.');
  }
  buildTextCards();
  buildPairs();
  bindGradients();
  applyDefaults();
  selectText('headline');
  syncControls();
}

const ready = init();

// Schnittstelle für automatische Tests
window.linkeLinse = {
  ready,
  state,
  ui,
  layout: () => lastLayout,
  layoutText: (t) => layoutText(ctx, t),
  exportPNG: () => exportCanvas().toDataURL('image/png'),
  palette: PALETTE_HEX,
  draw,
  syncControls,
};
