// Linke Linse – Bedienung: Video → Standbild → Gestalten → PNG
import {
  W, FORMATS, COLORS, PAIRS, FONTS, GRID_X, PALETTE_HEX, LOGOS, DEFAULT_LOGO,
  loadFonts, contrastLevel, bestTextOn, colorName,
} from './brand.js';
import { openVideo, extractFrames, scoreFrames, analyzeImage, judge, loadImage } from './frames.js';
import {
  render, layoutText, layoutStoerer, logoRect, keilBox, keilPoints, faceRect, intersects, HANDLE,
} from './render.js';
import { makeZip } from './zip.js';

const $ = (s) => document.querySelector(s);
const TOP_N = 6;
const SNAP = 16;
const LARGE_TEXT = 60;
const MAX_PAGES = 5;
const MOMENT_RANGE_S = 3; // Regler: ± 3 Sekunden um das gewählte Bild
const TPL_KEY = 'linkeLinse.templates.v1';
const DESIGN_KEYS = ['texts', 'logo', 'keil', 'stoerer', 'tint', 'grad'];

const TEXT_META = [
  { id: 'headline', label: 'Headline' },
  { id: 'subline', label: 'Unterzeile' },
  { id: 'info', label: 'Infotext' },
];
const ELEMENT_NAMES = { stoerer: 'Störer', keil: 'Keil', logo: 'Logo' };
const textName = (id) => TEXT_META.find((m) => m.id === id).label;

// ---------- Zustand ----------

const state = {
  session: null, // geöffnetes Video
  frames: [],
  ranked: [],
  anyFace: false,
  maxSharp: 1,
  format: 'story',
  pages: [],
  current: 0,
  pickMode: null, // null = neue Gestaltung, 'add' = weitere Story, 'replace' = Bild tauschen
};
const ui = { selected: 'text:headline', guides: [], logoOverlap: false, faceOverlap: false, face: null };
const logoImgs = new Map();

const canvas = $('#preview');
const ctx = canvas.getContext('2d');
const mctx = document.createElement('canvas').getContext('2d'); // nur zum Messen

const fmt = () => FORMATS[state.format];
const page = () => state.pages[state.current];
const clone = (o) => JSON.parse(JSON.stringify(o));
const textById = (p, id) => p.texts.find((t) => t.id === id);

function loadLogo(id) {
  if (logoImgs.has(id)) return Promise.resolve(logoImgs.get(id));
  const def = LOGOS.find((l) => l.id === id) || LOGOS[0];
  return loadImage(def.src).then((img) => {
    logoImgs.set(id, img);
    return img;
  });
}

// ---------- Layouts ----------

function placeLogo(logo, corner, f) {
  const r = logoRect(logo, logoImgs.get(logo.id));
  logo.x = corner.endsWith('left') ? GRID_X[0] : GRID_X[GRID_X.length - 1] - r.w;
  logo.y = corner.startsWith('top') ? f.safeTop : f.safeBottom - r.h;
}

function defaultDesign(f) {
  const d = {
    texts: [
      { id: 'headline', text: 'Hier steht\ndie Headline', font: 'ws900', size: 104, color: '#FFFFFF', banner: '#FF0000', align: 'left', x: GRID_X[0], y: f.safeTop + 40 },
      { id: 'subline', text: 'Kurz, laut, prägnant', font: 'ws400', size: 50, color: '#FFFFFF', banner: '#6F003C', align: 'left', x: GRID_X[0], y: 0 },
      { id: 'info', text: '', font: 'in500', size: 38, color: '#FFFFFF', banner: '', align: 'left', x: GRID_X[0], y: 0 },
    ],
    logo: { on: true, id: DEFAULT_LOGO, widthPct: 36, x: 0, y: 0 },
    keil: { on: false, color: '#6F003C', dir: 'up', x: -40, w: W + 80, h: 300, y: Math.round(f.H * 0.6) },
    stoerer: { on: false, text: 'Jetzt\nmitmachen!', font: 'ws900', fill: '#FFFFFF', color: '#FF0000', r: 170, cx: GRID_X[8] - 175, cy: Math.round(f.H * 0.5), tilt: true },
    tint: { on: false, color: '#6F003C', strength: 80 },
    grad: {
      top: { on: false, color: 'black', strength: 50, height: 33 },
      bottom: { on: false, color: 'black', strength: 50, height: 33 },
    },
  };
  const h = layoutText(mctx, d.texts[0]);
  d.texts[1].y = h.y + h.h;
  placeLogo(d.logo, 'bottom-right', f);
  const info = d.texts[2];
  info.y = d.logo.y - 40 - layoutText(mctx, { ...info, text: 'x\nx' }).h;
  return d;
}

// Mitgelieferte Vorlagen
const BUILTIN = {
  'Lissi-Standard': (f) => defaultDesign(f),
  Statement: (f) => {
    const d = defaultDesign(f);
    d.keil = { ...d.keil, on: true, color: '#FF0000', h: 560, y: Math.round(f.H * 0.5) };
    const rise = d.keil.w * Math.tan((10 * Math.PI) / 180);
    const [h, s, i] = d.texts;
    Object.assign(h, { text: '„Hier steht\ndas Zitat.“', size: 92, banner: '', color: '#FFFFFF', y: Math.round(d.keil.y + rise + 50) });
    Object.assign(s, { text: 'Name, Funktion', font: 'ws300', size: 48, banner: '', color: '#FFFFFF', y: h.y + layoutText(mctx, h).h + 12 });
    i.text = '';
    placeLogo(d.logo, 'top-left', f);
    return d;
  },
  Termin: (f) => {
    const d = defaultDesign(f);
    const [h, s, i] = d.texts;
    Object.assign(h, { text: 'Infoabend', size: 120 });
    s.text = 'Mi, 15. Januar · 19 Uhr';
    s.y = h.y + layoutText(mctx, h).h;
    Object.assign(i, { text: 'Ort: Rathaus Köpenick\nAlle sind willkommen!', size: 42 });
    d.grad.bottom.on = true;
    d.stoerer = { ...d.stoerer, on: true, text: 'Kommt\nvorbei!', cy: Math.round(s.y + 330) };
    return d;
  },
};

// Formatwechsel: Elemente in der oberen Hälfte behalten den Abstand zum oberen
// Rand, die in der unteren Hälfte den Abstand zum unteren Rand. So bleiben
// angedockte Texte (Headline + Unterzeile) zusammen.
function shiftDesignY(d, from, to) {
  if (from.id === to.id) return d;
  const shift = (top, height) => {
    const center = top + height / 2;
    return center < from.H / 2 ? top - from.safeTop + to.safeTop : top - from.safeBottom + to.safeBottom;
  };
  d.texts.forEach((t) => { t.y = Math.round(shift(t.y, layoutText(mctx, t).h)); });
  const lr = logoRect(d.logo, logoImgs.get(d.logo.id));
  d.logo.y = Math.round(shift(d.logo.y, lr.h));
  d.keil.y = Math.round(shift(d.keil.y, keilBox(d.keil).h));
  d.stoerer.cy = Math.round(shift(d.stoerer.cy - d.stoerer.r, 2 * d.stoerer.r) + d.stoerer.r);
  return d;
}

function designOf(p) {
  const d = {};
  for (const k of DESIGN_KEYS) d[k] = clone(p[k]);
  return d;
}

function makePage(frame, img, design, session) {
  const p = {
    time: frame.time,
    frame: frame.frame,
    anchor: frame.frame,
    image: img,
    faceBox: frame.faceBox || null,
    analysis: pickAnalysis(frame),
    view: { zoom: 1, offX: 0, offY: 0 },
    ...design,
  };
  Object.defineProperty(p, 'session', { value: session, writable: true, enumerable: false });
  return p;
}

function pickAnalysis(f) {
  const { face, eyesOk, mouthOk, sharpOk, brightOk } = f;
  return { face, eyesOk, mouthOk, sharpOk, brightOk };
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
  progress(0, 'Video wird gelesen …');
  try {
    const session = await openVideo(file, (p, t) => progress(p * 0.3, t));
    const frames = await extractFrames(session, (p, t) => progress(0.3 + p * 0.3, t));
    if (!frames.length) throw new Error('Keine Bilder im Video gefunden.');
    progress(0.6, 'Bilder werden bewertet …');
    const { ranked, anyFace, maxSharp } = await scoreFrames(frames, (p, t) => progress(0.6 + p * 0.4, t));
    Object.assign(state, { session, frames, ranked, anyFace, maxSharp });
    progress(1, `${frames.length} Standbilder bewertet${session.via === 'server' ? ' (Video wurde vom Server umgewandelt)' : ''}.`);
    // Mit bestehender Gestaltung: neues Bild ersetzt das Bild der aktuellen Story
    state.pickMode = state.pages.length ? 'replace' : null;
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

function badgesHtml(a, br = '<br>') {
  let html = badge(a.sharpOk, 'scharf', 'unscharf');
  if (!a.brightOk) html += badge(false, '', 'Belichtung');
  if (state.anyFace) {
    if (a.face) html += br + badge(a.eyesOk, 'Augen offen', 'Augen zu') + badge(a.mouthOk, 'Mund zu', 'Mund offen');
    else html += br + badge(false, '', 'kein Gesicht');
  }
  return html;
}

function frameButton(f, rank) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'frame';
  b.dataset.time = f.time.toFixed(2);
  const meta = `<span class="rank">#${rank}</span> · ${f.time.toFixed(1)} s<br>${badgesHtml(f)}`;
  b.innerHTML = `<img src="${f.dataUrl}" alt="Standbild bei ${f.time.toFixed(1)} Sekunden"><div class="meta">${meta}</div>`;
  b.addEventListener('click', () => onFramePicked(f));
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
  updatePickBanner();
  $('#step-frames').hidden = false;
  $('#step-frames').scrollIntoView({ behavior: 'smooth' });
}

function updatePickBanner() {
  const m = state.pickMode;
  $('#pick-mode').hidden = !m;
  if (m === 'add') $('#pick-mode-text').textContent = `Wähle das Bild für Story ${state.pages.length + 1}.`;
  if (m === 'replace') $('#pick-mode-text').textContent = `Wähle ein neues Bild für Story ${state.current + 1}.`;
}

$('#toggle-all').addEventListener('click', () => {
  const all = $('#all-frames');
  all.hidden = !all.hidden;
  $('#toggle-all').textContent = all.hidden ? 'Alle Bilder zeigen' : 'Weitere Bilder ausblenden';
});

$('#pick-cancel').addEventListener('click', () => {
  state.pickMode = null;
  updatePickBanner();
  if (state.pages.length) $('#step-editor').scrollIntoView({ behavior: 'smooth' });
});

async function onFramePicked(f) {
  const img = await loadImage(f.dataUrl);
  const p = page();
  if (state.pickMode === 'replace' && p) {
    Object.assign(p, {
      time: f.time, frame: f.frame, anchor: f.frame, image: img, faceBox: f.faceBox || null,
      analysis: pickAnalysis(f), view: { zoom: 1, offX: 0, offY: 0 },
    });
    p.session = state.session;
  } else if (state.pickMode === 'add' && p) {
    state.pages.push(makePage(f, img, designOf(p), state.session));
    state.current = state.pages.length - 1;
  } else {
    state.pages = [makePage(f, img, defaultDesign(fmt()), state.session)];
    state.current = 0;
  }
  state.pickMode = null;
  updatePickBanner();
  select('text:headline');
  $('#step-editor').hidden = false;
  refresh();
  $('#step-editor').scrollIntoView({ behavior: 'smooth' });
}

$('#back').addEventListener('click', () => {
  state.pickMode = 'replace';
  updatePickBanner();
  $('#step-frames').scrollIntoView({ behavior: 'smooth' });
});

// ---------- Storys (Seiten) und Format ----------

function renderPages() {
  const wrap = $('#pages');
  wrap.innerHTML = '';
  state.pages.forEach((p, i) => {
    const tab = document.createElement('div');
    tab.className = 'page-tab' + (i === state.current ? ' active' : '');
    tab.setAttribute('role', 'button');
    tab.tabIndex = 0;
    tab.dataset.index = i;
    tab.innerHTML = `<img src="${p.image.src}" alt=""><span>Story ${i + 1}</span>`;
    tab.addEventListener('click', () => {
      state.current = i;
      refresh();
    });
    if (state.pages.length > 1) {
      const x = document.createElement('button');
      x.type = 'button';
      x.className = 'x';
      x.title = `Story ${i + 1} entfernen`;
      x.textContent = '×';
      x.addEventListener('click', (e) => {
        e.stopPropagation();
        state.pages.splice(i, 1);
        state.current = Math.min(state.current, state.pages.length - 1);
        refresh();
      });
      tab.appendChild(x);
    }
    wrap.appendChild(tab);
  });
  if (state.pages.length < MAX_PAGES) {
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'add-page';
    add.id = 'add-page';
    add.textContent = '+ Weitere Story';
    add.title = 'Weitere Story aus einem anderen Bild – übernimmt die aktuelle Gestaltung';
    add.addEventListener('click', () => {
      state.pickMode = 'add';
      updatePickBanner();
      $('#step-frames').scrollIntoView({ behavior: 'smooth' });
    });
    wrap.appendChild(add);
  }
  $('#download-all').hidden = state.pages.length < 2;
  $('#download-all').textContent = `Alle ${state.pages.length} als ZIP`;
}

document.querySelectorAll('#formats button').forEach((b) => {
  b.addEventListener('click', () => setFormat(b.dataset.format));
});

function setFormat(id) {
  if (id === state.format) return;
  const from = fmt();
  state.format = id;
  const to = fmt();
  for (const p of state.pages) shiftDesignY(p, from, to);
  refresh();
}

// ---------- Moment: Bild für Bild ----------

let momentToken = 0;
async function setMoment(n) {
  const p = page();
  const s = p && p.session;
  if (!s) return;
  n = Math.max(0, Math.min(s.frameCount - 1, Math.round(n)));
  p.frame = n;
  p.time = s.timeOfFrame(n);
  syncMoment();
  const token = ++momentToken;
  const dataUrl = await s.grab(p.time);
  if (!dataUrl || token !== momentToken) return;
  const img = await loadImage(dataUrl);
  if (token !== momentToken) return;
  p.image = img;
  draw();
  renderPages();
  const a = await analyzeImage(img);
  if (token !== momentToken) return;
  judge(a, state.maxSharp, state.anyFace);
  p.faceBox = a.faceBox || null;
  p.analysis = pickAnalysis(a);
  syncMoment();
  draw();
}

function momentBounds(p) {
  const s = p.session;
  const span = Math.round(MOMENT_RANGE_S * s.fps);
  return [Math.max(0, p.anchor - span), Math.min(s.frameCount - 1, p.anchor + span)];
}

function syncMoment() {
  const p = page();
  const s = p.session;
  const slider = $('#moment');
  const [lo, hi] = momentBounds(p);
  slider.min = lo;
  slider.max = hi;
  slider.value = p.frame;
  $('#moment-out').textContent = `Bild ${p.frame + 1} · ${p.time.toFixed(2).replace('.', ',')} s (${Math.round(s.fps)} Bilder/s)`;
  $('#moment-badges').innerHTML = badgesHtml(p.analysis, ' ');
}

$('#moment').addEventListener('input', (e) => setMoment(+e.target.value));
document.querySelectorAll('.moment-buttons button').forEach((b) => {
  b.addEventListener('click', () => setMoment(page().frame + +b.dataset.step));
});

// ---------- Bedienelemente ----------

function colorOptions(select, withNone, noneLabel = 'kein Balken') {
  select.innerHTML = '';
  if (withNone) select.add(new Option(noneLabel, ''));
  for (const c of COLORS) select.add(new Option(c.name, c.hex));
}
function fontOptions(select) {
  select.innerHTML = '';
  for (const [k, f] of Object.entries(FONTS)) select.add(new Option(f.label, k));
}

// Wert nur übernehmen, wenn er zum CD gehört
function allowed(k, v) {
  if (k === 'color' || k === 'fill') return PALETTE_HEX.has(v);
  if (k === 'banner') return v === '' || PALETTE_HEX.has(v);
  if (k === 'font') return v in FONTS;
  return true;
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
    ta.placeholder = m.id === 'info' ? 'optional, z. B. Termin oder Link' : '';
    fontOptions(node.querySelector('[data-k=font]'));
    colorOptions(node.querySelector('[data-k=color]'), false);
    colorOptions(node.querySelector('[data-k=banner]'), true);

    ta.addEventListener('input', () => {
      textById(page(), m.id).text = ta.value;
      draw();
    });
    node.querySelectorAll('select, input[type=range]').forEach((el) => {
      el.addEventListener('input', () => {
        const t = textById(page(), m.id);
        const k = el.dataset.k;
        const v = el.type === 'range' ? +el.value : el.value;
        if (allowed(k, v)) t[k] = v;
        if (k === 'banner') fixContrast(t, 'color', t.banner);
        select('text:' + m.id);
        syncControls();
        draw();
      });
    });
    node.addEventListener('focusin', () => {
      select('text:' + m.id);
      draw();
    });
    wrap.appendChild(node);
    cards[m.id] = node;
  }
}

// Unlesbare Kombinationen aus Textfarbe und Fläche werden vermieden
function fixContrast(obj, key, bg) {
  if (bg && contrastLevel(obj[key], bg) === 'no') obj[key] = bestTextOn(bg);
}

function select(key) {
  ui.selected = key;
  for (const [cid, node] of Object.entries(cards)) node.classList.toggle('active', key === 'text:' + cid);
}

function buildPairs() {
  const wrap = $('#pairs');
  for (const pr of PAIRS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pair';
    b.title = pr.name;
    b.setAttribute('aria-label', `Farbpaar ${pr.name}`);
    b.innerHTML = `<span style="background:${pr.a}"></span><span style="background:${pr.b}"></span>`;
    b.addEventListener('click', () => {
      const p = page();
      const h = textById(p, 'headline');
      const s = textById(p, 'subline');
      h.banner = pr.a;
      h.color = bestTextOn(pr.a);
      s.banner = pr.b;
      s.color = bestTextOn(pr.b);
      p.keil.color = pr.b; // Keil im Komplementärton des Paars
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
        const g = page().grad[edge];
        const k = el.dataset.k;
        g[k] = el.type === 'checkbox' ? el.checked : el.type === 'range' ? +el.value : el.value;
        syncControls();
        draw();
      });
    });
  });
}

// Einfache Felder: Element-ID → [Objekt, Schlüssel, Typ]
function bindField(sel, getObj, key, kind = 'value', after = null) {
  $(sel).addEventListener('input', (e) => {
    const el = e.target;
    const v = kind === 'check' ? el.checked : kind === 'num' ? +el.value : el.value;
    if (!allowed(key, v)) return syncControls();
    getObj()[key] = v;
    if (after) after();
    syncControls();
    draw();
  });
}

function buildElementControls() {
  for (const s of ['#st-fill', '#st-color', '#keil-color', '#tint-color']) colorOptions($(s), false);
  fontOptions($('#st-font'));

  $('#zoom').addEventListener('input', (e) => { page().view.zoom = +e.target.value / 100; syncControls(); draw(); });
  bindField('#tint-on', () => page().tint, 'on', 'check');
  bindField('#tint-color', () => page().tint, 'color');
  bindField('#tint-strength', () => page().tint, 'strength', 'num');

  bindField('#st-on', () => page().stoerer, 'on', 'check', () => select('stoerer'));
  bindField('#st-text', () => page().stoerer, 'text', 'value', () => select('stoerer'));
  bindField('#st-font', () => page().stoerer, 'font');
  bindField('#st-r', () => page().stoerer, 'r', 'num', () => select('stoerer'));
  bindField('#st-fill', () => page().stoerer, 'fill', 'value', () => fixContrast(page().stoerer, 'color', page().stoerer.fill));
  bindField('#st-color', () => page().stoerer, 'color');
  bindField('#st-tilt', () => page().stoerer, 'tilt', 'check');

  bindField('#keil-on', () => page().keil, 'on', 'check', () => select('keil'));
  bindField('#keil-color', () => page().keil, 'color');
  bindField('#keil-dir', () => page().keil, 'dir');
  bindField('#keil-h', () => page().keil, 'h', 'num', () => select('keil'));

  bindField('#logo-on', () => page().logo, 'on', 'check', () => select('logo'));
  $('#logo-size').addEventListener('input', (e) => {
    const l = page().logo;
    const before = logoRect(l, logoImgs.get(l.id));
    l.widthPct = +e.target.value;
    keepLogoAnchor(l, before);
    select('logo');
    syncControls();
    draw();
  });
  document.querySelectorAll('[data-corner]').forEach((b) => {
    b.addEventListener('click', () => {
      placeLogo(page().logo, b.dataset.corner, fmt());
      page().logo.on = true;
      select('logo');
      syncControls();
      draw();
    });
  });
}

// Beim Größen-/Variantenwechsel bleibt die nächstgelegene Ecke stehen
function keepLogoAnchor(l, before) {
  const after = logoRect(l, logoImgs.get(l.id));
  if (before.x + before.w / 2 > W / 2) l.x = before.x + before.w - after.w;
  if (before.y + before.h / 2 > fmt().H / 2) l.y = before.y + before.h - after.h;
}

function buildLogoList() {
  const wrap = $('#logo-list');
  let group = null;
  for (const l of LOGOS) {
    if (l.group !== group) {
      group = l.group;
      const g = document.createElement('div');
      g.className = 'logo-group';
      g.textContent = group;
      wrap.appendChild(g);
    }
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'logo-opt';
    b.dataset.id = l.id;
    b.title = `${l.group}: ${l.label}`;
    b.innerHTML = `<img src="${l.src}" alt="" loading="lazy"><span>${l.label}</span>`;
    b.addEventListener('click', async () => {
      const lg = page().logo;
      const before = logoRect(lg, logoImgs.get(lg.id));
      await loadLogo(l.id);
      lg.id = l.id;
      lg.on = true;
      keepLogoAnchor(lg, before);
      select('logo');
      syncControls();
      draw();
    });
    wrap.appendChild(b);
  }
}

function syncControls() {
  const p = page();
  if (!p) return;
  for (const t of p.texts) {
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
      opt.textContent = colorName(opt.value) + (lvl === 'large' ? ' (nur große Schrift)' : '');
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
    const g = p.grad[box.dataset.edge];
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

  $('#zoom').value = Math.round(p.view.zoom * 100);
  $('#zoom-out').textContent = `${Math.round(p.view.zoom * 100)} %`;
  $('#tint-on').checked = p.tint.on;
  $('#tint-color').value = p.tint.color;
  $('#tint-strength').value = p.tint.strength;
  $('#tint-out').textContent = `${p.tint.strength} %`;
  $('#tint-color').disabled = $('#tint-strength').disabled = !p.tint.on;

  const st = p.stoerer;
  $('#st-on').checked = st.on;
  if ($('#st-text').value !== st.text) $('#st-text').value = st.text;
  $('#st-font').value = st.font;
  $('#st-r').value = st.r;
  $('#st-r-out').textContent = `${Math.round(st.r * 2)} px`;
  $('#st-fill').value = st.fill;
  for (const opt of $('#st-color').options) {
    const lvl = contrastLevel(opt.value, st.fill);
    opt.disabled = lvl === 'no';
    opt.textContent = colorName(opt.value) + (lvl === 'large' ? ' (nur große Schrift)' : '');
  }
  $('#st-color').value = st.color;
  $('#st-tilt').checked = st.tilt;
  const stLvl = contrastLevel(st.color, st.fill);
  const stSize = layoutStoerer(mctx, st).size;
  $('#st-hint').hidden = !(stLvl === 'large' && stSize < LARGE_TEXT);
  $('#st-hint').textContent = 'Kontrast reicht nur für große Schrift – Störer größer machen oder andere Farbe wählen.';

  const k = p.keil;
  $('#keil-on').checked = k.on;
  $('#keil-color').value = k.color;
  $('#keil-dir').value = k.dir;
  $('#keil-h').value = k.h;
  $('#keil-h-out').textContent = `${k.h} px`;

  $('#logo-on').checked = p.logo.on;
  $('#logo-size').value = p.logo.widthPct;
  $('#logo-size-out').textContent = `${p.logo.widthPct} %`;
  document.querySelectorAll('.logo-opt').forEach((b) => b.classList.toggle('active', b.dataset.id === p.logo.id));

  document.querySelectorAll('#formats button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.format === state.format)));
  if (p.session) syncMoment();
}

$('#reset').addEventListener('click', () => {
  Object.assign(page(), defaultDesign(fmt()));
  page().view = { zoom: 1, offX: 0, offY: 0 };
  select('text:headline');
  refresh();
});

// ---------- Vorlagen ----------

function ownTemplates() {
  try {
    return JSON.parse(localStorage.getItem(TPL_KEY)) || [];
  } catch {
    return [];
  }
}
function saveOwnTemplates(list) {
  localStorage.setItem(TPL_KEY, JSON.stringify(list));
}

function renderTemplateSelect() {
  const sel = $('#tpl-select');
  const prev = sel.value;
  sel.innerHTML = '';
  const g1 = document.createElement('optgroup');
  g1.label = 'Mitgeliefert';
  for (const name of Object.keys(BUILTIN)) g1.appendChild(new Option(name, 'builtin:' + name));
  sel.appendChild(g1);
  const own = ownTemplates();
  if (own.length) {
    const g2 = document.createElement('optgroup');
    g2.label = 'Eigene';
    for (const t of own) g2.appendChild(new Option(t.name, 'own:' + t.name));
    sel.appendChild(g2);
  }
  if ([...sel.options].some((o) => o.value === prev)) sel.value = prev;
  $('#tpl-delete').disabled = !sel.value.startsWith('own:');
}
$('#tpl-select').addEventListener('change', () => {
  $('#tpl-delete').disabled = !$('#tpl-select').value.startsWith('own:');
});

function tplMsg(text) {
  $('#tpl-msg').textContent = text;
}

async function applyTemplate(value) {
  let design;
  if (value.startsWith('builtin:')) {
    design = BUILTIN[value.slice(8)](fmt());
  } else {
    const t = ownTemplates().find((x) => 'own:' + x.name === value);
    if (!t) return;
    design = shiftDesignY(clone(t.design), FORMATS[t.format], fmt());
  }
  await loadLogo(design.logo.id);
  Object.assign(page(), design);
  select('text:headline');
  refresh();
  tplMsg(`Vorlage „${value.split(':').slice(1).join(':')}“ angewendet.`);
}
$('#tpl-apply').addEventListener('click', () => applyTemplate($('#tpl-select').value));

$('#tpl-save').addEventListener('click', () => {
  const name = $('#tpl-name').value.trim();
  if (!name) return tplMsg('Bitte einen Namen eingeben.');
  if (name in BUILTIN) return tplMsg('Dieser Name ist für eine mitgelieferte Vorlage reserviert.');
  const list = ownTemplates().filter((t) => t.name !== name);
  list.push({ name, format: state.format, design: designOf(page()) });
  saveOwnTemplates(list);
  renderTemplateSelect();
  $('#tpl-select').value = 'own:' + name;
  $('#tpl-delete').disabled = false;
  $('#tpl-name').value = '';
  tplMsg(`Vorlage „${name}“ gespeichert (in diesem Browser).`);
});

$('#tpl-delete').addEventListener('click', () => {
  const v = $('#tpl-select').value;
  if (!v.startsWith('own:')) return;
  saveOwnTemplates(ownTemplates().filter((t) => 'own:' + t.name !== v));
  renderTemplateSelect();
  tplMsg('Vorlage gelöscht.');
});

$('#tpl-export').addEventListener('click', () => {
  const own = ownTemplates();
  if (!own.length) return tplMsg('Noch keine eigenen Vorlagen gespeichert.');
  const blob = new Blob([JSON.stringify({ app: 'linke-linse', version: 1, templates: own }, null, 2)], { type: 'application/json' });
  downloadBlob(blob, 'linke-linse-vorlagen.json');
  tplMsg(`${own.length} Vorlage(n) exportiert – Datei an das Team weitergeben.`);
});

function validDesign(d) {
  return d && Array.isArray(d.texts) && DESIGN_KEYS.every((k) => k in d)
    && d.texts.every((t) => t.font in FONTS && PALETTE_HEX.has(t.color) && (t.banner === '' || PALETTE_HEX.has(t.banner)));
}

$('#tpl-import').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    const incoming = (data.templates || []).filter((t) => t && t.name && FORMATS[t.format] && validDesign(t.design));
    if (!incoming.length) throw new Error('keine gültigen Vorlagen');
    const names = new Set(incoming.map((t) => t.name));
    saveOwnTemplates([...ownTemplates().filter((t) => !names.has(t.name)), ...incoming]);
    renderTemplateSelect();
    tplMsg(`${incoming.length} Vorlage(n) importiert.`);
  } catch (err) {
    tplMsg(`Import fehlgeschlagen: ${err.message}`);
  }
});

// ---------- Zeichnen & Warnungen ----------

function pointInPoly(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function keilHitsRect(k, r) {
  const pts = keilPoints(k);
  for (let i = 0; i <= 4; i++) {
    for (let j = 0; j <= 4; j++) {
      if (pointInPoly(r.x + (r.w * i) / 4, r.y + (r.h * j) / 4, pts)) return true;
    }
  }
  return false;
}

function elementBoxes(p) {
  const list = [];
  for (const t of p.texts) {
    if (t.text.trim()) list.push({ key: 'text:' + t.id, name: textName(t.id), box: layoutText(mctx, t) });
  }
  if (p.stoerer.on) list.push({ key: 'stoerer', name: 'Störer', box: layoutStoerer(mctx, p.stoerer).box });
  return list;
}

function warningsFor(p) {
  const f = fmt();
  const w = [];
  const lr = logoRect(p.logo, logoImgs.get(p.logo.id));
  const face = faceRect(p, f);
  ui.logoOverlap = false;
  ui.faceOverlap = false;
  ui.face = face;
  for (const el of elementBoxes(p)) {
    const b = el.box;
    if (p.logo.on && intersects(b, lr.zone)) {
      ui.logoOverlap = true;
      w.push(`${el.name} liegt im Schutzraum des Logos. Das Logo darf nicht überdeckt werden.`);
    }
    if (face && intersects(b, face)) {
      ui.faceOverlap = true;
      w.push(`${el.name} überdeckt das Gesicht.`);
    }
    if (f.id === 'story' && (b.y < f.safeTop || b.y + b.h > f.safeBottom)) {
      w.push(`${el.name} ragt in den Bereich, den Instagram überdeckt.`);
    }
    if (b.x < 0 || b.y < 0 || b.x + b.w > W || b.y + b.h > f.H) w.push(`${el.name} ragt über den Bildrand hinaus.`);
  }
  if (p.keil.on && face && keilHitsRect(p.keil, face)) {
    ui.faceOverlap = true;
    w.push('Der Keil überdeckt das Gesicht. Lissi: Der Keil ist ein Hintergrundelement.');
  }
  if (p.logo.on && f.id === 'story' && (lr.y < f.safeTop - 1 || lr.y + lr.h > f.safeBottom + 1)) {
    w.push('Das Logo ragt in den Bereich, den Instagram überdeckt.');
  }
  if (p.logo.on && (lr.x < -1 || lr.y < -1 || lr.x + lr.w > W + 1 || lr.y + lr.h > f.H + 1)) w.push('Das Logo ragt über den Bildrand hinaus.');
  return w;
}

let lastLayout = { boxes: {}, logo: null };
function draw() {
  const p = page();
  if (!p) return;
  const f = fmt();
  if (canvas.height !== f.H) {
    canvas.height = f.H;
    canvas.style.aspectRatio = `${W} / ${f.H}`;
    canvas.style.setProperty('--ar', String(W / f.H));
  }
  const warnings = warningsFor(p);
  $('#warnings').innerHTML = warnings.map((w) => `<li>${w}</li>`).join('');
  $('#safe-hint').hidden = f.id !== 'story';
  lastLayout = render(ctx, p, { fmt: f, logoImg: logoImgs.get(p.logo.id), ui });
}

function refresh() {
  renderPages();
  syncControls();
  draw();
}

// ---------- Ziehen & Skalieren auf dem Canvas ----------

function toCanvas(e) {
  const r = canvas.getBoundingClientRect();
  return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * fmt().H };
}

function inBox(p, b, pad = 10) {
  return b && p.x >= b.x - pad && p.x <= b.x + b.w + pad && p.y >= b.y - pad && p.y <= b.y + b.h + pad;
}

function hitElement(pt) {
  const p = page();
  const B = lastLayout.boxes;
  if (p.logo.on && inBox(pt, B.logo, 0)) return 'logo';
  if (p.stoerer.on && B.stoerer) {
    const s = p.stoerer;
    if (Math.hypot(pt.x - s.cx, pt.y - s.cy) <= s.r + 10) return 'stoerer';
  }
  for (let i = p.texts.length - 1; i >= 0; i--) {
    const key = 'text:' + p.texts[i].id;
    if (inBox(pt, B[key])) return key;
  }
  if (p.keil.on && pointInPoly(pt.x, pt.y, keilPoints(p.keil))) return 'keil';
  return null;
}

function hitHandle(pt) {
  const b = lastLayout.boxes[ui.selected];
  if (!b) return false;
  return Math.abs(pt.x - (b.x + b.w + 8)) <= HANDLE && Math.abs(pt.y - (b.y + b.h + 8)) <= HANDLE;
}

// Einrasten am 8-Spalten-Raster und an der Mittelachse
function snapX(x, w) {
  const cands = [
    ...GRID_X.map((g) => ({ g, off: 0 })),
    ...GRID_X.map((g) => ({ g, off: w })),
    { g: W / 2, off: w / 2 },
  ];
  let best = null;
  for (const c of cands) {
    const d = Math.abs(x + c.off - c.g);
    if (d < SNAP && (!best || d < best.d)) best = { ...c, d };
  }
  return best ? { x: best.g - best.off, guide: best.g } : { x, guide: null };
}

function getPos(key) {
  const p = page();
  if (key.startsWith('text:')) {
    const t = textById(p, key.slice(5));
    return { x: t.x, y: t.y };
  }
  if (key === 'stoerer') return { x: p.stoerer.cx, y: p.stoerer.cy };
  if (key === 'logo') return { x: p.logo.x, y: p.logo.y };
  if (key === 'keil') return { x: p.keil.x, y: p.keil.y };
  return null;
}

function moveTo(key, x, y) {
  const p = page();
  ui.guides = [];
  if (key.startsWith('text:')) {
    const t = textById(p, key.slice(5));
    t.y = y;
    const s = snapX(x, layoutText(mctx, { ...t, x }).w);
    t.x = s.x;
    if (s.guide !== null) ui.guides = [s.guide];
  } else if (key === 'stoerer') {
    const st = p.stoerer;
    st.cy = y;
    const s = snapX(x - st.r, 2 * st.r);
    st.cx = s.x + st.r;
    if (s.guide !== null) ui.guides = [s.guide];
  } else if (key === 'logo') {
    const l = p.logo;
    l.y = y;
    const s = snapX(x, logoRect(l, logoImgs.get(l.id)).w);
    l.x = s.x;
    if (s.guide !== null) ui.guides = [s.guide];
  } else if (key === 'keil') {
    p.keil.x = x;
    p.keil.y = y;
  }
}

function startResize(key) {
  const p = page();
  if (key.startsWith('text:')) return { size: textById(p, key.slice(5)).size };
  if (key === 'stoerer') return { r: p.stoerer.r };
  if (key === 'logo') return { pct: p.logo.widthPct };
  if (key === 'keil') return { h: p.keil.h };
  return {};
}

function resize(key, start, dx, dy, w0) {
  const p = page();
  const factor = Math.max(0.1, (w0 + dx) / w0);
  if (key.startsWith('text:')) {
    textById(p, key.slice(5)).size = Math.round(Math.max(24, Math.min(260, start.size * factor)));
  } else if (key === 'stoerer') {
    p.stoerer.r = Math.round(Math.max(90, Math.min(360, start.r * factor)));
  } else if (key === 'logo') {
    p.logo.widthPct = Math.round(Math.max(20, Math.min(60, start.pct * factor)));
  } else if (key === 'keil') {
    p.keil.h = Math.round(Math.max(80, Math.min(900, start.h + dy)));
  }
}

let drag = null;

canvas.addEventListener('pointerdown', (e) => {
  if (!page()) return;
  const pt = toCanvas(e);
  canvas.setPointerCapture(e.pointerId);
  if (hitHandle(pt)) {
    const key = ui.selected;
    drag = { mode: 'resize', key, start: pt, from: startResize(key), w0: lastLayout.boxes[key].w };
  } else {
    const key = hitElement(pt);
    if (key) {
      select(key);
      const pos = getPos(key);
      drag = { mode: 'move', key, start: pt, x: pos.x, y: pos.y };
    } else {
      const v = page().view;
      drag = { mode: 'pan', start: pt, offX: v.offX, offY: v.offY };
    }
  }
  canvas.style.cursor = 'grabbing';
  draw();
});

canvas.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const pt = toCanvas(e);
  const dx = pt.x - drag.start.x;
  const dy = pt.y - drag.start.y;
  if (drag.mode === 'pan') {
    const v = page().view;
    v.offX = drag.offX + dx;
    v.offY = drag.offY + dy;
  } else if (drag.mode === 'move') {
    moveTo(drag.key, drag.x + dx, drag.y + dy);
  } else if (drag.mode === 'resize') {
    resize(drag.key, drag.from, dx, dy, drag.w0);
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

function exportCanvas(p) {
  const f = fmt();
  const out = document.createElement('canvas');
  out.width = W;
  out.height = f.H;
  render(out.getContext('2d'), p, { fmt: f, logoImg: logoImgs.get(p.logo.id), ui: null });
  return out;
}

function stamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
}

function downloadBlob(blob, name) {
  const a = document.createElement('a');
  a.download = name;
  a.href = URL.createObjectURL(blob);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

const toBlob = (c) => new Promise((res) => c.toBlob(res, 'image/png'));

$('#download').addEventListener('click', async () => {
  const blob = await toBlob(exportCanvas(page()));
  downloadBlob(blob, `${state.format}-${stamp()}-${state.current + 1}.png`);
});

$('#download-all').addEventListener('click', async () => {
  const s = stamp();
  const files = [];
  for (let i = 0; i < state.pages.length; i++) {
    const blob = await toBlob(exportCanvas(state.pages[i]));
    files.push({ name: `${state.format}-${s}-${i + 1}.png`, data: new Uint8Array(await blob.arrayBuffer()) });
  }
  downloadBlob(makeZip(files), `${state.format}s-${s}.zip`);
});

// ---------- Start ----------

async function init() {
  await loadFonts();
  await Promise.all(LOGOS.map((l) => loadLogo(l.id).catch(() => console.warn('Logo fehlt:', l.src))));
  buildTextCards();
  buildPairs();
  bindGradients();
  buildElementControls();
  buildLogoList();
  renderTemplateSelect();
}

const ready = init();

// Schnittstelle für automatische Tests
window.linkeLinse = {
  ready,
  state,
  ui,
  page,
  fmt,
  layout: () => lastLayout,
  layoutText: (t) => layoutText(mctx, t),
  exportPNG: (i = state.current) => exportCanvas(state.pages[i]).toDataURL('image/png'),
  palette: PALETTE_HEX,
  draw,
  refresh,
  syncControls,
};
