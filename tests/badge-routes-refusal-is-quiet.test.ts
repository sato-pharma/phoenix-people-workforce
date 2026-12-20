import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { stripComments } from "./support/comment-strip.ts";

/**
 * A DIRECT ORDERS BADGE ROUTE ANSWERS A REFUSAL WITH A PLAIN 0 AND NEVER LOGS IT.
 *
 * 20 Dec 2026, 10:03:32 Cairo: one browser tab whose sign-in had ended polled the three standalone
 * Direct Orders badge routes at once. resolveAccessContext handed back the guest context,
 * assertPermission refused it ("Forbidden: Employee cannot read direct_orders.", a SignedOutRefusal),
 * and each route's catch logged that refusal as a server failure — three "count failed" rows on the
 * System Audit and a "New error in Phoenix" message for something that was never broken.
 *
 * The batched badge read (badge-counts-payload.ts) already treats a refusal as the viewer's standing:
 * 0, no log. These three routes now do the same, and keep logging and answering `unavailable: true`
 * for every other failure, so a real outage still shows.
 */
const ROUTES = [
  { file: "app/api/direct-orders/needs-action-count/route.ts", url: "http://localhost/api/direct-orders/needs-action-count" },
  { file: "app/api/direct-orders/unbooked-count/route.ts", url: "http://localhost/api/direct-orders/unbooked-count" },
  { file: "app/api/approvals/direct-orders/pending-count/route.ts", url: "http://localhost/api/approvals/direct-orders/pending-count" },
];

export async function runBadgeRoutesRefusalIsQuietTests() {
  for (const route of ROUTES) {
    // 1. Behaviour: a signed-out caller (no session cookie = the guest context) gets a plain 0 —
    //    no `unavailable`, which the badge store reserves for a read that failed.
    const mod = (await import(`../${route.file}`)) as { GET: (request: Request) => Promise<Response> };
    const response = await mod.GET(new Request(route.url));
    assert.equal(response.status, 200, `${route.file}: a refused badge still answers 200`);
    const body = (await response.json()) as { count?: number; unavailable?: boolean };
    assert.equal(body.count, 0, `${route.file}: a signed-out caller's badge reads 0`);
    assert.notEqual(body.unavailable, true, `${route.file}: a refusal is not a failed read, so it is never "unavailable"`);

    // 2. Shape: the refusal is answered before the error log, and the log still covers everything else.
    const source = stripComments(readFileSync(route.file, "utf8"));
    const catchAt = source.indexOf("} catch (error) {");
    assert.ok(catchAt > 0, `${route.file}: the route keeps its catch`);
    const handler = source.slice(catchAt);
    const refusalAt = handler.indexOf("if (isForbiddenError(error))");
    const logAt = handler.indexOf("logError(");
    assert.ok(refusalAt > 0, `${route.file}: the catch asks isForbiddenError`);
    assert.ok(logAt > refusalAt, `${route.file}: the refusal is answered BEFORE logError, and logError stays for real failures`);
    assert.match(handler.slice(logAt), /unavailable: true/, `${route.file}: a real failure still answers unavailable: true`);
  }
}
