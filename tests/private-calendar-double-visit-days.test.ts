import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { _resetSharedReadCache } from "../src/lib/cache/shared-read.ts";
import {
  buildParticipantOrFilter,
  collapseDuplicateVisitSubmissions,
  DOUBLE_VISIT_SLICE_DAYS,
  expandHrIdFilterValues,
} from "../src/lib/crm/reads.ts";
import type { CrmResolutionRow } from "../src/lib/crm/types.ts";
import {
  crmIdsOverriddenTo,
  DOUBLE_VISIT_DAYS_MAX_LISTED,
  DOUBLE_VISIT_DAYS_MAX_PEOPLE,
  doubleVisitFocusTallies,
  doubleVisitPrivateCalendarItemsFromRows,
  findDoubleVisitCalendarDays,
  liveDoubleVisitRowsFromMirror,
  readListedDayRuns,
  readWindowSharingSettledWeeks,
  recentDoubleVisitDays,
  SETTLED_WEEK_READ_LIMITS,
  settledWeekStretches,
  visitsCountedFor,
  type DoubleVisitDayReaders,
  type MirrorVisitRow,
} from "../src/lib/double-visit-analytics/service.ts";
import type { EmployeeDirectoryRow } from "../src/lib/employees/employee-directory.ts";
import { canonicalHrIdKey, normalizeHrIdForAccess } from "../src/lib/hr-id.ts";

// THE PRIVATE CALENDAR READ THE WHOLE COMPANY'S MONTH OF DOUBLE VISITS FOR ONE REP (2026-10-01,
// "speed up the rep's Private Calendar page"): 2,220 September rows for a rep on 5 of its 24 days,
// 0.7 s of a 0.7 s page. It now finds the days that can reach the calendar first and reads those
// days WHOLE. This suite drives the real attribution and calendar code over a fixture month and
// proves the narrowed calendar equals the whole-month calendar for every person on it: a chain visit
// (NSM → DM → rep), an ambiguous chain left unresolved, a reused CRM account an admin override
// credits to a new rep, a duplicate save, a campaign day, a lowercase hr id, a leaver and a rep with
// no double visit at all. The door itself is DB-backed, so the two requests it makes are emulated
// from the same filter builders the door uses, and the wiring gets a source-shape guard.

const WINDOW = { end: "2026-09-30", start: "2026-09-01" };

function employee(input: Partial<EmployeeDirectoryRow> & { hrId: string }): EmployeeDirectoryRow {
  return {
    areaName: input.areaName ?? null,
    crmId: null,
    departmentName: null,
    displayName: input.displayName ?? input.hrId,
    employmentStatus: "active",
    fullName: input.displayName ?? input.hrId,
    jobTitle: input.jobTitle ?? "Medical Representative",
    lineName: input.lineName ?? null,
    managerHrId: null,
    managerName: null,
    positionTitle: input.positionTitle ?? "Medical Representative",
    regionName: null,
    ...input,
  } as EmployeeDirectoryRow;
}

const EMPLOYEES: EmployeeDirectoryRow[] = [
  employee({ hrId: "B-301", displayName: "Rep One", areaName: "Giza 1", lineName: "Pedia" }),
  employee({ hrId: "B-302", displayName: "Rep Two", areaName: "Giza 2", lineName: "Pedia" }),
  employee({ hrId: "B-303", displayName: "Rep Three", areaName: "Tanta", lineName: "CNS" }),
  employee({ hrId: "B-304", displayName: "Rep Four", areaName: "Alex 1", lineName: "CNS" }),
  employee({ hrId: "B-305", displayName: "Rep Five", areaName: "Mansoura", lineName: "CNS" }),
  employee({ hrId: "B-306", displayName: "Rep Six", areaName: "Giza 3", lineName: "Pedia" }),
  employee({ hrId: "B-399", displayName: "Left Rep", areaName: "Tanta", employmentStatus: "resigned", lineName: "CNS" }),
  employee({ hrId: "B-311", displayName: "DM Giza", jobTitle: "District Manager", positionTitle: "District Manager" }),
  employee({ hrId: "B-312", displayName: "DM Delta", jobTitle: "District Manager", positionTitle: "District Manager" }),
  employee({ hrId: "B-321", displayName: "NSM Pedia", jobTitle: "National Sales Manager", positionTitle: "National Sales Manager" }),
];

// The slot 9001 once belonged to the leaver B-399; the mirror still stamps his hr id on it, and an
// admin override credits it to his replacement B-303.
const RESOLUTIONS: CrmResolutionRow[] = [
  { crmId: 9001, mappedHrId: "B-303", status: "mapped" },
  { crmId: 9002, mappedHrId: null, status: "resigned" },
  { crmId: 9003, mappedHrId: "B-302", status: "pending" },
];

let sequence = 0;
function visit(input: {
  agent: string | null;
  agentCrm?: number | null;
  ampm?: "AM" | "PM";
  contactCrm?: number;
  date: string;
  double: string;
  doubleCrm?: number;
  saved?: string;
  type?: 0 | -8;
}): MirrorVisitRow & { contact_crm_id: number; crm_save_date: string } {
  sequence += 1;
  return {
    agent_crm_id: input.agentCrm ?? 4000 + sequence,
    agent_hr_id: input.agent,
    agent_name: input.agent ? `${input.agent} ( Area / Line )` : "Unmapped ( Somewhere / CNS )",
    ampm: input.ampm ?? "AM",
    contact_crm_id: input.contactCrm ?? 70000 + sequence,
    contact_name: `Dr ${sequence}`,
    crm_save_date: input.saved ?? `${input.date}T10:${String(sequence % 60).padStart(2, "0")}:00+00:00`,
    crm_visit_id: 500000 + sequence,
    customer_name: null,
    double_crm_id: input.doubleCrm ?? 8000 + Number(input.double.replace(/\D/g, "")),
    double_hr_id: input.double,
    double_name: `${input.double} name`,
    // Fixed-width hex in creation order, so the fixture IS the single scan's id order.
    id: `00000000-0000-0000-0000-${sequence.toString(16).padStart(12, "0")}`,
    speciality: sequence % 5 === 0 ? "Pharmacy" : "Pediatrics",
    visit_date: input.date,
    visit_type: input.type ?? 0,
    visit_type_description: input.type === -8 ? "Campaign" : "Regular",
  };
}

const MONTH = [
  // 2 Sep — the NSM rides with the Giza DM, who sees Rep One in the morning and Rep Two after lunch:
  // the NSM's morning row resolves to Rep One and pairs with his row as ONE chain visit.
  visit({ date: "2026-09-02", agent: "B-301", double: "B-311", ampm: "AM" }),
  visit({ date: "2026-09-02", agent: "B-301", double: "B-311", ampm: "AM" }),
  visit({ date: "2026-09-02", agent: "B-302", double: "B-311", ampm: "PM" }),
  visit({ date: "2026-09-02", agent: "B-311", double: "B-321", ampm: "AM" }),
  // 3 Sep — the Giza DM with Rep Two alone.
  visit({ date: "2026-09-03", agent: "B-302", double: "B-311", ampm: "PM" }),
  // 7 Sep — the reused slot: the mirror names the leaver, the override credits Rep Three. The same
  // stop is saved twice (same account, contact, day and type), so the collapse keeps the earlier one.
  visit({ date: "2026-09-07", agent: "B-399", agentCrm: 9001, double: "B-312", contactCrm: 71111, saved: "2026-09-07T09:00:00+00:00" }),
  visit({ date: "2026-09-07", agent: "B-399", agentCrm: 9001, double: "B-312", contactCrm: 71111, saved: "2026-09-07T09:00:30+00:00" }),
  visit({ date: "2026-09-07", agent: "B-305", double: "B-312", ampm: "PM" }),
  // 8 Sep — a campaign day with Rep One.
  visit({ date: "2026-09-08", agent: "B-301", double: "B-311", type: -8 }),
  visit({ date: "2026-09-08", agent: "B-301", double: "B-311", type: -8 }),
  // 10 Sep — Rep Five's row stamped in lowercase; the door's casing variants still find it.
  visit({ date: "2026-09-10", agent: "b-305", double: "B-312", ampm: "PM" }),
  // 15 Sep — the NSM with the Giza DM, who saw TWO reps that morning: ambiguous, never guessed, so the
  // NSM's row stays a visit TO the DM and reaches the DM's own calendar.
  visit({ date: "2026-09-15", agent: "B-301", double: "B-311", ampm: "AM" }),
  visit({ date: "2026-09-15", agent: "B-306", double: "B-311", ampm: "AM" }),
  visit({ date: "2026-09-15", agent: "B-311", double: "B-321", ampm: "AM" }),
  // 21 Sep — a day none of the reps above is on except Rep Six.
  visit({ date: "2026-09-21", agent: "B-306", double: "B-312", ampm: "PM" }),
  // 22 Sep — a visit the CRM submitted with no hr id at all.
  visit({ date: "2026-09-22", agent: null, agentCrm: 4999, double: "B-312", ampm: "AM" }),
  // 28 Sep — the Delta DM with the leaver himself, before the slot moved.
  visit({ date: "2026-09-28", agent: "B-399", agentCrm: 9002, double: "B-312", ampm: "AM" }),
];

/** The door's `getDoubleVisitRows`, over the fixture: the window, the filters, then the collapse. */
function doorRead(table: typeof MONTH, filter: {
  dateFrom: string;
  dateTo: string;
  participantCrmIds?: readonly number[];
  participantHrIds?: readonly string[];
  visitDates?: readonly string[];
}) {
  const hrValues = new Set(expandHrIdFilterValues(filter.participantHrIds ?? []));
  const crmValues = new Set(filter.participantCrmIds ?? []);
  const named = filter.participantCrmIds != null || filter.participantHrIds != null;
  const listed = filter.visitDates ? new Set(filter.visitDates) : null;
  const matched = table.filter((row) => {
    if (row.visit_date < filter.dateFrom || row.visit_date > filter.dateTo) return false;
    if (listed && !listed.has(row.visit_date)) return false;
    if (!named) return true;
    return (
      (row.agent_hr_id != null && hrValues.has(row.agent_hr_id)) ||
      (row.double_hr_id != null && hrValues.has(row.double_hr_id)) ||
      (row.agent_crm_id != null && crmValues.has(row.agent_crm_id)) ||
      (row.double_crm_id != null && crmValues.has(row.double_crm_id))
    );
  });
  return collapseDuplicateVisitSubmissions(matched);
}

function readersOver(table: typeof MONTH, calls: Array<Record<string, unknown>> = []): DoubleVisitDayReaders {
  return {
    days: async (filter) => {
      calls.push(filter);
      return doorRead(table, filter).map((row) => row.visit_date);
    },
    resolutions: async () => RESOLUTIONS,
  };
}

const keysOf = (hrIds: readonly string[]) =>
  new Set(hrIds.map((hrId) => normalizeHrIdForAccess(hrId)).filter((key): key is string => Boolean(key)));

function calendarItems(table: typeof MONTH, hrIds: readonly string[]) {
  const rows = liveDoubleVisitRowsFromMirror(table, EMPLOYEES, RESOLUTIONS);
  return doubleVisitPrivateCalendarItemsFromRows(rows, keysOf(hrIds));
}

async function runSameCalendarTests() {
  const wholeMonth = doorRead(MONTH, { dateFrom: WINDOW.start, dateTo: WINDOW.end });
  assert.equal(wholeMonth.length, MONTH.length - 1, "the fixture's duplicate save collapses at the door, as on production");

  const calendars: Array<[string, string[]]> = [
    ["Rep One (a chain visit, a campaign day, an ambiguous day)", ["B-301"]],
    ["Rep Two (seen in the afternoon of a chain day)", ["B-302"]],
    ["Rep Three (credited through a reused CRM account)", ["B-303"]],
    ["Rep Four (no double visit at all)", ["B-304"]],
    ["Rep Five (one row stamped in lowercase)", ["B-305"]],
    ["Rep Six (on the ambiguous day)", ["B-306"]],
    ["the leaver (his old slot now credited to someone else)", ["B-399"]],
    ["the Giza DM (performed, and received from the NSM)", ["B-311"]],
    ["the Delta DM", ["B-312"]],
    ["the NSM (a chain he joined)", ["B-321"]],
    ["a DM's team view", ["B-311", "B-301", "B-302", "B-306"]],
  ];
  for (const [label, hrIds] of calendars) {
    const whole = calendarItems(wholeMonth, hrIds);
    const found = await findDoubleVisitCalendarDays(hrIds, WINDOW, readersOver(MONTH));
    assert.ok(found, `${label}: a small scope finds its days`);
    const narrowed = calendarItems(doorRead(MONTH, { dateFrom: WINDOW.start, dateTo: WINDOW.end, visitDates: found.days }), hrIds);
    assert.deepEqual(narrowed, whole, `${label}: the calendar from its days alone is the whole-month calendar, item for item`);
    assert.equal(found.resolutions, RESOLUTIONS, `${label}: one override snapshot decides the days and the credit`);
  }

  // The fixture exercises what it claims to, and the narrowing actually narrows.
  const repOne = calendarItems(wholeMonth, ["B-301"]);
  assert.ok(repOne.some((item) => item.activityKind?.startsWith("chain")), "Rep One's 2 September stop is a chain visit");
  assert.equal((await findDoubleVisitCalendarDays(["B-301"], WINDOW, readersOver(MONTH)))?.days.length, 3, "Rep One reads 3 of the month's 9 days");
  const repThree = calendarItems(wholeMonth, ["B-303"]);
  assert.equal(repThree.length, 1, "the reused account's visit reaches Rep Three");
  assert.deepEqual((await findDoubleVisitCalendarDays(["B-303"], WINDOW, readersOver(MONTH)))?.days, ["2026-09-07"], "found through the override alone");
  assert.equal(calendarItems(wholeMonth, ["B-399"]).filter((item) => item.startDate === "2026-09-07").length, 0, "the override takes the slot's visit off the leaver");
  assert.deepEqual((await findDoubleVisitCalendarDays(["B-304"], WINDOW, readersOver(MONTH)))?.days, [], "no double visit → no day to read");
  assert.deepEqual(calendarItems(wholeMonth, ["B-304"]), []);
  assert.ok(calendarItems(wholeMonth, ["B-305"]).some((item) => item.startDate === "2026-09-10"), "the lowercase row is on Rep Five's calendar");
  assert.ok(
    calendarItems(wholeMonth, ["B-311"]).some((item) => item.startDate === "2026-09-15" && item.status === "received"),
    "the ambiguous chain stays a visit received by the DM",
  );
}

async function runBoundsTests() {
  const calls: Array<Record<string, unknown>> = [];
  const nine = ["B-301", "B-302", "B-303", "B-304", "B-305", "B-306", "B-311", "B-312", "B-321"];
  assert.equal(nine.length, DOUBLE_VISIT_DAYS_MAX_PEOPLE + 1);
  assert.equal(await findDoubleVisitCalendarDays(nine, WINDOW, readersOver(MONTH, calls)), null, "a wider scope reads the whole window");
  assert.equal(calls.length, 0, "and asks nothing first");
  assert.equal(await findDoubleVisitCalendarDays(["", "  "], WINDOW, readersOver(MONTH)), null, "nobody named → no narrowing");

  const failing: DoubleVisitDayReaders = {
    days: async () => {
      throw new Error("statement timeout");
    },
    resolutions: async () => RESOLUTIONS,
  };
  assert.equal(await findDoubleVisitCalendarDays(["B-301"], WINDOW, failing), null, "a failed lookup reads the whole window — slower, never wrong");

  const manyDays: DoubleVisitDayReaders = {
    days: async () => Array.from({ length: DOUBLE_VISIT_DAYS_MAX_LISTED + 1 }, (_, index) => `2026-0${index < 31 ? 8 : 9}-${String((index % 31) + 1).padStart(2, "0")}`),
    resolutions: async () => [],
  };
  assert.equal(await findDoubleVisitCalendarDays(["B-301"], { end: "2026-09-30", start: "2026-08-01" }, manyDays), null, "more days than one in-list carries reads the whole window");

  // Two requests at most, and the CRM-id one only when an override credits someone in scope.
  const repOneCalls: Array<Record<string, unknown>> = [];
  await findDoubleVisitCalendarDays(["B-301"], WINDOW, readersOver(MONTH, repOneCalls));
  assert.deepEqual(repOneCalls, [{ dateFrom: WINDOW.start, dateTo: WINDOW.end, participantHrIds: ["B-301"] }]);
  const repThreeCalls: Array<Record<string, unknown>> = [];
  await findDoubleVisitCalendarDays(["B-303"], WINDOW, readersOver(MONTH, repThreeCalls));
  assert.deepEqual(repThreeCalls, [
    { dateFrom: WINDOW.start, dateTo: WINDOW.end, participantHrIds: ["B-303"] },
    { dateFrom: WINDOW.start, dateTo: WINDOW.end, participantCrmIds: [9001] },
  ]);
}

function runOverrideTests() {
  assert.deepEqual(crmIdsOverriddenTo(keysOf(["B-303"]), RESOLUTIONS), [9001]);
  assert.deepEqual(crmIdsOverriddenTo(keysOf(["b-303"]), RESOLUTIONS), [9001], "matched as the calendar matches, casing aside");
  assert.deepEqual(crmIdsOverriddenTo(keysOf(["B-302"]), RESOLUTIONS), [], "a pending decision credits nobody, as at attribution");
  assert.deepEqual(crmIdsOverriddenTo(keysOf(["B-399"]), RESOLUTIONS), [], "a resigned decision credits nobody");
  assert.deepEqual(
    crmIdsOverriddenTo(keysOf(["B-303"]), [...RESOLUTIONS, { crmId: 9001, mappedHrId: "B-303", status: "mapped" }, { crmId: 77, mappedHrId: "B-303", status: "mapped" }]),
    [77, 9001],
    "each account once",
  );
}

// THE PORTAL FOCUS PANEL READ EVERY DOUBLE VISIT SINCE JANUARY (2026-10-28, "now fix the
// double-visit read"), then its people's days alone, and since 26 Dec 2026 ("speed up manager cards") it picks
// those days out of the one copy of the year every manager shares. The same fixture month, with its ids also
// turned backwards (production ids are random, so a later day's rows can sort before an earlier day's), must
// give every viewer the same own visits and every shown probationer the same count as the whole-window read.

/** The fixture month with ids running against the dates, in id order as the door returns it. */
const BACKWARDS = MONTH.map((row, index) => ({ ...row, id: `00000000-0000-0000-0000-${(0xfff - index).toString(16).padStart(12, "0")}` })).sort(
  (left, right) => (left.id < right.id ? -1 : 1),
);

const byId = <Row extends { id: string }>(rows: readonly Row[]) => [...rows].sort((left, right) => (left.id < right.id ? -1 : 1));

function wholeWindowFocus(table: typeof MONTH, viewer: string) {
  const rows = liveDoubleVisitRowsFromMirror(doorRead(table, { dateFrom: WINDOW.start, dateTo: WINDOW.end }), EMPLOYEES, RESOLUTIONS);
  return doubleVisitFocusTallies(rows, canonicalHrIdKey(viewer));
}

const PANELS: Array<[string, string, string[]]> = [
  ["the Giza DM (his chain day, his campaign day, his ambiguous day)", "B-311", ["B-301", "B-302", "B-306"]],
  ["the Delta DM (a reused account credited by override, a lowercase row)", "B-312", ["B-303", "B-305"]],
  ["the NSM (reps he reached only through a chain)", "B-321", ["B-301", "B-303", "B-305", "B-306"]],
  ["a viewer with no double visit of his own", "B-304", ["B-301"]],
  ["a full panel: the viewer and eight probationers", "B-321", ["B-301", "B-302", "B-303", "B-304", "B-305", "B-306", "B-399", "B-312"]],
  // One person at a time, so nobody's day is there only because it is somebody else's too.
  ...EMPLOYEES.map((person): [string, string, string[]] => [`${person.displayName} alone`, person.hrId.toLowerCase(), []]),
  ...EMPLOYEES.map((person): [string, string, string[]] => [`${person.displayName} as the only probationer`, "B-000", [person.hrId]]),
];

async function runSameFocusTests() {
  for (const [table, order] of [[MONTH, "in id order"], [BACKWARDS, "ids against the dates"]] as const) {
    _resetSharedReadCache();
    for (const [label, viewer, probationers] of PANELS) {
      const whole = wholeWindowFocus(table, viewer);
      const counted = visitsCountedFor([viewer, ...probationers], await shareOver(table), EMPLOYEES, RESOLUTIONS);
      const tallies = doubleVisitFocusTallies(counted, canonicalHrIdKey(viewer));
      assert.deepEqual(byId(tallies.ownRows), byId(whole.ownRows), `RED ${label}, ${order}: the viewer's own visits are the whole window's`);
      for (const hrId of probationers) {
        const key = canonicalHrIdKey(hrId) ?? "";
        assert.equal(tallies.dvCountByHrId.get(key) ?? 0, whole.dvCountByHrId.get(key) ?? 0, `RED ${label}, ${order}: ${hrId}'s count is the whole window's`);
      }
    }
  }

  // The fixture exercises what it claims to, and the cut actually cuts: nobody else's visit is credited at all.
  const nsm = wholeWindowFocus(MONTH, "B-321");
  assert.ok(
    nsm.ownRows.some((row) => row.activity_date === "2026-09-02" && canonicalHrIdKey(row.visited_employee_hr_id) === "b-301"),
    "the NSM's 2 September row is credited, through the chain, to Rep One",
  );
  assert.equal(wholeWindowFocus(MONTH, "B-312").dvCountByHrId.get("b-303"), 1, "the reused account's visit counts once for Rep Three");
  const repThree = visitsCountedFor(["B-303"], MONTH, EMPLOYEES, RESOLUTIONS);
  assert.ok(repThree.some((row) => row.visited_employee_hr_id === "B-303"), "RED a mapped account's visit is found with no row naming her");
  const delta = visitsCountedFor(["B-312", "B-303", "B-305"], MONTH, EMPLOYEES, RESOLUTIONS);
  const theirs = new Set(["b-312", "b-303", "b-305"]);
  assert.ok(delta.length > 0 && delta.length < MONTH.length, "the Delta DM's panel credits fewer visits than the month holds");
  for (const row of delta) {
    const named = [row.visited_employee_hr_id, row.double_visitor_hr_id, row.double_visitor2_hr_id].map((hrId) => canonicalHrIdKey(hrId ?? null) ?? "");
    assert.ok(named.some((hrId) => theirs.has(hrId)), `RED every credited visit names one of the three: ${JSON.stringify(named)}`);
  }
  assert.deepEqual(visitsCountedFor([], MONTH, EMPLOYEES, RESOLUTIONS), [], "nobody to show counts nothing");
  const past = { ...MONTH[0], companion_hr_ids: ["b-306 "], id: "00000000-0000-0000-0000-0000000fffff" };
  assert.equal(visitsCountedFor(["B-306"], [past], EMPLOYEES, RESOLUTIONS).length, 1, "RED a companion past the two slots is found, whatever its spelling");
  assert.deepEqual(visitsCountedFor(["B-306"], [past, MONTH[0]], EMPLOYEES, RESOLUTIONS).map((row) => row.id), [past.id], "RED and a colleague's visit of the same day is not credited");
}

async function runListedDayRunTests() {
  const days = ["2026-09-02", "2026-09-03", "2026-09-07", "2026-09-08", "2026-09-10", "2026-09-15", "2026-09-21", "2026-09-22", "2026-09-28"];
  const calls: Array<{ dateFrom: string; dateTo: string; visitDates: string[] }> = [];
  const rows = await readListedDayRuns(days, WINDOW, async (filter) => {
    calls.push(filter);
    return doorRead(BACKWARDS, filter);
  });
  assert.deepEqual(
    calls.map((call) => call.visitDates),
    [days.slice(0, DOUBLE_VISIT_SLICE_DAYS), days.slice(DOUBLE_VISIT_SLICE_DAYS)],
    "a week of listed days per request — never the whole list in one URL",
  );
  assert.deepEqual(
    calls.map((call) => [call.dateFrom, call.dateTo]),
    [["2026-09-02", "2026-09-21"], ["2026-09-22", "2026-09-28"]],
    "each request bounded by its own first and last day",
  );
  assert.deepEqual(
    rows,
    doorRead(BACKWARDS, { dateFrom: WINDOW.start, dateTo: WINDOW.end, visitDates: days }),
    "the runs give the one read's rows, in its id order, with the duplicate save collapsed once",
  );

  const tidy: string[][] = [];
  await readListedDayRuns(["2026-09-10", "2026-08-31", "2026-09-02", "2026-09-10", "2026-10-01"], WINDOW, async (filter) => {
    tidy.push(filter.visitDates);
    return [];
  });
  assert.deepEqual(tidy, [["2026-09-02", "2026-09-10"]], "days outside the window are dropped, a repeated day is read once, in order");
  let asked = 0;
  const nothing = await readListedDayRuns([], WINDOW, async () => {
    asked += 1;
    return [] as typeof MONTH;
  });
  assert.deepEqual(nothing, [], "no listed day reads nothing");
  assert.equal(asked, 0, "and asks nothing");
}

// THE PANEL READ THE SAME OLD WEEKS FOR EVERY MANAGER ON EVERY OPEN (2026-11-03, "fix the manager's
// double-visit panel on the home"): 28 requests and about 5.8 s. A week more than 7 days old now comes
// from one copy up to an hour old, the owner's word, and everyone reads it. Since 26 Dec 2026 the copy is asked for
// whole, before anyone knows whose panel it is. WINDOW ends on Wednesday 30 Sep, so the weeks of 31 Aug, 7 Sep and
// 14 Sep are settled, and 21 Sep onward is read live.
type DoorFilter = { dateFrom: string; dateTo: string; visitDates?: string[] };

function shareOver(table: readonly (typeof MONTH)[number][], calls: DoorFilter[] = [], now?: () => number, shape = "test") {
  return readWindowSharingSettledWeeks(
    WINDOW,
    async (filter) => {
      calls.push(filter);
      return doorRead([...table], filter);
    },
    shape,
    now,
  );
}
const settledAsks = (calls: readonly DoorFilter[]) => calls.filter((call) => !call.visitDates).map((call) => [call.dateFrom, call.dateTo]);

async function runSettledWeekTests() {
  // Every row of the live read once, each day's rows in its order, whether the reader filled the copy or found it there.
  for (const [table, order] of [[MONTH, "in id order"], [BACKWARDS, "ids against the dates"]] as const) {
    _resetSharedReadCache();
    const live = doorRead(table, { dateFrom: WINDOW.start, dateTo: WINDOW.end });
    for (const open of ["the first open", "the next open"]) {
      const shared = await shareOver(table);
      assert.deepEqual(byId(shared), byId(live), `RED ${order}, ${open}: the window's rows, each once`);
      for (const day of new Set(live.map((row) => row.visit_date))) {
        assert.deepEqual(shared.filter((row) => row.visit_date === day), live.filter((row) => row.visit_date === day), `RED ${order}, ${open}: ${day} is in id order, as chain visits are resolved`);
      }
    }
  }

  // The settled weeks are one request for everyone, a Monday to a Sunday. Everything from 21 Sep is read live on every open.
  _resetSharedReadCache();
  const recent = ["21", "22", "23", "24", "25", "26", "27", "28", "29", "30"].map((day) => `2026-09-${day}`);
  assert.deepEqual(recentDoubleVisitDays(WINDOW), recent, "every day no settled week holds: from Monday 21 Sep to the window's Wednesday");
  assert.equal(recentDoubleVisitDays({ end: "2026-09-27", start: "2026-01-01" })[0], "2026-09-14", "a Sunday reads two whole weeks live");
  assert.equal(recentDoubleVisitDays({ end: "2026-09-28", start: "2026-01-01" })[0], "2026-09-21", "and the next day one of them has settled");
  assert.equal(recentDoubleVisitDays({ end: "2026-09-30", start: "2026-09-25" })[0], "2026-09-25", "never a day before the window");
  const firstManager: DoorFilter[] = [];
  await shareOver(MONTH, firstManager);
  assert.deepEqual(settledAsks(firstManager), [["2026-08-31", "2026-09-20"]], "RED the first open reads the three settled weeks in one request");
  assert.deepEqual(firstManager.flatMap((call) => call.visitDates ?? []), recent, "RED and the recent days live");
  const secondManager: DoorFilter[] = [];
  await shareOver(MONTH, secondManager);
  assert.deepEqual(settledAsks(secondManager), [], "RED another manager asks for no settled week");
  assert.deepEqual(secondManager.flatMap((call) => call.visitDates ?? []), recent, "and for every recent day again");

  // Two managers opening at once share what the first asked for.
  _resetSharedReadCache();
  const atOnce: DoorFilter[] = [];
  const [one, two] = await Promise.all([shareOver(MONTH, atOnce), shareOver(MONTH, atOnce)]);
  assert.equal(settledAsks(atOnce).length, 1, "RED the second waits for the first's read");
  assert.deepEqual(two, one, "and gets the same visits");

  // Everyone looks at the same rows, so nobody may write on one.
  const [settledRow] = one.filter((row) => row.visit_date < recent[0]);
  assert.ok(Object.isFrozen(settledRow), "RED a shared row cannot be changed under the next reader");
  assert.equal((await shareOver(MONTH)).find((row) => row.id === settledRow.id), settledRow, "RED and is handed out itself, never copied");

  // A stretch is a quarter at most, so a year is four requests and none grows with the calendar.
  const mondays = Array.from({ length: 49 }, (_, at) => new Date(Date.UTC(2026, 0, 5 + at * 7)).toISOString().slice(0, 10));
  assert.deepEqual(settledWeekStretches([...mondays].reverse()).map((stretch) => stretch.length), [13, 13, 13, 10], "RED every week once, in order, thirteen at most");
  assert.deepEqual(settledWeekStretches(mondays).flat(), mondays);
  assert.deepEqual(settledWeekStretches(["2026-01-05", "2026-03-30", "2026-04-06"]), [["2026-01-05", "2026-03-30"], ["2026-04-06"]], "a stretch is measured by the calendar, not by how many weeks it holds");
  assert.deepEqual(settledWeekStretches([]), []);

  // Up to an hour late, never later: his word, pinned to the millisecond.
  assert.equal(SETTLED_WEEK_READ_LIMITS.ttlMs, 3_600_000, "the owner chose one hour on 3 Nov 2026");
  _resetSharedReadCache();
  let clock = 1_000;
  const now = () => clock;
  const growing = [...MONTH];
  await shareOver(growing, [], now);
  const has = async (id: string) => (await shareOver(growing, [], now)).some((row) => row.id === id);
  const correction = visit({ agent: "B-305", date: "2026-09-03", double: "B-311" });
  growing.push(correction);
  clock += SETTLED_WEEK_READ_LIMITS.ttlMs - 1;
  assert.equal(await has(correction.id), false, "a correction may wait inside the hour");
  clock += 1;
  assert.equal(await has(correction.id), true, "RED and shows the moment the hour is up");

  // The last 7 days never come from the copy, whatever the clock says.
  const newest = visit({ agent: "B-305", date: "2026-09-28", double: "B-311" });
  const lastWeekDay = visit({ agent: "B-305", date: "2026-09-23", double: "B-311" });
  growing.push(newest, lastWeekDay);
  assert.equal(await has(newest.id), true, "RED a visit from this week shows on the next open");
  assert.equal(await has(lastWeekDay.id), true, "RED and so does one from exactly 7 days ago");

  // Nothing the door could not vouch for is kept: a view that answers nothing at all is asked again on the next open.
  _resetSharedReadCache();
  assert.deepEqual(await shareOver([]), [], "a window the door answers empty for reads empty");
  assert.ok((await shareOver(MONTH)).some((row) => row.visit_date < recent[0]), "RED but is asked again on the next open, never held for an hour");
  _resetSharedReadCache();
  const refuse = (which: "settled" | "recent") =>
    readWindowSharingSettledWeeks(WINDOW, async (filter: DoorFilter) => {
      if (Boolean(filter.visitDates) === (which === "recent")) throw new Error("statement timeout");
      return doorRead(MONTH, filter);
    }, "test");
  await assert.rejects(refuse("settled"), /statement timeout/, "RED a failed read of the older weeks reaches the caller");
  await assert.rejects(refuse("recent"), /statement timeout/, "RED and so does one of the recent days, never a short count");
  assert.ok((await shareOver(MONTH)).some((row) => row.visit_date < recent[0]), "RED and a failure leaves nothing behind");

  // A week nobody visited in is known to be empty when its neighbours came in the same answer, so it is not asked for again.
  _resetSharedReadCache();
  const quietWeek = MONTH.filter((row) => row.visit_date < "2026-09-07" || row.visit_date > "2026-09-13");
  await shareOver(quietWeek);
  const afterQuiet: DoorFilter[] = [];
  await shareOver(quietWeek, afterQuiet);
  assert.deepEqual(settledAsks(afterQuiet), [], "RED a quiet week costs nothing on the next open");

  // Two read shapes never share a copy, and a window opening in the middle of a week never shows the days before it.
  const otherShape: DoorFilter[] = [];
  await shareOver(MONTH, otherShape, undefined, "another shape");
  assert.equal(settledAsks(otherShape).length, 1, "another shape reads for itself");
  _resetSharedReadCache();
  const late = await readWindowSharingSettledWeeks({ end: WINDOW.end, start: "2026-09-08" }, async (filter) => doorRead(MONTH, filter), "test");
  assert.deepEqual([...new Set(late.map((row) => row.visit_date))].filter((day) => day < "2026-09-08"), [], "RED days before the window are dropped");
  assert.ok(late.some((row) => row.visit_date === "2026-09-08"), "and its own first day is there");
  _resetSharedReadCache();
}

function runDoorEmulationGuards() {
  // The emulated door above assumes the participant filters match the agent OR the partner, by hr id
  // (every casing) or by CRM id. Pin the expressions the real door sends.
  const hr = buildParticipantOrFilter({ participantHrIds: ["B-301"] });
  assert.ok(hr?.includes("agent_hr_id.in.(") && hr.includes("double_hr_id.in.("), `hr participants match agent or partner: ${hr}`);
  assert.ok(hr?.includes('"B-301"') && hr.includes('"b-301"'), "every casing of the hr id");
  assert.ok(/companion_hr_ids.ov.{[^}]*"B-301"/.test(hr ?? ""), `and any companion past the two slots, by overlap: ${hr}`);
  const crm = buildParticipantOrFilter({ participantCrmIds: [9001] });
  assert.ok(crm?.includes("agent_crm_id.in.(9001)") && crm.includes("double_crm_id.in.(9001)"), `crm participants match agent or partner: ${crm}`);
}

function runWiringGuards() {
  const service = readFileSync("src/lib/double-visit-analytics/service.ts", "utf8");
  assert.match(
    service,
    /findDoubleVisitCalendarDays\(employeeHrIds, \{ end, start \}\)/,
    "the calendar loader finds its days first",
  );
  assert.match(
    service,
    /\.\.\.\(calendarDays \? \{ crmIdentityResolutions: calendarDays\.resolutions, visitDates: calendarDays\.days \} : \{\}\)/,
    "it reads only those whole days, crediting with the snapshot that found them — and the whole window when it found none",
  );
  assert.match(
    service,
    /columns: "visit_date",\s+includeResignedAgents: true,\s+visitTypes: \[\.\.\.DOUBLE_VISIT_TYPE_CODES\],/,
    "the days are found through the calendar's own door, definition and resigned-agent opt-out",
  );
  assert.match(
    service,
    /options\?\.crmIdentityResolutions \?\? \(await getCrmIdentityResolutions\(\)\)/,
    "every other reader still reads the overrides itself",
  );
  assert.match(
    service,
    /if \(options\?\.visitDates\) return readListedDayRuns\(options\.visitDates, \{ end: dateTo, start: dateFrom \}, read\);/,
    "a listed-day read goes a week of days per request",
  );
  const focus = service.slice(service.indexOf("export async function getDoubleVisitPortalFocus"), service.indexOf("export function doubleVisitFocusTallies"));
  assert.ok(focus.length > 0, "the focus panel's body is located");
  assert.equal(service.split("shareSettledWeeks: true").length - 1, 1, "one read takes its settled weeks from the shared copy");
  assert.match(service, /function readFocusRows\([^{]*\{ end: string; start: string \}\)[^{]*\{[^}]*shareSettledWeeks: true/, "and it is the focus panel's");
  assert.equal(service.split("readFocusRows(").length - 1, 3, "which the panel and the start-up read alone make: the report, the calendar and the scoring engine read live");
  assert.match(focus, /const probationShown = probationOrdered\.slice\(0, FOCUS_PROBATION_DISPLAY_LIMIT\);/);
  assert.match(
    focus,
    /const focusHrIds = \[\.\.\.\(viewerCanonicalKey && viewerHrId \? \[viewerHrId\] : \[\]\), \.\.\.probationShown\.map\(\(row\) => row\.hr_id\)\];/,
    "the panel counts for its viewer AND for every probationer it shows a count for",
  );
  assert.match(focus, /visitsCountedFor\(focusHrIds, visitRows, employees, resolutions\)/, "through the tested cut");
  assert.match(focus, /const probation: DoubleVisitFocusProbationEntry\[\] = probationShown\.map\(/, "a count is shown only for a probationer whose visits were counted");
  assert.match(focus, /doubleVisitFocusTallies\(allDvRows, viewerCanonicalKey\)/, "the panel tallies through the tested helper");

  const reads = readFileSync("src/lib/crm/reads.ts", "utf8");
  assert.match(reads, /if \(filter\.visitDates && filter\.visitDates\.length > 0\) result = result\.in\("visit_date", \[\.\.\.filter\.visitDates\]\);/);
  assert.equal(
    (reads.match(/if \(options\.visitDates && options\.visitDates\.length === 0\) return \[\];/g) ?? []).length,
    2,
    "an empty day list reads nothing, in both visit doors — never every day",
  );
  assert.match(
    reads,
    /const days = windowDays && listedDays \? windowDays\.filter\(\(day\) => listedDays\.has\(day\)\) : windowDays;/,
    "a dense listed-day read requests only the listed days of the window",
  );
}

export async function runPrivateCalendarDoubleVisitDaysTests() {
  await runSameCalendarTests();
  await runBoundsTests();
  await runSameFocusTests();
  await runListedDayRunTests();
  await runSettledWeekTests();
  runOverrideTests();
  runDoorEmulationGuards();
  runWiringGuards();
}
