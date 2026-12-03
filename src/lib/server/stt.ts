import "server-only";
import { config } from "./config";
import { parseDelay } from "./llm-types";

export interface SttResult {
  /** Plain recognizer text. */
  text: string;
  /** Same text with low-confidence spans wrapped in ⟦ ⟧. */
  marked: string;
  /** Share of the text the recognizer was unsure about (0..1). */
  uncertainty: number;
}

interface WhisperSegment {
  text: string;
  avg_logprob?: number;
  no_speech_prob?: number;
  compression_ratio?: number;
}

interface TokenLogprob {
  token: string;
  logprob: number;
}

export class SttError extends Error {
  constructor(
    message: string,
    public status: number,
    public retryAfter?: number,
  ) {
    super(message);
  }
}

function usesVerboseJson(model: string): boolean {
  return /whisper/i.test(model);
}

function usesLogprobs(model: string): boolean {
  return /^gpt-4o.*transcribe/i.test(model);
}

export async function transcribe(
  audio: Blob,
  opts: { language?: string; prompt?: string; signal?: AbortSignal },
): Promise<SttResult> {
  const { apiKey, baseUrl, model, label } = config.stt;
  const form = new FormData();
  form.append("file", audio, "segment.wav");
  form.append("model", model);
  form.append("temperature", "0");
  if (opts.language) form.append("language", opts.language);
  // Whisper reads at most 224 prompt tokens; keep the end, which is the most recent context.
  if (opts.prompt) form.append("prompt", usesVerboseJson(model) ? opts.prompt.slice(-600) : opts.prompt);
  if (usesVerboseJson(model)) {
    form.append("response_format", "verbose_json");
  } else {
    form.append("response_format", "json");
    if (usesLogprobs(model)) form.append("include[]", "logprobs");
  }

  let res: Response;
  try {
    res = await fetch(`${baseUrl}/audio/transcriptions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
      signal: opts.signal,
    });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") throw error;
    throw new SttError(`Could not reach ${label}.`, 502);
  }
  if (!res.ok) {
    let raw = "";
    try {
      raw = await res.text();
    } catch {
      /* ignore */
    }
    let detail = raw.slice(0, 300);
    try {
      detail = (JSON.parse(raw) as { error?: { message?: string } }).error?.message ?? detail;
    } catch {
      /* not JSON */
    }
    if (res.status === 401 || res.status === 403) {
      throw new SttError(`${label} rejected the speech-to-text API key.`, 503);
    }
    if (res.status === 404) {
      throw new SttError(`${label} has no speech-to-text model "${model}".`, 503);
    }
    if (res.status === 429) {
      const daily = /per day|\(ash\)|\(asd\)|\(rpd\)|daily/i.test(detail);
      const retryAfter =
        parseDelay(res.headers.get("retry-after")) ??
        parseDelay(detail.match(/try again in ((?:\d+h)?(?:\d+m)?(?:\d+(?:\.\d+)?s)?)/i)?.[1]);
      throw new SttError(
        daily
          ? `The free transcription limit of ${label} is used up for now. Dump continues automatically when it resets.`
          : `${label} transcription rate limit reached. Dump retries automatically.`,
        429,
        retryAfter,
      );
    }
    const status = res.status >= 500 ? 502 : 400;
    throw new SttError(`Speech-to-text failed (${res.status})${detail ? `: ${detail}` : ""}`, status);
  }

  const data = (await res.json()) as {
    text?: string;
    segments?: WhisperSegment[];
    logprobs?: TokenLogprob[];
  };
  const text = (data.text ?? "").trim();

  if (Array.isArray(data.segments) && data.segments.length > 0) {
    return fromSegments(data.segments, text);
  }
  if (Array.isArray(data.logprobs) && data.logprobs.length > 0) {
    return fromLogprobs(data.logprobs, text);
  }
  return { text, marked: text, uncertainty: 0 };
}

function fromSegments(segments: WhisperSegment[], text: string): SttResult {
  let unsure = 0;
  let total = 0;
  const parts = segments.map((s) => {
    const t = s.text.trim();
    total += t.length;
    const lowConfidence =
      (s.avg_logprob ?? 0) < -0.8 ||
      (s.compression_ratio ?? 0) > 2.4 ||
      ((s.no_speech_prob ?? 0) > 0.6 && (s.avg_logprob ?? 0) < -0.5);
    if (lowConfidence && t) {
      unsure += t.length;
      return `⟦${t}⟧`;
    }
    return t;
  });
  return { text, marked: parts.filter(Boolean).join(" "), uncertainty: total ? unsure / total : 0 };
}

/** Wraps runs of low-probability tokens, widened to whole words. */
function fromLogprobs(tokens: TokenLogprob[], text: string): SttResult {
  const joined = tokens.map((t) => t.token).join("");
  if (joined.trim() !== text) return { text, marked: text, uncertainty: 0 };

  // Group tokens into words (a token starting with whitespace starts a new word).
  const words: { text: string; minLogprob: number }[] = [];
  for (const t of tokens) {
    const startsWord = /^\s/.test(t.token) || words.length === 0;
    if (startsWord) words.push({ text: t.token, minLogprob: t.logprob });
    else {
      const w = words[words.length - 1];
      w.text += t.token;
      w.minLogprob = Math.min(w.minLogprob, t.logprob);
    }
  }

  const threshold = Math.log(0.35);
  let out = "";
  let open = false;
  let unsure = 0;
  for (const w of words) {
    const low = w.minLogprob < threshold && w.text.trim().length > 0;
    const lead = w.text.match(/^\s*/)?.[0] ?? "";
    const body = w.text.slice(lead.length);
    if (low && !open) {
      out += `${lead}⟦${body}`;
      open = true;
    } else if (!low && open) {
      out += `⟧${lead}${body}`;
      open = false;
    } else {
      out += w.text;
    }
    if (low) unsure += body.length;
  }
  if (open) out += "⟧";
  return { text, marked: out.trim(), uncertainty: text.length ? unsure / text.length : 0 };
}
