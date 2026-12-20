import { NextResponse } from "next/server";

import { isForbiddenError, resolveAccessContext } from "@/lib/auth/server";
import { countDirectOrderAwaitingFast, getDirectOrderUnbookedBadge } from "@/lib/direct-orders/service";
import { countDirectOrderPendingValidations } from "@/lib/direct-orders/pharmacy-validation";
import { countDirectOrderReceiptWork, countDirectOrderWithoutReceiptToDecide } from "@/lib/direct-orders/receipt-books";
import { receiptWorkCount } from "@/lib/direct-orders/needs-action";
import { logError } from "@/lib/observability/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Badge count for the ONE Direct Orders sidebar row.
//
// WHY THIS EXISTS. Collapsing the module's five sidebar entries to one left two badges competing
// for a single row: `direct-orders-approvals-pending` (orders awaiting the caller's own approval
// rung) and `direct-orders-unbooked` (approved orders with no sales month — Finance's queue). A nav
// item carries one badge, so keeping either alone would have silently dropped the other, and the
// audiences barely overlap: the Finance Manager holds no approval rung, and no approver can book a
// month. Whichever we picked, one group would have lost the only ambient chaser they have.
//
// SUMMING IS CORRECT, NOT A FUDGE. The three sets are provably disjoint: an order is either still
// in the chain (awaiting) or through it and waiting on Finance (unbooked), and the third counts
// PHARMACIES awaiting confirmation, not orders at all. Nothing can be counted twice.
//
// THE THIRD TERM IS NOT OPTIONAL. Without it the badge read 9 while the workspace it opens read 12
// (measured 2026-08-11), because the Needs Action inbox counts all three queues. A badge that
// disagrees with the screen behind it teaches people to distrust both. Each half is also already gated to people who can clear it —
// `getDirectOrderUnbookedBadge` returns 0 to anyone who cannot set a sales month, and
// `countDirectOrderAwaiting` only counts rungs the viewer can act on — so the total stays a number
// the reader can actually do something about, which is the whole point of a badge.
//
// COST. Uses `countDirectOrderAwaitingFast`, which reads two tables and only the six columns the
// eligibility decision needs. The obvious call, `countDirectOrderAwaiting`, delegates to
// `getDirectOrderWorkspaceData` and would additionally load held/expired rows, decision history,
// pharmacies, caps, employee names and the live seat model to produce the same integer — on a 30s
// poll, for every user with a sidebar open. The eligibility RULE is shared either way
// (resolveActiveStep + viewerCanActOnStep), so the badge cannot drift from the screen.
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    // The fourth term (owner, 27 Nov 2026): orders asking to stand without a delivery receipt, which
    // only the CEO decides — 0 to everyone else, and a head-only count.
    // The fifth (owner, 28 Nov 2026): Finance's receipt work — hand-typed originals to review, late originals and
    // orders waiting for the warehouse exit. 0, with no read, to anyone who does not manage the books.
    const [awaiting, unbooked, validations, withoutReceipt, receiptWork] = await Promise.all([
      countDirectOrderAwaitingFast(access),
      getDirectOrderUnbookedBadge(access),
      countDirectOrderPendingValidations(access),
      countDirectOrderWithoutReceiptToDecide(access),
      countDirectOrderReceiptWork(access),
    ]);
    return NextResponse.json(
      {
        count: awaiting + unbooked.count + validations + withoutReceipt + receiptWorkCount(receiptWork),
        overdue: unbooked.overdue || receiptWork.lateOriginals > 0,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    // A refusal is the caller's standing, not a failed read — most often a tab whose sign-in ended
    // (20 Dec 2026, 10:03 Cairo: one signed-out tab logged three "count failed" errors at once). It
    // answers a plain 0, as the batched badge read does, and is never logged.
    if (isForbiddenError(error)) {
      return NextResponse.json({ count: 0, overdue: false }, { headers: { "Cache-Control": "no-store" } });
    }
    // Same shape and reasoning as both siblings: `count` stays 0 so every badge consumer keeps
    // working, `unavailable` lets a caller tell "nothing waiting" from "we could not find out".
    logError("Direct order needs-action count failed", {
      labels: { event: "direct_order_needs_action_count_failed" },
      error,
    });
    return NextResponse.json(
      { count: 0, overdue: false, unavailable: true },
      { headers: { "Cache-Control": "no-store" } },
    );
  }
}
