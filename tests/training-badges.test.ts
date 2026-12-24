import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { badgeDayLabel } from "../src/lib/badges/badge-day.ts";
import { BADGE_ACHIEVEMENTS, isBadgeAchievementId, trainingBadgeTitle } from "../src/lib/badges/open-badges.ts";
import { pvSheetDayLabel, pvSheetIsoDay, pvTrainingBadgeCandidates, pvTrainingBadgeTitle } from "../src/lib/badges/pv-training-badges.ts";
import { mergeTrainingRows, pvSheetRows, type TrainingPassRow } from "../src/lib/badges/training-pass-list.ts";
import { normalizeTrainingTitle, parseTrainingPass, TRAINING_PASS_MAX_PEOPLE } from "../src/lib/badges/training-pass-rules.ts";
import { PV_TRAINING_SHEETS, type PvTrainingSheet } from "../src/lib/pv-training/training-sheets.ts";

// The "Training passed" badge (owner, 15 Dec 2026): earned by BOTH an HR-recorded pass on
// /admin/training-passes and the signed pharmacovigilance training sheets — his "both".

const TODAY = "2026-12-15";

function parseTests() {
  const ok = parseTrainingPass({ hrIds: ["CN-0013", " CN-0013 ", "PD-0010", 7], passedOn: "2026-12-14", trainingTitle: "  Cardiology   product training " }, TODAY);
  assert.ok(ok.ok, "a named training, a past day and people is a valid save");
  if (ok.ok) {
    assert.equal(ok.value.trainingTitle, "Cardiology product training", "spaces collapse so the same training is one name");
    assert.deepEqual(ok.value.hrIds, ["CN-0013", "PD-0010"], "a repeated person and a non-string are dropped, never a second pass");
  }
  assert.equal(normalizeTrainingTitle(42), "");

  const refused = (raw: Parameters<typeof parseTrainingPass>[0]) => {
    const result = parseTrainingPass(raw, TODAY);
    assert.equal(result.ok, false, `refused: ${JSON.stringify(raw)}`);
  };
  refused({ hrIds: ["CN-0013"], passedOn: TODAY, trainingTitle: "ab" });
  refused({ hrIds: ["CN-0013"], passedOn: TODAY, trainingTitle: "x".repeat(121) });
  refused({ hrIds: ["CN-0013"], passedOn: "2026-12-16", trainingTitle: "Cardiology" });
  refused({ hrIds: ["CN-0013"], passedOn: "2026-02-31", trainingTitle: "Cardiology" });
  refused({ hrIds: [], passedOn: TODAY, trainingTitle: "Cardiology" });
  refused({ hrIds: "CN-0013", passedOn: TODAY, trainingTitle: "Cardiology" });
  refused({ hrIds: Array.from({ length: TRAINING_PASS_MAX_PEOPLE + 1 }, (_, i) => `X-${i}`), passedOn: TODAY, trainingTitle: "Cardiology" });

  assert.ok(parseTrainingPass({ hrIds: ["A"], passedOn: TODAY, trainingTitle: "Cardiology" }, TODAY).ok, "today itself may be recorded");
}

function badgeTitleTests() {
  assert.equal(badgeDayLabel("2026-12-14"), "14 Dec 2026");
  assert.equal(badgeDayLabel("2026-02-31"), null, "an impossible day is never shown as a real one");
  assert.equal(trainingBadgeTitle(" Cardiology  product training ", "2026-12-14"), "Cardiology product training, 14 Dec 2026");
  assert.ok(isBadgeAchievementId("training-passed"));
  assert.ok(isBadgeAchievementId("pv-training-completed"));
  assert.equal(isBadgeAchievementId("toString"), false, "an inherited key is not an achievement");
  assert.match(BADGE_ACHIEVEMENTS["pv-training-completed"].name, /completed/i, "a PV sheet is attendance, so the badge says completed, never passed");
  assert.doesNotMatch(BADGE_ACHIEVEMENTS["pv-training-completed"].name, /passed/i);
}

function pvTests() {
  assert.equal(pvSheetDayLabel("Wednesday, 25 February 2026"), "25 Feb 2026");
  assert.equal(pvSheetDayLabel(" no date "), "no date");

  const sheet = (serial: string, attendees: PvTrainingSheet["attendees"]): PvTrainingSheet => ({
    attendees,
    date: "Wednesday, 25 February 2026",
    location: "Cairo",
    page: 1,
    serial,
    time: "10:00",
    title: "Pharmacovigilance awareness",
  });
  const candidates = pvTrainingBadgeCandidates([
    sheet("01/2026", [
      { hrId: "CN-0013", name: "Nermeen Hatab", title: "Medical Representative" },
      { hrId: null, name: "Unmatched Name", title: "Medical Representative" },
    ]),
    sheet("01/2026", [{ hrId: "cn-0013", name: "Nermeen Hawas", title: "Medical Representative" }]),
    sheet("02/2026", [{ hrId: "CN-0013", name: "Nermeen Hatab", title: "Medical Representative" }]),
  ]);
  assert.deepEqual(
    candidates.map((c) => `${c.sourceId}|${c.hrId}`),
    ["01/2026|CN-0013", "02/2026|CN-0013"],
    "one badge per person per session; an unmatched name earns nothing",
  );
  assert.equal(candidates[0].title, "Pharmacovigilance awareness, 25 Feb 2026");
  assert.equal(pvTrainingBadgeTitle({ date: "Wednesday, 25 February 2026", title: " PV " }), "PV, 25 Feb 2026");

  const real = pvTrainingBadgeCandidates(PV_TRAINING_SHEETS);
  assert.ok(real.length > 0, "the real sheets carry matched attendees");
  assert.ok(real.every((c) => c.hrId && c.sourceId && c.title), "every real candidate names a person, a session and a title");
}

// The PV badges on the Training Passes list (owner, 15 Dec 2026: "show the PV badges on the Training Passes screen").
function pvListTests() {
  assert.equal(pvSheetIsoDay("Wednesday, 25 February 2026"), "2026-02-25");
  assert.equal(pvSheetIsoDay("Sunday, 1 March 2026"), "2026-03-01", "a one-digit day is padded so it sorts");
  assert.equal(pvSheetIsoDay("sometime"), null);

  const sheet: PvTrainingSheet = {
    attendees: [], date: "Wednesday, 25 February 2026", location: "Cairo", page: 1, serial: "01/2026", time: "10:00", title: " PV awareness ",
  };
  const rows = pvSheetRows(
    [{ hr_id: "cn-0013", id: "badge-1", source_id: "01/2026" }, { hr_id: "ZZ-1", id: "badge-2", source_id: "99/2026" }],
    [{ full_name: "Nermeen Hatab", hr_id: "CN-0013", job_title: "Medical Representative" }],
    [sheet],
  );
  assert.deepEqual(rows[0], {
    badgeId: "badge-1", id: "badge-1", jobTitle: "Medical Representative", passedOn: "2026-02-25", personName: "Nermeen Hatab",
    recordedByName: null, source: "pv_sheet", trainingTitle: "PV awareness",
  }, "a PV badge shows its person by name, its session and the sheet's day, marked as from a sheet");
  assert.equal(rows[1].personName, "Not an employee", "a badge whose person left the master never shows an HR id");
  assert.equal(rows[1].trainingTitle, "Pharmacovigilance training 99/2026", "a serial no sheet names still says what it is");
  assert.equal(rows[1].passedOn, "");

  const hr: TrainingPassRow = { badgeId: null, id: "p1", jobTitle: null, passedOn: "2026-12-14", personName: "B", recordedByName: "Omar", source: "hr", trainingTitle: "Cardiology" };
  assert.deepEqual(mergeTrainingRows([hr], rows).map((row) => row.id), ["p1", "badge-1", "badge-2"], "newest day first, an unknown day last");

  const real = pvSheetRows(
    pvTrainingBadgeCandidates().map((c, i) => ({ hr_id: c.hrId, id: `b${i}`, source_id: c.sourceId })),
    [],
  );
  assert.ok(real.every((row) => /^\d{4}-\d{2}-\d{2}$/.test(row.passedOn)), "every real PV sheet's printed date reads as a day");
}

function wiringTests() {
  const migration = readFileSync("supabase/migrations/20261215013946_training_passes_and_badges.sql", "utf8");
  assert.match(migration, /enable row level security/, "the passes table is closed to the browser");
  assert.match(migration, /revoke all on table public\.employee_training_passes from public, anon, authenticated/);
  for (const id of Object.keys(BADGE_ACHIEVEMENTS)) {
    assert.ok(migration.includes(`'${id}'`), `the database accepts every achievement the code can issue: ${id}`);
  }

  const screen = readFileSync("src/components/admin/training-passes/training-passes-workspace.tsx", "utf8");
  assert.match(screen, /Signed PV training sheet/, "a PV row says where it came from");
  const server = readFileSync("src/lib/badges/training-passes.ts", "utf8");
  assert.match(server, /\.eq\("achievement", "pv-training-completed"\)[\s\S]*?\.is\("revoked_at", null\)/, "the list reads the PV badges and never a revoked one");
  const valueImports = screen.split("\n").filter((line) => /^import (?!type )/.test(line)).join("\n");
  assert.doesNotMatch(valueImports, /@\/lib\/badges\/(open-badges|training-passes|issue)"/, "the browser never imports the signing code or the database code (type imports aside)");
  assert.match(screen, /^import type \{[^}]*\} from "@\/lib\/badges\/training-passes";$/m, "the database module is reached by its types alone");
  const rules = readFileSync("src/lib/badges/training-pass-rules.ts", "utf8");
  assert.doesNotMatch(rules, /open-badges|node:crypto/, "the rules the screen imports stay free of node:crypto");

  const route = readFileSync("app/api/employees/training-passes/route.ts", "utf8");
  assert.match(route, /assertPermission\(access, "employees", "read"\)/, "reading needs employees:read");
  assert.match(route, /assertPermission\(access, "employees", "update"\)/, "recording needs employees:update");
  assert.match(route, /assertSameOriginMutation\(request\)/, "recording refuses a cross-site post");

  const nav = readFileSync("src/config/system-navigation.ts", "utf8");
  assert.match(nav, /href: "\/admin\/training-passes"/, "the screen is offered under People Management");
}

export function runTrainingBadgesTests() {
  parseTests();
  badgeTitleTests();
  pvTests();
  pvListTests();
  wiringTests();
}
