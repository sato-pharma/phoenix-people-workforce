import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

import type { PhoenixRole } from "../src/lib/auth/permissions.ts";
import {
  describeRepDevelopmentFilters,
  parseRepDevelopmentFilters,
  parseRepDevelopmentSort,
  repDevelopmentExportColumns,
  repDevelopmentExportColumnsFor,
  repDevelopmentExportRow,
  repDevelopmentFilterQuery,
  repDevelopmentFilterValues,
  repDevelopmentHref,
  repDevelopmentModuleLinks,
  repDevelopmentNeighbours,
  repDevelopmentRowMatches,
  sortRepDevelopmentRows,
  type RepDevelopmentLinkGrants,
} from "../src/lib/coaching/rep-development/links.ts";

// FINDING A REP, AND THE DOORS ONTO THE MODULES AROUND REP DEVELOPMENT (owner, 9 Dec 2026: "combo
// boxes for searches, filters, links to needed modules … functional, usable, and easy"). A door is
// offered only where the viewer holds the destination's permission AND its own navigation row names
// his role; the Medical Rep the forms are about is offered none, because the Team Coaching Skills
// Survey is never shown to the person rated. Every address a door names must be a real page.

const everything: RepDevelopmentLinkGrants = { coaching: true, employeeProfile: true, kpis: true, skillsSurvey: true };
const nothing: RepDevelopmentLinkGrants = { coaching: false, employeeProfile: false, kpis: false, skillsSurvey: false };

function doors(variant: "portal" | "admin", role: PhoenixRole, extra: { isRep?: boolean; repHrId?: string; grants?: RepDevelopmentLinkGrants } = {}) {
  return repDevelopmentModuleLinks({ grants: extra.grants ?? everything, isRep: extra.isRep ?? false, repHrId: extra.repHrId, role, variant });
}

/** The page file behind an address, with one person's id standing in the [hrId] folder. */
function pageFor(href: string, repHrId: string | null): string | null {
  let path = href.split("?")[0];
  if (repHrId) path = path.replace(`/${encodeURIComponent(repHrId)}`, "/[hrId]");
  const candidates = path.startsWith("/employee-portals/")
    ? [`../app${path}/page.tsx`]
    : [`../app/(admin)${path}/page.tsx`, `../app${path}/page.tsx`];
  return candidates.find((candidate) => existsSync(new URL(candidate, import.meta.url))) ?? null;
}

function runDoors() {
  assert.deepEqual(doors("portal", "Medical Rep", { isRep: true }), [], "the Medical Rep the forms are about is offered no door");
  assert.deepEqual(doors("admin", "Super Admin", { isRep: true }), [], "the rule is the viewer being the subject, whatever his role");
  assert.deepEqual(doors("portal", "District Manager", { grants: nothing }), [], "no permission, no door");

  const keys = (variant: "portal" | "admin", role: PhoenixRole) => doors(variant, role).map((link) => link.key);
  assert.deepEqual(keys("portal", "District Manager"), ["employee360", "skillsSurvey", "kpis", "coachingReports"]);
  assert.deepEqual(
    keys("portal", "Regional Manager"),
    ["employee360", "skillsSurvey", "kpis"],
    "the Regional Manager's portal has no coaching-reports row, so he is offered no door to one",
  );
  assert.equal(
    doors("portal", "Training Manager").find((link) => link.key === "coachingReports")?.href,
    "/employee-portals/training-manager/field-coaching",
    "the Training Manager's coaching reports are her own page",
  );
  assert.equal(doors("portal", "District Manager").find((link) => link.key === "coachingReports")?.href, "/employee-portals/coaching");
  assert.deepEqual(keys("admin", "CEO"), ["employee360", "skillsSurvey", "kpis", "coachingReports"]);
  assert.equal(
    doors("admin", "Training Manager").some((link) => link.key === "kpis"),
    false,
    "the admin KPIs row names the Super Admin, the SFE Manager and the CEO only",
  );
  assert.equal(
    doors("portal", "District Manager", { grants: { ...everything, skillsSurvey: false } }).some((link) => link.key === "skillsSurvey"),
    false,
    "a role the row names still needs the permission",
  );

  const forRep = doors("portal", "District Manager", { repHrId: "CN-0013" });
  assert.equal(forRep.find((link) => link.key === "employee360")?.href, "/employee-portals/employee-360/CN-0013", "Employee 360 opens on that rep");
  assert.equal(forRep.find((link) => link.key === "skillsSurvey")?.href, "/employee-portals/coaching-skills-survey/CN-0013");
  assert.equal(forRep.find((link) => link.key === "kpis")?.href, "/employee-portals/kpis", "KPIs has no page per person, so it opens on its list");
  assert.equal(doors("admin", "CEO", { repHrId: "A B/1" }).find((link) => link.key === "employee360")?.href, "/employee-360/A%20B%2F1", "an id is encoded into the address");

  // Every door, for every shell and reader, leads to a page that exists.
  const readers: PhoenixRole[] = ["District Manager", "Regional Manager", "National Sales Manager", "Training Manager", "SFE Manager", "CEO", "Super Admin"];
  for (const variant of ["portal", "admin"] as const) {
    for (const role of readers) {
      for (const repHrId of [null, "CN-0013"]) {
        for (const link of doors(variant, role, { repHrId: repHrId ?? undefined })) {
          assert.ok(pageFor(link.href, repHrId), `${link.label} (${variant}, ${role}) names ${link.href}, which is not a page`);
          assert.ok(link.label && link.note, `${link.key} carries a label and a note`);
        }
      }
    }
  }
}

function runFilters() {
  const row = (lineName: string, managerName: string, count: number, competency = "notStarted", appraisal = "notStarted") => ({
    appraisal: { status: appraisal },
    coaching: { count },
    competency,
    districtName: "Cairo",
    lineName,
    managerName,
    next: null,
  });
  const cns = row("CNS", "Mona", 0);
  const pedia = row("Pedia", "Hany", 2, "waitingForRep", "shared");

  assert.equal(repDevelopmentRowMatches(cns, {}), true, "no filter, every rep");
  assert.equal(repDevelopmentRowMatches(cns, { line: "Pedia" }), false);
  assert.equal(repDevelopmentRowMatches(pedia, { line: "Pedia", manager: "Hany" }), true);
  assert.equal(repDevelopmentRowMatches(pedia, { line: "Pedia", manager: "Mona" }), false, "the filters narrow together");
  assert.equal(repDevelopmentRowMatches(cns, { coaching: "without" }), true, "the reps nobody has coached yet");
  assert.equal(repDevelopmentRowMatches(pedia, { coaching: "without" }), false);
  assert.equal(repDevelopmentRowMatches(pedia, { coaching: "with" }), true);
  assert.equal(repDevelopmentRowMatches(pedia, { competency: "waitingForRep" }), true);
  assert.equal(repDevelopmentRowMatches(pedia, { appraisal: "draft" }), false);
  assert.equal(repDevelopmentRowMatches(cns, { district: "Giza" }), false);

  // Overdue for a visit, by the days set in Settings: the row carries the flag, the filter reads it.
  const late = { ...pedia, coaching: { count: 2, overdue: true } };
  assert.equal(repDevelopmentRowMatches(late, { coaching: "overdue" }), true);
  assert.equal(repDevelopmentRowMatches(pedia, { coaching: "overdue" }), false, "a row with no flag is not overdue");
  assert.equal(repDevelopmentRowMatches(late, { coaching: "overdue", line: "CNS" }), false, "it narrows with the other filters");
  assert.deepEqual(parseRepDevelopmentFilters((key) => new URLSearchParams("coaching=overdue").get(key)), { coaching: "overdue" });

  const address = new URLSearchParams("line=CNS&coaching=sometimes&manager=%20&appraisal=shared&page=3");
  assert.deepEqual(
    parseRepDevelopmentFilters((key) => address.get(key)),
    { appraisal: "shared", line: "CNS" },
    "an unknown coaching value and an empty manager are dropped; a key that is no filter is never read",
  );
  assert.equal(repDevelopmentFilterQuery({ appraisal: "shared", line: "CNS" }), "line=CNS&appraisal=shared", "one fixed order, so one list has one address");
  assert.equal(repDevelopmentFilterQuery({}, 2026), "year=2026", "the year is kept when it is not the latest");
  assert.equal(repDevelopmentFilterQuery({}), "");
  assert.deepEqual(
    parseRepDevelopmentFilters((key) => new URLSearchParams(repDevelopmentFilterQuery({ coaching: "without", district: "New Cairo" })).get(key)),
    { coaching: "without", district: "New Cairo" },
    "what the list writes in the address is what it reads back",
  );

  assert.deepEqual(repDevelopmentFilterValues(["Pedia", null, "CNS", " ", "Pedia", undefined]), ["CNS", "Pedia"], "each value once, A to Z, no blanks");
}

function runOrderAndNeighbours() {
  const rep = (name: string, count: number, average: number | null, lastVisitDate: string | null) => ({
    coaching: { average, count, lastVisitDate },
    name,
  });
  const rows = [rep("Zeinab", 3, 3.5, "2026-11-20"), rep("Ahmed", 0, null, null), rep("Mariam", 3, 2.25, "2026-09-02"), rep("Basma", 1, 4, "2026-12-01")];
  const names = (sort: Parameters<typeof sortRepDevelopmentRows>[1]) => sortRepDevelopmentRows(rows, sort).map((entry) => entry.name);

  assert.deepEqual(names("name"), ["Ahmed", "Basma", "Mariam", "Zeinab"]);
  assert.deepEqual(names("fewestReports"), ["Ahmed", "Basma", "Mariam", "Zeinab"], "a tie on the count falls back to the name");
  assert.deepEqual(names("lowestAverage"), ["Ahmed", "Mariam", "Zeinab", "Basma"], "a rep with no average comes first: he is the one to look at");
  assert.deepEqual(names("longestSinceVisit"), ["Ahmed", "Mariam", "Zeinab", "Basma"], "a rep never visited comes first");
  assert.equal(rows[0].name, "Zeinab", "the list it was given is left as it was");

  assert.equal(parseRepDevelopmentSort("lowestAverage"), "lowestAverage");
  assert.equal(parseRepDevelopmentSort("constructor"), "name", "an inherited key is no order");
  assert.equal(parseRepDevelopmentSort(null), "name");

  const reps = [{ hrId: "A" }, { hrId: "B" }, { hrId: "C" }];
  assert.deepEqual(repDevelopmentNeighbours(reps, "B"), { next: { hrId: "C" }, position: 2, previous: { hrId: "A" } });
  assert.deepEqual(repDevelopmentNeighbours(reps, "A"), { next: { hrId: "B" }, position: 1, previous: null }, "the first rep has no Previous");
  assert.deepEqual(repDevelopmentNeighbours(reps, "C"), { next: null, position: 3, previous: { hrId: "B" } });
  assert.deepEqual(
    repDevelopmentNeighbours(reps, "X"),
    { next: null, position: null, previous: null },
    "a rep who is not in the list (no longer active) has no neighbours and no position",
  );

  assert.equal(repDevelopmentHref("/x/CN-1", {}), "/x/CN-1", "the first form and the latest year are the bare address");
  assert.equal(repDevelopmentHref("/x/CN-1", { tab: "appraisal", year: 2026 }), "/x/CN-1?tab=appraisal&year=2026");
  assert.equal(repDevelopmentHref("/x/CN-1", { tab: "coaching" }), "/x/CN-1");
}

// THE LIST AS AN EXCEL SHEET (owner, 9 Dec 2026: "export filtered list to Excel"). What is saved is
// what is showing, the sheet says which filters made it, and a figure that does not exist is an empty
// cell, never a zero.
function runTheSheet() {
  assert.equal(describeRepDevelopmentFilters({}, 2026), "No filter: every Medical Representative the reader can open");
  assert.equal(
    describeRepDevelopmentFilters({ action: "mine", appraisal: "shared", coaching: "overdue", line: "CNS", manager: "Mona" }, 2026),
    "Filters: Line: CNS; District Manager: Mona; Field Coaching Report: visit overdue; Performance Appraisal: Shared with the rep; Next step: waiting for the person who saved this file",
    "every filter in words, statuses as the screen writes them, and 'waiting for you' as whose it was",
  );
  assert.match(describeRepDevelopmentFilters({ coaching: "without" }, 2026), /no report yet in 2026$/);
  assert.match(describeRepDevelopmentFilters({ action: "rateSurvey" }, 2026), /^Filters: Next step: Rate the /);
  assert.match(describeRepDevelopmentFilters({ action: "none" }, 2026), /Next step: nothing waiting$/);

  const keys = repDevelopmentExportColumns.map((column) => column.key);
  assert.deepEqual(keys, [
    "name",
    "line",
    "district",
    "manager",
    "reports",
    "average",
    "lastVisit",
    "daysSinceVisit",
    "overdue",
    "competency",
    "appraisal",
    "finalRating",
    "rating",
    "nextStep",
  ]);
  assert.deepEqual(
    repDevelopmentExportColumns.filter((column) => column.numeric && !column.excludeFromTotal).map((column) => column.key),
    ["reports"],
    "an average, a rating and a count of days are never added down the rows; only the reports are",
  );

  assert.equal(repDevelopmentExportColumnsFor(true), repDevelopmentExportColumns, "the whole sheet where the appraisal is open");
  assert.deepEqual(
    repDevelopmentExportColumnsFor(false).map((column) => column.key),
    keys.filter((key) => !["appraisal", "finalRating", "rating"].includes(key)),
    "without the appraisal and its two ratings where it is closed to the viewer",
  );

  const full = repDevelopmentExportRow({
    appraisal: { finalRating: 3.4, provisional: true, rating: "Meets expectations", status: "shared" },
    coaching: { average: 3.25, count: 2, daysSinceVisit: 45, lastVisitDate: "2026-10-25", overdue: true },
    competency: "waitingForRep",
    districtName: "Cairo",
    lineName: "CNS",
    managerName: "Mona",
    name: "Rami",
    next: { label: "Write the next coaching report", owner: "manager" },
  });
  assert.deepEqual(Object.keys(full).sort(), [...keys].sort(), "a row has exactly the sheet's columns");
  assert.deepEqual(full, {
    appraisal: "Shared with the rep",
    average: 3.25,
    competency: "Waiting for the rep",
    daysSinceVisit: 45,
    district: "Cairo",
    finalRating: 3.4,
    lastVisit: "2026-10-25",
    line: "CNS",
    manager: "Mona",
    name: "Rami",
    nextStep: "District Manager: Write the next coaching report",
    overdue: "Overdue",
    rating: "Meets expectations (provisional)",
    reports: 2,
  });
  const empty = repDevelopmentExportRow({
    appraisal: { finalRating: null, provisional: false, rating: null, status: "notStarted" },
    coaching: { average: null, count: 0, lastVisitDate: null },
    competency: "notStarted",
    districtName: null,
    lineName: null,
    managerName: null,
    name: "Nour",
    next: null,
  });
  assert.deepEqual(
    [empty.average, empty.daysSinceVisit, empty.finalRating, empty.overdue, empty.rating, empty.nextStep, empty.reports],
    [null, null, null, "", "", "Nothing waiting", 0],
    "a figure that does not exist is an empty cell, never a zero; the count of reports is a real zero",
  );

  const finder = readFileSync(new URL("../src/components/coaching/rep-development/rep-development-finder.tsx", import.meta.url), "utf8");
  assert.match(finder, /rows: visible\.map\(\(rep\) => repDevelopmentExportRow\(rep\)\),/, "the sheet is the rows showing, in the order showing");
  assert.match(finder, /describeRepDevelopmentFilters\(filters, year\),/, "and it says which filters made it");
  assert.match(finder, /await downloadXlsxExport\(\{\s+columns: repDevelopmentExportColumnsFor\(appraisalOpen\),/, "through the house Excel export");
  assert.match(
    finder,
    /\{overdueDays !== null \? <option value="overdue">/,
    "the overdue filter is offered only while the flag is on in Settings",
  );
}

function runTheScreensUseTheRules() {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  const service = read("../src/lib/coaching/rep-development/service.ts");
  assert.match(
    service,
    /isRep: !canOpenRepDevelopmentTeam\(access\) \|\| isRepDevelopmentSubject\(access, options\.repHrId\),/,
    "the service tells the rule when the viewer is the rep, so he is offered no door",
  );
  assert.match(service, /reps: isRep \? \[\] : readableRepOptions\(access, directory\),/, "the rep himself is sent nobody else's name for the switcher");
  assert.match(
    service,
    /function readableRepOptions\([\s\S]*?isActive\(person\) && isRepDevelopmentRep\(person\) && canReadRepAsManager\(access, person, chainIndex\)/,
    "the switcher lists only the reps this viewer may read",
  );

  const finder = read("../src/components/coaching/rep-development/rep-development-finder.tsx");
  assert.match(finder, /^"use client";/, "the finder holds state, so it is the client part");
  assert.match(finder, /repDevelopmentRowMatches\(rep, filters\)/, "the list filters by the pure rule");
  assert.match(finder, /sortRepDevelopmentRows\(/, "and orders by the pure rule");
  assert.match(finder, /window\.history\.replaceState\(/, "a filter changes the address without asking the server for the page again");
  assert.equal((finder.match(/<SearchableSelect/g) ?? []).length >= 9, true, "the finder, the order, seven filters and the switcher are the house combo box");
  assert.doesNotMatch(finder, /<select\b/, "never a bare select beside the house combo box");
  assert.doesNotMatch(finder, /overflow-x-auto|min-w-\[\d/, "the list fits its own width: no sideways scroll");

  for (const page of ["../app/(admin)/coaching/rep-development/page.tsx", "../app/employee-portals/rep-development/page.tsx"]) {
    const text = read(page);
    assert.match(text, /getRepDevelopmentModuleLinks\(access\)/, `${page} asks for the viewer's doors`);
    assert.match(text, /filters=\{parseRepDevelopmentFilters\(/, `${page} opens on the filters its address carries`);
  }
  for (const page of ["../app/(admin)/coaching/rep-development/[hrId]/page.tsx", "../app/employee-portals/rep-development/[hrId]/page.tsx"]) {
    assert.match(read(page), /getRepDevelopmentModuleLinks\(access, \{ repHrId: record\.rep\.hrId \}\)/, `${page} asks for the doors onto this rep`);
  }
  assert.match(
    read("../src/components/coaching/rep-development/rep-development-record.tsx"),
    /\{listHref && !record\.viewer\.isRep \? \(\s*<RepSwitcher /,
    "the rep himself is given no switcher",
  );
}

export function runRepDevelopmentLinksTests() {
  runDoors();
  runFilters();
  runOrderAndNeighbours();
  runTheSheet();
  runTheScreensUseTheRules();
}
