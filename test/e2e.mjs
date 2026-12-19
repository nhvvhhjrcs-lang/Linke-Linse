// Automatischer Ende-zu-Ende-Test für Linke Linse.
// Startet den Server, öffnet die App in Chromium (Playwright) und prüft den
// ganzen Ablauf: Video → Standbilder → Bewertung → Gestalten → PNG/ZIP.
//
// Aufruf:  npm test
// Testvideos: test/fixtures/test.mp4 (läuft im Browser) und optional
// test/fixtures/test.mov (iPhone-HEVC, läuft über den Server-Umweg).
// Andere Pfade: TEST_VIDEOS="a.mp4,b.mov" npm test

import { createRequire } from 'module';
import { spawn, execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'test', 'output');
fs.mkdirSync(outDir, { recursive: true });

const videos = (process.env.TEST_VIDEOS
  ? process.env.TEST_VIDEOS.split(',')
  : ['test/fixtures/test.mov', 'test/fixtures/test.mp4'])
  .map((v) => path.resolve(root, v))
  .filter((v) => fs.existsSync(v));

if (!videos.length) {
  console.error('Kein Testvideo gefunden. Lege eins unter test/fixtures/test.mp4 ab.');
  process.exit(2);
}

const PORT = 6000 + Math.floor(Math.random() * 1000);
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}
const section = (t) => console.log(`\n— ${t} —`);

function probe(file, entries) {
  return execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', entries, '-of', 'csv=p=0', file]).toString().trim().replace(/,$/, '');
}

const server = spawn('node', ['server.js'], { cwd: root, env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
const base = `http://localhost:${PORT}/`;

async function waitForServer() {
  for (let i = 0; i < 50; i++) {
    try {
      const r = await fetch(base + 'healthz');
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Server startet nicht');
}

// ---------- Hilfsfunktionen im Browser ----------

const PAGE_HELPERS = () => {
  const LL = window.linkeLinse;
  window.__px = (dataUrl) => new Promise((res) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const x = c.getContext('2d');
      x.drawImage(img, 0, 0);
      res({ w: c.width, h: c.height, data: x.getImageData(0, 0, c.width, c.height).data });
    };
    img.src = dataUrl;
  });
  // Anteil der Pixel, die sich zwischen zwei Exporten in einem Rechteck unterscheiden
  window.__diff = async (a, b, r) => {
    const A = await window.__px(a);
    const B = await window.__px(b);
    let n = 0;
    let d = 0;
    const x0 = Math.max(0, Math.floor(r.x));
    const y0 = Math.max(0, Math.floor(r.y));
    const x1 = Math.min(A.w, Math.ceil(r.x + r.w));
    const y1 = Math.min(A.h, Math.ceil(r.y + r.h));
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const i = (y * A.w + x) * 4;
        const delta = Math.abs(A.data[i] - B.data[i]) + Math.abs(A.data[i + 1] - B.data[i + 1]) + Math.abs(A.data[i + 2] - B.data[i + 2]);
        if (delta > 30) d++;
        n++;
      }
    }
    return n ? d / n : 0;
  };
  window.__lum = async (dataUrl, y0, y1) => {
    const A = await window.__px(dataUrl);
    let s = 0;
    let n = 0;
    for (let y = y0; y < y1; y++) {
      for (let x = 0; x < A.w; x += 3) {
        const i = (y * A.w + x) * 4;
        s += 0.299 * A.data[i] + 0.587 * A.data[i + 1] + 0.114 * A.data[i + 2];
        n++;
      }
    }
    return s / n;
  };
  // mittlere Sättigung in einem Bereich
  window.__sat = async (dataUrl, r) => {
    const A = await window.__px(dataUrl);
    let s = 0;
    let n = 0;
    for (let y = r.y; y < r.y + r.h; y += 2) {
      for (let x = r.x; x < r.x + r.w; x += 2) {
        const i = (y * A.w + x) * 4;
        const mx = Math.max(A.data[i], A.data[i + 1], A.data[i + 2]);
        const mn = Math.min(A.data[i], A.data[i + 1], A.data[i + 2]);
        s += mx ? (mx - mn) / mx : 0;
        n++;
      }
    }
    return s / n;
  };
  // Export, bei dem ein Element vorübergehend ausgeblendet ist
  window.__exportWithout = (what) => {
    const p = LL.page();
    let restore;
    if (what.startsWith('text:')) {
      const t = p.texts.find((x) => x.id === what.slice(5));
      const keep = t.text;
      t.text = '';
      restore = () => { t.text = keep; };
    } else {
      const keep = p[what].on;
      p[what].on = false;
      restore = () => { p[what].on = keep; };
    }
    const png = LL.exportPNG();
    restore();
    LL.draw();
    return png;
  };
  window.__box = (key) => {
    const b = LL.layout().boxes[key];
    return b ? { x: b.x, y: b.y, w: b.w, h: b.h } : null;
  };
};

async function canvasToScreen(page, cx, cy) {
  const r = await page.locator('#preview').boundingBox();
  const H = await page.evaluate(() => window.linkeLinse.fmt().H);
  return { x: r.x + (cx / 1080) * r.width, y: r.y + (cy / H) * r.height };
}

async function dragCanvas(page, from, to) {
  const a = await canvasToScreen(page, from.x, from.y);
  const b = await canvasToScreen(page, to.x, to.y);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 5 });
  await page.mouse.move(b.x, b.y, { steps: 5 });
  await page.mouse.up();
}

const open = (page, id) => page.evaluate((id) => { document.getElementById(id).open = true; }, id);
const P = (page) => page.evaluate(() => JSON.parse(JSON.stringify(window.linkeLinse.page())));
const exportPng = (page) => page.evaluate(() => window.linkeLinse.exportPNG());
const save = (png, name) => fs.writeFileSync(path.join(outDir, name), Buffer.from(png.split(',')[1], 'base64'));

function zipEntries(file) {
  const buf = fs.readFileSync(file);
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buf.readUInt16LE(end + 10);
  const names = [];
  let off = buf.readUInt32LE(end + 16);
  for (let i = 0; i < count; i++) {
    const nlen = buf.readUInt16LE(off + 28);
    const local = buf.readUInt32LE(off + 42);
    const size = buf.readUInt32LE(off + 20);
    const lnlen = buf.readUInt16LE(local + 26);
    const data = buf.subarray(local + 30 + lnlen, local + 30 + lnlen + size);
    names.push({ name: buf.toString('utf8', off + 46, off + 46 + nlen), png: data.subarray(0, 8).toString('hex') === '89504e470d0a1a0a', w: data.readUInt32BE(16), h: data.readUInt32BE(20) });
    off += 46 + nlen;
  }
  return names;
}

// ---------- Test ----------

async function main() {
  await waitForServer();
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1400, height: 1100 }, acceptDownloads: true });
  const page = await context.newPage();
  page.on('pageerror', (e) => check(`Kein JavaScript-Fehler (${e.message})`, false));
  await page.goto(base);
  await page.evaluate(() => window.linkeLinse.ready);
  await page.evaluate(PAGE_HELPERS);

  // Teil 1: Standbilder und Bewertung für jedes Testvideo
  for (const video of videos) {
    const name = path.basename(video);
    section(`Video ${name}`);
    await page.setInputFiles('#video-input', video);
    await page.waitForFunction(() => !document.querySelector('#step-frames').hidden || !document.querySelector('#video-error').hidden, null, { timeout: 600000 });
    const err = await page.textContent('#video-error');
    check(`${name}: Video wird verarbeitet`, await page.isHidden('#video-error'), err);

    const info = await page.evaluate(() => {
      const s = window.linkeLinse.state;
      return {
        via: s.session.via,
        fps: s.session.fps,
        count: s.frames.length,
        ranked: s.ranked.map((f) => ({ t: +f.time.toFixed(1), ok: f.ok, face: f.face, eyesOk: f.eyesOk, mouthOk: f.mouthOk, sharpOk: f.sharpOk })),
      };
    });
    const duration = parseFloat(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', video]).toString());
    const [n, d] = probe(video, 'stream=avg_frame_rate').split('/').map(parseFloat);
    const realFps = d ? n / d : n;
    const expected = Math.max(1, Math.min(60, Math.floor(duration)));
    check(`${name}: ca. 1 Standbild pro Sekunde (${expected} erwartet)`, info.count === expected, `${info.count} geholt, Weg: ${info.via}`);
    check(`${name}: Bildrate erkannt`, Math.abs(info.fps - Math.min(60, realFps)) < 1.5, `${info.fps.toFixed(1)} (Video: ${realFps.toFixed(1)})`);
    const top = info.ranked.slice(0, 6);
    check(`${name}: Top 6 alle scharf`, top.every((f) => f.sharpOk));
    if (info.ranked.some((f) => f.face)) {
      check(`${name}: Top 6 – Augen offen`, top.every((f) => f.face && f.eyesOk));
      check(`${name}: Top 6 – Mund zu`, top.every((f) => f.face && f.mouthOk));
      const rejected = info.ranked.filter((f) => !f.ok).map((f) => `${f.t}s`).join(', ');
      console.log(`      aussortiert (nach hinten): ${rejected || 'keine'}`);
    }
    const shown = await page.locator('#top-frames .frame').count();
    check(`${name}: 6 Vorschläge angezeigt`, shown === Math.min(6, info.count), `${shown}`);
  }

  // Teil 2: Gestalten (mit dem zuletzt geladenen Video)
  section('Gestalten: Grundlagen');
  await page.click('#top-frames .frame');
  await page.waitForSelector('#step-editor:not([hidden])');
  await page.locator('#preview').scrollIntoViewIfNeeded();

  let png = await exportPng(page);
  const dims = await page.evaluate(async (d) => { const p = await window.__px(d); return [p.w, p.h]; }, png);
  check('Story-PNG ist 1080 × 1920', dims[0] === 1080 && dims[1] === 1920, dims.join(' × '));
  save(png, '1-standard.png');

  await page.fill('#text-cards [data-id=headline] textarea', 'Mieten runter!\nJetzt.');
  await page.fill('#text-cards [data-id=subline] textarea', 'BVV Treptow-Köpenick');
  for (const id of ['headline', 'subline']) {
    const r = await page.evaluate(async (id) => {
      const key = 'text:' + id;
      return window.__diff(window.linkeLinse.exportPNG(), window.__exportWithout(key), window.__box(key));
    }, id);
    check(`${id === 'headline' ? 'Headline' : 'Unterzeile'} steht im Bild`, r > 0.3, `${Math.round(r * 100)} % der Pixel im Textfeld`);
  }
  check('Standard-Layout ohne Warnungen', (await page.locator('#warnings li').count()) === 0, (await page.locator('#warnings li').allTextContents()).join(' | '));

  // Moment: Bild für Bild
  section('Moment: Bild für Bild');
  const m0 = await page.evaluate(() => ({ f: window.linkeLinse.page().frame, src: window.linkeLinse.page().image.src }));
  await page.click('.moment-buttons [data-step="1"]');
  await page.waitForFunction((src) => window.linkeLinse.page().image.src !== src, m0.src, { timeout: 15000 }).catch(() => {});
  const m1 = await page.evaluate(() => ({ f: window.linkeLinse.page().frame, src: window.linkeLinse.page().image.src, t: window.linkeLinse.page().time }));
  check('„1 Bild vor“ springt genau ein Bild weiter', m1.f === m0.f + 1, `Bild ${m0.f + 1} → ${m1.f + 1}`);
  check('Vorschau zeigt das neue Bild', m1.src !== m0.src);
  await page.click('.moment-buttons [data-step="-10"]');
  await page.waitForFunction((f) => window.linkeLinse.page().frame === f, m1.f - 10, { timeout: 15000 }).catch(() => {});
  check('„10 Bilder zurück“ springt zehn Bilder zurück', (await page.evaluate(() => window.linkeLinse.page().frame)) === m1.f - 10);
  const sliderOk = await page.evaluate(() => {
    const s = document.getElementById('moment');
    return +s.value === window.linkeLinse.page().frame && +s.max - +s.min > 30;
  });
  check('Regler steht auf dem aktuellen Bild und deckt mehrere Sekunden ab', sliderOk);
  await page.waitForFunction(() => document.getElementById('moment-badges').textContent.includes('scharf'), null, { timeout: 15000 }).catch(() => {});
  check('Ampel (scharf/Augen/Mund) wird für das neue Bild angezeigt', (await page.textContent('#moment-badges')).includes('scharf'), await page.textContent('#moment-badges'));

  // Verschieben/Skalieren von Text
  section('Text verschieben und skalieren');
  const before = await page.evaluate(() => window.__box('text:headline'));
  const start = { x: before.x + before.w / 2, y: before.y + before.h / 2 };
  await dragCanvas(page, start, { x: start.x + 23, y: start.y + 500 });
  const after = await page.evaluate(() => window.__box('text:headline'));
  check('Headline lässt sich verschieben', Math.abs(after.y - before.y - 500) < 25, `y ${Math.round(before.y)} → ${Math.round(after.y)}`);
  const snapped = await page.evaluate(() => {
    const GRID = [60, 180, 300, 420, 540, 660, 780, 900, 1020];
    const b = window.__box('text:headline');
    return GRID.some((g) => Math.abs(b.x - g) < 0.5 || Math.abs(b.x + b.w - g) < 0.5) || Math.abs(b.x + b.w / 2 - 540) < 0.5;
  });
  check('Headline rastet am Raster oder an der Mittelachse ein', snapped);
  png = await exportPng(page);
  const moved = await page.evaluate(async ({ png, before }) => {
    const without = window.__exportWithout('text:headline');
    return { now: await window.__diff(png, without, window.__box('text:headline')), old: await window.__diff(png, without, before) };
  }, { png, before });
  check('PNG zeigt Headline an der neuen Stelle', moved.now > 0.3 && moved.old < 0.05, `neu ${Math.round(moved.now * 100)} %, alt ${Math.round(moved.old * 100)} %`);
  const s0 = (await P(page)).texts[0].size;
  const b2 = await page.evaluate(() => window.__box('text:headline'));
  await dragCanvas(page, { x: b2.x + b2.w + 8, y: b2.y + b2.h + 8 }, { x: b2.x + b2.w + 8 - 120, y: b2.y + b2.h + 8 });
  const s1 = (await P(page)).texts[0].size;
  check('Headline lässt sich am Griff verkleinern', s1 < s0 - 10, `${s0} → ${s1} px`);
  check('Größenregler zeigt neue Größe', +(await page.inputValue('#text-cards [data-id=headline] [data-k=size]')) === s1);

  // CD-Regeln
  section('Farben und Schriften im CD');
  const palette = await page.evaluate(() => [...window.linkeLinse.palette]);
  const allColorOpts = await page.$$eval('#text-cards select[data-k=color] option, #text-cards select[data-k=banner] option, #st-fill option, #st-color option, #keil-color option, #tint-color option', (os) => os.map((o) => o.value));
  check('Überall nur Lissi-Farben auswählbar', allColorOpts.every((v) => v === '' || palette.includes(v)), `${new Set(allColorOpts).size - 1} Farben`);
  await page.evaluate(() => {
    const s = document.querySelector('#text-cards [data-id=headline] [data-k=color]');
    s.value = '#123456';
    s.dispatchEvent(new Event('input'));
  });
  check('Fremdfarbe lässt sich nicht setzen', palette.includes((await P(page)).texts[0].color));
  const fontOpts = await page.$$eval('#text-cards [data-id=headline] [data-k=font] option, #st-font option', (os) => os.map((o) => o.textContent));
  check('Nur Work Sans und Inter als Schriften', fontOpts.every((f) => /^(Work Sans|Inter) /.test(f)));
  await page.selectOption('#text-cards [data-id=headline] [data-k=banner]', '#D4D4FF');
  const disabledWhite = await page.$eval('#text-cards [data-id=headline] [data-k=color] option[value="#FFFFFF"]', (o) => o.disabled);
  check('Weiß auf Hellblau ist ausgegraut und wird ersetzt', disabledWhite && (await P(page)).texts[0].color === '#000000');
  await page.click('.pair[title="Dunkelgrün & Türkis"]');
  const pg = await P(page);
  check('Farbpaar-Knopf setzt beide Balken', pg.texts[0].banner === '#004B5B' && pg.texts[1].banner === '#00B19C');

  // Störer
  section('Störer');
  await open(page, 'sec-stoerer');
  await page.check('#st-on');
  await page.fill('#st-text', 'Jetzt\nmitmachen!');
  let sb = await page.evaluate(() => window.__box('stoerer'));
  const stIn = await page.evaluate(async () => window.__diff(window.linkeLinse.exportPNG(), window.__exportWithout('stoerer'), window.__box('stoerer')));
  check('Störer erscheint im Bild', stIn > 0.5, `${Math.round(stIn * 100)} % der Fläche`);
  const st0 = (await P(page)).stoerer;
  await dragCanvas(page, { x: st0.cx, y: st0.cy }, { x: st0.cx - 300, y: st0.cy + 200 });
  const st1 = (await P(page)).stoerer;
  check('Störer lässt sich verschieben', Math.abs(st1.cy - st0.cy - 200) < 20 && st1.cx < st0.cx - 250, `(${Math.round(st0.cx)}, ${Math.round(st0.cy)}) → (${Math.round(st1.cx)}, ${Math.round(st1.cy)})`);
  sb = await page.evaluate(() => window.__box('stoerer'));
  await dragCanvas(page, { x: sb.x + sb.w + 8, y: sb.y + sb.h + 8 }, { x: sb.x + sb.w + 108, y: sb.y + sb.h + 8 });
  const st2 = (await P(page)).stoerer;
  check('Störer lässt sich am Griff vergrößern', st2.r > st1.r + 20, `Radius ${st1.r} → ${st2.r}`);
  await page.selectOption('#st-font', 'in700');
  await page.selectOption('#st-fill', '#FF0000');
  const st3 = (await P(page)).stoerer;
  check('Störer: Schrift und Farbe wählbar, Text bleibt lesbar', st3.font === 'in700' && st3.fill === '#FF0000' && st3.color !== '#FF0000', `Text ${st3.color} auf ${st3.fill}`);

  // Keil
  section('Keil');
  await open(page, 'sec-keil');
  await page.check('#keil-on');
  const kIn = await page.evaluate(async () => {
    const k = window.linkeLinse.page().keil;
    const box = { x: 0, y: k.y + 260, w: 1080, h: Math.max(10, k.h - 260) };
    return window.__diff(window.linkeLinse.exportPNG(), window.__exportWithout('keil'), box);
  });
  check('Keil erscheint im Bild', kIn > 0.5, `${Math.round(kIn * 100)} % im Keilband`);
  const k0 = (await P(page)).keil;
  await page.evaluate(() => { const p = window.linkeLinse.page(); p.stoerer.on = false; p.texts.forEach((t) => { t.x = 2000; }); window.linkeLinse.draw(); });
  await dragCanvas(page, { x: 540, y: k0.y + 150 + 95 }, { x: 540, y: k0.y + 150 + 95 - 300 });
  const k1 = (await P(page)).keil;
  check('Keil lässt sich verschieben', Math.abs(k1.y - (k0.y - 300)) < 20, `y ${k0.y} → ${Math.round(k1.y)}`);
  await page.locator('#keil-h').fill('500');
  check('Keil-Höhe per Regler', (await P(page)).keil.h === 500);
  await page.selectOption('#keil-dir', 'down');
  check('Keil-Richtung umschaltbar', (await P(page)).keil.dir === 'down');
  // Keil über das Gesicht ziehen → Warnung
  const face = await page.evaluate(() => window.linkeLinse.ui.face);
  if (face) {
    await page.evaluate((f) => { const k = window.linkeLinse.page().keil; k.y = f.y - 100; k.h = 600; window.linkeLinse.draw(); }, face);
    const warn = await page.locator('#warnings li').allTextContents();
    check('Warnung, wenn der Keil das Gesicht überdeckt', warn.some((w) => w.includes('Keil überdeckt das Gesicht')), warn.join(' | '));
  }
  await page.evaluate(() => { const p = window.linkeLinse.page(); p.keil.on = false; p.texts[0].x = 60; p.texts[1].x = 60; p.texts[2].x = 60; window.linkeLinse.refresh(); });

  // Einfärben
  section('Bild einfärben');
  await page.check('#tint-on');
  await page.selectOption('#tint-color', '#004B5B');
  const tinted = await exportPng(page);
  await page.uncheck('#tint-on');
  const plain = await exportPng(page);
  const region = { x: 100, y: 900, w: 300, h: 300 };
  const tint = await page.evaluate(async ({ a, b, region }) => {
    const A = await window.__px(a);
    let r = 0; let g = 0; let bl = 0; let n = 0;
    for (let y = region.y; y < region.y + region.h; y += 3) for (let x = region.x; x < region.x + region.w; x += 3) {
      const i = (y * A.w + x) * 4; r += A.data[i]; g += A.data[i + 1]; bl += A.data[i + 2]; n++;
    }
    return { diff: await window.__diff(a, b, region), rgb: [r / n, g / n, bl / n] };
  }, { a: tinted, b: plain, region });
  check('Einfärben verändert das Bild deutlich', tint.diff > 0.5, `${Math.round(tint.diff * 100)} % der Pixel`);
  check('Eingefärbt in Dunkelgrün (Blau/Grün > Rot)', tint.rgb[2] > tint.rgb[0] && tint.rgb[1] > tint.rgb[0], tint.rgb.map(Math.round).join('/'));
  save(tinted, '2-eingefaerbt.png');

  // Verläufe
  section('Farbverläufe');
  await open(page, 'sec-grad');
  const noGrad = await exportPng(page);
  await page.check('.grad[data-edge=bottom] [data-k=on]');
  const withBottom = await exportPng(page);
  const lum = await page.evaluate(async ({ a, b }) => ({
    before: await window.__lum(a, 1800, 1920),
    after: await window.__lum(b, 1800, 1920),
    top: await window.__diff(a, b, { x: 0, y: 0, w: 1080, h: 600 }),
  }), { a: noGrad, b: withBottom });
  check('Verlauf unten dunkelt den unteren Rand ab', lum.after < lum.before - 15, `Helligkeit ${Math.round(lum.before)} → ${Math.round(lum.after)}`);
  check('Verlauf unten lässt den oberen Teil unverändert', lum.top < 0.01);
  await page.uncheck('.grad[data-edge=bottom] [data-k=on]');

  // Logos
  section('Logos');
  await open(page, 'sec-logo');
  const l0 = await exportPng(page);
  await page.click('.logo-opt[data-id="eda-standard-dunkelrot"]');
  const l1 = await exportPng(page);
  const lb = await page.evaluate(() => window.__box('logo'));
  const logoChanged = await page.evaluate(async ({ a, b, r }) => window.__diff(a, b, r), { a: l0, b: l1, r: lb });
  check('Logo-Variante „Eda Terkan“ wählbar und im Bild', (await P(page)).logo.id === 'eda-standard-dunkelrot' && logoChanged > 0.05, `${Math.round(logoChanged * 100)} % des Logos anders`);
  await page.click('.logo-opt[data-id="partei-standard"]');
  await page.waitForTimeout(100);
  const pb = await page.evaluate(() => window.__box('logo'));
  check('Partei-Logo (SVG) wird gezeichnet', (await P(page)).logo.id === 'partei-standard' && pb && pb.h > 50, pb ? `${Math.round(pb.w)} × ${Math.round(pb.h)} px` : 'kein Logo');
  const logoCount = await page.locator('.logo-opt').count();
  check('Alle Logos stehen zur Auswahl', logoCount === 15, `${logoCount} Varianten`);
  const lp0 = (await P(page)).logo;
  await dragCanvas(page, { x: pb.x + pb.w / 2, y: pb.y + pb.h / 2 }, { x: pb.x + pb.w / 2 - 400, y: pb.y + pb.h / 2 - 300 });
  const lp1 = (await P(page)).logo;
  check('Logo lässt sich frei verschieben', Math.abs(lp1.y - (lp0.y - 300)) < 20 && lp1.x < lp0.x - 350, `(${Math.round(lp0.x)}, ${Math.round(lp0.y)}) → (${Math.round(lp1.x)}, ${Math.round(lp1.y)})`);
  await page.click('[data-corner="top-right"]');
  const lp2 = (await P(page)).logo;
  const lr2 = await page.evaluate(() => window.__box('logo'));
  check('„oben rechts“ setzt das Logo an den Rasterrand', Math.abs(lr2.x + lr2.w - 1020) < 1 && Math.abs(lp2.y - 250) < 1);
  await page.uncheck('#logo-on');
  const lOff = await exportPng(page);
  const offDiff = await page.evaluate(async ({ a, b, r }) => window.__diff(a, b, r), { a: l1, b: lOff, r: lb });
  check('Logo lässt sich ausschalten', (await page.evaluate(() => window.__box('logo'))) === null && offDiff > 0.3);
  await page.check('#logo-on');
  await page.click('.logo-opt[data-id="fraktion-standard-dunkelgruen"]');
  await page.click('[data-corner="bottom-right"]');

  // Schutzraum und Gesicht
  section('Warnungen');
  const logoBox = await page.evaluate(() => window.__box('logo'));
  const hb = await page.evaluate(() => window.__box('text:headline'));
  await dragCanvas(page, { x: hb.x + 20, y: hb.y + 20 }, { x: logoBox.x + 40, y: logoBox.y + 40 });
  let warn = await page.locator('#warnings li').allTextContents();
  check('Warnung, wenn Text im Schutzraum des Logos liegt', warn.some((w) => w.includes('Schutzraum')), warn[0] || 'keine Warnung');
  const logoOnTop = await page.evaluate(async () => {
    const lr = window.__box('logo');
    return window.__diff(window.linkeLinse.exportPNG(), window.__exportWithout('text:headline'), { x: lr.x + lr.w * 0.25, y: lr.y + lr.h * 0.35, w: lr.w * 0.7, h: lr.h * 0.6 });
  });
  check('Logo wird trotzdem nicht überdeckt (liegt immer oben)', logoOnTop < 0.02);
  if (face) {
    await page.evaluate((f) => { const t = window.linkeLinse.page().texts[0]; t.x = 60; t.y = f.y + f.h / 3; window.linkeLinse.draw(); }, face);
    warn = await page.locator('#warnings li').allTextContents();
    check('Warnung, wenn Text das Gesicht überdeckt', warn.some((w) => w.includes('Gesicht')), warn.join(' | '));
  }

  // Zurücksetzen
  await page.click('#reset');
  const reset = await P(page);
  check('Zurücksetzen stellt Lissi-Standard her', reset.texts[0].font === 'ws900' && reset.texts[0].banner === '#FF0000' && !reset.keil.on && !reset.stoerer.on && reset.logo.on);
  check('Nach dem Zurücksetzen keine Warnungen', (await page.locator('#warnings li').count()) === 0, (await page.locator('#warnings li').allTextContents()).join(' | '));

  // Format 4:5
  section('Feed-Format 4:5');
  await page.click('#formats [data-format=feed]');
  png = await exportPng(page);
  const fd = await page.evaluate(async (d) => { const p = await window.__px(d); return [p.w, p.h]; }, png);
  check('Feed-PNG ist 1080 × 1350', fd[0] === 1080 && fd[1] === 1350, fd.join(' × '));
  const inside = await page.evaluate(() => {
    const B = window.linkeLinse.layout().boxes;
    return Object.values(B).every((b) => b.y >= 0 && b.y + b.h <= 1350 + 1);
  });
  check('Alle Elemente liegen nach dem Wechsel im 4:5-Format', inside);
  // Im 4:5-Format wird das Bild beschnitten – Hinweise aufs Gesicht sind dort erwünscht
  const feedWarn = await page.locator('#warnings li').allTextContents();
  check('Im Feed-Format nur Gesichts-Hinweise, sonst keine Warnungen', feedWarn.every((w) => w.includes('Gesicht')), feedWarn.join(' | ') || 'keine');
  save(png, '3-feed.png');
  await page.click('#formats [data-format=story]');
  check('Zurück auf Story 9:16', (await page.evaluate(() => window.linkeLinse.fmt().H)) === 1920);

  // Vorlagen
  section('Vorlagen');
  await open(page, 'sec-templates');
  await page.selectOption('#tpl-select', 'builtin:Statement');
  await page.click('#tpl-apply');
  let t = await P(page);
  check('Mitgelieferte Vorlage „Statement“ setzt Keil und Zitat', t.keil.on && t.texts[0].text.includes('Zitat'));
  save(await exportPng(page), '4-vorlage-statement.png');
  await page.selectOption('#tpl-select', 'builtin:Termin');
  await page.click('#tpl-apply');
  t = await P(page);
  check('Mitgelieferte Vorlage „Termin“ setzt Störer und Infotext', t.stoerer.on && t.texts[2].text.includes('Ort'));
  save(await exportPng(page), '5-vorlage-termin.png');
  await page.fill('#text-cards [data-id=headline] textarea', 'Sprechstunde');
  await page.fill('#tpl-name', 'Sprechstunde');
  await page.click('#tpl-save');
  await page.selectOption('#tpl-select', 'builtin:Lissi-Standard');
  await page.click('#tpl-apply');
  await page.selectOption('#tpl-select', 'own:Sprechstunde');
  await page.click('#tpl-apply');
  t = await P(page);
  check('Eigene Vorlage speichern und wieder anwenden', t.texts[0].text === 'Sprechstunde' && t.stoerer.on);
  const [tplDl] = await Promise.all([page.waitForEvent('download'), page.click('#tpl-export')]);
  const tplFile = path.join(outDir, 'vorlagen.json');
  await tplDl.saveAs(tplFile);
  const tplJson = JSON.parse(fs.readFileSync(tplFile, 'utf8'));
  check('Vorlagen-Export enthält die eigene Vorlage', tplJson.templates.some((x) => x.name === 'Sprechstunde'));
  await page.click('#tpl-delete');
  check('Eigene Vorlage löschen', !(await page.$$eval('#tpl-select option', (os) => os.map((o) => o.value))).includes('own:Sprechstunde'));
  await page.setInputFiles('#tpl-import', tplFile);
  await page.waitForFunction(() => [...document.querySelectorAll('#tpl-select option')].some((o) => o.value === 'own:Sprechstunde'), null, { timeout: 5000 }).catch(() => {});
  check('Vorlagen-Datei importieren', (await page.$$eval('#tpl-select option', (os) => os.map((o) => o.value))).includes('own:Sprechstunde'));

  // Mehrere Storys
  section('Mehrere Storys');
  await page.click('#reset');
  await page.fill('#text-cards [data-id=headline] textarea', 'Teil 1');
  await page.click('#add-page');
  check('„+ Weitere Story“ zeigt Auswahlhinweis', (await page.textContent('#pick-mode-text')).includes('Story 2'));
  await page.locator('#top-frames .frame').nth(2).click();
  await page.waitForFunction(() => window.linkeLinse.state.pages.length === 2);
  const pages = await page.evaluate(() => window.linkeLinse.state.pages.map((p) => ({ t: p.time, h: p.texts[0].text })));
  check('Zweite Story mit anderem Bild und übernommener Gestaltung', pages.length === 2 && pages[0].t !== pages[1].t && pages[1].h === 'Teil 1');
  await page.fill('#text-cards [data-id=headline] textarea', 'Teil 2');
  await page.click('.page-tab[data-index="0"]');
  check('Wechsel zwischen den Storys', (await page.inputValue('#text-cards [data-id=headline] textarea')) === 'Teil 1');
  await page.click('#add-page');
  await page.locator('#top-frames .frame').nth(4).click();
  await page.waitForFunction(() => window.linkeLinse.state.pages.length === 3);
  const [zipDl] = await Promise.all([page.waitForEvent('download'), page.click('#download-all')]);
  const zipFile = path.join(outDir, zipDl.suggestedFilename());
  await zipDl.saveAs(zipFile);
  const entries = zipEntries(zipFile);
  check('„Alle als ZIP“ enthält 3 Story-PNGs in 1080 × 1920', entries.length === 3 && entries.every((e) => e.png && e.w === 1080 && e.h === 1920), entries.map((e) => e.name).join(', '));
  execFileSync('unzip', ['-o', '-q', zipFile, '-d', path.join(outDir, 'zip')]);
  check('ZIP lässt sich mit Standard-Werkzeug entpacken', fs.readdirSync(path.join(outDir, 'zip')).filter((f) => f.endsWith('.png')).length >= 3);
  await page.locator('.page-tab[data-index="2"] .x').click();
  check('Story entfernen', (await page.evaluate(() => window.linkeLinse.state.pages.length)) === 2);

  // Einzel-Download
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#download')]);
  const file = path.join(outDir, download.suggestedFilename());
  await download.saveAs(file);
  check('Download-Knopf speichert eine PNG-Datei', fs.readFileSync(file).subarray(0, 8).toString('hex') === '89504e470d0a1a0a', download.suggestedFilename());

  // Vorlagen bleiben nach Neuladen erhalten
  await page.reload();
  await page.evaluate(() => window.linkeLinse.ready);
  check('Eigene Vorlagen bleiben nach Neuladen erhalten', (await page.$$eval('#tpl-select option', (os) => os.map((o) => o.value))).includes('own:Sprechstunde'));

  await page.screenshot({ path: path.join(outDir, '6-seite.png'), fullPage: false });
  await browser.close();
}

main()
  .catch((e) => check(`Test lief durch (${e.message.split('\n')[0]})`, false))
  .finally(() => {
    server.kill();
    const failed = results.filter((r) => !r.ok).length;
    console.log(`\n${results.length - failed} von ${results.length} Prüfungen bestanden.`);
    console.log(`Bilder zum Ansehen: ${path.relative(root, outDir)}/`);
    process.exit(failed ? 1 : 0);
  });
