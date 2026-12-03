import "server-only";

type Effort = "low" | "medium" | "high" | "xhigh" | "max";

function effort(value: string | undefined, fallback: Effort): Effort {
  const allowed: Effort[] = ["low", "medium", "high", "xhigh", "max"];
  return allowed.includes(value as Effort) ? (value as Effort) : fallback;
}

export const config = {
  model: process.env.DUMP_MODEL || "claude-opus-5-5",
  cleanEffort: effort(process.env.DUMP_CLEAN_EFFORT, "medium"),
  notesEffort: effort(process.env.DUMP_NOTES_EFFORT, "high"),
  stt: {
    apiKey: process.env.TRANSCRIBE_API_KEY || "",
    baseUrl: (process.env.TRANSCRIBE_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, ""),
    model: process.env.TRANSCRIBE_MODEL || "gpt-4o-transcribe",
  },
  google: {
    clientId: process.env.GOOGLE_CLIENT_ID || "",
    clientSecret: process.env.GOOGLE_CLIENT_SECRET || "",
  },
  sessionSecret: process.env.SESSION_SECRET || "",
  passcode: process.env.APP_PASSCODE || "",
  publicUrl: (process.env.PUBLIC_URL || "").replace(/\/+$/, ""),
};

export const features = {
  llm: Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN),
  stt: Boolean(config.stt.apiKey),
  drive: Boolean(config.google.clientId && config.google.clientSecret && config.sessionSecret.length >= 16),
};
