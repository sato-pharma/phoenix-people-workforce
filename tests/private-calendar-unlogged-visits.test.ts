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
import { withPostgrestStandIn, type Row, type StandIn } from "./support/postgrest-stand-in.ts";

import type { AccessContext } from "../src/lib/auth/permissions.ts";
import type { PrivateCalendarDataDispute } from "../src/lib/private-calendar/disputes.ts";
import { decideVisitClaims, type LiveCustomer, type VisitClaimDecisionPorts } from "../src/lib/private-calendar/visit-claims.ts";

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

// ── Deciding, against the in-memory database — the CRM's own doors, the audit and the day's closing stood in for ──

const SUPER_ADMIN = { hrId: "ZZ-1", loginId: "zz-1", role: "Super Admin" } as unknown as AccessContext;
const ENTERED = "Entered — it counts as a planned visit";
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

function claimRow(id: string, day: string, patch: Row = {}): Row {
  return {
    comment: "",
    created_at: "2026-12-07T08:00:00.000Z",
    customer_key: `CUST-${id}`,
    customer_name: `Dr ${id}`,
    customer_speciality: null,
    decided_at: null,
    decided_by_hr_id: null,
    decision_note: null,
    dispute_id: day,
    entry_note: null,
    id,
    offline_code: null,
    on_plan: true,
    status: "pending",
    why_code: "forgot",
    ...patch,
  };
}

/** Written as approved and never finished: no entry note. */
const cutOffRow = (id: string, day: string, minutes: number) => claimRow(id, day, { decided_at: minutesAgo(minutes), decided_by_hr_id: "ZZ-1", status: "approved" });

type DayStatus = "pending_review" | "accepted" | "rejected";
type Doors = { audits: Array<Record<string, unknown>>; closed: string[]; days: Map<string, DayStatus>; entered: string[]; ports: Partial<VisitClaimDecisionPorts>; refuse: Set<string> };

function doors(days: Record<string, DayStatus>): Doors {
  const state: Doors = { audits: [], closed: [], days: new Map(Object.entries(days)), entered: [], ports: {}, refuse: new Set() };
  const onTheList: LiveCustomer = { enteredHere: false, pending: false, seatId: "SEAT-T-REP-1", visited: false };
  state.ports = {
    audit: async (input) => {
      state.audits.push(input.newValues ?? {});
    },
    close: async (input) => {
      if (state.days.get(input.disputeId) !== "pending_review") throw new Error("This request has already been decided.");
      state.days.set(input.disputeId, input.status);
      state.closed.push(`${input.disputeId}:${input.status}`);
    },
    enter: async (_request, claim) => {
      if (state.refuse.has(claim.id)) throw new Error("That day is closed for entries.");
      state.entered.push(claim.id);
      return ENTERED;
    },
    // Every customer asked about is on the person's list.
    list: async () => ({ get: () => onTheList }) as unknown as Map<string, LiveCustomer>,
    request: async (disputeId) => {
      const status = state.days.get(disputeId);
      return status ? ({ disputeDate: "2026-12-06", employeeHrId: "ZZ-31", id: disputeId, status } as unknown as PrivateCalendarDataDispute) : null;
    },
  };
  return state;
}

async function checkDeciding(): Promise<void> {
  const boom = (error: unknown) => {
    assert.match(String((error as { message?: unknown } | null)?.message), /boom/);
    return true;
  };
  const rowsOf = (world: StandIn) => new Map(world.tables.private_calendar_visit_claims!.map((row) => [String(row.id), row]));
  const press = (state: Doors, claimIds: string[], decision: "approve" | "reject" = "approve") => decideVisitClaims(SUPER_ADMIN, { claimIds, decision }, state.ports);
  const ids = (list: ReadonlyArray<{ id: string }>) => list.map((entry) => entry.id);
  const five = ["c1", "c2", "c3", "c4", "c5"];

  // 1 · 🔴 A database error on the third of five visits: the two before it are audited, and pressing again finishes.
  {
    let failing = true;
    const world: StandIn = {
      failWrites: { private_calendar_visit_claims: (seen) => (failing && seen.params.get("id") === "eq.c3" ? { body: { code: "XX000", message: "boom" }, status: 500 } : null) },
      tables: { private_calendar_visit_claims: five.map((id) => claimRow(id, "day-1")) },
    };
    const state = doors({ "day-1": "pending_review" });
    await withPostgrestStandIn(world, async () => {
      await assert.rejects(() => press(state, five), boom, "the press still answers with its own error");
      assert.deepEqual(five.map((id) => rowsOf(world).get(id)!.status), ["approved", "approved", "pending", "pending", "pending"]);
      assert.deepEqual(state.entered, ["c1", "c2"]);
      assert.equal(state.audits.length, 1, "🔴 what was decided before the error is in the audit record");
      assert.deepEqual(ids(state.audits[0]!.decided as Array<{ id: string }>), ["c1", "c2"]);
      assert.match(String(state.audits[0]!.stoppedBy), /boom/);
      assert.deepEqual(state.closed, [], "three visits still wait, so the day stays open");

      failing = false;
      const again = await press(state, five);
      assert.deepEqual(ids(again.decided), ["c3", "c4", "c5"]);
      assert.deepEqual(again.alreadyDecided, ["Dr c1", "Dr c2"]);
      assert.deepEqual(again.closed, [{ disputeId: "day-1", status: "accepted" }], "🔴 and the second press closes the day");
    });
  }

  // 2 · 🔴 The error falls on the LAST visit's entry note: the day still closes, and the same press again writes the note.
  {
    let failing = true;
    const world: StandIn = {
      failWrites: {
        private_calendar_visit_claims: (seen) =>
          failing && seen.params.get("id") === "eq.n2" && "entry_note" in ((seen.body ?? {}) as Row) ? { body: { code: "XX000", message: "boom" }, status: 500 } : null,
      },
      tables: { private_calendar_visit_claims: [claimRow("n1", "day-9"), claimRow("n2", "day-9")] },
    };
    const state = doors({ "day-9": "pending_review" });
    await withPostgrestStandIn(world, async () => {
      await assert.rejects(() => press(state, ["n1", "n2"]), boom);
      assert.deepEqual(state.closed, ["day-9:accepted"], "🔴 the day whose last visit was decided closes although the press failed");
      assert.deepEqual([rowsOf(world).get("n2")!.status, rowsOf(world).get("n2")!.entry_note], ["approved", null]);

      failing = false;
      const again = await press(state, ["n1", "n2"]);
      assert.deepEqual(ids(again.decided), ["n2"], "🔴 ticked again, the approved visit with no note is finished, never called already decided");
      assert.deepEqual(again.alreadyDecided, ["Dr n1"]);
      assert.equal(rowsOf(world).get("n2")!.entry_note, ENTERED);
      assert.deepEqual(state.closed, ["day-9:accepted"], "a day already closed is not closed again");
      assert.deepEqual(ids(state.audits[1]!.finishedAfterACutOff as Array<{ id: string }>), ["n2"]);
    });
  }

  // 3 · 🔴 A restart between "approved" and the visit: nobody can tick it again, so the next press of anything finishes it.
  {
    const world: StandIn = {
      tables: {
        private_calendar_visit_claims: [
          cutOffRow("old", "day-2", 10),
          cutOffRow("gone", "day-4", 10),
          cutOffRow("stuck", "day-5", 10),
          cutOffRow("in-flight", "day-3", 0.05),
          claimRow("w1", "day-6"),
        ],
      },
    };
    const state = doors({ "day-2": "pending_review", "day-3": "pending_review", "day-4": "rejected", "day-5": "pending_review", "day-6": "pending_review" });
    state.refuse.add("stuck");
    await withPostgrestStandIn(world, async () => {
      const result = await press(state, ["w1"]);
      const rows = rowsOf(world);
      assert.deepEqual(state.entered, ["old", "w1"], "🔴 the visit approved ten minutes ago and never entered is entered first");
      assert.equal(rows.get("old")!.entry_note, ENTERED);
      assert.equal(rows.get("in-flight")!.entry_note, null, "one approved seconds ago belongs to a press still running");
      assert.equal(rows.get("gone")!.entry_note, null, "a day rejected as a whole took its visits back: nothing is entered on it");
      assert.deepEqual([rows.get("stuck")!.status, rows.get("stuck")!.entry_note], ["approved", null], "one that still cannot be entered stays for the next press");
      assert.deepEqual(ids(result.decided), ["w1"], "his answer names what he ticked");
      assert.deepEqual(result.failed, []);
      assert.deepEqual(result.closed, [
        { disputeId: "day-2", status: "accepted" },
        { disputeId: "day-6", status: "accepted" },
      ]);
      assert.deepEqual(ids(state.audits[0]!.finishedAfterACutOff as Array<{ id: string }>), ["old"]);
    });
  }

  // 4 · A Reject pressed on a cut-off approval: the approval stands and is finished; nothing ticked was still open.
  {
    const world: StandIn = { tables: { private_calendar_visit_claims: [cutOffRow("kept", "day-7", 0.05)] } };
    const state = doors({ "day-7": "pending_review" });
    await withPostgrestStandIn(world, async () => {
      await assert.rejects(() => press(state, ["kept"], "reject"), /already decided/);
      assert.deepEqual([rowsOf(world).get("kept")!.status, rowsOf(world).get("kept")!.entry_note], ["approved", ENTERED]);
      assert.deepEqual(state.closed, ["day-7:accepted"]);
    });
  }

  // 5 · Nothing ticked is open and nothing was cut off: refused as before, and no audit record is written.
  {
    const world: StandIn = { tables: { private_calendar_visit_claims: [claimRow("done", "day-8", { decided_at: minutesAgo(30), entry_note: ENTERED, status: "approved" })] } };
    const state = doors({ "day-8": "accepted" });
    await withPostgrestStandIn(world, async () => {
      await assert.rejects(() => press(state, ["done"]), /already decided/);
      assert.deepEqual([state.audits.length, state.entered.length, state.closed.length], [0, 0, 0]);
    });
  }
}

export async function runPrivateCalendarUnloggedVisitsTests(): Promise<void> {
  await checkDeciding();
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
