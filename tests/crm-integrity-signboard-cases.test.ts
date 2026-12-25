import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  judgeLaterSignboardReading,
  judgeLaterSweepReading,
  judgeSignboardCase,
  SWEEP_RECHECK_SIGNAL,
  type SignboardCaseFacts,
} from "@/lib/phoenix-crm/location-integrity";
import { INTEGRITY_SOURCES } from "@/lib/phoenix-crm/server/integrity-board";
import { filePlaceCoverageFlag, noteCleanRechecks } from "@/lib/phoenix-crm/server/location-integrity";
import { loadSignboardCaseFacts } from "@/lib/phoenix-crm/server/signboard-case-facts";

import { stripComments } from "./support/comment-strip.ts";
import { withPostgrestStandIn, writesTo, writtenRow, type Row, type StandIn } from "./support/postgrest-stand-in.ts";

// THE SIGNBOARD DETECTOR ON THE SUPER ADMIN'S INTEGRITY BOARD (2026-10-09).
//
// Two defects, both found in live production data, both of them the board's and not the detector's:
//
//   1. A SIGNBOARD CASE PRINTED AS "POSITION". `source: "signboard"` began filing on 2026-10-08 and
//      was never added to `IntegritySource`, so the mapper's fallback swept it into `gps` — the one
//      kind of evidence it is not. Measured on production the next evening: 12 cases, 5 of them
//      signboard, every one of them labelled Position. The detector tally hid it as well, because it
//      renders only when two sources are present and all 12 read as one.
//
//   2. A FLAG OUTLIVED THE READING THAT MADE IT. A signboard verdict is not a property of the
//      photograph: the same frame read `other_name` at 18:12 and `unjudged` at 18:34, and another
//      read blank at 18:35 and a clear nameplate at 18:48. Four of the five flags standing that
//      evening were already contradicted by the place's own stored verdict — two of them by a plain
//      `match` — and the board presented all five as live findings about five named people. A place
//      that reads `match` also leaves the nightly backlog, so those two would never have been
//      re-read and the flags would have stood for ever.
//
// The fix is a derivation, not a column: the place row's current verdict is read at board time and
// a flag it no longer supports is listed apart from the findings. Nothing is deleted — clearing a
// flag would destroy the record of what the detector did, and acting on one is the owner's decision
// in any case. 🔴 Withdrawn is NOT settled: settling arrived the same day as four columns that say
// WHO looked and on WHICH flags (`tests/phoenix-crm-integrity-settle.test.ts`), and a withdrawn case
// is the evidence giving way with nobody having decided anything — so it offers no settle button.
//
//   3. A THIRD DEFECT, FOUND 2026-10-12: THE BOARD WITHDREW A CASE BECAUSE THE SIGN COULD NO LONGER
//      BE READ. The split asked `!supportsFlag`, which is true of `unjudged` as well as of `match`,
//      so a night on which the reader simply failed took the case off the standing list — and with
//      it the settle button, leaving a flag nobody could ever decide. Measured on production:
//      مستشفى المنشاوى العام, filed STRONG `sign_other_name` on 9 Oct, withdrawn by the 12 Oct 03:36
//      pass reading `unjudged`; and رشدان محمد the same way. Because `SIGNBOARD_REREAD_REASONS`
//      retries exactly those unreadable places, such a case flickers on and off the board with each
//      night's legibility instead of resting on its evidence, and the page's own counter text —
//      "read again to a verdict that no longer carries them" — is untrue of a reading that reached
//      no verdict at all. `withdrawsFlag` now answers the board's question and only `match` sets it.
//
//   4. A FINISHED CASE STAYED FOR HIM TO CLOSE (owner, 25 Dec 2026: "Build it"). 107 of the 113 open sign
//      cases were already over: the reading had been judged again to a match, the photo had been replaced, or
//      the customer had left the list. He closed them by hand that day. `judgeSignboardCase` withdraws them.

function read(relativePath: string): string {
  return readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), "utf8");
}

const FILED_AT = "2026-10-03T13:30:00.000Z";
const LATER = "2026-10-09T15:34:00.000Z";

function judge(stored: Partial<{ verdict: string; reason: string | null; checkedAt: string | null; signText: string | null }>, flags = ["sign_other_name"]) {
  return judgeLaterSignboardReading({
    source: "signboard",
    flags,
    filedAt: FILED_AT,
    stored: { verdict: "match", reason: null, checkedAt: LATER, signText: null, ...stored },
  });
}

/** The decision table itself, on real verdict shapes rather than on the file's text. */
function runJudgeTests() {
  // A later MATCH takes the ground out from under the flag. Both of the strong flags of 2026-10-09
  // were this case, and both would otherwise have stood for ever: a matched place leaves the backlog.
  const matched = judge({ verdict: "match", reason: null, signText: "محمد فرج" });
  assert.ok(matched, "a later reading must be reported");
  assert.equal(matched.supportsFlag, false, "a later match no longer supports a signboard flag");
  assert.equal(matched.sameFinding, false, "a match is not the same finding as a flag");
  assert.equal(matched.withdrawsFlag, true, "a later match is the one reading that takes a flag off the board");

  // An `unjudged` is not a clean bill of health, but it is not a finding either — and a flag may not
  // stand on a reading that reached no verdict at all.
  //
  // 🔴 NOR MAY IT BE WITHDRAWN BY ONE. The two answers are different questions, and conflating them
  // was defect 3 above: `supportsFlag` is false because this reading is not itself a finding, and
  // `withdrawsFlag` is false because it has answered nothing. The case keeps standing, and keeps the
  // settle button that is the only way anybody can ever decide it.
  for (const reason of ["unreadable", "unreadable_final", "unconfirmed", "name_unusable"]) {
    const unjudged = judge({ verdict: "unjudged", reason });
    assert.ok(unjudged, `an unjudged later reading must be reported (${reason})`);
    assert.equal(unjudged.supportsFlag, false, `an unjudged reading cannot hold a flag up (${reason})`);
    assert.equal(
      unjudged.withdrawsFlag,
      false,
      `a reading that could not read the sign must NOT withdraw the case (${reason}) — it answered nothing`,
    );
    assert.ok(
      unjudged.words !== "" && !unjudged.words.includes(reason),
      `the reason must be rendered in words, never as the code ${reason}`,
    );
  }

  // A verdict nobody has written a rule for must leave the flag STANDING, never withdraw it. The
  // list of withdrawing verdicts is an allow-list for the same reason the SFE sources are one: a
  // verdict added next month would otherwise silently start emptying the board.
  const unknownVerdict = judge({ verdict: "a_verdict_added_next_month", reason: null });
  assert.ok(unknownVerdict, "an unknown verdict must still be reported");
  assert.equal(unknownVerdict.supportsFlag, false, "an unknown verdict is not itself a finding");
  assert.equal(unknownVerdict.withdrawsFlag, false, "an unknown verdict must never withdraw a case");

  // Each of the four `unjudged` reasons gets its OWN sentence: "could not be read" is wrong for two
  // readings that disagreed, and it hides that a frame has had every attempt it gets.
  const sentences = new Set(
    ["unreadable", "unreadable_final", "unconfirmed", "name_unusable"].map((reason) => judge({ verdict: "unjudged", reason })?.words),
  );
  assert.equal(sentences.size, 4, "the four unjudged reasons must read as four different sentences");

  // A reason nobody has written a sentence for falls back to the verdict's own, never to a code.
  const invented = judge({ verdict: "unjudged", reason: "a_reason_added_next_month" });
  assert.ok(
    invented && typeof invented.words === "string" && invented.words !== "" && !invented.words.includes("a_reason_added_next_month"),
    "an unknown reason must fall back to the verdict's sentence — never a code, and never nothing at all",
  );

  // Still a finding, and still the SAME one: the flag stands and the board says it was confirmed.
  const again = judge({ verdict: "other_name", reason: "sign_other_name" }, ["sign_other_name"]);
  assert.ok(again?.supportsFlag && again.sameFinding, "a later reading of the same verdict confirms the flag");
  assert.equal(again.withdrawsFlag, false, "a reading that confirms the flag cannot withdraw it");

  // Still a finding, but a DIFFERENT one — اسلام عبدالبر was filed `sign_no_name` and reads
  // `other_name` now. The flag stands (somebody is still named) and the board must not pretend the
  // two readings agreed.
  const changed = judge({ verdict: "other_name", reason: "sign_other_name" }, ["sign_no_name"]);
  assert.ok(changed?.supportsFlag, "a flaggable later verdict keeps the case in the findings");
  assert.equal(changed.sameFinding, false, "a different flaggable verdict is not the same finding");

  // 🔴 "Later" is measured against the FILING, never the capture. A reading at or before the filing
  // is the one that filed it — judged the other way, every signboard case withdraws itself.
  assert.equal(judge({ checkedAt: FILED_AT }), null, "a reading at the moment of filing is not a later reading");
  assert.equal(judge({ checkedAt: "2026-10-03T08:00:00.000Z" }), null, "a reading before the filing is not a later reading");

  // A date that cannot be read leaves the flag standing. Null is "nothing read it again".
  assert.equal(judge({ checkedAt: null }), null, "a stored check with no date cannot withdraw a flag");
  assert.equal(judge({ checkedAt: "not a date" }), null, "an unparseable date cannot withdraw a flag");
  assert.equal(
    judgeLaterSignboardReading({ source: "signboard", flags: ["sign_no_name"], filedAt: null, stored: { verdict: "match", reason: null, checkedAt: LATER, signText: null } }),
    null,
    "a case with no filing date cannot be withdrawn either",
  );
  assert.equal(
    judgeLaterSignboardReading({ source: "signboard", flags: ["sign_no_name"], filedAt: FILED_AT, stored: null }),
    null,
    "a place whose verdict could not be read keeps its case in the findings",
  );

  // No other detector keeps a re-readable verdict anywhere else, so none of them is ever withdrawn.
  for (const source of ["gps", "photo", "behaviour"]) {
    assert.equal(
      judgeLaterSignboardReading({ source, flags: ["mock_provider"], filedAt: FILED_AT, stored: { verdict: "match", reason: null, checkedAt: LATER, signText: null } }),
      null,
      `${source} evidence is the capture itself and can never be withdrawn by a later reading`,
    );
  }
}

// ── 4. THE FINISHED CASE (owner, 25 Dec 2026) ───────────────────────────────────────────────────────

/** The reading that files a case is stored seconds before it: 10 s at most on production. */
const READ_THEN_FILED = "2026-10-03T13:29:55.000Z";

const FACTS: SignboardCaseFacts = {
  stored: { verdict: "other_name", reason: "sign_other_name", checkedAt: READ_THEN_FILED, signText: "د. محمد فرج" },
  placeStatus: "active",
  retiredAt: null,
  replaced: false,
  customerStatus: "active",
  customerStatusAt: "2026-09-01T09:00:00.000Z",
};

function judgeCase(facts: Partial<SignboardCaseFacts> | null, patch: Partial<Parameters<typeof judgeSignboardCase>[0]> = {}) {
  return judgeSignboardCase({
    source: "signboard",
    flags: ["sign_other_name"],
    filedAt: FILED_AT,
    settled: false,
    facts: facts === null ? null : { ...FACTS, ...facts },
    ...patch,
  });
}

function runFinishedCaseTests() {
  const matched = { verdict: "match", reason: null, checkedAt: READ_THEN_FILED, signText: "د. محمد فرج" };

  assert.equal(judgeCase({}), null, "a case with its photo in use, its customer on the list and its reading unchanged stands");

  // (a) The reading that filed it was judged again, after a naming rule or the customer's name was corrected.
  const again = judgeCase({ stored: matched });
  assert.deepEqual(
    [again?.finished, again?.withdrawsFlag, again?.supportsFlag, again?.checkedAt],
    ["judged_again", true, false, READ_THEN_FILED],
    "🔴 the same reading that now names the customer withdraws the case, although nobody read the photo again",
  );
  assert.equal(
    judgeCase({ stored: { ...matched, checkedAt: "2026-10-03T08:00:00.000Z" } }),
    null,
    "🔴 a match stored long before the filing was overturned by whatever filed the case: it stands",
  );
  assert.equal(judgeCase({ stored: { ...matched, verdict: "unjudged", reason: "name_unusable" } }), null, "judged again to no verdict answers nothing");
  assert.equal(judgeCase({ stored: { ...matched, checkedAt: null } }), null, "a match with no date cannot be tied to the filing");

  // (b) The photograph was replaced.
  const retired = { placeStatus: "retired", retiredAt: "2026-12-20T10:00:00.000Z" };
  const replaced = judgeCase({ ...retired, replaced: true });
  assert.deepEqual([replaced?.finished, replaced?.withdrawsFlag, replaced?.checkedAt], ["photo_replaced", true, retired.retiredAt], "a replaced photo ends its case");
  assert.equal(
    judgeCase({ ...retired, replaced: false }),
    null,
    "🔴 a rejected photo with nothing in its place is a customer still waiting for one: his case stands",
  );
  assert.equal(judgeCase({ placeStatus: "active", replaced: true }), null, "a photo still in use is judged on its own sign, whatever else the customer has");
  assert.equal(judgeCase({ ...retired, retiredAt: null, replaced: true }), null, "no date, no withdrawal");

  // (c) The customer left the list.
  for (const status of ["dropped", "outside"]) {
    const left = judgeCase({ customerStatus: status, customerStatusAt: "2026-12-21T10:00:00.000Z" });
    assert.deepEqual([left?.finished, left?.withdrawsFlag, left?.checkedAt], ["customer_left", true, "2026-12-21T10:00:00.000Z"], `a customer who is ${status} is nobody's to check`);
  }
  for (const status of ["active", "pending", "a_status_added_next_month", null]) {
    assert.equal(judgeCase({ customerStatus: status }), null, `🔴 ${String(status)} is not off the list: the case stands`);
  }

  // What may never be moved by one of the three.
  for (const facts of [{ stored: matched }, { ...retired, replaced: true }, { customerStatus: "dropped" }]) {
    assert.equal(judgeCase(facts, { settled: true }), null, "🔴 a case he settled stays where he put it, with his reason");
    assert.equal(judgeCase(facts, { source: "capture_trust" }), null, "🔴 only the signboard's cases: every other detector's evidence is the capture itself");
  }
  assert.equal(judgeCase(null), null, "facts nobody could read leave the case standing");

  // A real later reading is judged exactly as it was, and speaks first.
  const later = judgeCase({ stored: { ...matched, checkedAt: LATER }, customerStatus: "dropped" });
  assert.ok(later?.withdrawsFlag && later.finished === undefined, "a later match is told as a later reading, not as a finished case");
  const unreadable = judgeCase({ stored: { verdict: "unjudged", reason: "unreadable", checkedAt: LATER, signText: null } });
  assert.equal(unreadable?.withdrawsFlag, false, "🔴 and a later reading that could not read the sign still withdraws nothing");
  assert.equal(
    judgeCase({ stored: { verdict: "other_name", reason: "sign_other_name", checkedAt: LATER, signText: null }, ...retired, replaced: true })?.finished,
    "photo_replaced",
    "a photo confirmed wrong and then replaced is over too: the sign it shows is no longer the customer's photo",
  );

  const said = new Set([again, replaced, judgeCase({ customerStatus: "dropped" })].map((entry) => entry?.words ?? ""));
  assert.equal(said.size, 3, "each of the three says its own reason on the case");
  assert.ok(![...said].some((words) => words === "" || /_/.test(words)), "in words, never a code");
}

const PLACES = "phoenix_crm_places";
const CUSTOMERS = "phoenix_crm_customers";
const placeId = (n: number) => `00000000-0000-4000-9000-${String(n).padStart(12, "0")}`;
const customerId = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, "0")}`;

function placeRow(n: number, customer: number, patch: Row = {}): Row {
  return {
    id: placeId(n),
    customer_id: customerId(customer),
    status: "active",
    retired_at: null,
    photo_path: `p/${n}.jpg`,
    is_test: false,
    signboard_check: { verdict: "other_name", reason: "sign_other_name", checkedAt: READ_THEN_FILED, signText: "د. محمد فرج" },
    ...patch,
  };
}

const customerRow = (n: number, status = "active"): Row => ({ id: customerId(n), status, status_changed_at: "2026-12-21T10:00:00.000Z" });

/** The facts themselves, read by the REAL loader from the shared in-memory database. */
async function runCaseFactsTests(): Promise<void> {
  const out = { status: "retired", retired_at: "2026-12-20T10:00:00.000Z" };
  const tables = {
    [PLACES]: [
      placeRow(1, 1),
      placeRow(2, 2, out), // replaced by 3
      placeRow(3, 2),
      placeRow(4, 3, out), // rejected, nothing in its place
      placeRow(5, 4, out), // the only other one is a test capture
      placeRow(6, 4, { is_test: true }),
      placeRow(7, 5, out), // the only other one has no photograph
      placeRow(8, 5, { photo_path: null }),
      placeRow(9, 6), // his customer was dropped
    ],
    [CUSTOMERS]: [customerRow(1), customerRow(2), customerRow(3), customerRow(4), customerRow(5), customerRow(6, "dropped")],
  };
  const asked = [1, 2, 4, 5, 7, 9].map(placeId);
  let facts = new Map<string, SignboardCaseFacts>();
  const seen = await withPostgrestStandIn({ tables }, async () => {
    facts = await loadSignboardCaseFacts([...asked, "", placeId(1)]);
  });
  assert.equal(seen.filter((entry) => entry.kind === "write").length, 0, "read only: nothing is settled and nothing is written");
  assert.deepEqual([...facts.keys()].sort(), [...asked].sort(), "one answer per place asked for");
  assert.deepEqual(
    asked.map((id) => facts.get(id)?.replaced),
    [false, true, false, false, false, false],
    "🔴 replaced means another REAL photograph of the same customer in use: not none, not a test one, not a pin without a photo",
  );
  assert.equal(facts.get(placeId(9))?.customerStatus, "dropped");
  assert.equal(facts.get(placeId(1))?.stored?.verdict, "other_name", "and the sign's own verdict comes through the one coercion");

  const standing = (id: string) =>
    judgeSignboardCase({ source: "signboard", flags: ["sign_other_name"], filedAt: FILED_AT, settled: false, facts: facts.get(id) ?? null })?.finished ?? "stands";
  assert.deepEqual(asked.map(standing), ["stands", "photo_replaced", "stands", "stands", "stands", "customer_left"], "the loader and the rule together");

  // 🔴 EVERY READ THAT FAILS LEAVES THE CASE STANDING, and never throws: the board is about the flags.
  const down = { status: 500, body: { code: "57014", message: "canceling statement due to statement timeout (expected by this test)" } };
  await withPostgrestStandIn({ tables, failReads: { [CUSTOMERS]: down } }, async () => {
    facts = await loadSignboardCaseFacts(asked);
  });
  assert.equal(standing(placeId(9)), "stands", "a customer who could not be read is not a customer who left");
  assert.equal(standing(placeId(2)), "photo_replaced", "and the facts that WERE read still answer");
  await withPostgrestStandIn(
    { tables, failReads: { [PLACES]: (request) => (request.params.has("customer_id") ? down : null) } },
    async () => {
      facts = await loadSignboardCaseFacts(asked);
    },
  );
  assert.equal(standing(placeId(2)), "stands", "🔴 a new photo that could not be looked for is not a new photo");
  await withPostgrestStandIn({ tables, failReads: { [PLACES]: down } }, async () => {
    facts = await loadSignboardCaseFacts(asked);
  });
  assert.equal(facts.size, 0, "no place read, no facts at all");
  assert.equal(standing(placeId(2)), "stands");

  // Fifty at a time: an over-long .in() comes back empty with no error.
  const many = Array.from({ length: 120 }, (_, index) => index + 1);
  const wide = { [PLACES]: many.map((n) => placeRow(n, n)), [CUSTOMERS]: many.map((n) => customerRow(n)) };
  const requests = await withPostgrestStandIn({ tables: wide }, async () => {
    facts = await loadSignboardCaseFacts(many.map(placeId));
  });
  assert.equal(facts.size, 120);
  const sizes = requests.filter((entry) => entry.table === PLACES).map((entry) => (entry.params.get("id") ?? "").split(",").length);
  assert.deepEqual([...sizes].sort((a, b) => b - a), [50, 50, 20], "the ids go out in fifties");
  assert.equal(requests.some((entry) => entry.table === PLACES && entry.params.has("customer_id")), false, "and no retired photo, no question about another one");
  const none = await withPostgrestStandIn({ tables }, async () => {
    facts = await loadSignboardCaseFacts([]);
  });
  assert.equal(none.length, 0, "no signboard case, no request");
}

/** The loader: the detector is named, the narrowing is an allow-list, and the read is chunked. */
function runLoaderTests() {
  const board = read("../src/lib/phoenix-crm/server/integrity-board.ts");

  // 🔴 ONE EXPORTED LIST SINCE 2026-10-09, and the type is derived from it. The union used to be
  // hand-written and the tally hand-written beside it, which is how `signboard` could be in one and
  // not the other; `capture_trust` was missing from both. Membership is asserted on the real array
  // rather than on the text of a type, so the pin cannot be satisfied by a comment.
  assert.ok(
    INTEGRITY_SOURCES.includes("signboard"),
    "signboard must be a source in its own right — the fallback printed it as Position for a day",
  );
  assert.ok(
    /export type IntegritySource = \(typeof INTEGRITY_SOURCES\)\[number\]/.test(board),
    "IntegritySource must derive from INTEGRITY_SOURCES, never be a second hand-written union",
  );
  assert.ok(/signboard: "Signboard"/.test(board), "the signboard detector needs its own label");
  assert.ok(
    board.includes('isIntegritySource(row.source) ? row.source : "gps"'),
    "the row mapper must read a row's source through the list rather than falling through to gps",
  );
  assert.ok(
    /bySource: INTEGRITY_SOURCES\.flatMap/.test(board),
    "every detector in the list must be counted, or its cases are tallied under another's name",
  );

  // The SFE narrowing is an ALLOW-LIST. `.eq("source", "photo")` kept signboard out of his board by
  // accident rather than by decision, and the next detector would have walked straight in.
  assert.ok(
    board.includes("const SFE_SOURCES: IntegritySource[] = [\"photo\"]"),
    "the non-Super-Admin detectors must be an explicit allow-list",
  );
  // Code only: the comment above `SFE_SOURCES` quotes the old narrowing to explain why it went. The
  // shared lexer does the stripping, never a line filter — `tests/comment-strip-ratchet.test.ts`
  // refuses one, because a line judged by how it STARTS cannot know a block comment is already open.
  const code = stripComments(board);
  assert.ok(
    !/\.eq\("source", "photo"\)/.test(code),
    "no narrowing may be written as 'only photo' — a detector added later would be readable by default",
  );
  assert.equal(
    (board.match(/\.in\("source", SFE_SOURCES\)/g) ?? []).length,
    3,
    "all three readers — the board, the weekly scan's copy and the visit report's evidence — must narrow through the allow-list",
  );

  // 🔴 AND THE WEEKLY SCAN'S IN-MEMORY TIER COMES FROM THAT SAME LIST. The scan reads the week ONCE
  // and derives the SFE's copy from the rows, so the cut is only safe while it means exactly what the
  // query would have meant. Until 2026-10-12 it did not: `sfeVisibleCases` was `source !== "gps"`.
  // The row carries the answer now, stamped here, so there is one list and no second copy to rot.
  assert.ok(
    code.includes("sfeVisible: SFE_SOURCES.includes(source)"),
    "the week's rows must carry the tier stamped from SFE_SOURCES, not leave the scan to re-derive one",
  );

  // 🔴 THE WEEKLY SCAN MUST SEE PLACE CASES. It carried `.eq("subject_kind", "visit")` until
  // 2026-10-12, on the stated ground that a place case has no visit day — which is false: both place
  // filers write `visit_date`. `signboard` and `capture_trust` file ONLY against places, so every
  // Thursday reported a week with no signboard cases in it, including the weeks that had them.
  assert.ok(
    !/\.eq\("subject_kind", "visit"\)/.test(code),
    "the week's read must not be narrowed to visit subjects — it would hide two whole detectors",
  );

  // 🔴 THE BOARD PAGES, AND SAYS SO WHEN IT STILL REACHES ITS CEILING. Both reads ran on a flat
  // `.limit(200)` until 2026-10-12: the capture read silently dropped the oldest cases, and the
  // behaviour read under-reported `behaviourNotChecked` — the one number on the board whose job is to
  // admit a blind spot.
  assert.equal(
    (code.match(/readEveryPage<Row>\(/g) ?? []).length,
    2,
    "both the capture read and the behaviour read must page",
  );
  // 🔴 COUNTED, NOT MERELY PRESENT. Written as `includes`, this pin was satisfied by EITHER read
  // carrying `uniqueBy` — dropping it from the capture read left the gate green, which was measured
  // on 2026-10-12 by deleting exactly that line.
  assert.equal(
    (code.match(/uniqueBy: \(row\) => String\(row\.id\)/g) ?? []).length,
    2,
    "BOTH walks must keep a row they met twice once — a repeated capture reads as two captures in the same second",
  );
  assert.equal(
    (code.match(/\.order\("id", \{ ascending: true \}\)/g) ?? []).length,
    2,
    "each paged read needs `id` last for a TOTAL order — `strong desc, captured_at desc` is not one",
  );
  assert.ok(
    /whenFull: "stop"/.test(code) && !/whenFull: "refuse"/.test(code),
    "this board PRESENTS: strongest and newest first means a ceiling loses the oldest, and `capped` says so",
  );
  assert.ok(/capped: boolean;/.test(board) && /\n    capped,\n/.test(code), "the board must carry `capped` out to the page");
  const page = read("../app/(admin)/admin/phoenix-crm/integrity/page.tsx");
  assert.ok(
    page.includes("board.capped ?"),
    "the page must say when the read was capped — every counter on it is a count of what was READ",
  );
  assert.ok(
    page.includes("!board.capped && board.cases.length === 0"),
    "and 'nothing flagged' must never be printed on a capped read",
  );

  // 🔴 ONE LOADER, THREE READERS (25 Dec 2026). The facts are DERIVED from the place and customer rows, never a
  // second copy of the truth on the case; `runCaseFactsTests` calls the loader itself. What is pinned here is
  // that the board, the weekly scan and Phoenix Ranks each use it, and none keeps a read of its own.
  assert.equal(
    (code.match(/loadSignboardCaseFacts\(/g) ?? []).length,
    2,
    "the board and the weekly scan read a signboard case's facts through the one loader",
  );
  assert.equal(/signboard_check/.test(code), false, "and neither reads the sign's verdict for itself");
  assert.match(code, /settled: isSettledIntegrityRow\(row\),/, "🔴 the board tells the rule what he has settled, or a finished case would leave the section he put it in");
  // The SELECT string itself, not merely the name somewhere in the file: `row.created_at` reads
  // `undefined` for a column PostgREST was never asked for, no error is raised, and the whole
  // withdrawal then silently never happens — a feature that fails by doing nothing.
  //
  // Two literals since 23 Dec 2026 (review): the Super Admin's, and everybody else's WITHOUT the phone's
  // mock-location answer, which used to be selected for the SFE Manager and blanked in the mapper. Both
  // must ask for the filing date, and only the positions reader's may name `device_mocked`.
  const boardSelects = stripComments(board).match(/"id, subject_kind, subject_id, source, seat_id[^"]*"/g) ?? [];
  assert.equal(boardSelects.length, 2, "the board's select is two literals: the Super Admin's and everybody else's");
  assert.ok(
    boardSelects.every((select) => /captured_at, created_at/.test(select)),
    "the case's filing date must be SELECTED — 'later' is measured against it",
  );
  assert.ok(stripComments(board).includes(".select(columns)"), "and the board's read asks for one of the two, never a third list");
  assert.equal(
    boardSelects.filter((select) => /\bdevice_mocked\b/.test(select)).length,
    1,
    "🔴 the phone's mock-location answer is in ONE select only — it is never queried for the SFE Manager",
  );
  assert.match(
    stripComments(board),
    /const columns = positions\s*\?\s*"[^"]*\bdevice_mocked\b[^"]*"\s*:\s*"/,
    "and it is the positions reader's literal — the Super Admin's — that carries it",
  );

  // 🔴 THE WEEKLY SCAN IS THE FOURTH READER OF A WITHDRAWN CASE (review, 23 Dec 2026). It dropped settled cases
  // only, so a signboard case the board had already withdrawn was still listed on
  // Thursday as an open finding nobody could close. It asks the same rule, from the place's own verdict.
  const scan = stripComments(board).slice(stripComments(board).indexOf("async function withdrawnCaseIds"));
  assert.ok(scan.startsWith("async function withdrawnCaseIds"), "the weekly scan's own test of a withdrawn case is still in the loader");
  assert.ok(scan.includes("judgeSignboardCase("), "the weekly scan asks the board's own rule");
  assert.ok(/later !== null && later\.withdrawsFlag/.test(scan), "and drops a case only when that reading ANSWERED it — never on !supportsFlag");
  assert.match(
    scan,
    /\.select\("id, subject_kind, subject_id, rep_hr_id, source, flags, strong, created_at,/,
    "the scan's own read selects the place and the filing date, or the test compares against undefined and withdraws nothing",
  );
  assert.match(scan, /const rows = open\.filter\(\(row\) => !withdrawn\.has\(String\(row\.id\)\)\);/, "and the withdrawn cases leave its counts");

  // The split, and what it must not do.
  assert.ok(
    board.includes("const withdrawn = allCases.filter((entry) => entry.laterReading !== null && entry.laterReading.withdrawsFlag)"),
    "a withdrawn flag must leave the findings",
  );
  assert.ok(
    board.includes("const standing = allCases.filter((entry) => entry.laterReading === null || !entry.laterReading.withdrawsFlag)"),
    "a case stands unless a later reading ANSWERED it — the split must read withdrawsFlag",
  );
  // 🔴 The negation is the defect of 2026-10-12, in both files that ask the question. `unjudged` is
  // false on `supportsFlag` too, so `!supportsFlag` withdraws a case whose sign merely stopped being
  // legible — and legibility is the one thing known to move from one night to the next.
  const boardCode = stripComments(board);
  // 🔴 THE SETTLE BUTTON'S GATE MOVED WITH THE CASE LISTS (2026-10-13) — the three lists are a client
  // component now, and this pin follows the markup rather than the file it used to sit in. The page
  // keeps the gate's INPUT (`canSettleIntegrityCases`) and passes it through.
  const settleCode = stripComments(read("../src/components/crm-integrity/integrity-board-view.tsx"));
  // 🔴 THE THIRD READER IS PHOENIX RANKS, AND IT MUST AGREE WITH THE BOARD. A withdrawn case has no
  // settle button by design — nobody has anything left to decide — so a pillar that still charges it
  // charges a rep for a finding his own evidence has overturned, with no click anywhere that could
  // clear it. Three live cases on 2026-10-12, the night the pillar first counted place cases at all.
  const rankCode = stripComments(read("../src/lib/rep-ranks/server/compute.ts"));
  assert.ok(
    rankCode.includes("judgeSignboardCase(") && rankCode.includes("loadSignboardCaseFacts("),
    "Phoenix Ranks must ask this same rule — a case the board has withdrawn may not still cost the Integrity pillar",
  );
  for (const [label, code] of [
    ["the board's standing/withdrawn split", boardCode],
    ["the settle button's gate", settleCode],
    ["the rank pillar's place-case read", rankCode],
  ] as const) {
    assert.ok(
      !/!\s*\w+(?:\.\w+)*\.supportsFlag/.test(code),
      `${label} must never decide on !supportsFlag — that withdraws a case because the sign could not be read`,
    );
  }
  assert.ok(
    settleCode.includes("!entry.laterReading.withdrawsFlag"),
    "a case a later reading did not answer must keep its settle button — otherwise nobody can ever decide it",
  );
  assert.ok(
    board.includes("strongCount: cases.filter((entry) => entry.strong).length"),
    "the counters must count the cases that stand, not the withdrawn ones",
  );
  assert.ok(
    !/\.delete\(\)|\.remove\(|"phoenix_crm_location_integrity"\)\s*\.\s*(delete|upsert)/.test(board),
    "this reader must never delete or re-file the evidence — a flag is the record of what a detector did",
  );
  // 🔴 ONE WRITE EXISTS SINCE 2026-10-09, AND IT IS THE SETTLEMENT (`settled_at/by/note/flags`).
  // Nothing else on the row may ever be written here: a module that can rewrite `flags`, `strong` or
  // `signals` can make the evidence agree with a later opinion, which is what deleting the row used
  // to do more honestly. Every `.update()` in the file is checked, not just the ones expected.
  const writes = [...board.matchAll(/\.update\(\{([^}]*)\}\)/g)];
  assert.ok(writes.length >= 2, "the settle and reopen writes must both be found, or this check reads nothing");
  for (const write of writes) {
    const columns = [...(write[1] ?? "").matchAll(/([a-z_]+):/g)].map((match) => match[1]);
    assert.ok(columns.length > 0, "an update with no columns — this check has lost its shape");
    assert.ok(
      columns.every((column) => column.startsWith("settled_")),
      `the board writes ${columns.join(", ")} — only the four settlement columns may ever be written here`,
    );
  }
}

/** The board: all three lists shown, the sign's own words shown, and nothing truncated. */
function runRenderTests() {
  // 🔴 TWO FILES SINCE 2026-10-13, AND THE SPLIT IS THE POINT. The PAGE still owns everything whose
  // answer is one number — the counters, the callouts, the capped warning — and the VIEW owns the
  // three case lists, because filtering, opening a case and selecting several are all interaction.
  // Every assertion below reads whichever file now holds the markup it is about; not one was dropped.
  const page = read("../app/(admin)/admin/phoenix-crm/integrity/page.tsx");
  const view = read("../src/components/crm-integrity/integrity-board-view.tsx");

  assert.ok(view.includes("<CaseList canSettle={canSettle} entries={shownCases} selection={selection} />"), "the live cases must render");
  assert.ok(
    view.includes('<CaseList canSettle={false} entries={filtered.filter((row) => row.standing === "withdrawn")} selection={null} />'),
    "the withdrawn flags must still be shown",
  );
  assert.equal(
    (view.match(/<CaseList canSettle=/g) ?? []).length,
    3,
    "one list component for all three, so they can never print different facts about one row",
  );
  assert.ok(
    page.includes("board.cases.length === 0 && board.withdrawn.length === 0 && board.settled.length === 0"),
    "'nothing flagged' must require every list to be empty — a settled case is still a case",
  );
  assert.ok(
    view.includes("The sign read:"),
    "a signboard case must show the words of the sign — the evidence was on the row and never rendered",
  );
  assert.ok(
    view.includes("Read again on {cairo(later.checkedAt)}"),
    "the later reading must carry its Cairo date, not a bare claim",
  );
  // 🔴 A FINISHED case was not read again, so it may not say it was: it prints its own reason, and the day of it.
  assert.match(
    view,
    /\{later\?\.finished \? \([\s\S]{0,260}\{finishedSentence\(later\)\}[\s\S]{0,40}\) : later \? \(/,
    "a finished case says why it is finished, before the 'Read again on' line can be reached",
  );
  assert.ok(
    view.includes('later.finished === "judged_again" ? `${later.words}.` : `${later.words}, since ${cairo(later.checkedAt)}.`'),
    "with the Cairo day of it; a reading judged again has no day of its own, so it prints none",
  );
  // 🔴 AND IN THE OPEN PART OF THE PANEL. The page says the reason is on each withdrawn case; inside the closed
  // measurements fold it was not there for anybody who opened one (found on the page itself, 25 Dec 2026).
  const panel = view.slice(view.indexOf("function CasePanel("));
  const shownAt = panel.indexOf("Withdrawn by Phoenix. {withdrawn}");
  assert.ok(shownAt > 0 && shownAt < panel.indexOf("<details"), "the reason stands before the fold, not inside it");
  // Arabic and Latin on the same board: direction belongs to the LINE, never to the block — and it
  // is pinned per paragraph rather than by counting, because a count passes while the one paragraph
  // that carries Arabic is the one that lost it.
  assert.ok(
    /dir="auto">\s*The sign read:/.test(view),
    "the transcribed sign needs its own direction",
  );
  assert.ok(
    /dir="auto">\s*That reading read:/.test(view),
    "the later reading's transcription needs its own direction too",
  );
  // 🔴 BOTH FILES, because the story paragraph is the longest string this board has ever printed and
  // it lives in the view. A sweep that still read only the page would pass while the one paragraph
  // that must never be cut short was being cut short.
  for (const [label, code] of [
    ["the page", stripComments(page)],
    ["the board view", stripComments(view)],
  ] as const) {
    assert.ok(
      !code.includes("…") && !/\btruncate\b|\bline-clamp-/.test(code),
      `nothing on ${label} may be truncated — a half-printed sign names the wrong person`,
    );
  }
  // The withdrawn section must say, in words, that nothing was deleted and nobody decided anything.
  // 🔴 Since settling exists (2026-10-09) it must also say why there is nothing to settle here: the
  // evidence gave way on its own, which is not a decision and must not read as one.
  assert.ok(
    /Phoenix took these off by itself[^"]*Nothing has been deleted, there is nothing to settle/.test(view),
    "the section must state that Phoenix took them off, not a person, and that nothing was deleted",
  );
  assert.ok(
    /nothing to settle/.test(view),
    "the section must say why a withdrawn case offers no settle button",
  );
}

// ── THE NIGHTLY CHECKS' SECOND LOOK (review, 23 Dec 2026) ──────────────────────────────────────────
//
// The roster, cadence, coverage, visit-against-photograph and shared-venue passes only ever FILED: a later
// night that found nothing left the old case standing, waiting for a hand settle on a finding the same check
// no longer makes. Measured on production the day this was written: 196 of the 249 coverage cases sat on
// places the pass now judges correctly filed. A pass now notes its second look on the standing case, and the
// case gives way exactly as a signboard case does. The behaviour below CALLS the real writer and the real
// filer against the shared in-memory PostgREST; only the wiring of the five passes is read as source.

const CASES = "phoenix_crm_location_integrity";
const caseId = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function standingCase(n: number, patch: Row = {}): Row {
  return {
    id: caseId(n),
    subject_kind: "place",
    subject_id: caseId(100 + n),
    source: "coverage",
    seat_id: "SEAT-PED-1",
    rep_hr_id: "B-7",
    customer_id: null,
    captured_at: "2026-10-20T09:00:00.000Z",
    created_at: "2026-10-21T01:00:00.000Z",
    visit_date: "2026-10-20",
    flags: ["place_brick_far"],
    strong: false,
    signals: { brickDistanceKm: 7.2, brickLookup: "nearest" },
    is_test: false,
    settled_at: null,
    settled_by: null,
    settled_note: null,
    settled_flags: null,
    ...patch,
  };
}

async function runSweepRecheckTests(): Promise<void> {
  // ── The rule a reader asks: a note that parses withdraws, anything else leaves the case standing ──
  const notedAt = "2026-12-24T01:10:00.000Z";
  const later = judgeLaterSweepReading({ brickDistanceKm: 7.2, [SWEEP_RECHECK_SIGNAL]: notedAt });
  assert.ok(later, "a case its own check looked at again and no longer finds has a later reading");
  assert.deepEqual(
    [later.checkedAt, later.withdrawsFlag, later.supportsFlag, later.sameFinding, later.signText],
    [notedAt, true, false, false, null],
    "🔴 it WITHDRAWS the flag, dated by the second look — the board's split reads withdrawsFlag and nothing else",
  );
  assert.ok(later.words.trim().length > 0, "and it has words to print after 'Checked again on <date> and'");
  for (const none of [null, undefined, "noted", [], {}, { [SWEEP_RECHECK_SIGNAL]: "soon" }, { [SWEEP_RECHECK_SIGNAL]: 5 }, { [SWEEP_RECHECK_SIGNAL]: null }]) {
    assert.equal(judgeLaterSweepReading(none), null, `🔴 ${JSON.stringify(none)} is no note: the case stands, with its settle button`);
  }
  assert.equal(SWEEP_RECHECK_SIGNAL, "recheckedCleanAt", "the key is stored on production rows: renaming it orphans every note already written");

  // ── The writer: only a standing case of this check, among the subjects it found clean ─────────────
  {
    const clean = standingCase(1);
    const stillFlagged = standingCase(2);
    const settled = standingCase(3, { settled_at: "2026-11-01T10:00:00.000Z", settled_by: "B-10", settled_note: "seen", settled_flags: ["place_brick_far"] });
    const alreadyNoted = standingCase(4, { signals: { brickDistanceKm: 5, [SWEEP_RECHECK_SIGNAL]: "2026-12-01T01:00:00.000Z" } });
    const otherCheck = standingCase(5, { source: "capture_trust" });
    const testRow = standingCase(6, { is_test: true });
    const standIn: StandIn = { tables: { [CASES]: [clean, stillFlagged, settled, alreadyNoted, otherCheck, testRow] } };
    const before = Date.now();
    const seen = await withPostgrestStandIn(standIn, async () => {
      await noteCleanRechecks({
        source: "coverage",
        subjectKind: "place",
        // Every one of them but the case still flagged: five of the six were found clean tonight.
        cleanSubjectIds: new Set([clean, settled, alreadyNoted, otherCheck, testRow].map((row) => String(row.subject_id))),
      });
    });
    const writes = writesTo(seen, CASES);
    assert.equal(writes.length, 1, "🔴 one case is noted: not the one still flagged, the settled one, the one already noted, another check's or a test row");
    assert.equal(writes[0].method, "PATCH", "an update of that row, never an upsert and never a delete");
    assert.equal(writes[0].params.get("id"), `eq.${caseId(1)}`, "named by its own id");
    assert.deepEqual(Object.keys(writtenRow(writes[0])), ["signals"], "🔴 `signals` alone is written: the flags, the strength and the settlement are never touched");
    const rowOf = (n: number) => standIn.tables[CASES].find((row) => row.id === caseId(n))!;
    const signals = rowOf(1).signals as Record<string, unknown>;
    assert.equal(signals.brickDistanceKm, 7.2, "what the case was filed on stays beside the note");
    assert.equal(signals.brickLookup, "nearest");
    assert.ok(Date.parse(String(signals[SWEEP_RECHECK_SIGNAL])) >= before, "the note is dated when the second look was taken");
    assert.deepEqual(rowOf(1).flags, ["place_brick_far"], "nothing is deleted: the finding it was filed on is still there to read");
    assert.equal(judgeLaterSweepReading(rowOf(1).signals)?.withdrawsFlag, true, "and the readers now see it give way");
    assert.equal(judgeLaterSweepReading(rowOf(2).signals), null, "the case still flagged stands");
    assert.equal(rowOf(3).settled_note, "seen", "the Super Admin's settlement is his, and is left exactly as he wrote it");
    assert.equal(judgeLaterSweepReading(rowOf(3).signals), null, "and a settled case takes no note");
    assert.equal(
      (rowOf(4).signals as Record<string, unknown>)[SWEEP_RECHECK_SIGNAL],
      "2026-12-01T01:00:00.000Z",
      "a case noted on an earlier night keeps its first date",
    );

    // 🔴 FOUND AGAIN, IT STANDS AGAIN — through the pass's own filer, which was taught nothing: it replaces
    // `signals` whole, so the note goes with it.
    await withPostgrestStandIn(standIn, async () => {
      await filePlaceCoverageFlag({
        placeId: String(clean.subject_id),
        seatId: "SEAT-PED-1",
        repHrId: "B-7",
        customerId: null,
        isTest: false,
        flags: ["place_brick_far"],
        signals: { brickDistanceKm: 9.9, brickLookup: "nearest", businessDay: "2026-10-20" },
        fixed: { lat: 30.05, lon: 31.24, accuracyMeters: 10, capturedAt: new Date("2026-10-20T09:00:00.000Z") },
      });
    });
    assert.equal(judgeLaterSweepReading(rowOf(1).signals), null, "🔴 a night that finds it again re-files the case, and the note is gone by itself");
    assert.equal((rowOf(1).signals as Record<string, unknown>).brickDistanceKm, 9.9, "with tonight's measurement on it");
    assert.equal(standIn.tables[CASES].length, 6, "re-filed in place, never a second row");
  }

  // ── A pass may ask one thing more of the case's own measurements (the cadence does) ───────────────
  {
    const inWindow = standingCase(1, { source: "cadence", subject_kind: "customer", signals: { visitDays: ["2026-12-10", "2026-12-12", "2026-12-14"] } });
    const movedOut = standingCase(2, { source: "cadence", subject_kind: "customer", signals: { visitDays: ["2026-11-28", "2026-12-10", "2026-12-12"] } });
    const standIn: StandIn = { tables: { [CASES]: [inWindow, movedOut] } };
    const seen = await withPostgrestStandIn(standIn, async () => {
      await noteCleanRechecks({
        source: "cadence",
        subjectKind: "customer",
        cleanSubjectIds: new Set([String(inWindow.subject_id), String(movedOut.subject_id)]),
        restsOnTonight: (signals) => (Array.isArray(signals.visitDays) ? signals.visitDays : []).every((day) => String(day) >= "2026-12-03"),
      });
    });
    assert.deepEqual(
      writesTo(seen, CASES).map((write) => write.params.get("id")),
      [`eq.${caseId(1)}`],
      "🔴 a finding whose days have left the window is not disproved by the window moving: only the one read again in full gives way",
    );
  }

  // ── It asks nothing when there is nothing clean, and a failure leaves every case standing ─────────
  {
    const standIn: StandIn = { tables: { [CASES]: [standingCase(1)] } };
    const cleanIds = new Set([String(standingCase(1).subject_id)]);
    const nothing = await withPostgrestStandIn(standIn, async () => {
      await noteCleanRechecks({ source: "coverage", subjectKind: "place", cleanSubjectIds: new Set() });
    });
    assert.equal(nothing.filter((entry) => entry.table === CASES).length, 0, "no clean subject, no request at all");

    const down = { status: 500, body: { code: "57014", message: "canceling statement due to statement timeout (expected by this test)" } };
    const unread = await withPostgrestStandIn({ ...standIn, failReads: { [CASES]: down } }, async () => {
      await noteCleanRechecks({ source: "coverage", subjectKind: "place", cleanSubjectIds: cleanIds });
    });
    assert.equal(writesTo(unread, CASES).length, 0, "a read that failed notes nothing, and never throws");
    await withPostgrestStandIn({ ...standIn, failWrites: { [CASES]: down } }, async () => {
      await noteCleanRechecks({ source: "coverage", subjectKind: "place", cleanSubjectIds: cleanIds });
    });
    assert.equal(judgeLaterSweepReading(standIn.tables[CASES][0].signals), null, "🔴 a note that was not written leaves the case standing, and never throws");
  }

  // ── The five passes: each notes what it judged TO A VERDICT, never from a read cut at its ceiling ──
  const silent = stripComments(read("../src/lib/phoenix-crm/server/silent-detectors.ts"));
  assert.equal(silent.split("await noteCleanRechecks({").length - 1, 5, "all five passes take the second look");
  assert.match(silent, /\} else \{\s*rosterClean\.add\(String\(visit\.id\)\);\s*\}/, "the roster: a visit judged tonight with nothing against it");
  assert.match(
    silent,
    /if \(!activityRead\.capped\) await noteCleanRechecks\(\{ source: "roster", subjectKind: "visit", cleanSubjectIds: rosterClean \}\);/,
    "🔴 and never when the day activities were cut at the ceiling: a visit could read clean on what was not read",
  );
  assert.match(
    silent,
    /if \(!read\.capped\) \{\s*const cadenceClean = new Set<string>\(\);\s*for \(const entry of cadence\.values\(\)\) if \(!cadenceByCustomer\.has\(entry\.customerId\)\) cadenceClean\.add\(entry\.customerId\);/,
    "the cadence: a customer called in the window whom the rule no longer names, from a window read whole",
  );
  assert.match(
    silent,
    /source: "cadence",\s*subjectKind: "customer",\s*cleanSubjectIds: cadenceClean,\s*restsOnTonight: \(signals\) => \{\s*const days = Array\.isArray\(signals\.visitDays\) \? signals\.visitDays : \[\];\s*return days\.length > 0 && days\.every\(\(day\) => typeof day === "string" && day >= fromIso\);/,
    "🔴 and only a case whose every filed day is still inside tonight's window",
  );
  assert.match(
    silent,
    /if \(flags\.length === 0\) \{\s*if \(matched \|\| measured\) coverageClean\.add\(String\(place\.id\)\);\s*continue;\s*\}/,
    "🔴 the coverage: clean only on a verdict — a place nobody measured answers nothing, and its case stands",
  );
  assert.match(silent, /if \(!read\.capped\) await noteCleanRechecks\(\{ source: "coverage", subjectKind: "place", cleanSubjectIds: coverageClean \}\);/);
  assert.match(
    silent,
    /if \(!assessment\.measured\) continue;\s*if \(captureTrustFlags\(assessment, pinFix, photoFix\)\.length === 0\) venueClean\.add\(String\(venue\.id\)\);/,
    "the shared venues: measured, and the filer's own rule finds nothing to file",
  );
  assert.match(silent, /if \(!read\.capped\) await noteCleanRechecks\(\{ source: "capture_trust", subjectKind: "shared_place", cleanSubjectIds: venueClean \}\);/);
  assert.match(
    silent,
    /if \(nearest\.flags\.length === 0\) \{\s*if \(nearest\.metres <= farMeters\) photoClean\.add\(String\(visit\.id\)\);\s*continue;\s*\}/,
    "🔴 the photograph: clean only inside the far line — past it with a reading too rough to say so was never measured",
  );
  assert.match(
    silent,
    /if \(!visitRead\.capped && !placeRead\.capped\) await noteCleanRechecks\(\{ source: "visit_photo", subjectKind: "visit", cleanSubjectIds: photoClean \}\);/,
  );
  assert.equal(/\.update\(|\.delete\(/.test(silent), false, "🔴 the pass itself still writes nothing but evidence: the note is the filers' file's to write");

  const filers = stripComments(read("../src/lib/phoenix-crm/server/location-integrity.ts"));
  assert.ok(
    filers.includes("const flags = captureTrustFlags(assessment, input.pinFix, input.photoFix);"),
    "the venue's second look and the filer ask ONE rule what there is to file",
  );

  // ── The readers: the board and the weekly scan. Ranks and the behaviour gate read none of these cases ──
  const boardCode = stripComments(read("../src/lib/phoenix-crm/server/integrity-board.ts"));
  assert.match(
    boardCode,
    /facts: signboardFacts\.get\(String\(row\.subject_id\)\) \?\? null,\s*\}\) \?\? judgeLaterSweepReading\(row\.signals\);/,
    "the board: a signboard's later reading, else the check's own second look — one split for both",
  );
  const scanCode = boardCode.slice(boardCode.indexOf("async function withdrawnCaseIds"));
  assert.match(
    scanCode,
    /for \(const row of rows\) \{\s*if \(judgeLaterSweepReading\(row\.signals\)\?\.withdrawsFlag\) withdrawn\.add\(String\(row\.id\)\);\s*\}/,
    "the weekly scan drops it too, or Thursday lists a finding the board has already let go",
  );
  assert.match(scanCode, /strong, created_at, signals, settled_at/, "and it reads the column the note is on, or it compares against undefined and withdraws nothing");

  const view = read("../src/components/crm-integrity/integrity-board-view.tsx");
  assert.ok(
    view.includes("Checked again on {cairo(entry.laterReading.checkedAt)} and {entry.laterReading.words}."),
    "the case says when its own check looked again, in Cairo time",
  );
  assert.ok(
    view.includes('if (entry.source === "signboard" || !entry.laterReading) return null;'),
    "a signboard keeps its own two readings; every other case prints the one line",
  );
  assert.equal(/Flagged by the signboard pass/.test(view), false, "the withdrawn section no longer claims every row in it is a signboard's");
}

export async function runCrmIntegritySignboardCaseTests() {
  runJudgeTests();
  runFinishedCaseTests();
  await runCaseFactsTests();
  runLoaderTests();
  runRenderTests();
  await runSweepRecheckTests();
}
