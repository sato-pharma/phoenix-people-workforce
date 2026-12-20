import assert from "node:assert/strict";

import { clientSafeErrorMessage, toApiError } from "../src/lib/http/api-errors.ts";

// ─────────────────────────────────────────────────────────────────────────────
// A PHONE THAT HUNG UP WHILE STILL SENDING IS NOT AN ERROR (owner, 20 Dec 2026: "Fix the geocode error").
//
// Node throws `connResetException("aborted")` — code ECONNRESET, message "aborted" — into a route's
// `request.json()` when the phone drops the connection mid-upload. The shared redaction in
// src/lib/http/api-errors.ts read that as an infrastructure fault and wrote an `api_error_redacted` ERROR
// line, which is an app_error_events row. On 20 Dec 2026 at 14:51 Cairo one reverse-geocode request did
// exactly that, and the post-deploy check counted it as a NEW error against the release that had just
// shipped. Nobody was refused anything: the phone that would have read the answer was already gone.
//
// Pinned: that exact pair writes NO error line (an INFO line instead, under its own event), and the
// answer the route returns is unchanged. Every near miss — an upstream socket WE opened that resets
// ("read ECONNRESET", "socket hang up"), a database failure — still writes its error line.
// ─────────────────────────────────────────────────────────────────────────────

function capture(run: () => void): { errors: string[]; infos: string[] } {
  const errors: string[] = [];
  const infos: string[] = [];
  const originalError = console.error;
  const originalLog = console.log;
  const originalInfo = console.info;
  console.error = (...args: unknown[]) => errors.push(args.map(String).join(" "));
  console.log = (...args: unknown[]) => infos.push(args.map(String).join(" "));
  console.info = (...args: unknown[]) => infos.push(args.map(String).join(" "));
  try {
    run();
  } finally {
    console.error = originalError;
    console.log = originalLog;
    console.info = originalInfo;
  }
  return { errors, infos };
}

function reset(message: string) {
  return Object.assign(new Error(message), { code: "ECONNRESET" });
}

export function runApiErrorAbandonedRequestTests() {
  const FALLBACK = "Unable to resolve captured location.";

  // The phone hung up mid-send: no error line, one quiet line, the same answer as before.
  let apiError: ReturnType<typeof toApiError> | null = null;
  const hungUp = capture(() => {
    apiError = toApiError(reset("aborted"), FALLBACK);
  });
  assert.deepEqual(hungUp.errors, [], "a request the phone abandoned while still sending writes no error line, so it leaves no app_error_events row");
  assert.equal(hungUp.infos.filter((line) => line.includes("api_client_hung_up")).length, 1, "it stays searchable as one INFO line under its own event");
  assert.equal(apiError!.status, 500, "the answer is unchanged: nobody is there to read it");
  assert.equal(apiError!.message, FALLBACK, "and it still never carries the socket's own words");

  const viaMessage = capture(() => {
    assert.equal(clientSafeErrorMessage(reset("aborted"), FALLBACK), FALLBACK);
  });
  assert.deepEqual(viaMessage.errors, [], "the same through clientSafeErrorMessage, which the outstation route uses");

  // Near misses stay real faults.
  for (const [label, error] of [
    ["an upstream socket we opened that reset", reset("read ECONNRESET")],
    ["an upstream socket that hung up", reset("socket hang up")],
    ["a database failure", Object.assign(new Error("relation does not exist"), { code: "42P01" })],
  ] as const) {
    const seen = capture(() => {
      toApiError(error, FALLBACK);
    });
    assert.equal(
      seen.errors.filter((line) => line.includes("api_error_redacted")).length,
      1,
      `${label} still writes its api_error_redacted error line`,
    );
  }
}
