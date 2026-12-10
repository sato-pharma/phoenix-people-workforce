import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

import {
  GITHUB_SCHEDULER_WORST_GAP_HOURS,
  GITHUB_WORKFLOW_WATCHES,
  assessGithubWorkflows,
  buildGithubWorkflowMessage,
  parseLastGoodRead,
  parseTokenExpiry,
  tokenWarningDaysDue,
  type GithubWorkflowRead,
} from "../src/lib/observability/github-workflow-watch.ts";
import { findJobSchedule } from "../src/lib/observability/job-schedule.ts";

const NOW = Date.parse("2026-11-03T12:00:00Z");
const HOUR = 60 * 60 * 1000;

function allFresh(): GithubWorkflowRead[] {
  return GITHUB_WORKFLOW_WATCHES.map((watch) => ({
    file: watch.file,
    kind: "answered",
    lastSuccessAt: new Date(NOW - HOUR).toISOString(),
    tokenExpiresAt: null,
  }));
}

function assess(reads: GithubWorkflowRead[], previousDetail: string | null = null) {
  return assessGithubWorkflows({ firstSeenAt: "2026-10-01T00:00:00Z", nowMs: NOW, previousDetail, reads, tokenSet: true });
}

function replaced(file: string, read: GithubWorkflowRead): GithubWorkflowRead[] {
  return allFresh().map((candidate) => (candidate.file === file ? read : candidate));
}

/** Started by cron-job.org through a Phoenix route, never by GitHub's scheduler. */
const PHOENIX_DISPATCHED = ["deploy-drift-check.yml", "synthetic-journeys.yml"];

/**
 * Tight limits still on GitHub's schedule, each with its reason. The list only shrinks.
 * attendance-weekly-digest.yml settles attendance to payroll, so moving its clock is its own change: its
 * longest measured gap (22 hours) is over its 18-hour limit, so it can still alarm with nothing wrong.
 */
const KNOWN_TIGHT_ON_GITHUB_SCHEDULE: Record<string, string> = {
  "attendance-weekly-digest.yml": "settles attendance to payroll; its clock is moved in its own change",
};

export function runGithubWorkflowWatchTests() {
  // The table is every workflow that really has a schedule, plus the one Phoenix dispatches. A commented
  // `schedule:` line does not count: two workflows carry one as a warning never to add it back.
  const scheduled = readdirSync(".github/workflows")
    .filter((file) => file.endsWith(".yml"))
    .filter((file) => /^ {2}schedule:/m.test(readFileSync(`.github/workflows/${file}`, "utf8")));
  assert.deepEqual(
    GITHUB_WORKFLOW_WATCHES.map((watch) => watch.file).sort(),
    [...scheduled, ...PHOENIX_DISPATCHED].sort(),
    "a scheduled workflow missing from the watch can stop firing with nobody told",
  );

  // A LIMIT TIGHTER THAN GITHUB'S SCHEDULER KEEPS IS A FALSE ALARM (10 Dec 2026). deploy-drift-check.yml was
  // held to 6 hours on a 30-minute `schedule:` that GitHub started 53 times in 20 days, so "Deploy drift check
  // overdue" fired most days while every run succeeded. A watch under the measured worst gap must be on a
  // workflow Phoenix dispatches, never on one GitHub's scheduler drives.
  for (const watch of GITHUB_WORKFLOW_WATCHES) {
    const onGithubSchedule = scheduled.includes(watch.file);
    if (!onGithubSchedule || watch.maxAgeHours >= GITHUB_SCHEDULER_WORST_GAP_HOURS) continue;
    if (watch.file in KNOWN_TIGHT_ON_GITHUB_SCHEDULE) continue;
    assert.fail(
      `${watch.file} is on GitHub's own schedule with a ${watch.maxAgeHours}-hour limit, under the ${GITHUB_SCHEDULER_WORST_GAP_HOURS}-hour ` +
        "worst gap GitHub's scheduler leaves here, so it will raise \"overdue\" with nothing wrong. Dispatch it from Phoenix " +
        "(see app/api/cron/run-deploy-drift-check/route.ts) or give it a limit of at least the worst gap.",
    );
  }
  for (const file of Object.keys(KNOWN_TIGHT_ON_GITHUB_SCHEDULE)) {
    const watch = GITHUB_WORKFLOW_WATCHES.find((candidate) => candidate.file === file);
    assert.ok(
      watch && scheduled.includes(file) && watch.maxAgeHours < GITHUB_SCHEDULER_WORST_GAP_HOURS,
      `${file} no longer needs its place in KNOWN_TIGHT_ON_GITHUB_SCHEDULE: take it out, the list only shrinks`,
    );
  }
  for (const file of PHOENIX_DISPATCHED) {
    assert.ok(!scheduled.includes(file), `${file} is dispatched by Phoenix and must not carry a \`schedule:\` of its own as well`);
  }

  // THE NIGHT GAP (17 Nov 2026). The synthetic journeys fire only by day, so their limit must exceed the
  // longest gap between two dispatches, overnight included — an 8-hour limit against a 9-hour night
  // raised a false "overdue" every morning. The gap is read from the dispatcher's own schedule.
  const syntheticSchedule = findJobSchedule("phoenix-run-synthetic-journeys")?.schedule;
  assert.ok(syntheticSchedule, "the synthetic journeys dispatcher must stay declared in job-schedule.ts");
  const [minuteField, hourField, ...restFields] = syntheticSchedule.split(/\s+/);
  assert.match(minuteField, /^\d+$/, "the gap check expects one fixed minute");
  assert.deepEqual(restFields, ["*", "*", "*"], "the gap check expects a daily schedule");
  const hours = hourField.split(",").map(Number).sort((a, b) => a - b);
  assert.ok(hours.length > 0 && hours.every(Number.isInteger), `cannot read the hours of ${syntheticSchedule}`);
  const longestGapHours = Math.max(...hours.map((hour, index) => (hours[index + 1] ?? hours[0] + 24) - hour));
  const syntheticWatch = GITHUB_WORKFLOW_WATCHES.find((watch) => watch.file === "synthetic-journeys.yml");
  assert.ok(syntheticWatch);
  assert.ok(
    syntheticWatch.maxAgeHours > longestGapHours,
    `synthetic journeys limit ${syntheticWatch.maxAgeHours}h must exceed the ${longestGapHours}h longest gap in ${syntheticSchedule}`,
  );
  // The exact morning that alarmed: last success 20:19 Cairo, read at 04:21 Cairo — nothing is wrong.
  const morningNow = Date.parse("2026-11-17T02:21:00Z");
  const morning = assessGithubWorkflows({
    firstSeenAt: "2026-10-01T00:00:00Z",
    nowMs: morningNow,
    previousDetail: null,
    reads: GITHUB_WORKFLOW_WATCHES.map((watch) => ({
      file: watch.file,
      kind: "answered",
      lastSuccessAt: new Date(watch.file === "synthetic-journeys.yml" ? Date.parse("2026-11-16T18:19:00Z") : morningNow - HOUR).toISOString(),
      tokenExpiresAt: null,
    })),
    tokenSet: true,
  });
  assert.deepEqual(morning.overdue, [], "the overnight gap before the 05:17 Cairo dispatch is not an overdue check");

  const clean = assess(allFresh());
  assert.equal(clean.outcome, "success");
  assert.deepEqual(clean.overdue, []);
  assert.equal(parseLastGoodRead(clean.detail), new Date(NOW).toISOString(), "a complete read moves the clock forward");

  // Overdue is measured against each workflow's own limit, and is an alert rather than a failed run.
  const late = assess(
    replaced("deploy-drift-check.yml", {
      file: "deploy-drift-check.yml",
      kind: "answered",
      lastSuccessAt: new Date(NOW - 7 * HOUR).toISOString(),
      tokenExpiresAt: null,
    }),
  );
  assert.equal(late.outcome, "success", "an overdue check is not the watch failing");
  assert.deepEqual(late.overdue.map((item) => item.file), ["deploy-drift-check.yml"]);
  const within = assess(
    replaced("security-scan.yml", {
      file: "security-scan.yml",
      kind: "answered",
      lastSuccessAt: new Date(NOW - 7 * HOUR).toISOString(),
      tokenExpiresAt: null,
    }),
  );
  assert.deepEqual(within.overdue, [], "seven hours is inside a 36-hour limit");

  const never = assess(
    replaced("security-scan.yml", { file: "security-scan.yml", kind: "answered", lastSuccessAt: null, tokenExpiresAt: null }),
  );
  assert.deepEqual(never.overdue.map((item) => item.file), ["security-scan.yml"], "no success on record is overdue, never clean");
  assert.match(buildGithubWorkflowMessage(never), /no success on record/);

  // Being blind fails: no token, and a refusal, at once.
  const noToken = assessGithubWorkflows({ firstSeenAt: null, nowMs: NOW, previousDetail: null, reads: [], tokenSet: false });
  assert.equal(noToken.outcome, "fail", "an unset token leaves the checks unwatched, so it must fail");
  for (const status of [401, 403, 404]) {
    const refused = assess(replaced("security-scan.yml", { file: "security-scan.yml", kind: "refused", status }));
    assert.equal(refused.outcome, "fail", `${status} is a dead token, a suspended account or a renamed workflow`);
  }

  // A blip stays quiet and keeps the last good read, then fails past three hours.
  const previous = `All 9 checks within their limits. lastGoodRead=${new Date(NOW - 2 * HOUR).toISOString()}`;
  const blip = assess(replaced("security-scan.yml", { file: "security-scan.yml", kind: "transient", reason: "x" }), previous);
  assert.equal(blip.outcome, "success", "two hours of a bad GitHub reaches nobody");
  assert.equal(parseLastGoodRead(blip.detail), new Date(NOW - 2 * HOUR).toISOString(), "a partial read must not move the clock");
  const tooLong = `lastGoodRead=${new Date(NOW - 4 * HOUR).toISOString()}`;
  assert.equal(
    assess(replaced("security-scan.yml", { file: "security-scan.yml", kind: "transient", reason: "x" }), tooLong).outcome,
    "fail",
    "over three hours of no answer is blind",
  );
  const missingRead = assess(allFresh().slice(1), tooLong);
  assert.equal(missingRead.outcome, "fail", "a workflow with no read at all counts as unread, never as fresh");

  // The marker survives a failure, so the clock is not lost across a failed run.
  assert.ok(parseLastGoodRead(noToken.detail), "every detail carries the marker");

  // The token warning.
  assert.equal(parseTokenExpiry("2026-12-31 10:00:00 UTC"), "2026-12-31T10:00:00.000Z");
  assert.equal(parseTokenExpiry("2026-12-31 12:00:00 +0200"), "2026-12-31T10:00:00.000Z");
  assert.equal(parseTokenExpiry(null), null, "a token with no expiry header warns about nothing");
  assert.equal(tokenWarningDaysDue(new Date(NOW + 21 * 24 * HOUR).toISOString(), NOW), 21);
  assert.equal(tokenWarningDaysDue(new Date(NOW + 20 * 24 * HOUR).toISOString(), NOW), null, "weekly until the last week");
  assert.equal(tokenWarningDaysDue(new Date(NOW + 3 * 24 * HOUR).toISOString(), NOW), 3, "daily in the last week");
  assert.equal(tokenWarningDaysDue(new Date(NOW + 30 * 24 * HOUR).toISOString(), NOW), null);
  assert.equal(tokenWarningDaysDue(null, NOW), null);
}
