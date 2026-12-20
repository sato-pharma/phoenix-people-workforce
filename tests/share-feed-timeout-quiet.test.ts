import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  noteShareFeedServed,
  quietFirstShareFeedTimeout,
  resetShareFeedTimeoutsForTests,
} from "../src/lib/share-links/feed-timeout.ts";
import { stripComments } from "./support/comment-strip.ts";

// ─────────────────────────────────────────────────────────────────────────────
// A SHEET FEED READ THAT TIMED OUT ONCE IS A QUIET LINE; THE SECOND IN A ROW IS AN ERROR (owner, 20 Dec 2026,
// "Warning, error if it repeats").
//
// The Direct Orders and Marketing Requests sheets read their feed every minute. Four times in two weeks (7, 9, 16,
// 20 Dec 2026) one read was not answered in time ("Supabase request timed out.") and the route filed an
// app_error_events row, "API error hidden from the caller: This link is not available.", although the next read
// filled the sheet. The post-deploy check counted the 20 Dec one against the release that had just shipped.
//
// Pinned: a FIRST timeout for a link writes no error line (a WARNING under `share_feed_timeout_once`); a second in a
// row, or any other fault, is NOT quietened; a served read in between makes the next timeout a first one again; and
// all three feed routes ask before they file, and note a served read before they answer.
// ─────────────────────────────────────────────────────────────────────────────

const LINK_A = "A".repeat(43);
const LINK_B = "B".repeat(43);

/** What postgrest-js hands back when the client's own fetch timed out: a plain object, empty code. */
function postgrestTimeout() {
  return { code: "", details: "AbortError: Supabase request timed out.\n    at fetch", hint: "", message: "AbortError: Supabase request timed out." };
}

function abortError() {
  const error = new Error("Supabase request timed out.");
  error.name = "AbortError";
  return error;
}

function capture<T>(run: () => T): { errors: string[]; logs: string[]; result: T } {
  const errors: string[] = [];
  const logs: string[] = [];
  const originalError = console.error;
  const originalLog = console.log;
  console.error = (...args: unknown[]) => errors.push(args.map(String).join(" "));
  console.log = (...args: unknown[]) => logs.push(args.map(String).join(" "));
  try {
    return { errors, logs, result: run() };
  } finally {
    console.error = originalError;
    console.log = originalLog;
  }
}

function firstTimeoutIsQuiet() {
  resetShareFeedTimeoutsForTests();
  const { errors, logs, result } = capture(() => quietFirstShareFeedTimeout("direct_orders", LINK_A, postgrestTimeout()));
  assert.equal(result, true, "a first timeout for a link is answered quietly");
  assert.equal(errors.length, 0, "a first timeout writes no error line, so no app_error_events row");
  assert.equal(logs.length, 1, "it writes exactly one line");
  const line = JSON.parse(logs[0]) as { event?: string; severity?: string };
  assert.equal(line.severity, "WARNING");
  assert.equal(line.event, "share_feed_timeout_once");
  assert.ok(!logs[0].includes(LINK_A), "the token never reaches the log");

  resetShareFeedTimeoutsForTests();
  const thrown = capture(() => quietFirstShareFeedTimeout("marketing_requests", LINK_A, abortError()));
  assert.equal(thrown.result, true, "the client's AbortError, thrown as an Error, is a timeout too");
}

function secondInARowIsFiled() {
  resetShareFeedTimeoutsForTests();
  capture(() => quietFirstShareFeedTimeout("direct_orders", LINK_A, postgrestTimeout()));
  const second = capture(() => quietFirstShareFeedTimeout("direct_orders", LINK_A, postgrestTimeout()));
  assert.equal(second.result, false, "the second timeout in a row for the same link is filed as an error");
  assert.equal(second.logs.length, 0, "and it writes no warning of its own: the route's error line is the record");

  const third = capture(() => quietFirstShareFeedTimeout("direct_orders", LINK_A, postgrestTimeout()));
  assert.equal(third.result, true, "after a filed one, the count starts fresh");
}

function aServedReadResetsTheLink() {
  resetShareFeedTimeoutsForTests();
  capture(() => quietFirstShareFeedTimeout("direct_orders", LINK_A, postgrestTimeout()));
  noteShareFeedServed("direct_orders", LINK_A);
  const next = capture(() => quietFirstShareFeedTimeout("direct_orders", LINK_A, postgrestTimeout()));
  assert.equal(next.result, true, "a timeout after a served read is a first one again");
}

function linksAndFeedsAreCountedApart() {
  resetShareFeedTimeoutsForTests();
  capture(() => quietFirstShareFeedTimeout("direct_orders", LINK_A, postgrestTimeout()));
  assert.equal(capture(() => quietFirstShareFeedTimeout("direct_orders", LINK_B, postgrestTimeout())).result, true, "another link's first timeout is its own");
  assert.equal(capture(() => quietFirstShareFeedTimeout("marketing_requests", LINK_A, postgrestTimeout())).result, true, "another feed's first timeout is its own");
}

function otherFaultsAreNeverQuietened() {
  resetShareFeedTimeoutsForTests();
  const faults: unknown[] = [
    { code: "57014", details: null, hint: null, message: "canceling statement due to statement timeout" },
    { code: "PGRST116", details: "The result contains 0 rows", hint: null, message: "JSON object requested, multiple (or no) rows returned" },
    { code: "42P01", details: null, hint: null, message: 'relation "public.x" does not exist' },
    new Error("Share link has been revoked."),
    new Error("boom"),
    null,
  ];
  for (const fault of faults) {
    const { errors, logs, result } = capture(() => quietFirstShareFeedTimeout("direct_orders", LINK_A, fault));
    assert.equal(result, false, `not a client timeout, filed as before: ${JSON.stringify(fault instanceof Error ? fault.message : fault)}`);
    assert.equal(errors.length + logs.length, 0, "and the check itself writes nothing");
  }
}

const FEED_ROUTES: ReadonlyArray<readonly [string, string]> = [
  ["app/api/share/direct-orders/[token]/feed/route.ts", "direct_orders"],
  ["app/api/share/marketing-requests/[token]/feed/route.ts", "marketing_requests"],
  ["app/api/share/cv-lifecycle/[token]/feed/route.ts", "cv_lifecycle"],
];

function everyFeedRouteAsksBeforeFiling() {
  for (const [file, feed] of FEED_ROUTES) {
    const code = stripComments(readFileSync(file, "utf8"));
    const handler = code.slice(code.indexOf("} catch (error) {"));
    const quiet = handler.indexOf(`quietFirstShareFeedTimeout("${feed}", token, error)`);
    const filed = handler.indexOf("toApiError(error,");
    assert.ok(quiet >= 0, `${file} asks whether the failure is a first timeout`);
    assert.ok(filed > quiet, `${file} asks before toApiError files the error`);
    assert.match(handler.slice(quiet, filed), /status:\s*503/, `${file} answers a quiet timeout 503, try again`);

    const served = code.indexOf(`noteShareFeedServed("${feed}", token)`);
    const answered = code.indexOf("return new NextResponse(csv");
    assert.ok(served >= 0 && served < answered, `${file} notes a served read before it answers the sheet`);
  }
}

export async function runShareFeedTimeoutQuietTests() {
  firstTimeoutIsQuiet();
  secondInARowIsFiled();
  aServedReadResetsTheLink();
  linksAndFeedsAreCountedApart();
  otherFaultsAreNeverQuietened();
  everyFeedRouteAsksBeforeFiling();
  resetShareFeedTimeoutsForTests();
}
