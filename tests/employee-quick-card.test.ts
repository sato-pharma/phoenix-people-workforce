import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  findEmployeeQuickCards,
  QUICK_CARD_LIMIT,
  toQuickCard,
  type EmployeeQuickCardSource,
} from "../src/lib/employees/quick-card.ts";
import { stripComments } from "./support/comment-strip.ts";

// The admin topbar's employee quick card (owner, 9 Dec 2026). Two promises:
//
//   1. IT FINDS THE RIGHT PERSON — by HR ID however it is typed, by any part of the name, current
//      staff ahead of leavers — and says how long they have served without guessing.
//   2. IT CARRIES NO PAY AND NO ID NUMBER. A directory row holds salaries, the bank account and
//      the national ID; a card is built field by field, and a field that is not in the list below
//      never reaches the browser. The work email and the mobile ARE on it, as links (owner, 9 Dec
//      2026: "show email and mobile number clickable"); the personal email is not.

const SOURCE_ROOT = new URL("../", import.meta.url);

function source(path: string): string {
  return stripComments(readFileSync(fileURLToPath(new URL(path, SOURCE_ROOT)), "utf8"));
}

const TODAY = "2026-12-09";

function row(overrides: Partial<EmployeeQuickCardSource> & { hrId: string; fullName: string }): EmployeeQuickCardSource {
  return {
    areaName: null,
    departmentName: null,
    displayName: overrides.fullName,
    employmentStatus: "active",
    hireDate: null,
    jobTitle: null,
    lastWorkingDate: null,
    lineName: null,
    managerName: null,
    mobileNumber: null,
    nickname: null,
    probationEndDate: null,
    resignationDate: null,
    workEmail: null,
    ...overrides,
  };
}

export function runEmployeeQuickCardTests() {
  // ── 1. A card holds these fields and nothing else ───────────────────────────────────────────
  // The row below carries what a real directory row carries beside the card's fields. None of it
  // may come out the other side.
  const secret = {
    bankAccount: "EG380019000500000000263180002",
    basicSalary: 41_250,
    nationalId: "29001011234567",
    netSalary: 37_900,
    personalEmail: "someone@example.com",
  };
  const full = {
    ...row({
      areaName: "Heliopolis",
      departmentName: "Sales",
      employmentStatus: "active",
      fullName: "Mohamed Ali Hassan Ibrahim",
      hireDate: "2024-03-12",
      hrId: "CN-0013",
      jobTitle: "Medical Representative",
      lineName: "CNS",
      managerName: "Ahmed Samir",
      mobileNumber: "010 0123 4567",
      nickname: "Mohamed Ali",
      probationEndDate: "2027-01-03",
      workEmail: "mohamed.ali@satopharma.com",
    }),
    displayName: "Mohamed Ali",
    ...secret,
  } as EmployeeQuickCardSource;
  const card = toQuickCard(full, TODAY);
  assert.deepEqual(Object.keys(card).sort(), [
    "current",
    "displayName",
    "email",
    "emailHref",
    "hiredLabel",
    "hrId",
    "jobTitle",
    "managerName",
    "mobile",
    "mobileHref",
    "placeLabel",
    "probationLabel",
    "profileHref",
    "serviceLabel",
    "statusLabel",
  ], "a card is these fifteen fields — a new one is added here on purpose, never carried along with the row");
  const sent = JSON.stringify(card);
  for (const [field, value] of Object.entries(secret)) {
    assert.ok(!sent.includes(String(value)), `${field} never leaves the server on a quick card`);
  }
  assert.ok(!sent.includes("Hassan Ibrahim"), "the card shows the display name, never the legal full name");
  assert.deepEqual(card, {
    current: true,
    displayName: "Mohamed Ali",
    email: "mohamed.ali@satopharma.com",
    emailHref: "mailto:mohamed.ali@satopharma.com",
    hiredLabel: "Hired 12 March 2024",
    hrId: "CN-0013",
    jobTitle: "Medical Representative",
    managerName: "Ahmed Samir",
    mobile: "01001234567",
    mobileHref: "tel:01001234567",
    placeLabel: "Sales · CNS · Heliopolis",
    probationLabel: "Probation ends 3 January 2027",
    profileHref: "/employee-360/CN-0013",
    serviceLabel: "2 years 8 months",
    statusLabel: "Active",
  });

  // An Egyptian mobile is shown and dialled the way a person dials it, 01…: the leading 0 a spreadsheet
  // import ate (owner, 9 Dec 2026 — 71 of 127 active staff were stored as 1280955558) is put back, and
  // +20 or 0020 becomes 0. Another country's number keeps its + and is dialled as stored. A value with
  // too few digits to be a number, or an email that is not an address, shows nothing, not a dead link.
  const lostZero = toQuickCard(row({ fullName: "Z", hrId: "Z-1", mobileNumber: "1280955558" }), TODAY);
  assert.equal(lostZero.mobile, "01280955558", "the lost leading 0 is put back on the card");
  assert.equal(lostZero.mobileHref, "tel:01280955558", "and the call link dials it");
  assert.equal(toQuickCard(row({ fullName: "A", hrId: "A-1", mobileNumber: "+20 100-123-4567" }), TODAY).mobileHref, "tel:01001234567");
  const abroad = toQuickCard(row({ fullName: "F", hrId: "F-1", mobileNumber: "+44 20 7946 0958" }), TODAY);
  assert.equal(abroad.mobile, "+44 20 7946 0958");
  assert.equal(abroad.mobileHref, "tel:+442079460958");
  const junk = toQuickCard(row({ fullName: "B", hrId: "B-1", mobileNumber: "n/a", workEmail: "not an email" }), TODAY);
  assert.equal(junk.mobile, null);
  assert.equal(junk.mobileHref, null);
  assert.equal(junk.email, null);
  assert.equal(junk.emailHref, null);
  assert.equal(toQuickCard(row({ fullName: "C", hrId: "C-1", workEmail: "  c@satopharma.com " }), TODAY).emailHref, "mailto:c@satopharma.com");

  // A leaver's service runs to the last working day, never to today; a past probation is not shown.
  const leaver = toQuickCard(
    row({ employmentStatus: "resigned", fullName: "Sara Adel", hireDate: "2024-03-12", hrId: "PD-0010", lastWorkingDate: "2025-06-30", probationEndDate: "2024-06-12" }),
    TODAY,
  );
  assert.equal(leaver.current, false);
  assert.equal(leaver.statusLabel, "Resigned");
  assert.equal(leaver.serviceLabel, "1 year 3 months", "12 March 2024 to 30 June 2025");
  assert.equal(leaver.probationLabel, null);
  assert.equal(toQuickCard(row({ employmentStatus: "historical_payroll_record", fullName: "Old Record", hrId: "X-1" }), TODAY).statusLabel, "Past payroll record");
  assert.equal(toQuickCard(row({ employmentStatus: "historical_payroll_record", fullName: "Old Record", hrId: "X-1" }), TODAY).current, false);
  assert.equal(toQuickCard(row({ fullName: "New Joiner", hireDate: "2026-12-01", hrId: "N-1" }), TODAY).serviceLabel, "8 days", "in the first month the days are the answer");
  const bare = toQuickCard(row({ employmentStatus: null, fullName: "Bare Row", hrId: "B-1" }), TODAY);
  assert.equal(bare.hiredLabel, null, "no hire date on record is no line, never a guess");
  assert.equal(bare.serviceLabel, null);
  assert.equal(bare.placeLabel, null);
  assert.equal(bare.statusLabel, "Status not on record");

  // ── 2. Finding people ───────────────────────────────────────────────────────────────────────
  const rows: EmployeeQuickCardSource[] = [
    row({ fullName: "Omar Gawish", hrId: "B-10", jobTitle: "HR Manager" }),
    row({ fullName: "Bassem Tarek", hrId: "B-100" }),
    full,
    row({ fullName: "Mohamed Alaa", hrId: "CN-0020" }),
    row({ employmentStatus: "resigned", fullName: "Mohamed Ali Kamal", hrId: "CN-0002" }),
    row({ fullName: "Abdel-Rahman Fathy", hrId: "AI-0005" }),
    row({ fullName: "Nour Élsayed", hrId: "PD-0003" }),
  ];
  assert.deepEqual(findEmployeeQuickCards(rows, "b10", TODAY).map((entry) => entry.hrId)[0], "B-10", "an HR ID typed without its dash finds it first");
  assert.equal(findEmployeeQuickCards(rows, "B 10", TODAY)[0].hrId, "B-10");
  assert.deepEqual(findEmployeeQuickCards(rows, "cn-00", TODAY).map((entry) => entry.hrId).sort(), ["CN-0002", "CN-0013", "CN-0020"], "the start of an HR ID lists that range");
  assert.deepEqual(findEmployeeQuickCards(rows, "mohamed ali", TODAY).map((entry) => entry.hrId), ["CN-0013", "CN-0002"],
    "every word must match; the current one comes before the leaver with the same name");
  assert.deepEqual(findEmployeeQuickCards(rows, "moh ala", TODAY).map((entry) => entry.hrId), ["CN-0020"], "the start of each word is enough");
  assert.deepEqual(findEmployeeQuickCards(rows, "abdel rahman", TODAY).map((entry) => entry.hrId), ["AI-0005"], "a dash in a name is a space to the search");
  assert.deepEqual(findEmployeeQuickCards(rows, "elsayed", TODAY).map((entry) => entry.hrId), ["PD-0003"], "an accent never hides a name");
  assert.deepEqual(findEmployeeQuickCards(rows, "o", TODAY), [], "one letter is not a search");
  assert.deepEqual(findEmployeeQuickCards(rows, "zzz", TODAY), []);
  const many = Array.from({ length: 20 }, (_, index) => row({ fullName: `Ahmed Number ${index}`, hrId: `A-${index}` }));
  assert.equal(findEmployeeQuickCards(many, "ahmed", TODAY).length, QUICK_CARD_LIMIT, "at most eight cards");
  assert.equal(QUICK_CARD_LIMIT, 8);

  // ── 3. The route and the panel ──────────────────────────────────────────────────────────────
  const route = source("app/api/employees/quick-card/route.ts");
  assert.match(route, /if \(!\(await canReadEmployeeDirectory\(access\)\)\) \{\s*await assertPermission\(access, "employees", "read"\);\s*\}/,
    "the same read check as GET /api/employees");
  assert.match(route, /filterEmployeeDirectoryForAccess\(await getEmployeeDirectory\(\), access\)/, "a seat finds only the people its directory shows it");
  assert.match(route, /results: findEmployeeQuickCards\(employees, query, deskCalendarTodayIso\(\)\)/, "and only cards leave, never rows");
  assert.doesNotMatch(route, /NextResponse\.json\(\s*filterEmployeeDirectoryForAccess|NextResponse\.json\(\s*employees/, "the directory itself is never sent");
  const panel = source("src/components/layout/employee-quick-card-panel.tsx");
  assert.match(panel, /fetch\(`\/api\/employees\/quick-card\?q=\$\{encodeURIComponent\(trimmed\)\}`/);
  assert.doesNotMatch(panel, /["'`]\/api\/employees["'`?]/, "the panel never asks for the full directory, which carries pay");
  assert.match(panel, /href=\{card\.emailHref\}/, "the email is a link that opens the mail app");
  assert.match(panel, /href=\{card\.mobileHref\}/, "the mobile is a link a phone dials");
  assert.match(panel, /controller\.abort\(\);/, "a newer keystroke cancels the older search, so an old answer never lands over a new one");
}
