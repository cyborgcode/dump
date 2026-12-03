import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import type { LlmProvider } from "./config";
import { LlmError, parseDelay, type ChatRequest, type StreamEvent } from "./llm-types";

type Effort = "low" | "medium" | "high" | "xhigh" | "max";

let client: Anthropic | null = null;

function getClient(): Anthropic {
  client ??= new Anthropic({ maxRetries: 3 });
  return client;
}

const FALLBACK_BETA = "server-side-fallback-2026-07-01";

function params(p: LlmProvider, req: ChatRequest) {
  return {
    model: p.model,
    max_tokens: req.maxTokens ?? p.maxOutputTokens,
    betas: [FALLBACK_BETA],
    fallbacks: "default" as const,
    thinking: { type: "adaptive" as const },
    output_config: { effort: p.reasoningEffort as Effort },
    // Byte-stable system prompts are cached, so repeated calls during a lecture reuse the prefix.
    system: [{ type: "text" as const, text: req.system, cache_control: { type: "ephemeral" as const } }],
    messages: [{ role: "user" as const, content: req.user }],
  };
}

export async function anthropicComplete(p: LlmProvider, req: ChatRequest): Promise<string> {
  try {
    const stream = getClient().beta.messages.stream(params(p, req), { signal: req.signal });
    const message = await stream.finalMessage();
    if (message.stop_reason === "refusal") throw new LlmError("The model declined to process this part of the lecture.", 422);
    return message.content.map((block) => (block.type === "text" ? block.text : "")).join("");
  } catch (error) {
    throw toLlmError(error);
  }
}

export async function* anthropicStream(p: LlmProvider, req: ChatRequest): AsyncGenerator<StreamEvent> {
  try {
    const stream = getClient().beta.messages.stream(params(p, req), { signal: req.signal });
    let started = false;
    let lastPing = Date.now();
    for await (const event of stream) {
      if (!started) {
        started = true;
        yield { type: "start" };
      }
      if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
        yield { type: "delta", text: event.delta.text };
      } else if (Date.now() - lastPing > 10_000) {
        lastPing = Date.now();
        yield { type: "ping" };
      }
    }
    const message = await stream.finalMessage();
    if (message.stop_reason === "refusal") throw new LlmError("The model declined to write notes for this transcript.", 422);
    yield { type: "done", stopReason: message.stop_reason };
  } catch (error) {
    throw toLlmError(error);
  }
}

function retryAfterOf(error: InstanceType<typeof Anthropic.APIError>): number | undefined {
  const headers = (error as { headers?: unknown }).headers;
  if (headers instanceof Headers) return parseDelay(headers.get("retry-after"));
  if (headers && typeof headers === "object") return parseDelay((headers as Record<string, string>)["retry-after"]);
  return undefined;
}

function toLlmError(error: unknown): unknown {
  if (error instanceof LlmError) return error;
  if (error instanceof Anthropic.APIUserAbortError) return new DOMException("Cancelled", "AbortError");
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
    return new LlmError("Anthropic rejected the API key (ANTHROPIC_API_KEY).", 503);
  }
  if (error instanceof Anthropic.NotFoundError) {
    return new LlmError("Anthropic does not know the configured model. Check DUMP_MODEL.", 503);
  }
  if (error instanceof Anthropic.RateLimitError) {
    return new LlmError("Rate limited by Anthropic. Retrying shortly.", 429, retryAfterOf(error));
  }
  if (error instanceof Anthropic.BadRequestError) {
    return new LlmError(`Anthropic rejected the request: ${error.message}`, 400);
  }
  if (error instanceof Anthropic.APIError) {
    return new LlmError(`Anthropic error (${error.status ?? "network"}).`, 502);
  }
  return error;
}
