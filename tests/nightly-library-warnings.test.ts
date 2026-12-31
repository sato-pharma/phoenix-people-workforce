import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { AUDIT_ARGS } from "../scripts/ci-dependency-audit.mjs";
import { buildLibraryAlert, readAudit, safeVersion, sendTelegram } from "../scripts/nightly-library-warnings.mjs";

/**
 * THE NIGHTLY LIBRARY WARNING (owner, 31 Dec 2026: "Add the nightly alert").
 *
 * Two `ws` advisories published on 30 Dec 2026 at 21:10 UTC closed the release gate on two merges that had
 * touched no library, and nobody was told. The two mistakes that would make this alarm worthless are opposite:
 * staying quiet when the gate is shut, and calling a night "clear" when the question was never answered.
 */

/** What `pnpm audit --audit-level=high --prod --json` really printed on the tree of 817e22424 (trimmed). */
const WS_NIGHT = JSON.stringify({
  advisories: {
    "1255200": {
      findings: [{ version: "8.23.0", paths: [".>openai>ws", ".>puppeteer-core>ws"] }],
      title: "ws: Memory exhaustion DoS via retained backing buffers",
      module_name: "ws",
      patched_versions: ">=8.23.2",
      severity: "high",
      url: "https://github.com/advisories/GHSA-rx28-c24h-x234",
    },
    "1255213": {
      findings: [{ version: "8.23.0", paths: [".>openai>ws", ".>puppeteer-core>ws"] }],
      title: "ws: DoS via uncaught TypeError when parsing WebSocket frames",
      module_name: "ws",
      patched_versions: ">=8.23.2",
      severity: "high",
      url: "https://github.com/advisories/GHSA-w7p6-25gg-jppr",
    },
  },
  metadata: { vulnerabilities: { low: 1, high: 2 }, totalDependencies: 747 },
});

const CLEAN = JSON.stringify({ advisories: {}, metadata: { vulnerabilities: { low: 1 }, totalDependencies: 747 } });
const NOW = new Date("2026-12-31T00:30:00Z");

export async function runNightlyLibraryWarningsTests() {
  // ── The night it exists for ───────────────────────────────────────────────────────────────────
  const blocked = readAudit({ stdout: WS_NIGHT, status: 1 });
  assert.equal(blocked.kind, "blocked", "two high advisories and a red gate must read as a blocked deploy");
  assert.equal(blocked.libraries?.length, 1, "two warnings on one library are one library to fix, not two");

  const alert = buildLibraryAlert({ verdict: blocked, now: NOW });
  assert.match(alert, /next deploy will be blocked/);
  assert.match(alert, /- ws 8\.23\.0 \(2 warnings\), safe version: 8\.23\.2 or newer/, "the message names the library, its version and the safe one");
  assert.match(alert, /Tell Claude: fix the library warning on ws/);
  assert.match(alert, /31 Dec, 02:30 Cairo/, "the time is Cairo local, never UTC");

  // ── Quiet only when the gate itself is open ───────────────────────────────────────────────────
  assert.equal(readAudit({ stdout: CLEAN, status: 0 }).kind, "clean");
  assert.equal(
    readAudit({ stdout: `! Corepack is about to download pnpm\n${CLEAN}`, status: 0 }).kind,
    "clean",
    "a line a tool prints before the report must not turn a clear night into an alarm",
  );

  // ── A question nobody answered is never "clear" ───────────────────────────────────────────────
  const unanswered: Array<[string, { stdout: string; status: number | null }]> = [
    ["npm did not answer", { stdout: "", status: 1 }],
    ["the audit was killed", { stdout: "", status: null }],
    ["an error report instead of an audit", { stdout: '{"error":{"code":"ERR_PNPM_AUDIT_BAD_RESPONSE"}}', status: 1 }],
    ["exit 0 having read no library at all", { stdout: '{"advisories":{},"metadata":{"totalDependencies":0}}', status: 0 }],
    ["a red gate with nothing that explains it", { stdout: CLEAN, status: 1 }],
  ];
  for (const [what, answer] of unanswered) {
    const verdict = readAudit(answer);
    assert.equal(verdict.kind, "unread", `${what} must read as "could not run"`);
    assert.match(buildLibraryAlert({ verdict, now: NOW }), /could not run/);
  }
  assert.match(buildLibraryAlert({ verdict: null, now: NOW }), /could not run/, "a verdict the check never wrote is not a clear night");

  // ── The version line ──────────────────────────────────────────────────────────────────────────
  assert.equal(safeVersion(">=8.23.2"), "8.23.2 or newer");
  assert.equal(safeVersion(">=1.1.21 <2.0.0 || >=2.1.7"), ">=1.1.21 <2.0.0 || >=2.1.7", "a range it cannot shorten is shown whole");
  assert.equal(safeVersion("<0.0.0"), null, "the feed's own spelling of 'no release fixes this'");
  const unfixable = buildLibraryAlert({
    verdict: { kind: "blocked", libraries: [{ name: "braces", versions: ["3.0.3"], safe: ["3.0.4 or newer", null], warnings: 2, url: null }] },
    now: NOW,
  });
  assert.match(unfixable, /no fixed version exists yet/, "one warning with no fix keeps the gate shut, so no version is called safe");

  const many = Array.from({ length: 8 }, (_, i) => ({ name: `lib-${i}`, versions: ["1.0.0"], safe: ["1.0.1 or newer"], warnings: 1, url: null }));
  assert.match(buildLibraryAlert({ verdict: { kind: "blocked", libraries: many }, now: NOW }), /- and 2 more/, "a list cut short says so");

  // ── The send ──────────────────────────────────────────────────────────────────────────────────
  const sent: Array<{ url: string; body: Record<string, unknown> }> = [];
  await sendTelegram({
    token: "made-up-token",
    chatId: "42",
    text: alert,
    fetchImpl: async (url, init) => {
      sent.push({ url, body: JSON.parse(init.body) });
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    },
  });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].body.text, alert);
  assert.ok(!("parse_mode" in sent[0].body), "plain text only: a lone underscore in a parse mode loses the whole message to HTTP 400");
  await assert.rejects(
    sendTelegram({
      token: "made-up-token",
      chatId: "42",
      text: "x",
      fetchImpl: async () => { throw new Error("request to https://api.telegram.org/botmade-up-token/sendMessage failed"); },
    }),
    (error: Error) => /\[token\]/.test(error.message) && !error.message.includes("made-up-token"),
    "a failed send is loud, and its text (a public run log) never carries the token",
  );

  // ── It asks the gate's own question, and it can reach him ─────────────────────────────────────
  assert.deepEqual([...AUDIT_ARGS], ["audit", "--audit-level=high", "--prod"], "the arguments that decide a deploy");
  const workflow = readFileSync(".github/workflows/security-scan.yml", "utf8").replaceAll("\r\n", "\n");
  const job = /\n {2}library-warnings:\n([\s\S]*?)\n {2}(?:#|[a-z])/.exec(workflow)?.[1] ?? "";
  assert.ok(job, "security-scan.yml has no `library-warnings` job, so nothing runs the nightly check");
  const steps = job.split(/\n(?= {6}- name: )/);
  const check = steps.find((step) => step.includes("id: library_warnings")) ?? "";
  const notify = steps.find((step) => step.includes("- name: Notify Telegram of a library warning")) ?? "";
  assert.match(check, /\n {8}run: node scripts\/nightly-library-warnings\.mjs(?:\n|$)/);
  assert.doesNotMatch(check, /secrets\./, "the step that starts pnpm must not hold a secret");
  assert.match(notify, /steps\.library_warnings\.outcome == 'failure'/, "the send must follow the check's outcome");
  assert.match(notify, /\n {8}run: node scripts\/nightly-library-warnings\.mjs --send(?:\n|$)/);
}
