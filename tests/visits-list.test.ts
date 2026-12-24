import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";

import { getNavigationSections } from "../src/config/system-navigation.ts";
import { permissionMatrix } from "../src/lib/auth/permissions.ts";
import { isPortalShellRole } from "../src/lib/auth/portal-shell-roles.ts";
import { resolveDoctorCoverageScope } from "../src/lib/crm/doctor-coverage-scope.ts";
import { resolveEmployeePortalNavVisibility } from "../src/lib/employee-portal/navigation.ts";
import type { EmployeeDirectoryRow } from "../src/lib/employees/employee-directory.ts";
import { canOpenSubject, isFieldActivityRole, isVisitsReportRole, VISITS_REPORT_ROLES, younisGrant, type FieldActivityAccess } from "../src/lib/field-activity/access.ts";
import { cairoOffsetMinutes } from "../src/lib/format/cairo-zone.ts";
import { missedVisitInstant } from "../src/lib/phoenix-crm/missed-records.ts";
import { visitsReportHref } from "../src/lib/visits-list/href.ts";
import { leaversInScope, readsOwnVisits, VISITS_REPORT_TAB_MAX, visitsReportPeople, visitsReportPersonLine, visitsReportTabs, type VisitsReportPerson } from "../src/lib/visits-list/people.ts";
import {
  brickOptions,
  chosenBrickLabel,
  countByList,
  countsSentence,
  dayCountsSentence,
  filterVisitsReportRows,
  groupVisitsReportDays,
  listFigures,
  NO_BRICK_KEY,
  resolveVisitsReportQuery,
  shapeVisitsReportRow,
  sortVisitsReportRows,
  uncountedSentence,
  visitStanding,
  VISITS_REPORT_MAX_DAYS,
  visitsReportExportRows,
  visitsReportPresets,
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
    count: { isUnplanned: false, unplannedKind: null, unplannedStatus: null },
    customerId: "c1",
    customerName: "Dr Ahmed",
    detailComment: null,
    grade: "A",
    id: "v1",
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
    shapeVisitsReportRow(source({ companions: ["Merna Fathy"], kind: "double", repName: "Sabry Merna" })).withWhom,
    "Sabry Merna, Merna Fathy",
  );
  assert.equal(shapeVisitsReportRow(source({ count: { isUnplanned: true, unplannedKind: "out_of_plan", unplannedStatus: "approved" } })).visit, "Single visit · off plan");
  // Google's address loses its code, its postal code and "Egypt", and never a place.
  const place = shapeVisitsReportRow(source({ address: "P747+RHG, Madinet Mit Ghamr (Include Daqados), Mit Ghamr, Dakahlia Governorate 7511201, Egypt", areaName: "Dakahlia 2" }));
  assert.equal(place.place, "Madinet Mit Ghamr (Include Daqados), Mit Ghamr, Dakahlia · Dakahlia 2");
  assert.deepEqual(place.addressParts, ["Madinet Mit Ghamr (Include Daqados)", "Mit Ghamr", "Dakahlia"]);
  assert.equal(place.area, "Dakahlia 2");
  assert.deepEqual(shapeVisitsReportRow(source({ address: null, areaName: null })).addressParts, []);
  // A visit copied from the old CRM is stored at that day's midnight, which is no clock: it printed "00:00" until 24 Dec 2026.
  const copied = shapeVisitsReportRow(source({ capturedAt: "2026-10-25T21:00:00Z", copiedFromOldCrm: true, kind: null }));
  assert.equal(copied.time, "", "a copied visit has no time, on screen or in Excel");
  assert.equal(copied.visit, "Old CRM visit");
  assert.equal(visitsReportExportRows([copied])[0].time, "");
  // A visit the Super Admin enters without a time is filed at noon, which nobody recorded (owner, 24 Dec 2026: "Blank the time").
  for (const [season, day] of [["summer", "2026-10-20"], ["winter", "2026-12-15"]] as const) {
    const filed = missedVisitInstant(day, null, new Date("2026-12-24T12:00:00Z"), cairoOffsetMinutes).toISOString();
    const noTime = shapeVisitsReportRow(source({ capturedAt: filed, visitDate: day }));
    assert.equal(noTime.time, "", `${season}: a visit entered without a time prints none on screen`);
    assert.equal(visitsReportExportRows([noTime])[0].time, "", `${season}: nor in Excel`);
    const given = missedVisitInstant(day, 12 * 60 + 1, new Date("2026-12-24T12:00:00Z"), cairoOffsetMinutes).toISOString();
    assert.equal(shapeVisitsReportRow(source({ capturedAt: given, visitDate: day })).time, "12:01", `${season}: a time he gave is printed`);
  }
  // A phone's reading carries its seconds, so a real visit in the noon minute keeps its clock.
  assert.equal(shapeVisitsReportRow(source({ capturedAt: "2026-12-15T10:00:07.412Z" })).time, "12:00");
  assert.equal(shapeVisitsReportRow(source({ capturedAt: "2026-12-15T10:00:00.001Z" })).time, "12:00");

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
  const copiedDay = ["Pharmacy", "PM", "AM"].map((listType) => shapeVisitsReportRow(source({ copiedFromOldCrm: true, id: listType, listType })));
  assert.deepEqual(sortVisitsReportRows(copiedDay).map((entry) => entry.id), ["AM", "PM", "Pharmacy"], "a day with no clock reads AM, PM, Pharmacy");
  assert.deepEqual(countByList(rows), { AM: 1, PM: 4, Pharmacy: 1 });
  assert.equal(countsSentence(countByList(rows)), "AM 1 · PM 4 · Pharmacy 1");
  const options = brickOptions(rows);
  assert.deepEqual(options.map((option) => option.label), ["الرحمانيه", "كوم حماده", "No brick recorded"]);
  assert.deepEqual(options[1].counts, { AM: 1, PM: 1, Pharmacy: 0 });

  const komHamada = filterVisitsReportRows(rows, { brick: "كوم حماده", list: null });
  assert.deepEqual(komHamada.map((entry) => entry.id), ["b", "a"]);
  assert.deepEqual(filterVisitsReportRows(rows, { brick: "الرحمانيه", list: "PM" }).map((entry) => entry.id), ["c", "e"]);
  assert.deepEqual(filterVisitsReportRows(rows, { brick: NO_BRICK_KEY, list: null }).map((entry) => entry.id), ["f"]);

  // ── The day bands and the three figures: each list apart, and a customer seen twice is one customer ──
  const days = groupVisitsReportDays(rows);
  assert.deepEqual(days.map((day) => [day.date, day.rows.length]), [["2026-10-27", 1], ["2026-10-28", 2], ["2026-10-29", 1], ["2026-10-30", 1], ["2026-11-02", 1]]);
  assert.deepEqual(days[1].counts, { AM: 0, PM: 1, Pharmacy: 1 });
  assert.equal(dayCountsSentence(days[1].counts), "PM 1 · Pharmacy 1", "a day's zeros are left out, its lists never added");
  assert.deepEqual(groupVisitsReportDays([]), []);
  const twice = [
    shapeVisitsReportRow(source({ customerId: "c1", id: "x1" })),
    shapeVisitsReportRow(source({ customerId: "c1", id: "x2" })),
    shapeVisitsReportRow(source({ customerId: "c2", id: "x3" })),
    shapeVisitsReportRow(source({ customerId: "c3", id: "x4", listType: "AM" })),
  ];
  assert.deepEqual(
    listFigures(twice),
    { AM: { customers: 1, listed: 1, visits: 1 }, PM: { customers: 2, listed: 3, visits: 3 }, Pharmacy: { customers: 0, listed: 0, visits: 0 } },
    "two doctors of one name are two, one doctor seen twice is one",
  );

  // ── Every visit is listed, and only one that counts is in a figure (visitCountsAsVisit, the calendar's own rule) ──
  const planned = { isUnplanned: false, unplannedKind: null, unplannedStatus: null } as const;
  const offPlan = (unplannedStatus: "approved" | "manager_pending" | "refused") => ({ isUnplanned: true, unplannedKind: "out_of_plan", unplannedStatus }) as const;
  assert.equal(visitStanding(planned), null);
  assert.equal(visitStanding(offPlan("approved")), null);
  assert.equal(visitStanding(offPlan("manager_pending")), "waiting");
  assert.equal(visitStanding({ isUnplanned: true, unplannedKind: "out_of_plan", unplannedStatus: null }), "waiting", "an off-plan visit with no approval row yet waits");
  assert.equal(visitStanding(offPlan("refused")), "rejected");
  assert.equal(visitStanding({ isUnplanned: true, unplannedKind: "out_of_list", unplannedStatus: null }), null, "a visit outside the list waits on its customer, and is a visit");
  assert.equal(visitStanding({ ...planned, farHoldStatus: "refused" }), "rejected", "a visit rejected for where it was logged");
  assert.equal(visitStanding({ ...offPlan("approved"), farHoldStatus: "refused" }), "rejected", "whatever its off-plan approval says");
  assert.equal(visitStanding({ ...planned, copiedFromOldSystem: true, oldSystemKpiCounted: true }), null);
  assert.equal(visitStanding({ ...planned, copiedFromOldSystem: true, oldSystemKpiCounted: false }), "history");
  const mixed = [
    shapeVisitsReportRow(source({ id: "m1" })),
    shapeVisitsReportRow(source({ count: offPlan("manager_pending"), customerId: "c2", id: "m2" })),
    shapeVisitsReportRow(source({ count: { ...planned, farHoldStatus: "refused" }, customerId: "c3", id: "m3" })),
    shapeVisitsReportRow(source({ count: { ...planned, farHoldStatus: "refused" }, customerId: "c4", id: "m4", listType: "AM" })),
  ];
  assert.deepEqual(countByList(mixed), { AM: 0, PM: 1, Pharmacy: 0 }, "a rejected or a waiting visit is in no figure");
  assert.deepEqual(listFigures(mixed).PM, { customers: 1, listed: 3, visits: 1 });
  assert.equal(listFigures(mixed).AM.listed, 1, "and its list can still be opened");
  assert.deepEqual(brickOptions(mixed)[0].counts, { AM: 0, PM: 1, Pharmacy: 0 });
  assert.equal(groupVisitsReportDays(mixed)[0].rows.length, 4, "every one of them stays on the list");
  assert.equal(uncountedSentence(mixed), "Also listed, not counted: 1 waiting for approval · 2 rejected");
  assert.equal(uncountedSentence(twice), null);
  assert.deepEqual(visitsReportExportRows(mixed).map((entry) => entry.standing), ["", "Waiting for approval", "Rejected", "Rejected"], "the sheet says it on the row");

  // A chosen brick with no visit in the range is still named: "Every brick" over an empty list would be untrue.
  assert.equal(chosenBrickLabel(null, options), null);
  assert.equal(chosenBrickLabel("كوم حماده", options), "كوم حماده");
  assert.equal(chosenBrickLabel("دمنهور", options), "دمنهور");
  assert.equal(chosenBrickLabel(NO_BRICK_KEY, []), "No brick recorded");

  // ── The one-tap ranges: each inside the cap, none past today, a year's turn included ────────────────
  const ranges = Object.fromEntries(visitsReportPresets("2026-12-24").map((preset) => [preset.key, [preset.fromIso, preset.toIso]]));
  assert.deepEqual(ranges, {
    "last-7": ["2026-12-18", "2026-12-24"],
    "last-month": ["2026-11-01", "2026-11-30"],
    month: ["2026-12-01", "2026-12-24"],
    "three-months": ["2026-10-01", "2026-12-24"],
    today: ["2026-12-24", "2026-12-24"],
  });
  for (const today of ["2027-01-01", "2026-12-24", "2026-03-31", "2028-02-29", "2026-08-31"]) {
    for (const preset of visitsReportPresets(today)) {
      const parsed = resolveVisitsReportQuery({ from: preset.fromIso, person: "T-1", to: preset.toIso });
      assert.ok(parsed.ok, `${preset.label} on ${today} is a range the report accepts`);
      assert.ok(preset.toIso <= today, `${preset.label} on ${today} never runs past today`);
    }
  }
  assert.deepEqual(visitsReportPresets("2027-01-01").find((preset) => preset.key === "last-month")?.fromIso, "2026-12-01");
  assert.equal(visitsReportHref("/x", { brick: "", from: "2026-12-01", list: "PM", person: "T-1", to: "2026-12-24" }), "/x?from=2026-12-01&list=PM&person=T-1&to=2026-12-24", "an empty filter leaves the address");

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

  // ── A small team stands as one-tap names: the viewer first, nobody who left, and no row of names for a whole line ──
  const someone = (hrId: string, name: string, left: string | null = null): VisitsReportPerson => ({ areaName: null, hrId, jobTitle: null, left, lineName: null, name });
  const district = [someone("M-1", "Adel Rep"), someone("D-1", "Mona Manager"), someone("M-2", "Badr Gone", "Resigned on 20 Oct 2026")];
  assert.deepEqual(visitsReportTabs(district, "d-1"), [{ hrId: "D-1", label: "Mona Manager (you)" }, { hrId: "M-1", label: "Adel Rep" }]);
  assert.deepEqual(visitsReportTabs([someone("M-1", "Adel Rep")], "M-1"), [], "one person is no choice");
  assert.deepEqual(visitsReportTabs(Array.from({ length: VISITS_REPORT_TAB_MAX + 1 }, (_, index) => someone(`M-${index}`, `Rep ${index}`)), null), []);

  // ── Whose visits: a rep his own and nobody else's, a district manager his team (owner, 24 Dec 2026) ────────────
  const accessOf = (role: string, viewerHrId: string) =>
    ({
      panels: { attendance: false, expenses: false, leave: false },
      role,
      scope: resolveDoctorCoverageScope({ employees: company, role, viewerHrId }),
      viewerHrId,
    }) as FieldActivityAccess;
  const opens = (role: string, viewerHrId: string) => company.map((entry) => entry.hrId).filter((hrId) => canOpenSubject(accessOf(role, viewerHrId), hrId));
  assert.deepEqual(opens("Medical Rep", "M-1"), ["M-1"], "a rep opens himself: not his manager, not a colleague, not a rep who left");
  assert.deepEqual(opens("District Manager", "D-1"), ["D-1", "M-1"], "a district manager opens himself and his own rep");
  assert.equal(readsOwnVisits({ role: "Medical Rep" }), true);
  assert.equal(readsOwnVisits({ role: "District Manager" }), false, "an acting manager keeps his team");

  // ── Reach: every role on the report's list gets a row in its own shell, the Medical Rep included ──────────────────
  const offeredTo = (role: string, mode: "admin" | "employee-portal") =>
    getNavigationSections(mode)
      .flatMap((section) => section.items)
      .filter((item) => item.href.endsWith("/visits-list"))
      .filter((item) => (!item.roles || item.roles.includes(role as never)) && !(item.excludedRoles ?? []).includes(role as never));
  for (const role of VISITS_REPORT_ROLES) {
    const mode = isPortalShellRole(role) ? "employee-portal" : "admin";
    const found = offeredTo(role, mode);
    assert.ok(found.length >= 1, `${role} has a Visits Report row in the ${mode} shell`);
    assert.ok(found.every((item) => item.href === (mode === "admin" ? "/admin/visits-list" : "/employee-portals/visits-list")), `${role}'s row points into its own shell`);
  }
  assert.equal(offeredTo("Employee", "employee-portal").length, 0, "nobody outside the list gets the row");
  // The portal rail is built by hand off its own flag: the catalog row alone would leave the report invisible there.
  for (const role of ["Medical Rep", "District Manager", "Regional Manager", "National Sales Manager", "Product Manager", "Group Product Manager"]) {
    assert.equal(resolveEmployeePortalNavVisibility(role, role as never).showVisitsReportTab, true, `${role}'s portal rail shows the Visits Report`);
  }
  assert.equal(resolveEmployeePortalNavVisibility("Marketing Manager", "Marketing Manager" as never).showVisitsReportTab, false);
  // Field Activity, the route and the clock against the clock, stays closed to him, and so does the managers' grant.
  assert.ok(isVisitsReportRole("Medical Rep") && !isFieldActivityRole("Medical Rep"));
  assert.equal(resolveEmployeePortalNavVisibility("Medical Rep", "Medical Rep" as never).showFieldActivityTab, false);
  assert.equal(younisGrant("Medical Rep"), "crm_visits");
  assert.ok((permissionMatrix["Medical Rep"].crm_visits ?? []).includes("read"), "he holds the grant he is read on");
  assert.ok(!(permissionMatrix["Medical Rep"].double_visit_analytics ?? []).includes("read"));

  const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  const route = read("app/api/admin/visits-list/export/route.ts");
  assert.match(route, /await assertPermission\(access, younisGrant\(access\.role\), "read"\)/, "the export asks for the same grant as the page");
  assert.match(route, /const resolved = await resolveVisitsReportAccess\(access\);/);
  assert.match(read("app/employee-portals/visits-list/page.tsx"), /const resolved = await resolveVisitsReportAccess\(access\);/);
  // CRM golden rule #1: the read asks for nothing that measures a rep, so no screen, file or later edit can print it.
  const columns = read("src/lib/visits-list/server.ts").match(/const VISIT_COLUMNS =([\s\S]*?);/)?.[1] ?? "";
  assert.match(columns, /captured_at/, "the column list was found");
  assert.ok(!/distance|location_flag|accuracy|dwell|form_open|skew|offline|photo|capture_source|\blat\b|\blon\b/.test(columns), "no distance, flag, accuracy, dwell or capture timing is read");
  // AM, PM and Pharmacy are never one total: on screen, on the sheet or in the audit line.
  for (const source of [route, read("src/components/visits-list/visits-report-screen.tsx")]) {
    assert.ok(!/rows\.length\} visits/.test(source), "no figure adds the three lists");
  }
}
