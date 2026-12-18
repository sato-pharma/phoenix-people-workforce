/**
 * Phoenix CRM — the order the List's requests are read in, apart from the cards that draw them, so the List
 * tab can sort its Requests without downloading the cards first (owner, 19 Dec 2026: "shrink the List").
 * `request-card.tsx` re-exports it.
 */

import type { ListRequest } from "@/lib/phoenix-crm/view-types";

/** Pending first (oldest waiting longest on top), then the decided ones, newest first. */
export function sortRequests<T extends Pick<ListRequest, "status" | "requestedAt" | "decidedAt">>(requests: ReadonlyArray<T>): T[] {
  return [...requests].sort((left, right) => {
    const leftPending = left.status === "pending";
    const rightPending = right.status === "pending";
    if (leftPending !== rightPending) return leftPending ? -1 : 1;
    if (leftPending) return left.requestedAt.localeCompare(right.requestedAt);
    return (right.decidedAt ?? right.requestedAt).localeCompare(left.decidedAt ?? left.requestedAt);
  });
}
