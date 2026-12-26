// Asks a running Phoenix for its page files twice, as gzip and as Brotli, and proves they are the same files.
//
//   node check-served-page-files.mjs <origin> <index.json>   every file in the image's own list
//   node check-served-page-files.mjs <origin>                the files the sign-in page names (a live site)
//
// It only reads. Exit 0: every Brotli answer opened to the same bytes and wore the same headers as Next's own, and at
// least one was Brotli. Exit 1: something differed, or nothing came as Brotli. Run on the real image by
// .github/workflows/fallback-image.yml. Account: docs/deployment.md, "Smaller page files".

import { readFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import { brotliDecompressSync, gunzipSync } from "node:zlib";

const PARALLEL = 8;
/** These describe the one trip, not the file: how it was packed, when, and by which connection. */
const PER_TRIP = /^(?:accept-ranges|connection|content-encoding|content-length|date|keep-alive|transfer-encoding|x-railway-.*|x-hikari-.*)$/;

const [originArgument, indexFile] = process.argv.slice(2);
if (!originArgument) {
  console.error("usage: node check-served-page-files.mjs <origin> [index.json]");
  process.exit(2);
}
const origin = new URL(originArgument).origin;
const transport = origin.startsWith("https:") ? https : http;
const agent = new transport.Agent({ keepAlive: true, maxSockets: PARALLEL });

function ask(address, encoding) {
  return new Promise((resolve, reject) => {
    const request = transport.get(origin + address, { agent, headers: { "accept-encoding": encoding }, timeout: 20_000 }, (response) => {
      const parts = [];
      response.on("data", (part) => parts.push(part));
      response.on("error", reject);
      response.on("end", () => resolve({ body: Buffer.concat(parts), headers: response.headers, status: response.statusCode }));
    });
    request.on("timeout", () => request.destroy(new Error(`no answer in 20 s: ${address}`)));
    request.on("error", reject);
  });
}

function open({ body, headers }) {
  const encoding = headers["content-encoding"];
  if (encoding === "br") return brotliDecompressSync(body);
  return encoding === "gzip" ? gunzipSync(body) : body;
}

const lasting = (headers) =>
  JSON.stringify(Object.entries(headers).filter(([name]) => !PER_TRIP.test(name)).sort(([a], [b]) => (a < b ? -1 : 1)));

async function addresses() {
  if (indexFile) {
    return Object.keys(JSON.parse(readFileSync(indexFile, "utf8")).files).map((name) => encodeURI(`/_next/static/${name}`));
  }
  const page = open(await ask("/login", "gzip")).toString("utf8");
  return [...new Set(page.match(/\/_next\/static\/[^"'\\\s<>?]+\.(?:js|css)/g) ?? [])];
}

const wanted = await addresses();
const wrong = [];
let brotliFiles = 0;
let brotliBytes = 0;
let gzipBytes = 0;
let next = 0;
await Promise.all(
  Array.from({ length: PARALLEL }, async () => {
    while (next < wanted.length) {
      const address = wanted[next++];
      try {
        const before = await ask(address, "gzip");
        const after = await ask(address, "gzip, deflate, br, zstd");
        gzipBytes += before.body.length;
        brotliBytes += after.body.length;
        if (after.headers["content-encoding"] === "br") brotliFiles += 1;
        if (before.status !== 200 || after.status !== 200) wrong.push(`${address}: HTTP ${before.status} and ${after.status}`);
        else if (!open(before).equals(open(after))) wrong.push(`${address}: not the same file`);
        else if (lasting(before.headers) !== lasting(after.headers)) {
          wrong.push(`${address}: not the same headers\n  gzip   ${lasting(before.headers)}\n  brotli ${lasting(after.headers)}`);
        }
      } catch (error) {
        wrong.push(`${address}: ${error?.message ?? error}`);
      }
    }
  }),
);
agent.destroy();

const kb = (bytes) => `${Math.round(bytes / 1024)} KB`;
const less = gzipBytes > 0 ? Math.round((1 - brotliBytes / gzipBytes) * 100) : 0;
console.log(`${wanted.length} page files, ${brotliFiles} sent as Brotli: ${kb(gzipBytes)} with gzip, ${kb(brotliBytes)} now (${less}% less).`);
if (wrong.length > 0) console.log(`${wrong.length} wrong:\n${wrong.slice(0, 5).join("\n")}`);
if (brotliFiles === 0) console.log("Nothing came as Brotli.");
process.exitCode = wrong.length > 0 || brotliFiles === 0 ? 1 : 0;
