import { cleanSegment, describeError } from "@/lib/server/anthropic";
import { features } from "@/lib/server/config";
import { checkPasscode, clampText, errorResponse, json } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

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
  const segment = clampText(body.segment, 20000).trim();
  if (!segment) return json({ text: "" });

  try {
    const text = await cleanSegment(
      {
        course: clampText(body.course, 200),
        topic: clampText(body.topic, 300),
        glossary: clampText(body.glossary, 2000),
        language: clampText(body.language, 40),
        previous: clampText(body.previous, 4000),
        segment,
        start: clampText(body.start, 16),
      },
      req.signal,
    );
    return json({ text });
  } catch (error) {
    const { message, status } = describeError(error);
    return errorResponse(message, status);
  }
}
