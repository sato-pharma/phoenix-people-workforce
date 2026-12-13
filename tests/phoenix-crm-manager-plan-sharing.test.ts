import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  CONFLICT_ANSWER_LABEL,
  conflictAnswerChoices,
  conflictPriority,
  conflictPriorityLine,
  halfDayPeopleSeats,
  halfWords,
  isConflictAnswer,
  isSalesPlannerKind,
  isSharedPlannerKind,
  isWithAPersonKind,
  MANAGER_SHARED_PLANS_PATH,
  overlapLines,
  sameDaySamePerson,
  SHARED_PLANNER_KINDS,
  sharedDayHeading,
  sharedPlansAccess,
  type SharedHalfDayPeople,
} from "../src/lib/phoenix-crm/manager-plan-sharing-rules.ts";

/**
 * Managers' plans (owner, 2026-12-13: "implement this", on Hossam Reda's email "Plan alignment"): the senior
 * managers see one another's APPROVED weeks and send a Conflict Request when they have the same person on the same
 * day; the sales manager's plan comes first. Pure rules first, then the source pins that keep the doors shut.
 */

function source(path: string): string {
  return readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
}

function half(overrides: Partial<SharedHalfDayPeople> & Pick<SharedHalfDayPeople, "slotId" | "managerHrId">): SharedHalfDayPeople {
  return { date: "2026-12-19", half: "AM", kind: "with_rep", repSeatId: null, scopeDmSeatId: null, areaSeatIds: [], ...overrides };
}

export async function runPhoenixCrmManagerPlanSharingTests(): Promise<void> {
  // ── 1. The circle ────────────────────────────────────────────────────────────────────────────────
  assert.deepEqual([...SHARED_PLANNER_KINDS], ["rsm", "nsm", "pm", "tm"], "regional and national sales managers, product managers, the Training Manager");
  assert.equal(isSharedPlannerKind("dm"), false, "a district manager is not in the circle");
  assert.equal(isSharedPlannerKind("nsm"), true);
  assert.equal(isSharedPlannerKind("anything"), false);
  assert.equal(isSalesPlannerKind("rsm"), true);
  assert.equal(isSalesPlannerKind("nsm"), true);
  assert.equal(isSalesPlannerKind("pm"), false);
  assert.equal(isSalesPlannerKind("tm"), false);

  assert.equal(sharedPlansAccess({ writerKind: "nsm", role: "National Sales Manager", isSuperAdmin: false }), "planner");
  assert.equal(sharedPlansAccess({ writerKind: "pm", role: "Product Manager", isSuperAdmin: false }), "planner");
  assert.equal(sharedPlansAccess({ writerKind: "tm", role: "Training Manager", isSuperAdmin: false }), "planner");
  assert.equal(sharedPlansAccess({ writerKind: null, role: "Marketing Manager", isSuperAdmin: false }), "reader", "the Marketing Manager asked for it and reads it");
  assert.equal(sharedPlansAccess({ writerKind: null, role: "CEO", isSuperAdmin: false }), "reader");
  assert.equal(sharedPlansAccess({ writerKind: null, role: "HR Manager", isSuperAdmin: true }), "reader");
  assert.equal(sharedPlansAccess({ writerKind: "dm", role: "District Manager", isSuperAdmin: false }), null, "a district manager never opens it");
  assert.equal(sharedPlansAccess({ writerKind: null, role: "Medical Rep", isSuperAdmin: false }), null, "a rep never sees any of it");

  // ── 2. Who a half-day is with ──────────────────────────────────────────────────────────────────
  assert.equal(isWithAPersonKind("with_rep"), true);
  assert.equal(isWithAPersonKind("with_dm"), true);
  assert.equal(isWithAPersonKind("with_area"), true);
  assert.equal(isWithAPersonKind("admin"), false);
  assert.equal(isWithAPersonKind("single_visit"), false);
  assert.equal(isWithAPersonKind("with_senior"), false);
  assert.deepEqual(halfDayPeopleSeats({ kind: "with_rep", repSeatId: "REP-1", scopeDmSeatId: "DM-1", areaSeatIds: ["A-1"] }), ["REP-1"], "With a rep is the rep alone");
  assert.deepEqual(halfDayPeopleSeats({ kind: "with_dm", repSeatId: null, scopeDmSeatId: "DM-1", areaSeatIds: ["A-1", "A-2", "A-1"] }), ["DM-1", "A-1", "A-2"]);
  assert.deepEqual(halfDayPeopleSeats({ kind: "with_area", repSeatId: null, scopeDmSeatId: null, areaSeatIds: ["A-3"] }), ["A-3"]);
  assert.deepEqual(halfDayPeopleSeats({ kind: "admin", repSeatId: "REP-1", scopeDmSeatId: "DM-1", areaSeatIds: ["A-1"] }), [], "Admin is with nobody of the field");

  // ── 3. The same day, the same person ───────────────────────────────────────────────────────────
  const overlaps = sameDaySamePerson([
    half({ slotId: "s1", managerHrId: "A-12", kind: "with_rep", repSeatId: "REP-1" }),
    half({ slotId: "s2", managerHrId: "B-155", half: "PM", kind: "with_area", areaSeatIds: ["REP-1"] }),
    half({ slotId: "s3", managerHrId: "A-12", half: "PM", kind: "with_rep", repSeatId: "REP-1" }),
    half({ slotId: "s4", managerHrId: "B-122", date: "2026-12-20", kind: "with_rep", repSeatId: "REP-1" }),
    half({ slotId: "s5", managerHrId: "AI-0037", kind: "with_rep", repSeatId: "REP-9" }),
    half({ slotId: "s6", managerHrId: "OF-0006", kind: "admin", repSeatId: "REP-1" }),
  ]);
  assert.deepEqual(
    overlaps.get("s1")?.map((entry) => entry.slotId),
    ["s2"],
    "the other half of the same DATE counts ('the same day'); his own other half, another date, another rep and Admin never do",
  );
  assert.deepEqual(overlaps.get("s2")?.map((entry) => entry.slotId), ["s1", "s3"]);
  assert.equal(overlaps.has("s4"), false);
  assert.equal(overlaps.has("s5"), false);
  assert.equal(overlaps.has("s6"), false);
  assert.equal(
    sameDaySamePerson([half({ slotId: "x1", managerHrId: "a-12", repSeatId: "REP-1" }), half({ slotId: "x2", managerHrId: "A-12", repSeatId: "REP-1" })]).size,
    0,
    "one manager's halves never meet each other, however his HR ID is spelled",
  );

  // Preview of PR 1090 (2026-12-13): Salma Labib's morning read "Same person that day: Ali Mohamed" twice, once per
  // half of his — one line per manager and plan, naming both halves.
  assert.deepEqual(
    overlapLines([
      { name: "Ali Mohamed", half: "AM", text: "With Osama Mohamed (district manager) · Assuit 2" },
      { name: "Ali Mohamed", half: "PM", text: "With Osama Mohamed (district manager) · Assuit 2" },
      { name: "Hany Saad", half: "PM", text: "With Yara Youssef · Dakahlia 3" },
    ]),
    [
      { name: "Ali Mohamed", halves: "AM and PM", text: "With Osama Mohamed (district manager) · Assuit 2" },
      { name: "Hany Saad", halves: "PM", text: "With Yara Youssef · Dakahlia 3" },
    ],
    "one manager's two halves with the same person are ONE line naming both, never the same line twice",
  );

  // ── 4. The sales manager's plan comes first ─────────────────────────────────────────────────────
  assert.equal(conflictPriority("nsm", "pm"), "sender");
  assert.equal(conflictPriority("tm", "rsm"), "recipient");
  assert.equal(conflictPriority("nsm", "rsm"), null, "two sales managers: neither comes first");
  assert.equal(conflictPriority("pm", "tm"), null);
  assert.deepEqual(conflictAnswerChoices("pm", "nsm"), ["i_change", "together"], "a product manager cannot keep his plan against a sales manager's request");
  assert.deepEqual(conflictAnswerChoices("tm", "rsm"), ["i_change", "together"]);
  assert.deepEqual(conflictAnswerChoices("nsm", "pm"), ["i_change", "together", "mine_stays"], "the sales manager may keep his");
  assert.deepEqual(conflictAnswerChoices("nsm", "nsm"), ["i_change", "together", "mine_stays"]);
  assert.match(conflictPriorityLine("nsm", "pm") ?? "", /sales manager's plan comes first/);
  assert.equal(conflictPriorityLine("pm", "tm"), null);
  assert.equal(isConflictAnswer("mine_stays"), true);
  assert.equal(isConflictAnswer("refuse"), false);
  assert.deepEqual(Object.keys(CONFLICT_ANSWER_LABEL).sort(), ["i_change", "mine_stays", "together"]);

  // ── 5. Words ───────────────────────────────────────────────────────────────────────────────────
  assert.equal(halfWords("AM"), "morning");
  assert.equal(halfWords("PM"), "afternoon");
  assert.equal(sharedDayHeading("2026-12-19"), "Saturday 19 Dec", "built from digits, the same bytes on the server and in the browser");
  assert.equal(sharedDayHeading("not-a-day"), "not-a-day");

  // ── 6. Source pins ─────────────────────────────────────────────────────────────────────────────
  const service = source("src/lib/phoenix-crm/server/manager-plan-sharing.ts");
  assert.doesNotMatch(service.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ""), /phoenix_crm_manager_visits/, "the view never reads or writes a visit");
  assert.match(service, /plan\.status === "approved" \|\| personKey\(plan\.managerHrId\) === me/, "others are shown only once approved; his own week in any state");
  assert.match(service, /if \(access !== "planner" \|\| !kind \|\| !isSharedPlannerKind\(kind\)\)/, "only a planner of the circle sends a request");
  assert.match(service, /plan\.status !== "approved"/, "a request is only about an approved week");
  assert.match(service, /conflictAnswerChoices\(row\.toKind, row\.fromKind\)\.includes\(raw\.answer\)/, "the server refuses \"My plan stays\" against a sales manager");
  assert.doesNotMatch(service, /sendEmail|resend|@\/emails\//i, "never email from Phoenix CRM");

  const page = source("app/employee-portals/plans/managers/page.tsx");
  assert.match(page, /!mayOpenSharedPlans\(viewer\)\) redirect/, "the page shuts its door on anyone outside the circle");
  assert.equal(MANAGER_SHARED_PLANS_PATH, "/employee-portals/plans/managers");

  const board = source("src/components/phoenix-crm/manager-plan-board.tsx");
  assert.match(board, /view\.writer && isSharedPlannerKind\(view\.writer\.kind\) \?/, "the week step offers the button to the circle's planners only — never a district manager");
  const calendar = source("app/employee-portals/plans/calendar/page.tsx");
  assert.match(calendar, /mayOpenSharedPlans/, "the Planning Calendar shows the button to the circle only");

  const screen = source("src/components/phoenix-crm/manager-shared-plans.tsx");
  assert.match(screen, /text-sky-800/, "the same person, the same day is a sky line");
  assert.doesNotMatch(screen, /rose-|red-|amber-|AlertTriangle|rounded/, "never a warning colour, never a round corner");

  const migration = source("supabase/migrations/20261213160611_phoenix_crm_manager_plan_conflicts.sql");
  assert.match(migration, /enable row level security/i);
  assert.match(migration, /revoke all on (table )?public\.phoenix_crm_manager_plan_conflicts from anon, authenticated/i);
}
