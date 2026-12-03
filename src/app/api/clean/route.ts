import { features } from "@/lib/server/config";
import { checkPasscode, clampText, errorResponse, json } from "@/lib/server/http";
import { cleanSegments, describeError } from "@/lib/server/llm";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const MAX_SEGMENTS = 16;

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
  const list = Array.isArray(body.segments) ? body.segments.slice(0, MAX_SEGMENTS) : [];
  const segments = list.map((s) => {
    const item = (s ?? {}) as Record<string, unknown>;
    return { start: clampText(item.start, 16), text: clampText(item.text, 20000).trim() };
  });
  if (segments.length === 0) return errorResponse("No segments.", 400);
  if (segments.every((s) => !s.text)) return json({ texts: segments.map(() => "") });

  try {
    const texts = await cleanSegments(
      {
        course: clampText(body.course, 200),
        topic: clampText(body.topic, 300),
        glossary: clampText(body.glossary, 2000),
        language: clampText(body.language, 40),
        previous: clampText(body.previous, 4000),
        segments,
      },
      req.signal,
    );
    return json({ texts });
  } catch (error) {
    const { message, status, retryAfter } = describeError(error);
    return errorResponse(message, status, retryAfter);
  }
}
