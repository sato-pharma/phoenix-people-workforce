import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { buildNextAlert, judgeNotices, readNotices, readRange, readReleaseDate } from "../scripts/nightly-next-security.mjs";

/**
 * THE NIGHTLY NEXT.JS SECURITY CHECK (owner, 31 Dec 2026: "Add the alert").
 *
 * Next.js published 16.5.2 with five high security fixes on 15 Dec 2026, on its own page. GitHub's public feed,
 * which `pnpm audit` and Dependabot read, still did not have them on the 31st, so production ran 16.5.1 for
 * sixteen days with every alarm clean. The ranges on that page are typed by hand, so the two mistakes that would
 * make this worthless are a real fix it reads past, and a finished notice it reports every night for ever.
 */

type Entry = [range: string, fixed: string, name?: string];
const notice = (id: string, severity: string, day: string, summary: string, entries: Entry[]) => ({
  ghsa_id: id,
  severity,
  summary,
  published_at: `${day}T21:24:12Z`,
  withdrawn_at: null,
  html_url: `https://github.com/vercel/next.js/security/advisories/${id}`,
  vulnerabilities: entries.map(([vulnerable_version_range, patched_versions, name = "next"]) => ({
    package: { ecosystem: "npm", name },
    vulnerable_version_range,
    patched_versions,
  })),
});

/** Real notices, their ranges and fixed versions copied as they were typed. */
const DECEMBER = [
  notice("GHSA-7v27-pfr2-q832", "high", "2026-12-15", "Denial of service in self-hosted Next.js image optimization", [[">= 16.0.0, <= 16.5.1", "16.5.2"], [">= 15.5.0, <= 15.5.29", "15.5.31"]]),
  notice("GHSA-v3w4-h9c5-whmh", "medium", "2026-12-15", "Authorization bypass in Next.js middleware (proxy) via duplicate query parameters", [[">= 16.0.0, <= 16.5.1", "16.5.2"]]),
];
const SEPTEMBER = [
  notice("GHSA-cjq9-62q9-8jv4", "high", "2026-09-30", "Server-Side Request Forgery in Image Optimization", [[">= 16.0.0 < 16.3.?", "16.3.?"]]),
  notice("GHSA-4jqv-mc3x-m676", "medium", "2026-09-30", "Cache poisoning of SSG and ISR pages in self-hosted Next.js applications", [[">= 15.0.0", "15.5.?"], [">= 16.0.0", "16.3.?"]]),
  notice("GHSA-h694-7cp9-m8p3", "medium", "2026-09-30", "Cache leak across root param values in nested 'use cache' functions", [["16.3.0", "16.3.8"]]),
];
const OLDER = [
  notice("GHSA-9qr9-h5gf-34mp", "critical", "2025-12-03", "RCE in React Server Components", [[">=14.3.0-canary.77, >=15, >=16", "v16.0.7, v15.5.7, v15.4.8, v15.3.6, v15.2.6, v15.1.9, v15.0.5, 15.6.0-canary.58, 16.1.0-canary.12"]]),
  notice("GHSA-2xp9-vwfh-vxw4", "critical", "2026-08-25", "Unauthenticated Remote Code Execution in Image Optimization", [[">= 10.0.0 < 15.5.24", "15.5.24"], ["< 16.3.3", "16.3.3"]]),
  notice("GHSA-f82v-jwr5-mffw", "critical", "2025-03-21", "Authorization Bypass in Next.js Middleware", [["=> 11.1.4 < 12.3.5", "12.3.5"], ["=>14.0 <14.2.25", "14.2.25"], ["=>15.0 <15.2.3", "15.2.3"], [">= 13.0.0, < 13.5.9", "13.5.9"]]),
];
const ALL = [...DECEMBER, ...SEPTEMBER, ...OLDER];
const RELEASED: Record<string, string> = { "16.5.3": "2026-12-17T20:00:00Z", "16.5.2": "2026-12-15T21:23:41Z", "16.5.1": "2026-12-10T20:00:00Z", "16.3.8": "2026-09-30T21:20:00Z", "16.3.7": "2026-09-29T20:00:00Z", "15.5.31": "2026-12-15T21:20:00Z" };
const judge = (version: string, notices: unknown = ALL, releasedAt: string | null = RELEASED[version] ?? null) => judgeNotices({ notices, version, releasedAt });
const missing = (version: string, notices: unknown = ALL, releasedAt: string | null = RELEASED[version] ?? null) => {
  const verdict = judge(version, notices, releasedAt);
  return verdict.kind === "missing" ? verdict.fixes.map((fix) => fix.url.split("/").at(-1)).sort() : verdict.kind;
};

export async function runNightlyNextSecurityTests() {
  // ── The release it exists for ─────────────────────────────────────────────────────────────────
  const december = judge("16.5.1");
  assert.deepEqual(missing("16.5.1"), ["GHSA-7v27-pfr2-q832", "GHSA-v3w4-h9c5-whmh"], "on 16.5.1 the December fixes are missing and nothing older is");
  assert.ok(december.kind === "missing");
  assert.equal(december.safe, "16.5.2");
  assert.equal(missing("16.5.2"), "clean", "the version that carries the fixes is quiet");
  assert.equal(missing("16.5.3"), "clean", "a finished notice must never come back every night");

  // ── The notices nobody finished: `fixed in 16.3.?` ────────────────────────────────────────────
  assert.deepEqual(
    missing("16.3.7", SEPTEMBER),
    ["GHSA-4jqv-mc3x-m676", "GHSA-cjq9-62q9-8jv4", "GHSA-h694-7cp9-m8p3"],
    "16.3.7 lacks all three, and `16.3.0` fixed in 16.3.8 means the line up to the fix",
  );
  assert.equal(missing("16.3.8", SEPTEMBER), "clean", "16.3.8 came out with the notices, so it is the version that fixed them");
  assert.deepEqual(missing("16.3.8", SEPTEMBER, null), ["GHSA-4jqv-mc3x-m676", "GHSA-cjq9-62q9-8jv4"], "with no release date it says so: a failed read may add a message and never hide one");
  const unnamed = judge("16.3.7", SEPTEMBER);
  assert.ok(unnamed.kind === "missing" && unnamed.safe === null, "no version is called safe while one notice does not name it");

  // ── One notice, several lines ─────────────────────────────────────────────────────────────────
  assert.equal(missing("15.5.31"), "clean", "`< 16.3.3` in one entry does not undo the 15.5.24 fix another entry names");
  assert.deepEqual(missing("16.0.6", OLDER), ["GHSA-2xp9-vwfh-vxw4", "GHSA-9qr9-h5gf-34mp"]);
  assert.deepEqual(missing("16.0.7", OLDER), ["GHSA-2xp9-vwfh-vxw4"], "an open-ended range stops at the fix in our own line");
  assert.deepEqual(missing("14.2.24", OLDER), ["GHSA-2xp9-vwfh-vxw4", "GHSA-f82v-jwr5-mffw"]);

  // ── What it leaves out, and what it never leaves out ──────────────────────────────────────────
  assert.equal(missing("16.5.1", [...OLDER, { ...DECEMBER[0], withdrawn_at: "2026-12-16T00:00:00Z" }]), "clean", "a withdrawn notice is not a missing fix");
  assert.equal(missing("16.5.1", [...OLDER, notice("GHSA-x", "high", "2026-12-15", "Another package", [["<= 16.5.1", "16.5.2", "create-next-app"]])]), "clean");
  const unfixed = judge("16.5.3", [...ALL, notice("GHSA-y", "high", "2026-12-30", "No fix yet", [["<= 16.5.3", ""]])]);
  assert.ok(unfixed.kind === "missing" && unfixed.fixes.length === 1 && unfixed.safe === null, "a notice with no fix yet is still told");
  assert.equal(judge("16.5.3", [...ALL, notice("GHSA-z", "high", "2026-12-30", "A range with no version in it", [["all versions", ""]])]).kind, "missing", "a range it cannot read is told, never skipped");

  // ── The spellings ─────────────────────────────────────────────────────────────────────────────
  const inside = (range: string, version: string) => {
    const verdict = judgeNotices({ notices: [notice("GHSA-r", "high", "2020-01-01", "r", [[range, ""]])], version });
    return verdict.kind === "missing";
  };
  const spellings: Array<[range: string, yes: string[], no: string[]]> = [
    [">= 16.0.0, <= 16.5.1", ["16.0.0", "16.5.1"], ["15.9.9", "16.5.2"]],
    [">=16.0.0  <= 16.5.1", ["16.5.1"], ["16.5.2"]],
    ["<14.2.25, >15.0.0 and <15.2.3", ["14.2.24", "15.0.1", "15.2.2"], ["14.2.25", "15.0.0", "15.2.3"]],
    [">=13.0.0 <13.5.7, >=14.0.0 <14.2.10", ["13.5.6", "14.0.0"], ["13.5.7", "14.2.10"]],
    ["=>14.0 <14.2.25", ["14.0.0", "14.2.24"], ["14.2.25"]],
    ["13.4.0 - 13.5.6", ["13.4.0", "13.5.6"], ["13.3.9", "13.5.7"]],
    ["13.4.0 <= 14.1.0", ["13.4.0", "14.1.0"], ["13.3.9", "14.1.1"]],
    [">= 13.3, >= 14, >=15", ["13.3.0", "15.9.9"], ["13.2.9"]],
    ["> 13.4", ["13.5.0"], ["13.4.9"]],
    ["10.x", ["10.0.0", "10.9.9"], ["11.0.0"]],
    ["<= 15.5", ["15.5.9"], ["15.6.0"]],
    [">= v14.0.0 < 14.1.1", ["14.1.0"], ["14.1.1"]],
    ["12.3.4", ["12.3.4"], ["12.3.5"]],
  ];
  for (const [range, yes, no] of spellings) {
    for (const version of yes) assert.ok(inside(range, version), `\`${range}\` covers ${version}, read as ${JSON.stringify(readRange(range))}`);
    for (const version of no) assert.ok(!inside(range, version), `\`${range}\` does not cover ${version}, read as ${JSON.stringify(readRange(range))}`);
  }

  // ── A question nobody answered is never "clean" ───────────────────────────────────────────────
  for (const [what, notices, version] of [
    ["the request failed", null, "16.5.3"],
    ["a page with no notices at all", [], "16.5.3"],
    ["an error object", { message: "Not Found" }, "16.5.3"],
    ["a version that is a range, not a pin", ALL, "^16.5.3"],
  ] as Array<[string, unknown, string]>) {
    const verdict = judgeNotices({ notices, version });
    assert.equal(verdict.kind, "unread", `${what} must read as "could not run"`);
    assert.match(buildNextAlert({ verdict, now: new Date() }), /could not run/);
  }
  assert.match(buildNextAlert({ verdict: null, now: new Date() }), /could not run/, "a verdict the check never wrote is not a clean night");

  // ── The read ──────────────────────────────────────────────────────────────────────────────────
  type Call = { url: string; auth: string | undefined };
  const server = (answer: (call: Call, n: number) => { status?: number; body?: unknown; next?: string }) => {
    const calls: Call[] = [];
    const fetchImpl = async (url: string, init: { headers: Record<string, string> }) => {
      const call = { url, auth: init.headers.Authorization };
      calls.push(call);
      const { status = 200, body = [], next } = answer(call, calls.length);
      return { ok: status < 300, status, json: async () => body, headers: { get: () => (next ? `<${next}>; rel="next"` : null) } };
    };
    return { calls, fetchImpl };
  };
  const twoPages = server((_, n) => (n === 1 ? { body: [1], next: "https://api.github.com/page-2" } : { body: [2] }));
  assert.deepEqual(await readNotices({ fetchImpl: twoPages.fetchImpl }), [1, 2], "every page is read");
  assert.equal(await readNotices({ fetchImpl: server((_, n) => (n === 1 ? { body: [1], next: "https://api.github.com/page-2" } : { status: 502 })).fetchImpl }), null, "half a list is not an answer");
  assert.equal(await readNotices({ fetchImpl: server(() => ({ body: [1], next: "https://api.github.com/again" })).fetchImpl }), null, "a list that never ends is not an answer");
  const elsewhere = server(() => ({ body: [1], next: "https://example.com/" }));
  assert.equal(await readNotices({ token: "made-up", fetchImpl: elsewhere.fetchImpl }), null);
  assert.equal(elsewhere.calls.length, 1, "the run's token is never carried to another host");
  const refusesToken = server(({ auth }) => (auth ? { status: 403 } : { body: [1] }));
  assert.deepEqual(await readNotices({ token: "made-up", fetchImpl: refusesToken.fetchImpl }), [1], "the page is public: a refused token is not a missing answer");
  assert.equal(await readReleaseDate({ version: "16.5.3", fetchImpl: server(() => ({ body: { published_at: "2026-12-17T20:00:00Z" } })).fetchImpl }), "2026-12-17T20:00:00Z");
  assert.equal(await readReleaseDate({ version: "16.5.3", fetchImpl: async () => { throw new Error("offline"); } }), null);

  // ── The message ───────────────────────────────────────────────────────────────────────────────
  const text = buildNextAlert({ verdict: december, now: new Date("2026-12-16T00:30:00Z") });
  assert.match(text, /^NEXT\.JS SECURITY: Phoenix is missing 2 fixes\n/);
  assert.match(text, /16 Dec, 02:30 Cairo/, "the time is Cairo local, never UTC");
  assert.match(text, /\(1 high, 1 medium\)\. Phoenix is on 16\.5\.1\. The site keeps running and nothing is blocked\./);
  assert.ok(text.indexOf("- high: ") < text.indexOf("- medium: "), "the worst comes first");
  assert.match(text, /Safe version: 16\.5\.2 or newer\nTell Claude: update Next\.js to 16\.5\.2/);
  assert.match(buildNextAlert({ verdict: unnamed, now: new Date() }), /does not name a fixed version yet/);
  const many = Array.from({ length: 11 }, (_, i) => ({ title: `fix ${i}`, severity: "low", url: "u", safe: "16.5.2" }));
  assert.match(buildNextAlert({ verdict: { kind: "missing", version: "16.5.1", safe: "16.5.2", fixes: many }, now: new Date() }), /- and 3 more/, "a list cut short says so");

  // ── It runs every night, and it can reach him ─────────────────────────────────────────────────
  const workflow = readFileSync(".github/workflows/security-scan.yml", "utf8").replaceAll("\r\n", "\n");
  const job = /\n {2}library-warnings:\n([\s\S]*?)\n {2}(?:#|[a-z])/.exec(workflow)?.[1] ?? "";
  const steps = job.split(/\n(?= {6}- name: )/);
  const check = steps.find((step) => step.includes("id: next_security")) ?? "";
  const notify = steps.find((step) => step.includes("- name: Notify Telegram of a missing Next.js security fix")) ?? "";
  assert.match(check, /\n {8}run: node scripts\/nightly-next-security\.mjs(?:\n|$)/, "security-scan.yml no longer asks Next.js's own page");
  assert.match(check, /\n {8}if: \$\{\{ always\(\) && !inputs\.test_alert \}\}/, "a killed audit step above must not silence it");
  assert.doesNotMatch(check, /secrets\./, "the step that reads the internet must not hold a secret");
  assert.match(notify, /if: \$\{\{ always\(\) && steps\.next_security\.outcome == 'failure' \}\}/, "the send must follow the check's outcome");
  assert.match(notify, /\n {8}run: node scripts\/nightly-next-security\.mjs --send(?:\n|$)/);
  for (const step of [check, notify]) assert.match(step, /\n {8}continue-on-error: true/, "a red scheduled run would withhold a deploy");
}
