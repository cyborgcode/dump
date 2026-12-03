import { config, features } from "@/lib/server/config";
import { checkPasscode, json } from "@/lib/server/http";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  const { clean, notes } = config.llm;
  return json({
    passcodeRequired: Boolean(config.passcode),
    passcodeOk: checkPasscode(req) === null,
    features,
    providers: {
      stt: features.stt ? `${config.stt.label} · ${config.stt.model}` : null,
      clean: clean ? `${clean.label} · ${clean.model}` : null,
      notes: notes ? `${notes.label} · ${notes.model}` : null,
    },
    pace: {
      segmentSec: config.segmentSec,
      cleanBatchSec: clean?.cleanBatchSec ?? 0,
      notesMaxTokens: notes?.maxInputTokens ?? 0,
    },
  });
}
