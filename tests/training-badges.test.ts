import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";

import { badgeDayLabel } from "../src/lib/badges/badge-day.ts";
import { linkedInAddHref } from "../src/lib/badges/my-badges.ts";
import { BADGE_ACHIEVEMENTS, isBadgeAchievementId, trainingBadgeTitle } from "../src/lib/badges/open-badges.ts";
import { pvSheetDayLabel, pvSheetIsoDay, pvTrainingBadgeCandidates, pvTrainingBadgeTitle } from "../src/lib/badges/pv-training-badges.ts";
import { mergeTrainingRows, pvSheetRows, type TrainingPassRow } from "../src/lib/badges/training-pass-list.ts";
import { normalizeTrainingTitle, parseTrainingPass, TRAINING_PASS_MAX_PEOPLE } from "../src/lib/badges/training-pass-rules.ts";
import { loadTrainingPassesView, recordTrainingPasses, TrainingPassError } from "../src/lib/badges/training-passes.ts";
import { PV_TRAINING_SESSIONS, type PvTrainingSheet } from "../src/lib/pv-training/training-sheets.ts";
import { withPostgrestStandIn, type Row } from "./support/postgrest-stand-in.ts";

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

function projectParseTests() {
  const project = parseTrainingPass({ hrIds: ["A"], kind: "project", passedOn: TODAY, trainingTitle: " Phoenix CRM   launch " }, TODAY);
  assert.deepEqual(project, { ok: true, value: { hrIds: ["A"], kind: "project", passedOn: TODAY, trainingTitle: "Phoenix CRM launch" } });
  const unnamed = parseTrainingPass({ hrIds: ["A"], kind: "project", passedOn: TODAY, trainingTitle: "" }, TODAY);
  assert.ok(!unnamed.ok && /project's name/.test(unnamed.error), "a project's refusal speaks of the project");
  const other = parseTrainingPass({ hrIds: ["A"], kind: "anything", passedOn: TODAY, trainingTitle: "Cardiology" }, TODAY);
  assert.ok(other.ok && other.value.kind === "training", "a kind the code does not know never becomes a project");
}

/** The Super Admin awards a finished project (owner, 26 Dec 2026: "Badges for projects"). */
export async function runProjectBadgeTests() {
  const { privateKey } = generateKeyPairSync("ed25519");
  const kept = process.env.OPEN_BADGES_SIGNING_KEY;
  process.env.OPEN_BADGES_SIGNING_KEY = privateKey.export({ format: "pem", type: "pkcs8" }) as string;
  const person = (hr_id: string, full_name: string, employment_status = "active"): Row => ({ employment_status, full_name, hr_id, job_title: "Tester", work_email: `${hr_id}@example.test` });
  const tables: Record<string, Row[]> = {
    employee_open_badges: [],
    employee_project_awards: [],
    employee_training_passes: [],
    employees: [person("ZZ-0001", "Test Person One"), person("ZZ-0002", "Test Person Two"), person("ZZ-0003", "Test Leaver", "resigned")],
  };
  const draft = { hrIds: ["ZZ-0001", "zz-0002"], kind: "project" as const, passedOn: "2026-12-20", trainingTitle: "Test project" };
  try {
    await withPostgrestStandIn({ tables }, async (seen) => {
      const first = await recordTrainingPasses(draft, "zz-0009");
      assert.deepEqual([first.recorded, first.badgesIssued, first.badgeFailures], [2, 2, 0]);
      assert.equal(tables.employee_training_passes.length, 0, "a project never lands among the training passes");
      assert.deepEqual(tables.employee_project_awards.map((row) => [row.hr_id, row.project_name, row.completed_on, row.awarded_by_hr_id]), [["ZZ-0001", "Test project", "2026-12-20", "ZZ-0009"], ["ZZ-0002", "Test project", "2026-12-20", "ZZ-0009"]]);
      const [badge] = tables.employee_open_badges;
      assert.deepEqual([badge.achievement, badge.source_type, badge.title], ["project-completed", "project_award", "Test project, 20 Dec 2026"]);

      const view = await loadTrainingPassesView();
      assert.deepEqual(view.passes.map((row) => [row.personName, row.source, row.trainingTitle, row.passedOn, Boolean(row.badgeId)]), [["Test Person One", "project", "Test project", "2026-12-20", true], ["Test Person Two", "project", "Test project", "2026-12-20", true]]);

      const writes = seen.filter((entry) => entry.kind === "write").length;
      await assert.rejects(recordTrainingPasses({ ...draft, hrIds: ["ZZ-0003"] }, "zz-0009"), TrainingPassError, "a person who has left is refused");
      assert.equal(seen.filter((entry) => entry.kind === "write").length, writes, "and nothing is written");
    });
  } finally {
    if (kept === undefined) delete process.env.OPEN_BADGES_SIGNING_KEY;
    else process.env.OPEN_BADGES_SIGNING_KEY = kept;
  }
  const line = new URL(linkedInAddHref({ achievement: "project-completed", id: "b1", issuedAt: "2026-12-26T10:00:00Z", title: "Test project, 20 Dec 2026" }));
  assert.equal(line.searchParams.get("name"), "Project completed: Test project");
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

  // The real sessions, each with one made-up name: who really signed is never a file in this repository.
  const each = pvTrainingBadgeCandidates(PV_TRAINING_SESSIONS.map(({ pages, ...session }) => ({ ...session, attendees: [{ hrId: "ZZ-0001", name: "Test Person", title: "Tester" }], page: pages[0] })));
  assert.equal(each.length, PV_TRAINING_SESSIONS.length, "every session gives its own badge");
  assert.ok(each.every((c) => c.hrId && c.sourceId && c.title), "every candidate names a person, a session and a title");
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
    PV_TRAINING_SESSIONS.map((session, i) => ({ hr_id: "ZZ-0001", id: `b${i}`, source_id: session.serial })),
    [],
  );
  assert.ok(real.every((row) => /^\d{4}-\d{2}-\d{2}$/.test(row.passedOn)), "every real PV sheet's printed date reads as a day");
}

function wiringTests() {
  const migration = readFileSync("supabase/migrations/20261215013946_training_passes_and_badges.sql", "utf8");
  // The newest migration to set the check decides what the database accepts.
  const accepted = readFileSync("supabase/migrations/20261226175137_project_badges.sql", "utf8").split("commit;")[0].split("begin;")[1];
  assert.match(accepted, /revoke all on table public\.employee_project_awards from public, anon, authenticated/);
  assert.match(accepted, /alter table public\.employee_project_awards enable row level security/);
  assert.match(migration, /enable row level security/, "the passes table is closed to the browser");
  assert.match(migration, /revoke all on table public\.employee_training_passes from public, anon, authenticated/);
  for (const id of Object.keys(BADGE_ACHIEVEMENTS)) {
    assert.ok(accepted.includes(`'${id}'`), `the database accepts every achievement the code can issue: ${id}`);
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
  assert.match(route, /kind === "project" && access\.role !== "Super Admin"\) throw new Error\("Forbidden:[\s\S]*recordTrainingPasses\(/, "a project is the Super Admin's alone to award, checked before anything is saved");
  assert.match(route, /assertSameOriginMutation\(request\)/, "recording refuses a cross-site post");

  const nav = readFileSync("src/config/system-navigation.ts", "utf8");
  assert.match(nav, /href: "\/admin\/training-passes"/, "the screen is offered under People Management");
}

export function runTrainingBadgesTests() {
  parseTests();
  projectParseTests();
  badgeTitleTests();
  pvTests();
  pvListTests();
  wiringTests();
}
