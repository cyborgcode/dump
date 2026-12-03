"use client";

import { useMemo, useState } from "react";
import { AppIcon } from "./AppIcon";
import { ActionRow, Button, Dialog, EntryRow, Group, Icon } from "./adw";
import { fetchStatus } from "@/lib/client/api";
import { folderPath, isDescendant, useApp } from "@/lib/client/store";
import type { Id } from "@/lib/client/types";
import { wake } from "@/lib/client/pipeline";

export function PromptDialog({
  title,
  label,
  initial = "",
  confirm,
  optional,
  onCancel,
  onConfirm,
}: {
  title: string;
  label: string;
  initial?: string;
  confirm: string;
  /** Allow confirming with an empty value. */
  optional?: boolean;
  onCancel: () => void;
  onConfirm: (value: string) => void;
}) {
  const [value, setValue] = useState(initial);
  const ok = optional || value.trim().length > 0;
  return (
    <Dialog
      title={title}
      onClose={onCancel}
      width={400}
      start={<Button label="Cancel" variant="flat" onClick={onCancel} />}
      end={<Button label={confirm} variant="suggested" disabled={!ok} onClick={() => ok && onConfirm(value.trim())} />}
    >
      <div className="dialog-body">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (ok) onConfirm(value.trim());
          }}
        >
          <div className="boxed-list">
            <EntryRow title={label} value={value} onChange={setValue} autoFocus />
          </div>
        </form>
      </div>
    </Dialog>
  );
}

/** Picks a destination folder. `exclude` hides a folder and its descendants (moving a folder into itself). */
export function MoveDialog({
  title,
  current,
  exclude,
  onCancel,
  onPick,
}: {
  title: string;
  current: Id | null;
  exclude?: Id;
  onCancel: () => void;
  onPick: (folderId: Id | null) => void;
}) {
  const folders = useApp((s) => s.folders);
  const options = useMemo(() => {
    return Object.values(folders)
      .filter((f) => !exclude || !isDescendant(folders, f.id, exclude))
      .map((f) => ({ id: f.id, path: folderPath(folders, f.id).map((p) => p.name) }))
      .sort((a, b) => a.path.join("/").localeCompare(b.path.join("/"), undefined, { numeric: true }));
  }, [folders, exclude]);

  return (
    <Dialog title={title} onClose={onCancel} width={440}>
      <div className="dialog-body">
        <div className="boxed-list">
          <ActionRow
            title="Top level"
            prefix={<Icon name="folder" className="dim-icon" />}
            suffix={current === null ? <Icon name="check" /> : undefined}
            onClick={() => onPick(null)}
          />
          {options.map((o) => (
            <ActionRow
              key={o.id}
              title={o.path[o.path.length - 1]}
              subtitle={o.path.length > 1 ? o.path.slice(0, -1).join(" › ") : undefined}
              prefix={<span style={{ width: (o.path.length - 1) * 14, display: "inline-block" }} />}
              suffix={current === o.id ? <Icon name="check" /> : <Icon name="folder" className="dim-icon" />}
              onClick={() => onPick(o.id)}
            />
          ))}
        </div>
      </div>
    </Dialog>
  );
}

export function PasscodeDialog({ onClose }: { onClose: () => void }) {
  const setSettings = useApp((s) => s.setSettings);
  const current = useApp((s) => s.settings.passcode);
  const [value, setValue] = useState(current);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    setError("");
    setSettings({ passcode: value.trim() });
    await fetchStatus();
    setBusy(false);
    if (useApp.getState().server.passcodeOk) {
      onClose();
      wake();
    } else setError("That passcode is not right.");
  }

  return (
    <Dialog
      title="Passcode"
      onClose={onClose}
      width={400}
      start={<Button label="Cancel" variant="flat" onClick={onClose} />}
      end={<Button label="Unlock" variant="suggested" disabled={!value.trim() || busy} onClick={submit} />}
    >
      <div className="dialog-body">
        <p style={{ marginTop: 0 }}>This server needs a passcode before it transcribes recordings or writes notes.</p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <div className="boxed-list">
            <EntryRow title="Passcode" type="password" value={value} onChange={setValue} autoFocus autoComplete="current-password" />
          </div>
        </form>
        {error && (
          <p className="error-text" style={{ marginBottom: 0 }}>
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}

export function AboutDialog({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title="" onClose={onClose} width={400}>
      <div className="dialog-body" style={{ textAlign: "center", paddingTop: 0 }}>
        <AppIcon className="app-icon" />
        <h1 className="title-1" style={{ margin: "12px 0 4px" }}>
          Dump
        </h1>
        <p className="dim" style={{ margin: "0 0 4px" }}>
          Version 1.0
        </p>
        <p style={{ margin: "18px 0 24px" }}>
          Records your lectures, rebuilds what the teacher said even when the audio is unclear, and turns it into short, organized
          notes.
        </p>
        <Group>
          <ActionRow title="Works offline" subtitle="Recordings wait on your phone until there is a connection" prefix={<Icon name="offline" />} />
          <ActionRow title="Private by default" subtitle="Notes live on this device; Drive sync is optional" prefix={<Icon name="lock" />} />
        </Group>
      </div>
    </Dialog>
  );
}
