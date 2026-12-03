import { config, features } from "@/lib/server/config";
import { checkPasscode, json } from "@/lib/server/http";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  return json({
    passcodeRequired: Boolean(config.passcode),
    passcodeOk: checkPasscode(req) === null,
    features,
    sttModel: features.stt ? config.stt.model : null,
  });
}
