#!/usr/bin/env node
/**
 * The secret scan's history baseline, keyed by CONTENT, never by commit.
 *
 * WHY THIS EXISTS (10 Dec 2026). Until today the history leg of .github/workflows/security-scan.yml
 * hid old harmless findings through `.gitleaksignore`, whose lines name a finding by
 * `<commit>:<file>:<rule>:<line>`. A commit id is a hash of the whole history before it, so any
 * rewrite of that history gives every later commit a new id. On 27 Nov 2026 `main` was force-pushed
 * with one spreadsheet (`Phoneix system template.xlsx`) scrubbed from every commit that carried it —
 * and from that moment not one of the 21 baseline lines matched anything. The same six harmless lines
 * (test vectors, two field names, the staging project's public anon key, a revoked sheet token) came
 * back under their new commit ids, and the nightly alarm went red on 28 Nov and stayed red: twelve
 * nights of "ROTATE FIRST" for values that were never credentials, which trains everyone to ignore
 * the one alarm that would catch a real key.
 *
 * WHAT IT DOES INSTEAD. A baseline line is `<sha256 of the matched value>  <rule>  <file>`. It survives
 * any history rewrite, a rebase, a cherry-pick and a squash merge, and it moves with the line when
 * the file above it grows. It is still exact: a DIFFERENT value in the same file, on the same line,
 * under the same rule, has a different digest and is reported. The value itself never appears in the
 * baseline, in the log or in the uploaded report — only its digest, and this repository is public.
 *
 * HOW THE WORKFLOW USES IT. The history leg runs gitleaks WITHOUT --redact into $RUNNER_TEMP (never
 * uploaded, never printed, deleted straight after), and this script reads that raw report, drops
 * every finding whose digest is in `.gitleaks-baseline`, and writes the rest REDACTED to the report
 * the job uploads. The digest comes FIRST on purpose: written last, after `<rule>:<file>:`, it reads to
 * gitleaks as `credential-outbox-seal.test.ts: <64 hex>` — a keyword, a colon and a high-entropy value —
 * and the baseline file itself turned up as a finding. A broken baseline line, an unreadable report or a finding that arrives already
 * redacted all throw: a baseline that cannot be applied is a scan that did not run, never a clean one.
 *
 * TO ADD A LINE (only after reading the finding and proving it is not a live credential — a real key
 * is ROTATED first and then baselined):
 *   gitleaks git . --log-opts="-1 <commit>" --report-format json --report-path <somewhere>/raw.json
 *   node scripts/secret-scan/apply-baseline.mjs --print-lines <somewhere>/raw.json
 * and paste the printed line, with a comment saying what it is, into `.gitleaks-baseline`.
 *
 * Pinned by tests/secret-scan-baseline.test.ts.
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

import { refuseUnknownFlags } from "../lib/refuse-arguments.mjs";

// A flag this script does not know is refused, never ignored (scripts/lib/refuse-arguments.mjs).
refuseUnknownFlags({
  name: "apply-baseline",
  entry: import.meta.url,
  known: ["--print-lines"],
  hints: ["usage: apply-baseline.mjs <raw gitleaks json> <baseline file> <redacted output json>", "       apply-baseline.mjs --print-lines <raw gitleaks json>"],
});

/** `<64 lower-case hex>  <rule>  <file>` — the file is the rest of the line, so a path may hold spaces. */
export const BASELINE_LINE = /^([0-9a-f]{64})\s+([a-z0-9][a-z0-9_.-]*)\s+(\S.*)$/;

/** What gitleaks writes into a field when it runs with --redact. */
const REDACTED = "REDACTED";

export function secretDigest(secret) {
  return createHash("sha256").update(String(secret), "utf8").digest("hex");
}

function assertReadable(finding, index) {
  for (const field of ["RuleID", "File", "Secret"]) {
    if (typeof finding?.[field] !== "string" || finding[field] === "") {
      throw new Error(`finding ${index + 1} has no ${field}; the report is not one gitleaks wrote`);
    }
  }
  if (finding.Secret === REDACTED) {
    throw new Error(
      `finding ${index + 1} is already redacted, so its value cannot be matched against the baseline — ` +
        "run the history scan WITHOUT --redact into a temporary file and let this script redact it",
    );
  }
}

export function baselineKey(finding) {
  return `${secretDigest(finding.Secret)}  ${finding.RuleID}  ${finding.File}`;
}

export function parseBaseline(text) {
  const keys = new Set();
  const problems = [];
  String(text)
    .split(/\r?\n/)
    .forEach((raw, index) => {
      const line = raw.trim();
      if (line === "" || line.startsWith("#")) return;
      const parts = BASELINE_LINE.exec(line);
      if (!parts) {
        problems.push(`line ${index + 1} is not <sha256 of the value>  <rule>  <file>`);
        return;
      }
      // Normalised, so two spaces or a tab between the fields still match baselineKey's shape.
      const key = `${parts[1]}  ${parts[2]}  ${parts[3].trim()}`;
      if (keys.has(key)) problems.push(`line ${index + 1} repeats an earlier line`);
      keys.add(key);
    });
  return { keys, problems };
}

/** The finding as it may be uploaded: no value, no matched text, no source line. */
export function redact(finding) {
  const { Secret: _secret, Match: _match, Line: _line, ...rest } = finding;
  return { ...rest, Secret: REDACTED, Match: REDACTED };
}

export function applyBaseline(findings, baselineText) {
  if (!Array.isArray(findings)) throw new Error("the gitleaks report is not a list of findings");
  const { keys, problems } = parseBaseline(baselineText);
  if (problems.length > 0) throw new Error(`.gitleaks-baseline cannot be read: ${problems.join("; ")}`);

  const reported = [];
  const matched = new Set();
  let baselined = 0;
  findings.forEach((finding, index) => {
    assertReadable(finding, index);
    const key = baselineKey(finding);
    if (keys.has(key)) {
      baselined += 1;
      matched.add(key);
    } else {
      reported.push(redact(finding));
    }
  });
  return { reported, baselined, unused: [...keys].filter((key) => !matched.has(key)) };
}

function readFindings(path) {
  const text = readFileSync(path, "utf8").trim();
  // gitleaks writes an empty list as `[]`; an empty file is a scan that never wrote its report.
  if (text === "") throw new Error(`${path} is empty — gitleaks wrote no report`);
  return JSON.parse(text);
}

function main(argv) {
  if (argv[0] === "--print-lines" && argv.length === 2) {
    readFindings(argv[1]).forEach((finding, index) => {
      assertReadable(finding, index);
      console.log(`# line ${finding.StartLine} of ${String(finding.Commit ?? "").slice(0, 10) || "the tree"} — say here what it is`);
      console.log(baselineKey(finding));
    });
    return;
  }
  if (argv.length !== 3) {
    console.error("usage: apply-baseline.mjs <raw gitleaks json> <baseline file> <redacted output json>");
    console.error("       apply-baseline.mjs --print-lines <raw gitleaks json>");
    process.exit(2);
  }
  const [rawPath, baselinePath, outPath] = argv;
  const { reported, baselined, unused } = applyBaseline(readFindings(rawPath), readFileSync(baselinePath, "utf8"));
  writeFileSync(outPath, `${JSON.stringify(reported, null, 2)}\n`);
  // Counts only — never a value. The workflow reads these three numbers for its summary.
  console.log(`reported=${reported.length} baselined=${baselined} unused=${unused.length}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(`apply-baseline: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
