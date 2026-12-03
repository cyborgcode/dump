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
- Two free API keys, no credit card needed:
  - **Groq** for speech-to-text (Whisper): [console.groq.com/keys](https://console.groq.com/keys)
  - **Gemini** for transcript repair and notes: [aistudio.google.com/apikey](https://aistudio.google.com/apikey)
- Optional: a Google Cloud OAuth client, for Drive sync

## Free setup

```bash
npm install
cp .env.example .env.local   # put GROQ_API_KEY and GEMINI_API_KEY in it
npm run dev                  # http://localhost:3000
```

The defaults are tuned for the free plans:

| Step | Service | How Dump stays inside the free limits |
|---|---|---|
| Speech-to-text | Groq `whisper-large-v3` | Sends about 75 s of audio per request (50–100 s, cut at pauses), so a 90-minute class takes about 70 requests. Groq's free plan covers several hours of audio a day. |
| Transcript repair | Gemini `gemini-flash-lite-latest` | Flash-Lite has the most free requests per day of the Gemini models. Dump repairs about 2.5 minutes of speech per request, roughly 35 requests per class. |
| Notes | Gemini `gemini-flash-lite-latest` | One request per lecture; the whole transcript fits in Gemini's context. |

When a free limit is reached, Dump does not lose anything. The recording continues, segments wait on the phone, and processing resumes by itself when the provider allows it again; the banner says when the next try is. **Try Now** retries immediately.

Good to know about the free plans:

- **Limits change often.** Your project's current numbers are on the Groq console's *Limits* page and on Google AI Studio's rate-limit page.
- **Privacy.** Google may use what you send to Gemini's free tier to improve its products. Use a paid key, or a local model (below), for recordings you want to keep private.
- **With only a Groq key**, Groq also does the repair and the notes (`openai/gpt-oss-120b`). Its free plan has a small per-minute token budget, so Dump splits long lectures into parts, writes notes per part, and merges them. That is slower, but it works.
- **Better notes on a free key:** set `GEMINI_NOTES_MODEL` to a stronger Flash model for the notes only. It has fewer free requests per day, but notes need just one request per lecture.

### All settings

| Variable | Description |
|---|---|
| `GROQ_API_KEY` | Free speech-to-text (and fallback for the text steps) |
| `GEMINI_API_KEY` | Free transcript repair and notes |
| `GEMINI_MODEL`, `GEMINI_NOTES_MODEL`, `GROQ_STT_MODEL`, `GROQ_MODEL` | Model overrides |
| `ANTHROPIC_API_KEY` | Paid alternative for repair and notes; used first when set (`DUMP_MODEL`, `DUMP_CLEAN_EFFORT`, `DUMP_NOTES_EFFORT`) |
| `TRANSCRIBE_API_KEY`, `TRANSCRIBE_BASE_URL`, `TRANSCRIBE_MODEL` | Any OpenAI-compatible speech-to-text API, e.g. OpenAI `gpt-4o-transcribe` |
| `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL` | Any OpenAI-compatible chat API, e.g. OpenRouter or a local Ollama (`http://localhost:11434/v1`) |
| `CLEAN_PROVIDER`, `NOTES_PROVIDER` | Force a provider per step: `anthropic`, `gemini`, `groq` or `custom` |
| `SEGMENT_SECONDS`, `CLEAN_BATCH_SECONDS`, `NOTES_MAX_INPUT_TOKENS` | Request pacing (see `.env.example`) |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Drive: OAuth client of type *Web application* |
| `SESSION_SECRET` | Drive: random string, 16+ characters (`openssl rand -base64 32`) |
| `APP_PASSCODE` | Recommended on a public URL, so nobody else uses your quota; the app asks for it once |
| `PUBLIC_URL` | Public origin, if auto-detection behind a proxy is wrong |

Preferences → Server shows which service does each step.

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
src/lib/server/          config, prompts, model providers (Gemini, Groq, Anthropic, OpenAI-compatible), speech-to-text, Google OAuth, crypto
public/                  manifest, service worker, audio worklet, icons
```
