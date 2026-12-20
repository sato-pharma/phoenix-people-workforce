// The deploy drift check must never be able to cause the drift it measures.
//
// WHY THIS EXISTS. On 2026-09-27 this workflow withheld a production deploy. It compared
// production against main HEAD for equality with a 3-minute grace, and that grace was written
// 2026-08-13, when a merge deployed immediately. The deploy is now GATED on the commit's own CI
// (Railway "Wait for CI"), so it does not even START until CI concludes. Measured on cd9e0be03
// (#4579), all times UTC:
//
//     22:29:46  merge                    22:29:49  ci.yml starts
//     22:32:24  this check fires — production is legitimately still the older revision
//     22:35:13  ci.yml GREEN             22:35:35  this check concludes FAILURE
//     22:35:40  Railway marks the deployment SKIPPED — five seconds later
//
// ci.yml was 100% green. The only red check suite on that commit was this workflow's own
// scheduled run, and Railway withholds a deploy when ANY suite on the commit fails — so the
// false alarm made itself true. It went unnoticed because the next merge carries production
// forward, which is exactly why a test has to hold the invariant instead of a reader noticing.
//
// The counterfactual was measured, not argued: at 22:32:24 the settled ref would have been
// 287872eb7 (the newest commit older than 15 minutes), production was already serving b91bd8c0c
// (success at 22:26:03Z), and `compare 287872eb7...b91bd8c0c` returns `ahead` — in sync, exit 0,
// no failing suite, no withheld deploy.
//
// Each invariant is asserted SEPARATELY with its own message. A single combined regex would make
// every clause after the first unreachable, which is the defect that hid a dead assertion in
// tests/next-build-cpu-cap.test.ts on 2026-09-27.

//
// THE RELEASE-GATE READING AND THE ALARM'S OWN RUNS (2026-12-20). The merge of #1371 (7e90f658d) started
// no ci.yml run and no production deployment at all (docs/deployment.md, "The five failure modes", mode
// 5). The only check suite on the commit was this alarm's own run, in progress while it read them, so the
// alert's "WHY" said "still running — github-actions=in_progress": it named itself. The step now reads
// ci.yml's push run first (the only thing that holds a deploy since 2026-10-20) and leaves its own runs
// out of the suite reading. Section 10 runs those shell functions themselves, cut out of the workflow,
// against fixture answers — a grep for their names would pass on a function that answers wrongly.

import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const WORKFLOW = resolve(".github/workflows/deploy-drift-check.yml");
const REPO = "sato-pharma/phoenix-people-workforce";
const API = `https://api.github.com/repos/${REPO}`;

/** The literal block under a step's `run: |`, de-indented. CRLF is folded: a Windows checkout has it, the runner does not. */
function runScript(stepBody: string): string {
  const lines = stepBody.replace(/\r\n/g, "\n").split("\n");
  const at = lines.findIndex((l) => /^ {8}run: \|\s*$/.test(l));
  assert.ok(at >= 0, "the production comparison step has no `run: |` block");
  const body: string[] = [];
  for (const line of lines.slice(at + 1)) {
    if (line.trim() === "") {
      body.push("");
      continue;
    }
    if (!/^ {10}/.test(line)) break;
    body.push(line.slice(10));
  }
  return body.join("\n") + "\n";
}

/** One shell function of the step, from `name() {` to the first `}` at column 0 after it. */
function shellFunction(script: string, name: string): string {
  const start = script.indexOf(`\n${name}() {\n`);
  assert.ok(start >= 0, `the production step no longer defines ${name}() — section 10 cannot run it`);
  const end = script.indexOf("\n}\n", start + 1);
  assert.ok(end > start, `${name}() has no closing brace at column 0`);
  return script.slice(start + 1, end + 3);
}

/**
 * Runs one of the step's own classifiers in bash with `set -euo pipefail`, as the runner does. `api` is the
 * only stand-in: it answers a URL from `fixtures` and fails like `curl -f` for any URL that has none.
 */
function runClassifier(script: string, call: string[], fixtures: Record<string, unknown>): string {
  const dir = mkdtempSync(join(tmpdir(), "drift-alarm-")).replace(/\\/g, "/");
  try {
    for (const [url, body] of Object.entries(fixtures)) {
      writeFileSync(join(dir, url.replace(/[^A-Za-z0-9]/g, "_")), JSON.stringify(body));
    }
    const harness = [
      "set -euo pipefail",
      `REPO="${REPO}"`,
      'api() { local key; key=$(printf "%s" "${!#}" | tr -c "A-Za-z0-9" "_"); [ -f "$FIXTURES/$key" ] || return 22; cat "$FIXTURES/$key"; }',
      shellFunction(script, "own_suites"),
      shellFunction(script, "classify_suites"),
      shellFunction(script, "classify_release_gate"),
      '"$@"',
      "",
    ].join("\n");
    const file = `${dir}/harness.sh`;
    writeFileSync(file, harness);
    const r = spawnSync("bash", [file, ...call], { env: { ...process.env, FIXTURES: dir }, encoding: "utf8" });
    assert.equal(r.status, 0, `${call[0]} must never fail the step; it exited ${r.status}: ${r.stderr}`);
    return r.stdout;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const ciRuns = (sha: string) => `${API}/actions/workflows/ci.yml/runs?head_sha=${sha}&event=push&per_page=100`;
const runJobs = (id: number) => `${API}/actions/runs/${id}/jobs?per_page=100`;
const suitesOf = (sha: string) => `${API}/commits/${sha}/check-suites?per_page=100`;
const ownRuns = (sha: string) => `${API}/actions/workflows/deploy-drift-check.yml/runs?head_sha=${sha}&per_page=100`;
const run = (id: number, status: string, conclusion: string | null, created: string) => ({
  id,
  status,
  conclusion,
  created_at: created,
  html_url: `https://github.com/${REPO}/actions/runs/${id}`,
});
const jobs = (gate: string | null) => ({
  jobs: [
    { name: "checks", conclusion: "success" },
    ...(gate === null ? [] : [{ name: "release-gate", conclusion: gate }]),
  ],
});
const suite = (id: number, slug: string, status: string, conclusion: string | null) => ({
  id,
  app: { slug },
  status,
  conclusion,
});

/** The two comparison steps, split out so neither can be fixed while the other is left behind. */
function comparisonSteps(source: string): { label: string; body: string }[] {
  const steps: { label: string; body: string }[] = [];
  const re = /^ {6}- name: Compare (production|staging)'s deployed revision[^\n]*\n/gm;
  let match: RegExpExecArray | null;
  const starts: { label: string; at: number }[] = [];
  while ((match = re.exec(source)) !== null) starts.push({ label: match[1], at: match.index });
  starts.forEach((s, i) => {
    const end = i + 1 < starts.length ? starts[i + 1].at : source.length;
    steps.push({ label: s.label, body: source.slice(s.at, end) });
  });
  return steps;
}

export function runDeployDriftSettledRefTests() {
  const source = readFileSync(WORKFLOW, "utf8");
  const steps = comparisonSteps(source);

  assert.equal(
    steps.length,
    2,
    "deploy-drift-check.yml must have exactly two comparison steps (production and staging); " +
      `found ${steps.length}. If a step was renamed, this test stops guarding it.`,
  );

  for (const { label, body } of steps) {
    // 1 — the defect itself: never compare the live revision against HEAD for equality.
    assert.ok(
      !/\[\s*"\$LIVE_SHA"\s*=\s*"\$(HEAD|MAIN|BRANCH)_SHA"\s*\]/.test(body),
      `${label}: compares the live revision against HEAD for equality. That is the 2026-09-27 ` +
        "defect: this repo merges every few minutes, so production is legitimately behind HEAD " +
        "almost always, and the deploy does not even start until the commit's CI concludes. " +
        "Compare against the SETTLED ref with ancestry instead.",
    );

    // 2 — a settled reference commit is resolved, by time, from a named window.
    assert.ok(
      /SETTLE_MINUTES/.test(body) && /until=\$\{UNTIL\}/.test(body),
      `${label}: does not resolve a settled reference commit (expected SETTLE_MINUTES and an ` +
        "`until=${UNTIL}` commits query). Without it the check fires against a commit that has " +
        "had no time to ship.",
    );

    // 3 — that window must exceed CI + build, or the false positive comes straight back.
    const minutes = Number(/SETTLE_MINUTES:\s*"(\d+)"/.exec(body)?.[1] ?? "0");
    assert.ok(
      minutes >= 10,
      `${label}: SETTLE_MINUTES is ${minutes}. It must be at least 10 — the deploy waits for the ` +
        "commit's own CI first (5m24s on cd9e0be03) and only then builds, so a shorter window " +
        "expires before production can possibly have shipped.",
    );

    // 4 — ancestry, via the compare API, with no checkout.
    assert.ok(
      /compare\/\$\{REF_SHA\}\.\.\.\$\{1\}/.test(body),
      `${label}: does not test ancestry through the compare API. Equality cannot express "is ` +
        'already contained in what is live".',
    );

    // 5 — and only the two statuses that mean "the live revision contains the ref" pass.
    const accept = /case "\$status" in ([^)]*)\)/.exec(body)?.[1] ?? "";
    const accepted = accept
      .split("|")
      .map((s) => s.trim())
      .filter(Boolean)
      .sort();
    assert.deepEqual(
      accepted,
      ["ahead", "identical"],
      `${label}: the in-sync set is ${JSON.stringify(accepted)}. It must be exactly ` +
        '["ahead","identical"]. Verified live 2026-09-28: ahead = production is past the settled ' +
        "ref, identical = exactly on it, behind = real drift, diverged = a rewritten history.",
    );

    // 6 — the cheap second chance stays. It is what absorbs an ordinary in-flight build.
    assert.ok(
      /sleep 180/.test(body),
      `${label}: the 3-minute grace period is gone. It costs nothing on a healthy run (only a ` +
        "mismatching run ever sleeps) and it absorbs a build that lands moments later.",
    );

    // 6b — and the step's own budget has room for the readings AFTER that wait (2026-12-20). A
    // `timeout-minutes: 3` around `sleep 180` cut every drifting run at its ceiling: both December
    // pages wrote their diagnosis milliseconds before the cut, and a page cut earlier loses its cause
    // line and its once-per-commit key.
    const budget = /^ {8}timeout-minutes:\s*(\d+)\s*$/m.exec(body);
    const wait = /^\s*sleep (\d+)\s*$/m.exec(body);
    assert.ok(budget, `${label}: the comparison step declares no timeout-minutes of its own.`);
    assert.ok(wait, `${label}: the comparison step's sleep could not be read, so its budget cannot be checked.`);
    assert.ok(
      Number(budget[1]) * 60 >= Number(wait[1]) + 90,
      `${label}: timeout-minutes is ${budget[1]} around a ${wait[1]}-second wait. The budget must cover ` +
        "the wait plus at least 90 seconds for the readings after it, or every drifting run is cut at " +
        "its own ceiling and the page can go out without its cause line or its once-per-commit key.",
    );
  }

  // 7 — the alarm must not send the reader to ci.yml alone, which was green during the incident.
  //
  // 🔴 THIS PIN WAS STRENGTHENED ON 2026-09-30, NOT RELAXED. It used to require the literal sentence
  // "ANY failed or cancelled check suite on main HEAD withholds the deploy", which was the best the
  // alert could do while it only WARNED the reader. The workflow now classifies the suites itself and
  // names the one that refused the deploy, so the pin asserts that stronger property instead — the
  // warning alone is no longer sufficient to pass. If the classification is ever removed and the
  // wording reverts to a warning, these assertions fail.
  assert.ok(
    /ANY failed or cancelled check suite withholds it, not just ci\.yml/.test(source),
    "The production alert still implies a red ci.yml is the cause. ANY failed suite on the commit " +
      "withholds the deploy — during the 2026-09-27 incident ci.yml was fully green and the only " +
      "red suite was this workflow's own run.",
  );

  assert.ok(
    /REFUSED BY/.test(source) && /classify_suites/.test(source),
    "The workflow no longer classifies the check suites itself. Until 2026-09-30 the alert told the " +
      "reader to run `gh api …/check-suites` and which apps to ignore — correct, and still a " +
      "manual step at 4am for someone who has to know that `queued` on claude means nothing while " +
      "`failure` on a Dependabot run means everything. That cost a two-hour diagnosis on 2026-09-30 " +
      "for a withheld deploy whose cause was one line of JSON. The alarm must NAME the suite.",
  );

  assert.ok(
    /DRIFT_SUITES/.test(source),
    "The classified verdict is computed but never reaches the alert. Naming the suite only in the job " +
      "log is the same manual step one click further away — the Telegram message is what wakes " +
      "somebody, so the answer has to travel in it.",
  );

  assert.ok(
    /unreadable, do NOT read this as clean/.test(source),
    "The suite classifier can report an unreadable answer as a clean one. A 200 carrying an " +
      "unexpected shape (`{}`, or `{\"message\":\"Not Found\"}`, or only the never-gating apps) falls " +
      "through every filter and prints 'every gating suite GREEN' — actively telling the reader the " +
      "gate did not refuse the deploy when nothing was read at all. Verified by feeding it `{}`; that " +
      "is the same fail-direction defect as a vulnerability scan reporting a graph it never parsed.",
  );

  assert.ok(
    /"claude","vercel","railway-app"/.test(source),
    "The classifier no longer excludes the three third-party suites that sit at `queued` FOREVER on " +
      "every commit. They do not hold the gate (measured on two commits that deployed normally), so " +
      "counting them would make every alert name three innocent apps and bury the real one.",
  );

  // 🔴 STRENGTHENED ON 2026-12-20, NOT RELAXED. This used to require the sentence "CHECK WHETHER THIS
  // ALARM IS ITS OWN CAUSE", which told the reader to rule the alarm out by hand. On 7e90f658d the
  // reading itself named the alarm's own in-progress run as the cause, so the warning did not help.
  // The step now leaves every run of this workflow out of the reading (section 10 runs it), and the
  // alert says so where the suites are listed.
  assert.ok(
    /this alarm'"'"'s own runs left out/.test(source),
    "The production alert no longer tells the reader that this alarm's own runs are left out of the " +
      "suite reading. Without that line an `in_progress` github-actions suite in the alert cannot be " +
      "told apart from this alarm's own run, which is the misreading of 2026-12-20.",
  );

  // 9 — ONE ALERT PER COMMIT THAT NEVER SHIPS (REC-082, 19 Nov 2026). The alarm used to page every
  // 30 minutes for as long as one commit stayed unshipped. It now keys "already told him" on the
  // settled commit the finding is about, remembered as an Actions cache entry, and fails toward
  // sending: anything it cannot read sends again rather than staying quiet.
  const notifyAt = source.indexOf("      - name: Notify Telegram on failure");
  const rememberAt = source.indexOf("      - name: Remember the commit this alert named");
  assert.ok(notifyAt > 0 && rememberAt > notifyAt, "The step that remembers an alerted commit must exist and come AFTER the Telegram step.");
  const notify = source.slice(notifyAt, rememberAt);
  const remember = source.slice(rememberAt);
  assert.match(
    steps.find((s) => s.label === "production")?.body ?? "",
    /echo "DRIFT_PRODUCTION_REF=\$REF_SHA" >> "\$GITHUB_ENV"/,
    "production: the finding no longer records WHICH commit never shipped, so the alert cannot be keyed on it — every run pages again.",
  );
  assert.match(
    notify,
    /SEEN=\$\(gh api "repos\/\$\{REPO\}\/actions\/caches\?key=\$\{ALERT_KEY\}/,
    "The Telegram step no longer asks whether this commit was already alerted, so one unshipped commit pages him every 30 minutes again.",
  );
  assert.match(
    notify,
    /Already alerted for \$\{ALERT_SCOPE\} commit[^\n]*\n\s*exit 0\n/,
    "HEADLINE: a commit already alerted must end the Telegram step quietly (exit 0) — one alert per commit that fails to deploy.",
  );
  assert.match(notify, /if \[ "\$IS_TEST" != "true" \]; then/, "The self-test must never be swallowed as 'already alerted'.");
  assert.match(
    notify,
    /if \[ "\$\{SEEN:-0\}" -gt 0 \] 2>\/dev\/null; then/,
    "The 'already alerted' test must fail toward SENDING: an unreadable or non-numeric answer has to fall through to the message.",
  );
  const deliveredAt = notify.indexOf('echo "Telegram alert delivered."');
  const keyWrittenAt = notify.indexOf('echo "DRIFT_ALERT_KEY=${ALERT_KEY}" >> "$GITHUB_ENV"');
  assert.ok(
    deliveredAt > 0 && keyWrittenAt > deliveredAt,
    "The commit may be remembered only AFTER Telegram answered 200 — remembering a failed send would silence the only alert.",
  );
  assert.match(remember, /uses: actions\/cache\/save@[0-9a-f]{40}/, "The alerted commit must be remembered with the pinned cache save action.");
  assert.match(remember, /key: \$\{\{ env\.DRIFT_ALERT_KEY \}\}/, "The remembered key must be the one the Telegram step checks.");
  assert.match(remember, /if: \$\{\{ always\(\) && env\.DRIFT_ALERT_KEY != '' \}\}/, "The save runs only when an alert was actually delivered.");

  // 8 — the stale two-hour figure must not come back; Railway skips within MINUTES of a conclusion.
  assert.ok(
    !/after two hours Railway SKIPS it/.test(source),
    "The alert still says Railway skips the deploy after two hours. Measured 2026-09-27: it is " +
      "marked SKIPPED within minutes of the failing conclusion — five seconds, in the incident " +
      "this test exists for. The two-hour timeout is a separate, rarer path.",
  );

  // 10 — THE RELEASE GATE IS READ FIRST, AND THE ALARM NEVER NAMES ITSELF (2026-12-20).
  const production = steps.find((s) => s.label === "production")?.body.replace(/\r\n/g, "\n") ?? "";
  assert.match(
    production,
    /classify_release_gate "\$REF_SHA" "settled_ref"/,
    "production: the settled commit's ci.yml push run is no longer read. Since 2026-10-20 it is the only thing that holds a deploy, so it is the cause the alert has to name.",
  );
  assert.match(
    production,
    /classify_release_gate "\$HEAD_SHA" "main HEAD"/,
    "production: main HEAD's ci.yml run is no longer read. It is the merge that will carry production forward, so the alert has to say whether it is still running.",
  );
  assert.ok(
    production.indexOf("commits/main", production.indexOf("sleep 180")) > 0,
    "production: main HEAD is not re-read after the 3-minute grace. On 2026-12-20 two merges landed inside the sleep, and the alert could only speak of the commit before them.",
  );
  assert.match(
    production,
    /echo "DRIFT_GATE<<DRIFT_GATE_EOF"/,
    "production: the release-gate reading is computed but never handed to the Telegram step.",
  );
  const gateAt = notify.indexOf("${DRIFT_GATE:-");
  const suitesAt = notify.indexOf("${DRIFT_SUITES:-");
  assert.ok(gateAt > 0, "The Telegram text no longer carries the release-gate reading. The message is what wakes somebody, so the cause has to travel in it.");
  assert.ok(
    suitesAt > gateAt,
    "The Telegram text puts the old regime's suite reading before the release gate. Since 2026-10-20 only ci.yml and its release-gate job hold a deploy, so the gate reading leads.",
  );

  const jq = spawnSync("jq", ["--version"], { encoding: "utf8" });
  if (jq.status !== 0) {
    assert.ok(
      !process.env.CI,
      "jq is missing on this CI runner. deploy-drift-check.yml's own steps need it, so the alarm would fail there as well.",
    );
    console.log("deploy-drift-settled-ref: jq is not installed on this machine, so section 10's shell half did not run here (CI runs it).");
    return;
  }
  const script = runScript(production);
  const gate = (sha: string, fixtures: Record<string, unknown>) =>
    runClassifier(script, ["classify_release_gate", sha, "settled_ref"], fixtures);
  const suites = (sha: string, fixtures: Record<string, unknown>) =>
    runClassifier(script, ["classify_suites", sha, "settled_ref"], fixtures);

  // The real commit: #1371's merge started no ci.yml run at all.
  const noRun = "7e90f658dfa483106b7a4cfc90c22beb4f0214d7";
  const noRunReading = gate(noRun, { [ciRuns(noRun)]: { total_count: 0, workflow_runs: [] } });
  assert.match(noRunReading, /^settled_ref 7e90f658d: NO ci\.yml RUN/, `A merge with no ci.yml run must be named as exactly that; the reading was: ${noRunReading}`);
  assert.match(noRunReading, /\(mode 5\)\. Do NOTHING: the next merge carries it\./, `A merge with no ci.yml run must say mode 5 and that the next merge carries it; the reading was: ${noRunReading}`);

  const sha = "95b985986154d48234615c86d1ea573a5f782fa4";
  const running = gate(sha, { [ciRuns(sha)]: { workflow_runs: [run(11, "in_progress", null, "2026-12-20T09:40:19Z")] } });
  assert.match(running, /ci\.yml still running \(in_progress\)\. .*nothing to do yet/, `An unfinished ci.yml run must read as still running; the reading was: ${running}`);

  const red = gate(sha, { [ciRuns(sha)]: { workflow_runs: [run(12, "completed", "failure", "2026-12-20T09:40:19Z")] } });
  assert.match(red, /ci\.yml failure\. The release gate is holding this commit by design/, `A red ci.yml must read as the gate holding the commit; the reading was: ${red}`);

  const recorded = gate(sha, {
    [ciRuns(sha)]: { workflow_runs: [run(13, "completed", "success", "2026-12-20T09:40:19Z")] },
    [runJobs(13)]: jobs("success"),
  });
  assert.match(recorded, /ci\.yml green and release-gate RECORDED/, `A green run whose release-gate job passed must read RECORDED; the reading was: ${recorded}`);

  const gateSkipped = gate(sha, {
    [ciRuns(sha)]: { workflow_runs: [run(14, "completed", "success", "2026-12-20T09:40:19Z")] },
    [runJobs(14)]: jobs("skipped"),
  });
  assert.match(gateSkipped, /release-gate job reads skipped, so no row was written/, `A green run whose release-gate job did not pass must say so; the reading was: ${gateSkipped}`);
  const gateMissing = gate(sha, {
    [ciRuns(sha)]: { workflow_runs: [run(15, "completed", "success", "2026-12-20T09:40:19Z")] },
    [runJobs(15)]: jobs(null),
  });
  assert.match(gateMissing, /release-gate job reads absent/, `A green run with no release-gate job must never read RECORDED; the reading was: ${gateMissing}`);

  const unreadable = gate(sha, {});
  assert.match(unreadable, /ci\.yml runs unreadable, do NOT read this as clean/, `An unanswered runs query must never read as a zero; the reading was: ${unreadable}`);
  assert.doesNotMatch(unreadable, /NO ci\.yml RUN/, "An unanswered runs query was reported as a merge with no CI run, which tells the reader to do nothing about a fault nobody has read.");
  // A 200 with the wrong shape is the other way to read nothing (the break test of 2026-12-20 found this case uncovered).
  const notFound = gate(sha, { [ciRuns(sha)]: { message: "Not Found" } });
  assert.match(notFound, /unreadable, do NOT read this as clean/, `A runs answer with no workflow_runs array must read as unreadable; the reading was: ${notFound}`);
  assert.doesNotMatch(notFound, /NO ci\.yml RUN/, "A runs answer with no workflow_runs array was reported as a merge with no CI run.");
  const idless = gate(sha, { [ciRuns(sha)]: { workflow_runs: [{ status: "completed", conclusion: "success" }] } });
  assert.match(idless, /ci\.yml run unreadable, do NOT read this as clean/, `A run with no id must read as unreadable, never as a verdict; the reading was: ${idless}`);

  const supersededRed = gate(sha, {
    [ciRuns(sha)]: {
      workflow_runs: [run(17, "completed", "success", "2026-12-20T09:50:00Z"), run(16, "completed", "cancelled", "2026-12-20T09:40:19Z")],
    },
    [runJobs(17)]: jobs("success"),
  });
  assert.match(supersededRed, /RECORDED/, `The NEWEST ci.yml run is the verdict; an older cancelled one was read instead: ${supersededRed}`);
  const rerunning = gate(sha, {
    [ciRuns(sha)]: {
      workflow_runs: [run(18, "completed", "failure", "2026-12-20T09:40:19Z"), run(19, "in_progress", null, "2026-12-20T09:55:00Z")],
    },
  });
  assert.match(rerunning, /still running/, `A re-run in progress after a red run must read as still running; the reading was: ${rerunning}`);

  // The 2026-12-20 suite reading, as it stood: this alarm's own run in progress, the deploy-failure alert's skipped ones.
  const own = { workflow_runs: [{ check_suite_id: 9001 }] };
  const thatMorning = [suite(9001, "github-actions", "in_progress", null), suite(9002, "github-actions", "completed", "skipped")];
  const selfLeftOut = suites(noRun, { [suitesOf(noRun)]: { check_suites: thatMorning }, [ownRuns(noRun)]: own });
  assert.doesNotMatch(selfLeftOut, /still running/, `The suite reading named this alarm's own run as the cause again (the 2026-12-20 misreading): ${selfLeftOut}`);
  assert.match(selfLeftOut, /every gating suite GREEN/, `With its own run left out, that morning's suites are all finished; the reading was: ${selfLeftOut}`);

  const ownUnreadable = suites(noRun, { [suitesOf(noRun)]: { check_suites: thatMorning } });
  assert.match(
    ownUnreadable,
    /still running — github-actions=in_progress/,
    `When this alarm's own runs cannot be read, nothing may be dropped — the reading can get noisier, never quieter: ${ownUnreadable}`,
  );

  const another = suites(noRun, {
    [suitesOf(noRun)]: { check_suites: [suite(9001, "github-actions", "in_progress", null), suite(9003, "github-actions", "in_progress", null)] },
    [ownRuns(noRun)]: own,
  });
  assert.equal(
    (another.match(/github-actions=in_progress/g) ?? []).length,
    1,
    `Only this alarm's own run may be left out; another workflow's run still in progress must stay in the reading: ${another}`,
  );

  const onlySelf = suites(noRun, { [suitesOf(noRun)]: { check_suites: [suite(9001, "github-actions", "in_progress", null)] }, [ownRuns(noRun)]: own });
  assert.match(onlySelf, /only this alarm and the never-gating apps reported.*do NOT read this as clean/, `A commit carrying only this alarm's run must never read as clean; the reading was: ${onlySelf}`);
}
