import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  BACKED_UP_SUBDIRS,
  classifyXlsxSnapshot,
  isCovered,
  isLockFile,
  readSnapshots,
  readSourceFiles,
  takeXlsxSnapshot,
  xlsxSnapshotLines,
} from "../scripts/repo-doctor-xlsx-snapshot.mjs";
// The printer's own name for the folder it archives into. The backup module repeats the string
// instead of importing it — the hourly job extracts that file ALONE from origin/main — so this is
// the one place the two are checked against each other.
import { SUPERSEDED_DIR } from "../scripts/field-day/print-day.mjs";
import { stripComments } from "./support/comment-strip.ts";

/**
 * The untracked spreadsheets in xlsx/ are in no commit, no branch and no archive ref, and the doctor
 * must never report them as backed up when they are not.
 *
 * WHY THIS EXISTS. On 2026-09-05 an unidentified sweep deleted every TRACKED pdf under xlsx/ from all
 * seven checkouts on this machine at once. Those came back from git. The 103 untracked sheets beside
 * them — 56 MB, including the July closing workbooks, all three .xlsm premium engines, and forty
 * decision sheets the owner had filled in — would not have: `.gitignore` matches `*.xlsx`. A copy did
 * exist in the DR set, taken eleven days earlier and missing 74 of them, and nothing measured that.
 *
 * Two properties are pinned, and they are the two ways this check could quietly stop being a check:
 *
 *   1. COVERAGE IS BY CONTENT, NOT BY NAME. A decision sheet the owner fills in and returns keeps its
 *      filename. Name-only matching would report the filled sheet as covered by the empty version of
 *      itself — a clean bill of health over the one file in the folder that just became irreplaceable.
 *      And every not-knowing state must read LOUD: an unreadable source, an unreadable snapshot root
 *      and an absent backup drive are each their own status, and none of them may print as covered.
 *      That is AGENTS.md rule 1 — a missed file reads as "safely backed up", which is worse than no
 *      check at all because it stops anyone looking.
 *
 *   2. THE REPORT PATH WRITES NOTHING. AGENTS.md section 5 documents repo-doctor as a tool that does
 *      not write, and other sessions rely on that. Only `--snapshot-xlsx` may copy, and the module
 *      may never delete anything at all. Checked at the SOURCE level, because the regression would be
 *      a one-line change in repo-doctor.mjs that no synthetic input can see.
 *
 *   3. THE WRITE IS A DELTA, and it consults the SAME coverage predicate the report does. Measured
 *      2026-09-05: the folder is 56.1 MB but only ~3 MB of it changes on a given day, so a
 *      scheduled FULL copy writes ~20 GB a year against 21.9 GB free — it would fill the disk
 *      inside a year and take the backups with it. A write path with its own idea of "already
 *      backed up" would drift from the report, and the report is what tells anyone whether to
 *      trust the backup at all.
 */

const DOCTOR = "scripts/repo-doctor.mjs";
const MODULE = "scripts/repo-doctor-xlsx-snapshot.mjs";
const NOW = Date.UTC(2026, 8, 5, 2, 0, 0);
const DAY = 86_400_000;

function file(name: string, bytes: number, mtimeMs: number = NOW - DAY) {
  return { name, bytes, mtimeMs };
}

function verdictFor(overrides: Record<string, unknown> = {}) {
  return classifyXlsxSnapshot({
    destinationExists: true,
    sourceFiles: [file("targets - FILL ME.xlsx", 20_952)],
    snapshots: [{ dir: "xlsx-snapshot-2026-09-05", entries: [file("targets - FILL ME.xlsx", 20_952)], mtimeMs: NOW }],
    now: NOW,
    ...overrides,
  });
}

/** Every line the section would print, joined — what a session actually reads. */
function rendered(verdict: Parameters<typeof xlsxSnapshotLines>[0]) {
  return xlsxSnapshotLines(verdict).join("\n");
}

export async function runRepoDoctorXlsxSnapshotTests() {
  // --- 1. Coverage is by content -------------------------------------------------------------

  assert.equal(verdictFor().status, "covered", "an identical file in a snapshot is covered");

  // The core case: same name, different content. The owner filled the sheet in and sent it back.
  const filledIn = classifyXlsxSnapshot({
    destinationExists: true,
    sourceFiles: [file("targets - FILL ME.xlsx", 31_004, NOW)],
    snapshots: [
      { dir: "xlsx-snapshot-2026-08-25", entries: [file("targets - FILL ME.xlsx", 20_952, NOW - 11 * DAY)], mtimeMs: NOW - 11 * DAY },
    ],
    now: NOW,
  });
  assert.equal(filledIn.status, "gap", "a same-named but different file must NOT count as covered");
  assert.equal(filledIn.uncovered.length, 1);
  assert.match(rendered(filledIn), /exist on this disk ONLY/);

  // Same name, same size, but the snapshot predates the source: a re-save that landed on the same
  // byte count. Freshness is the second half of the test for exactly this shape.
  const resaved = classifyXlsxSnapshot({
    destinationExists: true,
    sourceFiles: [file("closing.xlsx", 4096, NOW)],
    snapshots: [{ dir: "xlsx-snapshot-2026-08-25", entries: [file("closing.xlsx", 4096, NOW - DAY)], mtimeMs: NOW - DAY }],
    now: NOW,
  });
  assert.equal(resaved.status, "gap", "a snapshot older than the file it claims to hold is not coverage");

  assert.equal(
    isCovered(file("a.xlsx", 10, NOW), [file("a.xlsx", 10, NOW)]),
    true,
    "an equal-mtime copy IS coverage — `cp -p` preserves mtime, so a strict > would call every fresh snapshot stale",
  );

  // --- 2. Not knowing reads loud, never clean -------------------------------------------------

  for (const [label, verdict] of [
    ["unreadable source", verdictFor({ sourceFiles: null })],
    ["unreadable snapshot root", verdictFor({ snapshots: null })],
    ["backup drive absent", verdictFor({ destinationExists: false })],
  ] as const) {
    const text = rendered(verdict);
    assert.doesNotMatch(text, /every one is also in a snapshot/, `${label} must not print as covered`);
    assert.match(text, /Do NOT read this as clean|NOT CHECKED, not clean/, `${label} must say so out loud`);
    assert.notEqual(verdict.status, "covered", `${label} must not carry the covered status`);
  }

  // A folder with nothing untracked in it is genuinely fine, and must not nag.
  assert.match(rendered(verdictFor({ sourceFiles: [] })), /Nothing here git cannot already recover/);

  // --- 3. Excel lock files are not real files -------------------------------------------------

  assert.equal(isLockFile("~$Head Office employees.xlsx"), true);
  assert.equal(isLockFile("Head Office employees.xlsx"), false);
  assert.equal(
    verdictFor({ sourceFiles: [file("~$open workbook.xlsx", 165, NOW)] }).sourceCount,
    0,
    "a transient Excel lock file must not be counted, or every run reports a file that cannot be kept",
  );

  // --- 4. The report path writes nothing ------------------------------------------------------

  const doctor = stripComments(readFileSync(DOCTOR, "utf8"));

  const guard = doctor.indexOf("if (snapshotXlsx)");
  assert.ok(guard > 0, "repo-doctor must gate the copy behind an explicit --snapshot-xlsx flag");

  // Walk to the end of that if-block, then assert the only call site sits inside it. A regression
  // here would be a single line moved one brace outward, which no fixture input could detect.
  let depth = 0;
  let end = -1;
  for (let i = doctor.indexOf("{", guard); i < doctor.length; i += 1) {
    if (doctor[i] === "{") depth += 1;
    else if (doctor[i] === "}") {
      depth -= 1;
      if (depth === 0) {
        end = i;
        break;
      }
    }
  }
  assert.ok(end > guard, "could not find the end of the --snapshot-xlsx block");

  const callSites = [...doctor.matchAll(/takeXlsxSnapshot\(/g)].map((m) => m.index ?? -1);
  assert.equal(callSites.length, 1, "exactly one call site, so this check cannot be outflanked by a second one");
  assert.ok(
    callSites[0] > guard && callSites[0] < end,
    "takeXlsxSnapshot must be called ONLY inside the --snapshot-xlsx block — the default run writes nothing",
  );

  assert.match(doctor, /args\.includes\("--snapshot-xlsx"\)/, "the flag is opt-in and spelled --snapshot-xlsx");

  // An unreadable xlsx/ is an EMPTY list by the time the copy runs, so it must be answered before "nothing new".
  const block = doctor.slice(guard, end);
  assert.ok(
    block.indexOf("sourceFiles === null") > 0 && block.indexOf("sourceFiles === null") < block.indexOf("nothing new to copy"),
    "an unreadable xlsx/ must never print as 'every sheet is already in a snapshot'",
  );
  assert.match(block, /result\.collided\.length > 0/, "a file skipped for sharing a name must be printed here too");

  // --- 5. The module may never delete ----------------------------------------------------------

  const mod = stripComments(readFileSync(MODULE, "utf8"));
  for (const forbidden of ["rmSync", "unlinkSync", "rmdirSync", "renameSync", "truncateSync"]) {
    assert.doesNotMatch(
      mod,
      new RegExp(`\\b${forbidden}\\b`),
      `${MODULE} must never ${forbidden} — it creates copies and nothing else`,
    );
  }

  // --- 6. The write is a delta, against a real repo and a real snapshot root --------------------

  const repo = mkdtempSync(join(tmpdir(), "phx-xlsx-src-"));
  const root = mkdtempSync(join(tmpdir(), "phx-xlsx-dst-"));
  try {
    execFileSync("git", ["-C", repo, "init", "--quiet"], { stdio: ["ignore", "pipe", "pipe"] });
    mkdirSync(join(repo, "xlsx"));
    writeFileSync(join(repo, "xlsx", "keeps-still.xlsx"), "a".repeat(100));
    writeFileSync(join(repo, "xlsx", "gets-filled-in.xlsx"), "b".repeat(100));

    const first = takeXlsxSnapshot({ repoRoot: repo, snapshotRoot: root, now: Date.UTC(2026, 8, 5) });
    assert.equal(first.copied, 2, "the first run has no earlier snapshot, so it copies everything");
    assert.equal(first.mismatched.length, 0, "every copy must verify by SHA256");
    const firstDir = first.dir;
    assert.ok(firstDir, "a run that copied something must name the directory it wrote to");
    assert.ok(readdirSync(firstDir).includes("MANIFEST.txt"), "a snapshot without a manifest cannot be audited");

    // The owner fills one sheet in and adds another. The untouched one must NOT be copied again.
    writeFileSync(join(repo, "xlsx", "gets-filled-in.xlsx"), "b".repeat(4096));
    writeFileSync(join(repo, "xlsx", "brand-new.xlsx"), "c".repeat(50));

    const second = takeXlsxSnapshot({ repoRoot: repo, snapshotRoot: root, now: Date.UTC(2026, 8, 6) });
    assert.equal(second.copied, 2, "only the changed sheet and the new one");
    assert.equal(second.skipped, 1, "the untouched sheet is already held and must be skipped");
    const secondDir = second.dir;
    assert.ok(secondDir, "a delta that copied something must name the directory it wrote to");
    const wrote = readdirSync(secondDir).filter((n: string) => n !== "MANIFEST.txt").sort();
    assert.deepEqual(wrote, ["brand-new.xlsx", "gets-filled-in.xlsx"]);
    assert.ok(
      !wrote.includes("keeps-still.xlsx"),
      "re-copying an unchanged 56 MB folder daily is what fills the disk — the whole point of the delta",
    );

    // A delta is only restorable if its manifest says so. A folder holding two of three files, with
    // nothing explaining that, is a backup someone will restore from and quietly lose a file.
    const manifest = readFileSync(join(secondDir, "MANIFEST.txt"), "utf8");
    assert.match(manifest, /THIS IS A DELTA/);
    assert.match(manifest, /DATE ORDER, oldest first/);

    // A quiet day writes nothing at all — no empty directory to mistake for a failed run.
    const third = takeXlsxSnapshot({ repoRoot: repo, snapshotRoot: root, now: Date.UTC(2026, 8, 7) });
    assert.equal(third.dir, null, "nothing uncovered means no directory is created");
    assert.equal(third.skipped, 3);

    // And the REPORT agrees with the write — the two must never disagree about what is backed up.
    const after = classifyXlsxSnapshot({
      destinationExists: true,
      sourceFiles: readSourceFiles(repo),
      snapshots: readSnapshots(root),
      now: Date.UTC(2026, 8, 7),
    });
    assert.equal(after.status, "covered", "after a delta run the report must read covered, not gap");
  } finally {
    rmSync(repo, { recursive: true, force: true });
    rmSync(root, { recursive: true, force: true });
  }

  // --- 6b. The field day archives are backed up too (owner, 2026-10-09) ------------------------
  //
  // The backup covered the TOP of xlsx/ and nothing below it. On 2026-10-09 the field day printer
  // began archiving the paper it replaces into `xlsx/field-day-superseded/` — the only copy of a
  // paper that already went to a district manager or the Chief Executive, held by no commit — and he
  // asked for that folder to be covered. Fixtures are `.bin`, never `.pdf`: a test must not leave a
  // protected document type in a temp folder it then clears.

  assert.deepEqual(
    BACKED_UP_SUBDIRS,
    [SUPERSEDED_DIR, "scratch-map-unmapped"],
    "🔴 the backed-up subfolders are the one the printer actually archives into, plus the mapping run's pre-images — this is what catches a rename of the first",
  );

  const archiveRepo = mkdtempSync(join(tmpdir(), "phx-xlsx-arch-src-"));
  const archiveRoot = mkdtempSync(join(tmpdir(), "phx-xlsx-arch-dst-"));
  try {
    execFileSync("git", ["-C", archiveRepo, "init", "--quiet"], { stdio: ["ignore", "pipe", "pipe"] });
    mkdirSync(join(archiveRepo, "xlsx", SUPERSEDED_DIR), { recursive: true });
    mkdirSync(join(archiveRepo, "xlsx", "some-other-folder"), { recursive: true });
    writeFileSync(join(archiveRepo, "xlsx", "Phoenix-CRM-Field-Day-2026-10-08-CNS.bin"), "%PDF live paper");
    writeFileSync(
      join(archiveRepo, "xlsx", SUPERSEDED_DIR, "Phoenix-CRM-Field-Day-2026-10-08-CNS-superseded-948bf66b6.bin"),
      "%PDF the paper that went out",
    );
    writeFileSync(join(archiveRepo, "xlsx", "some-other-folder", "left-behind.bin"), "not covered");

    const sources = readSourceFiles(archiveRepo) ?? [];
    assert.deepEqual(
      sources.map((f) => f.rel).sort(),
      [join(SUPERSEDED_DIR, "Phoenix-CRM-Field-Day-2026-10-08-CNS-superseded-948bf66b6.bin"), "Phoenix-CRM-Field-Day-2026-10-08-CNS.bin"].sort(),
      "🔴 the live paper AND its archive are sources; a file in any OTHER subfolder is still ignored",
    );

    const run = takeXlsxSnapshot({ repoRoot: archiveRepo, snapshotRoot: archiveRoot, now: Date.UTC(2026, 9, 9) });
    assert.equal(run.copied, 2, "both the live paper and the archived one are copied");
    assert.equal(run.mismatched.length, 0, "and both verify by SHA256 from disk on each side");
    assert.deepEqual(run.collided, [], "nothing collided — an archive name carries -superseded-<sha>");
    const held = readdirSync(run.dir!).filter((n: string) => n !== "MANIFEST.txt").sort();
    assert.ok(
      held.includes("Phoenix-CRM-Field-Day-2026-10-08-CNS-superseded-948bf66b6.bin"),
      "🔴 the archived paper is off this disk now — before this it was on the laptop's SSD alone",
    );
    assert.equal(
      readFileSync(join(run.dir!, "Phoenix-CRM-Field-Day-2026-10-08-CNS-superseded-948bf66b6.bin"), "utf8"),
      "%PDF the paper that went out",
      "the copy taken from the subfolder is the subfolder's file, not the live paper beside it",
    );
    assert.ok(!held.includes("left-behind.bin"), "and the unnamed subfolder is still none of the backup's business");

    const report = classifyXlsxSnapshot({
      destinationExists: true,
      sourceFiles: readSourceFiles(archiveRepo),
      snapshots: readSnapshots(archiveRoot),
      now: Date.UTC(2026, 9, 9),
    });
    assert.equal(report.status, "covered", "the report and the write must agree about the archive folder too");

    // 🔴 The snapshot folder is FLAT, so a shared basename would overwrite one copy and name one file
    // in the manifest. It cannot happen with real archive names; if it ever does, that file is NOT
    // copied and the job ends loud rather than reporting a file as backed up when it is not.
    writeFileSync(join(archiveRepo, "xlsx", "collides.bin"), "the top-level one");
    writeFileSync(join(archiveRepo, "xlsx", SUPERSEDED_DIR, "collides.bin"), "the nested one");
    const clash = takeXlsxSnapshot({ repoRoot: archiveRepo, snapshotRoot: archiveRoot, now: Date.UTC(2026, 9, 10) });
    assert.deepEqual(
      clash.collided,
      [join(SUPERSEDED_DIR, "collides.bin")],
      "🔴 the second file sharing a basename is reported, never silently overwritten",
    );
    assert.equal(clash.copied, 1, "and only the first one was copied");
    assert.equal(
      readFileSync(join(clash.dir!, "collides.bin"), "utf8"),
      "the top-level one",
      "the copy that landed is the first source, intact",
    );
    // 🔴 The SAME day again: the first file is held by now, so a clash looked for only among the files still
    // to copy has vanished, and the nested file went over the good copy with a success line (23 Dec 2026).
    const again = takeXlsxSnapshot({ repoRoot: archiveRepo, snapshotRoot: archiveRoot, now: Date.UTC(2026, 9, 10) });
    assert.deepEqual(again.collided, [join(SUPERSEDED_DIR, "collides.bin")], "the clash is still reported on the next run");
    assert.equal(again.dir, null, "and with nothing else to copy, nothing is written");
    assert.equal(
      readFileSync(join(clash.dir!, "collides.bin"), "utf8"),
      "the top-level one",
      "the first file's copy is never overwritten by the second's",
    );
    const againJob = spawnSync(process.execPath, [MODULE, "--repo", archiveRepo, "--root", archiveRoot], { encoding: "utf8" });
    assert.equal(againJob.status, 4, "and the scheduled job stays loud about it on every run");
    assert.doesNotMatch(againJob.stdout, /OK/, "never an OK line for a file that is not backed up");
    // Against a FRESH root, so both files sharing the name are uncovered and the clash is live again:
    // against `archiveRoot` the top-level one is already held and only the nested one would be left.
    const freshRoot = mkdtempSync(join(tmpdir(), "phx-xlsx-arch-loud-"));
    try {
      const loud = spawnSync(process.execPath, [MODULE, "--repo", archiveRepo, "--root", freshRoot], { encoding: "utf8" });
      assert.equal(loud.status, 4, "🔴 and the scheduled job exits non-zero on it — a backup that skips a file must say so");
      assert.match(loud.stderr, /share a name with another source and were NOT copied/);
      assert.match(loud.stderr, new RegExp(SUPERSEDED_DIR.replace(/-/g, "-")), "naming the file it did not copy");
    } finally {
      rmSync(freshRoot, { recursive: true, force: true });
    }
  } finally {
    rmSync(archiveRepo, { recursive: true, force: true });
    rmSync(archiveRoot, { recursive: true, force: true });
  }

  // --- 7. The scheduled job announces every way it can do nothing --------------------------------
  //
  // This entry point IS the nightly job — the wrapper extracts this file from origin/main and runs
  // it, so these exit codes are the only thing the scheduled task records. Each one exists because
  // the alternative is a log that reads fine while nothing is being backed up.

  const job = (args: string[]) =>
    spawnSync(process.execPath, [MODULE, ...args], { encoding: "utf8" });

  const wrongRepo = mkdtempSync(join(tmpdir(), "phx-xlsx-norepo-"));
  const liveRepo = mkdtempSync(join(tmpdir(), "phx-xlsx-live-"));
  const liveRoot = mkdtempSync(join(tmpdir(), "phx-xlsx-root-"));
  try {
    execFileSync("git", ["-C", liveRepo, "init", "--quiet"], { stdio: ["ignore", "pipe", "pipe"] });
    mkdirSync(join(liveRepo, "xlsx"));
    writeFileSync(join(liveRepo, "xlsx", "targets.xlsx"), "x".repeat(64));

    // A wrong --repo must NOT read as "nothing to do". readSourceFiles answers [] for an absent
    // folder, which is right for the report and a false clean for a job: a typo, a moved folder or a
    // drive letter that came back different would log OK, 0 sheets, exit 0, every night, forever.
    const missing = job(["--repo", wrongRepo, "--root", liveRoot]);
    assert.equal(missing.status, 3, "an absent xlsx/ is a failure, never an empty one");
    assert.match(missing.stderr, /does not exist/);
    assert.doesNotMatch(missing.stdout, /OK/, "a wrong --repo must never print OK");

    // An absent destination is REFUSED, never created — inventing it writes the only copy onto the
    // disk the copy exists to survive.
    const noDest = job(["--repo", liveRepo, "--root", join(liveRoot, "not-mounted")]);
    assert.equal(noDest.status, 2);
    assert.match(noDest.stderr, /REFUSED/);
    assert.equal(existsSync(join(liveRoot, "not-mounted")), false, "the destination must not be created");

    const ok = job(["--repo", liveRepo, "--root", liveRoot]);
    assert.equal(ok.status, 0, ok.stderr);
    assert.match(ok.stdout, /copied 1/);

    // Second run, same day, nothing changed: still 0, and it says so rather than copying again.
    const quiet = job(["--repo", liveRepo, "--root", liveRoot]);
    assert.equal(quiet.status, 0, quiet.stderr);
    assert.match(quiet.stdout, /nothing new/);
  } finally {
    for (const d of [wrongRepo, liveRepo, liveRoot]) rmSync(d, { recursive: true, force: true });
  }

  // --- 8. The manifest describes the FOLDER, not just the run that last wrote it ----------------

  // A same-day re-run reuses that day's directory. If the manifest is built from what THIS run
  // copied, every file an earlier run put there vanishes from the record while staying on disk.
  // Measured on the live backup 2026-09-05: 109 files present, 4 listed, under a heading calling
  // the folder the full base. Nothing was lost — coverage reads real directory contents — but the
  // audit record said the backup was almost empty, which is the kind of reading that gets a
  // healthy backup abandoned.
  const mRepo = mkdtempSync(join(tmpdir(), "phx-man-src-"));
  const mRoot = mkdtempSync(join(tmpdir(), "phx-man-dst-"));
  try {
    execFileSync("git", ["-C", mRepo, "init", "--quiet"], { stdio: ["ignore", "pipe", "pipe"] });
    mkdirSync(join(mRepo, "xlsx"));
    writeFileSync(join(mRepo, "xlsx", "first-run-a.xlsx"), "a".repeat(64));
    writeFileSync(join(mRepo, "xlsx", "first-run-b.xlsx"), "b".repeat(64));

    const day = Date.UTC(2026, 8, 5);
    const one = takeXlsxSnapshot({ repoRoot: mRepo, snapshotRoot: mRoot, now: day });
    const oneDir = one.dir;
    assert.ok(oneDir, "the first run must name the directory it wrote");
    assert.equal(one.copied, 2);

    // Later the same day, one more file appears and the job runs again.
    writeFileSync(join(mRepo, "xlsx", "second-run-c.xlsx"), "c".repeat(64));
    const two = takeXlsxSnapshot({ repoRoot: mRepo, snapshotRoot: mRoot, now: day });
    assert.equal(two.dir, oneDir, "a same-day re-run must reuse that day's directory");
    assert.equal(two.copied, 1, "only the new file is copied");

    const onDisk = readdirSync(oneDir).filter((n) => n !== "MANIFEST.txt").sort();
    assert.deepEqual(onDisk, ["first-run-a.xlsx", "first-run-b.xlsx", "second-run-c.xlsx"]);

    const manifest = readFileSync(join(oneDir, "MANIFEST.txt"), "utf8");
    for (const name of onDisk) {
      assert.ok(
        manifest.includes(name),
        `the manifest must list ${name}: a folder holding a file its own manifest omits is a backup ` +
          "nobody can audit, and the omission is invisible until someone needs to restore",
      );
    }
    assert.match(manifest, /Holds\s+: 3 file\(s\) in this folder; this run added 1/);

    // And a QUIET run must reconcile a stale manifest. This is the case that actually bit: the
    // live backup's manifest was wrong, and the repair run copied nothing, took the early return
    // before any manifest was written, and left the record exactly as wrong as it found it. No
    // other path would ever have fixed it - a wrong manifest was only rewritten when a new file
    // happened to appear.
    writeFileSync(join(oneDir, "MANIFEST.txt"), "stale - written by some earlier run\n");
    const quiet = takeXlsxSnapshot({ repoRoot: mRepo, snapshotRoot: mRoot, now: day });
    assert.equal(quiet.dir, null, "a run with nothing to copy still creates no directory");
    assert.equal(quiet.manifestHolds, 3, "the quiet run must reconcile the manifest it found");

    const healed = readFileSync(join(oneDir, "MANIFEST.txt"), "utf8");
    for (const name of onDisk) {
      assert.ok(healed.includes(name), `the reconciled manifest must list ${name}`);
    }
    assert.match(healed, /Holds\s+: 3 file\(s\) in this folder; this run added 0/);

    // Reconciling must never CREATE a folder. A day with no snapshot is not a day to invent one.
    const otherDay = takeXlsxSnapshot({ repoRoot: mRepo, snapshotRoot: mRoot, now: Date.UTC(2026, 8, 9) });
    assert.equal(otherDay.dir, null);
    assert.equal(otherDay.manifestHolds, 0, "no folder for that day, so nothing to reconcile");
    assert.equal(
      readdirSync(mRoot).filter((n) => n.includes("2026-09-09")).length,
      0,
      "a quiet run on a fresh day must not create an empty snapshot folder",
    );
  } finally {
    rmSync(mRepo, { recursive: true, force: true });
    rmSync(mRoot, { recursive: true, force: true });
  }
}
