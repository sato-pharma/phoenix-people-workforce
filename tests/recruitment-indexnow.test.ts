import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  INDEXNOW_ENDPOINT,
  INDEXNOW_KEY,
  INDEXNOW_KEY_LOCATION,
  indexNowBody,
  indexNowUrlsFor,
  pingIndexNow,
} from "../src/lib/recruitment/job-posts/indexnow.ts";

export async function runRecruitmentIndexnowTests() {
  // The key is IndexNow's shape (8-128 of a-z, A-Z, 0-9, -) and its file sits at the site root under its own name.
  assert.match(INDEXNOW_KEY, /^[a-zA-Z0-9-]{8,128}$/, "IndexNow refuses a key outside its alphabet");
  assert.equal(INDEXNOW_KEY_LOCATION, `https://satopharma.com/${INDEXNOW_KEY}.txt`, "the key file the website serves from frontend/public");

  // Publish: both careers lists and both apply forms; close: the lists only.
  assert.deepEqual(indexNowUrlsFor("medical-rep-delta"), [
    "https://satopharma.com/en/careers",
    "https://satopharma.com/ar/careers",
    "https://satopharma.com/en/careers/apply?slug=medical-rep-delta",
    "https://satopharma.com/ar/careers/apply?slug=medical-rep-delta",
  ]);
  assert.deepEqual(indexNowUrlsFor(null), ["https://satopharma.com/en/careers", "https://satopharma.com/ar/careers"]);
  assert.ok(indexNowUrlsFor("a b&c")[2].endsWith("slug=a%20b%26c"), "a slug is always URL-encoded");

  // Only satopharma.com addresses ever leave: IndexNow rejects the whole batch for one foreign host.
  const body = indexNowBody(["https://satopharma.com/en/careers", "https://evil.example/x", "not a url"]);
  assert.deepEqual(body, {
    host: "satopharma.com",
    key: INDEXNOW_KEY,
    keyLocation: INDEXNOW_KEY_LOCATION,
    urlList: ["https://satopharma.com/en/careers"],
  });

  // One POST to the shared endpoint, JSON, the body above.
  const calls: { url: string; init: RequestInit }[] = [];
  const accepted = await pingIndexNow(indexNowUrlsFor("x"), (async (url: string, init: RequestInit) => {
    calls.push({ init, url });
    return new Response(null, { status: 202 });
  }) as unknown as typeof fetch);
  assert.deepEqual(accepted, { ok: true, status: 202 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, INDEXNOW_ENDPOINT);
  assert.equal(calls[0].init.method, "POST");
  assert.equal(JSON.parse(String(calls[0].init.body)).urlList.length, 4);

  // It never fails the press: a refusal returns, a network error returns, nothing throws.
  const refused = await pingIndexNow(["https://satopharma.com/en/careers"], (async () => new Response(null, { status: 403 })) as unknown as typeof fetch);
  assert.deepEqual(refused, { ok: false, status: 403 }, "403 = the key file is not live yet; the press still succeeds");
  const thrown = await pingIndexNow(["https://satopharma.com/en/careers"], (async () => {
    throw new Error("network down");
  }) as unknown as typeof fetch);
  assert.deepEqual(thrown, { ok: false, status: null }, "a network error is swallowed, never thrown into the route");
  const nothing = await pingIndexNow(["https://elsewhere.example/"], (async () => {
    throw new Error("must not be called");
  }) as unknown as typeof fetch);
  assert.deepEqual(nothing, { ok: false, status: null }, "no satopharma.com address = no call at all");

  // The ping rides the person's press only, AFTER the website answered: never before, never from a cron.
  const publish = readFileSync("app/api/recruitment/job-posts/publish/route.ts", "utf8");
  assert.ok(
    publish.indexOf("await pingIndexNow(indexNowUrlsFor(published.slug))") > publish.indexOf("await publishJobCardToWebsite("),
    "the publish route pings after the card is up, with its slug",
  );
  const close = readFileSync("app/api/recruitment/job-posts/close/route.ts", "utf8");
  assert.ok(
    close.indexOf("await pingIndexNow(indexNowUrlsFor(null))") > close.indexOf("await closeJobCardOnWebsite("),
    "the close route pings after the card is closed",
  );
}
