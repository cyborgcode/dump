"use client";

import { ApiError, cleanSegments, transcribeSegment, writeNotes, type NotesRequest } from "./api";
import { getChunk, kvDelete, kvGet, kvSet } from "./db";
import { scheduleDriveSync } from "./drive";
import { assembleTranscript, clock, extractTitle, languageName, replaceLeadingTitle, shortTitle } from "./format";
import { useApp } from "./store";
import type { Chunk, ChunkMeta, Note } from "./types";

const MAX_ATTEMPTS = 6;
/** Most segments repaired in one request. */
const MAX_BATCH = 12;
/** Rough characters per token, kept low so slices stay under the provider's budget. */
const CHARS_PER_TOKEN = 3.2;

let running = false;
let again = false;
const retryAt = new Map<string, number>();
const attempts = new Map<string, number>();
/** Consecutive rate-limit answers per note, for a growing wait. */
const limited = new Map<string, number>();
const writing = new Map<string, AbortController>();
let timer: ReturnType<typeof setTimeout> | null = null;

/** Starts (or nudges) the background queue. Safe to call often. */
export function wake() {
  again = true;
  if (!running) void loop();
}

function wakeAt(ts: number) {
  const delay = Math.max(250, ts - Date.now());
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    wake();
  }, delay);
}

async function loop() {
  running = true;
  try {
    while (again) {
      again = false;
      while (await step()) {
        /* keep going while there is work */
      }
    }
  } finally {
    running = false;
  }
}

function exists(noteId: string): boolean {
  return Boolean(useApp.getState().notes[noteId]);
}

async function chunksOf(noteId: string): Promise<ChunkMeta[]> {
  const state = useApp.getState();
  if (!state.chunks[noteId]) await state.loadChunks(noteId);
  return useApp.getState().chunks[noteId] ?? [];
}

const terminal = (c: ChunkMeta) => c.status === "done" || c.status === "silent" || c.status === "failed";

/**
 * Transcribed segments waiting for repair that should be sent now, or null to keep collecting.
 * On free plans the server asks for batches (cleanBatchSec) so a lecture needs fewer requests.
 */
function repairBatch(note: Note, chunks: ChunkMeta[]): ChunkMeta[] | null {
  const first = chunks.findIndex((c) => !terminal(c));
  if (first < 0 || chunks[first].status !== "transcribed") return null;
  const batchSec = useApp.getState().server.pace.cleanBatchSec;
  const run: ChunkMeta[] = [];
  let seconds = 0;
  for (let i = first; i < chunks.length; i++) {
    const c = chunks[i];
    if (c.status === "silent") continue;
    if (c.status !== "transcribed") break;
    run.push(c);
    seconds += c.durationSec;
    if (run.length >= MAX_BATCH || seconds >= batchSec) return run;
  }
  const morePending = chunks.some((c) => c.status === "pending");
  // End of the lecture: send what is left.
  if (note.captureDone && !morePending) return run;
  return null;
}

async function step(): Promise<boolean> {
  const state = useApp.getState();
  if (!state.online || !state.server.passcodeOk) return false;

  const active = Object.values(state.notes)
    .filter((n) => n.status === "recording" || n.status === "processing")
    .sort((a, b) => a.createdAt - b.createdAt);

  let nextRetry = Infinity;
  for (const note of active) {
    const wait = retryAt.get(note.id) ?? 0;
    if (wait > Date.now()) {
      nextRetry = Math.min(nextRetry, wait);
      continue;
    }
    const chunks = await chunksOf(note.id);
    const batch = repairBatch(note, chunks);
    const pending = chunks.find((c) => c.status === "pending");
    const open = chunks.some((c) => !terminal(c));
    try {
      if (batch?.length) {
        await repair(note, batch, chunks);
        return true;
      }
      if (pending) {
        await transcribe(note, pending, chunks);
        return true;
      }
      if (!open && note.captureDone && note.status === "processing") {
        if (useApp.getState().settings.autoNotes) await generateNotes(note.id);
        else await useApp.getState().updateNote(note.id, { status: "ready" }, { touch: false });
        return true;
      }
    } catch (error) {
      if (handleError(note, batch ?? (pending ? [pending] : []), error)) return false;
      return true;
    }
  }
  if (nextRetry < Infinity) wakeAt(nextRetry);
  return false;
}

function minutes(seconds: number): string {
  if (seconds < 45) return "in a few seconds";
  if (seconds < 90) return "in about a minute";
  if (seconds < 3600) return `in about ${Math.round(seconds / 60)} min`;
  return `in about ${Math.round(seconds / 3600)} h`;
}

/** Schedules a retry after a rate limit. Returns the wait in seconds. */
function backOffForLimit(noteId: string, error: ApiError): number {
  const n = (limited.get(noteId) ?? 0) + 1;
  limited.set(noteId, n);
  // Honour the provider's own delay first, then wait longer each time the limit is hit again.
  const growing = n === 1 ? 5 : Math.min(30 * 60, 15 * 2 ** (n - 2));
  const seconds = Math.max(5, Math.min(6 * 3600, Math.max(error.retryAfter ?? 0, growing)));
  retryAt.set(noteId, Date.now() + seconds * 1000);
  wakeAt(Date.now() + seconds * 1000);
  useApp.getState().setNotice(noteId, `${error.message} Next try ${minutes(seconds)}.`);
  return seconds;
}

function clearLimit(noteId: string) {
  if (limited.delete(noteId)) useApp.getState().setNotice(noteId, null);
}

/** Returns true when the whole queue should stop (needs the user). */
function handleError(note: Note, chunks: ChunkMeta[], error: unknown): boolean {
  const state = useApp.getState();
  if (!(error instanceof ApiError)) {
    console.error(error);
    retryAt.set(note.id, Date.now() + 15_000);
    wakeAt(Date.now() + 15_000);
    return false;
  }
  if (error.status === 401) {
    state.openDialog({ kind: "passcode" });
    return true;
  }
  if (error.status === 503) {
    void state.updateNote(note.id, { status: "error", error: error.message }, { touch: false });
    return false;
  }
  if (error.status === 429) {
    // Free plans run out often; wait for the quota instead of giving up.
    backOffForLimit(note.id, error);
    return false;
  }
  const key = chunks[0]?.id ?? note.id;
  const n = (attempts.get(key) ?? 0) + 1;
  attempts.set(key, n);
  if (error.transient && n < MAX_ATTEMPTS) {
    const delay = Math.min(60_000, 2000 * 2 ** (n - 1));
    retryAt.set(note.id, Date.now() + delay);
    wakeAt(Date.now() + delay);
    return false;
  }
  attempts.delete(key);
  if (chunks.length) {
    // The raw text of a failed segment is still used for the notes.
    for (const c of chunks) void markChunk(c.id, { status: "failed", error: error.message });
  } else {
    void state.updateNote(note.id, { status: "error", error: error.message }, { touch: false });
  }
  return false;
}

async function markChunk(id: string, patch: Partial<Chunk>) {
  const chunk = await getChunk(id);
  if (!chunk || !exists(chunk.noteId)) return;
  await useApp.getState().saveChunk({ ...chunk, ...patch, updatedAt: Date.now() });
}

function sttPrompt(note: Note, previousText: string): string {
  const context = [note.course, note.topic, note.glossary].filter(Boolean).join(". ");
  const tail = previousText.slice(-400);
  return `${context ? context + ". " : ""}${tail}`.slice(-900);
}

async function transcribe(note: Note, meta: ChunkMeta, chunks: ChunkMeta[]) {
  const chunk = await getChunk(meta.id);
  if (!chunk) return;
  if (!chunk.wav) {
    await useApp.getState().saveChunk({ ...chunk, status: "silent", updatedAt: Date.now() });
    return;
  }
  const previous = chunks
    .filter((c) => c.index < chunk.index)
    .map((c) => c.raw ?? "")
    .join(" ");
  const result = await transcribeSegment(chunk.wav, { language: note.language, prompt: sttPrompt(note, previous) });
  if (!exists(note.id)) return;
  attempts.delete(chunk.id);
  clearLimit(note.id);
  await useApp.getState().saveChunk({
    ...chunk,
    raw: result.text,
    marked: result.marked,
    uncertainty: result.uncertainty,
    status: result.text.trim() ? "transcribed" : "silent",
    error: undefined,
    updatedAt: Date.now(),
  });
}

/** Rebuilds unclear speech in consecutive segments with one request. */
async function repair(note: Note, batch: ChunkMeta[], chunks: ChunkMeta[]) {
  const first = batch[0];
  const before = assembleTranscript(
    chunks.filter((c) => c.index < first.index),
    note,
  );
  const texts = await cleanSegments({
    segments: batch.map((c) => ({ start: clock(c.startSec), text: c.marked || c.raw || "" })),
    previous: before.slice(-2500),
    course: note.course,
    topic: note.topic,
    glossary: note.glossary,
    language: languageName(note.language) || "auto-detect",
  });
  if (!exists(note.id)) return;
  attempts.delete(first.id);
  clearLimit(note.id);
  for (let i = 0; i < batch.length; i++) {
    const chunk = await getChunk(batch[i].id);
    if (!chunk) continue;
    const text = texts[i] ?? "";
    await useApp.getState().saveChunk({
      ...chunk,
      clean: text,
      status: text ? "done" : "silent",
      error: undefined,
      // The segment audio is no longer needed once its text is final.
      wav: null,
      updatedAt: Date.now(),
    });
  }
}

/** Splits a long transcript at paragraph (then sentence) boundaries into slices under the token budget. */
export function splitTranscript(text: string, maxTokens: number): string[] {
  const maxChars = Math.max(2000, Math.floor(maxTokens * CHARS_PER_TOKEN));
  if (text.length <= maxChars) return [text];
  const pieces: string[] = [];
  for (const para of text.split(/\n{2,}/)) {
    if (para.length <= maxChars) {
      pieces.push(para);
      continue;
    }
    let cur = "";
    for (const sentence of para.split(/(?<=[.!?…])\s+/)) {
      if (cur && cur.length + sentence.length + 1 > maxChars) {
        pieces.push(cur);
        cur = "";
      }
      cur = cur ? `${cur} ${sentence}` : sentence;
      while (cur.length > maxChars) {
        pieces.push(cur.slice(0, maxChars));
        cur = cur.slice(maxChars);
      }
    }
    if (cur) pieces.push(cur);
  }
  const parts: string[] = [];
  let cur = "";
  for (const piece of pieces) {
    if (cur && cur.length + piece.length + 2 > maxChars) {
      parts.push(cur);
      cur = "";
    }
    cur = cur ? `${cur}\n\n${piece}` : piece;
  }
  if (cur) parts.push(cur);
  return parts;
}

function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36) + ":" + text.length;
}

interface PartialCache {
  key: string;
  parts: (string | null)[];
}

/**
 * Notes for a lecture longer than the provider's per-request budget: notes per slice
 * (saved as they arrive, so a reload or a rate limit loses nothing), then merged.
 */
async function partialNotes(
  noteId: string,
  base: NotesRequest,
  slices: string[],
  maxTokens: number,
  signal: AbortSignal,
): Promise<string[]> {
  const cacheKey = `notes-parts:${noteId}`;
  const key = hash([base.transcript, base.extra ?? "", base.notesLanguage, maxTokens].join("\u0000"));
  const cached = await kvGet<PartialCache>(cacheKey);
  const cache: PartialCache = cached?.key === key ? cached : { key, parts: slices.map(() => null) };

  for (let i = 0; i < slices.length; i++) {
    if (cache.parts[i]) continue;
    useApp.getState().setNotice(noteId, `Reading the lecture — part ${i + 1} of ${slices.length}`);
    const text = await writeNotes({ ...base, transcript: slices[i], mode: "part", index: i + 1, count: slices.length }, () => {}, signal);
    cache.parts[i] = text.trim();
    await kvSet(cacheKey, cache);
  }

  // Merge groups of partial notes until everything fits in one final request.
  let partials = cache.parts.map((p) => p ?? "");
  const budget = Math.max(2000, maxTokens) * CHARS_PER_TOKEN;
  while (partials.join("\n\n").length > budget && partials.length > 1) {
    const groups: string[][] = [];
    let group: string[] = [];
    let size = 0;
    for (const p of partials) {
      if (group.length && size + p.length > budget) {
        groups.push(group);
        group = [];
        size = 0;
      }
      group.push(p);
      size += p.length;
    }
    if (group.length) groups.push(group);
    if (groups.every((g) => g.length === 1)) break;
    const next: string[] = [];
    for (let g = 0; g < groups.length; g++) {
      if (groups[g].length === 1) {
        next.push(groups[g][0]);
        continue;
      }
      useApp.getState().setNotice(noteId, `Combining the notes — group ${g + 1} of ${groups.length}`);
      const merged = await writeNotes({ ...base, transcript: "", mode: "merge", partials: groups[g], final: false }, () => {}, signal);
      next.push(merged.trim());
    }
    partials = next;
  }
  return partials;
}

/** Writes (or rewrites) the notes of a lecture from its transcript. */
export async function generateNotes(noteId: string, extra?: string): Promise<void> {
  if (writing.has(noteId)) return;
  const state = useApp.getState();
  const note = state.notes[noteId];
  if (!note) return;
  const chunks = await chunksOf(noteId);
  const transcript = assembleTranscript(chunks, note);
  if (!transcript.trim()) {
    await state.updateNote(noteId, {
      status: "ready",
      error: "No speech was captured in this recording.",
    });
    return;
  }

  const controller = new AbortController();
  writing.set(noteId, controller);
  // Shown again if writing stops halfway, instead of a half-written stream.
  const previousMarkdown = note.markdown;
  await state.updateNote(noteId, { status: "writing", error: undefined }, { touch: false });

  const base: NotesRequest = {
    transcript,
    course: note.course,
    topic: note.topic,
    glossary: note.glossary,
    notesLanguage: note.notesLanguage,
    date: new Date(note.recordedAt).toDateString(),
    durationMin: Math.round(note.durationSec / 60),
    extra,
  };
  const maxTokens = state.server.pace.notesMaxTokens;
  const slices = maxTokens > 0 ? splitTranscript(transcript, maxTokens) : [transcript];

  let lastPaint = 0;
  const paint = (full: string) => {
    const now = performance.now();
    if (now - lastPaint < 120) return;
    lastPaint = now;
    void useApp.getState().updateNote(noteId, { markdown: full }, { touch: false, persist: false });
  };

  try {
    let text: string;
    if (slices.length === 1) {
      useApp.getState().setNotice(noteId, null);
      text = await writeNotes(base, paint, controller.signal);
    } else {
      const partials = await partialNotes(noteId, base, slices, maxTokens, controller.signal);
      useApp.getState().setNotice(noteId, "Putting the notes together");
      text = await writeNotes({ ...base, transcript: "", mode: "merge", partials, final: true }, paint, controller.signal);
      await kvDelete(`notes-parts:${noteId}`);
    }
    if (!exists(noteId)) return;
    const current = useApp.getState().notes[noteId];
    const full = extractTitle(text);
    const folder = current.folderId ? useApp.getState().folders[current.folderId] : undefined;
    const title = full ? shortTitle(full, [current.course, folder?.name ?? ""]) : null;
    if (full && title && title !== full) text = replaceLeadingTitle(text, title);
    await useApp.getState().updateNote(noteId, {
      markdown: text.trim(),
      status: "ready",
      notesAt: Date.now(),
      title: !current.titleLocked && title ? title : current.title,
      error: undefined,
    });
    retryAt.delete(noteId);
    attempts.delete(noteId);
    limited.delete(noteId);
    useApp.getState().setNotice(noteId, null);
    scheduleDriveSync();
  } catch (error) {
    if (!exists(noteId)) return;
    const restore = { markdown: previousMarkdown };
    if (error instanceof DOMException && error.name === "AbortError") {
      useApp.getState().setNotice(noteId, null);
      await useApp.getState().updateNote(noteId, { status: "ready", ...restore }, { touch: false });
      return;
    }
    const message = error instanceof Error ? error.message : "Could not write notes.";
    if (error instanceof ApiError && error.status === 429) {
      // Back to the queue until the free quota allows another request.
      await useApp.getState().updateNote(noteId, { status: "processing", error: undefined, ...restore }, { touch: false });
      backOffForLimit(noteId, error);
      return;
    }
    useApp.getState().setNotice(noteId, null);
    const transient = error instanceof ApiError && error.transient;
    const n = (attempts.get(noteId) ?? 0) + 1;
    attempts.set(noteId, n);
    if (transient && n < MAX_ATTEMPTS) {
      // Back to the queue; it will try again when the connection is back.
      await useApp.getState().updateNote(noteId, { status: "processing", error: message, ...restore }, { touch: false });
      const delay = Math.min(60_000, 3000 * 2 ** (n - 1));
      retryAt.set(noteId, Date.now() + delay);
      wakeAt(Date.now() + delay);
    } else {
      attempts.delete(noteId);
      await useApp.getState().updateNote(noteId, { status: "error", error: message, ...restore }, { touch: false });
      if (error instanceof ApiError && error.status === 401) useApp.getState().openDialog({ kind: "passcode" });
    }
  } finally {
    writing.delete(noteId);
  }
}

export function cancelNotes(noteId: string) {
  writing.get(noteId)?.abort();
}

/** Puts failed segments of a note back in the queue. */
export async function retryFailed(noteId: string) {
  const chunks = await chunksOf(noteId);
  for (const meta of chunks.filter((c) => c.status === "failed")) {
    const chunk = await getChunk(meta.id);
    if (!chunk) continue;
    const status = chunk.raw ? "transcribed" : chunk.wav ? "pending" : "failed";
    await useApp.getState().saveChunk({ ...chunk, status, error: undefined, attempts: 0, updatedAt: Date.now() });
  }
  retryAt.delete(noteId);
  limited.delete(noteId);
  useApp.getState().setNotice(noteId, null);
  const note = useApp.getState().notes[noteId];
  if (note && (note.status === "ready" || note.status === "error")) {
    await useApp.getState().updateNote(noteId, { status: "processing", error: undefined }, { touch: false });
  }
  wake();
}

/** Re-queues a note whose processing stopped with an error, or retries now instead of waiting. */
export async function resume(noteId: string) {
  retryAt.delete(noteId);
  attempts.delete(noteId);
  limited.delete(noteId);
  useApp.getState().setNotice(noteId, null);
  await useApp.getState().updateNote(noteId, { status: "processing", error: undefined }, { touch: false });
  wake();
}
