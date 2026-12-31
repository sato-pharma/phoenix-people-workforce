import type { AccessContext, PhoenixRole } from "@/lib/auth/permissions";

/**
 * Who Fino is on for: the owner first (27 Dec 2026), then all 16 other jobs on the owner's word ("open Fino for all 16
 * jobs", 28 Dec 2026). A role that is not here has no questions of its own; it joins when the owner names it.
 * The page frames and every door under /api/fino ask this one function.
 *
 * View as Seat shows the owner what that seat hears: Fino answers there and keeps nothing (`finoKeeps`). A test account never has him, because what is kept would be in a real person's name.
 */
export const FINO_SEATS: ReadonlySet<PhoenixRole> = new Set<PhoenixRole>([
  "Super Admin",
  "CEO",
  "Medical Rep",
  "District Manager",
  "Regional Manager",
  "National Sales Manager",
  "Product Manager",
  "Group Product Manager",
  "Marketing Manager",
  "Training Manager",
  "SFE Manager",
  "Finance Manager",
  "Financial Advisor",
  "HR Resourcing",
  // The QPPV and the Toll Manufacturing Manager; the Regulatory Affairs Supervisor and the office staff.
  "Manager",
  "Employee",
]);

export function finoIsOnFor(access: Pick<AccessContext, "hrId" | "role" | "seatView" | "source" | "testPersona">): boolean {
  if (access.source === "guest" || access.testPersona) return false;
  if (access.seatView) return true;
  return FINO_SEATS.has(access.role) && Boolean(access.hrId?.trim());
}

/** Whether he may keep anything for this person: never while the owner is only looking at the seat. */
export const finoKeeps = (access: Pick<AccessContext, "seatView">): boolean => !access.seatView;
