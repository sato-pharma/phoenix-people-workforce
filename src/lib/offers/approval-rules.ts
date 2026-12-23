/**
 * The HR Manager's approval of a job offer — the PURE rules (owner, 2026-11-10: "she never automatic
 * sent. My approval first"). No database and no server import, so the Offers screen draws its
 * buttons from the same answers the routes enforce. The notices and the permission read live in
 * `approval.ts`, which re-exports everything here.
 */

import type { OfferStatus } from "@/lib/offers/types";

/** What Send does for this person: email the candidate, or park the offer for the HR Manager. */
export type OfferSendPath = "send" | "request_approval";

/** The pure decision behind Send. Kept apart from the route so it can be pinned without a database. */
export function offerSendPath(canApprove: boolean): OfferSendPath {
  return canApprove ? "send" : "request_approval";
}

/** Why this person's Send cannot act on an offer of this status, or null when it can. */
export function offerSendRefusal(status: OfferStatus, canApprove: boolean): string | null {
  if (status === "draft") return null;
  if (status === "pending_approval") {
    return canApprove ? null : "This offer is already waiting for the HR Manager's approval. It goes to the candidate once approved.";
  }
  return "This offer has already been sent. Use Resend on its row to send the same letter again.";
}

/** Why this person cannot reject this offer back to draft, or null when they can. */
export function offerReturnRefusal(status: OfferStatus, canApprove: boolean): string | null {
  if (!canApprove) return "Only the HR Manager can reject an offer waiting for approval.";
  if (status !== "pending_approval") return "This offer is not waiting for approval, so there is nothing to reject.";
  return null;
}

/** A status a person may NOT set by hand on the status PATCH: approval moves only through its buttons. */
export function offerStatusMoveRefusal(current: OfferStatus, next: OfferStatus): string | null {
  if (next === "pending_approval") return "An offer goes for approval through Send, not by setting its status.";
  // "Sent" is what the Send button writes once the email has left on the HR Manager's word; setting
  // it by hand on an unsent offer would record a send that never happened and skip his approval.
  if (next === "sent" && (current === "draft" || current === "pending_approval")) {
    return "An offer is marked sent only by sending it. Press Send — it goes to the HR Manager for approval first.";
  }
  // Nothing has reached the candidate, so he cannot have accepted or declined it, and marking it
  // "sent" would skip the HR Manager's approval altogether. Withdrawing it is still allowed.
  if (current === "pending_approval" && next !== "withdrawn") {
    return "This offer is waiting for the HR Manager's approval and has not reached the candidate. Approve it, reject it, or withdraw it.";
  }
  // A draft was never approved and never sent, so the candidate cannot have answered it. An answer is
  // recorded only on a letter that went out (sent), or to correct an answer already recorded.
  if (current === "draft" && (next === "accepted" || next === "declined")) {
    return "This offer has not been sent, so the candidate cannot have answered it. Send it first.";
  }
  return null;
}

/**
 * Why this offer cannot be withdrawn, or null when it can (owner, 2026-11-30: "add a button withdraw
 * job offer" — a visible Withdraw on every live offer, taken back silently, no email).
 *
 * Live = still in play for the company to take back:
 *  - sent: the candidate holds it and has not answered;
 *  - pending_approval: parked for the HR Manager, never reached the candidate;
 *  - accepted, but nobody has joined from it yet (no `employeeHrId`).
 *
 * Refused: a draft (never sent — nothing to take back), a declined one (the candidate already closed
 * it), an already withdrawn one, and an accepted one somebody has JOINED from — that person is on the
 * Employee Master and leaving is the resignation's job, never the letter's. The Offers screen draws
 * the button from this and the status PATCH refuses with the same words.
 */
export function offerWithdrawRefusal(offer: { employeeHrId?: string | null; status: OfferStatus }): string | null {
  switch (offer.status) {
    case "sent":
    case "pending_approval":
      return null;
    case "accepted":
      return offer.employeeHrId
        ? "Somebody has already joined from this offer. They are on the Employee Master now, so record a resignation there instead."
        : null;
    case "draft":
      return "This offer was never sent, so there is nothing to withdraw.";
    case "declined":
      return "The candidate already declined this offer, so there is nothing to withdraw.";
    case "withdrawn":
      return "This offer has already been withdrawn.";
    default:
      return "This offer cannot be withdrawn.";
  }
}

/** True when the Offers screen shows Withdraw for this offer — the same answer the route enforces. */
export function offerCanBeWithdrawn(offer: { employeeHrId?: string | null; status: OfferStatus }): boolean {
  return offerWithdrawRefusal(offer) === null;
}

/** The status as a person reads it — never the raw key. */
export function offerStatusLabel(status: OfferStatus): string {
  switch (status) {
    case "pending_approval":
      return "Awaiting approval";
    case "draft":
      return "Draft";
    case "sent":
      return "Sent";
    case "accepted":
      return "Accepted";
    case "declined":
      return "Declined";
    case "withdrawn":
      return "Withdrawn";
    default:
      return String(status);
  }
}
