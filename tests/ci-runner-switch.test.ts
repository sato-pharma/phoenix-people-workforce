// EVERY CI JOB READS ONE SWITCH — `${{ vars.CI_RUNNER_LABEL || 'ubuntu-latest' }}` — AND ONLY THE JOBS
// THAT NEED GITHUB'S OWN x64 MACHINES WITH DOCKER KEEP THE LITERAL.
//
// WHY THIS EXISTS. From 2026-10-19 every `runs-on` was the literal `ubuntu-latest`: the owner retired the
// self-hosted Hetzner box that day ("make all ci actions to be on github"). On 2026-11-05 he reversed that:
// the repository is on GitHub's FREE plan, November's 2,000 included Actions minutes were spent by the 5th,
// the spending limit is $0 and there is no money to raise it, so GitHub refuses to START every hosted job —
// and the release gate holds every production deploy until `checks` passes. Self-hosted minutes are not
// billed, so CI moves to a free Oracle Cloud ARM64 machine (scripts/setup-self-hosted-runner.sh). The
// switch is ONE repository variable: `CI_RUNNER_LABEL` = `phoenix-ci` sends every switchable job there;
// unset, the expression falls back to `ubuntu-latest` and nothing changes. This file pins that shape:
//
//   1. Every `runs-on` is EXACTLY the switch expression — not a variant, not a bare label, not a
//      different variable — so one variable moves all of CI and deleting it moves all of CI back.
//   2. The jobs in HOSTED_ONLY, and only those, keep the literal `ubuntu-latest` with a
//      `# hosted-only: <reason>` comment. Each builds, pulls or pushes the amd64 production or tablet-server
//      image with Docker: on an ARM64 machine with no Docker that image cannot be built or pulled the way
//      Railway and Fly.io run it. A HOSTED_ONLY entry with no matching job fails too, so the list cannot rot.
//   3. `CI_RUNNER_LABEL` is read nowhere but inside that expression, and the retired `CI_SELF_HOSTED`
//      nowhere at all — so the variable means one thing everywhere.
//   4. `runner.environment == 'self-hosted'` keys nothing: a step that behaves differently on the machine
//      is a second switch nobody reads. Make the step itself work on both (as `Install gitleaks` does
//      with RUNNER_ARCH) instead.
//
// 🔴 A LABEL THAT MATCHES NO ONLINE RUNNER DOES NOT FALL BACK — THE JOB QUEUES, WITH NOTHING RED. If the
// machine is down, DELETE the variable; the next run is GitHub-hosted again.
// Account and runbook: docs/ci-self-hosted-runner.md.

import { strict as assert } from "node:assert";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

const WORKFLOW_DIR = ".github/workflows";
const HOSTED = "ubuntu-latest";
export const RUNNER_SWITCH = "${{ vars.CI_RUNNER_LABEL || 'ubuntu-latest' }}";

/** Workflows left exactly as they were on 2026-11-05, every job on the literal hosted label. */
const HOSTED_WORKFLOWS = new Set(["mobile-build.yml", "mobile-ota.yml"]);

/** file → job ids that must stay on GitHub's x64 runners, with the reason (2026-11-05). */
export const HOSTED_ONLY: Record<string, Record<string, string>> = {
  "fallback-image.yml": { image: "builds the amd64 production image with Docker" },
  "emergency-host.yml": {
    gate: "reads the image registry with Docker",
    standby: "pulls and pushes the amd64 image with Docker",
  },
  "headwind-image.yml": { build: "builds the amd64 tablet-server image with Docker" },
  "backup-image.yml": { rehearse: "builds the backup image and starts a throwaway database with Docker" },
  "codeql-weekly.yml": { analyze: "runs GitHub's CodeQL bundle, free on hosted runners for this public repository" },
  "schema-restore-check.yml": { restore: "starts a supabase/postgres service container and the pinned pg_dump image with Docker" },
  "schema-baseline-refresh.yml": { refresh: "runs the pinned pg_dump image with Docker" },
};

function workflowFiles(): string[] {
  return readdirSync(WORKFLOW_DIR).filter((n) => n.endsWith(".yml") || n.endsWith(".yaml"));
}

/** A workflow's lines with whole-line comments removed — what the runner reads, not what a header says. */
function live(file: string): { line: number; text: string }[] {
  return readFileSync(path.join(WORKFLOW_DIR, file), "utf8")
    .split("\n")
    .map((text, i) => ({ line: i + 1, text: text.replace(/\r$/, "") }))
    .filter(({ text }) => !/^\s*#/.test(text));
}

export function runCiRunnerSwitchTests() {
  let runsOnLines = 0;
  let switched = 0;
  const hostedSeen = new Set<string>();
  const files = workflowFiles();

  for (const file of files) {
    let inJobs = false;
    let job: string | null = null;
    for (const { line, text } of live(file)) {
      if (/^jobs:\s*$/.test(text)) inJobs = true;
      else if (inJobs) {
        const id: RegExpExecArray | null = /^ {2}([A-Za-z0-9_-]+):\s*$/.exec(text);
        if (id) job = id[1];
      }

      const runsOn: RegExpExecArray | null = /^\s*runs-on:\s*(.*?)\s*(?:#\s*(.*))?$/.exec(text);
      if (runsOn) {
        runsOnLines += 1;
        const value: string = runsOn[1];
        const comment: string = runsOn[2] ?? "";
        // Every const in this loop is annotated: `job` is reassigned inside it, and an unannotated
        // initializer that reads `job` is circular to the type checker (TS7022 on PR 40's first laptop run).
        const hostedReason: string | undefined = job ? HOSTED_ONLY[file]?.[job] : undefined;
        if (HOSTED_WORKFLOWS.has(file)) {
          // 2 — whole workflows left untouched keep the literal.
          assert.equal(value, HOSTED, `${file}:${line} must keep the literal \`runs-on: ${HOSTED}\`; this workflow is not switched.`);
        } else if (hostedReason) {
          // 2 — a hosted-only job keeps the literal AND says why, on the line itself.
          hostedSeen.add(`${file}#${job}`);
          assert.equal(
            value,
            HOSTED,
            `${file}:${line} (job \`${job}\`) must stay on the literal \`${HOSTED}\`: it ${hostedReason}, which the ARM64 ` +
              `self-hosted machine cannot do the way Railway and Fly.io run it.`,
          );
          assert.match(
            comment,
            /^hosted-only: \S/,
            `${file}:${line} (job \`${job}\`) keeps the literal \`${HOSTED}\` but carries no \`# hosted-only: <reason>\` ` +
              `comment, so the next reader cannot tell it was left on GitHub's runners on purpose.`,
          );
        } else {
          // 1 — every other job reads exactly the one switch.
          switched += 1;
          assert.equal(
            value,
            RUNNER_SWITCH,
            `${file}:${line} (job \`${job}\`) reads \`runs-on: ${value}\`, not \`${RUNNER_SWITCH}\`. Every job reads that ONE ` +
              `switch (owner, 2026-11-05: the free plan's Actions minutes ran out, so CI runs on a free self-hosted machine ` +
              `while CI_RUNNER_LABEL is set). A job that must stay on GitHub's runners goes in HOSTED_ONLY in ` +
              `tests/ci-runner-switch.test.ts with its reason, and wears \`# hosted-only: <reason>\` on the line.`,
          );
        }
        continue;
      }

      // 3 — the variable is read nowhere but on a runs-on line, and the retired one nowhere.
      assert.ok(
        !/\b(CI_SELF_HOSTED|CI_RUNNER_LABEL|vars\.CI_RUNNER\b)/.test(text),
        `${file}:${line} reads a runner-switch variable outside \`runs-on\`: ${text.trim()}. CI_RUNNER_LABEL means one thing ` +
          `— which machine runs the job — and CI_SELF_HOSTED was retired with the Hetzner box on 2026-10-19.`,
      );
      // 4 — and the runtime property is never a second switch.
      assert.ok(
        !/runner\.environment\s*==\s*'self-hosted'/.test(text),
        `${file}:${line} branches on \`runner.environment == 'self-hosted'\`: ${text.trim()}. Make the step work on both ` +
          `machines instead (key on RUNNER_ARCH, as \`Install gitleaks\` in security-scan.yml does).`,
      );
    }
  }

  // Every HOSTED_ONLY entry names a job that exists, so the list cannot quietly outlive its jobs.
  for (const [file, jobs] of Object.entries(HOSTED_ONLY)) {
    assert.ok(files.includes(file), `HOSTED_ONLY names ${file}, which is not a workflow any more. Remove it.`);
    for (const job of Object.keys(jobs)) {
      assert.ok(
        hostedSeen.has(`${file}#${job}`),
        `HOSTED_ONLY names job \`${job}\` in ${file}, but no such job carries a runs-on line. Remove the entry.`,
      );
    }
  }
  for (const file of HOSTED_WORKFLOWS) {
    assert.ok(files.includes(file), `HOSTED_WORKFLOWS names ${file}, which is not a workflow any more. Remove it.`);
  }

  // The scan above must have looked at something, or an empty directory would pass it.
  assert.ok(runsOnLines >= 20, `expected at least 20 \`runs-on\` lines across the workflows, found ${runsOnLines}`);
  assert.ok(switched >= 20, `expected at least 20 jobs on the runner switch, found ${switched}`);

  assertSetupScripts();
  assertCiJobLedger();
  assertLibraryUpdatesShareMachines();
}

// ── THE SETUP SCRIPTS: both CPU types, a pinned checksum each, and a token nothing can print ─────
//
// 🔴 WHY (2026-11-05). The runner goes on whichever free machine is to hand — the owner's spare laptop
// (WSL2, x86_64) or an Oracle Cloud VM (aarch64) — so the setup script must pick the right runner tarball
// for either, and verify it against GitHub's own published SHA-256, never a download it merely trusts. It
// also handles the registration token, which registers a machine that then runs our CI with our secrets:
// a token that reaches a terminal, a log or a scrollback is a token someone can reuse within the hour.
// So every line that touches it is pinned to a known-safe shape. The Windows half is pasted from the
// runbook by hand, so the runbook's block must stay byte-for-byte the script in the repository.
const SETUP_SCRIPT = "scripts/setup-self-hosted-runner.sh";
const WINDOWS_SCRIPT = "scripts/setup-spare-laptop-windows.ps1";
const RUNNER_DOC = "docs/ci-self-hosted-runner.md";

/** The only shapes a line naming RUNNER_TOKEN may take: assigned, tested, read hidden, handed to config.sh, unset. */
const SAFE_TOKEN_LINES: RegExp[] = [
  /^RUNNER_TOKEN="\$\{2:-\$\{RUNNER_TOKEN:-\}\}"$/,
  /^\s*if \[ -[nz] "\$RUNNER_TOKEN" \]; then$/,
  /^\s*RUNNER_TOKEN="\$\(gh api -X POST "repos\/\$\{OWNER_REPO\}\/actions\/runners\/registration-token" --jq \.token 2>\/dev\/null \|\| true\)"$/,
  /^\s*read -rsp "[^"$]*" RUNNER_TOKEN$/,
  /^\s*\[ -n "\$RUNNER_TOKEN" \] \|\| die "[^"$]*"$/,
  /^\s*--token "\$RUNNER_TOKEN" \\$/,
  /^\s*unset RUNNER_TOKEN$/,
];

export function assertSetupScripts() {
  const sh = readFileSync(SETUP_SCRIPT, "utf8").replace(/\r\n/g, "\n");
  const code = sh
    .split("\n")
    .map((text, i) => ({ line: i + 1, text }))
    .filter(({ text }) => !/^\s*#/.test(text));

  // Both CPU types, each with its own pinned SHA-256.
  const shas: string[] = [];
  for (const [cpu, arch] of [
    ["x86_64", "x64"],
    ["aarch64", "arm64"],
  ]) {
    const m: RegExpExecArray | null = new RegExp(`^\\s*${cpu}\\)\\s+RUNNER_ARCH_NAME=${arch};\\s+RUNNER_SHA256="([0-9a-f]{64})"\\s*;;`, "m").exec(sh);
    assert.ok(
      m,
      `${SETUP_SCRIPT} must map \`${cpu})\` to RUNNER_ARCH_NAME=${arch} with its own pinned 64-hex RUNNER_SHA256 — the laptop is ` +
        `x86_64 and the Oracle VM aarch64, and each runner tarball is checked against GitHub's published checksum.`,
    );
    shas.push(m[1]);
  }
  assert.notEqual(shas[0], shas[1], `${SETUP_SCRIPT}: the x64 and arm64 runner checksums are the same value — one of them is wrong.`);
  assert.match(
    sh,
    /^TARBALL="actions-runner-linux-\$\{RUNNER_ARCH_NAME\}-\$\{RUNNER_VERSION\}\.tar\.gz"$/m,
    `${SETUP_SCRIPT} must download the runner tarball named for the detected CPU`,
  );
  assert.match(
    sh,
    /^echo "\$\{RUNNER_SHA256\}  \$\{DL_DIR\}\/\$\{TARBALL\}" \| sha256sum -c - >\/dev\/null \|\| die /m,
    `${SETUP_SCRIPT} must verify the runner tarball with sha256sum against the pinned RUNNER_SHA256, and stop on a mismatch`,
  );
  assert.match(sh, /node-\$\{NODE_VERSION\}-linux-\$\{NODE_ARCH\}\.tar\.xz/, `${SETUP_SCRIPT}: the Node fallback tarball must follow the CPU`);
  assert.match(sh, /SHASUMS256\.txt/, `${SETUP_SCRIPT}: the Node fallback tarball must be checked against nodejs.org's SHASUMS256.txt`);

  // The token: never traced, never printed, never written.
  for (const { line, text } of code) {
    assert.doesNotMatch(
      text,
      /^\s*set\s+(-[a-z]*x|-o\s+xtrace)\b/,
      `${SETUP_SCRIPT}:${line} turns on shell tracing (${text.trim()}), which prints every command — the registration token with it.`,
    );
    if (!text.includes("RUNNER_TOKEN")) continue;
    assert.doesNotMatch(
      text,
      /\b(echo|printf|tee|cat|logger)\b|(^|[^2])>/, // `2>/dev/null` (errors away) is the one redirect allowed
      `${SETUP_SCRIPT}:${line} could print or write the registration token: ${text.trim()}`,
    );
    assert.ok(
      SAFE_TOKEN_LINES.some((re) => re.test(text)),
      `${SETUP_SCRIPT}:${line} uses RUNNER_TOKEN in a shape tests/ci-runner-switch.test.ts has not checked: ${text.trim()}. ` +
        `If it is safe (the token can reach no terminal, log or file), add its exact shape to SAFE_TOKEN_LINES.`,
    );
  }
  assert.ok(code.some(({ text }) => /^\s*read -rsp /.test(text)), `${SETUP_SCRIPT}: the token prompt must read with -s (hidden)`);

  // The Windows half: ASCII (Windows PowerShell 5.1 reads a BOM-less file as ANSI), no drive letter but
  // the user profile's own folders, and the runbook's paste block is this very file.
  const ps1 = readFileSync(WINDOWS_SCRIPT, "utf8").replace(/\r\n/g, "\n");
  assert.ok(/^[\x00-\x7F]*$/.test(ps1), `${WINDOWS_SCRIPT} must be plain ASCII — Windows PowerShell 5.1 mis-reads other characters.`);
  for (const [i, text] of ps1.split("\n").entries()) {
    if (/^\s*#/.test(text)) continue;
    assert.doesNotMatch(
      text,
      /\b[A-Za-z]:[\\/]/,
      `${WINDOWS_SCRIPT}:${i + 1} names a drive path (${text.trim()}). It may write only inside the user profile — ` +
        `the owner's photos live on the laptop's other drives.`,
    );
  }
  const doc = readFileSync(RUNNER_DOC, "utf8").replace(/\r\n/g, "\n");
  assert.ok(
    doc.includes("```powershell\n" + ps1.replace(/\n$/, "") + "\n```"),
    `${RUNNER_DOC}'s PowerShell paste block no longer matches ${WINDOWS_SCRIPT}. The owner pastes the block, so copy the ` +
      `script into it verbatim.`,
  );
}

// ── THE JOB LEDGER: what one ci.yml run costs, per event ─────────────────────────────────────────
//
// 🔴 WHY THIS EXISTS (2026-10-27). On 2026-10-19 18:13 Cairo ci.yml was split from 4 jobs a run into 8.
// Nothing failed and nothing turned red: the run count stayed at about 137 a day, but the median billed
// minutes per run went from 9 to 16, so the account's day went from 1,189 to 2,397 minutes. Every job is
// billed in WHOLE minutes, so a 6-second job costs a full minute and a matrix leg pays its own setup and
// install. No check pinned how many jobs an event runs, so the split read as a tidy-up and the bill was
// the first place it showed — on a budget whose "stop usage" setting stops CI, and with it every
// production deploy at the release gate, around day 23 of the month at that rate.
//
// So the jobs each event runs are pinned HERE, by name, with what one run of that set bills and a dated
// note saying where that number came from. Adding a job, a matrix leg or a trigger fails this test until
// the ledger AND its note are changed in the same PR — which puts the cost in front of the reviewer
// before the merge, not on the invoice after it. The numbers are measurements from the jobs API
// (ceil((completed_at − started_at) / 60) per job, skipped jobs excluded); the invoice is still the only
// authority on money (docs/ci-self-hosted-runner.md).
type LedgerEntry = {
  /** Jobs that run on every run of this event, matrix legs spelled the way GitHub names them. */
  jobs: string[];
  /** Jobs that run only when the run asks for them (a dispatch input). Not counted in billedPerRun. */
  optional?: string[];
  billedPerRun: number;
  /** `YYYY-MM-DD: … <n> billed min/run …` — the date, and where the number came from. */
  note: string;
};

export const CI_TRIGGERS = { pull_request: [] as string[], push: ["main", "master"], workflow_dispatch: [] as string[] };

export const CI_JOBS_BY_EVENT: Record<keyof typeof CI_TRIGGERS, LedgerEntry> = {
  pull_request: {
    jobs: ["validate", "static", "unit (1)", "unit (2)", "unit (3)", "unit (4)", "checks"],
    billedPerRun: 17,
    note: "2026-12-15: estimated from the 15 Dec job times with the suite in four legs, 17 billed min/run if the repository were private (validate 1, static 3, unit x4 12, checks 1). It is public since 7 Nov 2026, so GitHub bills 0; the owner asked for a faster CI on 15 Dec.",
  },
  push: {
    jobs: ["validate", "static", "unit (1)", "unit (2)", "unit (3)", "unit (4)", "checks", "release-gate", "mobile"],
    billedPerRun: 25,
    note: "2026-12-15: estimated the same way, 25 billed min/run if private (validate 7 with the build and smoke, static 3, unit x4 12, checks 1, release-gate 1, mobile 1); billed 0 while the repository is public.",
  },
  workflow_dispatch: {
    jobs: ["validate", "static", "unit (1)", "unit (2)", "unit (3)", "unit (4)", "checks", "mobile"],
    optional: ["full-e2e"],
    billedPerRun: 24,
    note: "2026-12-15: not measured, dispatch is rare; estimated as the push run without release-gate, 24 billed min/run if private, 0 while public.",
  },
};

const NOTE_SHAPE = /^\d{4}-\d{2}-\d{2}: .*?(\d+(?:\.\d+)?) billed min\/run/;

type CiJob = { id: string; ifExpr: string | null; matrix: string[] | null };

/** ci.yml's top-level jobs, each with its job-level `if:` and its one-key matrix values, if any. */
function ciJobs(): CiJob[] {
  const out: CiJob[] = [];
  let inJobs = false;
  let current: CiJob | null = null;
  let inMatrix = false;
  for (const { text } of live("ci.yml")) {
    if (/^jobs:\s*$/.test(text)) {
      inJobs = true;
      continue;
    }
    if (!inJobs) continue;
    if (/^\S/.test(text)) break;
    const job = /^ {2}([A-Za-z0-9_-]+):\s*$/.exec(text);
    if (job) {
      current = { id: job[1], ifExpr: null, matrix: null };
      out.push(current);
      inMatrix = false;
      continue;
    }
    if (!current) continue;
    const ifLine = /^ {4}if:\s*(.+?)\s*$/.exec(text);
    if (ifLine) current.ifExpr = ifLine[1];
    if (/^ {6}matrix:\s*$/.test(text)) {
      inMatrix = true;
      continue;
    }
    if (inMatrix) {
      const key = /^ {8}([A-Za-z0-9_-]+):\s*\[([^\]]*)\]\s*$/.exec(text);
      if (key) {
        assert.equal(
          current.matrix,
          null,
          `ci.yml job \`${current.id}\` has a matrix with more than one key. The job ledger counts one key's legs; teach ` +
            `tests/ci-runner-switch.test.ts the new shape, and put its billed minutes in CI_JOBS_BY_EVENT.`,
        );
        current.matrix = key[2].split(",").map((v) => v.trim().replace(/^['"]|['"]$/g, ""));
        continue;
      }
      if (!/^ {8,}/.test(text) && text.trim() !== "") inMatrix = false;
      else if (text.trim() !== "") {
        assert.fail(
          `ci.yml job \`${current.id}\` has a matrix entry this ledger cannot count: ${text.trim()}. Each leg is billed as ` +
            `its own job; teach tests/ci-runner-switch.test.ts the shape and price it in CI_JOBS_BY_EVENT.`,
        );
      }
    }
  }
  return out;
}

type EventKey = keyof typeof CI_TRIGGERS;
const ALL_EVENTS: EventKey[] = ["pull_request", "push", "workflow_dispatch"];

/**
 * Which events a job-level `if:` runs on — from an ALLOW-LIST of the expressions ci.yml uses today.
 * Anything else fails closed: a new condition is a new cost shape, and guessing it would let the
 * ledger read green for a job it has priced wrong.
 */
function eventsFor(job: CiJob): { always: EventKey[]; optional: EventKey[] } {
  const expr = (job.ifExpr ?? "").replace(/^\$\{\{\s*|\s*\}\}$/g, "").replace(/\s+/g, " ").trim();
  if (expr === "" || expr === "!cancelled()") return { always: ALL_EVENTS, optional: [] };
  if (expr === "github.event_name != 'pull_request'") return { always: ["push", "workflow_dispatch"], optional: [] };
  if (expr === "github.event_name == 'push' && github.ref == 'refs/heads/main'") return { always: ["push"], optional: [] };
  if (expr === "github.event_name == 'workflow_dispatch' && github.event.inputs.full_e2e == 'true'") {
    return { always: [], optional: ["workflow_dispatch"] };
  }
  assert.fail(
    `ci.yml job \`${job.id}\` runs under \`if: ${job.ifExpr}\`, which the job ledger does not know. Teach eventsFor() in ` +
      `tests/ci-runner-switch.test.ts which events that runs on, and price it in CI_JOBS_BY_EVENT.`,
  );
}

/** ci.yml's `on:` block: each event, with its branch filter if it has one. */
function ciTriggers(): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  let inOn = false;
  let current: string | null = null;
  let inBranches = false;
  for (const { text } of live("ci.yml")) {
    if (/^on:\s*$/.test(text)) {
      inOn = true;
      continue;
    }
    if (!inOn) continue;
    if (/^\S/.test(text)) break;
    const event = /^ {2}([a-z_]+):\s*$/.exec(text);
    if (event) {
      current = event[1];
      out[current] = [];
      inBranches = false;
      continue;
    }
    if (!current) continue;
    if (/^ {4}branches:\s*$/.test(text)) {
      inBranches = true;
      continue;
    }
    if (/^ {4}\S/.test(text)) inBranches = false;
    const branch = /^ {6}- ([^\s#]+)\s*$/.exec(text);
    if (inBranches && branch) out[current].push(branch[1]);
  }
  return out;
}

function assertCiJobLedger() {
  const why =
    "On 2026-10-19 a split of ci.yml from 4 jobs a run to 8 took the median billed minutes per run from 9 to 16 and the day " +
    "from 1,189 to 2,397 minutes, with nothing pinning it. Change CI_JOBS_BY_EVENT in tests/ci-runner-switch.test.ts — the " +
    "jobs AND billedPerRun AND its dated note — in the same PR, so the cost is read before the merge.";

  // Every trigger is a source of runs, so a new one is a new line on the bill.
  assert.deepEqual(
    ciTriggers(),
    CI_TRIGGERS,
    `ci.yml's triggers changed. Each trigger adds runs, and each run bills CI_JOBS_BY_EVENT's minutes. ${why}`,
  );

  const jobs = ciJobs();
  assert.ok(jobs.length >= 5, `expected to parse at least five ci.yml jobs, found ${jobs.length} — the job parser has stopped matching`);

  const derived: Record<EventKey, { jobs: string[]; optional: string[] }> = {
    pull_request: { jobs: [], optional: [] },
    push: { jobs: [], optional: [] },
    workflow_dispatch: { jobs: [], optional: [] },
  };
  for (const job of jobs) {
    const legs = job.matrix ? job.matrix.map((v) => `${job.id} (${v})`) : [job.id];
    const { always, optional } = eventsFor(job);
    for (const event of always) derived[event].jobs.push(...legs);
    for (const event of optional) derived[event].optional.push(...legs);
  }

  for (const event of ALL_EVENTS) {
    const entry = CI_JOBS_BY_EVENT[event];
    assert.deepEqual(
      [...derived[event].jobs].sort(),
      [...entry.jobs].sort(),
      `ci.yml now runs ${derived[event].jobs.length} job(s) on \`${event}\` (${derived[event].jobs.join(", ")}) but the ledger ` +
        `prices ${entry.jobs.length} (${entry.jobs.join(", ")}). ${why}`,
    );
    assert.deepEqual(
      [...derived[event].optional].sort(),
      [...(entry.optional ?? [])].sort(),
      `ci.yml's optional jobs on \`${event}\` (${derived[event].optional.join(", ") || "none"}) differ from the ledger's ` +
        `(${(entry.optional ?? []).join(", ") || "none"}). ${why}`,
    );
    const note = NOTE_SHAPE.exec(entry.note);
    assert.ok(
      note,
      `CI_JOBS_BY_EVENT.${event}.note must read "YYYY-MM-DD: … <n> billed min/run …" — the date it was measured and the ` +
        `number. It reads: ${entry.note}`,
    );
    assert.equal(
      Number(note[1]),
      entry.billedPerRun,
      `CI_JOBS_BY_EVENT.${event}: billedPerRun is ${entry.billedPerRun} but its note says ${note[1]} billed min/run. Change ` +
        `the two together, so the number always has a date and a source.`,
    );
  }
}

// ── LIBRARY UPDATES SHARE FIVE MACHINES, AND NOBODY ELSE EVER WAITS BEHIND THEM ───────────────────
//
// WHY (2026-12-31). The organization's free plan runs 20 jobs at once. A rewrite of the history restarted 13
// pull requests and `main` in the same seconds; nine were Dependabot's and took about half of the CI minutes,
// so a job that normally waits 7 seconds waited up to 7.5 minutes, the owner's merges included. He chose to let
// the updates use fewer machines. The groups are EVALUATED below for real runs rather than matched as text:
// what matters is which runs share a group, and a group shared by accident would hold a production release.
type CiRun = { head_ref: string; run_id: number };

/** The job-level `concurrency:` of one ci.yml job: its group expression, and its other keys as written. */
function jobConcurrency(id: string): { expression: string; rest: string[] } {
  const lines = live("ci.yml").map(({ text }) => text);
  const start = lines.indexOf(`  ${id}:`, lines.indexOf("jobs:"));
  assert.ok(start > 0, `ci.yml no longer declares a \`${id}\` job`);
  const length = lines.slice(start + 1).findIndex((text) => /^ {2}\S/.test(text));
  const body = lines.slice(start + 1, length === -1 ? undefined : start + 1 + length);
  const at = body.indexOf("    concurrency:");
  assert.ok(at >= 0, `ci.yml job \`${id}\` has no \`concurrency:\`, so nine library updates can take every machine again (31 Dec 2026)`);
  const block: string[] = [];
  for (const text of body.slice(at + 1)) {
    if (!/^ {6}\S/.test(text)) break;
    block.push(text.trim());
  }
  const group = block.map((text) => /^group: \$\{\{ (.+) \}\}$/.exec(text)).find(Boolean);
  assert.ok(group, `ci.yml job \`${id}\`: its concurrency group is not one \${{ }} expression`);
  return { expression: group[1], rest: block.filter((text) => !text.startsWith("group:")) };
}

/** What GitHub would name the group. `&&`, `||` and quoted strings mean the same in both languages here. */
function groupName(expression: string, run: CiRun, part: number): string {
  const evaluate = new Function("startsWith", "format", "github", "matrix", `return (${expression});`) as (...args: unknown[]) => unknown;
  return String(
    evaluate(
      (text: string, prefix: string) => text.toLowerCase().startsWith(prefix.toLowerCase()),
      (template: string, ...values: unknown[]) => template.replace(/\{(\d+)\}/g, (_, i) => String(values[Number(i)])),
      run,
      { part },
    ),
  );
}

function assertLibraryUpdatesShareMachines() {
  const statics = jobConcurrency("static");
  const units = jobConcurrency("unit");
  const parts = ciJobs().find((job) => job.id === "unit")?.matrix?.map(Number) ?? [];
  assert.ok(parts.length > 0, "ci.yml's `unit` job has no matrix parts to count");
  const groups = (run: CiRun) => [groupName(statics.expression, run, 0), ...parts.map((part) => groupName(units.expression, run, part))];

  const updates = [
    { head_ref: "dependabot/npm_and_yarn/playwright-8b903335f3", run_id: 101 },
    { head_ref: "dependabot/github_actions/actions-minor-and-patch-e3816ebe21", run_id: 102 },
  ];
  assert.deepEqual(groups(updates[0]), groups(updates[1]), "two library updates must share their groups, or each new one takes machines of its own");
  assert.equal(new Set(groups(updates[0])).size, parts.length + 1, "each job of one update needs a lane of its own, or an update's parts wait for each other");

  // A push to main and a dispatch have an empty head_ref. Two merges, two of his pull requests, a dispatch:
  // no group is ever shared, between two of these runs or with the library updates.
  const own = [
    { head_ref: "", run_id: 201 },
    { head_ref: "", run_id: 202 },
    { head_ref: "codex/leave-years-ending", run_id: 203 },
    { head_ref: "codex/weekly-deps-refresh-2026-12-27", run_id: 204 },
    { head_ref: "codex/leave-years-ending", run_id: 205 },
  ];
  const names = [...groups(updates[0]), ...own.flatMap(groups)];
  assert.equal(
    new Set(names).size,
    names.length,
    `a run that is not a library update shares a concurrency group, so it would WAIT behind another run — on \`main\` that holds the release: ${names.join(", ")}`,
  );

  for (const [id, { rest }] of Object.entries({ static: statics, unit: units })) {
    assert.deepEqual(
      rest,
      ["queue: max"],
      `ci.yml job \`${id}\` must queue with exactly \`queue: max\`. GitHub's default keeps one waiting job and cancels the ` +
        `rest, and \`cancel-in-progress\` cancels the running one: either turns \`checks\` red on an update that did nothing wrong.`,
    );
  }
}
