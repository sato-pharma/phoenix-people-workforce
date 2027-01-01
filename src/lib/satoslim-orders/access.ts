import type { PhoenixRole } from "@/lib/auth/permissions";
import { canonicalHrIdKey } from "@/lib/hr-id";

/**
 * WHO MAY SEE SATOSLIM'S ONLINE SALES (owner, 6 Dec 2026: "a dashboard for sales of the Satoslim in Phoenix …
 * accessible by the finance manager and the marketing manager and the CEO").
 *
 * Satoslim is a CONFIDENTIAL product: everywhere else in Phoenix it is stripped from every total and only the CEO
 * and the Super Admin may reveal it (src/lib/sales/access-scope.ts, canViewRestrictedProducts). This dashboard is
 * the one place the owner widened that, and only to these four seats, by role — so whoever holds the seat next
 * inherits it and nobody else does. It does NOT widen Sales Intelligence, Monthly Closing or any export: those
 * still exclude Satoslim exactly as before.
 *
 * Pure (no server import) so the test can load it.
 */
export const SATOSLIM_DASHBOARD_ROLES: readonly PhoenixRole[] = ["Super Admin", "CEO", "Finance Manager", "Marketing Manager"];

/**
 * Named people beside the four seats (owner, 7 Dec 2026: "show the module for [A-9], [OF-0001], [B-185]
 * , [AA]"). Three of the four already hold a seat above (the Marketing Manager, the Finance and
 * Admin Manager, the CEO); OF-0001, the Admin Assistant, holds the plain Employee role, so he is added BY HR ID —
 * never by widening the Employee role, which every employee holds.
 */
export const SATOSLIM_DASHBOARD_HR_IDS: readonly string[] = ["OF-0001"];

export function canViewSatoslimDashboard(role: PhoenixRole | null | undefined, hrId?: string | null): boolean {
  if (role && SATOSLIM_DASHBOARD_ROLES.includes(role)) return true;
  const key = canonicalHrIdKey(hrId);
  return Boolean(key && SATOSLIM_DASHBOARD_HR_IDS.some((id) => canonicalHrIdKey(id) === key));
}

/** The WhatsApp replies page changes what a real buyer is sent, so it is the Super Admin's alone. */
export function canManageSatoslimWhatsApp(role: PhoenixRole | null | undefined): boolean {
  return role === "Super Admin";
}

/**
 * META ACCOUNT HEALTH — the Super Admin's alone (owner, 8 Dec 2026: OF-0001 and B-185 "don't need it;
 * Super Admin only"). The section is not drawn for anyone else on the dashboard, and its read never runs for them.
 */
export function canSeeSatoslimMetaHealth(role: PhoenixRole | null | undefined): boolean {
  return role === "Super Admin";
}

/**
 * WHO ANSWERS THE COMMENTS PHOENIX LEAVES FOR A PERSON (owner, 23 Dec 2026: "[A-9]") — A-9, the Marketing
 * Manager, by HR ID, and the Super Admin. He reads the team's list and presses "Answered"; the switch, the message and
 * the price questions stay with canManageSatoslimWhatsApp. The bell goes to these people and nobody else.
 */
export const SATOSLIM_COMMENT_TEAM_HR_IDS: readonly string[] = ["A-9"];

export function canAnswerSatoslimComments(role: PhoenixRole | null | undefined, hrId?: string | null): boolean {
  if (role === "Super Admin") return true;
  const key = canonicalHrIdKey(hrId);
  return Boolean(key && SATOSLIM_COMMENT_TEAM_HR_IDS.some((id) => canonicalHrIdKey(id) === key));
}

/**
 * WHAT THE META ADS COST (built 22 Dec 2026) — the Super Admin's alone, like the Meta section beside it, until the owner
 * names another seat: he said on 8 Dec 2026 that the Meta readings are his only. Not drawn and not read for anyone else.
 */
export function canSeeSatoslimAdSpend(role: PhoenixRole | null | undefined): boolean {
  return role === "Super Admin";
}

/**
 * THE WHATSAPP CHATS PAGE (owner, 8 Dec 2026: "a page for OF-0001 in Phoenix with all the WhatsApp conversations so
 * he can review") — the Super Admin and OF-0001, the Admin Assistant, by HR ID; never the Employee role, which every
 * employee holds, and not the dashboard's other seats (the CEO, the Finance Manager, the Marketing Manager).
 */
export const SATOSLIM_CHATS_HR_IDS: readonly string[] = ["OF-0001"];

export function canViewSatoslimChats(role: PhoenixRole | null | undefined, hrId?: string | null): boolean {
  if (role === "Super Admin") return true;
  const key = canonicalHrIdKey(hrId);
  return Boolean(key && SATOSLIM_CHATS_HR_IDS.some((id) => canonicalHrIdKey(id) === key));
}

/**
 * WHO LOOKS AFTER THE PHARMACISTS OF THE WHATSAPP CAMPAIGN (owner, 1 Jan 2027, naming both): A-9, the Marketing Manager,
 * answers what they ask; OF-0001, the Admin Assistant, checks the invoices they send. By HR ID, beside the Super Admin. Each
 * sees and marks his own list only, and each list has its own bell.
 */
export type SatoslimPharmacistWork = "questions" | "invoices";
export const SATOSLIM_PHARMACIST_HR_IDS: Readonly<Record<SatoslimPharmacistWork, readonly string[]>> = { invoices: ["OF-0001"], questions: ["A-9"] };

export function canDoSatoslimPharmacistWork(work: SatoslimPharmacistWork, role: PhoenixRole | null | undefined, hrId?: string | null): boolean {
  if (role === "Super Admin") return true;
  const key = canonicalHrIdKey(hrId);
  return Boolean(key && SATOSLIM_PHARMACIST_HR_IDS[work].some((id) => canonicalHrIdKey(id) === key));
}
