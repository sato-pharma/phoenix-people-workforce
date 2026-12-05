import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { fanoutBccRecipients } from "../src/lib/email/send-phoenix-email.ts";
import { stripComments } from "./support/comment-strip.ts";

/**
 * A FAN-OUT EMAIL NEVER DROPS ITS Cc — THE Cc LIST RIDES IN Bcc WITH EVERYONE ELSE.
 *
 * Owner, 5 Dec 2026, asked whether every email should get the closing notice's fix: "Fix it for
 * every email". An email to two or more people is fanned out to Bcc behind one neutral visible To
 * (send-phoenix-email.ts), and that fan-out used to set Cc to nothing — so everyone a sender copied
 * got nothing while every layer reported sent: the seven people copied on the 4 Dec 2026 November
 * Anti Infective closing notice, and the one person copied on a payroll "Part 1 submitted for
 * review" email on 24 Nov 2026.
 *
 * The first four checks EXECUTE fanoutBccRecipients; the last reads the send path with its comments
 * stripped, so a comment naming the call cannot stand in for the call.
 */
export function runEmailFanoutKeepsCcTests() {
  assert.deepEqual(
    fanoutBccRecipients(["rep.one@satopharma.com", "rep.two@satopharma.com"], ["manager@satopharma.com"], ["owner@satopharma.com"]),
    ["rep.one@satopharma.com", "rep.two@satopharma.com", "manager@satopharma.com", "owner@satopharma.com"],
    "every Cc address must be blind-copied by the fan-out, after To and before the caller's own Bcc — it used to be dropped, so a copied person got nothing",
  );

  assert.deepEqual(
    fanoutBccRecipients(["Rep.One@satopharma.com", "rep.two@satopharma.com"], ["rep.one@SATOPHARMA.com", "manager@satopharma.com"], ["Manager@satopharma.com"]),
    ["Rep.One@satopharma.com", "rep.two@satopharma.com", "manager@satopharma.com"],
    "an address already in To or Cc is copied once, whatever its case, and keeps its first spelling",
  );

  assert.deepEqual(
    fanoutBccRecipients(["rep.one@satopharma.com", "rep.two@satopharma.com"], undefined, undefined),
    ["rep.one@satopharma.com", "rep.two@satopharma.com"],
    "a sender with no Cc and no Bcc fans out to its To alone, exactly as before",
  );

  assert.deepEqual(
    fanoutBccRecipients(["rep.one@satopharma.com", "  "], ["", "manager@satopharma.com"], []),
    ["rep.one@satopharma.com", "manager@satopharma.com"],
    "a blank address is never blind-copied",
  );

  const code = stripComments(readFileSync("src/lib/email/send-phoenix-email.ts", "utf8"));
  const at = code.indexOf("if (input.fanoutToBcc");
  assert.notEqual(at, -1, "the fan-out privacy transform must still exist in send-phoenix-email.ts");
  const fanout = code.slice(at, code.indexOf("finalTo = [", at));
  assert.match(
    fanout,
    /bcc = fanoutBccRecipients\(finalTo, cc, bcc\);/,
    "the fan-out must build its Bcc from To, the Cc it holds and the caller's Bcc — never from To and Bcc alone",
  );
  assert.ok(
    fanout.indexOf("fanoutBccRecipients(") < fanout.indexOf("cc = undefined"),
    "Cc is cleared only after it has joined Bcc",
  );
}
