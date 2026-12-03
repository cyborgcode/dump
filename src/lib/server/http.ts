import "server-only";
import { timingSafeEqual } from "node:crypto";
import { config } from "./config";

export function json(data: unknown, init?: number | ResponseInit): Response {
  const opts: ResponseInit = typeof init === "number" ? { status: init } : init ?? {};
  return Response.json(data, {
    ...opts,
    headers: { "Cache-Control": "no-store", ...(opts.headers ?? {}) },
  });
}

export function errorResponse(message: string, status = 500, retryAfter?: number): Response {
  const headers: Record<string, string> = {};
  if (retryAfter !== undefined) headers["Retry-After"] = String(Math.max(1, Math.ceil(retryAfter)));
  return json({ error: message }, { status, headers });
}

/** Returns an error response when the passcode is required and missing/wrong. */
export function checkPasscode(req: Request): Response | null {
  if (!config.passcode) return null;
  const given = req.headers.get("x-dump-passcode") ?? "";
  const a = Buffer.from(given);
  const b = Buffer.from(config.passcode);
  if (a.length === b.length && timingSafeEqual(a, b)) return null;
  return errorResponse("Passcode required", 401);
}

export function originOf(req: Request): string {
  if (config.publicUrl) return config.publicUrl;
  const url = new URL(req.url);
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || url.protocol.replace(":", "");
  const host = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim() || req.headers.get("host") || url.host;
  return `${proto}://${host}`;
}

export function clampText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value.length > max ? value.slice(0, max) : value;
}
