"use client";

import { useEffect, useState } from "react";
import { ActionRow, Button, ComboRow, EntryRow, Group, HeaderBar, Icon, MenuButton, Spinner, StatusPage, WindowTitle } from "./adw";
import { duration, LANGUAGES, NOTES_LANGUAGES, relativeDate } from "@/lib/client/format";
import { folderPath, useApp } from "@/lib/client/store";
import type { Folder, Id, Note } from "@/lib/client/types";

function statusLabel(note: Note): string | null {
  switch (note.status) {
    case "recording":
      return "Recording";
    case "processing":
      return "Transcribing";
    case "writing":
      return "Writing notes";
    case "error":
      return "Needs attention";
    default:
      return null;
  }
}

export function FolderPage({
  folderId,
  onBack,
  onRename,
  onNewFolder,
  onMove,
  onDelete,
}: {
  folderId: Id;
  onBack: () => void;
  onRename: (folder: Folder) => void;
  onNewFolder: (parentId: Id) => void;
  onMove: (folder: Folder) => void;
  onDelete: (folder: Folder) => void;
}) {
  const folder = useApp((s) => s.folders[folderId]);
  const folders = useApp((s) => s.folders);
  const notes = useApp((s) => s.notes);
  const select = useApp((s) => s.select);
  const setProfile = useApp((s) => s.setFolderProfile);

  const [course, setCourse] = useState(folder?.profile?.course ?? "");
  const [glossary, setGlossary] = useState(folder?.profile?.glossary ?? "");
  useEffect(() => {
    setCourse(folder?.profile?.course ?? "");
    setGlossary(folder?.profile?.glossary ?? "");
  }, [folderId, folder?.profile?.course, folder?.profile?.glossary]);

  if (!folder) return <StatusPage icon="folder" title="Folder not found" />;

  const path = folderPath(folders, folder.id);
  const subFolders = Object.values(folders)
    .filter((f) => f.parentId === folder.id)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const folderNotes = Object.values(notes)
    .filter((n) => n.folderId === folder.id)
    .sort((a, b) => b.recordedAt - a.recordedAt);
  const countIn = (id: Id) => Object.values(notes).filter((n) => n.folderId === id).length;

  return (
    <div className="toolbar-view">
      <HeaderBar
        start={<Button icon="back" variant="flat" title="Back" className="only-narrow" onClick={onBack} />}
        title={<WindowTitle title={folder.name} subtitle={path.length > 1 ? path.slice(0, -1).map((p) => p.name).join(" › ") : undefined} />}
        end={
          <MenuButton
            items={[
              { label: "Rename…", icon: "edit", onClick: () => onRename(folder) },
              { label: "New Subfolder…", icon: "folder-new", onClick: () => onNewFolder(folder.id) },
              { label: "Move to…", icon: "move", onClick: () => onMove(folder) },
              { label: "Delete Folder…", icon: "trash", destructive: true, separatorBefore: true, onClick: () => onDelete(folder) },
            ]}
          />
        }
      />
      <div className="scroll">
        <div className="clamp">
          <div className="button-row" style={{ marginBottom: 28 }}>
            <Button pill variant="suggested" icon="microphone" label="Record Lecture" onClick={() => select({ kind: "record", folderId: folder.id })} />
          </div>

          {subFolders.length + folderNotes.length === 0 ? (
            <p className="dim" style={{ textAlign: "center", margin: "0 0 28px" }}>
              No lectures yet. Recordings you make here are filed in this folder.
            </p>
          ) : (
            <Group title="Contents">
              {subFolders.map((f) => (
                <ActionRow
                  key={f.id}
                  title={f.name}
                  subtitle={`${countIn(f.id)} note${countIn(f.id) === 1 ? "" : "s"}`}
                  prefix={<Icon name="folder" />}
                  chevron
                  onClick={() => select({ kind: "folder", id: f.id })}
                />
              ))}
              {folderNotes.map((n) => {
                const status = statusLabel(n);
                return (
                  <ActionRow
                    key={n.id}
                    title={n.title}
                    subtitle={[relativeDate(n.recordedAt), n.durationSec ? duration(n.durationSec) : ""].filter(Boolean).join(" · ")}
                    prefix={<Icon name="document" className="dim-icon" />}
                    suffix={
                      status ? (
                        <span className={`tag${n.status === "error" ? " destructive" : " accent"}`}>
                          {n.status !== "error" && <Spinner />}
                          {status}
                        </span>
                      ) : undefined
                    }
                    chevron
                    onClick={() => select({ kind: "note", id: n.id })}
                  />
                );
              })}
            </Group>
          )}

          <Group title="Course" description="Used for every lecture in this folder and its subfolders. The vocabulary list is the best way to get names and jargon right.">
            <EntryRow
              title="Course Name"
              value={course}
              placeholder={folder.name}
              onChange={setCourse}
              onCommit={() => void setProfile(folder.id, { course: course.trim() })}
            />
            <ComboRow
              title="Spoken Language"
              value={folder.profile?.language ?? ""}
              options={[{ value: "", label: "Default" }, ...LANGUAGES.map((l) => ({ value: l.code, label: l.label }))]}
              onChange={(language) => void setProfile(folder.id, { language })}
            />
            <ComboRow
              title="Notes Language"
              value={folder.profile?.notesLanguage ?? ""}
              options={[{ value: "", label: "Default" }, ...NOTES_LANGUAGES.map((l) => ({ value: l.code, label: l.label }))]}
              onChange={(notesLanguage) => void setProfile(folder.id, { notesLanguage })}
            />
            <EntryRow
              title="Vocabulary — terms, names, jargon"
              value={glossary}
              multiline
              placeholder="e.g. Fourier series, Dirichlet conditions, Dr. Trabelsi"
              onChange={setGlossary}
              onCommit={() => void setProfile(folder.id, { glossary: glossary.trim() })}
            />
          </Group>
        </div>
      </div>
    </div>
  );
}
