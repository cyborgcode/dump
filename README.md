# Dump

Record a class and get short, organized notes, even when the teacher is hard to hear.

Dump is a web app you install on your iPhone's Home Screen. It records the lecture and transcribes it in segments as you go. From the surrounding context it rebuilds words the microphone did not catch cleanly. When the class ends it dumps everything into concise study notes. These include definitions, formulas in LaTeX, methods, examples, things the teacher stressed, and homework and exam hints, with no filler. Every note goes into a folder tree, and the tree can be mirrored to Google Drive.

The interface follows the GNOME Human Interface Guidelines (libadwaita), in light and dark.

## Features

- **Live recording**
  - The audio is cleaned up for speech: a high-pass and low-pass filter, optional voice boost (compression) and noise reduction.
  - It is cut into 20–40 s segments at natural pauses, so words are not split.
- **Speech reconstruction**
  - Each segment is transcribed. Words the recognizer was unsure of are flagged.
  - A language model then restores them from context: the previous transcript, the course, the topic and your vocabulary list.
  - Rebuilt words are highlighted and can be checked in the transcript. Truly lost passages are marked `[inaudible]` instead of being invented.
- **Notes**
  - Short, structured Markdown with headings, bullets, tables and numbered steps.
  - Math rendered with KaTeX, for example $\det(A - \lambda I) = 0$.
  - Can be rewritten with your own instructions, edited by hand, copied, shared or exported.
- **File tree**
  - Folders and subfolders per course, with drag and drop and search.
  - Each folder can hold a course profile (name, spoken language, notes language, vocabulary) that every lecture inside it inherits.
- **Google Drive (optional)**
  - Mirrors the tree into a `Dump` folder in your Drive.
  - Notes are saved as Markdown or Google Docs, optionally with transcripts and audio.
  - Dump only sees the files it creates (`drive.file` scope).
- **Offline-first**
  - Everything is stored on the device (IndexedDB).
  - Segments recorded without a connection wait in a queue and are processed when you are back online.
- **Import**
  - Import an existing recording, such as a Voice Memo or any audio file (m4a, mp3, wav, …).

## How it works

```
iPhone (PWA)                                   Server (Next.js route handlers)
───────────────────────────────────────        ─────────────────────────────────────
mic → filters → 16 kHz → pause-aware     ──▶   /api/transcribe  speech-to-text, flags
segmenter → WAV segments (IndexedDB)            low-confidence words
                                         ──▶   /api/clean       rebuilds unclear speech
queue (retries, offline)                        from context
                                         ──▶   /api/notes       streams the notes
folder tree, notes, transcript, audio
                                         ──▶   /api/google/*    OAuth; refresh token kept
Drive sync (browser → Drive REST API)           in an encrypted, httpOnly cookie
```

API keys stay on the server. Recordings, transcripts and notes stay in the browser's storage. They leave it only when they are sent for processing or when you turn on Drive sync.

## Requirements

- Node.js 20 or newer
- An **Anthropic API key**, which runs the notes engine (reconstruction and note writing)
- A **speech-to-text** key for any OpenAI-compatible `/audio/transcriptions` API:
  - OpenAI with `gpt-4o-transcribe` (default; most accurate, with word confidence)
  - or Groq with `whisper-large-v3` (cheaper and very fast)
- Optional: a Google Cloud OAuth client, for Drive sync

## Setup

```bash
npm install
cp .env.example .env.local   # then fill in the values
npm run dev                  # http://localhost:3000
```

| Variable | Required | Description |
|---|---|---|
| `ANTHROPIC_API_KEY` | yes | Notes engine |
| `TRANSCRIBE_API_KEY` | yes | Speech-to-text provider key |
| `TRANSCRIBE_BASE_URL` | no | Defaults to `https://api.openai.com/v1` |
| `TRANSCRIBE_MODEL` | no | Defaults to `gpt-4o-transcribe` |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | for Drive | OAuth client of type *Web application* |
| `SESSION_SECRET` | for Drive | Random string, 16+ characters (`openssl rand -base64 32`) |
| `APP_PASSCODE` | recommended | Protects your API keys on a public URL; the app asks for it once |
| `DUMP_MODEL`, `DUMP_CLEAN_EFFORT`, `DUMP_NOTES_EFFORT` | no | Notes-engine overrides |
| `PUBLIC_URL` | no | Public origin, if auto-detection behind a proxy is wrong |

### Google Drive

1. In the Google Cloud Console, create a project and enable the **Google Drive API**.
2. Configure the OAuth consent screen and add the scope `.../auth/drive.file`.
3. Create an **OAuth client ID** of type *Web application*. Then add this authorized redirect URI:
   `https://<your-domain>/api/google/callback` (and `http://localhost:3000/api/google/callback` for development).
4. Put the client ID and secret, and a `SESSION_SECRET`, in the environment.
5. In Dump, open **Preferences → Google Drive → Connect**.

While the consent screen is in *Testing* mode, add your Google account as a test user.

## Deploy

Any Node host works. The microphone requires **HTTPS**, except on `localhost`. On Vercel:

1. Import the repository.
2. Add the environment variables above.
3. Deploy.
4. Add the production URL's `/api/google/callback` to the OAuth client.

To run it on your own server instead:

```bash
npm run build && npm start   # port 3000; put it behind an HTTPS reverse proxy
```

## Install on iPhone

1. Open the deployed URL in **Safari**.
2. Tap **Share → Add to Home Screen**.
3. Open Dump from the Home Screen and allow the microphone when asked.

### Tips for good recordings

- **Keep Dump open with the screen on.** iOS stops the microphone of a web app when the phone locks or you switch apps.
  - Dump keeps the screen awake while recording.
  - It shows a banner if recording was interrupted and resumes with one tap. The gap is marked in the transcript.
  - Turning off Auto-Lock (Settings → Display & Brightness) for long classes is the safest option.
- Place the phone as close to the teacher as you can, with the microphone facing them.
- Fill in the **vocabulary** of each course folder: names, jargon and formulas the teacher uses. It is the best way to get them right.
- If you must lock the phone, record with **Voice Memos** and use **Import a Recording…** afterwards. The result is the same.

## Scripts

| Command | Description |
|---|---|
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build and server |
| `npm run typecheck` | TypeScript check |
| `npm run icons` | Re-render the PNG app icons from `public/icons/icon-full.svg` (needs Playwright) |

## Project layout

```
src/app/                 layout, page, global GNOME stylesheet
src/app/api/             transcribe, clean, notes, status, google/{login,callback,token,logout}
src/components/          app screens; adw/ holds the libadwaita-style widgets and icons
src/lib/client/          store, IndexedDB, audio capture and segmenter, processing queue, Drive sync
src/lib/server/          config, prompts, notes engine, speech-to-text, Google OAuth, crypto
public/                  manifest, service worker, audio worklet, icons
```
