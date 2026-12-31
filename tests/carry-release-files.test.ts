// The previous release's page files stay available after a release (owner, 15 Dec 2026: "keep the previous
// release's files available after each release").
//
// A tab opened before a release asks for files by that release's names. Production's log showed three 404s at a
// release switch in a month (tabs open 13 s, 62 s and 1.9 h), each a page that reloaded under someone's hands.
// infra/release-files/carry-release-files.mjs runs in the image before the server and downloads what the release
// still answering has and this one lacks. Here the live release is a real local server; the image itself is proven
// with two containers in .github/workflows/fallback-image.yml on every pull request that touches it.

import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

import {
  CARRY_BUDGET_MS,
  KEEP_REPLACED_MS,
  MAX_CARRIED_BYTES,
  answersPages,
  carryReleaseFiles,
  isSafeFilePath,
  listFileName,
  liveOrigin,
  parseList,
  planCarry,
} from "../infra/release-files/carry-release-files.mjs";
import { stripHashComments } from "./support/comment-strip.ts";

const SECRET = "a-test-value-both-releases-hold";
const LIST = listFileName(SECRET) as string;
const NOW = Date.UTC(2026, 11, 15, 14, 0, 0);
const HOUR = 60 * 60 * 1000;

type Files = Record<string, string>;
type Entry = { path: string; sha256: string; bytes: number; replacedAt: number | null };

const digest = (text: string) => createHash("sha256").update(text).digest("hex");
const entry = (path: string, text: string, replacedAt: number | null = null): Entry => ({
  bytes: Buffer.byteLength(text),
  path,
  replacedAt,
  sha256: digest(text),
});

function release(root: string, name: string, files: Files): string {
  const staticDir = join(root, name, ".next", "static");
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(staticDir, path)), { recursive: true });
    writeFileSync(join(staticDir, path), text);
  }
  return staticDir;
}

const filesOf = (staticDir: string) =>
  readdirSync(staticDir, { recursive: true, withFileTypes: true })
    .filter((item) => item.isFile() && item.name !== LIST)
    .map((item) => join(item.parentPath, item.name).slice(staticDir.length + 1).replaceAll("\\", "/"))
    .sort();

const listOf = (staticDir: string) => parseList(readFileSync(join(staticDir, LIST), "utf8")) as Entry[];

/** Answers for `staticDir` the way Next does: the files that exist, else 404. Counts what was asked. */
function liveRelease(staticDir: string) {
  const asked: string[] = [];
  const fetcher = async (input: string | URL) => {
    const url = new URL(String(input));
    assert.equal(url.origin, "https://live.example", "only the live release is ever asked");
    const path = decodeURIComponent(url.pathname.replace("/_next/static/", ""));
    asked.push(path);
    const full = join(staticDir, path);
    return existsSync(full) ? new Response(readFileSync(full)) : new Response("Not Found", { status: 404 });
  };
  return { asked, fetcher: fetcher as unknown as typeof fetch };
}

const carry = (staticDir: string, fetcher: typeof fetch, now = NOW, budgetMs?: number) =>
  carryReleaseFiles({ budgetMs, fetcher, now, origin: "https://live.example/", secret: SECRET, staticDir });

async function testEachReleaseKeepsTheOneBefore(root: string) {
  // Release A starts with nothing to read: the first release after this shipped, or a lost list.
  const a = release(root, "a", { "chunks/shared.js": "shared", "chunks/a.js": "only in A", "BuildA/_buildManifest.js": "A" });
  const first = await carry(a, liveRelease(join(root, "nothing")).fetcher);
  assert.equal(first.outcome, "no_list");
  assert.equal(listOf(a).length, 3, "🔴 its own list is written even when there was none to read, or no release could ever begin");

  // Release B replaces A.
  const b = release(root, "b", { "chunks/shared.js": "shared", "chunks/[id]/b.js": "only in B" });
  const live = liveRelease(a);
  const second = await carry(b, live.fetcher);
  assert.equal(second.outcome, "carried");
  assert.equal(second.carriedFiles, 2);
  assert.equal(readFileSync(join(b, "chunks/a.js"), "utf8"), "only in A", "🔴 a tab opened on the previous release finds its file");
  assert.ok(existsSync(join(b, "BuildA/_buildManifest.js")), "folders included");
  assert.ok(!live.asked.includes("chunks/shared.js"), "a file both releases have is not downloaded");
  assert.equal(listOf(b).find((file) => file.path === "chunks/a.js")?.replacedAt, NOW, "and the next release is told when it was replaced");

  // Release C, an hour later: B's files because B is the previous release, A's because they are still young.
  const c = release(root, "c", { "chunks/shared.js": "shared", "chunks/c.js": "only in C" });
  await carry(c, liveRelease(b).fetcher, NOW + HOUR);
  assert.deepEqual(filesOf(c), ["BuildA/_buildManifest.js", "chunks/[id]/b.js", "chunks/a.js", "chunks/c.js", "chunks/shared.js"]);

  // Release D, days later: C's own files still (it was the live one until now), A's and B's gone.
  const d = release(root, "d", { "chunks/d.js": "only in D" });
  await carry(d, liveRelease(c).fetcher, NOW + 72 * HOUR);
  assert.deepEqual(filesOf(d), ["chunks/c.js", "chunks/d.js", "chunks/shared.js"], "🔴 the previous release is always kept, the ones before it only for their hours");

  // The same container started again, its disk intact.
  const again = liveRelease(c);
  assert.equal((await carry(d, again.fetcher)).outcome, "already_done");
  assert.equal(again.asked.length, 0);
}

async function testNothingWrongIsEverServed(root: string) {
  const own = { "chunks/own.js": "this release's own" };
  const answer = (files: Entry[], bodies: Record<string, string | Response | (() => Promise<Response>)>) =>
    (async (input: string | URL) => {
      const path = decodeURIComponent(new URL(String(input)).pathname.replace("/_next/static/", ""));
      if (path === LIST) return new Response(JSON.stringify({ files, version: 1 }));
      const body = bodies[path];
      if (typeof body === "function") return body();
      return typeof body === "string" ? new Response(body) : (body ?? new Response("", { status: 404 }));
    }) as unknown as typeof fetch;

  // One bad file never costs the good ones.
  const mixed = release(root, "mixed", own);
  const result = await carry(
    mixed,
    answer(
      [
        entry("chunks/good.js", "good"),
        entry("chunks/changed.js", "what the list promised"),
        entry("chunks/gone.js", "gone"),
        { ...entry("chunks/own.js", "somebody else's"), replacedAt: null },
      ],
      { "chunks/changed.js": "an error page with status 200", "chunks/good.js": "good", "chunks/own.js": "somebody else's" },
    ),
  );
  assert.deepEqual(filesOf(mixed), ["chunks/good.js", "chunks/own.js"], "🔴 a file that is not the listed one is never written");
  assert.equal(readFileSync(join(mixed, "chunks/own.js"), "utf8"), own["chunks/own.js"], "🔴 and this release's own file is never replaced");
  assert.equal(result.failed, 2);
  assert.equal(result.notCarried, 2, "what was missed is counted, not hidden");
  assert.deepEqual(listOf(mixed).map((file) => file.path).sort(), ["chunks/good.js", "chunks/own.js"], "the next release is told only of files that are here");
  assert.ok(!existsSync(join(mixed, "..", "release-files-work")), "no draft folder stays behind");

  // A path that points out of the folder is dropped from the list before anything is fetched.
  for (const path of ["../server.js", "chunks/../../server.js", "/etc/passwd", "chunks\\x.js", "C:/x.js", ".env", "chunks/.hidden", "a//b.js", "", "a/%2e%2e/b.js"]) {
    assert.equal(isSafeFilePath(path), false, `🔴 "${path}" must be refused`);
  }
  for (const path of ["chunks/1r-wx8m_fgrf0.js", "media/font.p.1234.woff2", "chunks/app/(shell)/[hrId]/page-1.js", "~x/_buildManifest.js"]) {
    assert.equal(isSafeFilePath(path), true, `"${path}" is a name Next uses`);
  }
  const good = entry("chunks/good.js", "good");
  const list = (files: unknown[]) => parseList(JSON.stringify({ files, version: 1 }));
  assert.equal(list([good, { ...good, path: "../server.js" }, { ...good, sha256: "x" }, { ...good, bytes: -1 }, null]).length, 1);
  assert.throws(() => parseList("<!DOCTYPE html>"), "a sign-in or error page is not a list");
  assert.throws(() => parseList(JSON.stringify({ files: [], version: 2 })), /not a release file list/);

  // A live release that stops answering: the step ends on its budget and the server starts.
  const slow = release(root, "slow", own);
  const startedAt = Date.now();
  const hanging = (async (input: string | URL, init?: RequestInit) => {
    if (String(input).includes(LIST)) return new Response(JSON.stringify({ files: [good], version: 1 }));
    return new Promise<Response>((_, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("stopped"))));
  }) as unknown as typeof fetch;
  const keepAlive = setTimeout(() => undefined, 5_000);
  const stopped = await carry(slow, hanging, NOW, 200);
  clearTimeout(keepAlive);
  assert.equal(stopped.outcome, "out_of_time");
  assert.ok(Date.now() - startedAt < 3_000, "🔴 a silent live release must not hold the start");
  assert.deepEqual(filesOf(slow), ["chunks/own.js"]);

  // No shared secret: nothing is written, so nothing readable by a stranger appears.
  const noSecret = release(root, "no-secret", own);
  assert.equal((await carryReleaseFiles({ origin: "https://live.example", secret: undefined, staticDir: noSecret })).outcome, "skipped");
  assert.deepEqual(readdirSync(noSecret), ["chunks"]);
}

function testTheCapsKeepTheNewest() {
  const half = MAX_CARRIED_BYTES / 2;
  const file = (path: string, bytes: number, replacedAt: number | null): Entry => ({ bytes, path, replacedAt, sha256: digest(path) });
  const { leftOut, plan } = planCarry({
    liveFiles: [file("older.js", half, NOW - 2 * HOUR), file("previous.js", half, null), file("recent.js", half, NOW - HOUR)],
    now: NOW,
    ownPaths: new Set<string>(),
  });
  assert.deepEqual(plan.map((item: Entry) => item.path), ["previous.js", "recent.js"], "past the cap it is the oldest that goes");
  assert.equal(leftOut, 1);
  const edge = (age: number) => planCarry({ liveFiles: [file("x.js", 1, NOW - age)], now: NOW, ownPaths: new Set<string>() }).plan.length;
  assert.equal(edge(KEEP_REPLACED_MS - 1), 1);
  assert.equal(edge(KEEP_REPLACED_MS), 0);
}

/** The file as the image runs it, and the image's own start command. */
async function testTheImageRunsItAndAlwaysStarts(root: string) {
  const script = resolve("infra/release-files/carry-release-files.mjs");
  const previous = release(root, "run/previous", { "chunks/previous.js": "previous" });
  await carry(previous, liveRelease(join(root, "nothing")).fetcher);

  const run = (cwd: string, env: Record<string, string>) =>
    spawnSync(process.execPath, [script], {
      cwd,
      encoding: "utf8",
      // Nothing of this machine's own settings: a real address or secret here would be used.
      env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, ...env } as unknown as NodeJS.ProcessEnv,
    });
  const noFolder = run(root, { CRON_SECRET: SECRET });
  assert.equal(noFolder.status, 0, "🔴 even with no files folder at all it must hand over to the server");
  assert.equal(JSON.parse(noFolder.stdout).outcome, "failed", "and say so in one line the log can be searched for");
  assert.equal(JSON.parse(noFolder.stdout).event, "release_files_carried");

  release(root, "run/lonely", { "chunks/own.js": "own" });
  const refused = run(join(root, "run/lonely"), { CRON_SECRET: SECRET, RELEASE_FILES_ORIGIN: "http://127.0.0.1:1" });
  assert.equal(refused.status, 0);
  assert.equal(JSON.parse(refused.stdout).outcome, "no_list", "nobody answering is the normal restart after a crash");
  assert.ok(!refused.stdout.includes(SECRET) && !refused.stdout.includes(LIST), "🔴 the log names neither the secret nor the list");

  // The worker and the robot show nobody a page, so they fetch nothing (31 Dec 2026, Railway cost audit).
  for (const role of ["worker", "robot"]) {
    const skipped = run(join(root, "run/lonely"), { CRON_SECRET: SECRET, PHOENIX_PROCESS_ROLE: role, RELEASE_FILES_ORIGIN: "http://127.0.0.1:1" });
    assert.equal(skipped.status, 0);
    const line = JSON.parse(skipped.stdout);
    assert.deepEqual([line.outcome, line.severity], ["not_needed", "INFO"], `🔴 the ${role} must not fetch page files it never serves`);
  }
  for (const role of [undefined, "", "web", "all", "wroker"]) assert.equal(answersPages(role), true, `🔴 role ${role} still answers pages`);

  assert.equal(liveOrigin({ RAILWAY_PUBLIC_DOMAIN: "phoenix.example" }), "https://phoenix.example");
  assert.equal(liveOrigin({}), null, "off Railway there is no live release to ask");

  const dockerfile = stripHashComments(readFileSync("Dockerfile", "utf8"));
  const command = /^CMD (\[.*\])$/m.exec(dockerfile);
  assert.ok(command, "the image has one start command, as a list");
  const [shell, flag, line] = JSON.parse(command[1]) as string[];
  assert.deepEqual([shell, flag], ["sh", "-c"]);
  const bound = /^timeout (\d+) node carry-release-files\.mjs; exec node --import \.\/serve-compressed-page-files\.mjs server\.js$/.exec(line);
  assert.ok(
    bound,
    "🔴 the start command must run the copy under `timeout`, then `; exec node --import ./serve-compressed-page-files.mjs server.js`. `&&` would let a failed copy stop the release; " +
      `without \`exec\` Railway's stop signal never reaches the server. It reads: ${line}`,
  );
  assert.ok(Number(bound[1]) * 1000 > CARRY_BUDGET_MS + 5_000, "the outer limit leaves the step time to finish by itself");
  assert.match(dockerfile, /COPY --from=builder --chown=nextjs:nodejs \/app\/infra\/release-files\/carry-release-files\.mjs \.\/carry-release-files\.mjs/);
  assert.doesNotMatch(readFileSync(".dockerignore", "utf8"), /^infra/m, "the build must be given the file");
}

/** Over a real connection once: a name with brackets, which the address must encode, survives the trip. */
async function testOverARealConnection(root: string) {
  const previous = release(root, "wire/previous", { "chunks/app/(shell)/[hrId]/page-1.js": "a real page file" });
  await carry(previous, liveRelease(join(root, "nothing")).fetcher);
  const server = createServer((req, res) => {
    const full = join(previous, decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname.replace("/_next/static/", "")));
    if (!statSync(full, { throwIfNoEntry: false })?.isFile()) return void res.writeHead(404).end("Not Found");
    res.end(readFileSync(full));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    const next = release(root, "wire/next", { "chunks/next.js": "next" });
    const result = await carryReleaseFiles({ now: NOW, origin, secret: SECRET, staticDir: next });
    assert.equal(result.outcome, "carried", JSON.stringify(result));
    assert.equal(readFileSync(join(next, "chunks/app/(shell)/[hrId]/page-1.js"), "utf8"), "a real page file");
  } finally {
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
  }
}

export async function runCarryReleaseFilesTests() {
  const root = mkdtempSync(join(tmpdir(), "phx-release-files-"));
  try {
    await testEachReleaseKeepsTheOneBefore(root);
    await testNothingWrongIsEverServed(root);
    testTheCapsKeepTheNewest();
    await testTheImageRunsItAndAlwaysStarts(root);
    await testOverARealConnection(root);
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
}
