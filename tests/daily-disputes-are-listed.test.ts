import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { createAccessContext, type AccessContext, type PhoenixRole } from "../src/lib/auth/permissions.ts";
import { countOpenDeductionsDisputes } from "../src/lib/deductions/comments.ts";
import { listDailyCases } from "../src/lib/dispute-center/daily.ts";
import { loadReleasedLineDisputes } from "../src/lib/dispute-center/row-disputes.ts";
import { dailyDisputeInInbox, disputeWaitsOnReviewer } from "../src/lib/dispute-center/state.ts";
import { stripComments } from "./support/comment-strip.ts";
import { withPostgrestStandIn, type Row } from "./support/postgrest-stand-in.ts";

/**
 * Owner, 2026-12-26: "from daily deduction … He disputed. Why I can't find this dispute?" Three disputes on
 * released daily deductions were open, and he looked on Daily Deductions and on Deduction Disputes. Neither
 * page knew them: a daily dispute keeps its own table and both read the month deductions' threads. The
 * sidebar number and the Needs You board said 0 with three people's days waiting.
 *
 * The REAL loaders run here on the shared stand-in. The employee and the figures are made up.
 */

const access = (hrId: string, role: PhoenixRole): AccessContext => createAccessContext({ hrId, loginId: hrId.toLowerCase(), role, source: "session" });
const ADMIN = access("SA-1", "Super Admin");

const dispute = (id: string, day: string, over: Row = {}): Row => ({
  amount: "900.50",
  category: "no_records_activity",
  claim_text: "Something else: a meeting",
  created_at: `${day}T20:00:00+00:00`,
  created_by_hr_id: "ZZ-7",
  dates: [day],
  days_count: "1.00",
  decided_at: null,
  decided_by_hr_id: null,
  decision_note: null,
  employee_hr_id: "ZZ-7",
  employee_hr_id_compact: "zz7",
  employee_name: "Stand-in Manager",
  id,
  line_id: `line-${id}`,
  publication_id: "pub-1",
  range_end: day,
  range_start: day,
  reason: "No record on this workday",
  status: "open",
  unit: "days",
  updated_at: `${day}T20:00:00+00:00`,
  ...over,
});
const rejected = { decided_at: "2026-12-20T08:00:00+00:00", decided_by_hr_id: "SA-1", status: "rejected" };
const event = (id: string, ref: string, type: string, at: string, details: Row = {}): Row => ({
  actor_hr_id: null, actor_role: null, case_kind: "daily", case_ref: ref, created_at: at, details, event_type: type, id, note: null,
});

const tables = (): Record<string, Row[]> => ({
  daily_deductions_dispute_messages: [
    // The reviewer asked something: the employee owes the next word.
    { author_hr_id: "SA-1", author_is_reviewer: true, body: "Who was there?", created_at: "2026-12-11T08:00:00+00:00", dispute_id: "d-answered", id: "m-1" },
  ],
  daily_deductions_disputes: [
    dispute("d-open", "2026-12-03"),
    dispute("d-answered", "2026-12-10"),
    dispute("d-rejected", "2026-12-11", rejected),
    dispute("d-asked-again", "2026-12-12", rejected),
    dispute("d-accepted", "2026-12-13", { ...rejected, status: "accepted" }),
  ],
  deductions_comments: [{ author_role: "Medical Rep", candidate_id: "k-1", created_at: "2026-12-10T08:00:00+00:00", id: "c-1" }],
  deductions_publication_lines: [{ candidate_id: "k-1", line_status: "active" }],
  dispute_attachments: [],
  dispute_case_events: [
    event("e-1", "d-rejected", "decided", "2026-12-20T08:00:00+00:00", { outcome: "reject" }),
    event("e-2", "d-asked-again", "decided", "2026-12-20T08:00:00+00:00", { outcome: "reject" }),
    event("e-3", "d-asked-again", "reopen_requested", "2026-12-21T08:00:00+00:00"),
    event("e-4", "d-accepted", "decided", "2026-12-20T08:00:00+00:00", { outcome: "accept" }),
  ],
  dispute_refunds: [],
  employees: [],
});

const unreadable = { body: { code: "XX000", message: "stand-in failure" }, status: 400 };

export async function runDailyDisputesAreListedTests(): Promise<void> {
  // 1. THE NUMBER: the open one, the one he asked to reopen, and the month deduction's thread.
  await withPostgrestStandIn({ tables: tables() }, async () => {
    assert.equal(await countOpenDeductionsDisputes(), 3, "RED a dispute on a released daily deduction is not counted");
  });
  await withPostgrestStandIn({ tables: { ...tables(), deductions_comments: [] } }, async () => {
    assert.equal(await countOpenDeductionsDisputes(), 2, "with no month dispute at all the daily ones still count");
  });
  await withPostgrestStandIn({ failReads: { daily_deductions_disputes: unreadable }, tables: tables() }, async () => {
    await assert.rejects(countOpenDeductionsDisputes(), "a number that could not be read is a failure, never a 0");
  });

  // 2. THE INBOX: every one but the accepted, with what it charges, waiting on the same two.
  await withPostgrestStandIn({ tables: tables() }, async () => {
    const cases = await listDailyCases(ADMIN);
    const inbox = cases.filter(dailyDisputeInInbox);
    assert.deepEqual(inbox.map((item) => item.ref).sort(), ["d-answered", "d-asked-again", "d-open", "d-rejected"], "an accepted one is the Accepted view's");
    assert.deepEqual(inbox.filter((item) => disputeWaitsOnReviewer(item.state)).map((item) => item.ref).sort(), ["d-asked-again", "d-open"]);
    const line = cases.find((item) => item.ref === "d-open")?.dailyLine;
    assert.deepEqual([line?.amount, line?.dates, line?.daysCount, line?.daysLabel], [900.5, ["2026-12-03"], 1, "Thu 3 Dec 2026"]);
  });

  // 3. DAILY DEDUCTIONS: the disputed line says so; another day, another type and another person do not.
  await withPostgrestStandIn({ tables: tables() }, async () => {
    const line = (id: string, day: string, over: Partial<{ category: string; employeeHrId: string }> = {}) => ({
      category: "no_records_activity", dates: [day], employeeHrId: "ZZ-7", id, unit: "days" as const, ...over,
    });
    const marks = await loadReleasedLineDisputes([
      line("l-1", "2026-12-03"),
      line("l-2", "2026-12-11"),
      line("l-3", "2026-12-04"),
      line("l-4", "2026-12-03", { category: "crm" }),
      line("l-5", "2026-12-03", { employeeHrId: "ZZ-8" }),
    ]);
    assert.deepEqual([...marks.keys()], ["l-1", "l-2"]);
    assert.deepEqual([marks.get("l-1")?.[0]?.ref, marks.get("l-1")?.[0]?.standing], ["d-open", "open"]);
    assert.equal(marks.get("l-2")?.[0]?.standing, "rejected");
  });

  // 4. THE SCREENS DRAW THEM, AND SAY SO WHEN THEY COULD NOT BE READ.
  const code = (path: string) => stripComments(readFileSync(path, "utf8")).replace(/\r\n/g, "\n");
  const route = code("app/api/admin/deductions/comments/route.ts");
  assert.match(route, /listDailyCases\(access\)\.catch\(\(\) => null\)/, "the inbox's one read carries them; a failure is null, never an empty list");
  assert.ok(route.indexOf("assertDeductionsReadActor(access);") < route.indexOf("listDailyCases(access)"), "after the module's read gate");
  const tab = code("src/components/admin/deductions-disputes-tab.tsx");
  assert.match(tab, /<DailyDisputeCard\b/, "the inbox draws a card for each");
  assert.match(tab, /\{daily === null \? \([\s\S]{0,500}could not be loaded/, "and says when they could not be read");
  const card = code("src/components/admin/deductions-daily-dispute-card.tsx");
  assert.match(card, /<DisputeDecisionPanel dispute=\{dispute\}/, "he decides on the card");
  assert.doesNotMatch(card, /\/decide["`]/, "through the shared panel, never a decision call of its own");
  const daily = code("src/components/admin/daily-deductions-workspace.tsx");
  assert.equal(daily.match(/<LineDisputes disputes=\{line\.disputes\} \/>/g)?.length, 2, "marked on the table row AND on the phone card");
  assert.match(daily, /setDisputesUnavailable\(payload\.disputesUnavailable === true\)/);
  assert.match(daily, /import type \{ DeductionRowDispute \} from "@\/lib\/dispute-center\/row-disputes\.ts";/, "type only: the loader never reaches the browser");
}
