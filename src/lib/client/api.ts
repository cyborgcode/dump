import { useApp, type ServerStatus } from "./store";

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    /** Seconds the server asked us to wait (rate limits). */
    public retryAfter?: number,
  ) {
    super(message);
  }
  /** Worth retrying later (network trouble, rate limits, server hiccups). */
  get transient(): boolean {
    return this.status === 0 || this.status === 429 || this.status === 408 || this.status >= 500;
  }
}

function headers(extra?: Record<string, string>): Record<string, string> {
  const passcode = useApp.getState().settings.passcode;
  return { ...(passcode ? { "x-dump-passcode": passcode } : {}), ...extra };
}

async function failure(res: Response): Promise<ApiError> {
  let message = `Request failed (${res.status})`;
  try {
    const body = (await res.json()) as { error?: string };
    if (body.error) message = body.error;
  } catch {
    /* ignore */
  }
  if (res.status === 401) useApp.getState().setServer({ passcodeOk: false });
  const wait = Number(res.headers.get("retry-after"));
  return new ApiError(message, res.status, Number.isFinite(wait) && wait > 0 ? wait : undefined);
}

async function request(input: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(input, init);
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError("You appear to be offline.", 0);
  }
}

export async function fetchStatus(): Promise<void> {
  const set = useApp.getState().setServer;
  try {
    const res = await fetch("/api/status", { headers: headers(), cache: "no-store" });
    const body = (await res.json()) as Partial<ServerStatus>;
    set({
      loaded: true,
      reachable: true,
      passcodeRequired: Boolean(body.passcodeRequired),
      passcodeOk: body.passcodeOk !== false,
      ...(body.features ? { features: body.features } : {}),
      ...(body.providers ? { providers: body.providers } : {}),
      ...(body.pace ? { pace: body.pace } : {}),
    });
  } catch {
    set({ loaded: true, reachable: false });
  }
}

export async function transcribeSegment(
  wav: Blob,
  opts: { language?: string; prompt?: string; signal?: AbortSignal },
): Promise<{ text: string; marked: string; uncertainty: number }> {
  const form = new FormData();
  form.append("audio", wav, "segment.wav");
  if (opts.language && opts.language !== "auto") form.append("language", opts.language);
  if (opts.prompt) form.append("prompt", opts.prompt);
  const res = await request("/api/transcribe", { method: "POST", body: form, headers: headers(), signal: opts.signal });
  if (!res.ok) throw await failure(res);
  return (await res.json()) as { text: string; marked: string; uncertainty: number };
}

/** Rebuilds consecutive segments in one request; returns one text per segment ("" = no speech). */
export async function cleanSegments(
  body: {
    segments: { start: string; text: string }[];
    previous: string;
    course: string;
    topic: string;
    glossary: string;
    language: string;
  },
  signal?: AbortSignal,
): Promise<string[]> {
  const res = await request("/api/clean", {
    method: "POST",
    headers: headers({ "Content-Type": "application/json" }),
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) throw await failure(res);
  const texts = ((await res.json()) as { texts?: unknown }).texts;
  if (!Array.isArray(texts) || texts.length !== body.segments.length) throw new ApiError("Unexpected answer from the server.", 502);
  return texts.map((t) => (typeof t === "string" ? t : ""));
}

/** Streams generated notes; calls onText with the full text so far. */
export interface NotesRequest {
  transcript: string;
  course: string;
  topic: string;
  glossary: string;
  notesLanguage: string;
  date: string;
  durationMin: number;
  extra?: string;
  /** "full" (default), one "part" of a long lecture, or a "merge" of partial notes. */
  mode?: "full" | "part" | "merge";
  index?: number;
  count?: number;
  partials?: string[];
  final?: boolean;
}

export async function writeNotes(
  body: NotesRequest,
  onText: (full: string) => void,
  signal?: AbortSignal,
): Promise<string> {
  const res = await request("/api/notes", {
    method: "POST",
    headers: headers({ "Content-Type": "application/json" }),
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.body) throw await failure(res);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let text = "";
  let done = false;
  try {
    for (;;) {
      const { value, done: end } = await reader.read();
      if (end) break;
      buffer += decoder.decode(value, { stream: true });
      let nl: number;
      while ((nl = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line) continue;
        const msg = JSON.parse(line) as { t?: string; done?: boolean; error?: string; status?: number };
        if (msg.error) throw new ApiError(msg.error, msg.status === 429 ? 429 : 502);
        if (msg.t) {
          text += msg.t;
          onText(text);
        }
        if (msg.done) done = true;
      }
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError("The connection dropped while writing notes.", 0);
  }
  if (!done) throw new ApiError("The connection dropped while writing notes.", 0);
  return text;
}
