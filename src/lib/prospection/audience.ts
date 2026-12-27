/**
 * Prospection — who opens it. My map's readers (a rep, his managers, the company roles), and since 27 Dec 2026 the
 * marketers the owner named: the Marketing Manager over every line, a Product Manager and a Group Product Manager over
 * their own. My map itself stays closed to them: it draws our customers, and this draws nobody of ours.
 *
 * Its own small file: the portal sidebar asks it on every page, and must not compile the map's reader with it.
 */

import type { PhoenixRole } from "@/lib/auth/permissions";
import { canReadMyMap, type PhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";

const MARKETER_REACH: Partial<Record<PhoenixRole, "company" | "line">> = {
  "Group Product Manager": "line",
  "Marketing Manager": "company",
  "Product Manager": "line",
};

/** How far a marketer reads, or null for everybody else. They hold no sales seat, so the organogram cannot answer it. */
export function marketerReach(viewer: Pick<PhoenixCrmViewer, "role">): "company" | "line" | null {
  return MARKETER_REACH[viewer.role] ?? null;
}

/** The gate of the page, its reader and its sidebar row. */
export function canReadProspection(viewer: PhoenixCrmViewer): boolean {
  return canReadMyMap(viewer) || marketerReach(viewer) !== null;
}
