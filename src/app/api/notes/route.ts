import { features } from "@/lib/server/config";
import { checkPasscode, clampText, errorResponse } from "@/lib/server/http";
import { describeError, streamNotes, type StreamEvent } from "@/lib/server/llm";
import type { NotesMode } from "@/lib/server/prompts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

function parseMode(body: Record<string, unknown>): NotesMode | null {
  if (body.mode === "part") {
    const index = Math.round(Number(body.index));
    const count = Math.round(Number(body.count));
    if (!(index >= 1 && count >= index && count <= 200)) return null;
    return { kind: "part", index, count };
  }
  if (body.mode === "merge") {
    const partials = Array.isArray(body.partials) ? body.partials.slice(0, 200).map((p) => clampText(p, 200_000)) : [];
    if (partials.length === 0) return null;
    return { kind: "merge", partials, final: body.final !== false };
  }
  return { kind: "full" };
}

/**
 * Streams newline-delimited JSON: {"t":"..."} deltas, {"k":1} keep-alives, then {"done":true} or {"error":"..."}.
 * Errors before the model starts answering are plain HTTP errors (with Retry-After on 429).
 */
export async function POST(req: Request) {
  const denied = checkPasscode(req);
  if (denied) return denied;
  if (!features.llm) return errorResponse("No language model is configured on the server (see the README).", 503);

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return errorResponse("Expected JSON.", 400);
  }
  const mode = parseMode(body);
  if (!mode) return errorResponse("Invalid notes request.", 400);
  const transcript = clampText(body.transcript, 600_000).trim();
  if (mode.kind !== "merge" && !transcript) return errorResponse("The transcript is empty.", 400);

  const input = {
    course: clampText(body.course, 200),
    topic: clampText(body.topic, 300),
    glossary: clampText(body.glossary, 2000),
    notesLanguage: clampText(body.notesLanguage, 40),
    date: clampText(body.date, 40),
    durationMin: Math.max(0, Math.round(Number(body.durationMin) || 0)),
    transcript,
    extra: clampText(body.extra, 1000),
    mode,
  };

  // Wait until the provider accepts the request, so rate limits and key problems get a real status code.
  let events: AsyncGenerator<StreamEvent>;
  let first: IteratorResult<StreamEvent>;
  try {
    events = streamNotes(input, req.signal);
    first = await events.next();
  } catch (error) {
    const { message, status, retryAfter } = describeError(error);
    return errorResponse(message, status, retryAfter);
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (obj: unknown) => controller.enqueue(encoder.encode(JSON.stringify(obj) + "\n"));
      const handle = (event: StreamEvent) => {
        if (event.type === "delta") send({ t: event.text });
        else if (event.type === "ping") send({ k: 1 });
        else if (event.type === "done") send({ done: true, stop: event.stopReason });
      };
      try {
        if (!first.done) handle(first.value);
        for await (const event of events) handle(event);
      } catch (error) {
        const { message, status } = describeError(error);
        try {
          send({ error: message, status });
        } catch {
          /* client gone */
        }
      } finally {
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      }
    },
    cancel() {
      void events.return?.(undefined);
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Accel-Buffering": "no",
    },
  });
}
