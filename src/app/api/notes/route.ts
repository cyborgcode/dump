import { describeError, streamNotes } from "@/lib/server/anthropic";
import { features } from "@/lib/server/config";
import { checkPasscode, clampText, errorResponse } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Streams newline-delimited JSON: {"t":"..."} deltas, then {"done":true} or {"error":"..."}. */
export async function POST(req: Request) {
  const denied = checkPasscode(req);
  if (denied) return denied;
  if (!features.llm) return errorResponse("The notes engine is not configured on the server (ANTHROPIC_API_KEY).", 503);

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return errorResponse("Expected JSON.", 400);
  }
  const transcript = clampText(body.transcript, 600_000).trim();
  if (!transcript) return errorResponse("The transcript is empty.", 400);

  const encoder = new TextEncoder();
  const input = {
    course: clampText(body.course, 200),
    topic: clampText(body.topic, 300),
    glossary: clampText(body.glossary, 2000),
    notesLanguage: clampText(body.notesLanguage, 40),
    date: clampText(body.date, 40),
    durationMin: Math.max(0, Math.round(Number(body.durationMin) || 0)),
    transcript,
    extra: clampText(body.extra, 1000),
  };

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (obj: unknown) => controller.enqueue(encoder.encode(JSON.stringify(obj) + "\n"));
      try {
        for await (const event of streamNotes(input, req.signal)) {
          if (event.type === "delta") send({ t: event.text });
          else send({ done: true, stop: event.stopReason });
        }
      } catch (error) {
        const { message } = describeError(error);
        try {
          send({ error: message });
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
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Accel-Buffering": "no",
    },
  });
}
