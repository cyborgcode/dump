import "server-only";

type Effort = "low" | "medium" | "high" | "xhigh" | "max";

function effort(value: string | undefined, fallback: Effort): Effort {
  const allowed: Effort[] = ["low", "medium", "high", "xhigh", "max"];
  return allowed.includes(value as Effort) ? (value as Effort) : fallback;
}

function env(name: string): string {
  return (process.env[name] || "").trim();
}

function int(name: string): number | undefined {
  const raw = env(name);
  if (!raw) return undefined;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : undefined;
}

function trimUrl(url: string): string {
  return url.replace(/\/+$/, "");
}

// Overridable for proxies and tests.
const GROQ_BASE = trimUrl(env("GROQ_BASE_URL") || "https://api.groq.com/openai/v1");
const GEMINI_BASE = trimUrl(env("GEMINI_BASE_URL") || "https://generativelanguage.googleapis.com/v1beta/openai");

export type Role = "clean" | "notes";
export type ProviderId = "anthropic" | "groq" | "gemini" | "custom";

/** A language model used for one step of the pipeline. */
export interface LlmProvider {
  id: ProviderId;
  /** Human name, shown in Preferences and error messages. */
  label: string;
  kind: "anthropic" | "openai";
  baseUrl: string;
  apiKey: string;
  model: string;
  /** Environment variable that sets the model, for error messages. */
  modelEnv: string;
  /** Environment variable that holds the key, for error messages. */
  keyEnv: string;
  /** `reasoning_effort` for OpenAI-compatible reasoning models ("" = not sent). */
  reasoningEffort: string;
  maxOutputTokens: number;
  /** Largest transcript (in tokens) sent in one notes request; 0 = no limit. Longer lectures are split and merged. */
  maxInputTokens: number;
  /** Seconds of audio repaired per request; 0 = each segment as soon as it is transcribed. */
  cleanBatchSec: number;
}

function anthropicProvider(role: Role): LlmProvider | null {
  if (!env("ANTHROPIC_API_KEY") && !env("ANTHROPIC_AUTH_TOKEN")) return null;
  return {
    id: "anthropic",
    label: "Anthropic",
    kind: "anthropic",
    baseUrl: "",
    apiKey: "",
    model: env("DUMP_MODEL") || "claude-opus-5-5",
    modelEnv: "DUMP_MODEL",
    keyEnv: "ANTHROPIC_API_KEY",
    reasoningEffort: role === "clean" ? effort(env("DUMP_CLEAN_EFFORT"), "medium") : effort(env("DUMP_NOTES_EFFORT"), "high"),
    maxOutputTokens: role === "clean" ? 16000 : 64000,
    maxInputTokens: 0,
    cleanBatchSec: 0,
  };
}

function groqProvider(role: Role): LlmProvider | null {
  const apiKey = env("GROQ_API_KEY");
  if (!apiKey) return null;
  // Free tier: small tokens-per-minute budget, so requests stay small and long lectures are split.
  return {
    id: "groq",
    label: "Groq",
    kind: "openai",
    baseUrl: GROQ_BASE,
    apiKey,
    model: env("GROQ_MODEL") || "openai/gpt-oss-120b",
    modelEnv: "GROQ_MODEL",
    keyEnv: "GROQ_API_KEY",
    reasoningEffort: role === "clean" ? "low" : "medium",
    maxOutputTokens: role === "clean" ? 3000 : 3500,
    maxInputTokens: 3000,
    cleanBatchSec: 240,
  };
}

function geminiProvider(role: Role): LlmProvider | null {
  const apiKey = env("GEMINI_API_KEY");
  if (!apiKey) return null;
  // Flash-Lite has the most generous free daily quota of the Gemini models and a huge context,
  // so it can repair the transcript as the lecture goes and write the notes in one request.
  const notesModel = role === "notes" ? env("GEMINI_NOTES_MODEL") : "";
  return {
    id: "gemini",
    label: "Gemini",
    kind: "openai",
    baseUrl: GEMINI_BASE,
    apiKey,
    model: notesModel || env("GEMINI_MODEL") || "gemini-flash-lite-latest",
    modelEnv: notesModel ? "GEMINI_NOTES_MODEL" : "GEMINI_MODEL",
    keyEnv: "GEMINI_API_KEY",
    reasoningEffort: "",
    maxOutputTokens: role === "clean" ? 8000 : 16000,
    maxInputTokens: 0,
    cleanBatchSec: 150,
  };
}

function customProvider(): LlmProvider | null {
  const baseUrl = trimUrl(env("LLM_BASE_URL"));
  const model = env("LLM_MODEL");
  if (!baseUrl || !model) return null;
  let label = "Custom model";
  try {
    label = new URL(baseUrl).hostname.replace(/^api\./, "");
  } catch {
    /* keep default */
  }
  return {
    id: "custom",
    label,
    kind: "openai",
    baseUrl,
    apiKey: env("LLM_API_KEY"),
    model,
    modelEnv: "LLM_MODEL",
    keyEnv: "LLM_API_KEY",
    reasoningEffort: env("LLM_REASONING_EFFORT"),
    maxOutputTokens: int("LLM_MAX_OUTPUT_TOKENS") || 8192,
    maxInputTokens: 0,
    cleanBatchSec: 0,
  };
}

function build(id: ProviderId, role: Role): LlmProvider | null {
  switch (id) {
    case "anthropic":
      return anthropicProvider(role);
    case "groq":
      return groqProvider(role);
    case "gemini":
      return geminiProvider(role);
    case "custom":
      return customProvider();
  }
}

/** Picks the provider for a step: an explicit CLEAN_PROVIDER / NOTES_PROVIDER, else the first one configured. */
function resolve(role: Role): LlmProvider | null {
  const forced = env(role === "clean" ? "CLEAN_PROVIDER" : "NOTES_PROVIDER").toLowerCase() as ProviderId;
  const order: ProviderId[] = ["anthropic", "custom", "gemini", "groq"];
  const candidates = order.includes(forced) ? [forced, ...order.filter((id) => id !== forced)] : order;
  for (const id of candidates) {
    const provider = build(id, role);
    if (!provider) continue;
    const batch = int("CLEAN_BATCH_SECONDS");
    const maxInput = int("NOTES_MAX_INPUT_TOKENS");
    if (batch !== undefined) provider.cleanBatchSec = Math.min(600, batch);
    if (maxInput !== undefined) provider.maxInputTokens = maxInput;
    return provider;
  }
  return null;
}

function resolveStt() {
  const key = env("TRANSCRIBE_API_KEY");
  if (key) {
    const baseUrl = trimUrl(env("TRANSCRIBE_BASE_URL") || "https://api.openai.com/v1");
    let label = "Speech-to-text";
    try {
      const host = new URL(baseUrl).hostname;
      label = host.includes("openai.com") ? "OpenAI" : host.includes("groq.com") ? "Groq" : host.replace(/^api\./, "");
    } catch {
      /* keep default */
    }
    return { apiKey: key, baseUrl, model: env("TRANSCRIBE_MODEL") || "gpt-4o-transcribe", label, free: label === "Groq" };
  }
  const groq = env("GROQ_API_KEY");
  if (groq) return { apiKey: groq, baseUrl: GROQ_BASE, model: env("GROQ_STT_MODEL") || "whisper-large-v3", label: "Groq", free: true };
  return { apiKey: "", baseUrl: "", model: "", label: "", free: false };
}

const stt = resolveStt();

export const config = {
  llm: { clean: resolve("clean"), notes: resolve("notes") },
  stt,
  /** Target length of a recorded segment. Longer segments mean fewer requests on free plans. */
  segmentSec: Math.min(90, Math.max(15, int("SEGMENT_SECONDS") ?? (stt.free ? 75 : 30))),
  google: {
    clientId: env("GOOGLE_CLIENT_ID"),
    clientSecret: env("GOOGLE_CLIENT_SECRET"),
  },
  sessionSecret: env("SESSION_SECRET"),
  passcode: env("APP_PASSCODE"),
  publicUrl: trimUrl(env("PUBLIC_URL")),
};

export const features = {
  llm: Boolean(config.llm.clean && config.llm.notes),
  stt: Boolean(config.stt.apiKey),
  drive: Boolean(config.google.clientId && config.google.clientSecret && config.sessionSecret.length >= 16),
};
