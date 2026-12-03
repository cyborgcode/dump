export type Id = string;

export interface CourseProfile {
  /** Course or subject name, e.g. "Linear Algebra". Defaults to the folder name. */
  course?: string;
  /** Spoken language code ("auto", "en", "fr", …). */
  language?: string;
  /** Language the notes are written in ("same" = the lecture's language). */
  notesLanguage?: string;
  /** Names, technical terms and jargon the teacher uses. */
  glossary?: string;
}

export interface Folder {
  id: Id;
  parentId: Id | null;
  name: string;
  createdAt: number;
  updatedAt: number;
  profile?: CourseProfile;
  drive?: { id: string; name: string; parentId: string };
}

export type NoteStatus =
  | "recording" // microphone is live
  | "processing" // segments are being transcribed / rebuilt
  | "writing" // notes are being written
  | "ready"
  | "error";

export interface DriveFileRef {
  fileId?: string;
  transcriptId?: string;
  audioId?: string;
  parentId?: string;
  syncedAt?: number;
}

export interface Note {
  id: Id;
  folderId: Id | null;
  title: string;
  /** True once the user renamed the note; generated titles no longer overwrite it. */
  titleLocked: boolean;
  createdAt: number;
  updatedAt: number;
  recordedAt: number;
  durationSec: number;
  status: NoteStatus;
  /** Recording finished (or import done): no more segments will arrive. */
  captureDone: boolean;
  markdown: string;
  notesAt?: number;
  course: string;
  topic: string;
  language: string;
  notesLanguage: string;
  glossary: string;
  error?: string;
  audioMime?: string;
  hasAudio: boolean;
  source: "mic" | "import";
  /** Seconds (in audio time) where recording was interrupted. */
  gaps: number[];
  drive?: DriveFileRef;
}

export type ChunkStatus = "pending" | "transcribed" | "done" | "silent" | "failed";

export interface Chunk {
  id: Id;
  noteId: Id;
  index: number;
  startSec: number;
  durationSec: number;
  wav: Blob | null;
  status: ChunkStatus;
  raw?: string;
  marked?: string;
  clean?: string;
  uncertainty?: number;
  error?: string;
  attempts: number;
  updatedAt: number;
}

/** Chunk without the audio payload, kept in memory for the UI. */
export type ChunkMeta = Omit<Chunk, "wav">;

export interface AudioPart {
  id?: number;
  noteId: Id;
  seq: number;
  blob: Blob;
}

export interface Settings {
  theme: "system" | "light" | "dark";
  language: string;
  notesLanguage: string;
  noiseSuppression: boolean;
  voiceBoost: boolean;
  keepAudio: boolean;
  autoNotes: boolean;
  passcode: string;
  drive: {
    autoSync: boolean;
    format: "markdown" | "gdoc";
    includeTranscript: boolean;
    includeAudio: boolean;
  };
}

export type Selection =
  | { kind: "none" }
  | { kind: "folder"; id: Id }
  | { kind: "note"; id: Id }
  | { kind: "record"; folderId: Id | null };
