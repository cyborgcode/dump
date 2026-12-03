"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Banner, Button, ComboRow, EntryRow, Group, HeaderBar, Icon, WindowTitle } from "./adw";
import { Markdown, markTranscript } from "./Markdown";
import { pauseRecording, recoverMicrophone, resumeRecording, startRecording, stopRecording, type LectureSetup } from "@/lib/client/capture";
import { microphoneSupported } from "@/lib/client/audio/recorder";
import { clock, LANGUAGES, NOTES_LANGUAGES } from "@/lib/client/format";
import { effectiveProfile, folderPath, useApp } from "@/lib/client/store";
import type { Id } from "@/lib/client/types";

export function RecordPage({
  folderId,
  onBack,
  onImport,
}: {
  folderId: Id | null;
  onBack: () => void;
  onImport: (setup: LectureSetup) => void;
}) {
  const liveId = useApp((s) => s.live.noteId);
  return liveId ? <LiveView noteId={liveId} /> : <SetupView initialFolder={folderId} onBack={onBack} onImport={onImport} />;
}

function SetupView({
  initialFolder,
  onBack,
  onImport,
}: {
  initialFolder: Id | null;
  onBack: () => void;
  onImport: (setup: LectureSetup) => void;
}) {
  const folders = useApp((s) => s.folders);
  const settings = useApp((s) => s.settings);
  const server = useApp((s) => s.server);
  const toast = useApp((s) => s.toast);
  const select = useApp((s) => s.select);
  const [folderId, setFolderId] = useState<Id | null>(initialFolder && folders[initialFolder] ? initialFolder : null);
  const [title, setTitle] = useState("");
  const [topic, setTopic] = useState("");
  const [language, setLanguage] = useState(settings.language);
  const [notesLanguage, setNotesLanguage] = useState(settings.notesLanguage);
  const [glossary, setGlossary] = useState("");
  const [course, setCourse] = useState("");
  const [starting, setStarting] = useState(false);

  // Course context follows the chosen folder.
  useEffect(() => {
    const p = effectiveProfile(folders, folderId);
    setCourse(p.course);
    setLanguage(p.language || settings.language);
    setNotesLanguage(p.notesLanguage || settings.notesLanguage);
    setGlossary(p.glossary || "");
  }, [folderId]);

  const folderOptions = useMemo(
    () => [
      { value: "", label: "Top level" },
      ...Object.values(folders)
        .map((f) => ({ value: f.id, label: folderPath(folders, f.id).map((p) => p.name).join(" › ") }))
        .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true })),
    ],
    [folders],
  );

  const setup: LectureSetup = { folderId, title, topic, course, language, notesLanguage, glossary };

  async function start() {
    setStarting(true);
    try {
      await startRecording(setup);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not start recording");
    } finally {
      setStarting(false);
    }
  }

  const canRecord = microphoneSupported();

  return (
    <div className="toolbar-view">
      <HeaderBar
        start={<Button icon="back" variant="flat" title="Back" className="only-narrow" onClick={onBack} />}
        title={<WindowTitle title="New Recording" />}
      />
      {!server.reachable ? null : !server.features.stt || !server.features.llm ? (
        <Banner tone="warning">
          The server is missing its API keys (free ones work: see the README). You can record now; processing starts once it is set up.
        </Banner>
      ) : null}
      <div className="scroll">
        <div className="clamp">
          <div style={{ textAlign: "center", margin: "8px 0 28px" }}>
            <Button
              size="huge"
              variant="destructive"
              icon="microphone"
              title="Start recording"
              disabled={!canRecord || starting}
              onClick={() => void start()}
            />
            <h1 className="title-2" style={{ margin: "16px 0 4px" }}>
              {starting ? "Starting…" : "Start Recording"}
            </h1>
            <p className="dim" style={{ margin: 0 }}>
              {canRecord
                ? "Keep Dump open with the screen on. Place the phone as close to the teacher as you can."
                : "This browser cannot record audio. Import a recording instead."}
            </p>
          </div>

          <Group title="Lecture" description="Context helps rebuild what the teacher said when the audio is unclear.">
            <ComboRow title="Folder" value={folderId ?? ""} options={folderOptions} onChange={(v) => setFolderId(v || null)} />
            <EntryRow title="Title (optional — generated from the lecture)" value={title} onChange={setTitle} />
            <EntryRow title="Topic of today’s class (optional)" value={topic} onChange={setTopic} />
            <EntryRow title="Course" value={course} onChange={setCourse} />
          </Group>

          <Group title="Language & Vocabulary">
            <ComboRow
              title="Spoken Language"
              value={language}
              options={LANGUAGES.map((l) => ({ value: l.code, label: l.label }))}
              onChange={setLanguage}
            />
            <ComboRow
              title="Notes Language"
              value={notesLanguage}
              options={NOTES_LANGUAGES.map((l) => ({ value: l.code, label: l.label }))}
              onChange={setNotesLanguage}
            />
            <EntryRow
              title="Terms & names the teacher uses (comma separated)"
              value={glossary}
              onChange={setGlossary}
              multiline
              placeholder="e.g. eigenvalue, Laplace transform, Prof. Ben Salah"
            />
          </Group>

          <div className="button-row">
            <Button label="Import a Recording…" icon="audio-file" onClick={() => onImport(setup)} />
            {folderId && <Button label="Course Settings" icon="settings" variant="flat" onClick={() => select({ kind: "folder", id: folderId })} />}
          </div>
        </div>
      </div>
    </div>
  );
}

function Wave({ level, paused }: { level: number; paused: boolean }) {
  const [bars, setBars] = useState<number[]>(() => Array(72).fill(0));
  const last = useRef(0);
  useEffect(() => {
    const now = performance.now();
    if (now - last.current < 70) return;
    last.current = now;
    setBars((b) => [...b.slice(1), paused ? 0 : level]);
  }, [level, paused]);
  return (
    <div className={`wave${paused ? " paused" : ""}`} aria-hidden="true">
      {bars.map((v, i) => (
        <span key={i} style={{ height: `${Math.max(4, v * 80)}px` }} />
      ))}
    </div>
  );
}

function LiveView({ noteId }: { noteId: Id }) {
  const live = useApp((s) => s.live);
  const note = useApp((s) => s.notes[noteId]);
  const chunks = useApp((s) => s.chunks[noteId]) ?? [];
  const online = useApp((s) => s.online);
  const pace = useApp((s) => s.server.pace);
  const notice = useApp((s) => s.notices[noteId]);
  const select = useApp((s) => s.select);
  const toast = useApp((s) => s.toast);
  const [stopping, setStopping] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);

  const waiting = chunks.filter((c) => c.status === "pending" || c.status === "transcribed").length;
  const untranscribed = chunks.filter((c) => c.status === "pending").length;

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [chunks.length]);

  async function stop() {
    setStopping(true);
    const id = await stopRecording();
    setStopping(false);
    if (id) {
      select({ kind: "note", id });
      toast("Recording saved — writing notes");
    }
  }

  return (
    <div className="toolbar-view">
      <HeaderBar title={<WindowTitle title={note?.titleLocked ? note.title : "Recording"} subtitle={note?.course || undefined} />} />
      {live.interrupted && (
        <Banner
          tone="error"
          action={{
            label: "Resume",
            onClick: () => void recoverMicrophone().then((ok) => !ok && toast("The microphone is still unavailable")),
          }}
        >
          The microphone stopped while Dump was in the background.
        </Banner>
      )}
      {!live.interrupted && !live.awake && (
        <Banner tone="warning">Turn off Auto-Lock or keep touching the screen — locking the phone stops the microphone.</Banner>
      )}
      <div className="scroll">
        <div className="recorder">
          <div className="rec-state">
            {live.paused ? (
              <span className="dim">Paused</span>
            ) : (
              <>
                <span className="status-dot recording" />
                <span>Recording</span>
              </>
            )}
          </div>
          <div className="rec-time">{clock(live.elapsed)}</div>
          <Wave level={live.level} paused={live.paused} />
          <div className="rec-controls">
            <Button
              size="large"
              icon={live.paused ? "record" : "pause"}
              title={live.paused ? "Resume" : "Pause"}
              className={live.paused ? "destructive-text" : undefined}
              onClick={() => (live.paused ? resumeRecording() : pauseRecording())}
            />
            <Button size="huge" variant="destructive" icon="stop" title="Stop and write notes" disabled={stopping} onClick={() => void stop()} />
          </div>
          <p className="caption dim" style={{ margin: 0, textAlign: "center" }}>
            {!online
              ? `Offline — ${waiting} segment${waiting === 1 ? "" : "s"} saved, processing resumes when you are back online`
              : notice
                ? `${notice} Recording continues; nothing is lost.`
                : untranscribed > 1
                  ? `Transcribing… ${untranscribed} segments in the queue`
                  : `Transcript appears every ${Math.round((pace.segmentSec * 2) / 3)}–${Math.round((pace.segmentSec * 4) / 3)} seconds`}
          </p>
        </div>
        <div className="clamp" style={{ paddingTop: 6 }}>
          {chunks.some((c) => c.status !== "silent") && (
            <div className="notes-card live-transcript">
              {chunks.map((c) =>
                c.status === "done" && c.clean ? (
                  <Markdown key={c.id}>{markTranscript(c.clean)}</Markdown>
                ) : c.status === "transcribed" && c.raw ? (
                  <p key={c.id} className="pending">
                    {c.raw}
                  </p>
                ) : c.status === "pending" ? (
                  <p key={c.id} className="pending">
                    <Icon name="transcript" /> {clock(c.startSec)} — waiting to be transcribed…
                  </p>
                ) : null,
              )}
              <div ref={bottom} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
