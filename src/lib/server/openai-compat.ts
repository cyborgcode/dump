import "server-only";
import type { LlmProvider } from "./config";
import { LlmError, parseDelay, type ChatRequest, type StreamEvent } from "./llm-types";

/**
 * Client for OpenAI-compatible chat completion APIs: Groq, Gemini (OpenAI endpoint),
 * OpenRouter, Ollama, vLLM, LM Studio and others.
 */

function requestBody(p: LlmProvider, req: ChatRequest, stream: boolean): string {
  const body: Record<string, unknown> = {
    model: p.model,
    messages: [
      { role: "system", content: req.system },
      { role: "user", content: req.user },
    ],
    max_tokens: req.maxTokens ?? p.maxOutputTokens,
    stream,
  };
  if (p.reasoningEffort) body.reasoning_effort = p.reasoningEffort;
  return JSON.stringify(body);
}

async function post(p: LlmProvider, req: ChatRequest, stream: boolean): Promise<Response> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (p.apiKey) headers.Authorization = `Bearer ${p.apiKey}`;
  let res: Response;
  try {
    res = await fetch(`${p.baseUrl}/chat/completions`, {
      method: "POST",
      headers,
      body: requestBody(p, req, stream),
      signal: req.signal,
    });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") throw error;
    throw new LlmError(`Could not reach ${p.label}.`, 502);
  }
  if (!res.ok) throw await responseError(p, res);
  return res;
}

/** Pulls a readable message out of the many error shapes providers use. */
function errorDetail(raw: string): string {
  try {
    const data = JSON.parse(raw) as unknown;
    const first = Array.isArray(data) ? data[0] : data;
    const err = (first as { error?: { message?: string } | string })?.error;
    if (typeof err === "string") return err;
    if (err?.message) return err.message;
    const message = (first as { message?: string })?.message;
    if (message) return message;
  } catch {
    /* not JSON */
  }
  return raw.slice(0, 300);
}

function retryAfterFrom(res: Response, raw: string): number | undefined {
  const header = parseDelay(res.headers.get("retry-after"));
  if (header !== undefined) return header;
  // Groq: "Please try again in 7.5s" / "in 2m30.5s". Gemini: "Please retry in 39.2s" or retryDelay "39s".
  const text = raw.match(/(?:try again|retry) in ((?:\d+h)?(?:\d+m)?(?:\d+(?:\.\d+)?s)?)/i)?.[1];
  const fromText = parseDelay(text);
  if (fromText !== undefined) return fromText;
  return parseDelay(raw.match(/"retryDelay"\s*:\s*"([\d.]+s)"/)?.[1]);
}

async function responseError(p: LlmProvider, res: Response): Promise<LlmError> {
  let raw = "";
  try {
    raw = await res.text();
  } catch {
    /* ignore */
  }
  const detail = errorDetail(raw);
  const lower = detail.toLowerCase();

  if (res.status === 401 || res.status === 403) {
    return new LlmError(`${p.label} rejected the API key (${p.keyEnv}).`, 503);
  }
  if (res.status === 404) {
    return new LlmError(`${p.label} has no model "${p.model}". Set ${p.modelEnv} to a model your account can use.`, 503);
  }
  if (res.status === 413 || lower.includes("request too large") || lower.includes("context length") || lower.includes("too many tokens")) {
    return new LlmError(
      `Too much text for one ${p.label} request (${detail}). Lower NOTES_MAX_INPUT_TOKENS or CLEAN_BATCH_SECONDS.`,
      413,
    );
  }
  if (res.status === 429) {
    const daily = /per day|\(rpd\)|\(tpd\)|daily|perday/i.test(detail);
    const message = daily
      ? `The free daily limit of ${p.label} is used up. Dump continues automatically when it resets.`
      : `${p.label} rate limit reached. Dump retries automatically.`;
    return new LlmError(message, 429, retryAfterFrom(res, raw));
  }
  if (res.status >= 500) return new LlmError(`${p.label} is having trouble (${res.status}). Retrying later.`, 502);
  return new LlmError(`${p.label} rejected the request: ${detail || res.status}`, 400);
}

/** Removes the <think>…</think> blocks some open models put in their answer. */
export function stripThink(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/g, "").replace(/<think>[\s\S]*$/, "").trim();
}

function contentOf(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    return value.map((part) => (typeof part === "string" ? part : ((part as { text?: string })?.text ?? ""))).join("");
  }
  return "";
}

export async function chatComplete(p: LlmProvider, req: ChatRequest): Promise<string> {
  const res = await post(p, req, false);
  const data = (await res.json()) as {
    choices?: { message?: { content?: unknown }; finish_reason?: string }[];
  };
  const choice = data.choices?.[0];
  const text = stripThink(contentOf(choice?.message?.content));
  if (!text && choice?.finish_reason === "length") {
    throw new LlmError(`${p.label} ran out of output tokens before answering.`, 422);
  }
  return text;
}

/** Streams the answer. Emits "start" once the provider accepted the request, so errors can still become HTTP statuses. */
export async function* chatStream(p: LlmProvider, req: ChatRequest): AsyncGenerator<StreamEvent> {
  const res = await post(p, req, true);
  yield { type: "start" };
  if (!res.body) throw new LlmError(`${p.label} sent an empty response.`, 502);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let stopReason: string | null = null;
  let lastPing = Date.now();
  // A leading <think> block is held back until it closes.
  let head = "";
  let headDone = false;

  function* emit(text: string): Generator<StreamEvent> {
    if (headDone) {
      if (text) yield { type: "delta", text };
      return;
    }
    head += text;
    const trimmed = head.trimStart();
    if (trimmed.startsWith("<think>")) {
      const end = trimmed.indexOf("</think>");
      if (end < 0) return;
      head = trimmed.slice(end + "</think>".length).trimStart();
    } else if (trimmed.length < "<think>".length && "<think>".startsWith(trimmed)) {
      return;
    }
    headDone = true;
    if (head) yield { type: "delta", text: head };
    head = "";
  }

  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let nl: number;
      while ((nl = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (payload === "[DONE]") continue;
        let chunk: {
          error?: { message?: string; code?: number | string };
          choices?: { delta?: { content?: unknown; reasoning?: unknown; reasoning_content?: unknown }; finish_reason?: string | null }[];
        };
        try {
          chunk = JSON.parse(payload);
        } catch {
          continue;
        }
        if (chunk.error) {
          const code = Number(chunk.error.code);
          throw new LlmError(`${p.label}: ${chunk.error.message ?? "stream error"}`, code === 429 ? 429 : 502);
        }
        const choice = chunk.choices?.[0];
        if (!choice) continue;
        const text = contentOf(choice.delta?.content);
        if (text) yield* emit(text);
        else if ((choice.delta?.reasoning || choice.delta?.reasoning_content) && Date.now() - lastPing > 10_000) {
          lastPing = Date.now();
          yield { type: "ping" };
        }
        if (choice.finish_reason) stopReason = choice.finish_reason;
      }
    }
  } catch (error) {
    if (error instanceof LlmError) throw error;
    if (error instanceof Error && error.name === "AbortError") throw error;
    throw new LlmError(`The connection to ${p.label} dropped.`, 502);
  }
  const rest = headDone ? "" : stripThink(head);
  if (rest) yield { type: "delta", text: rest };
  yield { type: "done", stopReason };
}
