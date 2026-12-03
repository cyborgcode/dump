import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { config } from "./config";
import { CLEAN_SYSTEM, NOTES_SYSTEM, cleanUserMessage, notesUserMessage, type CleanInput, type NotesInput } from "./prompts";

let client: Anthropic | null = null;

function getClient(): Anthropic {
  client ??= new Anthropic({ maxRetries: 3 });
  return client;
}

const FALLBACK_BETA = "server-side-fallback-2026-07-01";

export class RefusalError extends Error {}

/** Rebuilds one transcript segment. Returns "" when the segment had no teacher speech. */
export async function cleanSegment(input: CleanInput, signal?: AbortSignal): Promise<string> {
  const stream = getClient().beta.messages.stream(
    {
      model: config.model,
      max_tokens: 16000,
      betas: [FALLBACK_BETA],
      fallbacks: "default",
      thinking: { type: "adaptive" },
      output_config: { effort: config.cleanEffort },
      system: [{ type: "text", text: CLEAN_SYSTEM, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: cleanUserMessage(input) }],
    },
    { signal },
  );
  const message = await stream.finalMessage();
  if (message.stop_reason === "refusal") {
    throw new RefusalError("The model declined to process this segment.");
  }
  const text = message.content
    .map((block) => (block.type === "text" ? block.text : ""))
    .join("")
    .trim();
  if (!text || text === "<empty/>") return "";
  return text.replace(/<empty\/>/g, "").replace(/⟦|⟧/g, "").trim();
}

export type NotesEvent =
  | { type: "delta"; text: string }
  | { type: "done"; stopReason: string | null };

/** Streams the notes as Markdown. */
export async function* streamNotes(input: NotesInput, signal?: AbortSignal): AsyncGenerator<NotesEvent> {
  const stream = getClient().beta.messages.stream(
    {
      model: config.model,
      max_tokens: 64000,
      betas: [FALLBACK_BETA],
      fallbacks: "default",
      thinking: { type: "adaptive" },
      output_config: { effort: config.notesEffort },
      system: [{ type: "text", text: NOTES_SYSTEM, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: notesUserMessage(input) }],
    },
    { signal },
  );

  for await (const event of stream) {
    if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
      yield { type: "delta", text: event.delta.text };
    }
  }
  const message = await stream.finalMessage();
  if (message.stop_reason === "refusal") {
    throw new RefusalError("The model declined to write notes for this transcript.");
  }
  yield { type: "done", stopReason: message.stop_reason };
}

export function describeError(error: unknown): { message: string; status: number } {
  if (error instanceof RefusalError) return { message: error.message, status: 422 };
  if (error instanceof Anthropic.AuthenticationError) {
    return { message: "The notes engine API key is missing or invalid.", status: 500 };
  }
  if (error instanceof Anthropic.RateLimitError) {
    return { message: "Rate limited by the notes engine. Retrying shortly.", status: 429 };
  }
  if (error instanceof Anthropic.BadRequestError) {
    return { message: `Notes engine rejected the request: ${error.message}`, status: 400 };
  }
  if (error instanceof Anthropic.APIError) {
    return { message: `Notes engine error (${error.status ?? "network"}).`, status: 502 };
  }
  if (error instanceof Error && error.name === "AbortError") {
    return { message: "Cancelled.", status: 499 };
  }
  return { message: error instanceof Error ? error.message : "Unknown error", status: 500 };
}
