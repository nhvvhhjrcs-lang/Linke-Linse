// Linke Linse – Story Generator
// Kleiner Server: liefert die Web-App aus und zieht Standbilder per ffmpeg,
// falls der Browser ein Video (z. B. iPhone-HEVC) nicht selbst abspielen kann.
// Das hochgeladene Video wird nach dem Extrahieren sofort gelöscht.

const express = require('express');
const multer = require('multer');
const { execFile } = require('child_process');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');

const PORT = process.env.PORT || 3000;
const MAX_FRAMES = 60;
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

app.post('/api/frames', upload.single('video'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Kein Video empfangen.' });
  const videoPath = req.file.path;
  const outDir = await fs.mkdtemp(path.join(os.tmpdir(), 'linke-linse-frames-'));
  try {
    const durationRaw = await run('ffprobe', [
      '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', videoPath,
    ]);
    const duration = parseFloat(durationRaw) || 0;
    if (!duration) throw new Error('Videolänge konnte nicht gelesen werden.');
    const count = Math.max(1, Math.min(MAX_FRAMES, Math.floor(duration)));
    const step = duration / count;

    // ffmpeg dreht Hochkant-Videos automatisch richtig (Rotations-Metadaten).
    // Bilder werden auf max. 1080 x 1920 verkleinert.
    const times = [];
    for (let i = 0; i < count; i++) times.push(+(step * (i + 0.5)).toFixed(3));
    const frames = [];
    for (let i = 0; i < times.length; i++) {
      const file = path.join(outDir, `f${i}.jpg`);
      await run('ffmpeg', [
        '-v', 'error', '-ss', String(times[i]), '-i', videoPath, '-frames:v', '1',
        '-vf', 'scale=w=1080:h=1920:force_original_aspect_ratio=decrease',
        '-q:v', '3', '-y', file,
      ]);
      const buf = await fs.readFile(file);
      frames.push({ time: times[i], dataUrl: 'data:image/jpeg;base64,' + buf.toString('base64') });
    }
    res.json({ duration, frames });
  } catch (err) {
    console.error('Frame-Extraktion fehlgeschlagen:', err.message);
    res.status(500).json({ error: 'Das Video konnte nicht verarbeitet werden.' });
  } finally {
    await fs.rm(videoPath, { force: true });
    await fs.rm(outDir, { recursive: true, force: true });
  }
});

app.use((err, _req, res, _next) => {
  if (err && err.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ error: `Video ist größer als ${MAX_UPLOAD_MB} MB.` });
  }
  console.error(err);
  res.status(500).json({ error: 'Serverfehler.' });
});

app.listen(PORT, () => {
  console.log(`Linke Linse läuft auf http://localhost:${PORT}`);
});
