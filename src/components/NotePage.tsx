"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Banner, Button, HeaderBar, Icon, MenuButton, Spinner, StatusPage, ViewSwitcher, WindowTitle } from "./adw";
import { Markdown, markTranscript } from "./Markdown";
import { PromptDialog } from "./dialogs";
import { getAudio } from "@/lib/client/db";
import { noteAsMarkdown, syncDrive } from "@/lib/client/drive";
import { assembleTranscript, clock, duration, fileSafe, relativeDate, stripLeadingTitle } from "@/lib/client/format";
import { cancelNotes, generateNotes, resume, retryFailed } from "@/lib/client/pipeline";
import { useApp } from "@/lib/client/store";
import type { Id, Note } from "@/lib/client/types";

type View = "notes" | "transcript";

function download(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function NotePage({
  noteId,
  onBack,
  onRename,
  onMove,
  onDelete,
}: {
  noteId: Id;
  onBack: () => void;
  onRename: (note: Note) => void;
  onMove: (note: Note) => void;
  onDelete: (note: Note) => void;
}) {
  const note = useApp((s) => s.notes[noteId]);
  const chunks = useApp((s) => s.chunks[noteId]);
  const loadChunks = useApp((s) => s.loadChunks);
  const updateNote = useApp((s) => s.updateNote);
  const folders = useApp((s) => s.folders);
  const drive = useApp((s) => s.drive);
  const online = useApp((s) => s.online);
  const notice = useApp((s) => s.notices[noteId]);
  const toast = useApp((s) => s.toast);
  const [view, setView] = useState<View>("notes");
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [rewriteOpen, setRewriteOpen] = useState(false);

  useEffect(() => {
    if (!chunks) void loadChunks(noteId);
  }, [noteId, chunks, loadChunks]);

  useEffect(() => {
    setEditing(false);
    setView("notes");
  }, [noteId]);

  const transcript = useMemo(() => (chunks && note ? assembleTranscript(chunks, note, true) : ""), [chunks, note]);

  if (!note) return <StatusPage icon="document" title="Note not found" />;

  const total = chunks?.length ?? 0;
  const finished = chunks?.filter((c) => c.status === "done" || c.status === "silent" || c.status === "failed").length ?? 0;
  const failed = chunks?.filter((c) => c.status === "failed").length ?? 0;
  const folder = note.folderId ? folders[note.folderId] : undefined;
  const synced = drive.connected && note.drive?.syncedAt && note.drive.syncedAt >= note.updatedAt;

  async function copy() {
    try {
      await navigator.clipboard.writeText(noteAsMarkdown(note));
      toast("Notes copied");
    } catch {
      toast("Could not copy");
    }
  }

  async function share() {
    const text = noteAsMarkdown(note);
    const file = new File([text], `${fileSafe(note.title)}.md`, { type: "text/markdown" });
    try {
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: note.title });
      else if (navigator.share) await navigator.share({ title: note.title, text });
      else download(file.name, file);
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) toast("Could not share");
    }
  }

  function startEdit() {
    setDraft(note.markdown);
    setEditing(true);
    setView("notes");
  }

  async function saveEdit() {
    await updateNote(note.id, { markdown: draft });
    setEditing(false);
    toast("Notes saved");
  }

  const busy = note.status === "processing" || note.status === "writing" || note.status === "recording";
  const switcher = [
    { value: "notes" as const, label: "Notes", icon: "notes" },
    { value: "transcript" as const, label: "Transcript", icon: "transcript" },
  ];

  return (
    <div className="toolbar-view">
      <HeaderBar
        start={
          <>
            <Button icon="back" variant="flat" title="Back" className="only-narrow" onClick={onBack} />
            {editing && <Button label="Cancel" variant="flat" onClick={() => setEditing(false)} />}
          </>
        }
        title={
          <>
            <span className="only-wide">
              <ViewSwitcher value={view} onChange={setView} items={switcher} />
            </span>
            <span className="only-narrow" style={{ minWidth: 0 }}>
              <WindowTitle title={note.title} subtitle={folder?.name} />
            </span>
          </>
        }
        end={
          editing ? (
            <Button label="Done" variant="suggested" onClick={() => void saveEdit()} />
          ) : (
            <MenuButton
              items={[
                { label: "Rename…", icon: "edit", onClick: () => onRename(note) },
                { label: "Move to…", icon: "move", onClick: () => onMove(note) },
                { label: "Edit Notes", icon: "notes", onClick: startEdit, disabled: busy },
                {
                  label: note.markdown ? "Rewrite Notes…" : "Write Notes",
                  icon: "sparkle",
                  disabled: busy || !transcript,
                  onClick: () => (note.markdown ? setRewriteOpen(true) : void generateNotes(note.id)),
                },
                { label: "Copy Notes", icon: "copy", onClick: () => void copy(), separatorBefore: true, disabled: !note.markdown },
                { label: "Share…", icon: "share", onClick: () => void share(), disabled: !note.markdown },
                {
                  label: "Export Markdown",
                  icon: "download",
                  disabled: !note.markdown,
                  onClick: () => download(`${fileSafe(note.title)}.md`, new Blob([noteAsMarkdown(note)], { type: "text/markdown" })),
                },
                {
                  label: "Export Transcript",
                  icon: "transcript",
                  disabled: !transcript,
                  onClick: () =>
                    download(`${fileSafe(note.title)} (transcript).md`, new Blob([`# ${note.title} — transcript\n\n${transcript}\n`], { type: "text/markdown" })),
                },
                drive.connected && {
                  label: "Sync to Google Drive",
                  icon: "cloud",
                  disabled: drive.syncing,
                  onClick: () =>
                    void syncDrive()
                      .then(() => toast("Synced to Google Drive"))
                      .catch((e: unknown) => toast(e instanceof Error ? e.message : "Sync failed")),
                },
                { label: "Delete…", icon: "trash", destructive: true, separatorBefore: true, onClick: () => onDelete(note) },
              ]}
            />
          )
        }
      />

      {note.status === "processing" && (
        <Banner
          tone={note.error ? "warning" : "accent"}
          action={note.error || notice ? { label: note.error ? "Retry" : "Try Now", onClick: () => void resume(note.id) } : undefined}
        >
          <span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
            {!note.error && <Spinner />}
            {!online
              ? `Waiting for a connection — ${finished} of ${total} segments done`
              : note.error
                ? `Paused: ${note.error}`
                : notice
                  ? notice
                  : !note.captureDone
                    ? "Still recording"
                    : `Transcribing — ${finished} of ${total} segments`}
          </span>
        </Banner>
      )}
      {note.status === "writing" && (
        <Banner action={{ label: "Stop", onClick: () => cancelNotes(note.id) }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
            <Spinner /> {notice ? `${notice}…` : "Writing notes…"}
          </span>
        </Banner>
      )}
      {note.status === "error" && (
        <Banner tone="error" action={{ label: "Retry", onClick: () => void resume(note.id) }}>
          {note.error || "Something went wrong."}
        </Banner>
      )}
      {failed > 0 && note.status !== "processing" && (
        <Banner tone="warning" action={{ label: "Retry", onClick: () => void retryFailed(note.id) }}>
          {failed} segment{failed === 1 ? "" : "s"} could not be processed
        </Banner>
      )}

      <div className="scroll">
        <div className="clamp wide">
          <div className="meta-line">
            <span className="title-2 only-wide" style={{ width: "100%" }}>
              {note.title}
            </span>
            {note.course && <span className="tag accent">{note.course}</span>}
            <span className="dim">{relativeDate(note.recordedAt)}</span>
            {note.durationSec > 0 && <span className="dim">{duration(note.durationSec)}</span>}
            {synced && (
              <span className="tag success">
                <Icon name="cloud" style={{ width: 12, height: 12 }} /> In Drive
              </span>
            )}
          </div>

          {view === "notes" ? (
            editing ? (
              <textarea className="editor" value={draft} onChange={(e) => setDraft(e.target.value)} autoFocus spellCheck />
            ) : note.markdown ? (
              <div className="notes-card">
                <Markdown className={`notes${note.status === "writing" ? " typing-caret" : ""}`}>{stripLeadingTitle(note.markdown)}</Markdown>
              </div>
            ) : note.status === "ready" ? (
              <StatusPage
                icon="notes"
                compact
                title={transcript ? "No Notes Yet" : "Nothing to Write"}
                description={note.error || (transcript ? "The transcript is ready." : "No speech was found in this recording.")}
              >
                {transcript && <Button pill variant="suggested" icon="sparkle" label="Write Notes" onClick={() => void generateNotes(note.id)} />}
              </StatusPage>
            ) : (
              <StatusPage
                icon="transcript"
                compact
                title={note.status === "writing" ? "Writing Notes" : "Working on It"}
                description="Notes appear here as soon as the lecture is transcribed. You can close the app; it continues next time you open it."
              />
            )
          ) : (
            <TranscriptView note={note} />
          )}
        </div>
      </div>

      <div className="only-narrow">
        <ViewSwitcher bar value={view} onChange={setView} items={switcher} />
      </div>

      {rewriteOpen && (
        <PromptDialog
          title="Rewrite Notes"
          label="What should change? (e.g. more detail on the proofs)"
          optional
          confirm="Rewrite"
          onCancel={() => setRewriteOpen(false)}
          onConfirm={(extra) => {
            setRewriteOpen(false);
            void generateNotes(note.id, extra.trim() || undefined);
          }}
        />
      )}
    </div>
  );
}

function TranscriptView({ note }: { note: Note }) {
  const chunks = useApp((s) => s.chunks[note.id]) ?? [];
  const [src, setSrc] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    if (!note.hasAudio) return;
    let url: string | null = null;
    let cancelled = false;
    void getAudio(note.id, note.audioMime).then((blob) => {
      if (!blob || cancelled) return;
      url = URL.createObjectURL(blob);
      setSrc(url);
    });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
      setSrc(null);
    };
  }, [note.id, note.hasAudio, note.audioMime, note.captureDone]);

  function seek(sec: number) {
    if (!audio.current) return;
    audio.current.currentTime = sec;
    void audio.current.play().catch(() => undefined);
  }

  const visible = chunks.filter((c) => c.status !== "silent");
  const gaps = [...(note.gaps ?? [])].sort((a, b) => a - b);

  return (
    <>
      {src && <audio ref={audio} className="audio-player" src={src} controls preload="metadata" />}
      {visible.length === 0 ? (
        <StatusPage icon="transcript" compact title="No Transcript Yet" description="Segments appear here as they are transcribed." />
      ) : (
        <div className="boxed-list">
          {visible.map((c) => {
            const gapHere = gaps.length > 0 && gaps[0] <= c.startSec + 0.01;
            if (gapHere) gaps.shift();
            return (
              <div key={c.id}>
                {gapHere && <div className="segment gap">— recording interrupted —</div>}
                <div className="segment">
                  <button type="button" className="time" disabled={!src} onClick={() => seek(c.startSec)} title="Play from here">
                    {clock(c.startSec)}
                  </button>
                  <div className="text">
                    {c.status === "done" && c.clean ? (
                      <Markdown>{markTranscript(c.clean)}</Markdown>
                    ) : c.status === "failed" ? (
                      <p className="notes" style={{ margin: 0 }}>
                        {c.raw ? <span>{c.raw} </span> : null}
                        <span className="tag destructive">{c.raw ? "Not cleaned up" : "Not transcribed"}</span>
                      </p>
                    ) : c.status === "transcribed" ? (
                      <p className="notes dim" style={{ margin: 0, fontStyle: "italic" }}>
                        {c.raw}
                      </p>
                    ) : (
                      <p className="dim" style={{ margin: 0, display: "flex", gap: 8, alignItems: "center" }}>
                        <Spinner /> Waiting to be transcribed
                      </p>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
      <p className="caption dim" style={{ marginTop: 14 }}>
        <span className="notes" style={{ fontSize: "inherit" }}>
          <span className="guess">Underlined</span>
        </span>{" "}
        words were rebuilt from context because the audio was unclear.
      </p>
    </>
  );
}
