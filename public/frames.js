// Standbilder aus dem Video holen und bewerten.
// 1. Versuch: direkt im Browser (Video bleibt auf dem Rechner).
// 2. Versuch: auf dem eigenen Server per ffmpeg (z. B. iPhone-HEVC in Chrome),
//    das Video wird dort sofort danach gelöscht.

import { FaceLandmarker, FilesetResolver } from './vendor/mediapipe/vision_bundle.mjs';
import { W, H } from './brand.js';

const MAX_FRAMES = 60;

// Schwellen für die Gesichtsbewertung (MediaPipe-Blendshapes, 0..1)
export const BLINK_MAX = 0.4; // darüber gilt ein Auge als geschlossen
export const JAW_MAX = 0.10; // darüber gilt der Mund als offen

function fitSize(w, h) {
  const s = Math.min(1, W / w, H / h);
  return [Math.round(w * s), Math.round(h * s)];
}

function once(el, ev, timeoutMs) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => {
      cleanup();
      reject(new Error('timeout'));
    }, timeoutMs);
    const ok = () => { cleanup(); resolve(); };
    const bad = () => { cleanup(); reject(new Error('video error')); };
    function cleanup() {
      clearTimeout(t);
      el.removeEventListener(ev, ok);
      el.removeEventListener('error', bad);
    }
    el.addEventListener(ev, ok);
    el.addEventListener('error', bad);
  });
}

function looksBlank(canvas) {
  const ctx = canvas.getContext('2d');
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  let min = 255;
  let max = 0;
  for (let i = 0; i < data.length; i += 4 * 97) {
    const v = data[i] + data[i + 1] + data[i + 2];
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return max - min < 12;
}

async function extractInBrowser(file, onProgress) {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  const url = URL.createObjectURL(file);
  video.src = url;
  try {
    await once(video, 'loadeddata', 15000);
    if (!video.videoWidth || !isFinite(video.duration) || !video.duration) throw new Error('not decodable');
    const duration = video.duration;
    const count = Math.max(1, Math.min(MAX_FRAMES, Math.floor(duration)));
    const step = duration / count;
    const [cw, ch] = fitSize(video.videoWidth, video.videoHeight);
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d');
    const frames = [];
    for (let i = 0; i < count; i++) {
      const time = step * (i + 0.5);
      video.currentTime = time;
      await once(video, 'seeked', 15000);
      ctx.drawImage(video, 0, 0, cw, ch);
      if (i === 0 && looksBlank(canvas)) throw new Error('blank frames');
      frames.push({ time, dataUrl: canvas.toDataURL('image/jpeg', 0.9) });
      onProgress((i + 1) / count, `Standbild ${i + 1} von ${count} geholt`);
    }
    return { frames, via: 'browser' };
  } finally {
    URL.revokeObjectURL(url);
    video.removeAttribute('src');
    video.load();
  }
}

function extractOnServer(file, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/frames');
    xhr.responseType = 'json';
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) {
        const p = e.loaded / e.total;
        onProgress(p * 0.8, p < 1 ? `Video wird übertragen … ${Math.round(p * 100)} %` : 'Server holt die Standbilder …');
      }
    };
    xhr.onload = () => {
      if (xhr.status === 200 && xhr.response && xhr.response.frames) {
        resolve({ frames: xhr.response.frames, via: 'server' });
      } else {
        reject(new Error((xhr.response && xhr.response.error) || `Serverfehler ${xhr.status}`));
      }
    };
    xhr.onerror = () => reject(new Error('Keine Verbindung zum Server.'));
    const fd = new FormData();
    fd.append('video', file);
    xhr.send(fd);
  });
}

export async function extractFrames(file, onProgress) {
  try {
    return await extractInBrowser(file, onProgress);
  } catch (err) {
    console.info('Browser kann das Video nicht direkt lesen, nutze Server:', err.message);
    onProgress(0, 'Dieser Browser kann das Videoformat nicht lesen – der Server hilft aus …');
    return extractOnServer(file, onProgress);
  }
}

// ---------- Bewertung ----------

let landmarkerPromise = null;
function getLandmarker() {
  if (!landmarkerPromise) {
    landmarkerPromise = (async () => {
      const fileset = await FilesetResolver.forVisionTasks(new URL('./vendor/mediapipe/wasm', import.meta.url).href);
      return FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: new URL('./models/face_landmarker.task', import.meta.url).href, delegate: 'CPU' },
        runningMode: 'IMAGE',
        numFaces: 1,
        outputFaceBlendshapes: true,
        minFaceDetectionConfidence: 0.4,
      });
    })();
  }
  return landmarkerPromise;
}

export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

// Schärfe (Varianz des Laplace-Filters) und Helligkeit auf kleiner Kopie
function sharpnessAndBrightness(img) {
  const w = 270;
  const h = Math.round((img.naturalHeight / img.naturalWidth) * w);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);
  const g = new Float32Array(w * h);
  let sum = 0;
  for (let i = 0; i < w * h; i++) {
    const v = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
    g[i] = v;
    sum += v;
  }
  let lsum = 0;
  let lsq = 0;
  let n = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const lap = g[i - 1] + g[i + 1] + g[i - w] + g[i + w] - 4 * g[i];
      lsum += lap;
      lsq += lap * lap;
      n++;
    }
  }
  const mean = lsum / n;
  return { sharp: lsq / n - mean * mean, bright: sum / (w * h) };
}

function blend(categories, name) {
  const c = categories.find((x) => x.categoryName === name);
  return c ? c.score : 0;
}

export async function scoreFrames(frames, onProgress) {
  let landmarker = null;
  try {
    landmarker = await getLandmarker();
  } catch (err) {
    console.warn('Gesichtserkennung nicht verfügbar:', err);
  }

  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    const img = await loadImage(f.dataUrl);
    const { sharp, bright } = sharpnessAndBrightness(img);
    f.sharp = sharp;
    f.bright = bright;
    f.face = false;
    if (landmarker) {
      const res = landmarker.detect(img);
      if (res.faceBlendshapes && res.faceBlendshapes.length) {
        const cats = res.faceBlendshapes[0].categories;
        f.face = true;
        f.blink = Math.max(blend(cats, 'eyeBlinkLeft'), blend(cats, 'eyeBlinkRight'));
        f.jaw = blend(cats, 'jawOpen');
      }
    }
    onProgress((i + 1) / frames.length, `Bild ${i + 1} von ${frames.length} bewertet`);
  }

  const maxSharp = Math.max(...frames.map((f) => f.sharp), 1e-6);
  const anyFace = frames.some((f) => f.face);
  for (const f of frames) {
    f.sharpN = f.sharp / maxSharp;
    f.sharpOk = f.sharpN >= 0.35;
    f.brightOk = f.bright >= 55 && f.bright <= 210;
    const brightScore = f.brightOk ? 1 : 0.3;
    if (f.face) {
      f.eyesOk = f.blink < BLINK_MAX;
      f.mouthOk = f.jaw < JAW_MAX;
    }
    let score;
    if (anyFace) {
      const eyes = f.face ? 1 - f.blink : 0;
      const mouth = f.face ? Math.max(0, 1 - f.jaw / (JAW_MAX * 2)) : 0;
      score = 0.3 * f.sharpN + 0.1 * brightScore + 0.3 * eyes + 0.3 * mouth;
      f.ok = f.sharpOk && f.brightOk && f.face && f.eyesOk && f.mouthOk;
    } else {
      score = 0.8 * f.sharpN + 0.2 * brightScore;
      f.ok = f.sharpOk && f.brightOk;
    }
    f.score = score;
  }
  const ranked = [...frames].sort((a, b) => (b.ok - a.ok) || (b.score - a.score));
  return { ranked, anyFace };
}
