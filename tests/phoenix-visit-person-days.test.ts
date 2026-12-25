import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";

import { dayMapWeeks, fetchDayMapVisits, type DayMapVisitReaders } from "../src/lib/attendance/crm-day-maps.ts";
import { loadPhoenixWorkEvidenceDays, NAMED_PEOPLE_READ_LIMIT } from "../src/lib/crm/phoenix-work-evidence.ts";
import { withPostgrestStandIn, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";

// 25 Dec 2026, "Fix Field Absence". A sales line is more people than a read can name, so its Field Absence page walked
// every visit the company made that month, 15 requests one after another, to learn who worked which day. The database
// counts the days now. The same read decides which days are never deducted, so it must give the walk's own answer or throw.

const WINDOW = { end: "2026-12-31", start: "2026-12-01" };
const VISITS = "phoenix_crm_visits";
const RPC = "phx_crm_visit_person_days";

const visit = (n: number, day: string, people: Row, companions: string[] = []): Row => ({
  companions: companions.map((hr_id) => ({ hr_id })), id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  imported_from_ireports360_at: null, is_test: false, manager_hr_id: null, product_manager_hr_id: null, rep_hr_id: null, senior_hr_id: null, visit_date: day, ...people,
});

const TABLES = {
  phoenix_crm_day_activities: [{ activity_date: "2026-12-02", activity_type: "training", id: "a1", is_test: false, rep_hr_id: "T-0001" }],
  phoenix_crm_day_starts: [{ id: "s1", is_test: false, rep_hr_id: "T-0009", started_on: "2026-12-04" }],
  phoenix_crm_manager_visits: [],
  [VISITS]: [
    // T-0002 is on this one twice, in the manager's column and as a companion in small letters: once.
    visit(1, "2026-12-01", { manager_hr_id: "T-0002", rep_hr_id: "T-0001", senior_hr_id: "T-0003" }, ["t-0002", "T-0005"]),
    visit(2, "2026-12-01", { rep_hr_id: "T-0001" }),
    visit(3, "2026-12-02", { product_manager_hr_id: "T-0004", rep_hr_id: "T-0009" }),
  ],
};
/** What the function answers for those three visits. */
const DAYS = [
  ["T-0001", "2026-12-01", 2], ["T-0002", "2026-12-01", 1], ["T-0003", "2026-12-01", 1], ["T-0005", "2026-12-01", 1],
  ["T-0004", "2026-12-02", 1], ["T-0009", "2026-12-02", 1],
];
const answering = (rpc?: StandIn["rpc"]): StandIn => ({ rpc, tables: TABLES });
const walks = (seen: Seen[]) => seen.filter((entry) => entry.table === VISITS);
const counts = (seen: Seen[]) => seen.filter((entry) => entry.rpc === RPC);
const manyPeople = ["T-0002", ...Array.from({ length: NAMED_PEOPLE_READ_LIMIT }, (_, n) => `Z-${n}`)];

async function theCountGivesTheWalksOwnDays(): Promise<void> {
  let walked: unknown;
  await withPostgrestStandIn(answering(), async (seen) => {
    walked = await loadPhoenixWorkEvidenceDays(WINDOW);
    assert.ok(walks(seen).length > 0, "RED a database without the function walks the pages, never answers short");
  });
  await withPostgrestStandIn(answering({ [RPC]: () => DAYS }), async (seen) => {
    assert.deepEqual(await loadPhoenixWorkEvidenceDays(WINDOW), walked, "RED the counted days are the walked days");
    assert.deepEqual([walks(seen).length, counts(seen).length], [0, 1], "RED in one request, and no visit is walked");
    assert.deepEqual(counts(seen)[0].body, { p_from: WINDOW.start, p_to: WINDOW.end });

    const line = await loadPhoenixWorkEvidenceDays({ ...WINDOW, hrIds: manyPeople });
    assert.deepEqual(line.map((day) => [day.hrId, day.date, day.visits]), [["T-0002", "2026-12-01", 1]], "a whole line gets its own people's days and nobody else's");
    assert.deepEqual([walks(seen).length, counts(seen).length], [0, 2]);

    await loadPhoenixWorkEvidenceDays({ ...WINDOW, hrIds: ["T-0002"] });
    assert.equal(counts(seen).length, 2, "one person is still asked for by name");
  });
}

async function aBrokenAnswerThrows(): Promise<void> {
  for (const [why, answer] of [
    ["the database timed out", { body: { code: "57014", message: "canceling statement due to statement timeout" }, status: 500 }],
    ["the answer is not a list", { days: [] }],
    ["a day has no person", [["", "2026-12-01", 1]]],
    ["a day has no date", [["T-0001", null, 1]]],
    ["a day has no count", [["T-0001", "2026-12-01", null]]],
  ] as const) {
    await withPostgrestStandIn(answering({ [RPC]: () => answer }), async (seen) => {
      await assert.rejects(loadPhoenixWorkEvidenceDays(WINDOW), /would be charged a deduction/, `RED ${why}: a short list charges a day that was worked`);
      assert.equal(walks(seen).length, 0);
    });
  }
}

async function aLinesNamedReadGoesWeekByWeek(): Promise<void> {
  assert.deepEqual(dayMapWeeks("2026-12-01", "2026-12-25"), [["2026-12-01", "2026-12-07"], ["2026-12-08", "2026-12-14"], ["2026-12-15", "2026-12-21"], ["2026-12-22", "2026-12-25"]], "RED every day once, none twice");
  assert.deepEqual(dayMapWeeks("2026-10-28", "2026-11-03"), [["2026-10-28", "2026-11-03"]]);
  assert.deepEqual(dayMapWeeks("2026-12-14", "2026-12-14"), [["2026-12-14", "2026-12-14"]]);

  type Rows = Awaited<ReturnType<DayMapVisitReaders["asAgent"]>>;
  const rows = Array.from({ length: 25 }, (_, n) => ({ id: String(99 - n), visit_date: `2026-12-${String(n + 1).padStart(2, "0")}` })) as unknown as Rows;
  const asked: string[] = [];
  const between = (role: string) => async (from: string, to: string) => {
    asked.push(`${role} ${from} ${to}`);
    // One visit names a wanted person only as the second on it.
    return rows.filter((row) => (row.id !== "90" || role === "double") && String(row.visit_date) >= from && String(row.visit_date) <= to);
  };
  const readers: DayMapVisitReaders = { asAgent: between("agent"), asDouble: between("double"), companyWindow: between("company"), ownRowsOfDeparted: async () => [] };
  const people = (count: number) => Array.from({ length: count }, (_, n) => `T-${n}`);
  const few = await fetchDayMapVisits("2026-12-01", "2026-12-25", people(19), readers);
  assert.deepEqual(asked, ["agent 2026-12-01 2026-12-25", "double 2026-12-01 2026-12-25"], "a small team is asked once");
  asked.length = 0;
  const line = await fetchDayMapVisits("2026-12-01", "2026-12-25", people(20), readers);
  assert.equal(asked.length, 8, "RED a line's month is asked in four weeks, for both roles");
  assert.deepEqual(line, few, "RED the same rows in the same order: the day's label is its first row's");
  assert.equal(line.length, 25, "RED the visit he was only the second person on is there");
}

/** The rule lives in two languages: the fold in TypeScript, the count in SQL. */
function theMigrationKeepsTheFoldsRule(): void {
  const sql = readFileSync("supabase/migrations/20261225141757_phx_crm_visit_person_days.sql", "utf8");
  const body = sql.split("as $$")[1].split("$$;")[0];
  assert.match(body, /where not v\.is_test\s+and v\.imported_from_ireports360_at is null\s+and v\.visit_date between p_from and p_to/, "test rows and copied history prove nothing");
  assert.match(body, /\(1, v\.rep_hr_id\), \(2, v\.manager_hr_id\), \(3, v\.senior_hr_id\), \(4, v\.product_manager_hr_id\)/, "all four places on a visit");
  assert.match(body, /join public\.phoenix_crm_visit_companions c on c\.visit_id = v\.id/, "and every companion");
  assert.match(body, /select distinct on \(n\.id, upper\(n\.hr_id\)\)/, "each person once a visit, whatever the case of the letters");
  assert.match(sql, /revoke execute on function public\.phx_crm_visit_person_days\(date, date\) from public, anon, authenticated;/);
}

export async function runPhoenixVisitPersonDaysTests(): Promise<void> {
  await theCountGivesTheWalksOwnDays();
  await aBrokenAnswerThrows();
  await aLinesNamedReadGoesWeekByWeek();
  theMigrationKeepsTheFoldsRule();
}
