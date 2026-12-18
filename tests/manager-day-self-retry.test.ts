import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  isManagerDaySelfRetryDue,
  MANAGER_DAY_LOAD_FAILURE_TEXT,
  MANAGER_DAY_SELF_RETRY_DELAY_MS,
  MANAGER_DAY_SELF_RETRY_QUIET_MS,
  managerDaySelfRetryKey,
  parseManagerDaySelfRetryStamp,
} from "../src/lib/phoenix-crm/manager-day-self-retry.ts";
import { stripComments } from "./support/comment-strip.ts";

/**
 * The manager-day page's failure card tries the page once more by itself, and never more than once (owner, 18 Dec
 * 2026, pressed "Self-retry card": "make the manager-day failure card reload itself once").
 *
 * Measured that day at 14:36 Cairo: one read of Dina Hamdy's day of 17 December never reached Supabase (no edge-log
 * line, while every other request of those fifteen seconds was answered), the page drew "Phoenix CRM could not load
 * this day", and his reload four seconds later loaded it in full.
 */
const ROOT = new URL("../", import.meta.url);
const read = (path: string) => stripComments(readFileSync(new URL(path, ROOT), "utf8"));

const CARD = "src/components/phoenix-crm/manager-day-load-failure.tsx";
const PAGES = [
  "app/(admin)/admin/field-crm/manager-day/[seatId]/[date]/page.tsx",
  "app/employee-portals/field-crm/manager-day/[seatId]/[date]/page.tsx",
] as const;

export async function runManagerDaySelfRetryTests() {
  const t0 = Date.UTC(2026, 11, 18, 12, 36, 18);

  // 1. A first failure tries; a card drawn by that try's own failure does not; a failure long after tries again.
  assert.equal(isManagerDaySelfRetryDue(null, t0), true, "a card on an address never tried must try once");
  const triedAt = t0 + MANAGER_DAY_SELF_RETRY_DELAY_MS;
  assert.equal(
    isManagerDaySelfRetryDue(triedAt, triedAt + 20_000),
    false,
    "the card a failed try draws must NOT try again — that is the loop this rule exists to stop",
  );
  assert.equal(isManagerDaySelfRetryDue(triedAt, triedAt + MANAGER_DAY_SELF_RETRY_QUIET_MS - 1), false);
  assert.equal(isManagerDaySelfRetryDue(triedAt, triedAt + MANAGER_DAY_SELF_RETRY_QUIET_MS), true, "a new failure after the quiet window gets its own one try");
  assert.equal(isManagerDaySelfRetryDue(triedAt, triedAt - 60_000), true, "a stamp in the future proves no try and must not block one");

  // 2. The wait before the try is short, and well inside the window that recognises the try's own answer.
  assert.ok(MANAGER_DAY_SELF_RETRY_DELAY_MS >= 1_000 && MANAGER_DAY_SELF_RETRY_DELAY_MS <= 10_000, "the card waits a few seconds, no more");
  assert.ok(
    MANAGER_DAY_SELF_RETRY_DELAY_MS * 4 < MANAGER_DAY_SELF_RETRY_QUIET_MS,
    "a try that answers slowly must still find its own stamp fresh",
  );

  // 3. Only a real moment counts as a stamp; one address never spends another's try.
  assert.equal(parseManagerDaySelfRetryStamp(String(t0)), t0);
  for (const junk of [null, undefined, "", "  ", "abc", "NaN", "-5", "0", 42]) {
    assert.equal(parseManagerDaySelfRetryStamp(junk), null, `${String(junk)} is not a stamp`);
  }
  const one = managerDaySelfRetryKey("/admin/field-crm/manager-day/SEAT-CNS-DM-AB/2026-12-17");
  const other = managerDaySelfRetryKey("/admin/field-crm/manager-day/SEAT-CNS-DM-AB/2026-12-16");
  assert.notEqual(one, other);
  assert.ok(one.endsWith("/admin/field-crm/manager-day/SEAT-CNS-DM-AB/2026-12-17"));

  // 4. The words are the old title and say what the card does; never an ellipsis.
  assert.equal(MANAGER_DAY_LOAD_FAILURE_TEXT.title, "Phoenix CRM could not load this day");
  assert.match(MANAGER_DAY_LOAD_FAILURE_TEXT.message, /not an empty day/);
  assert.match(MANAGER_DAY_LOAD_FAILURE_TEXT.message, /tries once more by itself/);
  assert.match(MANAGER_DAY_LOAD_FAILURE_TEXT.message, /reload the page in a minute/);
  for (const text of Object.values(MANAGER_DAY_LOAD_FAILURE_TEXT)) {
    assert.doesNotMatch(text, /…|\.\.\./, "the owner's no-ellipsis rule");
  }

  // 5. The card: asks the rule first, stamps INSIDE the timer and BEFORE the one refresh, and sets no state.
  const card = read(CARD);
  assert.match(card, /^\s*"use client";/);
  assert.match(card, /if \(!isManagerDaySelfRetryDue\(readStamp\(key\), Date\.now\(\)\)\) return;/, "the card must ask the once-only rule before it sets a timer");
  const timer = card.match(/window\.setTimeout\(\(\) => \{([\s\S]*?)\}, MANAGER_DAY_SELF_RETRY_DELAY_MS\)/);
  assert.ok(timer, "the try runs in a timer after MANAGER_DAY_SELF_RETRY_DELAY_MS");
  const body = timer[1];
  const stampAt = body.indexOf("writeStamp(key, Date.now())");
  const refreshAt = body.indexOf("router.refresh()");
  assert.ok(stampAt >= 0, "the try must be stamped inside the timer — stamped earlier, a double mount cancels the only try");
  assert.ok(refreshAt > stampAt, "the stamp must be written BEFORE the page is asked again, or a failed try loops");
  assert.equal(card.match(/router\.refresh\(\)/g)?.length, 1, "exactly one refresh");
  assert.match(card, /return \(\) => window\.clearTimeout\(timer\);/, "leaving the page cancels the try");
  assert.doesNotMatch(card, /useState|setState/, "the words never change on screen: no state, no setState in an effect");
  assert.match(card, /MANAGER_DAY_LOAD_FAILURE_TEXT\.message/);

  // 6. Both pages draw the card on a failed load, and neither keeps the old fixed sentence of its own.
  for (const page of PAGES) {
    const source = read(page);
    assert.match(source, /import \{ ManagerDayLoadFailure \} from "@\/components\/phoenix-crm\/manager-day-load-failure";/, `${page} imports the card`);
    assert.match(source, /load\.kind === "failed" \? \(\s*<ManagerDayLoadFailure \/>/, `${page} draws the self-retrying card on a failed load`);
    assert.doesNotMatch(source, /Reload the page in a minute\./, `${page} must not keep its own copy of the failure words`);
  }
}
