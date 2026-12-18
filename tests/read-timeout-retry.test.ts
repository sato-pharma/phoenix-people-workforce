import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { stripComments } from "./support/comment-strip.ts";
import type { PharmacySighting } from "../src/lib/phoenix-crm/customer-potential-rules.ts";
import { readSheetShopSightingsInBox } from "../src/lib/phoenix-crm/server/customer-potential.ts";
import { isReadTimeout, retryReadOnceOnTimeout } from "../src/lib/phoenix-crm/read-retry.ts";
import type { LocatedShop } from "../src/lib/venues/distributor-shop-location-service.ts";

/**
 * A READ THAT TIMED OUT IS TRIED ONCE MORE (owner, 18 Dec 2026: "Add the retry").
 *
 * On 17 Dec at 17:16 Cairo the distributor-codes read behind a rep's nearby-pharmacy list never reached Supabase: no
 * edge-log line, a healthy server and database, and the same read answered in 0.3 s on the reload. The list waited
 * 15 seconds and came back without the distributors' shops. Pinned here:
 *   - `retryReadOnceOnTimeout` repeats a read once on a TIMEOUT only, never on a real database answer, never twice;
 *   - the sheet shops on the customer-potential list go through it, so one lost request no longer drops them;
 *   - a read that still fails keeps the list (an empty addition) and is logged, as before.
 */
const source = (path: string) => stripComments(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));

const timeout = () => Object.assign(new Error("Supabase request timed out."), { name: "AbortError" });
const box = { minLat: 30, maxLat: 30.03, minLon: 31, maxLon: 31.03 };
const shop: LocatedShop = { address: "Tahrir St", book: "ibn_sina", code: "123", latitude: 30.01, longitude: 31.01, name: "Nour Pharmacy", placeId: "p1" };
const sighting = { id: "ibn_sina:123" } as unknown as PharmacySighting;

export async function runReadTimeoutRetryTests(): Promise<void> {
  // ---- the shared helper -----------------------------------------------------------------------------------------
  let calls = 0;
  const answered = await retryReadOnceOnTimeout(async () => {
    calls += 1;
    if (calls === 1) throw timeout();
    return "rows";
  });
  assert.equal(answered, "rows", "HEADLINE: a read lost once is answered by its second try");
  assert.equal(calls, 2);

  calls = 0;
  await assert.rejects(
    retryReadOnceOnTimeout(async () => {
      calls += 1;
      throw timeout();
    }),
    /timed out/,
  );
  assert.equal(calls, 2, "a second timeout is not followed by a third");

  calls = 0;
  await assert.rejects(
    retryReadOnceOnTimeout(async () => {
      calls += 1;
      throw { code: "42501", message: "permission denied" };
    }),
  );
  assert.equal(calls, 1, "a real database answer is never retried");

  calls = 0;
  await retryReadOnceOnTimeout(async () => {
    calls += 1;
    return 1;
  });
  assert.equal(calls, 1, "a read that answers is read once");

  assert.equal(isReadTimeout({ code: "", message: "AbortError: Supabase request timed out." }), true, "the timeout as it was logged on 17 Dec");
  assert.equal(isReadTimeout({ code: "57014", message: "canceling statement due to statement timeout" }), false, "the database's own timeout is an answer");

  // ---- the customer-potential list's sheet shops -----------------------------------------------------------------
  let reads = 0;
  const failures: unknown[] = [];
  const recovered = await readSheetShopSightingsInBox(
    box,
    async () => {
      reads += 1;
      return [shop];
    },
    async (shops) => {
      if (reads === 1) throw timeout();
      return shops.map(() => sighting);
    },
    (error) => failures.push(error),
  );
  assert.deepEqual(recovered, [sighting], "HEADLINE: the distributor-codes read lost on 17 Dec no longer drops the shops from the list");
  assert.equal(reads, 2, "the whole chain is read again, once");
  assert.equal(failures.length, 0, "a read saved by its second try is not logged as a failure");

  reads = 0;
  const lost = await readSheetShopSightingsInBox(
    box,
    async () => {
      reads += 1;
      throw timeout();
    },
    async () => [sighting],
    (error) => failures.push(error),
  );
  assert.deepEqual(lost, [], "two timeouts: the list keeps the pharmacies people recorded and adds no sheet shops");
  assert.equal(reads, 2);
  assert.equal(failures.length, 1, "and the failure is logged once");

  reads = 0;
  failures.length = 0;
  const refused = await readSheetShopSightingsInBox(
    box,
    async () => {
      reads += 1;
      throw { code: "42501", message: "permission denied" };
    },
    async () => [sighting],
    (error) => failures.push(error),
  );
  assert.deepEqual(refused, []);
  assert.equal(reads, 1, "a real database answer is not read again");
  assert.equal(failures.length, 1);

  // ---- the wiring: the list reads its sheet shops through the retrying reader --------------------------------------
  const potential = source("src/lib/phoenix-crm/server/customer-potential.ts");
  // The CNS line passes its own sightings step (owner, 18 Dec 2026: "any distributor. CNS only."), so the call may carry arguments.
  assert.match(potential, /Promise\.all\(\[\s*(?:\/\/[^\n]*\n\s*)*readSheetShopSightingsInBox\(box[,)]/, "loadPharmacySightings reads the sheet shops through the retrying reader");
  assert.match(potential, /retryReadOnceOnTimeout\(\(\) => read\(box\)\.then\(toSightings\)\)/, "the reader retries the whole chain");
  const managerDay = source("src/lib/phoenix-crm/manager-visit-detail.ts");
  assert.match(managerDay, /retryReadOnceOnTimeout\(entry\.read\)/, "Manager Day uses the same shared retry");
}
