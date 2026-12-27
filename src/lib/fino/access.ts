import type { AccessContext } from "@/lib/auth/permissions";

/**
 * Who Fino is on for. The owner's own account first (27 Dec 2026); a seat joins here once its questions are built and
 * the owner names it. The page frame and every door under /api/fino ask this one function.
 *
 * Never on another person's screen: a View as Seat and a test account show what that seat has, and nothing may be
 * kept in their name.
 */
export function finoIsOnFor(access: Pick<AccessContext, "hrId" | "role" | "seatView" | "source" | "testPersona">): boolean {
  if (access.source === "guest" || access.seatView || access.testPersona) return false;
  return access.role === "Super Admin" && Boolean(access.hrId?.trim());
}
