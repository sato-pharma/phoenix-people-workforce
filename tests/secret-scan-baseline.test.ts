import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

import {
  applyBaseline,
  baselineKey,
  parseBaseline,
  secretDigest,
} from "../scripts/secret-scan/apply-baseline.mjs";

/**
 * The secret scan's history baseline is keyed by CONTENT, never by commit (10 Dec 2026).
 *
 * `.gitleaksignore` named each harmless finding by `<commit>:<file>:<rule>:<line>`. On 27 Nov 2026
 * `main` was force-pushed with one spreadsheet scrubbed from its history; every later commit got a new
 * id, all 21 lines stopped matching, and the nightly scan in .github/workflows/security-scan.yml
 * reported the same six harmless values as fresh leaks from 28 Nov to 10 Dec. This suite pins the fix:
 * the baseline survives a commit-id change, still reports a different value in the same place, never
 * lets a value into the uploaded report, and the workflow really routes the history leg through it.
 */
const ROOT = process.cwd();
const read = (relative: string) => readFileSync(path.join(ROOT, relative), "utf8").replace(/\r\n/g, "\n");

// Invented values only — none of these has ever been a credential anywhere.
const FAKE = "Stand-in-Value-0000-Never-Real"; // gitleaks:allow — an invented test value
const OTHER = "A-Different-Stand-in-1111"; // gitleaks:allow — an invented test value

function finding(overrides: Record<string, unknown> = {}) {
  return {
    RuleID: "generic-api-key",
    File: "tests/example.test.ts",
    StartLine: 12,
    Commit: "1111111111111111111111111111111111111111",
    Secret: FAKE,
    Match: `token = "${FAKE}"`,
    Line: `const token = "${FAKE}";`,
    ...overrides,
  };
}

export function runSecretScanBaselineTests() {
  const baseline = `# a comment\n\n${baselineKey(finding())}\n`;

  // 1. The whole point: the same value in a REWRITTEN commit (new id, moved line) is still baselined.
  {
    const rewritten = finding({ Commit: "2222222222222222222222222222222222222222", StartLine: 40 });
    const result = applyBaseline([finding(), rewritten], baseline);
    assert.equal(result.baselined, 2, "a new commit id or a moved line must not un-baseline a known value");
    assert.equal(result.reported.length, 0);
    assert.deepEqual(result.unused, []);
  }

  // 2. Still exact: a different value, or the same value in another file or under another rule, is reported.
  {
    const result = applyBaseline(
      [finding({ Secret: OTHER }), finding({ File: "src/other.ts" }), finding({ RuleID: "jwt" })],
      baseline,
    );
    assert.equal(result.baselined, 0);
    assert.equal(result.reported.length, 3, "only the exact rule, file and value is baselined");
    assert.equal(result.unused.length, 1, "a baseline line nothing matched is counted as unused");
  }

  // 3. The uploaded report never carries a value — this repository is public.
  {
    const { reported } = applyBaseline([finding({ Secret: OTHER, Match: `k="${OTHER}"`, Line: `x ${OTHER}` })], baseline);
    const text = JSON.stringify(reported);
    assert.ok(!text.includes(OTHER), "the redacted report must not contain the value in any field");
    assert.equal(reported[0].Secret, "REDACTED");
    assert.equal(reported[0].Match, "REDACTED");
    assert.equal(reported[0].File, "tests/example.test.ts");
    assert.equal(reported[0].Commit, finding().Commit, "commit, file and line stay, so a human can find it");
  }

  // 4. A baseline that cannot be applied is a scan that did not run — it throws, never reports clean.
  assert.throws(() => applyBaseline([finding()], "not-a-baseline-line\n"), /cannot be read/);
  assert.throws(() => applyBaseline([finding()], `${baselineKey(finding())}\n${baselineKey(finding())}\n`), /repeats/);
  assert.throws(() => applyBaseline([finding({ Secret: "REDACTED" })], baseline), /already redacted/);
  assert.throws(() => applyBaseline([{ RuleID: "x", File: "y" }], baseline), /no Secret/);
  assert.throws(() => applyBaseline({} as unknown as unknown[], baseline), /not a list/);

  // 5. The digest is plain sha256 of the value, so a line computed anywhere matches.
  assert.equal(secretDigest(FAKE), createHash("sha256").update(FAKE, "utf8").digest("hex"));

  // 5b. The digest comes first and the file is the rest of the line: extra spacing or a tab still
  //     matches, and a path with a space in it ("Phoneix system template.xlsx") is one path.
  {
    const spaced = finding({ File: "docs/a file with spaces.txt" });
    const loose = `${secretDigest(FAKE)}\tgeneric-api-key     docs/a file with spaces.txt   \n`;
    assert.equal(applyBaseline([spaced], loose).baselined, 1);
    assert.throws(() => applyBaseline([finding()], "generic-api-key:tests/example.test.ts:" + secretDigest(FAKE)), /cannot be read/,
      "the old digest-last shape is refused — written last, the digest reads to gitleaks as a keyword's value");
  }

  // 6. The committed baseline parses and holds the seven values that turned the nightly scan red from
  //    28 Nov 2026 (each matched again by content on 10 Dec, under its rewritten commit id).
  {
    const { keys, problems } = parseBaseline(read(".gitleaks-baseline"));
    assert.deepEqual(problems, [], ".gitleaks-baseline must parse");
    const digests = new Set([...keys].map((key) => key.slice(0, 64)));
    for (const prefix of ["5cff7ee42fdf", "b4a6d84572b0", "8246ef07a213", "868c2d187106", "3340b2693cb7", "de40d5c96595", "a6857dbb02b6"]) {
      assert.ok([...digests].some((digest) => digest.startsWith(prefix)), `the baseline keeps the value ${prefix}…`);
    }
  }

  // 7. `.gitleaksignore` holds no entry at all: a commit-keyed line goes stale on any rewrite, and a
  //    commit-less one hides that file and line in every commit, future ones included.
  {
    const entries = read(".gitleaksignore")
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line !== "" && !line.startsWith("#"));
    assert.deepEqual(entries, [], ".gitleaksignore must stay empty — use .gitleaks-baseline (content) or gitleaks:allow (tree)");
  }

  // 8. The workflow's history leg really goes through the baseline, and never uploads or redacts early.
  {
    const workflow = read(".github/workflows/security-scan.yml");
    const start = workflow.indexOf("- name: Scan git history for secrets (gitleaks)");
    const end = workflow.indexOf("- name: Upload gitleaks report");
    assert.ok(start > 0 && end > start, "the history leg and the upload step are both present, in order");
    const code = workflow
      .slice(start, end)
      .split("\n")
      .filter((line) => !line.trim().startsWith("#"))
      .join("\n");
    assert.match(code, /--report-path "\$RAW_REPORT"/, "gitleaks writes its raw report to RAW_REPORT");
    assert.match(code, /RAW_REPORT="\$\{RUNNER_TEMP\}\//, "RAW_REPORT lives in RUNNER_TEMP, outside the checkout");
    assert.doesNotMatch(code, /--redact/, "a redacted report cannot be matched by value — the script redacts");
    assert.match(
      code,
      /node scripts\/secret-scan\/apply-baseline\.mjs "\$RAW_REPORT" \.gitleaks-baseline gitleaks-history-report\.json/,
      "the history findings pass through the content baseline",
    );
    assert.match(code, /rm -f "\$RAW_REPORT"/, "the raw report is deleted once read");
    assert.match(code, /COUNT=\$\(jq 'length' gitleaks-history-report\.json\)/, "the verdict counts the filtered report");

    const upload = workflow.slice(end, workflow.indexOf("\n      - name:", end + 10));
    assert.match(upload, /gitleaks-history-report\.json/, "the filtered, redacted report is uploaded");
    assert.doesNotMatch(upload, /RAW_REPORT|RUNNER_TEMP|raw\.json/, "the raw report is never uploaded");
  }
}
