import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { stripComments } from "./support/comment-strip.ts";

import {
  askHoldsItsDate,
  countManagerOutcomes,
  isClientRefCollision,
  managerEvidenceKey,
  oneVisitNamesEveryone,
  plannedVisitsAfterResave,
  repDayState,
} from "../src/lib/phoenix-crm/manager-plan-rules.ts";
import type { OrgSeat } from "../src/lib/phoenix-crm/scope.ts";
import { managerAreaChoices } from "../src/lib/phoenix-crm/server/manager-customers.ts";

// The managers' plans, as the code review of 23 Dec 2026 left them. Each block names the fault it holds shut.
// The decisions are pure functions and are CALLED here; a source line is read only to prove a server file
// reaches the decision (comments stripped, line ends folded, so a comment or a CRLF checkout never answers).

const MIGRATION = "supabase/migrations/20261223212847_phoenix_crm_manager_plan_review_fixes.sql";

function read(path: string): string {
  return readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
}

function code(path: string): string {
  return stripComments(read(path));
}

/** A function's text: from its declaration to the next top-level declaration. */
function bodyOf(text: string, declaration: string): string {
  const start = text.indexOf(declaration);
  assert.notEqual(start, -1, `${declaration} is in the file`);
  const rest = text.slice(start + declaration.length);
  const next = rest.search(/\n(?:export )?(?:async )?(?:function|const|type) /);
  return next === -1 ? rest : rest.slice(0, next);
}

function seat(seatId: string, areaName: string, occupantHrId: string | null): OrgSeat {
  return { seatId, parentSeatId: null, tier: "REP", path: [seatId], occupantHrId, lineCode: "PED", lineName: "Pedia", areaCode: areaName, areaName } as unknown as OrgSeat;
}

export function runPhoenixCrmManagerPlanReviewFixTests(): void {
  const plans = code("src/lib/phoenix-crm/server/manager-plans.ts");
  const sqlLines = read(MIGRATION).split("\n");

  // ── 1. An ended week refuses approve, in the server and in the database ─────────────────────────
  const transition = bodyOf(plans, "export async function transitionManagerPlan(");
  assert.match(
    transition,
    /if \(action === "approve" && isManagerWeekEndedUndecided\(plan\.status, plan\.weekStart, viewer\.cairoToday\)\) \{\s*throw conflictError\(/,
    "a week whose Thursday passed undecided is refused before the database is asked",
  );
  assert.ok(sqlLines.includes("  if v_plan.week_start + 5 < v_today then"), "the database refuses every step on a passed week");
  assert.equal(sqlLines.includes("  if v_action <> 'approve' and v_plan.week_start + 5 < v_today then"), false, "approve is no longer left out of that refusal");

  // ── 2. A rep's week is asked day by day ─────────────────────────────────────────────────────────
  const returnedForMonday = { state: "sent" as const, notSentDays: new Set(["2026-12-21"]) };
  assert.equal(repDayState(returnedForMonday, "2026-12-21"), "not_sent", "the day returned to the rep is not sent");
  assert.equal(repDayState(returnedForMonday, "2026-12-22"), "sent", "every other day of that week is still sent");
  assert.equal(repDayState({ state: "sent" as const }, "2026-12-21"), "sent", "a week sent whole is sent on every day");
  assert.equal(repDayState({ state: "not_sent" as const }, "2026-12-21"), "not_sent");
  assert.equal(repDayState({ state: "old_crm" as const }, "2026-12-21"), "old_crm");
  assert.equal(repDayState(undefined, "2026-12-21"), "no_plan");
  const repWeeks = bodyOf(plans, "export async function loadRepWeeks(");
  assert.match(repWeeks, /await loadPlanDayFacts\(planRows, isTest\)/, "the plan's day facts are read");
  assert.match(repWeeks, /!isPlanDaySent\(\{ \.\.\.facts, date \}\)/, "each day is asked the module's one question");
  assert.equal(/row\.status === "submitted"/.test(repWeeks), false, "never the status column");
  assert.match(plans, /weekState: repDayState\(week, date\)/, "the board's rep half reads the day");
  assert.match(code("src/lib/phoenix-crm/server/manager-plan-bookings.ts"), /repWeekState = repDayState\(repWeeks\.get\(slot\.repSeatId\), date\)/, "so does the hub's booking line");

  // ── 3 and 4. A half-day saved again settles the visits already logged on it ─────────────────────
  const logged = [
    { id: "v-kept", customerKey: "c:1", kind: "single_visit" as const },
    { id: "v-dropped", customerKey: "c:2", kind: "single_visit" as const },
  ];
  assert.deepEqual(
    plannedVisitsAfterResave({ kind: "single_visit", customerKeys: ["c:1", "m:9"], visits: logged }),
    { keep: ["v-kept"], unplanned: ["v-dropped"] },
    "a visit stays planned only while the saved half still lists its customer",
  );
  assert.deepEqual(
    plannedVisitsAfterResave({ kind: "admin", customerKeys: [], visits: logged }),
    { keep: [], unplanned: ["v-kept", "v-dropped"] },
    "a half re-saved as Office holds no visit: both become unplanned, neither is lost",
  );
  assert.deepEqual(
    plannedVisitsAfterResave({ kind: null, customerKeys: [], visits: logged }),
    { keep: [], unplanned: ["v-kept", "v-dropped"] },
    "a half-day he cleared holds no visit either",
  );
  assert.deepEqual(
    plannedVisitsAfterResave({ kind: "with_senior", customerKeys: ["c:1", "c:2"], visits: logged }),
    { keep: [], unplanned: ["v-kept", "v-dropped"] },
    "a visit made alone never becomes a visit with a manager, even when the new half ticks the same doctor",
  );
  assert.deepEqual(
    plannedVisitsAfterResave({ kind: "with_senior", customerKeys: ["c:1"], visits: [{ id: "v-with", customerKey: "c:1", kind: "with_senior" }] }),
    { keep: ["v-with"], unplanned: [] },
    "a visit logged with his manager stays with that half when it is saved again",
  );
  assert.match(
    code("src/lib/phoenix-crm/server/manager-plan-report.ts"),
    /\(visit\.isUnplanned \|\| !weekSent \|\| !visit\.planSlotId\)/,
    "the report lists a visit with no half-day as unplanned instead of dropping it",
  );

  // ── 5. Two With-my-manager halves with different people are two visits to make ─────────────────
  const srKey = (seniorHrIds: string[]) =>
    managerEvidenceKey({ kind: "with_senior", repSeatId: null, date: "2026-12-23", customerId: null, managerCustomerId: null, areaSeatId: "T-1", seniorHrIds });
  assert.notEqual(srKey(["A-1"]), srKey(["A-2"]), "a morning with one manager and an afternoon with another do not share evidence");
  assert.equal(srKey(["A-1", "A-2"]), srKey(["A-2", "A-1"]), "the same people on both halves are still one visit to make");
  assert.equal(srKey([]), "sr|2026-12-23|T-1", "a half that names nobody keeps the key it always had");
  assert.deepEqual(
    countManagerOutcomes([
      { outcome: "done", gone: false, evidenceKey: srKey(["A-1"]) },
      { outcome: "not_done", gone: false, evidenceKey: srKey(["A-2"]) },
    ]),
    { planned: 2, done: 1, notDone: 1 },
    "so the report counts both, one done and one missed",
  );

  // ── 6. Done with several managers needs ONE visit naming them all ───────────────────────────────
  const apart = new Set(["srv|T-1|2026-12-23|visit-1|A-1", "srv|T-1|2026-12-23|visit-2|A-2"]);
  assert.equal(oneVisitNamesEveryone(apart, "T-1", "2026-12-23", ["A-1", "A-2"]), false, "two visits naming one manager each are not a visit with both");
  assert.equal(oneVisitNamesEveryone(new Set([...apart, "srv|T-1|2026-12-23|visit-2|A-1"]), "T-1", "2026-12-23", ["A-1", "A-2"]), true, "one visit naming both is");
  assert.equal(oneVisitNamesEveryone(apart, "T-1", "2026-12-23", ["A-2"]), true, "one planned person is answered by one visit naming him");
  assert.equal(oneVisitNamesEveryone(apart, "T-2", "2026-12-23", ["A-1"]), false, "never by a visit in another territory");
  assert.equal(oneVisitNamesEveryone(apart, "T-1", "2026-12-23", []), false);
  assert.equal(oneVisitNamesEveryone(undefined, "T-1", "2026-12-23", ["A-1"]), false);

  // ── 7. An area is vacant only when every territory of it is ─────────────────────────────────────
  const names = new Map([["B-7", "Karim Adel"]]);
  assert.deepEqual(
    managerAreaChoices([seat("T-1", "Qena 1", null), seat("T-2", "Qena 1", "B-7"), seat("T-3", "Qena 2", null)], names).map((area) => [area.seatId, area.areaName, area.vacant, area.repName]),
    [
      ["T-1", "Qena 1", false, "Karim Adel"],
      ["T-3", "Qena 2", true, null],
    ],
    "an empty territory beside a held one never makes the area read vacant, and the held one names the rep",
  );
  assert.match(code("src/lib/phoenix-crm/server/manager-customers.ts"), /vacant: seats\.every\(\(seat\) => isVacantTerritory\(seat\)\)/, "the area's own customer list asks every territory too");
  assert.match(plans, /vacant: held === null,/, "and so does the plan board's area list");

  // ── 8. A manager whose team has not started is never sent to the closed form ────────────────────
  assert.equal(plans.includes("still planned on the Weekly Plan form"), false, "the legacy form refuses every write since 14 Nov 2026");

  // ── 9, 12, 13. A Conflict Request is keyed by its half-day's own plan, date and half ────────────
  const sharing = code("src/lib/phoenix-crm/server/manager-plan-sharing.ts");
  assert.match(sharing, /\.eq\("plan_id", plan\.planId\)\.eq\("plan_date", slot\.date\)\.eq\("half", slot\.half\)\.eq\("from_hr_id", me\)\.eq\("status", "open"\)/, "the open-request check survives a re-save of the week");
  assert.match(sharing, /requested: openAsked\.has\(conflictHalfKey\(slot\.planId, slot\.date, slot\.half\)\)/, "and so does the board's Requested mark");
  assert.match(sharing, /code === "23505"\) throw conflictError\(ALREADY_ASKED\)/, "two posts at once: the second is told it is already asked");
  assert.match(sharing, /\.eq\("id", id\)\.eq\("status", "open"\)\.select\("id"\);[\s\S]*?if \(\(withdrawn \?\? \[\]\)\.length === 0\) throw conflictError\(/, "a withdraw that changed no row is never reported as withdrawn");
  const indexAt = sqlLines.indexOf("create unique index if not exists phoenix_crm_manager_plan_conflicts_one_open_uniq");
  assert.notEqual(indexAt, -1, "the migration adds the one-open-request index");
  assert.equal(sqlLines[indexAt + 1], "  on public.phoenix_crm_manager_plan_conflicts (plan_id, plan_date, half, from_hr_id)");
  assert.equal(sqlLines[indexAt + 2], "  where status = 'open';");

  // ── 10. "Already saved" only when the visit with that client ref is HIS ─────────────────────────
  assert.equal(isClientRefCollision({ code: "23505", message: 'duplicate key value violates unique constraint "phoenix_crm_manager_visits_client_ref_uniq"' }), true);
  assert.equal(isClientRefCollision({ code: "23505", message: 'duplicate key value violates unique constraint "phoenix_crm_manager_visits_customer_day_uniq"' }), false, "a second visit to the customer that day is a different refusal");
  assert.equal(isClientRefCollision(null), false);
  assert.match(code("src/lib/phoenix-crm/server/manager-visits.ts"), /\.eq\("client_ref", clientRef\)\.eq\("manager_hr_id", viewer\.hrId\)\.eq\("is_test", isTest\)/, "his own row only");
  assert.match(code("src/lib/phoenix-crm/server/manager-missed-records.ts"), /\.eq\("client_ref", entry\.clientRef\)\.eq\("manager_hr_id", subject\.hrId\)/, "and the missed record's own manager only");

  // ── 14. An ask whose day passed undecided holds no date ─────────────────────────────────────────
  assert.equal(askHoldsItsDate("pending", "2026-12-20", "2026-12-21"), false, "a Sunday nobody answered no longer takes a place on Monday");
  assert.equal(askHoldsItsDate("first_approved", "2026-12-20", "2026-12-21"), false);
  assert.equal(askHoldsItsDate("pending", "2026-12-21", "2026-12-21"), true, "an ask for today is still live");
  assert.equal(askHoldsItsDate("approved", "2026-12-20", "2026-12-21"), true, "an approved day was used: it still counts");
  assert.equal(askHoldsItsDate("refused", "2026-12-22", "2026-12-21"), false);
  assert.equal(askHoldsItsDate("expired", "2026-12-22", "2026-12-21"), false);
  assert.match(code("src/lib/phoenix-crm/server/manager-single-visit-days.ts"), /asks\s*\.filter\(\(ask\) => askHoldsItsDate\(ask\.status, ask\.visitDate, cairoToday\)\)/, "the screen and the save read that rule");
  assert.ok(
    sqlLines.includes("      and (d.status = 'approved' or (d.status in ('pending', 'first_approved') and d.visit_date >= v_today))"),
    "and the database counts the week's asked days the same way",
  );

  // ── 15. The phone-arrival read is paged, never cut at 500 ───────────────────────────────────────
  const arrivals = bodyOf(code("src/lib/phoenix-crm/server/manager-plan-readers.ts"), "export async function loadManagerPhoneArrivals(");
  assert.match(arrivals, /await fetchAllRowsKeyset<Row>\(/, "every matching visit is read");
  assert.equal(/\.limit\(/.test(arrivals), false, "no hard limit can drop an arrival");
}
