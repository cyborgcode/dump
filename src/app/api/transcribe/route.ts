import { features } from "@/lib/server/config";
import { checkPasscode, clampText, errorResponse, json } from "@/lib/server/http";
import { SttError, transcribe } from "@/lib/server/stt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const MAX_BYTES = 4 * 1024 * 1024;

export async function POST(req: Request) {
  const denied = checkPasscode(req);
  if (denied) return denied;
  if (!features.stt) return errorResponse("Speech-to-text is not configured on the server (GROQ_API_KEY or TRANSCRIBE_API_KEY).", 503);

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return errorResponse("Expected multipart form data.", 400);
  }
  const audio = form.get("audio");
  if (!(audio instanceof Blob) || audio.size === 0) return errorResponse("Missing audio.", 400);
  if (audio.size > MAX_BYTES) return errorResponse("Audio segment too large.", 413);

  const language = clampText(form.get("language"), 12).trim();
  const prompt = clampText(form.get("prompt"), 1200);

  try {
    const result = await transcribe(audio, {
      language: /^[a-z]{2,3}$/.test(language) ? language : undefined,
      prompt: prompt || undefined,
      signal: req.signal,
    });
    return json(result);
  } catch (error) {
    if (error instanceof SttError) return errorResponse(error.message, error.status, error.retryAfter);
    if (error instanceof Error && error.name === "AbortError") return errorResponse("Cancelled.", 499);
    return errorResponse("Speech-to-text request failed.", 502);
  }
}
