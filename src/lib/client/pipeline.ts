"use client";

import { ApiError, cleanSegment, transcribeSegment, writeNotes } from "./api";
import { getChunk } from "./db";
import { scheduleDriveSync } from "./drive";
import { assembleTranscript, clock, extractTitle, languageName } from "./format";
import { useApp } from "./store";
import type { Chunk, ChunkMeta, Note } from "./types";

const MAX_ATTEMPTS = 6;

let running = false;
let again = false;
const retryAt = new Map<string, number>();
const attempts = new Map<string, number>();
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
    const next = chunks.find((c) => !terminal(c));
    try {
      if (next?.status === "pending") {
        await transcribe(note, next, chunks);
        return true;
      }
      if (next?.status === "transcribed") {
        await rebuild(note, next, chunks);
        return true;
      }
      if (!next && note.captureDone && note.status === "processing") {
        if (useApp.getState().settings.autoNotes) await generateNotes(note.id);
        else await useApp.getState().updateNote(note.id, { status: "ready" }, { touch: false });
        return true;
      }
    } catch (error) {
      if (handleError(note, next, error)) return false;
      return true;
    }
  }
  if (nextRetry < Infinity) wakeAt(nextRetry);
  return false;
}

/** Returns true when the whole queue should stop (needs the user). */
function handleError(note: Note, chunk: ChunkMeta | undefined, error: unknown): boolean {
  const state = useApp.getState();
  if (!(error instanceof ApiError)) {
    console.error(error);
    retryAt.set(note.id, Date.now() + 15_000);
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
  const key = chunk?.id ?? note.id;
  const n = (attempts.get(key) ?? 0) + 1;
  attempts.set(key, n);
  if (error.transient && n < MAX_ATTEMPTS) {
    const delay = Math.min(60_000, 2000 * 2 ** (n - 1));
    retryAt.set(note.id, Date.now() + delay);
    wakeAt(Date.now() + delay);
    return false;
  }
  attempts.delete(key);
  if (chunk) {
    void markChunk(chunk.id, { status: "failed", error: error.message });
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

async function rebuild(note: Note, meta: ChunkMeta, chunks: ChunkMeta[]) {
  const chunk = await getChunk(meta.id);
  if (!chunk) return;
  const before = assembleTranscript(
    chunks.filter((c) => c.index < chunk.index),
    note,
  );
  const text = await cleanSegment({
    segment: chunk.marked || chunk.raw || "",
    previous: before.slice(-2500),
    course: note.course,
    topic: note.topic,
    glossary: note.glossary,
    language: languageName(note.language) || "auto-detect",
    start: clock(chunk.startSec),
  });
  if (!exists(note.id)) return;
  attempts.delete(chunk.id);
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
  await state.updateNote(noteId, { status: "writing", error: undefined }, { touch: false });

  let lastPaint = 0;
  try {
    const text = await writeNotes(
      {
        transcript,
        course: note.course,
        topic: note.topic,
        glossary: note.glossary,
        notesLanguage: note.notesLanguage,
        date: new Date(note.recordedAt).toDateString(),
        durationMin: Math.round(note.durationSec / 60),
        extra,
      },
      (full) => {
        const now = performance.now();
        if (now - lastPaint < 120) return;
        lastPaint = now;
        void useApp.getState().updateNote(noteId, { markdown: full }, { touch: false, persist: false });
      },
      controller.signal,
    );
    if (!exists(noteId)) return;
    const current = useApp.getState().notes[noteId];
    const title = extractTitle(text);
    await useApp.getState().updateNote(noteId, {
      markdown: text.trim(),
      status: "ready",
      notesAt: Date.now(),
      title: !current.titleLocked && title ? title : current.title,
      error: undefined,
    });
    retryAt.delete(noteId);
    scheduleDriveSync();
  } catch (error) {
    if (!exists(noteId)) return;
    if (error instanceof DOMException && error.name === "AbortError") {
      await useApp.getState().updateNote(noteId, { status: "ready" }, { touch: false });
      return;
    }
    const message = error instanceof Error ? error.message : "Could not write notes.";
    const transient = error instanceof ApiError && error.transient;
    const n = (attempts.get(noteId) ?? 0) + 1;
    attempts.set(noteId, n);
    if (transient && n < MAX_ATTEMPTS) {
      // Back to the queue; it will try again when the connection is back.
      await useApp.getState().updateNote(noteId, { status: "processing", error: message }, { touch: false });
      const delay = Math.min(60_000, 3000 * 2 ** (n - 1));
      retryAt.set(noteId, Date.now() + delay);
      wakeAt(Date.now() + delay);
    } else {
      attempts.delete(noteId);
      await useApp.getState().updateNote(noteId, { status: "error", error: message }, { touch: false });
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
  const note = useApp.getState().notes[noteId];
  if (note && (note.status === "ready" || note.status === "error")) {
    await useApp.getState().updateNote(noteId, { status: "processing", error: undefined }, { touch: false });
  }
  wake();
}

/** Re-queues a note whose processing stopped with an error. */
export async function resume(noteId: string) {
  retryAt.delete(noteId);
  attempts.delete(noteId);
  await useApp.getState().updateNote(noteId, { status: "processing", error: undefined }, { touch: false });
  wake();
}
