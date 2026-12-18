import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { stripComments } from "./support/comment-strip.ts";
import { REP_TODAY_UNREAD, settleRepTodayRead } from "../src/lib/phoenix-crm/rep-today-read.ts";

/**
 * THE REP'S "YOUR DAY" PANEL SAYS WHEN IT COULD NOT BE READ (owner, 18 Dec 2026: "Fix the Today panel"). Between 8
 * and 16 Dec it vanished from the rep's landing 24 times, in four bursts of database timeouts, with nothing on the
 * page to say why or that a reload would bring it back.
 *
 * Pinned here:
 *   - a read that TIMES OUT is tried once more and, answering the second time, draws his day as usual;
 *   - a second timeout is never followed by a third, and answers "unread", reported once;
 *   - a real database answer is never retried, and answers "unread";
 *   - a closed line or a missing permission is still "no day" (null), never reported, never a note;
 *   - "no approved day" is still null: the panel draws nothing, as it always has;
 *   - the column draws the note for "unread", in the panel's own chrome, with no ellipsis.
 */
const source = (path: string) => stripComments(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));

type Day = { date: string };
const day: Day = { date: "2026-12-18" };
const timeout = () => Object.assign(new Error("Supabase request timed out."), { name: "AbortError" });
const forbidden = () => new Error("Forbidden: Phoenix CRM is closed for this line.");
const isOrdinary = (error: unknown) => error instanceof Error && error.message.toLowerCase().startsWith("forbidden:");

function scripted(answers: Array<Day | null | Error>) {
  let calls = 0;
  const failures: unknown[] = [];
  const read = async () => {
    const answer = answers[calls++];
    if (answer instanceof Error) throw answer;
    return answer ?? null;
  };
  return { read, failures, onFailure: (error: unknown) => failures.push(error), calls: () => calls };
}

export async function runRepTodayUnreadTests(): Promise<void> {
  // ---- one timeout, then an answer: his day, as usual --------------------------------------------------------------
  {
    const run = scripted([timeout(), day]);
    const result = await settleRepTodayRead(run.read, { isOrdinary, onFailure: run.onFailure });
    assert.deepEqual(result, day, "HEADLINE: a read that times out is tried once more, and the second answer is his day");
    assert.equal(run.calls(), 2, "read exactly twice");
    assert.equal(run.failures.length, 0, "and nothing is reported when the second try answered");
  }

  // ---- two timeouts: unread, never a third try ---------------------------------------------------------------------
  {
    const run = scripted([timeout(), timeout(), day]);
    const result = await settleRepTodayRead(run.read, { isOrdinary, onFailure: run.onFailure });
    assert.deepEqual(result, REP_TODAY_UNREAD, "HEADLINE: a day that could not be read is said as unread, never the null that drew nothing");
    assert.equal(run.calls(), 2, "a second timeout is never followed by a third");
    assert.equal(run.failures.length, 1, "and it is reported once");
  }

  // ---- a real database answer: never retried, unread ---------------------------------------------------------------
  {
    const answer = Object.assign(new Error("permission denied for table phoenix_crm_plan_days"), { code: "42501" });
    const run = scripted([answer, day]);
    const result = await settleRepTodayRead(run.read, { isOrdinary, onFailure: run.onFailure });
    assert.deepEqual(result, REP_TODAY_UNREAD, "a database answer is unread too");
    assert.equal(run.calls(), 1, "and is never tried again: only a lost request is");
    assert.equal(run.failures.length, 1, "reported once");
  }

  // ---- a timeout that comes back as a closed line: still no day ----------------------------------------------------
  {
    const run = scripted([forbidden()]);
    assert.equal(await settleRepTodayRead(run.read, { isOrdinary, onFailure: run.onFailure }), null, "a closed line is no day, not a failure");
    assert.equal(run.failures.length, 0, "and is never reported");
    const late = scripted([timeout(), forbidden()]);
    assert.equal(await settleRepTodayRead(late.read, { isOrdinary, onFailure: late.onFailure }), null, "the same after a retry");
  }

  // ---- no approved day: still null ---------------------------------------------------------------------------------
  {
    const run = scripted([null]);
    assert.equal(await settleRepTodayRead(run.read, { isOrdinary, onFailure: run.onFailure }), null, "no approved day still draws nothing");
  }

  // ---- the loader uses the rule, and the column draws the note ------------------------------------------------------
  const loader = source("src/lib/phoenix-crm/server/rep-landing.ts");
  assert.ok(loader.includes("return settleRepTodayRead(() => readRepTodayPlan(access), {"), "the landing's loader reads through the rule");
  assert.ok(loader.includes("isOrdinary: isForbiddenError,"), "with a closed line and a missing permission as ordinary answers");
  assert.ok(loader.includes('labels: { event: "rep_today_plan_failed" }'), "and a failure still logged under its own event");

  const centre = source("src/components/employee-portal/portal-command-center.tsx");
  const column = centre.slice(centre.indexOf("async function RepDayColumn("), centre.indexOf("async function RepHonourCard("));
  assert.ok(/if \("unread" in day\) \{[\s\S]*?<RepTodayUnreadNote \/>/.test(column), "HEADLINE: the day column draws the note when his day could not be read");
  assert.ok(column.indexOf('if ("unread" in day)') < column.indexOf("<RepTodayPlanPanel plan={day} />"), "before the panel is drawn");
  assert.equal((column.match(/data-rep-day=""/g) ?? []).length, 2, "the note keeps the column's own mark, so the row keeps its shape");

  const panel = source("src/components/employee-portal/rep-today-plan-panel.tsx");
  const note = panel.slice(panel.indexOf("export function RepTodayUnreadNote("));
  assert.ok(note.includes("Your day&apos;s plan could not be read just now. Reload the page in a minute to see it."), "the note says what happened and what to do");
  assert.ok(note.includes('role="status"'), "read out to a screen reader");
  assert.ok(note.includes(">Your day</h2>"), "under the panel's own title");
  assert.ok(note.includes("${adminSoftDepthClassName}"), "in the panel's own chrome");
  assert.ok(!/truncate|line-clamp|text-ellipsis|…/.test(note), "never an ellipsis");
}
