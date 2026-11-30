import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { offerCanBeWithdrawn, offerWithdrawRefusal } from "../src/lib/offers/approval-rules.ts";

/**
 * Withdraw job offer (owner, 2026-11-30: "add a button withdraw job offer"; he chose "All live offers"
 * and "No, withdraw silently").
 *
 * A visible Withdraw on every LIVE offer — sent, awaiting the HR Manager's approval, or accepted with
 * nobody joined yet — and nowhere else. The screen and the PATCH route ask the same pure rule, so a
 * stale screen or a hand-made request cannot withdraw a draft, a declined offer or a joined hire.
 */
export async function runOfferWithdrawTests() {
  // ── 1. The live offers can be withdrawn ─────────────────────────────────────────────────────
  assert.equal(offerWithdrawRefusal({ status: "sent" }), null, "a sent offer can be withdrawn");
  assert.equal(offerWithdrawRefusal({ status: "pending_approval" }), null, "an offer awaiting approval can be withdrawn");
  assert.equal(
    offerWithdrawRefusal({ employeeHrId: null, status: "accepted" }),
    null,
    "an accepted offer nobody has joined from can be withdrawn",
  );
  assert.equal(offerCanBeWithdrawn({ status: "sent" }), true);

  // ── 2. Everything else is refused, with a reason a person can read ──────────────────────────
  assert.match(offerWithdrawRefusal({ status: "draft" }) ?? "", /never sent/, "a draft was never sent");
  assert.match(offerWithdrawRefusal({ status: "declined" }) ?? "", /already declined/, "a declined offer is closed");
  assert.match(offerWithdrawRefusal({ status: "withdrawn" }) ?? "", /already been withdrawn/);
  assert.match(
    offerWithdrawRefusal({ employeeHrId: "MR-0001", status: "accepted" }) ?? "",
    /resignation/,
    "a joined hire is the Employee Master's to end, never the letter's",
  );
  assert.equal(offerCanBeWithdrawn({ employeeHrId: "MR-0001", status: "accepted" }), false);

  // ── 3. The route refuses with the same rule, before it writes ───────────────────────────────
  const route = readFileSync("app/api/offers/[id]/route.ts", "utf8");
  const gate = route.indexOf('if (body.status === "withdrawn") {');
  const refusal = route.indexOf("offerWithdrawRefusal(current)", gate);
  const write = route.indexOf("await setOfferStatus(id, body.status as OfferStatus)");
  assert.ok(gate > -1 && refusal > gate, "the status PATCH asks offerWithdrawRefusal for a withdraw");
  assert.ok(write > refusal, "and asks it BEFORE the status is written");

  // ── 4. Silent: Withdraw sends the candidate nothing ─────────────────────────────────────────
  const composer = readFileSync("src/components/offers/offer-composer.tsx", "utf8");
  const start = composer.indexOf("async function withdrawOffer(");
  const end = composer.indexOf("\n  }\n", start);
  const body = composer.slice(start, end);
  assert.ok(start > -1 && end > start, "withdrawOffer is found");
  assert.match(body, /PATCH", \{ status: "withdrawn" \}/, "it only sets the status");
  assert.doesNotMatch(body, /\/expire|\/send|\/resend/, "it never calls an endpoint that emails the candidate");
}
