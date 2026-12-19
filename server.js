// Linke Linse – Story Generator
// Kleiner Server: liefert die Web-App aus und wandelt Videos, die der Browser
// nicht selbst abspielen kann (z. B. iPhone-HEVC in Chrome), in ein leichtes
// MP4 (H.264, max. 1080 x 1920) um. Das Original wird sofort danach gelöscht,
// die Umwandlung ebenfalls, sobald sie an den Browser geschickt wurde.

const express = require('express');
const multer = require('multer');
const { execFile } = require('child_process');
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');

const PORT = process.env.PORT || 3000;
const MAX_UPLOAD_MB = 1024;

const app = express();
const upload = multer({
  dest: path.join(os.tmpdir(), 'linke-linse-uploads'),
  limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024 },
});

app.use(express.static(path.join(__dirname, 'public'), { maxAge: '1h' }));

app.get('/healthz', (_req, res) => res.send('ok'));

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) reject(new Error(stderr || err.message));
      else resolve(stdout);
    });
  });
}

async function probeFps(file) {
  const out = await run('ffprobe', [
    '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=avg_frame_rate', '-of', 'csv=p=0', file,
  ]);
  // Ausgabe z. B. „414000/6901,“ (ffprobe hängt teils ein Komma an)
  const [n, d] = out.trim().replace(/,$/, '').split('/').map(parseFloat);
  const fps = d ? n / d : n;
  return fps > 0 && fps < 240 ? fps : 30;
}

app.post('/api/proxy', upload.single('video'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Kein Video empfangen.' });
  const input = req.file.path;
  const output = `${input}-proxy.mp4`;
  try {
    const fps = Math.min(60, await probeFps(input));
    // ffmpeg dreht Hochkant-Videos automatisch richtig (Rotations-Metadaten).
    await run('ffmpeg', [
      '-v', 'error', '-i', input,
      '-vf', `scale=w=1080:h=1920:force_original_aspect_ratio=decrease:force_divisible_by=2,fps=${fps}`,
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-pix_fmt', 'yuv420p',
      '-movflags', '+faststart', '-an', '-y', output,
    ]);
    await fsp.rm(input, { force: true });
    res.set('X-Video-Fps', String(fps));
    res.type('video/mp4');
    const stream = fs.createReadStream(output);
    stream.pipe(res);
    stream.on('close', () => fsp.rm(output, { force: true }));
  } catch (err) {
    console.error('Umwandlung fehlgeschlagen:', err.message);
    res.status(500).json({ error: 'Das Video konnte nicht verarbeitet werden.' });
    await fsp.rm(output, { force: true });
  } finally {
    await fsp.rm(input, { force: true });
  }
});

app.use((err, _req, res, _next) => {
  if (err && err.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ error: `Video ist größer als ${MAX_UPLOAD_MB} MB.` });
  }
  console.error(err);
  res.status(500).json({ error: 'Serverfehler.' });
});

const server = app.listen(PORT, () => {
  console.log(`Linke Linse läuft auf http://localhost:${PORT}`);
});
// Lange Videos brauchen Zeit für Upload und Umwandlung
server.requestTimeout = 20 * 60 * 1000;
server.headersTimeout = 20 * 60 * 1000 + 1000;
