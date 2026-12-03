import "server-only";
import { cookies } from "next/headers";
import { config } from "./config";
import { seal, unseal } from "./crypto";

export const SESSION_COOKIE = "dump_drive";
export const STATE_COOKIE = "dump_oauth_state";
export const SCOPES = ["https://www.googleapis.com/auth/drive.file", "openid", "email"];

export interface DriveSession {
  refreshToken: string;
  email: string;
}

export function redirectUri(origin: string): string {
  return `${origin}/api/google/callback`;
}

export async function readSession(): Promise<DriveSession | null> {
  const jar = await cookies();
  return unseal<DriveSession>(jar.get(SESSION_COOKIE)?.value);
}

export async function writeSession(session: DriveSession): Promise<void> {
  const jar = await cookies();
  jar.set(SESSION_COOKIE, seal(session), {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
}

export async function clearSession(): Promise<void> {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
}

interface TokenResponse {
  access_token?: string;
  expires_in?: number;
  refresh_token?: string;
  id_token?: string;
  error?: string;
  error_description?: string;
}

export async function exchangeCode(code: string, origin: string): Promise<TokenResponse> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: config.google.clientId,
      client_secret: config.google.clientSecret,
      redirect_uri: redirectUri(origin),
      grant_type: "authorization_code",
    }),
  });
  return (await res.json()) as TokenResponse;
}

export async function refreshAccessToken(refreshToken: string): Promise<TokenResponse & { ok: boolean }> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      refresh_token: refreshToken,
      client_id: config.google.clientId,
      client_secret: config.google.clientSecret,
      grant_type: "refresh_token",
    }),
  });
  const body = (await res.json()) as TokenResponse;
  return { ...body, ok: res.ok && Boolean(body.access_token) };
}

/** Reads the email claim of an ID token received directly from Google's token endpoint over TLS. */
export function emailFromIdToken(idToken: string | undefined): string {
  if (!idToken) return "";
  try {
    const payload = JSON.parse(Buffer.from(idToken.split(".")[1] ?? "", "base64url").toString("utf8")) as {
      email?: string;
    };
    return payload.email ?? "";
  } catch {
    return "";
  }
}

export async function revoke(token: string): Promise<void> {
  try {
    await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, { method: "POST" });
  } catch {
    /* best effort */
  }
}
