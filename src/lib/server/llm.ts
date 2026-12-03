import "server-only";
import { anthropicComplete, anthropicStream } from "./anthropic";
import { config, type LlmProvider } from "./config";
import { LlmError, type ChatRequest, type StreamEvent } from "./llm-types";
import { chatComplete, chatStream } from "./openai-compat";
import { CLEAN_SYSTEM, NOTES_SYSTEM, cleanUserMessage, notesUserMessage, type CleanInput, type NotesInput } from "./prompts";

export { LlmError };
export type { StreamEvent };

function complete(p: LlmProvider, req: ChatRequest): Promise<string> {
  return p.kind === "anthropic" ? anthropicComplete(p, req) : chatComplete(p, req);
}

function stream(p: LlmProvider, req: ChatRequest): AsyncGenerator<StreamEvent> {
  return p.kind === "anthropic" ? anthropicStream(p, req) : chatStream(p, req);
}

function tidy(text: string): string {
  return text
    .replace(/<empty\s*\/>/g, "")
    .replace(/⟦|⟧/g, "")
    .trim();
}

/** Splits the model's answer back into one text per segment. */
export function parseSegments(output: string, segments: { text: string }[]): string[] {
  const found = new Map<number, string>();
  for (const m of output.matchAll(/<segment\b[^>]*?\bn="(\d+)"[^>]*>([\s\S]*?)<\/segment>/g)) {
    found.set(Number(m[1]), m[2]);
  }
  if (found.size === 0) {
    // The model ignored the tags: keep everything, attached to the first segment.
    const whole = tidy(output.replace(/<\/?segment[^>]*>/g, ""));
    return segments.map((_, i) => (i === 0 ? whole : ""));
  }
  // A segment the model skipped keeps its raw text rather than being lost.
  return segments.map((s, i) => tidy(found.has(i + 1) ? found.get(i + 1)! : s.text));
}

/** Rebuilds one or more consecutive transcript segments. "" = no teacher speech in that segment. */
export async function cleanSegments(input: CleanInput, signal?: AbortSignal): Promise<string[]> {
  const p = config.llm.clean;
  if (!p) throw new LlmError("No language model is configured on the server.", 503);
  const output = await complete(p, { system: CLEAN_SYSTEM, user: cleanUserMessage(input), signal });
  return parseSegments(output, input.segments);
}

/** Streams the notes (or a part / merge of them) as Markdown. */
export function streamNotes(input: NotesInput, signal?: AbortSignal): AsyncGenerator<StreamEvent> {
  const p = config.llm.notes;
  if (!p) throw new LlmError("No language model is configured on the server.", 503);
  return stream(p, { system: NOTES_SYSTEM, user: notesUserMessage(input), signal });
}

export function describeError(error: unknown): { message: string; status: number; retryAfter?: number } {
  if (error instanceof LlmError) return { message: error.message, status: error.status, retryAfter: error.retryAfter };
  if (error instanceof Error && error.name === "AbortError") return { message: "Cancelled.", status: 499 };
  console.error(error);
  return { message: error instanceof Error ? error.message : "Unknown error", status: 500 };
}
