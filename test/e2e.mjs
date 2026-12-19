// Automatischer Ende-zu-Ende-Test für Linke Linse.
// Startet den Server, öffnet die App in Chromium (Playwright) und prüft den
// ganzen Ablauf: Video → Standbilder → Bewertung → Gestalten → PNG.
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
  : ['test/fixtures/test.mp4', 'test/fixtures/test.mov'])
  .map((v) => path.resolve(root, v))
  .filter((v) => fs.existsSync(v));

if (!videos.length) {
  console.error('Kein Testvideo gefunden. Lege eins unter test/fixtures/test.mp4 ab.');
  process.exit(2);
}

const PORT = 3000 + Math.floor(Math.random() * 1000) + 3000;
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}

function duration(file) {
  return parseFloat(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString());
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

// Zeichnet die Story ohne UI und liefert Pixel-Statistiken für Bereiche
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
  // Export mit leerer Headline zum Vergleich
  window.__exportWithout = (id) => {
    const t = LL.state.texts.find((x) => x.id === id);
    const keep = t.text;
    t.text = '';
    const png = LL.exportPNG();
    t.text = keep;
    LL.draw();
    return png;
  };
  window.__box = (id) => {
    const t = LL.state.texts.find((x) => x.id === id);
    const b = LL.layoutText(t);
    return { x: b.x, y: b.y, w: b.w, h: b.h };
  };
};

async function canvasToScreen(page, cx, cy) {
  const r = await page.locator('#preview').boundingBox();
  return { x: r.x + (cx / 1080) * r.width, y: r.y + (cy / 1920) * r.height };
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

// ---------- Test ----------

async function main() {
  await waitForServer();
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1400, height: 1100 } });
  page.on('pageerror', (e) => check(`Kein JavaScript-Fehler (${e.message})`, false));
  await page.goto(base);
  await page.evaluate(() => window.linkeLinse.ready);
  await page.evaluate(PAGE_HELPERS);

  // Teil 1: Standbilder und Bewertung für jedes Testvideo
  for (const video of videos) {
    const name = path.basename(video);
    console.log(`\n— Video ${name} —`);
    await page.setInputFiles('#video-input', video);
    await page.waitForFunction(() => !document.querySelector('#step-frames').hidden || !document.querySelector('#video-error').hidden, null, { timeout: 300000 });
    const err = await page.textContent('#video-error');
    check(`${name}: Video wird verarbeitet`, await page.isHidden('#video-error'), err);

    const info = await page.evaluate(() => {
      const s = window.linkeLinse.state;
      return {
        via: s.via,
        count: s.frames.length,
        ranked: s.ranked.map((f) => ({ t: +f.time.toFixed(1), ok: f.ok, face: f.face, eyesOk: f.eyesOk, mouthOk: f.mouthOk, sharpOk: f.sharpOk })),
      };
    });
    const expected = Math.max(1, Math.min(60, Math.floor(duration(video))));
    check(`${name}: ca. 1 Standbild pro Sekunde (${expected} erwartet)`, info.count === expected, `${info.count} geholt, Weg: ${info.via}`);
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

  // Teil 2: Gestalten
  console.log('\n— Gestalten —');
  await page.click('#top-frames .frame');
  await page.waitForSelector('#step-editor:not([hidden])');
  await page.locator('#preview').scrollIntoViewIfNeeded();

  let png = await page.evaluate(() => window.linkeLinse.exportPNG());
  const dims = await page.evaluate(async (d) => { const p = await window.__px(d); return [p.w, p.h]; }, png);
  check('PNG ist 1080 × 1920', dims[0] === 1080 && dims[1] === 1920, dims.join(' × '));
  fs.writeFileSync(path.join(outDir, '1-standard.png'), Buffer.from(png.split(',')[1], 'base64'));

  // Texte stehen im Bild: Export mit vs. ohne Text unterscheidet sich im Textfeld
  await page.fill('#text-cards [data-id=headline] textarea', 'Mieten runter!\nJetzt.');
  await page.fill('#text-cards [data-id=subline] textarea', 'BVV Treptow-Köpenick');
  for (const id of ['headline', 'subline']) {
    const r = await page.evaluate(async (id) => {
      const withT = window.linkeLinse.exportPNG();
      const without = window.__exportWithout(id);
      return window.__diff(withT, without, window.__box(id));
    }, id);
    check(`${id === 'headline' ? 'Headline' : 'Unterzeile'} steht im Bild`, r > 0.3, `${Math.round(r * 100)} % der Pixel im Textfeld`);
  }
  check('Standard-Layout ohne Warnungen', (await page.locator('#warnings li').count()) === 0);

  // Verschieben: Headline nach unten ziehen
  const before = await page.evaluate(() => window.__box('headline'));
  const start = { x: before.x + before.w / 2, y: before.y + before.h / 2 };
  await dragCanvas(page, start, { x: start.x + 23, y: start.y + 500 });
  const after = await page.evaluate(() => window.__box('headline'));
  check('Headline lässt sich verschieben', Math.abs(after.y - before.y - 500) < 25, `y ${Math.round(before.y)} → ${Math.round(after.y)}`);
  const snapped = await page.evaluate(() => {
    const { GRID } = { GRID: [60, 180, 300, 420, 540, 660, 780, 900, 1020] };
    const b = window.__box('headline');
    return GRID.some((g) => Math.abs(b.x - g) < 0.5 || Math.abs(b.x + b.w - g) < 0.5) || Math.abs(b.x + b.w / 2 - 540) < 0.5;
  });
  check('Headline rastet am 8-Spalten-Raster oder an der Mittelachse ein', snapped);
  png = await page.evaluate(() => window.linkeLinse.exportPNG());
  const moved = await page.evaluate(async ({ png, before }) => {
    const without = window.__exportWithout('headline');
    return { now: await window.__diff(png, without, window.__box('headline')), old: await window.__diff(png, without, before) };
  }, { png, before });
  check('PNG zeigt Headline an der neuen Stelle', moved.now > 0.3 && moved.old < 0.05, `neu ${Math.round(moved.now * 100)} %, alt ${Math.round(moved.old * 100)} %`);

  // Skalieren: Griff unten rechts ziehen
  const sizeBefore = await page.evaluate(() => window.linkeLinse.state.texts[0].size);
  const b2 = await page.evaluate(() => window.__box('headline'));
  await dragCanvas(page, { x: b2.x + b2.w + 8, y: b2.y + b2.h + 8 }, { x: b2.x + b2.w + 8 - 120, y: b2.y + b2.h + 8 });
  const sizeAfter = await page.evaluate(() => window.linkeLinse.state.texts[0].size);
  const sliderVal = await page.inputValue('#text-cards [data-id=headline] [data-k=size]');
  check('Headline lässt sich am Griff verkleinern', sizeAfter < sizeBefore - 10, `${sizeBefore} → ${sizeAfter} px`);
  check('Größenregler zeigt neue Größe', +sliderVal === sizeAfter);
  await page.locator('#text-cards [data-id=headline] [data-k=size]').fill('140');
  const sizeSlider = await page.evaluate(() => window.linkeLinse.state.texts[0].size);
  const b3 = await page.evaluate(() => window.__box('headline'));
  check('Größenregler vergrößert die Headline', sizeSlider === 140 && b3.w > b2.w, `Breite ${Math.round(b2.w)} → ${Math.round(b3.w)} px`);

  // Farben und Schriften nur aus dem CD
  const palette = await page.evaluate(() => [...window.linkeLinse.palette]);
  const allColorOpts = await page.$$eval('#text-cards select[data-k=color] option, #text-cards select[data-k=banner] option', (os) => os.map((o) => o.value));
  check('Nur Lissi-Farben auswählbar', allColorOpts.every((v) => v === '' || palette.includes(v)), `${new Set(allColorOpts).size - 1} Farben`);
  await page.evaluate(() => {
    const s = document.querySelector('#text-cards [data-id=headline] [data-k=color]');
    s.value = '#123456';
    s.dispatchEvent(new Event('input'));
  });
  const colorNow = await page.evaluate(() => window.linkeLinse.state.texts[0].color);
  check('Fremdfarbe lässt sich nicht setzen', palette.includes(colorNow), colorNow);
  const fontOpts = await page.$$eval('#text-cards [data-id=headline] [data-k=font] option', (os) => os.map((o) => o.textContent));
  check('Nur Work Sans und Inter als Schriften', fontOpts.every((f) => /^(Work Sans|Inter) /.test(f)), fontOpts.length + ' Schnitte');
  await page.selectOption('#text-cards [data-id=headline] [data-k=font]', 'ws300');
  check('Schriftschnitt lässt sich wechseln', (await page.evaluate(() => window.linkeLinse.state.texts[0].font)) === 'ws300');
  // Unlesbare Kombination wird verhindert
  await page.selectOption('#text-cards [data-id=headline] [data-k=banner]', '#D4D4FF');
  const disabledWhite = await page.$eval('#text-cards [data-id=headline] [data-k=color] option[value="#FFFFFF"]', (o) => o.disabled);
  const colorOnLight = await page.evaluate(() => window.linkeLinse.state.texts[0].color);
  check('Weiß auf Hellblau ist ausgegraut und wird ersetzt', disabledWhite && colorOnLight === '#000000', colorOnLight);
  await page.click('.pair[title="Dunkelgrün & Türkis"]');
  const pair = await page.evaluate(() => window.linkeLinse.state.texts.slice(0, 2).map((t) => t.banner));
  check('Farbpaar-Knopf setzt beide Balken', pair[0] === '#004B5B' && pair[1] === '#00B19C', pair.join(' / '));

  // Verläufe oben und unten
  const noGrad = await page.evaluate(() => window.linkeLinse.exportPNG());
  await page.check('.grad[data-edge=bottom] [data-k=on]');
  const withBottom = await page.evaluate(() => window.linkeLinse.exportPNG());
  const lum = await page.evaluate(async ({ a, b }) => ({
    bottomBefore: await window.__lum(a, 1800, 1920),
    bottomAfter: await window.__lum(b, 1800, 1920),
    topDiff: await window.__diff(a, b, { x: 0, y: 0, w: 1080, h: 600 }),
    midDiff: await window.__diff(a, b, { x: 0, y: 1920 * 0.6, w: 1080, h: 40 }),
  }), { a: noGrad, b: withBottom });
  check('Verlauf unten dunkelt den unteren Rand ab', lum.bottomAfter < lum.bottomBefore - 15, `Helligkeit ${Math.round(lum.bottomBefore)} → ${Math.round(lum.bottomAfter)}`);
  check('Verlauf unten lässt den oberen Teil unverändert', lum.topDiff < 0.01);
  check('Verlauf unten reicht nicht über 33 % Höhe hinaus', lum.midDiff < 0.01);
  await page.check('.grad[data-edge=top] [data-k=on]');
  await page.selectOption('.grad[data-edge=top] [data-k=color]', 'white');
  await page.locator('.grad[data-edge=top] [data-k=height]').fill('20');
  const withTop = await page.evaluate(() => window.linkeLinse.exportPNG());
  const lumTop = await page.evaluate(async ({ a, b }) => ({
    before: await window.__lum(a, 0, 120),
    after: await window.__lum(b, 0, 120),
    below: await window.__diff(a, b, { x: 0, y: 1920 * 0.22, w: 1080, h: 40 }),
  }), { a: withBottom, b: withTop });
  check('Weißer Verlauf oben hellt den oberen Rand auf', lumTop.after > lumTop.before + 15, `Helligkeit ${Math.round(lumTop.before)} → ${Math.round(lumTop.after)}`);
  check('Verlauf oben endet bei der eingestellten Höhe (20 %)', lumTop.below < 0.01);
  fs.writeFileSync(path.join(outDir, '2-bearbeitet.png'), Buffer.from(withTop.split(',')[1], 'base64'));

  // Schutzraum des Logos
  const logo = await page.evaluate(() => window.linkeLinse.layout().logo);
  const hb = await page.evaluate(() => window.__box('headline'));
  await dragCanvas(page, { x: hb.x + 20, y: hb.y + 20 }, { x: logo.x + 40, y: logo.y + 40 });
  const warn = await page.locator('#warnings li').allTextContents();
  check('Warnung, wenn Text im Schutzraum des Logos liegt', warn.some((w) => w.includes('Schutzraum')), warn[0] || 'keine Warnung');
  const logoOnTop = await page.evaluate(async () => {
    const LL = window.linkeLinse;
    const lr = LL.layout().logo;
    const withT = LL.exportPNG();
    const without = window.__exportWithout('headline');
    // nur der deckende Teil des Logos (die Ecken der Keilform sind transparent)
    return window.__diff(withT, without, { x: lr.x + lr.w * 0.25, y: lr.y + lr.h * 0.35, w: lr.w * 0.7, h: lr.h * 0.6 });
  });
  check('Logo wird trotzdem nicht überdeckt (liegt immer oben)', logoOnTop < 0.02, `${(logoOnTop * 100).toFixed(1)} % Logo-Pixel verändert`);
  await page.screenshot({ path: path.join(outDir, '3-warnung.png') });

  // Zurücksetzen
  await page.click('#reset');
  const reset = await page.evaluate(() => {
    const s = window.linkeLinse.state;
    return { h: s.texts[0], gradOn: s.grad.top.on || s.grad.bottom.on, text: s.texts[0].text };
  });
  check('Zurücksetzen stellt Lissi-Standard her, Texte bleiben',
    reset.h.font === 'ws900' && reset.h.banner === '#FF0000' && reset.h.size === 104 && !reset.gradOn && reset.text.startsWith('Mieten runter'));
  check('Nach dem Zurücksetzen keine Warnungen', (await page.locator('#warnings li').count()) === 0);

  // Download-Knopf liefert eine PNG-Datei
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#download')]);
  const file = path.join(outDir, download.suggestedFilename());
  await download.saveAs(file);
  const head = fs.readFileSync(file).subarray(0, 8).toString('hex');
  check('Download-Knopf speichert eine PNG-Datei', head === '89504e470d0a1a0a', download.suggestedFilename());

  await browser.close();
}

main()
  .catch((e) => check(`Test lief durch (${e.message})`, false))
  .finally(() => {
    server.kill();
    const failed = results.filter((r) => !r.ok).length;
    console.log(`\n${results.length - failed} von ${results.length} Prüfungen bestanden.`);
    console.log(`Bilder zum Ansehen: ${path.relative(root, outDir)}/`);
    process.exit(failed ? 1 : 0);
  });
