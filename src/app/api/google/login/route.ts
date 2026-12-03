import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { config, features } from "@/lib/server/config";
import { randomToken } from "@/lib/server/crypto";
import { SCOPES, STATE_COOKIE, redirectUri } from "@/lib/server/google";
import { errorResponse, originOf } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!features.drive) return errorResponse("Google Drive is not configured on the server.", 503);
  const state = randomToken();
  const jar = await cookies();
  jar.set(STATE_COOKIE, state, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 600 });

  const params = new URLSearchParams({
    client_id: config.google.clientId,
    redirect_uri: redirectUri(originOf(req)),
    response_type: "code",
    scope: SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
  });
  return NextResponse.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`, 302);
}
