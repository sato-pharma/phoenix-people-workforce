import { strict as assert } from "node:assert";

import { getCrmActivityDayMaps } from "../src/lib/attendance/crm-day-maps.ts";
import { loadPhoenixWorkEvidenceDays, NAMED_PEOPLE_READ_LIMIT } from "../src/lib/crm/phoenix-work-evidence.ts";
import { loadPhoenixWorkEvidencePrivateCalendarItems } from "../src/lib/private-calendar/phoenix-work-evidence-items.ts";
import { withPostgrestStandIn, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";

// 25 Dec 2026, "Fix the calendar". One person's private calendar walked every visit the whole company made that month
// (14,027, a thousand at a time) and did it twice an open. The evidence read now takes the people it is asked
// about and reads only the visits that name them. These run the REAL reader against the shared stand-in: the same
// days must come back as the company-wide read gives, whichever place on the visit a person is named in.

const WINDOW = { end: "2026-12-31", start: "2026-12-01" };
const VISITS = "phoenix_crm_visits";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function visit(n: number, day: string, people: Partial<Record<"rep" | "manager" | "senior" | "product", string>>, companions: string[] = []): Row {
  const named = companions.map((hr_id) => ({ hr_id }));
  return {
    // `asked` is the same link as `companions` under the narrow read's own name.
    asked: named,
    companions: named,
    id: id(n),
    imported_from_ireports360_at: null,
    is_test: false,
    manager_hr_id: people.manager ?? null,
    product_manager_hr_id: people.product ?? null,
    rep_hr_id: people.rep ?? null,
    senior_hr_id: people.senior ?? null,
    visit_date: day,
  };
}

function database(): StandIn {
  return {
    tables: {
      phoenix_crm_day_activities: [
        { activity_date: "2026-12-03", activity_type: "training", id: id(501), is_test: false, rep_hr_id: "T-0001" },
        { activity_date: "2026-12-03", activity_type: "training", id: id(502), is_test: false, rep_hr_id: "T-0009" },
      ],
      phoenix_crm_day_starts: [
        { id: id(601), is_test: false, rep_hr_id: "T-0001", started_on: "2026-12-04" },
        { id: id(602), is_test: false, rep_hr_id: "T-0009", started_on: "2026-12-04" },
      ],
      phoenix_crm_manager_visits: [
        { companions: [{ hr_id: "T-0006" }], id: id(701), is_test: false, manager_hr_id: "T-0002", visit_date: "2026-12-07" },
      ],
      [VISITS]: [
        visit(1, "2026-12-01", { manager: "T-0002", product: "T-0004", rep: "T-0001", senior: "T-0003" }, ["T-0002", "T-0005"]),
        visit(2, "2026-12-01", { rep: "T-0001" }),
        visit(3, "2026-12-02", { manager: "T-0002", rep: "T-0009" }, ["T-0002"]),
        // Stored in small letters: an old spelling is still his.
        visit(4, "2026-12-05", { rep: "t-0001" }),
        // Somebody else's day.
        visit(5, "2026-12-06", { rep: "T-0009" }),
        { ...visit(6, "2026-12-06", { rep: "T-0001" }), is_test: true },
        { ...visit(7, "2026-12-06", { rep: "T-0001" }), imported_from_ireports360_at: "2026-10-29T00:00:00Z" },
      ],
    },
  };
}

const visitReads = (seen: Seen[]) => seen.filter((entry) => entry.table === VISITS && entry.kind === "read");
const narrow = (entry: Seen) => entry.params.has("or") || entry.params.has("asked.hr_id");

async function everyPlaceOnAVisitGivesTheSameDays(): Promise<void> {
  await withPostgrestStandIn(database(), async (seen) => {
    const company = await loadPhoenixWorkEvidenceDays(WINDOW);
    assert.equal(visitReads(seen).some(narrow), false, "no names given: the company-wide walk, as every deduction reader has it");
    for (const [hrId, place] of [
      ["T-0001", "the rep"],
      ["T-0002", "the manager"],
      ["T-0003", "the senior manager"],
      ["T-0004", "the product manager"],
      ["T-0005", "a companion named nowhere else"],
      ["T-0006", "someone beside a manager on the manager's own visit"],
    ]) {
      const expected = company.filter((day) => day.hrId.toUpperCase() === hrId);
      assert.ok(expected.length > 0, `the fixture gives ${place} a day`);
      const before = seen.length;
      const found = await loadPhoenixWorkEvidenceDays({ ...WINDOW, hrIds: [hrId.toLowerCase()] });
      assert.deepEqual(found, expected, `${place} keeps every day the company-wide read gives him, and nobody else's comes back`);
      const reads = seen.slice(before);
      assert.ok(visitReads(reads).length > 0 && visitReads(reads).every(narrow), "every visit read asks for him by name");
      for (const table of ["phoenix_crm_day_activities", "phoenix_crm_day_starts"]) {
        const own = reads.filter((entry) => entry.table === table);
        assert.ok(own.length > 0 && own.every((entry) => entry.params.has("rep_hr_id")), `${table} is asked for him by name`);
      }
    }
    // Named twice on one visit, in the manager's column and as a companion: one visit, not two.
    const [first] = await loadPhoenixWorkEvidenceDays({ ...WINDOW, hrIds: ["T-0002"] });
    assert.deepEqual([first.date, first.visits], ["2026-12-01", 1], "a visit both reads return counts once");
  });
}

async function aLongMonthIsPagedAndAFailureThrows(): Promise<void> {
  const world = database();
  world.tables[VISITS] = [
    ...Array.from({ length: 1_200 }, (_, index) => visit(index + 1, "2026-12-10", { rep: "T-0001" })),
    ...Array.from({ length: 1_100 }, (_, index) => visit(index + 2_001, "2026-12-11", { rep: "T-0009" }, ["T-0001"])),
  ];
  await withPostgrestStandIn(world, async () => {
    const days = await loadPhoenixWorkEvidenceDays({ ...WINDOW, hrIds: ["T-0001"] });
    const visits = days.filter((day) => day.visits > 0).map((day) => [day.date, day.visits]);
    assert.deepEqual(visits, [["2026-12-10", 1_200], ["2026-12-11", 1_100]], "both reads walk past the first 1,000 rows");
  });

  for (const key of ["or", "asked.hr_id"]) {
    await withPostgrestStandIn(
      { ...database(), failReads: { [VISITS]: (entry) => (entry.params.has(key) ? { body: { code: "57014", message: "timed out" }, status: 500 } : null) } },
      async () => {
        await assert.rejects(
          loadPhoenixWorkEvidenceDays({ ...WINDOW, hrIds: ["T-0001"] }),
          /would be charged a deduction/,
          `a failed read (${key}) throws: a short list charges a day that was worked`,
        );
      },
    );
  }
}

async function manyPeopleWalkTheCompanyAndNobodyReadsNothing(): Promise<void> {
  await withPostgrestStandIn(database(), async (seen) => {
    const many = ["T-0001", ...Array.from({ length: NAMED_PEOPLE_READ_LIMIT }, (_, index) => `Z-${index}`)];
    const days = await loadPhoenixWorkEvidenceDays({ ...WINDOW, hrIds: many });
    assert.equal(visitReads(seen).some(narrow), false, "above the limit the company's walk is the cheaper read");
    assert.deepEqual([...new Set(days.map((day) => day.hrId.toUpperCase()))], ["T-0001"], "and still only the asked people come back");

    const before = seen.length;
    assert.deepEqual(await loadPhoenixWorkEvidenceDays({ ...WINDOW, hrIds: ["", "  "] }), [], "no readable name, no days");
    assert.equal(seen.length, before, "and nothing is read, never the whole company");
  });
}

/** The two readers behind one person's calendar: the calendar's own entry, and the attendance report's day map. */
async function aPersonsCalendarNeverWalksTheCompany(): Promise<void> {
  await withPostgrestStandIn(database(), async (seen) => {
    const { items, ready } = await loadPhoenixWorkEvidencePrivateCalendarItems(["T-0005"], WINDOW.start, WINDOW.end);
    assert.equal(ready, true, "the calendar's read succeeded");
    assert.deepEqual(items.map((item) => item.startDate), ["2026-12-01"], "a companion's day is on his calendar");
    assert.ok(visitReads(seen).length > 0 && visitReads(seen).every(narrow), "read for him alone");

    const before = seen.length;
    const maps = await getCrmActivityDayMaps({ dateFromIso: WINDOW.start, dateToIso: WINDOW.end, employeeHrIds: ["T-0003"] });
    assert.deepEqual([...(maps.fieldVisitMap.get("T-0003") ?? [])], ["2026-12-01"], "a senior manager's day still cancels a fingerprint flag");
    const reads = visitReads(seen.slice(before));
    assert.ok(reads.length > 0 && reads.every(narrow), "read for him alone");
  });
}

export async function runPhoenixWorkEvidenceNamedPeopleTests(): Promise<void> {
  await everyPlaceOnAVisitGivesTheSameDays();
  await aLongMonthIsPagedAndAFailureThrows();
  await manyPeopleWalkTheCompanyAndNobodyReadsNothing();
  await aPersonsCalendarNeverWalksTheCompany();
}
