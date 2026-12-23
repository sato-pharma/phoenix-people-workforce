import { strict as assert } from "node:assert";

import { getNavigationSections } from "../src/config/system-navigation.ts";
import { isPortalShellRole } from "../src/lib/auth/portal-shell-roles.ts";
import type { EmployeeDirectoryRow } from "../src/lib/employees/employee-directory.ts";
import { FIELD_ACTIVITY_ROLES } from "../src/lib/field-activity/access.ts";
import { leaversInScope, visitsReportPeople, visitsReportPersonLine } from "../src/lib/visits-list/people.ts";
import {
  brickOptions,
  countByList,
  countsSentence,
  filterVisitsReportRows,
  NO_BRICK_KEY,
  resolveVisitsReportQuery,
  shapeVisitsReportRow,
  sortVisitsReportRows,
  VISITS_REPORT_MAX_DAYS,
  visitsReportExportRows,
  visitsReportSearch,
  type VisitsReportSource,
} from "../src/lib/visits-list/rules.ts";

// The Visits Report (owner, 6 Dec 2026: "New simple module") — one person's visits over a range, an
// optional brick and list, a table and the same rows as Excel.

function source(overrides: Partial<VisitsReportSource>): VisitsReportSource {
  return {
    address: "Beban, Kom Hamada",
    areaName: "Behira 1",
    brickName: "كوم حماده",
    capturedAt: "2026-10-26T15:26:00Z",
    comment: "قال هيجرب",
    companions: [],
    copiedFromOldCrm: false,
    customerName: "Dr Ahmed",
    detailComment: null,
    grade: "A",
    id: "v1",
    isUnplanned: false,
    kind: "single",
    listType: "PM",
    nextStep: "follow_up",
    nextStepOn: null,
    objection: "none",
    objectionNote: null,
    pharmacyName: null,
    products: ["Lacto Advanced", "Ivyronc"],
    repName: null,
    speciality: "Pediatrics",
    visitDate: "2026-10-26",
    ...overrides,
  };
}

export async function runVisitsListTests() {
  // ── The query: a person, two real dates in order, at most the cap ────────────────────────────────
  assert.deepEqual(resolveVisitsReportQuery({ from: "2026-10-01", to: "2026-12-06" }), { ok: false, reason: "Choose a person." });
  assert.equal(resolveVisitsReportQuery({ from: "2026-10-01", person: "PD-0026", to: "" }).ok, false);
  assert.equal(resolveVisitsReportQuery({ from: "2026-12-06", person: "PD-0026", to: "2026-10-01" }).ok, false, "a reversed range is refused");

  const october = resolveVisitsReportQuery({ brick: "كوم حماده", from: "2026-10-01", list: "PM", person: "PD-0026", to: "2026-12-06" });
  assert.ok(october.ok, "October to today — the owner's own question — fits");
  if (october.ok) {
    assert.equal(october.days, 67);
    assert.equal(october.query.brick, "كوم حماده");
    assert.equal(october.query.list, "PM");
  }
  const atCap = resolveVisitsReportQuery({ from: "2026-01-01", person: "PD-0026", to: "2026-07-05" });
  assert.ok(atCap.ok && atCap.days === VISITS_REPORT_MAX_DAYS, "exactly the cap is allowed");
  const pastCap = resolveVisitsReportQuery({ from: "2026-01-01", person: "PD-0026", to: "2026-07-06" });
  assert.equal(pastCap.ok, false, "one day past the cap is refused, with the cap named");
  if (!pastCap.ok) assert.match(pastCap.reason, new RegExp(String(VISITS_REPORT_MAX_DAYS)));
  const unknownList = resolveVisitsReportQuery({ from: "2026-10-01", list: "AMPM", person: "PD-0026", to: "2026-10-02" });
  assert.ok(unknownList.ok && unknownList.query.list === null, "an unknown list means every list, never a filter that matches nothing");

  // ── A row: Cairo time, the app's own words, never a blank customer ───────────────────────────────
  const row = shapeVisitsReportRow(source({}));
  // 26 Oct 2026 is still Egyptian summer time (UTC+3): 15:26Z is 18:26 in Cairo.
  assert.equal(row.time, "18:26");
  assert.equal(shapeVisitsReportRow(source({ capturedAt: "2026-12-01T10:05:00Z" })).time, "12:05", "winter time is UTC+2");
  assert.equal(row.weekday, "Monday");
  assert.equal(row.objection, "No objection", "'none' is the rep's answer, printed as the app words it");
  assert.equal(row.nextStep, "Follow up next visit");
  assert.equal(row.visit, "Single visit");
  assert.equal(row.products, "Lacto Advanced, Ivyronc");
  assert.equal(shapeVisitsReportRow(source({ nextStepOn: "2026-11-02" })).nextStep, "Follow up next visit (2 Nov 2026)");
  assert.equal(shapeVisitsReportRow(source({ customerName: null, pharmacyName: "El Ezaby" })).customer, "El Ezaby");
  assert.equal(shapeVisitsReportRow(source({ customerName: null })).customer, "Customer not recorded");
  const noBrick = shapeVisitsReportRow(source({ brickName: null }));
  assert.equal(noBrick.brickKey, NO_BRICK_KEY);
  assert.equal(noBrick.brick, "No brick recorded");
  assert.equal(
    shapeVisitsReportRow(source({ companions: ["Mohamed Fathy"], kind: "double", repName: "Shahd Mohamed" })).withWhom,
    "Shahd Mohamed, Mohamed Fathy",
  );
  assert.equal(shapeVisitsReportRow(source({ isUnplanned: true })).visit, "Single visit · off plan");

  // ── AM · PM · Pharmacy stay three counts apart; the brick filter's options come busiest first ────
  const rows = sortVisitsReportRows([
    shapeVisitsReportRow(source({ id: "a", listType: "AM", visitDate: "2026-11-02" })),
    shapeVisitsReportRow(source({ id: "b", visitDate: "2026-10-27" })),
    shapeVisitsReportRow(source({ brickName: "الرحمانيه", id: "c", visitDate: "2026-10-28" })),
    shapeVisitsReportRow(source({ brickName: "الرحمانيه", id: "d", listType: "Pharmacy", visitDate: "2026-10-28", capturedAt: "2026-10-28T06:00:00Z" })),
    shapeVisitsReportRow(source({ brickName: "الرحمانيه", id: "e", visitDate: "2026-10-29" })),
    shapeVisitsReportRow(source({ brickName: null, id: "f", visitDate: "2026-10-30" })),
  ]);
  assert.deepEqual(rows.map((entry) => entry.id), ["b", "d", "c", "e", "f", "a"], "the days in the order they happened, then the clock");
  // The visit day runs until 02:00, so a save at 01:30 after midnight is the END of its day, and a row
  // with no time (a copied visit) comes last. December is winter time: 23:30Z is 01:30 in Cairo.
  const lateDay = sortVisitsReportRows([
    shapeVisitsReportRow(source({ capturedAt: "2026-12-17T23:30:00Z", id: "after-midnight", visitDate: "2026-12-17" })),
    shapeVisitsReportRow(source({ capturedAt: null, id: "no-time", visitDate: "2026-12-17" })),
    shapeVisitsReportRow(source({ capturedAt: "2026-12-17T17:10:00Z", id: "evening", visitDate: "2026-12-17" })),
    shapeVisitsReportRow(source({ capturedAt: "2026-12-17T20:40:00Z", id: "night", visitDate: "2026-12-17" })),
  ]);
  assert.deepEqual(lateDay.map((entry) => entry.time), ["19:10", "22:40", "01:30", ""]);
  assert.deepEqual(lateDay.map((entry) => entry.id), ["evening", "night", "after-midnight", "no-time"], "a day never reads as if it started with its last visit");
  assert.deepEqual(countByList(rows), { AM: 1, PM: 4, Pharmacy: 1 });
  assert.equal(countsSentence(countByList(rows)), "AM 1 · PM 4 · Pharmacy 1");
  const options = brickOptions(rows);
  assert.deepEqual(options.map((option) => option.label), ["الرحمانيه", "كوم حماده", "No brick recorded"]);
  assert.deepEqual(options[1].counts, { AM: 1, PM: 1, Pharmacy: 0 });

  const komHamada = filterVisitsReportRows(rows, { brick: "كوم حماده", list: null });
  assert.deepEqual(komHamada.map((entry) => entry.id), ["b", "a"]);
  assert.deepEqual(filterVisitsReportRows(rows, { brick: "الرحمانيه", list: "PM" }).map((entry) => entry.id), ["c", "e"]);
  assert.deepEqual(filterVisitsReportRows(rows, { brick: NO_BRICK_KEY, list: null }).map((entry) => entry.id), ["f"]);

  // The sheet carries the same rows, one column each, with a readable date.
  const sheet = visitsReportExportRows(komHamada);
  assert.equal(sheet.length, 2);
  assert.equal(sheet[0].date, "27 Oct 2026");
  assert.equal(sheet[0].brick, "كوم حماده");

  if (october.ok) {
    const search = new URLSearchParams(visitsReportSearch(october.query));
    assert.equal(search.get("person"), "PD-0026");
    assert.equal(search.get("brick"), "كوم حماده");
    assert.equal(search.get("list"), "PM");
  }

  // ── People who left are offered too, after everybody still working, each marked (owner, 23 Dec 2026) ──
  const employee = (hrId: string, displayName: string, employmentStatus: string, lastWorkingDate: string | null = null) =>
    ({
      areaName: null,
      displayName,
      employmentStatus,
      fullName: displayName,
      hrId,
      jobTitle: "Product Manager",
      lastWorkingDate,
      lineName: "Pedia",
      organogramVisible: employmentStatus === "active",
      resignationDate: null,
    }) as unknown as EmployeeDirectoryRow;
  const directory = [
    employee("T-1", "Adel Left", "resigned", "2026-10-20"),
    employee("T-2", "Zaki Working", "active"),
    employee("T-3", "Badr Dismissed", "terminated", "2026-09-09"),
    employee("T-4", "Mona Serving", "resigned", "2026-12-31"),
    employee("T-5", "Never Joined", "declined_offer"),
    employee("T-6", "Payroll Record", "historical_payroll_record"),
    employee("T-7", "Out Of Scope", "resigned", "2026-10-20"),
  ];
  const offered = visitsReportPeople(directory, (hrId) => hrId !== "T-7", "2026-12-23");
  assert.deepEqual(
    offered.map((entry) => [entry.name, entry.left]),
    [
      ["Mona Serving", null],
      ["Zaki Working", null],
      ["Adel Left", "Resigned on 20 Oct 2026"],
      ["Badr Dismissed", "Left on 9 Sep 2026"],
    ],
    "leavers come last and say when; notice is still work; an offer never taken is nobody; the scope still refuses",
  );
  assert.equal(visitsReportPersonLine(offered[2]), "Product Manager · Pedia · Resigned on 20 Oct 2026");

  // ── A manager opens the leavers of HIS OWN team or line, and nobody else's (owner, 23 Dec 2026: "managers too") ──
  const staff = (hrId: string, jobTitle: string, managerHrId: string | null, lineId: number, employmentStatus = "active") => ({
    employmentStatus,
    hrId,
    jobTitle,
    lineId,
    lineName: `Line ${lineId}`,
    managerHrId,
    pendingManagerReplacementForHrId: null,
  });
  const company = [
    staff("N-1", "National Sales Manager", null, 1),
    staff("N-0", "National Sales Manager", null, 1, "resigned"),
    staff("R-1", "Regional Sales Manager", "N-1", 1),
    staff("D-1", "District Sales Manager", "R-1", 1),
    staff("D-2", "District Sales Manager", "R-1", 1, "resigned"),
    staff("M-1", "Medical Representative", "D-1", 1),
    staff("M-2", "Medical Representative", "D-1", 1, "resigned"),
    staff("M-3", "Medical Representative", "D-2", 1, "terminated"),
    staff("M-4", "Medical Representative", "D-9", 2, "resigned"),
    staff("M-5", "Medical Representative", "D-1", 1, "declined_offer"),
  ];
  const leaversOf = (role: string, viewerHrId: string) => {
    const opens = leaversInScope({ employees: company, role, viewerHrId });
    return company.map((entry) => entry.hrId).filter(opens);
  };
  assert.deepEqual(leaversOf("District Manager", "D-1"), ["M-2"], "his own rep who left; not another district's, not an offer never taken, not a current rep");
  assert.deepEqual(leaversOf("Regional Manager", "R-1"), ["D-2", "M-2", "M-3"], "through a district manager who has himself left");
  assert.deepEqual(leaversOf("National Sales Manager", "N-1"), ["D-2", "M-2", "M-3"], "his line below him: never the manager before him, never another line");
  assert.deepEqual(leaversOf("Medical Rep", "M-1"), [], "a rep opens nobody");

  // ── Reach: every Field Activity role gets a row in its own shell; the Medical Rep gets none ───────
  const offeredTo = (role: string, mode: "admin" | "employee-portal") =>
    getNavigationSections(mode)
      .flatMap((section) => section.items)
      .filter((item) => item.href.endsWith("/visits-list"))
      .filter((item) => (!item.roles || item.roles.includes(role as never)) && !(item.excludedRoles ?? []).includes(role as never));
  for (const role of FIELD_ACTIVITY_ROLES) {
    const mode = isPortalShellRole(role) ? "employee-portal" : "admin";
    const rows = offeredTo(role, mode);
    assert.ok(rows.length >= 1, `${role} has a Visits Report row in the ${mode} shell`);
    assert.ok(rows.every((item) => item.href === (mode === "admin" ? "/admin/visits-list" : "/employee-portals/visits-list")), `${role}'s row points into its own shell`);
  }
  assert.equal(offeredTo("Medical Representative", "employee-portal").length, 0, "the Medical Rep never gets the row");
}
