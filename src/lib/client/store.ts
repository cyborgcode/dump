"use client";

import { create } from "zustand";
import * as store from "./db";
import { defaultTitle, extractTitle, replaceLeadingTitle, shortTitle, TITLE_MAX, uid } from "./format";
import type { Chunk, ChunkMeta, CourseProfile, Folder, Id, Note, Selection, Settings } from "./types";

const SETTINGS_KEY = "dump.settings";
const TOMBSTONES_KEY = "dump.drive.tombstones";

export const DEFAULT_SETTINGS: Settings = {
  theme: "system",
  language: "auto",
  notesLanguage: "same",
  noiseSuppression: true,
  voiceBoost: true,
  keepAudio: true,
  autoNotes: true,
  passcode: "",
  drive: { autoSync: true, format: "markdown", includeTranscript: true, includeAudio: false },
};

function loadSettings(): Settings {
  if (typeof localStorage === "undefined") return DEFAULT_SETTINGS;
  try {
    const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "{}") as Partial<Settings>;
    return { ...DEFAULT_SETTINGS, ...raw, drive: { ...DEFAULT_SETTINGS.drive, ...(raw.drive ?? {}) } };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export interface Toast {
  id: string;
  title: string;
  action?: { label: string; run: () => void };
}

export interface ServerStatus {
  loaded: boolean;
  reachable: boolean;
  passcodeRequired: boolean;
  passcodeOk: boolean;
  features: { llm: boolean; stt: boolean; drive: boolean };
  /** Which service does each step, e.g. "Groq · whisper-large-v3". */
  providers: { stt: string | null; clean: string | null; notes: string | null };
  /** Request pacing suited to the server's providers (free plans need fewer, larger requests). */
  pace: { segmentSec: number; cleanBatchSec: number; notesMaxTokens: number };
}

export interface DriveState {
  connected: boolean;
  email: string;
  syncing: boolean;
  lastSync?: number;
  error?: string;
}

export interface LiveState {
  noteId: Id | null;
  elapsed: number;
  level: number;
  paused: boolean;
  interrupted: boolean;
  /** Screen wake lock granted. */
  awake: boolean;
}

interface AppState {
  ready: boolean;
  folders: Record<Id, Folder>;
  notes: Record<Id, Note>;
  chunks: Record<Id, ChunkMeta[]>;
  selection: Selection;
  expanded: Record<Id, boolean>;
  settings: Settings;
  toasts: Toast[];
  server: ServerStatus;
  drive: DriveState;
  live: LiveState;
  online: boolean;
  dialog: null | { kind: "preferences" } | { kind: "passcode" } | { kind: "about" };
  /** Short live status per note while it is processed (rate-limit waits, "part 2 of 5"…). Not saved. */
  notices: Record<Id, string>;

  init: () => Promise<void>;
  select: (selection: Selection) => void;
  toggleExpanded: (id: Id, value?: boolean) => void;
  setSettings: (patch: Partial<Settings>) => void;
  toast: (title: string, action?: Toast["action"]) => void;
  dismissToast: (id: string) => void;
  setServer: (status: Partial<ServerStatus>) => void;
  setDrive: (state: Partial<DriveState>) => void;
  setLive: (state: Partial<LiveState>) => void;
  setOnline: (online: boolean) => void;
  openDialog: (dialog: AppState["dialog"]) => void;
  setNotice: (noteId: Id, text: string | null) => void;

  createFolder: (name: string, parentId: Id | null) => Promise<Folder>;
  updateFolder: (id: Id, patch: Partial<Omit<Folder, "id">>) => Promise<void>;
  setFolderProfile: (id: Id, profile: CourseProfile) => Promise<void>;
  deleteFolder: (id: Id) => Promise<void>;

  createNote: (init: Partial<Note> & { folderId: Id | null }) => Promise<Note>;
  updateNote: (id: Id, patch: Partial<Omit<Note, "id">>, opts?: { touch?: boolean; persist?: boolean }) => Promise<void>;
  deleteNote: (id: Id) => Promise<void>;

  loadChunks: (noteId: Id) => Promise<void>;
  saveChunk: (chunk: Chunk) => Promise<void>;
}

function meta(chunk: Chunk): ChunkMeta {
  const rest: ChunkMeta & { wav?: Blob | null } = { ...chunk };
  delete rest.wav;
  return rest;
}

export function addTombstone(driveId: string | undefined) {
  if (!driveId || typeof localStorage === "undefined") return;
  const list = getTombstones();
  if (!list.includes(driveId)) list.push(driveId);
  localStorage.setItem(TOMBSTONES_KEY, JSON.stringify(list));
}

export function getTombstones(): string[] {
  try {
    return JSON.parse(localStorage.getItem(TOMBSTONES_KEY) ?? "[]") as string[];
  } catch {
    return [];
  }
}

export function setTombstones(list: string[]) {
  localStorage.setItem(TOMBSTONES_KEY, JSON.stringify(list));
}

export const useApp = create<AppState>((set, get) => ({
  ready: false,
  folders: {},
  notes: {},
  chunks: {},
  selection: { kind: "none" },
  expanded: {},
  settings: DEFAULT_SETTINGS,
  toasts: [],
  server: {
    loaded: false,
    reachable: true,
    passcodeRequired: false,
    passcodeOk: true,
    features: { llm: true, stt: true, drive: false },
    providers: { stt: null, clean: null, notes: null },
    pace: { segmentSec: 30, cleanBatchSec: 0, notesMaxTokens: 0 },
  },
  drive: { connected: false, email: "", syncing: false },
  live: { noteId: null, elapsed: 0, level: 0, paused: false, interrupted: false, awake: true },
  online: true,
  dialog: null,
  notices: {},

  async init() {
    const settings = loadSettings();
    const { folders, notes } = await store.loadAll();
    const expanded = (() => {
      try {
        return JSON.parse(localStorage.getItem("dump.expanded") ?? "{}") as Record<Id, boolean>;
      } catch {
        return {};
      }
    })();
    // Generated titles are kept short; this also shortens ones written before that rule.
    const folderName = new Map(folders.map((f) => [f.id, f.name]));
    for (const n of notes) {
      if (n.titleLocked || n.title.length <= TITLE_MAX || !extractTitle(n.markdown)) continue;
      const title = shortTitle(n.title, [n.course, (n.folderId && folderName.get(n.folderId)) || ""]);
      if (title === n.title) continue;
      n.title = title;
      n.markdown = replaceLeadingTitle(n.markdown, title);
      n.updatedAt = Date.now();
      await store.putNote(n);
    }
    // A note left "recording" means the app was closed mid-lecture: keep what was captured.
    for (const n of notes) {
      if (n.status === "recording") {
        n.status = "processing";
        n.captureDone = true;
        await store.putNote(n);
      }
    }
    set({
      ready: true,
      settings,
      expanded,
      folders: Object.fromEntries(folders.map((f) => [f.id, f])),
      notes: Object.fromEntries(notes.map((n) => [n.id, n])),
      online: typeof navigator === "undefined" ? true : navigator.onLine,
    });
  },

  select(selection) {
    set({ selection });
  },

  toggleExpanded(id, value) {
    const expanded = { ...get().expanded, [id]: value ?? !get().expanded[id] };
    set({ expanded });
    try {
      localStorage.setItem("dump.expanded", JSON.stringify(expanded));
    } catch {
      /* ignore */
    }
  },

  setSettings(patch) {
    const settings = {
      ...get().settings,
      ...patch,
      drive: { ...get().settings.drive, ...(patch.drive ?? {}) },
    };
    set({ settings });
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  },

  toast(title, action) {
    const id = uid();
    set({ toasts: [...get().toasts.slice(-2), { id, title, action }] });
    setTimeout(() => get().dismissToast(id), action ? 6000 : 3500);
  },

  dismissToast(id) {
    set({ toasts: get().toasts.filter((t) => t.id !== id) });
  },

  setServer(status) {
    set({ server: { ...get().server, ...status } });
  },

  setDrive(state) {
    set({ drive: { ...get().drive, ...state } });
  },

  setLive(state) {
    set({ live: { ...get().live, ...state } });
  },

  setOnline(online) {
    set({ online });
  },

  setNotice(noteId, text) {
    const current = get().notices;
    if ((current[noteId] ?? null) === text) return;
    const next = { ...current };
    if (text) next[noteId] = text;
    else delete next[noteId];
    set({ notices: next });
  },
  openDialog(dialog) {
    set({ dialog });
  },

  async createFolder(name, parentId) {
    const now = Date.now();
    const folder: Folder = { id: uid(), parentId, name: name.trim() || "New Folder", createdAt: now, updatedAt: now };
    await store.putFolder(folder);
    set({ folders: { ...get().folders, [folder.id]: folder } });
    if (parentId) get().toggleExpanded(parentId, true);
    return folder;
  },

  async updateFolder(id, patch) {
    const current = get().folders[id];
    if (!current) return;
    const folder = { ...current, ...patch, updatedAt: Date.now() };
    await store.putFolder(folder);
    set({ folders: { ...get().folders, [id]: folder } });
  },

  async setFolderProfile(id, profile) {
    const current = get().folders[id];
    if (!current) return;
    await get().updateFolder(id, { profile: { ...current.profile, ...profile } });
  },

  async deleteFolder(id) {
    const { folders, notes } = get();
    const doomed = new Set<Id>([id]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const f of Object.values(folders)) {
        if (f.parentId && doomed.has(f.parentId) && !doomed.has(f.id)) {
          doomed.add(f.id);
          grew = true;
        }
      }
    }
    for (const n of Object.values(notes)) {
      if (n.folderId && doomed.has(n.folderId)) await get().deleteNote(n.id);
    }
    const nextFolders = { ...get().folders };
    for (const fid of doomed) {
      addTombstone(nextFolders[fid]?.drive?.id);
      await store.deleteFolderRecord(fid);
      delete nextFolders[fid];
    }
    const sel = get().selection;
    set({
      folders: nextFolders,
      selection: sel.kind === "folder" && doomed.has(sel.id) ? { kind: "none" } : sel,
    });
  },

  async createNote(init) {
    const now = Date.now();
    const { settings, folders } = get();
    const profile = effectiveProfile(folders, init.folderId);
    const note: Note = {
      id: uid(),
      title: defaultTitle(now),
      titleLocked: false,
      createdAt: now,
      updatedAt: now,
      recordedAt: now,
      durationSec: 0,
      status: "processing",
      captureDone: false,
      markdown: "",
      course: profile.course,
      topic: "",
      language: profile.language || settings.language,
      notesLanguage: profile.notesLanguage || settings.notesLanguage,
      glossary: profile.glossary || "",
      hasAudio: false,
      source: "mic",
      gaps: [],
      ...init,
    };
    await store.putNote(note);
    set({ notes: { ...get().notes, [note.id]: note }, chunks: { ...get().chunks, [note.id]: [] } });
    if (note.folderId) get().toggleExpanded(note.folderId, true);
    return note;
  },

  async updateNote(id, patch, opts) {
    const current = get().notes[id];
    if (!current) return;
    const note = { ...current, ...patch, ...(opts?.touch === false ? {} : { updatedAt: Date.now() }) };
    set({ notes: { ...get().notes, [id]: note } });
    if (opts?.persist !== false) await store.putNote(note);
  },

  async deleteNote(id) {
    const note = get().notes[id];
    if (!note) return;
    addTombstone(note.drive?.fileId);
    addTombstone(note.drive?.transcriptId);
    addTombstone(note.drive?.audioId);
    await store.deleteNoteData(id);
    const notes = { ...get().notes };
    delete notes[id];
    const chunks = { ...get().chunks };
    delete chunks[id];
    const sel = get().selection;
    set({ notes, chunks, selection: sel.kind === "note" && sel.id === id ? { kind: "none" } : sel });
  },

  async loadChunks(noteId) {
    const chunks = await store.getChunks(noteId);
    set({ chunks: { ...get().chunks, [noteId]: chunks.map(meta) } });
  },

  async saveChunk(chunk) {
    await store.putChunk(chunk);
    const list = [...(get().chunks[chunk.noteId] ?? [])];
    const i = list.findIndex((c) => c.id === chunk.id);
    if (i >= 0) list[i] = meta(chunk);
    else {
      list.push(meta(chunk));
      list.sort((a, b) => a.index - b.index);
    }
    set({ chunks: { ...get().chunks, [chunk.noteId]: list } });
  },
}));

export function folderPath(folders: Record<Id, Folder>, id: Id | null): Folder[] {
  const path: Folder[] = [];
  let cur = id ? folders[id] : undefined;
  const seen = new Set<Id>();
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    path.unshift(cur);
    cur = cur.parentId ? folders[cur.parentId] : undefined;
  }
  return path;
}

export function isDescendant(folders: Record<Id, Folder>, candidate: Id, ancestor: Id): boolean {
  let cur: Folder | undefined = folders[candidate];
  const seen = new Set<Id>();
  while (cur && !seen.has(cur.id)) {
    if (cur.id === ancestor) return true;
    seen.add(cur.id);
    cur = cur.parentId ? folders[cur.parentId] : undefined;
  }
  return false;
}

/** Effective course context for a folder: nearest ancestor values win. */
export function effectiveProfile(folders: Record<Id, Folder>, id: Id | null): CourseProfile & { course: string } {
  const path = folderPath(folders, id);
  const merged: CourseProfile = {};
  for (const f of path) {
    for (const [k, v] of Object.entries(f.profile ?? {})) {
      if (v) (merged as Record<string, string>)[k] = v;
    }
  }
  const nearest = path[path.length - 1];
  return { ...merged, course: merged.course || nearest?.name || "" };
}
