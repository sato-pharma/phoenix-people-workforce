import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";

import type { AccessContext } from "../src/lib/auth/permissions.ts";
import { getEmployeePlansWorkspace, loadOwnPlanHistory } from "../src/lib/weekly-planning/service.ts";
import { stripComments } from "./support/comment-strip.ts";
import { withPostgrestStandIn, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";

// 25 Dec 2026, "Fix the Plan history". The read-only history waited for the whole closed plan form: the company's newest
// 250 plans, the form's pickers, and a score per plan built from every visit of every rep he had planned with. It shows
// none of them. These run the REAL loaders on the shared stand-in: his history must be the very plans the form held for him.

const PLANS = "employee_plan_headers";
const ME = "T-1";
const MANAGER = "T-2";
const COLLEAGUE = "T-3";

const employee = (n: number, extra: Row = {}): Row => ({
  base_salary: 6000, department_id: 1, employment_status: "active", full_name: `Test Person ${n}`, hr_id: `T-${n}`, id: n,
  job_title: "District Manager", last_working_date: null, manager_hr_id: n === 1 ? MANAGER : null, nickname: null, ...extra,
});

const plan = (id: string, hrId: string, week: string, createdAt: string, extra: Row = {}): Row => ({
  created_at: createdAt, employee_hr_id: hrId, employee_job_title: "District Manager", employee_name: "Name On The Form",
  final_approved_at: null, id, manager_hr_id: MANAGER, manager_name: "Manager On The Form", off_window_flagged: false,
  parent_plan_id: null, period_end_date: week, period_key: week, period_start_date: week, plan_kind: "weekly", revision: 1,
  status: "final_approved", submitted_at: createdAt, updated_at: createdAt,
  employee_plan_decisions: [
    { action: "approve", actor_hr_id: "t-2", actor_role: "Manager", comment: "Good week", created_at: createdAt, from_status: "submitted", id: `${id}-d`, to_status: "manager_approved" },
  ],
  employee_plan_hr_acknowledgements: [],
  employee_plan_items: [
    {
      activity_date: week, activity_title: "", activity_type: "Double Visit", area: "Giza", attendees: null, double_visit_medical_rep_hr_id: COLLEAGUE,
      double_visit_medical_rep_name: "Test Person 3", employee_plan_item_return_notes: [], employee_plan_visit_details: [], end_time: null, id: `${id}-i`,
      location_text: null, notes: null, objective: null, plan_id: id, sort_order: 0, start_time: null,
    },
  ],
  ...extra,
});

function database(): StandIn {
  return {
    tables: {
      departments: [{ id: 1, name: "Sales" }],
      employees: [employee(1), employee(2, { nickname: "Known Manager" }), employee(3)],
      // One of his is kept in small letters: an old spelling is still his. The others belong to his manager and a colleague.
      [PLANS]: [
        plan("mine-new", ME, "2026-10-18", "2026-10-10T08:00:00+00:00"),
        plan("theirs", COLLEAGUE, "2026-10-18", "2026-10-09T08:00:00+00:00"),
        plan("mine-old", "t-1", "2026-10-11", "2026-10-03T08:00:00+00:00", { status: "draft" }),
        plan("the-managers", MANAGER, "2026-10-11", "2026-10-02T08:00:00+00:00"),
      ],
    },
  };
}

const access = (hrId: string | null): AccessContext =>
  ({ hrId, loginId: hrId ?? "login-only", role: "District Manager", scope: "team", source: "session" }) as AccessContext;
const readsOf = (seen: Seen[], table: string) => seen.filter((entry) => entry.kind === "read" && entry.table === table);

async function hisHistoryIsHisPlansAndNobodyElses(): Promise<void> {
  await withPostgrestStandIn(database(), async (seen) => {
    const history = await loadOwnPlanHistory(access(ME));
    assert.deepEqual(history?.map((entry) => entry.id), ["mine-new", "mine-old"], "his own plans, newest first, whatever case his id was kept in");
    assert.equal(history?.[0].decisions[0].actorName, "Known Manager", "a decision is signed by the person's name");
    assert.equal(history?.[0].managerDisplayName, "Known Manager", "and so is the manager");
    assert.equal(history?.[0].items.length, 1, "with every day he planned");

    const plans = readsOf(seen, PLANS);
    assert.equal(plans.length, 1, "one read of the plans");
    assert.match(plans[0].params.get("employee_hr_id") ?? "", /^in\./, "and only his are asked for");
    const others = [...new Set(seen.filter((entry) => /visit|seat|line_area|app_auth_users/.test(`${entry.table ?? ""}${entry.rpc ?? ""}`)).map((entry) => entry.table ?? entry.rpc))];
    assert.deepEqual(others, [], "no visit, seat or picker is read for a page that shows none");
  });
}

async function itIsWhatTheFormHeldForHim(): Promise<void> {
  await withPostgrestStandIn(database(), async () => {
    const [history, workspace] = [await loadOwnPlanHistory(access(ME)), await getEmployeePlansWorkspace(access(ME))];
    assert.equal(workspace.plansInPhoenixCrm, true, "this form is history for him");
    const own = workspace.plans.filter((entry) => entry.employeeHrId.toUpperCase() === ME).map((entry) => {
      const { adherence, ...shown } = entry;
      void adherence;
      return shown;
    });
    assert.ok(own.length > 0, "the form holds his plans");
    assert.deepEqual(history, own, "the same plans to the last word, without the score the page never shows");
  });
}

async function whoIsNotAHistoryReader(): Promise<void> {
  await withPostgrestStandIn(database(), async () => {
    assert.equal(await loadOwnPlanHistory(access("T-9")), null, "a login outside the directory keeps the form it had");
    assert.equal(await loadOwnPlanHistory(access(null)), null, "and so does one with no employee behind it");
    assert.deepEqual((await loadOwnPlanHistory(access(COLLEAGUE)))?.map((entry) => entry.id), ["theirs"]);
  });
  await withPostgrestStandIn({ ...database(), failReads: { [PLANS]: { body: { code: "57014", message: "canceling statement due to statement timeout" }, status: 500 } } }, async () => {
    await assert.rejects(loadOwnPlanHistory(access(ME)), "a read that failed is an error, never “You did not file any plan”");
  });
}

function onlyAnotherPersonsPlanWaitsForTheForm(): void {
  const page = stripComments(readFileSync(new URL("../app/employee-portals/plans/page.tsx", import.meta.url), "utf8")).replaceAll("\r\n", "\n");
  const history = page.indexOf("await loadOwnPlanHistory(access)");
  const answered = page.indexOf("return <OwnPlanHistory openPlanId={selectedPlanId ?? null} plans={ownPlans} />");
  const form = page.indexOf("await getEmployeePlansWorkspace(access)");
  assert.ok(history > 0 && history < answered && answered < form, "RED the history page answers before the slow plan form is asked for");
  assert.match(page, /if \(ownPlans && \(!selectedPlanId \|\| ownPlans\.some\(\(plan\) => plan\.id === selectedPlanId\)\)\) \{/, "his own page, or a link to one of his own plans");
  assert.match(page, /if \(ownPlans && !reviewsSomeoneElse\) \{\s*return <OwnPlanHistory openPlanId=\{null\}/, "a plan he may not see leaves him on his history");
}

export async function runPlansHistoryOwnPlansOnlyTests(): Promise<void> {
  await hisHistoryIsHisPlansAndNobodyElses();
  await itIsWhatTheFormHeldForHim();
  await whoIsNotAHistoryReader();
  onlyAnotherPersonsPlanWaitsForTheForm();
}
