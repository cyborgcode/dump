"use client";

import { importAudioFile } from "./audio/importer";
import { LiveRecorder } from "./audio/recorder";
import type { Segment } from "./audio/segmenter";
import { encodeWav, normalize } from "./audio/wav";
import { putAudioPart } from "./db";
import { uid } from "./format";
import { wake } from "./pipeline";
import { useApp } from "./store";
import type { Chunk, Id } from "./types";
import { allowSleep, keepAwake } from "./wakelock";

export interface LectureSetup {
  folderId: Id | null;
  title: string;
  topic: string;
  course: string;
  language: string;
  notesLanguage: string;
  glossary: string;
}

let recorder: LiveRecorder | null = null;

function segmentSaver(noteId: string, indexRef: { value: number }) {
  return async (segment: Segment) => {
    const index = indexRef.value++;
    const chunk: Chunk = {
      id: uid(),
      noteId,
      index,
      startSec: segment.startSec,
      durationSec: segment.durationSec,
      wav: segment.silent ? null : encodeWav(normalize(segment.samples)),
      status: segment.silent ? "silent" : "pending",
      attempts: 0,
      updatedAt: Date.now(),
    };
    await useApp.getState().saveChunk(chunk);
    const note = useApp.getState().notes[noteId];
    if (note) {
      const end = segment.startSec + segment.durationSec;
      if (end > note.durationSec) {
        await useApp.getState().updateNote(noteId, { durationSec: end }, { touch: false });
      }
    }
    wake();
  };
}

function noteFields(setup: LectureSetup) {
  return {
    folderId: setup.folderId,
    topic: setup.topic.trim(),
    course: setup.course.trim(),
    language: setup.language,
    notesLanguage: setup.notesLanguage,
    glossary: setup.glossary.trim(),
    ...(setup.title.trim() ? { title: setup.title.trim(), titleLocked: true } : {}),
  };
}

export function isRecording(): boolean {
  return recorder !== null;
}

/** Starts a live lecture recording. Call from a tap. */
export async function startRecording(setup: LectureSetup): Promise<Id> {
  if (recorder) throw new Error("Already recording.");
  const app = useApp.getState();
  const { settings } = app;
  const note = await app.createNote({ ...noteFields(setup), status: "recording", source: "mic" });
  const index = { value: 0 };
  const save = segmentSaver(note.id, index);
  const archiveOn = settings.keepAudio;

  const rec = new LiveRecorder({
    noiseSuppression: settings.noiseSuppression,
    voiceBoost: settings.voiceBoost,
    keepAudio: archiveOn,
    segmentSec: app.server.pace.segmentSec,
    onSegment: (s) => void save(s),
    onTick: ({ level, elapsed }) => useApp.getState().setLive({ level, elapsed }),
    onArchivePart: (blob, seq, mime) => {
      void putAudioPart({ noteId: note.id, seq, blob });
      const n = useApp.getState().notes[note.id];
      if (n && !n.hasAudio) void useApp.getState().updateNote(note.id, { hasAudio: true, audioMime: mime }, { touch: false });
    },
    onInterrupted: (at) => {
      const n = useApp.getState().notes[note.id];
      if (n) void useApp.getState().updateNote(note.id, { gaps: [...n.gaps, at] }, { touch: false });
      useApp.getState().setLive({ interrupted: true });
    },
    onResumed: () => useApp.getState().setLive({ interrupted: false }),
  });

  try {
    await rec.start();
  } catch (error) {
    await useApp.getState().deleteNote(note.id);
    const name = error instanceof DOMException ? error.name : "";
    if (name === "NotAllowedError" || name === "SecurityError") {
      throw new Error("Microphone access was denied. Allow it in Settings › Safari › Microphone (or the site settings) and try again.");
    }
    if (name === "NotFoundError") throw new Error("No microphone was found.");
    throw new Error("Could not start the microphone.");
  }

  recorder = rec;
  const awake = await keepAwake();
  useApp.getState().setLive({ noteId: note.id, elapsed: 0, level: 0, paused: false, interrupted: false, awake });
  return note.id;
}

export function pauseRecording() {
  if (!recorder) return;
  recorder.pause();
  useApp.getState().setLive({ paused: true, level: 0 });
}

export function resumeRecording() {
  if (!recorder) return;
  recorder.resume();
  useApp.getState().setLive({ paused: false });
}

export async function recoverMicrophone(): Promise<boolean> {
  if (!recorder) return false;
  try {
    await recorder.recover();
    return true;
  } catch {
    return false;
  }
}

/** Stops the recording; processing continues in the background. */
export async function stopRecording(): Promise<Id | null> {
  const rec = recorder;
  const noteId = useApp.getState().live.noteId;
  if (!rec || !noteId) return null;
  recorder = null;
  await rec.stop();
  await allowSleep();
  const app = useApp.getState();
  const note = app.notes[noteId];
  if (note) {
    await app.updateNote(noteId, {
      status: "processing",
      captureDone: true,
      durationSec: Math.max(note.durationSec, rec.elapsed),
    });
  }
  app.setLive({ noteId: null, elapsed: 0, level: 0, paused: false, interrupted: false });
  wake();
  return noteId;
}

/** Imports an audio file (for example a Voice Memo) as a lecture. */
export async function importRecording(
  file: File,
  setup: LectureSetup,
  onProgress: (fraction: number) => void,
): Promise<Id> {
  const app = useApp.getState();
  const note = await app.createNote({
    ...noteFields(setup),
    status: "processing",
    source: "import",
    recordedAt: file.lastModified || Date.now(),
    ...(setup.title.trim() ? {} : { title: file.name.replace(/\.[^.]+$/, "") }),
  });
  const index = { value: 0 };
  const save = segmentSaver(note.id, index);
  try {
    const seconds = await importAudioFile(file, save, onProgress, app.server.pace.segmentSec);
    if (useApp.getState().settings.keepAudio) {
      await putAudioPart({ noteId: note.id, seq: 0, blob: file });
    }
    await useApp.getState().updateNote(note.id, {
      captureDone: true,
      durationSec: seconds,
      hasAudio: useApp.getState().settings.keepAudio,
      audioMime: file.type || "audio/mp4",
    });
    wake();
    return note.id;
  } catch {
    await useApp.getState().deleteNote(note.id);
    throw new Error("This file could not be decoded. Try an .m4a, .mp3 or .wav recording.");
  }
}
