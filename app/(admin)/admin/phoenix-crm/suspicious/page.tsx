import { redirect } from "next/navigation";
import { ShieldAlert } from "lucide-react";

import { AccountPhonesView } from "@/components/admin/account-phones-view";
import { AdminPageHero } from "@/components/admin/admin-design-system";
import { LocationPatternsView } from "@/components/admin/location-patterns-view";
import { SuspiciousHistoryView } from "@/components/admin/suspicious-history-view";
import { SuspiciousVisitsView } from "@/components/admin/suspicious-visits-view";
import { canAccess } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { resolvePhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { loadLocationPatterns } from "@/lib/phoenix-crm/server/location-patterns";
import { loadSuspiciousHistory } from "@/lib/phoenix-crm/server/suspicious-history";
import { loadSuspiciousVisits } from "@/lib/phoenix-crm/server/suspicious-visits";
import { loadAccountPhones } from "@/lib/phoenix-crm/server/visit-phones";

export const dynamic = "force-dynamic";

/**
 * Suspicious (owner, 26 Dec 2026): every visit and validation Phoenix blocked for a fake location, for HR. The managers'
 * copy, each with the tries that were sent to them, is `/employee-portals/suspicious`.
 *
 * Below them stand the phones the visits came from, each with his answer (his word, the same day), and the patterns, what
 * several saves of one person say together. Both are HR's alone and refuse nothing.
 * Last stand the visits saved with a fake location before Phoenix refused them, for him alone (his word, the same day).
 *
 * 🔴 HR's page is the Super Admin's alone: the SFE Manager opens the admin shell too and is not one of the three he named.
 */
export default async function PhoenixCrmSuspiciousPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await resolveAccessContextFromPage();
  if (!(await canAccess(access, "phoenix_crm", "read"))) redirect("/admin");
  const viewer = await resolvePhoenixCrmViewer(access).catch(() => null);
  if (!viewer?.isSuperAdmin) redirect("/admin");

  const { person } = await searchParams;
  const [rows, phones, patterns, history] = await Promise.all([
    loadSuspiciousVisits(viewer),
    loadAccountPhones(viewer),
    loadLocationPatterns(viewer),
    loadSuspiciousHistory(viewer, typeof person === "string" ? person : null),
  ]);

  return (
    <div className="space-y-5">
      <AdminPageHero
        description="Visits, validations and starts of work Phoenix blocked because the phone sent a fake location. A first attempt goes to HR alone, a second to the direct manager too, a third to the National Sales Manager too."
        eyebrow="CRM"
        icon={<ShieldAlert className="h-3.5 w-3.5" />}
        title="Suspicious"
      />
      <SuspiciousVisitsView rows={rows} />
      <AccountPhonesView answered={phones.answered} waiting={phones.waiting} />
      <LocationPatternsView rows={patterns} />
      <SuspiciousHistoryView history={history} />
    </div>
  );
}
