import { features } from "@/lib/server/config";
import { clearSession, readSession, refreshAccessToken } from "@/lib/server/google";
import { errorResponse, json } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Returns a short-lived Drive access token for the signed-in browser. */
export async function POST() {
  if (!features.drive) return errorResponse("Google Drive is not configured on the server.", 503);
  const session = await readSession();
  if (!session) return json({ connected: false });

  const result = await refreshAccessToken(session.refreshToken);
  if (!result.ok) {
    if (result.error === "invalid_grant") {
      await clearSession();
      return json({ connected: false, reason: "expired" });
    }
    return errorResponse("Could not refresh the Google session.", 502);
  }
  return json({
    connected: true,
    email: session.email,
    accessToken: result.access_token,
    expiresIn: result.expires_in ?? 3600,
  });
}
