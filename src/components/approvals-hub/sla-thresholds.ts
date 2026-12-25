// Pure, JSX-free SLA logic — split out from sla-badge.tsx so it can be unit-tested directly
// (the .tsx sibling can't be imported by the plain-TS test loader). Reuses the exact thresholds
// already established in src/components/action-center/action-center-hub.tsx (SLA_THRESHOLDS).
// `directOrderMonth` is not an approval SLA like the other three — nobody is approving anything.
// It is the age at which an APPROVED direct order still carrying no sales month stops being normal
// turnaround and starts being a problem, measured from the CEO's decision. It lives here anyway so
// there is one escalation vocabulary in the product: slaTone() decides none/due/overdue for the
// sidebar badge, the dashboard tile and the queue row alike, instead of each growing its own idea
// of "late".
//
// 5 days, chosen against the month boundary rather than a service target. An unbooked order is not
// merely late, it is uncounted — its sales are in no month at all — and the real damage is when it
// drifts past a month end, because the month it belongs to may already be closed by the time anyone
// notices. Five days keeps a weekend plus a few working days inside "normal", and turns amber
// ("due") on day 4 — early enough to act before a month-end in every case.
// `marketAwareness` is the awareness-activity approval chain (requester -> his manager -> CEO).
// 3 days, the same as leave: two of the three steps are held by one person each (the requester's own
// manager, then the CEO), so there is no pool to absorb a slow day, and an activity is a conference
// or round table with a fixed date — a decision that arrives late is a decision that arrives after
// the venue was needed. It is measured from `updated_at`, the moment the CURRENT step opened, so the
// CEO does not inherit a clock the manager already half spent.
export const APPROVALS_SLA_THRESHOLDS = { leave: 3, excuse: 2, plan: 2, directOrderMonth: 5, marketAwareness: 3 } as const;

export type ApprovalsSlaModule = keyof typeof APPROVALS_SLA_THRESHOLDS;

/**
 * The red tag's words. The number is how long the request has WAITED, never how late it is: it read
 * "Overdue 5d" on a leave request two days past its three, and was taken for five days late. Leave
 * is counted in working days and everything else in calendar days, so it says which.
 */
export function overdueWaitLabel(ageDays: number, workingDays = false): string {
  return `Overdue, waiting ${ageDays} ${workingDays ? "working " : ""}${ageDays === 1 ? "day" : "days"}`;
}

export type SlaTone = "overdue" | "due" | "none";

export function slaTone(ageDays: number, threshold: number): SlaTone {
  if (ageDays >= threshold) return "overdue";
  if (threshold - ageDays <= 1) return "due";
  return "none";
}
