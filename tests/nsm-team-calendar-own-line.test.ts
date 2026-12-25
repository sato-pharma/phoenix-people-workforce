import { strict as assert } from "node:assert";

import { createAccessContext } from "../src/lib/auth/permissions.ts";
import { buildVisitScanPeopleOrFilter, scanVisitsForRangeCreditingPartners } from "../src/lib/crm/reads.ts";
import { getNsmTeamCalendar } from "../src/lib/employee-portal/team-calendar.ts";
import { buildFieldWorkforceCompliancePreviewFromVisitsReport } from "../src/lib/field-workforce-compliance/ireports360-source.ts";
import { withPostgrestStandIn, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";

// 25 Dec 2026, "Fix the calendar". A national sales manager's Team Calendar read every visit in the company, one source
// after another, to draw his own line. It now reads his line's. These run the REAL build on the shared stand-in: the
// asked people's rows must be the very rows the company-wide build holds, however a visit names them.

const VISITS = "crm_visits_unified";
const PHOENIX_VISITS = "phoenix_crm_visits";
const MONTH = { month: 11, todayIso: "2026-12-20", year: 2026 };

const person = (n: number, line: 1 | 2, jobTitle: string, managerHrId: string | null): Row => ({
  crm_id: String(100 + n), department_id: null, employment_status: "active", full_name: `Test Person ${n}`, hire_date: "2024-01-01", hr_id: `T-${n}`,
  id: n, job_title: jobTitle, line_id: line, lines: { name: line === 1 ? "CNS" : "Pedia" }, manager_hr_id: managerHrId, nickname: null,
});

/** Enough reps to put the line above the limit where the work-evidence reader walks the company instead. */
const MORE_REPS = Array.from({ length: 28 }, (_, index) => 11 + index);
const LAST_REP = `T-${MORE_REPS.at(-1)}`;
/** One of the CRM's own list of departed agents, whose visit still counts for the colleague who joined it. */
const DEPARTED_CRM_ID = 832;

let visitNumber = 0;
const visit = (day: string, fields: Row): Row => {
  visitNumber += 1;
  return {
    agent_crm_id: null, agent_hr_id: null, agent_name: null, ampm: "PM", comment: null, contact_crm_id: 9000 + visitNumber, contact_name: `Customer ${visitNumber}`,
    crm_save_date: null, double_crm_id: null, double_hr_id: null, double_name: null, double2_hr_id: null, double2_name: null, exclusion_crm_id: null,
    id: `00000000-0000-4000-8000-${String(visitNumber).padStart(12, "0")}`, raw_payload: null, visit_date: `2026-11-${day}`, visit_type: 0, ...fields,
  };
};

function database(): StandIn {
  return {
    tables: {
      employees: [
        person(1, 1, "National Sales Manager", null), person(2, 1, "District Sales Manager", "T-1"),
        person(3, 1, "Medical Representative", "T-2"), person(4, 1, "Medical Representative", "T-2"),
        ...MORE_REPS.map((n) => person(n, 1, "Medical Representative", "T-2")),
        person(5, 2, "Medical Representative", null), person(6, 2, "District Sales Manager", null),
      ],
      lines: [{ id: 1, name: "CNS" }, { id: 2, name: "Pedia" }],
      [VISITS]: [
        visit("02", { agent_hr_id: "T-3" }),
        visit("03", { agent_hr_id: "t-3", double_hr_id: "T-2" }),
        // Another line's rep, joined by this line's manager in the second place.
        visit("04", { agent_hr_id: "T-5", double_hr_id: "T-6", double2_hr_id: "T-2" }),
        // An old-CRM visit that names its rep, and one its partner, by CRM id alone.
        visit("05", { agent_crm_id: 104, agent_name: "Test Person 4", raw_payload: {} }),
        visit("08", { agent_crm_id: 105, double_crm_id: 102, raw_payload: {} }),
        visit("12", { agent_crm_id: DEPARTED_CRM_ID, double_crm_id: 103, double_hr_id: "T-3", double_name: "Test Person 3", exclusion_crm_id: DEPARTED_CRM_ID, raw_payload: {} }),
        // The other line's own work.
        visit("09", { agent_hr_id: "T-5" }), visit("10", { agent_hr_id: "T-6" }), visit("11", { agent_crm_id: 105, raw_payload: {} }),
      ],
      // Work only Phoenix CRM's own table holds: a worked day, never "no activity".
      [PHOENIX_VISITS]: [[LAST_REP, "16"], ["T-5", "17"]].map(([rep, day], index) => ({
        asked: [], companions: [], id: `10000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`, imported_from_ireports360_at: null, is_test: false,
        manager_hr_id: null, product_manager_hr_id: null, rep_hr_id: rep, senior_hr_id: null, visit_date: `2026-11-${day}`,
      })),
    },
  };
}

const LINE = ["T-1", "T-2", "T-3", "T-4", ...MORE_REPS.map((n) => `T-${n}`)].sort();
const readsOf = (seen: Seen[], table: string) => seen.filter((entry) => entry.table === table && entry.kind === "read" && entry.method === "GET");
const visitReads = (seen: Seen[]) => readsOf(seen, VISITS);
const named = (entry: Seen) => entry.params.getAll("or").some((value) => value.includes("agent_hr_id.in."));
type Preview = Awaited<ReturnType<typeof buildFieldWorkforceCompliancePreviewFromVisitsReport>>;
/** A row without its place in the list it was built from, which no screen reads. */
const rowsOf = (preview: Preview, hrIds: readonly string[]) =>
  preview.employees.filter((row) => hrIds.includes(row.hrId)).map((row) => ({ ...row, sourceRowNumber: 0 })).sort((a, b) => a.hrId.localeCompare(b.hrId));
const statusOn = (preview: Preview, hrId: string, day: string) => preview.employees.find((row) => row.hrId === hrId)?.timeline.find((cell) => cell.dateIso === `2026-11-${day}`)?.status;

async function aLinesRowsAreTheCompanysOwn(): Promise<void> {
  await withPostgrestStandIn(database(), async (seen) => {
    const company = await buildFieldWorkforceCompliancePreviewFromVisitsReport(MONTH);
    assert.equal(company.employees.length, LINE.length + 2, "with no people named, everyone is built, as the deductions need");
    assert.ok(visitReads(seen).length > 0 && !visitReads(seen).some(named), "and the whole company is read");

    seen.length = 0;
    const line = await buildFieldWorkforceCompliancePreviewFromVisitsReport({ ...MONTH, hrIds: LINE.map((hrId) => hrId.toLowerCase()) });
    assert.deepEqual(line.employees.map((row) => row.hrId).sort(), LINE, "the asked people and nobody else");
    assert.deepEqual(rowsOf(line, LINE), rowsOf(company, LINE), "each row is the company build's own row");
    assert.ok(visitReads(seen).length > 0 && visitReads(seen).every(named), "every visit read names the line's people");
    const evidence = readsOf(seen, PHOENIX_VISITS);
    assert.ok(evidence.length > 0 && evidence.every((entry) => entry.params.has("or") || entry.params.has("asked.hr_id")), "and so does Phoenix CRM's own record, for a line above its limit");

    // Each way a visit can name somebody really is on the calendar, so the comparison above is not of empty rows.
    for (const [hrId, day, why] of [["T-3", "02", "his own visit"], ["T-3", "03", "his id in small letters"], ["T-2", "03", "a partner"], ["T-2", "04", "a second partner on another line's visit"], ["T-4", "05", "an old visit by CRM id alone"], ["T-2", "08", "an old partner by CRM id alone"], ["T-3", "12", "a partner on a departed rep's visit"]]) {
      assert.equal(statusOn(line, hrId, day), "VISITS", why);
    }
    assert.equal(statusOn(line, LAST_REP, "16"), "CP", "a day only Phoenix CRM proves");
    assert.equal(statusOn(line, LAST_REP, "17"), "N", "and nobody else's");
  });
}

async function nobodyIsNeverTheCompany(): Promise<void> {
  assert.equal(buildVisitScanPeopleOrFilter({ crmIds: [7], hrIds: [] }), null, "a list that names nobody asks for nothing");
  await withPostgrestStandIn(database(), async (seen) => {
    const rows = await scanVisitsForRangeCreditingPartners({ columns: "agent_hr_id", dateFrom: "2026-11-01", dateTo: "2026-11-30", people: { crmIds: [], hrIds: [] } });
    assert.deepEqual([rows, visitReads(seen)], [[], []], "nobody's visits are none, never everyone's");
  });
  const filter = buildVisitScanPeopleOrFilter({ crmIds: [7], hrIds: ["T-1"] }) ?? "";
  assert.ok(filter.includes("and(raw_payload.not.is.null,or(agent_crm_id.in.(7),double_crm_id.in.(7)))"), "a CRM id is asked of the old rows alone");
}

async function theCalendarAsksForItsLine(): Promise<void> {
  await withPostgrestStandIn(database(), async (seen) => {
    const access = createAccessContext({ hrId: "T-1", loginId: "T-1", role: "National Sales Manager", source: "session" });
    const calendar = await getNsmTeamCalendar(access, { month: 11, year: 2026 });
    assert.equal(calendar?.status, "ok");
    assert.deepEqual(calendar?.groups.flatMap((group) => group.members.map((row) => row.hrId)).sort(), LINE.filter((hrId) => hrId !== "T-1"), "his line, without himself");
    assert.ok(visitReads(seen).length > 0 && visitReads(seen).every(named), "read for his line alone");
  });
}

export async function runNsmTeamCalendarOwnLineTests(): Promise<void> {
  await aLinesRowsAreTheCompanysOwn();
  await nobodyIsNeverTheCompany();
  await theCalendarAsksForItsLine();
}
