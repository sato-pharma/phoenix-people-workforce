import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { doclingConvertUrl, doclingTextFromAnswer, readCvTextWithDocling } from "../src/lib/recruitment/cv-docling.ts";

const LONG_CV = `# Sara Mostafa\n\nMedical Representative, Cairo. ${"Experience in pharmaceutical sales across Giza and Cairo. ".repeat(8)}`;
const input = { bytes: Buffer.from("%PDF-1.7 test"), fileName: "cv.pdf", mimeType: "application/pdf" };

export async function runCvDoclingTests() {
  // Dormant until DOCLING_URL is set; a CV never crosses a network in the clear.
  assert.equal(doclingConvertUrl({}), null, "no DOCLING_URL = Docling is never called");
  assert.equal(doclingConvertUrl({ DOCLING_URL: "https://docling.example.com/" }), "https://docling.example.com/v1/convert/file");
  assert.equal(doclingConvertUrl({ DOCLING_URL: "http://localhost:5001" }), "http://localhost:5001/v1/convert/file", "plain http only for this machine");
  assert.equal(doclingConvertUrl({ DOCLING_URL: "http://docling.example.com" }), null, "a CV is never sent over plain http to another host");
  assert.equal(doclingConvertUrl({ DOCLING_URL: "not a url" }), null);

  // The answer is used only when it reads as a CV; anything else falls back to the local reader.
  assert.equal(doclingTextFromAnswer({ document: { md_content: LONG_CV }, status: "success" }), LONG_CV);
  assert.equal(doclingTextFromAnswer({ document: { md_content: "-- 1 of 1 --" }, status: "success" }), null, "page furniture is not a CV");
  assert.equal(doclingTextFromAnswer({ document: { md_content: LONG_CV }, status: "failure" }), null);
  assert.equal(doclingTextFromAnswer(null), null);

  // No address: no call at all.
  let called = 0;
  const never = (async () => {
    called += 1;
    return new Response("{}");
  }) as unknown as typeof fetch;
  assert.equal(await readCvTextWithDocling(input, { env: {}, fetchImpl: never }), null);
  assert.equal(called, 0, "dormant means no request");

  // One multipart POST, the key in X-Api-Key, Markdown asked for.
  let seen: { url: string; init: RequestInit } | null = null;
  const text = await readCvTextWithDocling(input, {
    env: { DOCLING_API_KEY: "k", DOCLING_URL: "https://docling.example.com" },
    fetchImpl: (async (url: string, init: RequestInit) => {
      seen = { init, url };
      return Response.json({ document: { md_content: LONG_CV }, status: "success" });
    }) as unknown as typeof fetch,
  });
  assert.equal(text, LONG_CV);
  assert.ok(seen);
  const sent = seen as { url: string; init: RequestInit };
  assert.equal(sent.url, "https://docling.example.com/v1/convert/file");
  assert.equal((sent.init.headers as Record<string, string>)["X-Api-Key"], "k");
  const form = sent.init.body as FormData;
  assert.equal(form.get("to_formats"), "md");
  assert.ok(form.get("files") instanceof Blob, "the file travels as multipart, never as text in a URL");

  // It can only ever help: a refusal or a dead host answers null, never throws.
  const env = { DOCLING_URL: "https://docling.example.com" };
  assert.equal(await readCvTextWithDocling(input, { env, fetchImpl: (async () => new Response("no", { status: 500 })) as unknown as typeof fetch }), null);
  assert.equal(
    await readCvTextWithDocling(input, {
      env,
      fetchImpl: (async () => {
        throw new Error("ECONNREFUSED");
      }) as unknown as typeof fetch,
    }),
    null,
  );

  // The reader asks Docling first and falls through to the bounded local reader when it answers null.
  const extraction = readFileSync("src/lib/recruitment/cv-extraction.ts", "utf8");
  const docling = extraction.indexOf("const docling = await readCvTextWithDocling(");
  assert.ok(docling > 0 && docling < extraction.indexOf("return await extractCvTextIsolated("), "Docling is tried before the local reader, which stays the fallback");
}
