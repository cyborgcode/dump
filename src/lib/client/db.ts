import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { AudioPart, Chunk, Folder, Note } from "./types";

interface DumpDB extends DBSchema {
  folders: { key: string; value: Folder };
  notes: { key: string; value: Note; indexes: { folderId: string } };
  chunks: { key: string; value: Chunk; indexes: { noteId: string } };
  audio: { key: number; value: AudioPart; indexes: { noteId: string } };
  kv: { key: string; value: unknown };
}

let dbPromise: Promise<IDBPDatabase<DumpDB>> | null = null;

export function db(): Promise<IDBPDatabase<DumpDB>> {
  dbPromise ??= openDB<DumpDB>("dump", 1, {
    upgrade(database) {
      database.createObjectStore("folders", { keyPath: "id" });
      const notes = database.createObjectStore("notes", { keyPath: "id" });
      notes.createIndex("folderId", "folderId");
      const chunks = database.createObjectStore("chunks", { keyPath: "id" });
      chunks.createIndex("noteId", "noteId");
      const audio = database.createObjectStore("audio", { keyPath: "id", autoIncrement: true });
      audio.createIndex("noteId", "noteId");
      database.createObjectStore("kv");
    },
  });
  return dbPromise;
}

export async function loadAll(): Promise<{ folders: Folder[]; notes: Note[] }> {
  const d = await db();
  const [folders, notes] = await Promise.all([d.getAll("folders"), d.getAll("notes")]);
  return { folders, notes };
}

export async function putFolder(folder: Folder) {
  await (await db()).put("folders", folder);
}

export async function deleteFolderRecord(id: string) {
  await (await db()).delete("folders", id);
}

export async function putNote(note: Note) {
  await (await db()).put("notes", note);
}

export async function deleteNoteData(noteId: string) {
  const d = await db();
  const tx = d.transaction(["notes", "chunks", "audio"], "readwrite");
  await tx.objectStore("notes").delete(noteId);
  for (const key of await tx.objectStore("chunks").index("noteId").getAllKeys(noteId)) {
    await tx.objectStore("chunks").delete(key);
  }
  for (const key of await tx.objectStore("audio").index("noteId").getAllKeys(noteId)) {
    await tx.objectStore("audio").delete(key);
  }
  await tx.done;
}

export async function putChunk(chunk: Chunk) {
  await (await db()).put("chunks", chunk);
}

export async function getChunk(id: string): Promise<Chunk | undefined> {
  return (await db()).get("chunks", id);
}

export async function getChunks(noteId: string): Promise<Chunk[]> {
  const chunks = await (await db()).getAllFromIndex("chunks", "noteId", noteId);
  return chunks.sort((a, b) => a.index - b.index);
}

export async function putAudioPart(part: AudioPart) {
  await (await db()).add("audio", part);
}

export async function getAudio(noteId: string, mime?: string): Promise<Blob | null> {
  const parts = await (await db()).getAllFromIndex("audio", "noteId", noteId);
  if (parts.length === 0) return null;
  parts.sort((a, b) => a.seq - b.seq);
  return new Blob(
    parts.map((p) => p.blob),
    { type: mime || parts[0].blob.type || "audio/mp4" },
  );
}

export async function kvGet<T>(key: string): Promise<T | undefined> {
  return (await (await db()).get("kv", key)) as T | undefined;
}

export async function kvSet(key: string, value: unknown) {
  await (await db()).put("kv", value, key);
}

export async function kvDelete(key: string) {
  await (await db()).delete("kv", key);
}
