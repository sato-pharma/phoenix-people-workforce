/**
 * Phoenix CRM — filing WHEN the phone took the position it sent, and WHICH install sent it.
 *
 * The same two rules govern this file as govern `server/location-integrity.ts` beside it, and both
 * are the owner's (2026-09-25):
 *
 *   1. THE REP MUST NOT KNOW. This runs AFTER the save has already succeeded, it returns void, and
 *      nothing it writes is read back towards a rep. A visit whose provenance is perfect and one
 *      whose provenance is missing come back to him identical.
 *
 *   2. IT MUST NEVER COST A REP HIS VISIT. Every path is wrapped. The worst case is one unwritten
 *      row about a visit that is itself safely on file — never a rep standing in front of a doctor
 *      watching a save fail.
 *
 * WHY IT IS A SEPARATE FILE AND NOT FOUR MORE COLUMNS ON THE VISIT. `phoenix_crm_save_visit` is a
 * ~300-line database function that three migrations already replace in turn, and it inserts into
 * `phoenix_crm_visits` at two sites. Re-emitting it to carry four fields nothing on the save path
 * reads would put every visit at risk for evidence that is not needed until somebody asks a
 * question weeks later. So the row is written here, immediately after the save, exactly where
 * `judgeCapture` already runs.
 *
 * WHAT IS SERVER-READ AND WHAT IS NOT, deliberately:
 *
 *   · `fix_taken_at` and the install id come from the BODY — they are facts only the phone holds, and
 *     a patched build could of course lie about either. That is why neither refuses anything and why
 *     neither is ever the only evidence: the fix's own coordinates, its accuracy and the server's
 *     receipt are all on the visit already.
 *   · `app_revision`, `user_agent`, `phone_model`, `network_address` and `session_id` are read on the SERVER, from the
 *     running build and from the request's own headers and sign-in, never from the body. The address is what lets two
 *     visits far apart be seen to come from one home line (server/location-patterns.ts); the sign-in and the model are
 *     what let a visit from a colleague's phone be told from one after a cleared browser (server/visit-phones.ts).
 *
 * 🔴 NOT A DEVICE SCAN. No package list, no APK inspection, no handset serial — the owner forbids a
 * package or APK scan by name. An install id is a random value a browser keeps in its own storage and
 * clears with its site data, and the model is the one word an Android browser answers when the server asks for it
 * (`Accept-CH` in next.config.ts; his word, 26 Dec 2026: "exact phone model"). An iPhone never answers.
 */

import { cookies, headers } from "next/headers";

import { phoenixSessionCookieName, verifySessionToken } from "@/lib/auth/session-token";
import { getDeployRevision } from "@/lib/observability/deploy-identity";
import { isUuid } from "@/lib/phoenix-crm/plan-rules";
import { type ReadingMarks } from "@/lib/phoenix-crm/reading-marks";
import { clientAddress } from "@/lib/security/client-address";
import { getSupabaseAdmin } from "@/lib/supabase/server";

export type CaptureProvenanceInput = {
  visitId: string;
  seatId: string;
  repHrId: string;
  /** The Cairo business day the visit itself filed under — copied, never re-derived here. */
  visitDate: string;
  /** The server's own receipt, as the saved visit returned it. */
  capturedAt: Date;
  /** The phone's clock when it took the position (`fixTakenAt`, entry-rules.ts). */
  fixTakenAt: string | null;
  /** The phone's clock at the TAP, which is what makes the age above measurable. */
  deviceCapturedAt: string | null;
  deviceInstallId: string | null;
  /** How long the phone held this save before it arrived (visit-resend-rules.ts). Null for a save never held. */
  queuedSeconds: number | null;
  /** What the phone said beside the position (reading-marks.ts). Null is NOT ASKED: an older page. */
  readingMarks: ReadingMarks | null;
  isTest: boolean;
};

/**
 * How old the reading already was when he pressed, in whole seconds.
 *
 * 🔴 BOTH ENDS ON THE PHONE'S OWN CLOCK, so a handset that is an hour out still answers correctly —
 * the error is in both terms and cancels. Null is NOT MEASURED and must never be read as zero, which
 * is the one answer that would mean "taken at the instant he tapped".
 *
 * A NEGATIVE age — a reading stamped after the tap — is not a measurement of anything, so it lands as
 * null rather than as a clamped 0 that would read as a perfect capture. Nothing is lost: `fix_taken_at`
 * is stored raw beside it, and the visit's own `device_skew_minutes` already carries the phone's
 * disagreement with the server.
 */
export function fixAgeSeconds(fixTakenAt: string | null, deviceCapturedAt: string | null): number | null {
  if (!fixTakenAt || !deviceCapturedAt) return null;
  const taken = Date.parse(fixTakenAt);
  const tapped = Date.parse(deviceCapturedAt);
  if (Number.isNaN(taken) || Number.isNaN(tapped)) return null;
  const seconds = Math.floor((tapped - taken) / 1000);
  return seconds >= 0 ? seconds : null;
}

/** The request's own User-Agent, or null. Never throws: outside a request scope there is none. */
export async function requestUserAgent(): Promise<string | null> {
  try {
    const value = (await headers()).get("user-agent");
    return value ? value.slice(0, 400) : null;
  } catch {
    return null;
  }
}

/** The internet address the request came from, as the edge saw it, or null. Never throws, for the same reason. */
export async function requestAddress(): Promise<string | null> {
  try {
    return clientAddress({ headers: await headers() });
  } catch {
    return null;
  }
}

/** "SM-A155F" out of the header's own quotes, or null: an iPhone never sends it, and a computer sends it empty. */
export function phoneModelOf(header: string | null): string | null {
  const model = (header ?? "").replace(/^"|"$/g, "").replace(/\\(.)/g, "$1").trim().slice(0, 60);
  return model || null;
}

/** The exact model the browser named, or null. Never throws, for the same reason. */
export async function requestPhoneModel(): Promise<string | null> {
  try {
    return phoneModelOf((await headers()).get("sec-ch-ua-model"));
  } catch {
    return null;
  }
}

/** The sign-in the request came from, as the signed cookie says, or null. Never throws, for the same reason. */
export async function requestSessionId(): Promise<string | null> {
  try {
    const sid = verifySessionToken((await cookies()).get(phoenixSessionCookieName)?.value)?.sid ?? null;
    // The column is a uuid: any other shape would lose the whole row, not this one fact.
    return isUuid(sid) ? sid : null;
  } catch {
    return null;
  }
}

/**
 * Files one visit's capture provenance. Answers nothing, and swallows everything it can produce.
 *
 * A repeat save of the same visit id upserts rather than piling rows up — the visit's own id is the
 * primary key, so the one row always describes the capture that actually stands.
 */
export async function recordCaptureProvenance(input: CaptureProvenanceInput): Promise<void> {
  try {
    const { error } = await getSupabaseAdmin()
      .from("phoenix_crm_visit_capture_provenance")
      .upsert(
        {
          visit_id: input.visitId,
          seat_id: input.seatId,
          rep_hr_id: input.repHrId.toUpperCase(),
          visit_date: input.visitDate,
          captured_at: input.capturedAt.toISOString(),
          fix_taken_at: input.fixTakenAt,
          fix_age_seconds: fixAgeSeconds(input.fixTakenAt, input.deviceCapturedAt),
          queued_seconds: input.queuedSeconds,
          device_install_id: input.deviceInstallId,
          app_revision: getDeployRevision(),
          user_agent: await requestUserAgent(),
          phone_model: await requestPhoneModel(),
          network_address: await requestAddress(),
          session_id: await requestSessionId(),
          reading_marks: input.readingMarks,
          is_test: input.isTest,
        },
        { onConflict: "visit_id" },
      );
    // Logged, never thrown and never returned: the visit it describes is already saved and answered.
    if (error) console.error("[phoenix-crm] capture provenance not filed", error.message);
  } catch (error) {
    console.error("[phoenix-crm] capture provenance not filed", error);
  }
}
