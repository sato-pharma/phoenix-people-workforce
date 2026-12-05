import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  EXPLAIN_REASON_CODES,
  EXPLAIN_UNLOGGED_ONE_DAY,
  explainReasonsFor,
  initialConfirmationStatus,
  reasonFitsCase,
  validateExplanation,
} from "../src/lib/dispute-center/explain-reasons.ts";
import { namedVisitRequestSkip } from "../src/lib/private-calendar/named-visit-rules.ts";
import {
  UNLOGGED_COMMENT_MAX_CHARS,
  UNLOGGED_MAX_VISITS,
  UNLOGGED_OFFLINE_ANSWERS,
  UNLOGGED_OFFLINE_QUESTION,
  UNLOGGED_WHY_ANSWERS,
  claimsOutcomeNote,
  requestOutcomeFromClaims,
  unloggedClaimsProblem,
  unloggedVisitProblem,
  validateUnloggedVisitClaims,
  visitClaimAnswerText,
} from "../src/lib/private-calendar/unlogged-visit-rules.ts";
import { stripComments } from "./support/comment-strip.ts";

/**
 * "VISITS I DID NOT LOG ON PHOENIX" (owner, 5 Dec 2026): "with every doctor the rep writes in the calendar dispute,
 * he must clarify why didn't he do this visit or submit it on Phoenix, and if he tell that for example no network
 * ... tell him why didn't you use the offline app ... make him choose ready-made answers, and this is a must ...
 * optional to write a comment, and the approval is per visit, and I can select and multiple respond on approval or
 * rejection of visits, and my response is written optional." He chose a reason of its own picked from the person's
 * own list, four answers with no "it did not show" ("this must never happen"), the offline follow-up, and that the
 * visits decide the day. Pinned here:
 *
 *   1. The answers — his exact words, four and four, and none says a logged visit did not show.
 *   2. The check — an answer is required, "No network" asks the offline question, "Something else" on either needs
 *      the comment, the comment is otherwise optional, one customer once, 40 at most.
 *   3. The day — one day only, calendar only (a deduction box refuses it), nobody to confirm it.
 *   4. The visits decide the day — accepted if any visit was approved, rejected if none, open while any waits.
 *   5. The wiring the pure half cannot prove — the day-level decision refused while a visit waits, the take-back,
 *      the reopen, the table's own checks, the Super Admin gate before the body, and the screens.
 */

function read(path: string): string {
  return stripComments(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));
}

function threw(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return "";
}

export function runPrivateCalendarUnloggedVisitsTests() {
  // ── 1 · The answers ───────────────────────────────────────────────────────────────────────────
  assert.deepEqual(
    UNLOGGED_WHY_ANSWERS.map((answer) => answer.label),
    ["No network", "Phoenix showed a message and did not save it", "I forgot to log it", "Something else"],
    "the four answers to why the visit was not logged, in his words",
  );
  assert.deepEqual(
    UNLOGGED_OFFLINE_ANSWERS.map((answer) => answer.label),
    ["I didn't know it works without network", "I tried and it did not save", "Phoenix was not on my phone", "Something else"],
    "the four answers to why the visit was not kept without network",
  );
  assert.match(UNLOGGED_OFFLINE_QUESTION, /without network/);
  assert.match(UNLOGGED_OFFLINE_QUESTION, /Why didn't you use it\?$/, "the question asks why the offline save was not used");
  const everyAnswer = [...UNLOGGED_WHY_ANSWERS, ...UNLOGGED_OFFLINE_ANSWERS].map((answer) => answer.label.toLowerCase()).join(" | ");
  assert.doesNotMatch(everyAnswer, /did not show|not showing|didn't show|disappeared/, "a logged visit always shows — never an answer");

  // ── 2 · The check ─────────────────────────────────────────────────────────────────────────────
  const name = "Dr Rabab";
  assert.match(unloggedVisitProblem({ comment: "", offlineCode: "", whyCode: "" }, name) ?? "", /Choose why Dr Rabab/);
  assert.match(
    unloggedVisitProblem({ comment: "", offlineCode: "", whyCode: "no_network" }, name) ?? "",
    /without network/,
    "No network asks the offline question before the visit can be sent",
  );
  assert.equal(unloggedVisitProblem({ comment: "", offlineCode: "did_not_know", whyCode: "no_network" }, name), null, "the comment is optional");
  assert.equal(unloggedVisitProblem({ comment: "", offlineCode: "", whyCode: "forgot" }, name), null, "the comment is optional");
  assert.match(unloggedVisitProblem({ comment: "   ", offlineCode: "", whyCode: "other" }, name) ?? "", /Something else/);
  assert.match(
    unloggedVisitProblem({ comment: "", offlineCode: "other", whyCode: "no_network" }, name) ?? "",
    /Something else/,
    "Something else on the offline question needs the comment too",
  );
  assert.equal(unloggedVisitProblem({ comment: "The clinic was closed early", offlineCode: "", whyCode: "other" }, name), null);
  assert.match(
    unloggedVisitProblem({ comment: "x".repeat(UNLOGGED_COMMENT_MAX_CHARS + 1), offlineCode: "", whyCode: "forgot" }, name) ?? "",
    /under 1000/,
  );
  assert.equal(unloggedClaimsProblem([], () => name), "Pick at least one visit from your list.");
  assert.match(
    unloggedClaimsProblem(
      [
        { comment: "", key: "a", offlineCode: "", whyCode: "forgot" },
        { comment: "", key: "b", offlineCode: "", whyCode: "" },
      ],
      (key) => (key === "b" ? "Dr Omar" : "Dr Ahmed"),
    ) ?? "",
    /Dr Omar/,
    "the first unanswered visit is named, so the person knows which one",
  );

  assert.match(threw(() => validateUnloggedVisitClaims([])), /at least one/);
  assert.match(
    threw(() =>
      validateUnloggedVisitClaims([
        { key: "C:1", whyCode: "forgot" },
        { key: "c:1", whyCode: "forgot" },
      ]),
    ),
    /picked twice/,
    "one customer once, whatever the case of the key",
  );
  assert.match(
    threw(() => validateUnloggedVisitClaims(Array.from({ length: UNLOGGED_MAX_VISITS + 1 }, (_, index) => ({ key: `k${index}`, whyCode: "forgot" })))),
    /40 visits at most/,
  );
  assert.match(threw(() => validateUnloggedVisitClaims([{ key: "k", whyCode: "not_an_answer" }])), /Choose why/, "a made-up answer is refused");
  const [tidied] = validateUnloggedVisitClaims([{ comment: "  closed\r\n\r\n\r\nearly   too  ", key: " k1 ", offlineCode: "did_not_know", whyCode: "forgot" }]);
  assert.deepEqual(
    tidied,
    { comment: "closed\n\nearly too", key: "k1", offlineCode: null, whyCode: "forgot" },
    "an offline answer is dropped unless the answer was No network, and the comment is tidied",
  );
  assert.equal(validateUnloggedVisitClaims([{ key: "k", offlineCode: "tried_not_saved", whyCode: "no_network" }])[0]?.offlineCode, "tried_not_saved");

  assert.equal(visitClaimAnswerText({ offlineCode: "did_not_know", whyCode: "no_network" }), "No network — I didn't know it works without network");
  assert.equal(visitClaimAnswerText({ offlineCode: null, whyCode: "forgot" }), "I forgot to log it");

  // ── 3 · The day ───────────────────────────────────────────────────────────────────────────────
  assert.ok(EXPLAIN_REASON_CODES.includes("unlogged_visits"));
  assert.ok(reasonFitsCase("unlogged_visits", "calendar"), "the calendar offers it");
  assert.equal(reasonFitsCase("unlogged_visits", "deduction"), false, "a deduction box does not");
  assert.equal(reasonFitsCase("unlogged_visits", "daily"), false, "a released daily line does not");
  assert.ok(explainReasonsFor("calendar").some((reason) => reason.code === "unlogged_visits"));
  assert.equal(explainReasonsFor("deduction").some((reason) => reason.code === "unlogged_visits"), false);
  assert.equal(initialConfirmationStatus("unlogged_visits"), "not_needed", "nobody confirms it: each visit is decided");
  assert.equal(
    threw(() => validateExplanation({ confirmerHrId: null, dates: ["2026-12-01"], detailText: "", reasonCode: "unlogged_visits" }, "2026-12-05")),
    "",
    "one day, no confirmer, no free text",
  );
  assert.equal(
    threw(() =>
      validateExplanation({ confirmerHrId: null, dates: ["2026-12-01", "2026-12-02"], detailText: "", reasonCode: "unlogged_visits" }, "2026-12-05"),
    ),
    EXPLAIN_UNLOGGED_ONE_DAY,
    "each visit is picked from ONE day's list",
  );
  assert.equal(
    namedVisitRequestSkip({ explanation: { dates: ["2026-12-01"], reasonCode: "unlogged_visits" }, itemSource: null, status: "accepted" }),
    "picked_from_list",
    "its visits are never read from words: each was picked and is decided on its own",
  );

  // ── 4 · The visits decide the day ─────────────────────────────────────────────────────────────
  assert.equal(requestOutcomeFromClaims([]), null);
  assert.equal(requestOutcomeFromClaims(["approved", "pending"]), null, "open while any visit waits");
  assert.equal(requestOutcomeFromClaims(["approved", "rejected", "rejected"]), "accepted", "accepted when any visit was approved");
  assert.equal(requestOutcomeFromClaims(["rejected", "rejected"]), "rejected", "rejected when none was");
  assert.equal(claimsOutcomeNote(["approved", "rejected", "approved"]), "2 of 3 visits approved.");
  assert.equal(claimsOutcomeNote(["rejected"]), "0 of 1 visit approved.");

  // ── 5 · The wiring ────────────────────────────────────────────────────────────────────────────
  const disputes = read("src/lib/private-calendar/disputes.ts");
  assert.match(
    disputes,
    /if \(\(await disputeIdsWithPendingClaims\(\[input\.disputeId\]\)\)\.size > 0\) throw conflictError\(VISITS_DECIDE_THE_DAY\)/,
    "the day-level Accept or Reject is refused while a visit still waits",
  );
  assert.match(disputes, /const waitingOnVisits = await disputeIdsWithPendingClaims\(ids\)/, "the bulk decision is refused the same way");
  assert.match(disputes, /prepareVisitClaims\(access, dates\[0\]!, input\.visits\)/, "the picks are checked against the list BEFORE the request is saved");
  assert.match(disputes, /await insertVisitClaims\(disputes\[0\]\.id, visitClaims\)/);
  assert.match(disputes, /await markApprovedClaimsTakenBack\(result\.disputeId, adminHrId\)/, "a whole-day reject after a reopen says its visits were taken back");
  const closeFn = disputes.slice(disputes.indexOf("export async function closeCalendarRequestFromVisits"));
  assert.match(closeFn.slice(0, 1500), /\.eq\("status", "pending_review"\)/, "the day closes itself only from waiting — never over a decision");
  assert.match(closeFn.slice(0, 4000), /channels: \["in_app", "push"\]/, "the person is told in the app, never by email");

  const explanations = read("src/lib/dispute-center/explanations.ts");
  assert.match(
    explanations,
    /if \(!reasonFitsCase\(reason\.reasonCode, input\.caseKind\)\) throw validationError\(EXPLAIN_UNLOGGED_CALENDAR_ONLY\)/,
    "a deduction box refuses the calendar-only reason on the server",
  );

  const entry = read("src/lib/private-calendar/named-visit-entry.ts");
  assert.match(entry, /if \(skip && skip !== "picked_from_list"\) continue;/, "a reject takes back an approved picked visit like a ticked one");

  assert.match(read("src/lib/dispute-center/calendar.ts"), /visitsWaitingAgain = await reopenRejectedClaims\(input\.disputeId\)/, "a reopen puts the rejected visits back");

  const migration = readFileSync(
    new URL("../supabase/migrations/20261205225851_private_calendar_unlogged_visit_claims.sql", import.meta.url),
    "utf8",
  );
  assert.match(migration, /check \(\(why_code = 'no_network'\) = \(offline_code is not null\)\)/, "the offline answer exists exactly on No network");
  assert.match(migration, /or length\(btrim\(comment\)\) > 0/, "Something else carries words, in the table too");
  assert.match(migration, /check \(\(status = 'pending'\) = \(decided_at is null\)\)/);
  assert.match(migration, /unique \(dispute_id, customer_key\)/);
  assert.match(migration, /enable row level security/);
  assert.match(migration, /revoke all on table public\.private_calendar_visit_claims from public, anon, authenticated/);

  const route = read("app/api/private-calendar/visit-claims/route.ts");
  const post = route.slice(route.indexOf("export async function POST"));
  assert.ok(post.indexOf("assertSameOriginMutation") >= 0 && post.indexOf("assertSameOriginMutation") < post.indexOf("parseJsonBody"));
  assert.ok(post.indexOf("assertDisputeDecisionActor(access)") < post.indexOf("parseJsonBody"), "the Super Admin is asked before the body is read");
  assert.match(read("src/lib/private-calendar/visit-claims.ts"), /export async function decideVisitClaims[\s\S]{0,200}assertDisputeDecisionActor\(access\)/);

  // The screens: the calendar alone offers it, the inbox never bulk-accepts it, the case holds the day back.
  assert.match(read("src/components/disputes/explain-reason-fields.tsx"), /explainReasonsFor\(caseKind\)/);
  const calendar = read("src/components/employee-portal/private-calendar.tsx");
  assert.match(calendar, /caseKind="calendar"/);
  assert.match(calendar, /<UnloggedVisitsPicker/);
  assert.match(calendar, /disabled=\{disputeSubmitting \|\| !explainDraft\.reasonCode \|\| Boolean\(unloggedProblem\)\}/, "Send waits for every answer");
  const inbox = read("src/components/admin/private-calendar-disputes-workspace.tsx");
  assert.match(inbox, /code !== "unlogged_visits"/, "Accept all never covers a day of unlogged visits");
  assert.match(inbox, /<VisitClaimsQueue/);
  assert.match(read("src/components/disputes/dispute-center-workspace.tsx"), /<VisitClaimsCasePanel/);
}
