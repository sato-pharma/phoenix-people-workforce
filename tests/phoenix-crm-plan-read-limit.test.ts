import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CrmRequestError, isRetryableFailure, readWithinLimit } from "../src/components/phoenix-crm/api.ts";
import { stripComments } from "./support/comment-strip.ts";

/**
 * The Plan's opening read may not hang for ever (owner, 19 Dec 2026: "Add the time limit"). It had no limit, and on
 * Thursday 17 Dec, the day the reps plan, single opens waited 35 to 77 seconds on a read that never answered while
 * the server and the database were idle. Now a try that is silent at its limit is dropped and asked once more,
 * fresh, with a longer limit; a second silence fails like no signal, so the screen shows Try again. An answer, a
 * refusal or the screen moving on settles the read exactly as before, and a third try never happens.
 */

const LIMIT = { firstMs: 30, againMs: 60 };
const never = <T>() => new Promise<T>(() => undefined);
const after = <T>(ms: number, value: T) => new Promise<T>((resolve) => setTimeout(() => resolve(value), ms));

export async function runPhoenixCrmPlanReadLimitTests() {
  // 1. An answer inside the limit is the answer, and nothing is asked again.
  {
    let again = 0;
    const value = await readWithinLimit(
      () => after(5, "month"),
      () => {
        again += 1;
        return after(5, "second");
      },
      LIMIT,
      new AbortController().signal,
    );
    assert.equal(value, "month");
    assert.equal(again, 0, "an answered read is never asked twice");
  }

  // 2. HEADLINE: a silent first try is dropped at its limit and asked once more, and that answer is the screen's.
  {
    let firstSignal: AbortSignal | null = null;
    let again = 0;
    const started = Date.now();
    const value = await readWithinLimit(
      (signal) => {
        firstSignal = signal;
        return never<string>();
      },
      () => {
        again += 1;
        return after(5, "month");
      },
      LIMIT,
      new AbortController().signal,
    );
    assert.equal(value, "month", "the one more try is what the rep sees");
    assert.equal(again, 1, "asked once more after the silence");
    assert.ok(Date.now() - started >= LIMIT.firstMs - 2, "and only after the first try's limit");
    assert.equal((firstSignal as AbortSignal | null)?.aborted, true, "the silent try is dropped, not left running beside the new one");
  }

  // 3. Two silences fail like no signal, which the screen offers to try again — never a third try.
  {
    let tries = 0;
    await assert.rejects(
      readWithinLimit(
        () => {
          tries += 1;
          return never<string>();
        },
        () => {
          tries += 1;
          return never<string>();
        },
        LIMIT,
        new AbortController().signal,
      ),
      (error: unknown) => error instanceof CrmRequestError && error.code === "offline" && isRetryableFailure(error),
    );
    assert.equal(tries, 2, "two tries at most");
  }

  // 4. A refusal is an answer: it is never asked again.
  {
    let again = 0;
    await assert.rejects(
      readWithinLimit(
        () => Promise.reject(new CrmRequestError("You cannot open this plan.", "forbidden", 403)),
        () => {
          again += 1;
          return after(5, "month");
        },
        LIMIT,
        new AbortController().signal,
      ),
      (error: unknown) => error instanceof CrmRequestError && error.code === "forbidden",
    );
    assert.equal(again, 0, "a server's refusal is not a silence");
  }

  // 5. The screen moving on (its own abort) stops the read at once and asks nothing more.
  {
    const screen = new AbortController();
    let again = 0;
    const reading = readWithinLimit(
      (signal) =>
        new Promise<string>((_, reject) => {
          signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
        }),
      () => {
        again += 1;
        return after(5, "month");
      },
      LIMIT,
      screen.signal,
    );
    setTimeout(() => screen.abort(), 5);
    await assert.rejects(reading, (error: unknown) => error instanceof DOMException && error.name === "AbortError");
    assert.equal(again, 0, "a superseded read is never asked again");
  }

  // 6. Wired where it is needed: the Plan's read passes the limit, and the hook keeps every other read as it was.
  const board = stripComments(readFileSync(new URL("../src/components/phoenix-crm/plan-board.tsx", import.meta.url), "utf8"));
  assert.match(board, /const PLAN_READ_LIMIT: CrmReadLimit = \{ firstMs: 20_000, againMs: 40_000 \};/, "the Plan's limits: 20 s, then 40 s");
  assert.match(board, /useCrmGet<MonthlyPlannerView>\(planUrl, "planner", PLAN_READ_LIMIT\)/, "the Plan's opening read carries them");
  const hook = stripComments(readFileSync(new URL("../src/components/phoenix-crm/api.ts", import.meta.url), "utf8"));
  assert.match(hook, /export function useCrmGet<T>\(url: string \| null, key: string, limit: CrmReadLimit \| null = null\)/, "no limit unless a screen asks for one");
  assert.match(hook, /\[firstRead, key, limit, nonce, url\]/, "a new limit is a new read");
}
