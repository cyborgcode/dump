import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { features } from "@/lib/server/config";
import { STATE_COOKIE, emailFromIdToken, exchangeCode, writeSession } from "@/lib/server/google";
import { originOf } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const origin = originOf(req);
  const back = (status: string) => NextResponse.redirect(`${origin}/?drive=${status}`, 302);
  if (!features.drive) return back("unavailable");

  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const jar = await cookies();
  const expected = jar.get(STATE_COOKIE)?.value;
  jar.delete(STATE_COOKIE);

  if (url.searchParams.get("error")) return back("denied");
  if (!code || !state || !expected || state !== expected) return back("error");

  const tokens = await exchangeCode(code, origin);
  if (!tokens.refresh_token) return back("error");

  await writeSession({ refreshToken: tokens.refresh_token, email: emailFromIdToken(tokens.id_token) });
  return back("connected");
}
