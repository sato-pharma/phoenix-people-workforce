import type { AccessContext, PhoenixRole } from "@/lib/auth/permissions";

/**
 * Who Fino is on for. The owner's own account first (27 Dec 2026); a seat joins this list when the owner names it.
 * The page frames and every door under /api/fino ask this one function.
 *
 * View as Seat shows the owner what that seat will hear, before anybody in it does: Fino answers there and keeps
 * nothing (`finoKeeps`). A test account never has him, because what is kept would be in a real person's name.
 */
export const FINO_SEATS: ReadonlySet<PhoenixRole> = new Set<PhoenixRole>(["Super Admin"]);

export function finoIsOnFor(access: Pick<AccessContext, "hrId" | "role" | "seatView" | "source" | "testPersona">): boolean {
  if (access.source === "guest" || access.testPersona) return false;
  if (access.seatView) return true;
  return FINO_SEATS.has(access.role) && Boolean(access.hrId?.trim());
}

/** Whether he may keep anything for this person: never while the owner is only looking at the seat. */
export const finoKeeps = (access: Pick<AccessContext, "seatView">): boolean => !access.seatView;
