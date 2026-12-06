import type { PhoenixRole } from "@/lib/auth/permissions";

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

export function canViewSatoslimDashboard(role: PhoenixRole | null | undefined): boolean {
  return Boolean(role && SATOSLIM_DASHBOARD_ROLES.includes(role));
}

/** The WhatsApp replies page changes what a real buyer is sent, so it is the Super Admin's alone. */
export function canManageSatoslimWhatsApp(role: PhoenixRole | null | undefined): boolean {
  return role === "Super Admin";
}
