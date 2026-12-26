// Page files travel as Brotli, 18% smaller than gzip (owner, 26 Dec 2026: "Build smaller pages").
//
// infra/release-files/compress-page-files.mjs makes the copies while the image is built, and
// serve-compressed-page-files.mjs sends them, loaded in front of Next's server by the image's start command. A
// mistake here is not a slow page but a blank one: a script sent under the wrong label does not run at all. So the
// server below answers with Next's OWN file sender and gzip step, and each Brotli answer is held against what Next
// says for the same file. The real image is proven the same way, file by file, in fallback-image.yml.

import { strict as assert } from "node:assert";
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { type IncomingHttpHeaders, request } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { brotliDecompressSync, gunzipSync } from "node:zlib";

import { stripHashComments } from "./support/comment-strip.ts";

const TOOLS = resolve("infra/release-files");
const CHROME = "gzip, deflate, br, zstd";
const script = (name: string) => `/* ${name} */ ${"export const phoenix = (visit) => visit.customer ?? visit.pharmacy;\n".repeat(60)}`;
/** A few letters compress to more than themselves. */
const TINY = "a";

const OWN_FILES: Record<string, string> = {
  "BuildA/_buildManifest.js": script("manifest"),
  "chunks/[hrId]/page.js": script("a name with brackets"),
  "chunks/changed.js": script("changed after the build"),
  "chunks/damaged.js": script("its copy is damaged"),
  "chunks/main.js": script("main"),
  "chunks/style.css": ".phoenix-row { display: grid; }\n".repeat(80),
  "chunks/tiny.js": TINY,
  "media/font.woff2": "a font, already compressed".repeat(100),
  "service-worker/worker.js": script("a service worker"),
};

const SITE_HEADERS = [
  { key: "Content-Security-Policy", value: "default-src 'self'; img-src 'self' data: blob: https:" },
  { key: "X-Content-Type-Options", value: "nosniff" },
];

/** Next's own pieces: the file sender that writes the type, tag and date, and the gzip step in front of it. */
const SERVER = `
const http = require("http");
const path = require("path");
const { serveStatic } = require(${JSON.stringify(resolve("node_modules/next/dist/server/serve-static.js"))});
const compress = require(${JSON.stringify(resolve("node_modules/next/dist/compiled/compression"))})();
const root = path.join(process.cwd(), ".next", "static");
const server = http.createServer({}, async (req, res) => {
  compress(req, res, () => {});
  for (const { key, value } of ${JSON.stringify(SITE_HEADERS)}) res.setHeader(key, value);
  const url = new URL(req.url, "http://x").pathname;
  if (!url.startsWith("/_next/static/")) return void res.end("a page from Next");
  res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
  await serveStatic(req, res, url.slice("/_next/static/".length), { root }).catch(() => {
    res.statusCode = 404;
    res.end("Not Found");
  });
});
server.listen(0, "127.0.0.1", () => console.log("port " + server.address().port));
`;

type Answer = { body: Buffer; headers: IncomingHttpHeaders; status: number };

function write(root: string, files: Record<string, string>) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
}

/** Nothing of this machine's own settings, and none of the test runner's own loader. */
const cleanEnv = (extra: Record<string, string> = {}) =>
  ({ PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, ...extra }) as unknown as NodeJS.ProcessEnv;

function compress(cwd: string, env?: Record<string, string>) {
  const args = [join(TOOLS, "compress-page-files.mjs"), ".next/static", ".next/static-br"];
  const run = spawnSync(process.execPath, args, { cwd, encoding: "utf8", env: cleanEnv(env) });
  assert.equal(run.status, 0, `🔴 the build must go on whatever happened: ${run.stderr}`);
  return JSON.parse(run.stdout) as { event: string; failed: number; files: number; leftOut: number; outcome: string };
}

/** A release folder as the image holds it. */
function release(root: string, name: string, rules: object[]): string {
  const cwd = join(root, name);
  write(join(cwd, ".next/static"), OWN_FILES);
  write(cwd, { ".next/routes-manifest.json": JSON.stringify({ headers: rules }), "server.js": SERVER });
  copyFileSync(join(TOOLS, "serve-compressed-page-files.mjs"), join(cwd, "serve-compressed-page-files.mjs"));
  return cwd;
}

/** Started the way the Dockerfile's CMD starts it. */
async function withServer(cwd: string, work: (port: number, started: Record<string, unknown>) => Promise<void>) {
  const server: ChildProcess = spawn(process.execPath, ["--import", "./serve-compressed-page-files.mjs", "server.js"], {
    cwd,
    env: cleanEnv(),
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  let errors = "";
  server.stderr?.on("data", (part) => (errors += part));
  try {
    const port = await new Promise<number>((done, fail) => {
      server.on("exit", (code) => fail(new Error(`🔴 the server did not start (exit ${code}): ${errors}`)));
      server.stdout?.on("data", (part) => {
        output += part;
        const line = /^port (\d+)$/m.exec(output);
        if (line) done(Number(line[1]));
      });
    });
    await work(port, JSON.parse(output.split("\n")[0]) as Record<string, unknown>);
  } finally {
    server.removeAllListeners("exit");
    const gone = new Promise((done) => server.once("exit", done));
    server.kill();
    await gone;
  }
}

function ask(port: number, path: string, headers: Record<string, string> = {}, method = "GET"): Promise<Answer> {
  return new Promise((done, fail) => {
    const req = request({ agent: false, headers, host: "127.0.0.1", method, path, port, timeout: 10_000 }, (res) => {
      const parts: Buffer[] = [];
      res.on("data", (part: Buffer) => parts.push(part));
      res.on("end", () => done({ body: Buffer.concat(parts), headers: res.headers, status: res.statusCode ?? 0 }));
    });
    req.on("timeout", () => req.destroy(new Error(`🔴 ${path}: the answer never ended`)));
    req.on("error", fail);
    req.end();
  });
}

const opened = ({ body, headers }: Answer) => {
  if (headers["content-encoding"] === "br") return brotliDecompressSync(body).toString();
  return (headers["content-encoding"] === "gzip" ? gunzipSync(body) : body).toString();
};
const file = (name: string) => `/_next/static/${encodeURI(name)}`;
const encodingOf = async (port: number, name: string, accepts: string) =>
  (await ask(port, file(name), { "accept-encoding": accepts })).headers["content-encoding"];

function checkServed(cwd: string, port: number): Promise<{ output: string; status: number | null }> {
  const args = [join(TOOLS, "check-served-page-files.mjs"), `http://127.0.0.1:${port}`, join(cwd, ".next/static-br/index.json")];
  return new Promise((done) => {
    const run = spawn(process.execPath, args, { env: cleanEnv(), stdio: ["ignore", "pipe", "inherit"] });
    let output = "";
    run.stdout.on("data", (part) => (output += part));
    run.on("exit", (status) => done({ output, status }));
  });
}

async function testBrowsersGetTheSmallerCopy(root: string) {
  const cwd = release(root, "release", [
    { headers: SITE_HEADERS, regex: "^(?:/((?:[^/]+?)(?:/(?:[^/]+?))*))?(?:/)?$", source: "/:path*" },
    { has: [{ key: "x", type: "header" }], headers: [{ key: "X-Other", value: "1" }], regex: "^/devices(?:/)?$", source: "/devices" },
  ]);
  const built = compress(cwd);
  assert.deepEqual([built.event, built.outcome, built.files, built.leftOut], ["page_files_compressed", "compressed", 7, 1]);
  assert.ok(!existsSync(join(cwd, ".next/static-br/media")), "a font is already compressed, so it gets no copy");
  assert.ok(
    readdirSync(join(cwd, ".next/static"), { recursive: true }).every((name) => !String(name).endsWith(".br")),
    "🔴 the copies stay out of .next/static, or the next release would carry every file twice",
  );

  // After the build: a file that is no longer the one compressed, a damaged copy, a file carried from the release before.
  write(join(cwd, ".next/static"), { "chunks/carried.js": script("carried"), "chunks/changed.js": `${script("changed")} more` });
  writeFileSync(join(cwd, ".next/static-br/chunks/damaged.js.br"), "half");

  await withServer(cwd, async (port, started) => {
    assert.equal(started.event, "page_files_ready");
    assert.equal(started.outcome, "ready");
    assert.equal(started.files, 5, "every copy but the changed file's and the service worker's");

    for (const name of ["chunks/main.js", "chunks/style.css", "chunks/[hrId]/page.js", "BuildA/_buildManifest.js"]) {
      const small = await ask(port, `${file(name)}?dpl=1`, { "accept-encoding": CHROME });
      const next = await ask(port, file(name), { "accept-encoding": "gzip" });
      assert.equal(small.headers["content-encoding"], "br", `🔴 ${name} travels as Brotli`);
      assert.equal(next.headers["content-encoding"], "gzip", "and as gzip to a browser that has no Brotli");
      assert.equal(opened(small), OWN_FILES[name], `🔴 ${name} opens to the file that was built`);
      assert.ok(small.body.length < next.body.length, `${name}: ${small.body.length} bytes against ${next.body.length}`);
      for (const header of ["cache-control", "content-security-policy", "content-type", "etag", "last-modified", "vary", "x-content-type-options"]) {
        assert.ok(next.headers[header], `Next sends ${header}`);
        assert.equal(small.headers[header], next.headers[header], `🔴 ${name}: ${header} must be exactly what Next sends`);
      }
      assert.equal(small.headers["content-length"], String(small.body.length));

      // The browser asks "has it changed?" with the tag it was given. Next answers, and must recognise it.
      const unchanged = await ask(port, file(name), { "accept-encoding": CHROME, "if-none-match": String(small.headers.etag) });
      assert.equal(unchanged.status, 304, "the tag is one Next knows");
    }

    for (const name of ["chunks/changed.js", "chunks/carried.js", "chunks/damaged.js", "service-worker/worker.js"]) {
      const answer = await ask(port, file(name), { "accept-encoding": CHROME });
      assert.equal(answer.headers["content-encoding"], "gzip", `🔴 ${name}: any doubt goes to Next`);
      assert.equal(opened(answer), readFileSync(join(cwd, ".next/static", name), "utf8"));
    }
    assert.equal(opened(await ask(port, file("chunks/tiny.js"), { "accept-encoding": CHROME })), TINY);

    for (const accepts of ["gzip", "gzip, br;q=0", "br;q=0.0, gzip", "gzip, brotli"]) {
      assert.equal(await encodingOf(port, "chunks/main.js", accepts), "gzip", `🔴 "${accepts}" did not ask for Brotli`);
    }
    for (const accepts of ["br", "gzip;q=0.8, BR;q=1.0", "br ; q=0.5"]) {
      assert.equal(await encodingOf(port, "chunks/main.js", accepts), "br", `"${accepts}" did`);
    }

    const part = await ask(port, file("chunks/main.js"), { "accept-encoding": CHROME, range: "bytes=0-9" });
    assert.deepEqual([part.status, part.headers["content-encoding"], part.body.length], [206, undefined, 10], "a range is a range of the plain file");
    assert.equal((await ask(port, file("chunks/main.js"), { "accept-encoding": CHROME }, "HEAD")).headers["content-encoding"], undefined);
    assert.equal(opened(await ask(port, "/login", { "accept-encoding": CHROME })), "a page from Next");
    for (const path of ["/_next/static/chunks/gone.js", "/_next/static/%E0%A4%A.js", "/_next/static/chunks%2F..%2F..%2F..%2Fserver.js"]) {
      assert.notEqual((await ask(port, path, { "accept-encoding": CHROME })).status, 200, `${path} is Next's to refuse`);
    }

    const { output, status } = await checkServed(cwd, port);
    assert.equal(status, 0, `the image's own check agrees: ${output}`);
    assert.match(output, /^7 page files, 4 sent as Brotli/);
  });
}

/** Whatever is missing or wrong, the server starts and pages arrive as they do without any of this. */
async function testItNeverStopsTheServer(root: string) {
  const everyPath = { headers: SITE_HEADERS, regex: "^/.*$", source: "/:path*" };
  const cases: { break: (cwd: string) => void; name: string; outcome: string; rules: object[] }[] = [
    { break: () => undefined, name: "no-list", outcome: "off", rules: [everyPath] },
    { break: (cwd) => write(cwd, { ".next/static-br/index.json": "<!DOCTYPE html>" }), name: "bad-list", outcome: "off", rules: [everyPath] },
    {
      break: (cwd) => {
        compress(cwd);
        rmSync(join(cwd, ".next/routes-manifest.json"));
      },
      name: "no-site-headers",
      outcome: "off",
      rules: [everyPath],
    },
    // A rule that depends on the visitor cannot be worked out once, so its files stay with Next.
    { break: compress, name: "conditional", outcome: "ready", rules: [everyPath, { ...everyPath, has: [{ key: "x", type: "header" }] }] },
  ];
  // Settled, not raced: every server is stopped before a failure is reported.
  const results = await Promise.allSettled(
    cases.map(async (item) => {
      const cwd = release(root, item.name, item.rules);
      item.break(cwd);
      await withServer(cwd, async (port, started) => {
        assert.equal(started.outcome, item.outcome, item.name);
        assert.equal(started.severity, "WARNING", `${item.name}: the log says page files are not smaller`);
        const answer = await ask(port, file("chunks/main.js"), { "accept-encoding": CHROME });
        assert.deepEqual([answer.status, answer.headers["content-encoding"]], [200, "gzip"], `🔴 ${item.name}: the page still arrives`);
        assert.equal(opened(answer), OWN_FILES["chunks/main.js"]);
        if (item.name === "conditional") {
          const { output, status } = await checkServed(cwd, port);
          assert.equal(status, 1, "🔴 the image's check is red when nothing comes as Brotli");
          assert.match(output, /Nothing came as Brotli/);
        }
      });
    }),
  );
  for (const result of results) if (result.status === "rejected") throw result.reason;

  // The build step: nothing to compress, and no time to do it in.
  const empty = join(root, "empty");
  mkdirSync(empty);
  assert.equal(compress(empty).outcome, "failed");
  assert.deepEqual(JSON.parse(readFileSync(join(empty, ".next/static-br/index.json"), "utf8")), { files: {}, version: 1 }, "🔴 the image copies this folder, so it always exists");
  const late = release(root, "late", []);
  assert.equal(compress(late, { COMPRESS_PAGE_FILES_BUDGET_MS: "-1" }).leftOut, 8, "past its time it leaves files out, it does not fail");
}

/** The start command itself is pinned by carry-release-files.test.ts. */
function testTheImageMakesAndHoldsTheCopies() {
  const lines = stripHashComments(readFileSync("Dockerfile", "utf8")).split(/\r?\n/);
  const at = (pattern: RegExp) => lines.findIndex((line) => pattern.test(line));
  const stage = at(/^FROM base AS page-files$/);
  const finished = at(/^COPY --from=builder \/app\/\.next\/static \.\/\.next\/static$/);
  const made = at(/^RUN UV_THREADPOOL_SIZE=\d+ node compress-page-files\.mjs \.next\/static \.next\/static-br$/);
  const runner = at(/^FROM base AS runner$/);
  assert.ok(stage !== -1 && stage < finished && finished < made && made < runner, "the copies are made from the finished build, in a stage of their own");
  const files = at(/^COPY --from=builder --chown=nextjs:nodejs \/app\/\.next\/static \.\/\.next\/static$/);
  const copies = at(/^COPY --from=page-files --chown=nextjs:nodejs \/app\/\.next\/static-br \.\/\.next\/static-br$/);
  assert.ok(files > runner && copies > files, "🔴 the image holds the copies beside the files");
  assert.ok(at(/^COPY --from=builder .* \/app\/infra\/release-files\/serve-compressed-page-files\.mjs \.\/serve-compressed-page-files\.mjs$/) > runner);
}

export async function runCompressedPageFilesTests() {
  const root = mkdtempSync(join(tmpdir(), "phx-page-files-"));
  try {
    testTheImageMakesAndHoldsTheCopies();
    await testBrowsersGetTheSmallerCopy(root);
    await testItNeverStopsTheServer(root);
  } finally {
    rmSync(root, { force: true, maxRetries: 5, recursive: true, retryDelay: 100 });
  }
}
