# Linke Linse – Story Generator

Web-App für kleine Fraktionsteams: Aus einem ungeschnittenen Hochkant-Video
(MP4 oder MOV) wird in wenigen Klicks eine Instagram-Story (1080 × 1920 PNG)
im Lissi-Design von Die Linke.

## Ablauf

1. **Video wählen:** Datei auf die Seite ziehen.
2. **Standbild wählen:** Die App holt etwa ein Bild pro Sekunde (max. 60) und bewertet jedes Bild.
   - Ist es scharf und gut belichtet?
   - Sind die Augen offen und ist der Mund zu? Das prüft eine Gesichtserkennung (MediaPipe), die direkt im Browser läuft.

   Die 6 besten Bilder stehen vorne.
3. **Gestalten:**
   - **Moment:** Bild für Bild vor- und zurückspringen (±1, ±10 oder per Regler ±3 s). Die Ampel für Schärfe, Augen und Mund wird für jedes Bild neu berechnet.
   - **Format:** Story 9:16 oder Feed 4:5.
   - **Texte:** Headline, Unterzeile und Infotext frei verschieben; sie rasten am 8-Spalten-Raster ein. Größe am Griff oder Regler ändern. Nur Lissi-Farben und Work Sans/Inter.
   - **Störer:** runder Call-to-Action, verschiebbar und skalierbar, beschriftbar in allen CD-Schriften, optional leicht schräg.
   - **Keil:** Hintergrundform, steigend oder fallend, verschiebbar, in Höhe und Farbe einstellbar.
   - **Bild einfärben:** nach dem Lissi-Rezept, also entsättigt und mit einer Palettenfarbe multipliziert.
   - **Farbverläufe:** oben und unten in Schwarz oder Weiß, mit Stärke und Höhe.
   - **Logos:** 15 Varianten (Fraktion, Eda Terkan MdA, Partei), an- und ausschaltbar, frei verschiebbar, in der Größe einstellbar.
   - **Vorlagen:** mitgeliefert sind „Lissi-Standard“, „Statement“ und „Termin“. Eigene Layouts lassen sich speichern; sie liegen im Browser. Als Datei exportieren und importieren, um sie im Team zu teilen.
   - **Warnungen:** wenn Text im Schutzraum des Logos liegt, das Gesicht überdeckt oder in den Bereich ragt, den Instagram überdeckt.
4. **Mehrere Storys:** Mit „+ Weitere Story“ übernimmt eine zweite (bis fünfte) Story die Gestaltung mit einem anderen Bild.
5. **Herunterladen:** einzeln als PNG oder alle zusammen als ZIP.

**Datenschutz:**
- Wenn der Browser das Video selbst lesen kann, verlässt es den Rechner nicht.
- iPhone-Videos (HEVC) kann Chrome oft nicht lesen. Dann schickt die App das Video an den eigenen Server. Der wandelt es mit ffmpeg in ein leichtes MP4 um und löscht Original und Umwandlung sofort danach.
- Die Umwandlung dauert etwa doppelt so lange wie das Video. In Safari am Mac und iPhone entfällt sie.

## Lokal starten

Voraussetzungen: [Node.js](https://nodejs.org) ab Version 20 und ffmpeg (für iPhone-Videos).

ffmpeg auf dem Mac installieren:

```bash
brew install ffmpeg
```

ffmpeg unter Windows installieren:

```bash
winget install ffmpeg
```

Im Projektordner einmalig die Abhängigkeiten installieren:

```bash
npm install
```

Server starten:

```bash
npm start
```

Dann im Browser öffnen: <http://localhost:3000>

Beenden mit `Strg + C` im Terminal.

## Auf Railway veröffentlichen

Das Projekt enthält ein `Dockerfile` (Node 22 + ffmpeg) und eine `railway.json`
mit Healthcheck.

1. Auf [railway.com](https://railway.com) **New Project → Deploy from GitHub repo** wählen und dieses Repository auswählen.
2. Railway erkennt das Dockerfile und baut automatisch. Die Variable `PORT` setzt Railway selbst.
3. Unter **Settings → Networking → Generate Domain** eine öffentliche Adresse erzeugen.

## Test

Der automatische Test spielt den ganzen Ablauf in Chromium durch:
- Standbilder holen und bewerten.
- Text verschieben, skalieren und einrasten lassen.
- Nur CD-Farben und CD-Schriften zulassen.
- Bildgenaues Springen, Störer, Keil, Einfärben, Verläufe, Logos.
- 4:5-Format, Vorlagen, mehrere Storys mit ZIP.
- Warnungen, Zurücksetzen und Download.

Er braucht Playwright:

```bash
npm install --no-save playwright
```

```bash
npx playwright install chromium
```

Testvideos ablegen unter `test/fixtures/test.mp4` und optional `test/fixtures/test.mov`
(Hochkant, mit einer Person, die spricht). Der Ordner ist von Git ausgenommen.

```bash
npm test
```

Die erzeugten Storys liegen danach in `test/output/`.

## Aufbau

| Datei | Inhalt |
| --- | --- |
| `server.js` | Liefert die App aus, `/api/proxy` wandelt Videos per ffmpeg in MP4 um |
| `public/brand.js` | Lissi-Farben, Schriften, Formate, Logos, Raster, Kontrastregeln |
| `public/frames.js` | Video öffnen, Standbilder holen und bewerten (Schärfe, Licht, Augen, Mund, Gesichtsposition) |
| `public/render.js` | Zeichnet die Story; Vorschau und Export nutzen dieselbe Funktion |
| `public/app.js` | Bedienung, Vorlagen, mehrere Storys |
| `public/zip.js` | ZIP-Datei für „Alle herunterladen“ |
| `public/assets/logos/` | Logos (Fraktion, Eda Terkan, Partei) |

Schriften: Work Sans und Inter (SIL Open Font License).
Gesichtserkennung: MediaPipe Face Landmarker (Apache 2.0).
Beides liegt im Projekt, die App lädt nichts von fremden Servern nach.
