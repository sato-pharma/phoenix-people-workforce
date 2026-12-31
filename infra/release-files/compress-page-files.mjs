// Makes a Brotli copy of every page file (script and style) while the image is built (owner, 26 Dec 2026: "Build
// smaller pages"). Next compresses with gzip only, again for every request; the sign-in page's 20 files are 377 KB that
// way and 308 KB as these copies, and making them once here costs the running server nothing.
//
//   node compress-page-files.mjs <.next/static> <.next/static-br>
//
// It writes `<path>.br` for each file and `index.json`, which names them. serve-compressed-page-files.mjs reads that
// index as the server starts. The copies live BESIDE `.next/static`, never inside it: carry-release-files.mjs lists
// that folder for the next release, and a second copy of everything would double what each release carries.
//
// 🔴 IT NEVER STOPS A BUILD. Whatever goes wrong, the folder and an index exist afterwards and the exit code is 0; a
// file that is not in the index is sent exactly as before. Every copy is opened again and compared before it is named.
//
// Plain Node, no imports from `src/`. Account: docs/deployment.md, "Smaller page files".
// Pinned by tests/compressed-page-files.test.ts.

import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { brotliCompress, brotliDecompress, constants } from "node:zlib";

/** Past this no new file is started. The largest go first, so what is left out is what matters least. */
const BUDGET_MS = Number(process.env.COMPRESS_PAGE_FILES_BUDGET_MS ?? 90_000);
const PARALLEL = Number(process.env.UV_THREADPOOL_SIZE ?? 4);
/** One step under the highest, 11, which took three times the time for another 2% (301 KB). */
const QUALITY = 10;
/** Fonts and pictures are already compressed. */
const PAGE_FILE = /\.(?:js|css)$/;

const compress = promisify(brotliCompress);
const decompress = promisify(brotliDecompress);

async function compressPageFiles(staticDir, outDir) {
  const startedAt = performance.now();
  const files = {};
  let bytes = 0;
  let compressedBytes = 0;
  let failed = 0;
  let leftOut = 0;
  let firstFailure;

  const entries = await readdir(staticDir, { recursive: true, withFileTypes: true });
  const pageFiles = [];
  for (const entry of entries) {
    if (!entry.isFile() || !PAGE_FILE.test(entry.name)) continue;
    const full = path.join(entry.parentPath, entry.name);
    pageFiles.push({ body: await readFile(full), name: path.relative(staticDir, full).split(path.sep).join("/") });
  }
  pageFiles.sort((a, b) => b.body.length - a.body.length);

  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(PARALLEL, pageFiles.length) }, async () => {
      while (next < pageFiles.length) {
        const { body, name } = pageFiles[next++];
        if (performance.now() - startedAt > BUDGET_MS) {
          leftOut += 1;
          continue;
        }
        try {
          const small = await compress(body, {
            params: {
              [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT,
              [constants.BROTLI_PARAM_QUALITY]: QUALITY,
              [constants.BROTLI_PARAM_SIZE_HINT]: body.length,
            },
          });
          if (small.length >= body.length) {
            leftOut += 1;
            continue;
          }
          if (!(await decompress(small)).equals(body)) throw new Error("the copy does not open to the same file");
          const target = path.join(outDir, ...`${name}.br`.split("/"));
          await mkdir(path.dirname(target), { recursive: true });
          await writeFile(target, small);
          files[name] = { bytes: body.length, compressedBytes: small.length };
          bytes += body.length;
          compressedBytes += small.length;
        } catch (error) {
          failed += 1;
          firstFailure ??= `${name}: ${error?.message ?? error}`;
        }
      }
    }),
  );

  return {
    files,
    summary: {
      outcome: failed === 0 ? "compressed" : "compressed_in_part",
      files: Object.keys(files).length,
      bytes,
      compressedBytes,
      leftOut,
      failed,
      ...(firstFailure ? { firstFailure } : {}),
      ms: Math.round(performance.now() - startedAt),
    },
  };
}

const [staticDir, outDir] = process.argv.slice(2);
if (!staticDir || !outDir) {
  console.error("usage: node compress-page-files.mjs <.next/static> <.next/static-br>");
  process.exit(2);
}

let result;
try {
  result = await compressPageFiles(staticDir, outDir);
} catch (error) {
  result = { files: {}, summary: { outcome: "failed", reason: String(error?.message ?? error) } };
}
await mkdir(outDir, { recursive: true });
await writeFile(path.join(outDir, "index.json"), JSON.stringify({ version: 1, files: result.files }));
console.log(JSON.stringify({ message: "Smaller page files", event: "page_files_compressed", ...result.summary }));
