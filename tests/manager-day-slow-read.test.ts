import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { stripComments } from "./support/comment-strip.ts";
import { isReadTimeout, managerDayVisitsUnreadNote, settleManagerDayVisits } from "../src/lib/phoenix-crm/manager-visit-detail.ts";

/**
 * THE MANAGER'S DAY SURVIVES A SLOW DATABASE REPLY (owner, 18 Dec 2026: "make the manager-day page survive a slow
 * database reply"). At 14:36 Cairo the ride-along read on /admin/field-crm/manager-day timed out after its 15 seconds,
 * and the whole page said "could not load this day" although everything else on it had been read.
 *
 * Pinned here:
 *   - a read that TIMES OUT is tried once more (owner, 18 Dec 2026: "make the Manager Day page retry a read that times
 *     out once"); a real database answer is never retried, and a second timeout is not followed by a third;
 *   - one kind of visit failing keeps the other kind on the page, and the failed kind is NAMED, never dropped silently;
 *   - the page withholds its figures while a kind is missing, so a short day never reads as the whole one;
 *   - an empty list with a kind missing says the visits could not be read, never "Nothing planned, nothing logged";
 *   - the loader reads the two kinds on their own (never through the all-or-nothing `loadManagerVisitDetails`).
 */
const source = (path: string) => stripComments(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));

type Visit = { id: string; loggedAt: string | null };
const timedOut = () => Promise.reject(Object.assign(new Error("Supabase request timed out."), { name: "AbortError" }));

export async function runManagerDaySlowReadTests(): Promise<void> {
  const own: Visit[] = [
    { id: "own:b", loggedAt: "2026-12-18T09:30:00.000Z" },
    { id: "own:a", loggedAt: "2026-12-18T07:15:00.000Z" },
  ];
  const ride: Visit[] = [{ id: "ride-1", loggedAt: "2026-12-18T08:00:00.000Z" }];

  // ---- one kind times out: the other stays, the missing one is named -------------------------------------------------
  const failures: string[] = [];
  const partial = await settleManagerDayVisits<Visit>(
    [
      { label: "the manager's own visits", read: async () => own },
      { label: "the visits with a rep", read: timedOut },
    ],
    (label, error) => failures.push(`${label}: ${(error as Error).message}`),
  ).catch((error: unknown) =>
    assert.fail(`HEADLINE: a ride-along read that times out no longer loses the manager's own visits — the read threw instead (${(error as Error).message})`),
  );
  assert.deepEqual(
    partial.visits.map((visit) => visit.id),
    ["own:a", "own:b"],
    "HEADLINE: a ride-along read that times out no longer loses the manager's own visits",
  );
  assert.deepEqual(partial.unread, ["the visits with a rep"], "the kind that did not answer is named, so the page can say so");
  assert.deepEqual(failures, ["the visits with a rep: Supabase request timed out."], "and it is logged with its own label");

  // ---- both answer: one list, earliest first, nothing named ------------------------------------------------------------
  const whole = await settleManagerDayVisits<Visit>([
    { label: "the manager's own visits", read: async () => own },
    { label: "the visits with a rep", read: async () => ride },
  ]);
  assert.deepEqual(whole.visits.map((visit) => visit.id), ["own:a", "ride-1", "own:b"], "both kinds together, in the day's order");
  assert.deepEqual(whole.unread, [], "a day read in full names nothing missing");

  // ---- both fail: nothing invented, both named -------------------------------------------------------------------------
  const none = await settleManagerDayVisits<Visit>([
    { label: "the manager's own visits", read: timedOut },
    { label: "the visits with a rep", read: timedOut },
  ]);
  assert.deepEqual(none, { unread: ["the manager's own visits", "the visits with a rep"], visits: [] });

  // ---- a timeout is tried once more: the lost request of 14:36 now saves the page ---------------------------------------
  let rideCalls = 0;
  const recovered = await settleManagerDayVisits<Visit>([
    { label: "the manager's own visits", read: async () => own },
    { label: "the visits with a rep", read: () => (++rideCalls === 1 ? timedOut() : Promise.resolve(ride)) },
  ]);
  assert.equal(rideCalls, 2, "HEADLINE: a read that times out is tried exactly once more");
  assert.deepEqual(recovered.visits.map((visit) => visit.id), ["own:a", "ride-1", "own:b"], "and when the second try answers, the day is whole");
  assert.deepEqual(recovered.unread, [], "nothing is named missing after a retry that answered");

  let stuckCalls = 0;
  const stuck = await settleManagerDayVisits<Visit>([{ label: "the visits with a rep", read: () => (++stuckCalls, timedOut()) }]);
  assert.equal(stuckCalls, 2, "never a third try: two timeouts and the kind is named");
  assert.deepEqual(stuck.unread, ["the visits with a rep"]);

  let refusedCalls = 0;
  const refused = await settleManagerDayVisits<Visit>([
    { label: "the visits with a rep", read: () => (++refusedCalls, Promise.reject({ code: "42501", message: "permission denied for view" })) },
  ]);
  assert.equal(refusedCalls, 1, "a real database answer is never retried — only a timeout is");
  assert.deepEqual(refused.unread, ["the visits with a rep"]);

  assert.equal(isReadTimeout(Object.assign(new Error("Supabase request timed out."), { name: "AbortError" })), true, "the client's own timeout");
  assert.equal(isReadTimeout({ code: "", message: "AbortError: Supabase request timed out." }), true, "the same timeout as PostgREST's plain error object, as it was logged at 14:36");
  assert.equal(isReadTimeout({ code: "57014", message: "canceling statement due to statement timeout" }), false, "a database's own statement timeout carries a code: an answer, not a lost request");
  assert.equal(isReadTimeout({ code: "42501", message: "permission denied" }), false);
  assert.equal(isReadTimeout(null), false);
  assert.equal(isReadTimeout("timed out"), false, "only an error object is judged");

  // ---- the sentence ------------------------------------------------------------------------------------------------------
  assert.equal(managerDayVisitsUnreadNote([]), null, "nothing to say when every kind was read");
  assert.equal(
    managerDayVisitsUnreadNote(["the visits with a rep"]),
    "The visits with a rep could not be read just now, so this day's figures are not shown and the list below may be missing visits. Reload the page in a minute.",
  );
  assert.match(managerDayVisitsUnreadNote(["the manager's own visits", "the visits with a rep"])!, /^The manager's own visits and the visits with a rep could not be read/);

  // ---- the loader and the page ---------------------------------------------------------------------------------------------
  const loader = source("src/lib/phoenix-crm/server/manager-day-detail.ts");
  assert.match(loader, /settleManagerDayVisits\(/, "the day page reads its visits through the settle helper");
  assert.match(loader, /read: \(\) => loadManagerOwnVisitDetails\(visitInput\)/, "his own visits are one read");
  assert.match(loader, /read: \(\) => loadManagerRideAlongDetails\(visitInput\)/, "the ride-alongs are another");
  assert.doesNotMatch(loader, /loadManagerVisitDetails\(/, "never the all-or-nothing read, where one timeout fails the page");
  assert.match(loader, /visitsUnread,/, "the missing kinds reach the page");

  const view = source("src/components/phoenix-crm/manager-day-view.tsx");
  assert.match(
    view,
    /\{visitsUnread \? \(\s*<CrmNote[^>]*tone="warn">\s*<p>\{visitsUnread\}<\/p>\s*<\/CrmNote>\s*\) : \(\s*<CrmStatGrid>\s*<CrmStat label="AM"/,
    "HEADLINE: while a kind is missing the page says so in place of the AM · PM · Pharmacies figures",
  );
  assert.match(view, /\{!visitsUnread && visits\.length > 0 \? \(/, "and withholds the per-kind figures too");
  assert.match(
    view,
    /rows\.length === 0 && visitsUnread \? \(\s*<CrmEmpty message="Reload the page in a minute\." title="The visits could not be read just now" \/>/,
    "an empty list with a kind missing is never \"Nothing planned, nothing logged\"",
  );
}
