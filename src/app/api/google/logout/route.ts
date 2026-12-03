import { clearSession, readSession, revoke } from "@/lib/server/google";
import { json } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
  const session = await readSession();
  if (session) await revoke(session.refreshToken);
  await clearSession();
  return json({ connected: false });
}
