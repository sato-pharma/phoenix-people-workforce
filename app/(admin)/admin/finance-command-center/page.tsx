import { redirect } from "next/navigation";
import { Suspense } from "react";

import { FinanceCommandCenter } from "@/components/admin/finance-command-center";
import { AppRouteLoadingState } from "@/components/ui/loading-state";
import {
  canAccessSystemAdministratorWorkspace,
  resolveNavigationMode,
  type AccessContext,
} from "@/lib/auth/permissions";
import { resolveAccessContextFromPage, resolveViewerIdentityFromPage } from "@/lib/auth/server";
import { getFinanceCommandCenterData } from "@/lib/finance/command-center";
import { readHomeNotices } from "@/lib/notifications/home-notices";

export const dynamic = "force-dynamic";

export default async function FinanceCommandPage() {
  const access = await resolveAccessContextFromPage();

  if (resolveNavigationMode(access) === "employee-portal") {
    redirect("/employee-portals");
  }

  // Gated on the ROLE, exactly like the CEO and SFE command centers, and deliberately not on a
  // permission resource: the Finance Manager holds no `overview` grant at all, so a
  // permissions-based gate would lock him out of his own landing page. Super Admin keeps access
  // so the page can be supported without borrowing his account.
  const allowed = access.role === "Finance Manager" || canAccessSystemAdministratorWorkspace(access);
  if (!allowed) {
    redirect("/admin");
  }

  // The two notices are asked about beside the page's own reads, so they are on it when it opens.
  void readHomeNotices();

  // Auth and redirects resolve OUTSIDE the boundary so the shell paints immediately and a
  // denied viewer is bounced before any data work starts.
  return (
    <Suspense
      fallback={
        <AppRouteLoadingState
          description="Preparing your payroll cycle, action queues, and committed cost figures."
          title="Loading Finance Command Center"
        />
      }
    >
      <FinanceCommandContent access={access} />
    </Suspense>
  );
}

async function FinanceCommandContent({ access }: { access: AccessContext }) {
  // getFinanceCommandCenterData never throws — it degrades to named unavailable sources so a
  // single failing source cannot take down a landing page.
  //
  // Both in parallel: neither needs the other, and the identity is a Storage lookup for the
  // uploaded photo on top of one row read. `resolveViewerIdentityFromPage` is `cache()`d per
  // request, so the topbar's own call in the shell costs nothing extra. Same shape as /admin.
  const [view, viewer] = await Promise.all([
    getFinanceCommandCenterData(access),
    resolveViewerIdentityFromPage(access),
  ]);

  // THE ORIGINAL IDENTITY BANNER, restored 2026-09-06: "I WANT THE SFE AND THE FINANCE AND CEO TO
  // HAVE THEIR PREVIOUS IDENTITY BANNER, THE NEW ONE IS ONLY FOR HRs."
  //
  // Removed 2026-09-03 with the band on 131 other pages ("remove from all pages this dump block"),
  // briefly given the thin `PhoenixIdentityStrip` on 2026-09-06, and corrected the same hour. The
  // strip belongs to the HR overview and /admin; this board wears its own band. Full history on
  // `CeoWelcomeProfile` in ceo-command-center.tsx.
  return (
    <>
      <h1 className="sr-only">Finance Command Center</h1>
      <FinanceCommandCenter
        view={view}
        welcome={{
          fullName: viewer.displayName,
          hrId: access.hrId,
          // B-185 has a mapped portrait (src/lib/employees/profile-images.ts); resolveViewerIdentity
          // already resolves it, and CeoHeroIdentity self-hides on a load error, so passing it
          // through costs nothing when a viewer has none.
          imageUrl: viewer.imageUrl,
          // Falls back to an initials medallion when there is no photo (uploaded or bundled) yet.
          initials: viewer.initials,
          roleLabel: viewer.roleLabel,
        }}
      />
    </>
  );
}
