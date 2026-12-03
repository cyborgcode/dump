import type { ChunkMeta, Note } from "./types";

export function uid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function clock(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(h ? 2 : 1, "0");
  const ss = String(sec).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function duration(totalSec: number): string {
  const min = Math.round(totalSec / 60);
  if (min < 1) return "< 1 min";
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

export function relativeDate(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  const startOfDay = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((startOfDay(now) - startOfDay(d)) / 86_400_000);
  const time = d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  if (days === 0) return `Today ${time}`;
  if (days === 1) return `Yesterday ${time}`;
  if (days < 7) return d.toLocaleDateString(undefined, { weekday: "long" });
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: days > 300 ? "numeric" : undefined });
}

export function defaultTitle(ts: number): string {
  const d = new Date(ts);
  return `Lecture ${d.toLocaleDateString(undefined, { day: "numeric", month: "short" })}, ${d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}`;
}

export function fileSafe(name: string): string {
  return (
    name
      .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 120) || "Untitled"
  );
}

/** Joins the rebuilt segments into one transcript, marking interruptions. */
export function assembleTranscript(chunks: ChunkMeta[], note: Pick<Note, "gaps">, withTimes = false): string {
  const gaps = [...(note.gaps ?? [])].sort((a, b) => a - b);
  const out: string[] = [];
  for (const c of chunks) {
    while (gaps.length && gaps[0] <= c.startSec + 0.01) {
      gaps.shift();
      out.push("[recording interrupted]");
    }
    const text = (c.status === "done" ? c.clean : c.status === "failed" ? c.raw : "")?.trim();
    if (!text) continue;
    out.push(withTimes ? `[${clock(c.startSec)}] ${text}` : text);
  }
  return out.join("\n\n");
}

/** Pulls a leading "# Title" line out of generated Markdown. */
export function extractTitle(markdown: string): string | null {
  const m = markdown.match(/^\s*#\s+(.+?)\s*#*\s*$/m);
  if (!m) return null;
  const first = markdown.trimStart();
  if (!first.startsWith("#") || first.startsWith("##")) return null;
  return m[1].replace(/[*_`]/g, "").trim().slice(0, 140) || null;
}

/** Longest title kept as is; about what a phone header shows without cutting. */
export const TITLE_MAX = 36;

const SEPARATOR = /\s*(?::|\s[-–—|]\s)\s*/;
// Words a shortened title should not end on (English and French).
const DANGLING = new Set(["and", "or", "of", "the", "a", "an", "in", "on", "for", "to", "with", "vs", "&", "et", "ou", "de", "du", "des", "la", "le", "les", "en", "pour", "avec", "sur"]);

/**
 * Keeps a generated title short enough to read at a glance: drops a leading
 * course name ("Linear Algebra: Elimination" → "Elimination"), otherwise keeps
 * the main part before a subtitle, and as a last resort cuts at a word boundary.
 */
export function shortTitle(title: string, context: string[] = []): string {
  let t = title.replace(/[*_`]/g, "").replace(/\s+/g, " ").trim();
  const known = context.map((c) => c.trim().toLowerCase()).filter(Boolean);
  const parts = t.split(SEPARATOR).filter(Boolean);
  if (parts.length > 1 && known.includes(parts[0].toLowerCase())) t = parts.slice(1).join(": ");
  if (t.length <= TITLE_MAX) return t;
  const main = t.split(SEPARATOR)[0];
  if (main && main !== t && main.length >= 4) t = main;
  t = t.replace(/\s*\([^)]*\)\s*$/, "");
  if (t.length <= TITLE_MAX) return t;
  const words = t.split(" ");
  const kept: string[] = [];
  for (const w of words) {
    if ([...kept, w].join(" ").length > TITLE_MAX) break;
    kept.push(w);
  }
  while (kept.length > 1 && DANGLING.has(kept[kept.length - 1].toLowerCase().replace(/[,;.]$/, ""))) kept.pop();
  return (kept.join(" ") || t.slice(0, TITLE_MAX)).replace(/[,;:.\s-]+$/, "");
}

/** Replaces the leading "# Title" line of generated Markdown. */
export function replaceLeadingTitle(markdown: string, title: string): string {
  return markdown.replace(/^(\s*)#\s+[^\n]*/, `$1# ${title}`);
}

/** Removes the leading H1 so the page header is not repeated in the body. */
export function stripLeadingTitle(markdown: string): string {
  return markdown.replace(/^\s*#\s+[^\n]*\n+/, "");
}

export const LANGUAGES: { code: string; label: string; name: string }[] = [
  { code: "auto", label: "Detect automatically", name: "" },
  { code: "en", label: "English", name: "English" },
  { code: "fr", label: "Français", name: "French" },
  { code: "ar", label: "العربية", name: "Arabic" },
  { code: "de", label: "Deutsch", name: "German" },
  { code: "es", label: "Español", name: "Spanish" },
  { code: "it", label: "Italiano", name: "Italian" },
  { code: "pt", label: "Português", name: "Portuguese" },
  { code: "nl", label: "Nederlands", name: "Dutch" },
  { code: "tr", label: "Türkçe", name: "Turkish" },
  { code: "ru", label: "Русский", name: "Russian" },
  { code: "zh", label: "中文", name: "Chinese" },
  { code: "ja", label: "日本語", name: "Japanese" },
  { code: "ko", label: "한국어", name: "Korean" },
  { code: "hi", label: "हिन्दी", name: "Hindi" },
];

export const NOTES_LANGUAGES: { code: string; label: string }[] = [
  { code: "same", label: "Same as the lecture" },
  ...LANGUAGES.filter((l) => l.code !== "auto").map((l) => ({ code: l.name, label: l.label })),
];

export function languageName(code: string): string {
  return LANGUAGES.find((l) => l.code === code)?.name ?? "";
}
