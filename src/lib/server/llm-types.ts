import "server-only";

export interface ChatRequest {
  system: string;
  user: string;
  maxTokens?: number;
  signal?: AbortSignal;
}

export type StreamEvent =
  | { type: "start" }
  | { type: "ping" }
  | { type: "delta"; text: string }
  | { type: "done"; stopReason: string | null };

/** An error from a model provider, already phrased for the user. */
export class LlmError extends Error {
  constructor(
    message: string,
    /** HTTP status the route answers with (429 = retry later, 503 = configuration problem). */
    public status: number,
    /** Seconds to wait before retrying, when the provider said so. */
    public retryAfter?: number,
  ) {
    super(message);
  }
}

/** Parses a delay such as "7.5s", "2m30s", "1h2m3.5s", "39s" or a Retry-After header value. */
export function parseDelay(value: string | null | undefined): number | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (/^\d+(\.\d+)?$/.test(trimmed)) return Math.ceil(Number(trimmed));
  const m = trimmed.match(/^(?:(\d+)h)?(?:(\d+)m(?!s))?(?:(\d+(?:\.\d+)?)s)?$/);
  if (m && (m[1] || m[2] || m[3])) {
    return Math.ceil(Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0));
  }
  const date = Date.parse(trimmed);
  if (!Number.isNaN(date)) return Math.max(0, Math.ceil((date - Date.now()) / 1000));
  return undefined;
}
