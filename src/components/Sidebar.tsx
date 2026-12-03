"use client";

import { useMemo, useState, type DragEvent } from "react";
import { Button, Icon, MenuButton, Spinner } from "./adw";
import { isDescendant, useApp } from "@/lib/client/store";
import type { Folder, Id, Note } from "@/lib/client/types";

interface Props {
  onNewFolder: (parentId: Id | null) => void;
  onImport: () => void;
  onRecord: () => void;
}

function NoteIcon({ note }: { note: Note }) {
  if (note.status === "recording") return <span className="status-dot recording" title="Recording" style={{ margin: "0 4px" }} />;
  if (note.status === "processing" || note.status === "writing") return <Spinner />;
  if (note.status === "error") return <span className="status-dot error" title="Needs attention" style={{ margin: "0 4px" }} />;
  return <Icon name="document" />;
}

export function Sidebar({ onNewFolder, onImport, onRecord }: Props) {
  const folders = useApp((s) => s.folders);
  const notes = useApp((s) => s.notes);
  const selection = useApp((s) => s.selection);
  const select = useApp((s) => s.select);
  const live = useApp((s) => s.live);
  const drive = useApp((s) => s.drive);
  const online = useApp((s) => s.online);
  const openDialog = useApp((s) => s.openDialog);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");

  const children = useMemo(() => {
    const byParent = new Map<Id | null, Folder[]>();
    for (const f of Object.values(folders)) {
      const key = f.parentId && folders[f.parentId] ? f.parentId : null;
      byParent.set(key, [...(byParent.get(key) ?? []), f]);
    }
    for (const list of byParent.values()) list.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    const notesBy = new Map<Id | null, Note[]>();
    for (const n of Object.values(notes)) {
      const key = n.folderId && folders[n.folderId] ? n.folderId : null;
      notesBy.set(key, [...(notesBy.get(key) ?? []), n]);
    }
    for (const list of notesBy.values()) list.sort((a, b) => b.recordedAt - a.recordedAt);
    return { folders: byParent, notes: notesBy };
  }, [folders, notes]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return null;
    return Object.values(notes)
      .filter((n) => n.title.toLowerCase().includes(q) || n.markdown.toLowerCase().includes(q) || n.topic.toLowerCase().includes(q))
      .sort((a, b) => b.recordedAt - a.recordedAt)
      .slice(0, 100);
  }, [notes, query]);

  const empty = Object.keys(folders).length === 0 && Object.keys(notes).length === 0;
  const rootNotes = children.notes.get(null) ?? [];

  return (
    <aside className="sidebar-pane">
      <header className="headerbar">
        <div className="start">
          <Button
            icon="record"
            variant="flat"
            className="destructive-text"
            title={live.noteId ? "Recording in progress" : "Record a lecture"}
            onClick={onRecord}
          />
        </div>
        <div className="window-title">
          <span className="title">Dump</span>
        </div>
        <div className="end">
          <Button
            icon="search"
            variant="flat"
            title="Search notes"
            aria-pressed={searching}
            onClick={() => {
              setSearching(!searching);
              setQuery("");
            }}
          />
          <MenuButton
            icon="menu"
            title="Main menu"
            items={[
              { label: "New Folder", icon: "folder-new", onClick: () => onNewFolder(null) },
              { label: "Import Recording…", icon: "audio-file", onClick: onImport },
              { label: "Preferences", icon: "settings", onClick: () => openDialog({ kind: "preferences" }), separatorBefore: true },
              { label: "About Dump", icon: "info", onClick: () => openDialog({ kind: "about" }) },
            ]}
          />
        </div>
      </header>

      {searching && (
        <div className="searchbar">
          <div className="search-entry">
            <Icon name="search" className="dim" />
            <input
              autoFocus
              type="search"
              placeholder="Search notes"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && (setSearching(false), setQuery(""))}
            />
          </div>
        </div>
      )}

      {!online && (
        <div className="banner warning" style={{ minHeight: 40, fontSize: 13.5 }}>
          <Icon name="offline" /> Offline — recordings are kept and processed later
        </div>
      )}

      <div className="scroll">
        {results ? (
          <ul className="navigation-sidebar" role="listbox" aria-label="Search results">
            {results.length === 0 && <li className="nav-section">No matches</li>}
            {results.map((n) => (
              <NoteRow key={n.id} note={n} depth={0} selected={selection.kind === "note" && selection.id === n.id} onSelect={() => select({ kind: "note", id: n.id })} />
            ))}
          </ul>
        ) : empty ? (
          <div style={{ padding: "36px 24px", textAlign: "center" }}>
            <p className="dim" style={{ margin: "0 0 18px" }}>
              Make a folder for each course, then record your lectures into it.
            </p>
            <Button label="New Folder" onClick={() => onNewFolder(null)} pill />
          </div>
        ) : (
          <ul className="navigation-sidebar" role="tree" aria-label="Folders and notes">
            {(children.folders.get(null) ?? []).map((f) => (
              <FolderNode key={f.id} folder={f} depth={0} tree={children} />
            ))}
            {rootNotes.length > 0 && (children.folders.get(null)?.length ?? 0) > 0 && <li className="nav-section">Unfiled</li>}
            {rootNotes.map((n) => (
              <NoteRow key={n.id} note={n} depth={0} selected={selection.kind === "note" && selection.id === n.id} onSelect={() => select({ kind: "note", id: n.id })} />
            ))}
          </ul>
        )}
      </div>

      {drive.connected && (drive.syncing || drive.error) && (
        <div className="caption dim" style={{ padding: "8px 18px calc(8px + var(--safe-bottom))", display: "flex", gap: 8, alignItems: "center" }}>
          {drive.syncing ? <Spinner /> : <Icon name="warning" />}
          {drive.syncing ? "Syncing with Google Drive…" : `Drive: ${drive.error}`}
        </div>
      )}
    </aside>
  );
}

type Tree = { folders: Map<Id | null, Folder[]>; notes: Map<Id | null, Note[]> };

function useDrop(targetId: Id | null) {
  const [over, setOver] = useState(false);
  const folders = useApp((s) => s.folders);
  const updateFolder = useApp((s) => s.updateFolder);
  const updateNote = useApp((s) => s.updateNote);
  const toggleExpanded = useApp((s) => s.toggleExpanded);
  return {
    over,
    handlers: {
      onDragOver(e: DragEvent) {
        if (!e.dataTransfer.types.includes("application/x-dump")) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        setOver(true);
      },
      onDragLeave() {
        setOver(false);
      },
      async onDrop(e: DragEvent) {
        setOver(false);
        const raw = e.dataTransfer.getData("application/x-dump");
        if (!raw) return;
        e.preventDefault();
        const item = JSON.parse(raw) as { kind: "note" | "folder"; id: Id };
        if (item.kind === "note") await updateNote(item.id, { folderId: targetId });
        else if (item.id !== targetId && !(targetId && isDescendant(folders, targetId, item.id))) {
          await updateFolder(item.id, { parentId: targetId });
        }
        if (targetId) toggleExpanded(targetId, true);
      },
    },
  };
}

function FolderNode({ folder, depth, tree }: { folder: Folder; depth: number; tree: Tree }) {
  const expanded = useApp((s) => Boolean(s.expanded[folder.id]));
  const toggle = useApp((s) => s.toggleExpanded);
  const selection = useApp((s) => s.selection);
  const select = useApp((s) => s.select);
  const { over, handlers } = useDrop(folder.id);
  const subFolders = tree.folders.get(folder.id) ?? [];
  const subNotes = tree.notes.get(folder.id) ?? [];
  const hasChildren = subFolders.length + subNotes.length > 0;
  const selected = selection.kind === "folder" && selection.id === folder.id;

  return (
    <li role="treeitem" aria-expanded={hasChildren ? expanded : undefined} style={{ listStyle: "none" }}>
      <div
        className={`nav-row${over ? " drop-target" : ""}`}
        aria-selected={selected}
        style={{ paddingLeft: 8 + depth * 16 }}
        draggable
        onDragStart={(e) => e.dataTransfer.setData("application/x-dump", JSON.stringify({ kind: "folder", id: folder.id }))}
        onClick={() => {
          select({ kind: "folder", id: folder.id });
          if (!expanded) toggle(folder.id, true);
        }}
        {...handlers}
      >
        <button
          type="button"
          className="expander"
          aria-label={expanded ? "Collapse" : "Expand"}
          aria-expanded={expanded}
          style={{ visibility: hasChildren ? "visible" : "hidden" }}
          onClick={(e) => {
            e.stopPropagation();
            toggle(folder.id);
          }}
        >
          <Icon name="expander" />
        </button>
        <Icon name="folder" />
        <span className="label">{folder.name}</span>
        {subNotes.length > 0 && <span className="meta">{subNotes.length}</span>}
      </div>
      {expanded && hasChildren && (
        <ul role="group" style={{ margin: 0, padding: 0 }}>
          {subFolders.map((f) => (
            <FolderNode key={f.id} folder={f} depth={depth + 1} tree={tree} />
          ))}
          {subNotes.map((n) => (
            <NoteRow
              key={n.id}
              note={n}
              depth={depth + 1}
              selected={selection.kind === "note" && selection.id === n.id}
              onSelect={() => select({ kind: "note", id: n.id })}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

function NoteRow({ note, depth, selected, onSelect }: { note: Note; depth: number; selected: boolean; onSelect: () => void }) {
  return (
    <li role="treeitem" style={{ listStyle: "none" }}>
      <div
        className="nav-row"
        aria-selected={selected}
        style={{ paddingLeft: 8 + depth * 16 + 22 }}
        draggable
        onDragStart={(e) => e.dataTransfer.setData("application/x-dump", JSON.stringify({ kind: "note", id: note.id }))}
        onClick={onSelect}
      >
        <NoteIcon note={note} />
        <span className="label">{note.title}</span>
      </div>
    </li>
  );
}
