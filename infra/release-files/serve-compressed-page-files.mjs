// Sends the Brotli copy of a page file to a browser that accepts it (owner, 26 Dec 2026: "Build smaller pages").
// The image loads this in front of Next's own server: `node --import ./serve-compressed-page-files.mjs server.js`.
//
// Next has no setting for this. It gzips each page file again for every request and ignores a compressed copy lying
// beside it, so this stands in front of the one `http.createServer` Next calls and answers ONE kind of request:
// a plain GET for a `/_next/static/` file that compress-page-files.mjs made a copy of, from a browser that says `br`.
//
// 🔴 EVERYTHING ELSE GOES TO NEXT, UNTOUCHED, AND SO DOES ANY DOUBT. No index, a file whose size is not the indexed
// one, a copy that cannot be read, a file carried over from the previous release, a range, a revalidation: Next answers
// as it always did, with gzip. Nothing is sent before the copy is in memory, so there is never half an answer to undo.
//
// The answer wears the headers Next would have sent: the site-wide ones are read from Next's own routes manifest, so
// a security header changed in next.config.ts reaches these files too. A header rule this file cannot apply exactly
// (one with a condition) turns it off for the files the rule covers, rather than sending them without it.
//
// Plain Node, no imports from `src/`. Account: docs/deployment.md, "Smaller page files".
// Pinned by tests/compressed-page-files.test.ts and, on the real image, .github/workflows/fallback-image.yml.

import { readFileSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { isMainThread } from "node:worker_threads";

const PREFIX = "/_next/static/";
/** Exactly what Next's own server says for these two. With `nosniff` on, a wrong one would stop the script. */
const CONTENT_TYPES = { ".css": "text/css; charset=UTF-8", ".js": "application/javascript; charset=UTF-8" };

/** True when the browser lists `br` and has not refused it with `q=0`. */
function acceptsBrotli(header) {
  if (typeof header !== "string") return false;
  return header.split(",").some((part) => {
    const [name, ...params] = part.trim().toLowerCase().split(/\s*;\s*/);
    return name === "br" && !params.some((param) => /^q=0(?:\.0*)?$/.test(param));
  });
}

/** The headers next.config.ts puts on this address, or null when one of its rules has a condition. */
function configuredHeaders(rules, address) {
  const headers = {};
  for (const rule of rules) {
    if (!rule.test.test(address)) continue;
    if (rule.conditional) return null;
    for (const { key, value } of rule.headers) headers[key.toLowerCase()] = value;
  }
  return headers;
}

function loadCopies(nextDir) {
  const copiesDir = path.join(nextDir, "static-br");
  const index = JSON.parse(readFileSync(path.join(copiesDir, "index.json"), "utf8"));
  if (index?.version !== 1) throw new Error("not a list of compressed page files");
  const rules = JSON.parse(readFileSync(path.join(nextDir, "routes-manifest.json"), "utf8")).headers.map((rule) => ({
    conditional: Boolean(rule.has?.length || rule.missing?.length),
    headers: rule.headers,
    test: new RegExp(rule.regex),
  }));

  const copies = new Map();
  let compressedBytes = 0;
  for (const [name, { bytes, compressedBytes: small }] of Object.entries(index.files)) {
    const contentType = CONTENT_TYPES[path.extname(name)];
    const original = statSync(path.join(nextDir, "static", ...name.split("/")), { throwIfNoEntry: false });
    // Next gives a service worker its own caching rule, so that folder stays with Next.
    if (!contentType || original?.size !== bytes || name.startsWith("service-worker/")) continue;
    const configured = configuredHeaders(rules, encodeURI(PREFIX + name));
    if (!configured) continue;
    copies.set(name, {
      file: path.join(copiesDir, ...`${name}.br`.split("/")),
      headers: {
        ...configured,
        "cache-control": "public, max-age=31536000, immutable",
        "content-encoding": "br",
        "content-length": small,
        "content-type": contentType,
        // The tag Next gives the same file, so when a browser asks "has it changed?" Next recognises it.
        etag: `W/"${original.size.toString(16)}-${original.mtime.getTime().toString(16)}"`,
        "last-modified": original.mtime.toUTCString(),
        vary: "Accept-Encoding",
      },
      size: small,
    });
    compressedBytes += small;
  }
  return { compressedBytes, copies };
}

function findCopy(copies, req) {
  if (req.method !== "GET" || !req.url?.startsWith(PREFIX)) return null;
  const { headers } = req;
  if (headers.range || headers["if-none-match"] || headers["if-modified-since"]) return null;
  if (!acceptsBrotli(headers["accept-encoding"])) return null;
  try {
    return copies.get(decodeURIComponent(req.url.split("?", 1)[0].slice(PREFIX.length))) ?? null;
  } catch {
    return null; // An address that is not valid text. Next has its own answer for it.
  }
}

function inFrontOf(listener, copies) {
  return function pageFilesFirst(req, res) {
    const copy = findCopy(copies, req);
    if (!copy) return listener.call(this, req, res);
    readFile(copy.file)
      .then((body) => (body.length === copy.size ? body : null))
      .catch(() => null)
      .then((body) => {
        if (!body) return listener.call(this, req, res);
        res.writeHead(200, copy.headers);
        res.end(body);
      });
  };
}

function start() {
  const { compressedBytes, copies } = loadCopies(path.join(process.cwd(), ".next"));
  if (copies.size > 0) {
    const createServer = http.createServer;
    http.createServer = function createServerWithPageFiles(...args) {
      const at = args.findIndex((arg) => typeof arg === "function");
      if (at !== -1) args[at] = inFrontOf(args[at], copies);
      return createServer.apply(this, args);
    };
  }
  return { severity: copies.size > 0 ? "INFO" : "WARNING", outcome: "ready", files: copies.size, compressedBytes };
}

// A thread or a forked helper inherits `--import`. Only the server itself has page files to send.
if (isMainThread && path.basename(process.argv[1] ?? "") === "server.js") {
  let result;
  try {
    result = start();
  } catch (error) {
    result = { severity: "WARNING", outcome: "off", reason: String(error?.message ?? error) };
  }
  console.log(JSON.stringify({ message: "Smaller page files", event: "page_files_ready", ...result }));
}
