"use client";

import { getAudio, getChunks, kvGet, kvSet } from "./db";
import { assembleTranscript, clock, fileSafe } from "./format";
import { getTombstones, setTombstones, useApp } from "./store";
import type { Folder, Note } from "./types";

const API = "https://www.googleapis.com/drive/v3";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3";
const FOLDER_MIME = "application/vnd.google-apps.folder";
const DOC_MIME = "application/vnd.google-apps.document";
const ROOT_KEY = "drive.rootId";

let token: { value: string; expires: number } | null = null;

class DriveError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

/** Asks the server for a fresh access token (the refresh token never leaves the server). */
export async function refreshDriveStatus(): Promise<boolean> {
  const setDrive = useApp.getState().setDrive;
  try {
    const res = await fetch("/api/google/token", { method: "POST", cache: "no-store" });
    if (!res.ok) {
      setDrive({ connected: false });
      return false;
    }
    const body = (await res.json()) as { connected: boolean; email?: string; accessToken?: string; expiresIn?: number };
    if (!body.connected || !body.accessToken) {
      token = null;
      setDrive({ connected: false, email: "" });
      return false;
    }
    token = { value: body.accessToken, expires: Date.now() + ((body.expiresIn ?? 3600) - 120) * 1000 };
    setDrive({ connected: true, email: body.email ?? "" });
    return true;
  } catch {
    return false;
  }
}

async function accessToken(): Promise<string> {
  if (token && token.expires > Date.now()) return token.value;
  if (!(await refreshDriveStatus()) || !token) throw new DriveError("Google Drive is not connected.", 401);
  return token.value;
}

async function drive(url: string, init: RequestInit = {}): Promise<Response> {
  const res = await fetch(url, {
    ...init,
    headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${await accessToken()}` },
  });
  if (res.status === 401) token = null;
  return res;
}

async function driveJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const res = await drive(url, init);
  if (!res.ok) {
    let message = `Google Drive error (${res.status})`;
    try {
      const body = (await res.json()) as { error?: { message?: string } };
      if (body.error?.message) message = body.error.message;
    } catch {
      /* ignore */
    }
    throw new DriveError(message, res.status);
  }
  return (await res.json()) as T;
}

async function stillThere(id: string | undefined): Promise<boolean> {
  if (!id) return false;
  try {
    const f = await driveJson<{ trashed?: boolean }>(`${API}/files/${id}?fields=id,trashed`);
    return !f.trashed;
  } catch (e) {
    if (e instanceof DriveError && e.status === 404) return false;
    throw e;
  }
}

async function createFolder(name: string, parent: string | null): Promise<string> {
  const body = { name, mimeType: FOLDER_MIME, ...(parent ? { parents: [parent] } : {}) };
  const f = await driveJson<{ id: string }>(`${API}/files?fields=id`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return f.id;
}

async function ensureRoot(): Promise<string> {
  const saved = await kvGet<string>(ROOT_KEY);
  if (saved && (await stillThere(saved))) return saved;
  const id = await createFolder("Dump", null);
  await kvSet(ROOT_KEY, id);
  return id;
}

function multipart(metadata: object, media: Blob): { body: Blob; type: string } {
  const boundary = `dump${Math.random().toString(36).slice(2)}`;
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`,
    JSON.stringify(metadata),
    `\r\n--${boundary}\r\nContent-Type: ${media.type || "application/octet-stream"}\r\n\r\n`,
    media,
    `\r\n--${boundary}--`,
  ]);
  return { body, type: `multipart/related; boundary=${boundary}` };
}

/** Creates or updates one file. Returns its id. */
async function putFile(opts: {
  id?: string;
  name: string;
  parent: string;
  previousParent?: string;
  media: Blob;
  convertToDoc?: boolean;
}): Promise<string> {
  const exists = opts.id ? await stillThere(opts.id) : false;
  if (exists) {
    const params = new URLSearchParams({ uploadType: "multipart", fields: "id" });
    if (opts.previousParent && opts.previousParent !== opts.parent) {
      params.set("addParents", opts.parent);
      params.set("removeParents", opts.previousParent);
    }
    const { body, type } = multipart({ name: opts.name }, opts.media);
    const f = await driveJson<{ id: string }>(`${UPLOAD}/files/${opts.id}?${params}`, {
      method: "PATCH",
      headers: { "Content-Type": type },
      body,
    });
    return f.id;
  }
  const metadata = {
    name: opts.name,
    parents: [opts.parent],
    ...(opts.convertToDoc ? { mimeType: DOC_MIME } : {}),
  };
  const { body, type } = multipart(metadata, opts.media);
  const f = await driveJson<{ id: string }>(`${UPLOAD}/files?uploadType=multipart&fields=id`, {
    method: "POST",
    headers: { "Content-Type": type },
    body,
  });
  return f.id;
}

/** Large files (audio) use a resumable upload session. */
async function putLargeFile(name: string, parent: string, media: Blob): Promise<string> {
  const start = await drive(`${UPLOAD}/files?uploadType=resumable&fields=id`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json; charset=UTF-8",
      "X-Upload-Content-Type": media.type || "application/octet-stream",
      "X-Upload-Content-Length": String(media.size),
    },
    body: JSON.stringify({ name, parents: [parent] }),
  });
  const location = start.headers.get("Location");
  if (!start.ok || !location) {
    return putFile({ name, parent, media });
  }
  const res = await fetch(location, { method: "PUT", body: media });
  if (!res.ok) throw new DriveError(`Audio upload failed (${res.status})`, res.status);
  return ((await res.json()) as { id: string }).id;
}

async function syncFolder(folder: Folder, rootId: string): Promise<string> {
  const state = useApp.getState();
  const parent = folder.parentId ? state.folders[folder.parentId]?.drive?.id ?? rootId : rootId;
  const name = fileSafe(folder.name);
  const current = folder.drive;

  if (current?.id && (await stillThere(current.id))) {
    if (current.name !== name || current.parentId !== parent) {
      const params = new URLSearchParams({ fields: "id" });
      if (current.parentId !== parent) {
        params.set("addParents", parent);
        params.set("removeParents", current.parentId);
      }
      await driveJson(`${API}/files/${current.id}?${params}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      await state.updateFolder(folder.id, { drive: { id: current.id, name, parentId: parent } });
    }
    return current.id;
  }
  const id = await createFolder(name, parent);
  await state.updateFolder(folder.id, { drive: { id, name, parentId: parent } });
  return id;
}

function header(note: Note): string {
  const d = new Date(note.recordedAt);
  const meta = [
    note.course,
    d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" }),
    note.durationSec ? clock(note.durationSec) : "",
  ].filter(Boolean);
  return meta.join(" · ");
}

export function noteAsMarkdown(note: Note): string {
  const body = note.markdown.trim();
  const hasTitle = /^#\s/.test(body);
  const top = hasTitle ? "" : `# ${note.title}\n\n`;
  return `${top}${body}\n\n---\n*${header(note)}*\n`;
}

async function syncNote(note: Note, rootId: string) {
  const state = useApp.getState();
  const { format, includeTranscript, includeAudio } = state.settings.drive;
  const parent = note.folderId ? state.folders[note.folderId]?.drive?.id ?? rootId : rootId;
  const base = fileSafe(note.title);
  const ref = { ...(note.drive ?? {}) };
  const asDoc = format === "gdoc";

  if (note.markdown.trim()) {
    ref.fileId = await putFile({
      id: ref.fileId,
      name: asDoc ? base : `${base}.md`,
      parent,
      previousParent: ref.parentId,
      media: new Blob([noteAsMarkdown(note)], { type: "text/markdown" }),
      convertToDoc: asDoc,
    });
  }

  if (includeTranscript) {
    const chunks = await getChunks(note.id);
    const transcript = assembleTranscript(chunks, note, true);
    if (transcript.trim()) {
      ref.transcriptId = await putFile({
        id: ref.transcriptId,
        name: `${base} (transcript).md`,
        parent,
        previousParent: ref.parentId,
        media: new Blob([`# ${note.title} — transcript\n\n${transcript}\n`], { type: "text/markdown" }),
      });
    }
  }

  if (includeAudio && note.hasAudio && !ref.audioId) {
    const audio = await getAudio(note.id, note.audioMime);
    if (audio) {
      const ext = audioExtension(note.audioMime || audio.type);
      ref.audioId = await putLargeFile(`${base}.${ext}`, parent, audio);
    }
  }

  ref.parentId = parent;
  ref.syncedAt = Date.now();
  await state.updateNote(note.id, { drive: ref }, { touch: false });
}

export function audioExtension(mime: string): string {
  if (/webm/.test(mime)) return "webm";
  if (/mpeg|mp3/.test(mime)) return "mp3";
  if (/wav/.test(mime)) return "wav";
  if (/ogg/.test(mime)) return "ogg";
  if (/flac/.test(mime)) return "flac";
  return "m4a";
}

function needsSync(note: Note): boolean {
  if (note.status !== "ready") return false;
  const ref = note.drive;
  if (!ref?.syncedAt) return Boolean(note.markdown.trim());
  return note.updatedAt > ref.syncedAt;
}

let syncing: Promise<void> | null = null;

/** Mirrors the whole tree into "Dump" in the user's Google Drive. Local notes are the source of truth. */
export function syncDrive(opts: { full?: boolean } = {}): Promise<void> {
  syncing ??= (async () => {
    const state = useApp.getState();
    state.setDrive({ syncing: true, error: undefined });
    try {
      const rootId = await ensureRoot();

      // Folders, parents first.
      const folders = Object.values(useApp.getState().folders);
      const depth = (f: Folder): number => (f.parentId ? 1 + depth(useApp.getState().folders[f.parentId] ?? f) : 0);
      for (const f of folders.sort((a, b) => depth(a) - depth(b))) {
        await syncFolder(useApp.getState().folders[f.id] ?? f, rootId);
      }

      // Notes that changed, or moved to another folder.
      for (const note of Object.values(useApp.getState().notes)) {
        const parent = note.folderId ? useApp.getState().folders[note.folderId]?.drive?.id ?? rootId : rootId;
        const moved = note.drive?.parentId && note.drive.parentId !== parent;
        if (opts.full || needsSync(note) || (moved && note.status === "ready")) {
          await syncNote(note, rootId);
        }
      }

      // Deleted locally → move to Drive trash.
      const remaining: string[] = [];
      for (const id of getTombstones()) {
        try {
          await driveJson(`${API}/files/${id}?fields=id`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ trashed: true }),
          });
        } catch (e) {
          if (!(e instanceof DriveError && e.status === 404)) remaining.push(id);
        }
      }
      setTombstones(remaining);
      useApp.getState().setDrive({ lastSync: Date.now() });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Sync failed";
      useApp.getState().setDrive({ error: message });
      throw error;
    } finally {
      useApp.getState().setDrive({ syncing: false });
      syncing = null;
    }
  })();
  return syncing;
}

let debounce: ReturnType<typeof setTimeout> | null = null;

/** Syncs a few seconds after the last change, when auto-sync is on. */
export function scheduleDriveSync() {
  const { settings, drive: d, online } = useApp.getState();
  if (!settings.drive.autoSync || !d.connected || !online) return;
  if (debounce) clearTimeout(debounce);
  debounce = setTimeout(() => {
    debounce = null;
    void syncDrive().catch(() => undefined);
  }, 4000);
}

export async function disconnectDrive() {
  await fetch("/api/google/logout", { method: "POST" }).catch(() => undefined);
  token = null;
  useApp.getState().setDrive({ connected: false, email: "" });
}
