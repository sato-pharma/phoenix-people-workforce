import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { OutstationPhotoRefusedError } from "../src/lib/outstation/blank-frame.ts";
import { OutstationDuplicateClaimError } from "../src/lib/outstation/duplicate-claim-error.ts";
import {
  arrivalRefusalScope,
  clearOdometerRefusals,
  departureRefusalScope,
  readOdometerRefusals,
  recordOdometerRefusal,
  type RefusalStorage,
} from "../src/lib/outstation/odometer-refusal-memory.ts";
import { isOutstationSubmitRefusal, submitRefusalReason } from "../src/lib/outstation/submit-refusal.ts";
import { stripComments } from "./support/comment-strip.ts";

/**
 * Outstation Submit Expense — the refusals of 1–9 Dec 2026.
 *
 * 1. "Refused once, never twice" forgot itself on a reload: the count of odometer refusals lived in page
 *    memory only, so on 9 Dec one person was refused four times in four hours and saved no car claim.
 *    It is now kept on the phone (odometer-refusal-memory.ts) — a reload reads it back.
 * 2. A refusal was logged as an ERROR with no name, so the System Audit board read rule answers as
 *    crashes. It is now a WARNING plus a named audit row; only a 5xx is an ERROR.
 * 3. A duplicate trip answered 500 (8 Dec, OUTSTATION-460) — it is a 409 now.
 */

/** A Storage that outlives the page, the way a phone's localStorage outlives a reload. */
function phoneStorage(): RefusalStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    removeItem: (key) => void data.delete(key),
    setItem: (key, value) => void data.set(key, value),
  };
}

/** The file without its comments, so a call explained in a comment cannot stand in for the call. */
function codeOf(path: string) {
  return stripComments(readFileSync(new URL(path, import.meta.url), "utf8"));
}

export function runOutstationSubmitRefusalsTests() {
  // ── 1 · The refusal count survives a reload ─────────────────────────────────────────────
  const storage = phoneStorage();
  const tuesday1531 = new Date("2026-12-09T13:31:00Z"); // 15:31 Cairo
  const tuesday1918 = new Date("2026-12-09T17:18:00Z"); // 19:18 Cairo, same Cairo day
  const arrival = arrivalRefusalScope("CN-0001");

  assert.equal(readOdometerRefusals(arrival, storage, tuesday1531), 0, "nothing refused yet");
  assert.equal(recordOdometerRefusal(arrival, storage, tuesday1531), 1, "the first refusal is counted");
  // The page reloads: a fresh read from the same phone storage, with no page memory at all.
  assert.equal(
    readOdometerRefusals(arrival, storage, tuesday1918),
    1,
    "HEADLINE: after a reload the phone still knows the photo was refused once, so the next is kept",
  );

  // A new trip on a new Cairo day starts from nought — 22:30 UTC on the 9th is already the 10th in Cairo.
  assert.equal(
    readOdometerRefusals(arrival, storage, new Date("2026-12-09T22:30:00Z")),
    0,
    "the arrival count is for its Cairo day only",
  );
  assert.equal(readOdometerRefusals(arrivalRefusalScope("CN-0002"), storage, tuesday1918), 0, "one employee's count is never another's");

  // The departure photo's count is per claim, whatever the day.
  const departure = departureRefusalScope(469);
  recordOdometerRefusal(departure, storage, tuesday1531);
  assert.equal(
    readOdometerRefusals(departure, storage, new Date("2026-12-11T08:00:00Z")),
    1,
    "a departure refusal holds into the next day",
  );
  assert.equal(readOdometerRefusals(departureRefusalScope(470), storage, tuesday1531), 0, "and belongs to its own claim");

  // Saved: forgotten.
  clearOdometerRefusals(arrival, storage);
  clearOdometerRefusals(departure, storage);
  assert.equal(readOdometerRefusals(arrival, storage, tuesday1918), 0, "a saved claim clears its count");
  assert.equal(readOdometerRefusals(departure, storage, tuesday1918), 0, "a saved departure photo clears its count");

  // A phone that refuses storage behaves as before, never worse.
  assert.equal(readOdometerRefusals(arrival, null, tuesday1531), 0);
  assert.equal(recordOdometerRefusal(arrival, null, tuesday1531), 1, "with no storage the page still counts this visit");
  const broken: RefusalStorage = {
    getItem: () => {
      throw new Error("SecurityError");
    },
    removeItem: () => {
      throw new Error("SecurityError");
    },
    setItem: () => {
      throw new Error("QuotaExceededError");
    },
  };
  assert.equal(readOdometerRefusals(arrival, broken, tuesday1531), 0, "a storage that throws reads as nought");
  assert.equal(recordOdometerRefusal(arrival, broken, tuesday1531), 1, "and never breaks the submit");
  assert.doesNotThrow(() => clearOdometerRefusals(arrival, broken));
  storage.data.set("phoenix.outstation.odometerRefusals.v1:arrival:CN-0001", "{not json");
  assert.equal(readOdometerRefusals(arrival, storage, tuesday1531), 0, "a damaged value reads as nought");

  // The form and the departure card must actually read the phone's count — a module nobody calls pins nothing.
  const wizard = codeOf("../src/components/outstation/mobile-outstation-wizard.tsx");
  assert.match(
    wizard,
    /odometerRefusedTries: Math\.max\(odometerRefusalsRef\.current, readOdometerRefusals\(arrivalRefusalScope\(employeeHrId\)\)\)/,
    "the wizard sends the larger of the page's count and the phone's",
  );
  assert.match(wizard, /recordOdometerRefusal\(arrivalRefusalScope\(employeeHrId\)\)/, "the wizard keeps each refusal on the phone");
  assert.match(wizard, /clearOdometerRefusals\(arrivalRefusalScope\(employeeHrId\)\)/, "and clears it once the claim is saved");
  const card = codeOf("../src/components/outstation/departure-photo-card.tsx");
  assert.match(card, /readOdometerRefusals\(departureRefusalScope\(request\.id\)\)/, "the departure card reads the phone's count");
  assert.match(card, /recordOdometerRefusal\(departureRefusalScope\(request\.id\)\)/, "and keeps each refusal on the phone");
  assert.match(card, /clearOdometerRefusals\(departureRefusalScope\(request\.id\)\)/, "and clears it once the photo is saved");

  // ── 2 · A refusal is an answer, not a failure ───────────────────────────────────────────
  for (const status of [400, 404, 409, 422]) assert.equal(isOutstationSubmitRefusal(status), true, `${status} is a refusal`);
  for (const status of [403, 500, 502, 200]) assert.equal(isOutstationSubmitRefusal(status), false, `${status} is not a refusal`);
  assert.equal(submitRefusalReason(new OutstationPhotoRefusedError("unreadable", "odometer")), "odometer_unreadable");
  assert.equal(submitRefusalReason(new OutstationPhotoRefusedError("blank")), "blank_photo");
  assert.equal(
    submitRefusalReason(new OutstationDuplicateClaimError("This trip is already claimed on OUTSTATION-460")),
    "duplicate_claim",
  );
  assert.equal(submitRefusalReason(new Error("Meeting must be on a Thursday")), "rule_refused");

  const route = codeOf("../app/api/outstation/submit/route.ts");
  assert.match(
    route,
    /if \(isOutstationSubmitRefusal\(status\)\) \{\s*logWarning\("Outstation submit refused"/,
    "HEADLINE: a refusal logs a WARNING, never an error",
  );
  assert.match(route, /event: "outstation_submit_refused", hrId: caller\?\.hrId \?\? null/, "the refusal names who was refused");
  assert.match(route, /writeAuditLog\(\{\s*actorLoginId,\s*entityType: "outstation_request"/, "and leaves an audit row");
  assert.match(route, /\} else if \(status !== 403\) \{\s*logError\("Outstation submit failed"/, "only a real failure is an ERROR");

  // ── 3 · A duplicate claim is a conflict, never a crash ──────────────────────────────────
  assert.match(route, /if \(error instanceof OutstationDuplicateClaimError\) return 409;/, "a duplicate answers 409");
  const service = codeOf("../src/lib/outstation/service.ts");
  assert.match(service, /throw new OutstationDuplicateClaimError\(duplicateTripMessage\(/, "the duplicate-trip guard throws the named error");
  assert.match(service, /throw new OutstationDuplicateClaimError\(duplicateTicketMessage\(/, "the duplicate-ticket guard throws it too");
}
