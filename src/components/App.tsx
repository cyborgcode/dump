"use client";

import { useEffect, useRef, useState } from "react";
import { AppIcon } from "./AppIcon";
import { AlertDialog, Banner, Button, Dialog, StatusPage } from "./adw";
import { AboutDialog, MoveDialog, PasscodeDialog, PromptDialog } from "./dialogs";
import { FolderPage } from "./FolderPage";
import { NotePage } from "./NotePage";
import { Preferences } from "./Preferences";
import { RecordPage } from "./RecordPage";
import { Sidebar } from "./Sidebar";
import { fetchStatus } from "@/lib/client/api";
import { importRecording, isRecording, type LectureSetup } from "@/lib/client/capture";
import { refreshDriveStatus, scheduleDriveSync, syncDrive } from "@/lib/client/drive";
import { wake } from "@/lib/client/pipeline";
import { effectiveProfile, useApp } from "@/lib/client/store";
import type { Folder, Id, Note } from "@/lib/client/types";

type Pending =
  | null
  | { kind: "new-folder"; parentId: Id | null }
  | { kind: "rename-folder"; folder: Folder }
  | { kind: "rename-note"; note: Note }
  | { kind: "move-folder"; folder: Folder }
  | { kind: "move-note"; note: Note }
  | { kind: "delete-folder"; folder: Folder }
  | { kind: "delete-note"; note: Note };

export function App() {
  const ready = useApp((s) => s.ready);
  const selection = useApp((s) => s.selection);
  const select = useApp((s) => s.select);
  const dialog = useApp((s) => s.dialog);
  const openDialog = useApp((s) => s.openDialog);
  const toasts = useApp((s) => s.toasts);
  const dismissToast = useApp((s) => s.dismissToast);
  const theme = useApp((s) => s.settings.theme);
  const liveId = useApp((s) => s.live.noteId);
  const notes = useApp((s) => s.notes);
  const [pending, setPending] = useState<Pending>(null);
  const [importing, setImporting] = useState<number | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const importSetup = useRef<LectureSetup | null>(null);

  // Boot: local data first, then the server and Drive.
  useEffect(() => {
    const app = useApp.getState();
    void (async () => {
      await app.init();
      await fetchStatus();
      const params = new URLSearchParams(window.location.search);
      const driveResult = params.get("drive");
      if (driveResult) {
        window.history.replaceState(null, "", "/");
        const messages: Record<string, string> = {
          connected: "Google Drive connected",
          denied: "Google Drive access was not granted",
          error: "Could not connect Google Drive",
          unavailable: "Google Drive is not set up on this server",
        };
        useApp.getState().toast(messages[driveResult] ?? "Google Drive");
      }
      if (useApp.getState().server.features.drive) {
        const connected = await refreshDriveStatus();
        if (connected && driveResult === "connected") void syncDrive().catch(() => undefined);
        else if (connected) scheduleDriveSync();
      }
      if (useApp.getState().server.passcodeRequired && !useApp.getState().server.passcodeOk) {
        useApp.getState().openDialog({ kind: "passcode" });
      }
      wake();
    })();

    const onOnline = () => {
      useApp.getState().setOnline(true);
      void fetchStatus().then(wake);
      scheduleDriveSync();
    };
    const onOffline = () => useApp.getState().setOnline(false);
    const onVisible = () => document.visibilityState === "visible" && wake();
    const onUnload = (e: BeforeUnloadEvent) => {
      if (isRecording()) e.preventDefault();
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("beforeunload", onUnload);

    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("beforeunload", onUnload);
    };
  }, []);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const resolved = theme === "system" ? (media.matches ? "dark" : "light") : theme;
      document.documentElement.dataset.theme = resolved;
      // Status bar / browser chrome follows the app, also when the theme is forced.
      document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
        meta.setAttribute("content", resolved === "dark" ? "#19191c" : "#ffffff");
      });
    };
    apply();
    if (theme !== "system") return;
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [theme]);

  // Edits to notes and folders reach Drive a few seconds later.
  const folders = useApp((s) => s.folders);
  useEffect(() => {
    if (ready) scheduleDriveSync();
  }, [folders, ready]);

  const currentFolder = (): Id | null => {
    const s = useApp.getState();
    if (selection.kind === "folder") return selection.id;
    if (selection.kind === "note") return s.notes[selection.id]?.folderId ?? null;
    if (selection.kind === "record") return selection.folderId;
    return null;
  };

  function startImport(setup?: LectureSetup) {
    const s = useApp.getState();
    const folderId = setup?.folderId ?? currentFolder();
    const p = effectiveProfile(s.folders, folderId);
    importSetup.current = setup ?? {
      folderId,
      title: "",
      topic: "",
      course: p.course,
      language: p.language || s.settings.language,
      notesLanguage: p.notesLanguage || s.settings.notesLanguage,
      glossary: p.glossary || "",
    };
    fileInput.current?.click();
  }

  async function onFile(file: File | undefined) {
    if (!file || !importSetup.current) return;
    setImporting(0);
    try {
      const id = await importRecording(file, importSetup.current, (f) => setImporting(f));
      select({ kind: "note", id });
      useApp.getState().toast("Recording imported — transcribing");
    } catch (e) {
      useApp.getState().toast(e instanceof Error ? e.message : "Import failed");
    } finally {
      setImporting(null);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  const back = () => select({ kind: "none" });
  const app = useApp.getState();

  let content: React.ReactNode;
  if (!ready) {
    content = null;
  } else if (selection.kind === "record") {
    content = <RecordPage folderId={selection.folderId} onBack={back} onImport={startImport} />;
  } else if (selection.kind === "folder") {
    content = (
      <FolderPage
        folderId={selection.id}
        onBack={back}
        onRename={(folder) => setPending({ kind: "rename-folder", folder })}
        onNewFolder={(parentId) => setPending({ kind: "new-folder", parentId })}
        onMove={(folder) => setPending({ kind: "move-folder", folder })}
        onDelete={(folder) => setPending({ kind: "delete-folder", folder })}
      />
    );
  } else if (selection.kind === "note") {
    content = (
      <NotePage
        noteId={selection.id}
        onBack={back}
        onRename={(note) => setPending({ kind: "rename-note", note })}
        onMove={(note) => setPending({ kind: "move-note", note })}
        onDelete={(note) => setPending({ kind: "delete-note", note })}
      />
    );
  } else {
    content = (
      <div className="toolbar-view">
        <header className="headerbar flat" />
        <div className="scroll">
          <StatusPage
            graphic={<AppIcon className="app-icon" />}
            title="Dump"
            description="Record a lecture and get clean, organized notes — even when the teacher is hard to hear."
          >
            <div className="button-row">
              <Button pill variant="suggested" icon="microphone" label="Record a Lecture" onClick={() => select({ kind: "record", folderId: null })} />
            </div>
          </StatusPage>
        </div>
      </div>
    );
  }

  const showContent = selection.kind !== "none";

  return (
    <>
      <div className="window" data-show={showContent ? "content" : "sidebar"}>
        <Sidebar
          onNewFolder={(parentId) => setPending({ kind: "new-folder", parentId })}
          onImport={() => startImport()}
          onRecord={() => select({ kind: "record", folderId: currentFolder() })}
        />
        <main className="content-pane">
          {liveId && selection.kind !== "record" && (
            <Banner tone="error" action={{ label: "Show", onClick: () => select({ kind: "record", folderId: notes[liveId]?.folderId ?? null }) }}>
              Recording in progress
            </Banner>
          )}
          {content}
        </main>
      </div>

      <input
        ref={fileInput}
        className="hidden-file"
        type="file"
        accept="audio/*,.m4a,.mp3,.wav,.aac,.ogg,.oga,.opus,.webm,.flac,.caf"
        onChange={(e) => void onFile(e.target.files?.[0])}
      />

      {importing !== null && (
        <Dialog title="Importing Recording" onClose={() => undefined} width={380} end={<span />}>
          <div className="dialog-body">
            <p style={{ marginTop: 0 }}>Preparing the audio for transcription…</p>
            <div className="progress">
              <div style={{ width: `${Math.round(importing * 100)}%` }} />
            </div>
          </div>
        </Dialog>
      )}

      {pending?.kind === "new-folder" && (
        <PromptDialog
          title={pending.parentId ? "New Subfolder" : "New Folder"}
          label="Name (for example the course)"
          confirm="Create"
          onCancel={() => setPending(null)}
          onConfirm={async (name) => {
            setPending(null);
            const folder = await app.createFolder(name, pending.parentId);
            select({ kind: "folder", id: folder.id });
          }}
        />
      )}
      {pending?.kind === "rename-folder" && (
        <PromptDialog
          title="Rename Folder"
          label="Name"
          initial={pending.folder.name}
          confirm="Rename"
          onCancel={() => setPending(null)}
          onConfirm={async (name) => {
            setPending(null);
            await app.updateFolder(pending.folder.id, { name });
          }}
        />
      )}
      {pending?.kind === "rename-note" && (
        <PromptDialog
          title="Rename Note"
          label="Title"
          initial={pending.note.title}
          confirm="Rename"
          onCancel={() => setPending(null)}
          onConfirm={async (title) => {
            setPending(null);
            await app.updateNote(pending.note.id, { title, titleLocked: true });
            scheduleDriveSync();
          }}
        />
      )}
      {pending?.kind === "move-folder" && (
        <MoveDialog
          title={`Move “${pending.folder.name}”`}
          current={pending.folder.parentId}
          exclude={pending.folder.id}
          onCancel={() => setPending(null)}
          onPick={async (parentId) => {
            setPending(null);
            await app.updateFolder(pending.folder.id, { parentId });
            if (parentId) app.toggleExpanded(parentId, true);
          }}
        />
      )}
      {pending?.kind === "move-note" && (
        <MoveDialog
          title={`Move “${pending.note.title}”`}
          current={pending.note.folderId}
          onCancel={() => setPending(null)}
          onPick={async (folderId) => {
            setPending(null);
            await app.updateNote(pending.note.id, { folderId });
            if (folderId) app.toggleExpanded(folderId, true);
            scheduleDriveSync();
          }}
        />
      )}
      {pending?.kind === "delete-folder" && (
        <AlertDialog
          heading="Delete Folder?"
          body={`“${pending.folder.name}” and everything in it will be deleted from this device${useApp.getState().drive.connected ? " and moved to the trash in Google Drive" : ""}.`}
          confirmLabel="Delete"
          tone="destructive"
          onCancel={() => setPending(null)}
          onConfirm={async () => {
            setPending(null);
            await app.deleteFolder(pending.folder.id);
            scheduleDriveSync();
          }}
        />
      )}
      {pending?.kind === "delete-note" && (
        <AlertDialog
          heading="Delete Note?"
          body={`“${pending.note.title}”, its transcript and audio will be deleted${useApp.getState().drive.connected ? " (Drive copies go to the trash)" : ""}.`}
          confirmLabel="Delete"
          tone="destructive"
          onCancel={() => setPending(null)}
          onConfirm={async () => {
            setPending(null);
            if (pending.note.id === liveId) {
              app.toast("Stop the recording first");
              return;
            }
            await app.deleteNote(pending.note.id);
            scheduleDriveSync();
          }}
        />
      )}

      {dialog?.kind === "preferences" && <Preferences onClose={() => openDialog(null)} />}
      {dialog?.kind === "passcode" && <PasscodeDialog onClose={() => openDialog(null)} />}
      {dialog?.kind === "about" && <AboutDialog onClose={() => openDialog(null)} />}

      <div className="toast-overlay" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className="toast">
            <span className="msg">{t.title}</span>
            {t.action && (
              <Button
                label={t.action.label}
                variant="flat"
                onClick={() => {
                  t.action?.run();
                  dismissToast(t.id);
                }}
              />
            )}
            <Button icon="close" variant="flat" circular title="Dismiss" onClick={() => dismissToast(t.id)} />
          </div>
        ))}
      </div>
    </>
  );
}
