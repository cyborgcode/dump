"use client";

import { useEffect, useState } from "react";
import { ActionRow, Button, ButtonRow, ComboRow, Dialog, Group, Icon, Spinner, SwitchRow } from "./adw";
import { disconnectDrive, refreshDriveStatus, syncDrive } from "@/lib/client/drive";
import { LANGUAGES, NOTES_LANGUAGES, relativeDate } from "@/lib/client/format";
import { addTombstone, useApp } from "@/lib/client/store";

function bytes(n: number): string {
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

export function Preferences({ onClose }: { onClose: () => void }) {
  const settings = useApp((s) => s.settings);
  const setSettings = useApp((s) => s.setSettings);
  const server = useApp((s) => s.server);
  const drive = useApp((s) => s.drive);
  const openDialog = useApp((s) => s.openDialog);
  const toast = useApp((s) => s.toast);
  const [storage, setStorage] = useState<{ usage: number; quota: number; persisted: boolean } | null>(null);

  useEffect(() => {
    void (async () => {
      if (!navigator.storage?.estimate) return;
      const { usage = 0, quota = 0 } = await navigator.storage.estimate();
      const persisted = (await navigator.storage.persisted?.()) ?? false;
      setStorage({ usage, quota, persisted });
    })();
    if (server.features.drive) void refreshDriveStatus();
  }, [server.features.drive]);

  async function changeFormat(format: "markdown" | "gdoc") {
    if (format === settings.drive.format) return;
    setSettings({ drive: { ...settings.drive, format } });
    // Files of the old format are replaced on the next sync.
    const { notes, updateNote } = useApp.getState();
    for (const n of Object.values(notes)) {
      if (n.drive?.fileId) {
        addTombstone(n.drive.fileId);
        await updateNote(n.id, { drive: { ...n.drive, fileId: undefined, syncedAt: undefined } }, { touch: false });
      }
    }
  }

  async function syncNow() {
    try {
      await syncDrive();
      toast("Google Drive is up to date");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Sync failed");
    }
  }

  async function persist() {
    const ok = await navigator.storage?.persist?.();
    setStorage((s) => (s ? { ...s, persisted: Boolean(ok) } : s));
    toast(ok ? "Notes will be kept even when storage runs low" : "The browser did not allow it. Add Dump to the Home Screen first.");
  }

  return (
    <Dialog title="Preferences" onClose={onClose} width={560}>
      <div className="dialog-body">
        <Group title="Lectures" description="Defaults for new recordings. Each course folder can override them.">
          <ComboRow
            title="Spoken Language"
            value={settings.language}
            options={LANGUAGES.map((l) => ({ value: l.code, label: l.label }))}
            onChange={(language) => setSettings({ language })}
          />
          <ComboRow
            title="Notes Language"
            value={settings.notesLanguage}
            options={NOTES_LANGUAGES.map((l) => ({ value: l.code, label: l.label }))}
            onChange={(notesLanguage) => setSettings({ notesLanguage })}
          />
          <SwitchRow
            title="Write Notes Automatically"
            subtitle="As soon as a recording is transcribed"
            checked={settings.autoNotes}
            onChange={(autoNotes) => setSettings({ autoNotes })}
          />
        </Group>

        <Group title="Recording">
          <SwitchRow
            title="Voice Boost"
            subtitle="Evens out a teacher who is far from the phone or walks around"
            checked={settings.voiceBoost}
            onChange={(voiceBoost) => setSettings({ voiceBoost })}
          />
          <SwitchRow
            title="Noise Reduction"
            subtitle="Filters steady background noise such as fans and projectors"
            checked={settings.noiseSuppression}
            onChange={(noiseSuppression) => setSettings({ noiseSuppression })}
          />
          <SwitchRow
            title="Keep Audio"
            subtitle="Save the full recording to listen back from the transcript"
            checked={settings.keepAudio}
            onChange={(keepAudio) => setSettings({ keepAudio })}
          />
        </Group>

        <Group
          title="Google Drive"
          description={
            server.features.drive
              ? "Mirrors your folders and notes into a “Dump” folder in your Drive."
              : "Not set up on this server. Add the Google client settings to enable it (see the README)."
          }
          suffix={drive.syncing ? <Spinner /> : undefined}
        >
          {server.features.drive && drive.connected ? (
            <>
              <ActionRow
                title="Connected"
                subtitle={drive.email || "Google account"}
                prefix={<Icon name="cloud" />}
                suffix={<Button label="Disconnect" onClick={() => void disconnectDrive()} />}
              />
              <SwitchRow
                title="Sync Automatically"
                subtitle="After new notes are written or edited"
                checked={settings.drive.autoSync}
                onChange={(autoSync) => setSettings({ drive: { ...settings.drive, autoSync } })}
              />
              <ComboRow
                title="Save Notes As"
                value={settings.drive.format}
                options={[
                  { value: "markdown", label: "Markdown (.md)" },
                  { value: "gdoc", label: "Google Docs" },
                ]}
                onChange={(v) => void changeFormat(v as "markdown" | "gdoc")}
              />
              <SwitchRow
                title="Include Transcripts"
                checked={settings.drive.includeTranscript}
                onChange={(includeTranscript) => setSettings({ drive: { ...settings.drive, includeTranscript } })}
              />
              <SwitchRow
                title="Include Audio"
                subtitle="Uses more Drive space and data"
                checked={settings.drive.includeAudio}
                onChange={(includeAudio) => setSettings({ drive: { ...settings.drive, includeAudio } })}
              />
              <ButtonRow
                label={drive.syncing ? "Syncing…" : drive.lastSync ? `Sync Now · last ${relativeDate(drive.lastSync)}` : "Sync Now"}
                icon="sync"
                tone="accent"
                disabled={drive.syncing}
                onClick={() => void syncNow()}
              />
            </>
          ) : (
            <ButtonRow
              label="Connect Google Drive"
              icon="cloud"
              tone="accent"
              disabled={!server.features.drive}
              onClick={() => {
                window.location.href = "/api/google/login";
              }}
            />
          )}
        </Group>

        <Group title="Appearance">
          <ComboRow
            title="Style"
            value={settings.theme}
            options={[
              { value: "system", label: "Follow System" },
              { value: "light", label: "Light" },
              { value: "dark", label: "Dark" },
            ]}
            onChange={(theme) => setSettings({ theme: theme as "system" | "light" | "dark" })}
          />
        </Group>

        <Group title="Server">
          <ActionRow
            title="Speech Recognition"
            subtitle={server.features.stt ? server.providers.stt || "Ready" : "Not configured (GROQ_API_KEY)"}
            suffix={<Icon name={server.features.stt ? "check" : "warning"} className={server.features.stt ? "success-text" : "warning-text"} />}
          />
          <ActionRow
            title="Transcript Repair"
            subtitle={server.features.llm ? server.providers.clean || "Ready" : "Not configured (GEMINI_API_KEY)"}
            suffix={<Icon name={server.features.llm ? "check" : "warning"} className={server.features.llm ? "success-text" : "warning-text"} />}
          />
          <ActionRow
            title="Notes"
            subtitle={server.features.llm ? server.providers.notes || "Ready" : "Not configured (GEMINI_API_KEY)"}
            suffix={<Icon name={server.features.llm ? "check" : "warning"} className={server.features.llm ? "success-text" : "warning-text"} />}
          />
          {server.passcodeRequired && (
            <ActionRow
              title="Passcode"
              subtitle={server.passcodeOk ? "Unlocked on this device" : "Required"}
              suffix={<Button label={server.passcodeOk ? "Change" : "Enter"} onClick={() => openDialog({ kind: "passcode" })} />}
            />
          )}
        </Group>

        {storage && (
          <Group title="Storage">
            <ActionRow
              title="Used on This Device"
              subtitle={storage.quota ? `${bytes(storage.usage)} of ${bytes(storage.quota)}` : bytes(storage.usage)}
              suffix={
                storage.persisted ? (
                  <span className="tag success">Protected</span>
                ) : (
                  <Button label="Protect" onClick={() => void persist()} />
                )
              }
            />
          </Group>
        )}
      </div>
    </Dialog>
  );
}
