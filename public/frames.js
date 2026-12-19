// Video öffnen, Standbilder holen und bewerten.
// 1. Versuch: direkt im Browser (Video bleibt auf dem Rechner).
// 2. Versuch: der eigene Server wandelt das Video in ein leichtes MP4 um
//    (z. B. iPhone-HEVC in Chrome) und löscht es danach.
// Das geöffnete Video bleibt erhalten, damit man später Bild für Bild springen kann.

import { FaceLandmarker, FilesetResolver } from './vendor/mediapipe/vision_bundle.mjs';

const MAX_FRAMES = 60;
const MAX_W = 1080;
const MAX_H = 1920;

// Schwellen für die Gesichtsbewertung (MediaPipe-Blendshapes, 0..1)
export const BLINK_MAX = 0.4; // darüber gilt ein Auge als geschlossen
export const JAW_MAX = 0.10; // darüber gilt der Mund als offen

function fitSize(w, h) {
  const s = Math.min(1, MAX_W / w, MAX_H / h);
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

async function loadVideo(url) {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = url;
  await once(video, 'loadeddata', 20000);
  if (!video.videoWidth || !isFinite(video.duration) || !video.duration) throw new Error('not decodable');
  return video;
}

// Bildrate messen: kurz abspielen und den Abstand der gezeigten Bilder ansehen
async function detectFps(video) {
  if (!video.requestVideoFrameCallback) return 30;
  const times = [];
  await new Promise((resolve) => {
    const stop = setTimeout(resolve, 1500);
    const cb = (_now, meta) => {
      times.push(meta.mediaTime);
      if (times.length >= 12) {
        clearTimeout(stop);
        resolve();
      } else video.requestVideoFrameCallback(cb);
    };
    video.requestVideoFrameCallback(cb);
    video.play().catch(() => resolve());
  });
  video.pause();
  const diffs = [];
  for (let i = 1; i < times.length; i++) {
    const d = times[i] - times[i - 1];
    if (d > 0.004) diffs.push(d);
  }
  if (!diffs.length) return 30;
  const min = Math.min(...diffs);
  const fps = Math.round(1 / min);
  return fps >= 10 && fps <= 120 ? fps : 30;
}

function uploadForProxy(file, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/proxy');
    xhr.responseType = 'blob';
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) {
        const p = e.loaded / e.total;
        onProgress(p * 0.5, p < 1 ? `Video wird übertragen … ${Math.round(p * 100)} %` : 'Server wandelt das Video um …');
      }
    };
    xhr.onprogress = (e) => {
      if (e.lengthComputable) onProgress(0.5 + (e.loaded / e.total) * 0.5, 'Umgewandeltes Video wird geladen …');
    };
    xhr.onload = async () => {
      if (xhr.status === 200) {
        resolve({ blob: xhr.response, fps: parseFloat(xhr.getResponseHeader('X-Video-Fps')) || 30 });
      } else {
        let msg = `Serverfehler ${xhr.status}`;
        try { msg = JSON.parse(await xhr.response.text()).error || msg; } catch {}
        reject(new Error(msg));
      }
    };
    xhr.onerror = () => reject(new Error('Keine Verbindung zum Server.'));
    const fd = new FormData();
    fd.append('video', file);
    xhr.send(fd);
  });
}

// Öffnet das Video und liefert eine „Sitzung“ zum Bilderholen
export async function openVideo(file, onProgress) {
  const url = URL.createObjectURL(file);
  try {
    const video = await loadVideo(url);
    const fps = await detectFps(video);
    const session = makeSession(video, fps, 'browser', url);
    const test = await session.grab(Math.min(0.1, video.duration / 2));
    if (!test) throw new Error('blank frames');
    return session;
  } catch (err) {
    URL.revokeObjectURL(url);
    console.info('Browser kann das Video nicht direkt lesen, nutze Server:', err.message);
    onProgress(0, 'Dieser Browser kann das Videoformat nicht lesen – der Server wandelt es um …');
    const { blob, fps } = await uploadForProxy(file, onProgress);
    const purl = URL.createObjectURL(blob);
    const video = await loadVideo(purl);
    return makeSession(video, fps, 'server', purl);
  }
}

function makeSession(video, fps, via, url) {
  const [cw, ch] = fitSize(video.videoWidth, video.videoHeight);
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  let queue = Promise.resolve();

  // Bild an Zeitpunkt t als JPEG holen; Aufrufe laufen nacheinander
  function grab(t) {
    const run = async () => {
      const time = Math.max(0, Math.min(video.duration - 0.001, t));
      if (Math.abs(video.currentTime - time) > 1e-4) {
        video.currentTime = time;
        await once(video, 'seeked', 15000);
      }
      ctx.drawImage(video, 0, 0, cw, ch);
      if (looksBlank(canvas)) return null;
      return canvas.toDataURL('image/jpeg', 0.92);
    };
    queue = queue.then(run, run);
    return queue;
  }

  return {
    video, fps, via, url, grab,
    duration: video.duration,
    frameCount: Math.floor(video.duration * fps),
    // Zeit in der Mitte von Bild n (vermeidet Rundungsfehler beim Springen)
    timeOfFrame: (n) => (n + 0.5) / fps,
    frameOfTime: (t) => Math.max(0, Math.floor(t * fps)),
  };
}

export async function extractFrames(session, onProgress) {
  const count = Math.max(1, Math.min(MAX_FRAMES, Math.floor(session.duration)));
  const step = session.duration / count;
  const frames = [];
  for (let i = 0; i < count; i++) {
    const frame = session.frameOfTime(step * (i + 0.5));
    const time = session.timeOfFrame(frame);
    const dataUrl = await session.grab(time);
    if (dataUrl) frames.push({ time, frame, dataUrl });
    onProgress((i + 1) / count, `Standbild ${i + 1} von ${count} geholt`);
  }
  return frames;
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
    })().catch((err) => {
      console.warn('Gesichtserkennung nicht verfügbar:', err);
      return null;
    });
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

// Einzelbild auswerten: Schärfe, Helligkeit, Gesicht (Augen, Mund, Position)
export async function analyzeImage(img) {
  const out = sharpnessAndBrightness(img);
  out.face = false;
  const landmarker = await getLandmarker();
  if (landmarker) {
    const res = landmarker.detect(img);
    if (res.faceBlendshapes && res.faceBlendshapes.length) {
      const cats = res.faceBlendshapes[0].categories;
      out.face = true;
      out.blink = Math.max(blend(cats, 'eyeBlinkLeft'), blend(cats, 'eyeBlinkRight'));
      out.jaw = blend(cats, 'jawOpen');
      const pts = res.faceLandmarks[0];
      const xs = pts.map((p) => p.x);
      const ys = pts.map((p) => p.y);
      const x0 = Math.min(...xs);
      const y0 = Math.min(...ys);
      // Box im Bild, normiert 0..1 (inkl. etwas Stirn)
      const h = Math.max(...ys) - y0;
      out.faceBox = { x: x0, y: Math.max(0, y0 - h * 0.15), w: Math.max(...xs) - x0, h: h * 1.15 };
    }
  }
  return out;
}

// Ampel für ein Bild, relativ zur schärfsten Aufnahme im Video
export function judge(f, maxSharp, anyFace) {
  f.sharpN = Math.min(1, f.sharp / Math.max(maxSharp, 1e-6));
  f.sharpOk = f.sharpN >= 0.35;
  f.brightOk = f.bright >= 55 && f.bright <= 210;
  const brightScore = f.brightOk ? 1 : 0.3;
  if (f.face) {
    f.eyesOk = f.blink < BLINK_MAX;
    f.mouthOk = f.jaw < JAW_MAX;
  }
  if (anyFace) {
    const eyes = f.face ? 1 - f.blink : 0;
    const mouth = f.face ? Math.max(0, 1 - f.jaw / (JAW_MAX * 2)) : 0;
    f.score = 0.3 * f.sharpN + 0.1 * brightScore + 0.3 * eyes + 0.3 * mouth;
    f.ok = f.sharpOk && f.brightOk && f.face && f.eyesOk && f.mouthOk;
  } else {
    f.score = 0.8 * f.sharpN + 0.2 * brightScore;
    f.ok = f.sharpOk && f.brightOk;
  }
  return f;
}

export async function scoreFrames(frames, onProgress) {
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    Object.assign(f, await analyzeImage(await loadImage(f.dataUrl)));
    onProgress((i + 1) / frames.length, `Bild ${i + 1} von ${frames.length} bewertet`);
  }
  const maxSharp = Math.max(...frames.map((f) => f.sharp), 1e-6);
  const anyFace = frames.some((f) => f.face);
  frames.forEach((f) => judge(f, maxSharp, anyFace));
  const ranked = [...frames].sort((a, b) => (b.ok - a.ok) || (b.score - a.score));
  return { ranked, anyFace, maxSharp };
}
