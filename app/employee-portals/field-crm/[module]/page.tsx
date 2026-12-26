import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";

import { EmployeePortalPageShell } from "@/components/employee-portal/enterprise-shell";
import { AnnouncedLink } from "@/components/layout/announced-link";
import { CrmLockedPage, CrmLockWatch } from "@/components/phoenix-crm/crm-lock-watch";
import { CrmFirstReadProvider } from "@/components/phoenix-crm/first-read";
import { CrmSupportHelpProvider } from "@/components/phoenix-crm/get-help";
import { InstantOpenVisits } from "@/components/phoenix-crm/instant-open-visits";
import { PhoenixCrmNewNotices } from "@/components/phoenix-crm/new-badge";
import { PhoenixCrmNoticesSeen } from "@/components/phoenix-crm/notices-seen";
import { PhoenixCrmApp } from "@/components/phoenix-crm/phoenix-crm-app";
import { CrmEmpty, CrmPanel } from "@/components/phoenix-crm/ui";
import { resolveNavigationMode } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { logPortalFailure } from "@/lib/observability/portal-logging";
import { crmLockForPage } from "@/lib/phoenix-crm/server/crm-lock";
import { startPhoenixCrmFirstRead } from "@/lib/phoenix-crm/server/first-read";
import { instantOpenPathFor, instantOpenVisitsFor, visitDayEndsAt } from "@/lib/phoenix-crm/instant-open";
import { loadPhoenixCrmUnreadByModule } from "@/lib/phoenix-crm/server/unread-notices";
import type { PhoenixCrmUnreadByModule } from "@/lib/phoenix-crm/notice-badge-rules";
import type { PhoenixCrmModuleKey } from "@/lib/phoenix-crm/modules";
import { phoenixCrmModuleForSlug } from "@/lib/phoenix-crm/modules";
import { supportHelpButtonFor } from "@/lib/support-bot/audience";
import {
  loadPhoenixCrmPage,
  PHOENIX_CRM_ADMIN_PATH,
  PHOENIX_CRM_PORTAL_PATH,
  phoenixCrmTabQuery,
} from "@/lib/phoenix-crm/server/page";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// 🔴 NO `generateMetadata` HERE, DELIBERATELY. The app already has ONE title resolver
// (src/lib/navigation/module-title.ts) used by both the layout's metadata and the client
// DocumentTitleSync, precisely so a tab's name does not change as a page settles. A local
// generateMetadata FIGHTS it and loses on client navigation: it produced "Phoenix CRM · List" on
// first paint and "Doctors · Phoenix Workforce" a moment later. The slug is what makes the shared
// resolver say the right thing, because it names a page from its own segments.

/** The module's new notices, once the unread read is in — streamed, so the page never waits for them. */
async function ModuleNotices({ moduleKey, unreadRead }: { moduleKey: PhoenixCrmModuleKey; unreadRead: Promise<PhoenixCrmUnreadByModule | null> }) {
  const unread = await unreadRead;
  return (
    <>
      <PhoenixCrmNewNotices entry={unread?.[moduleKey]} />
      <PhoenixCrmNoticesSeen moduleKey={moduleKey} pending={(unread?.[moduleKey]?.count ?? 0) > 0} />
    </>
  );
}

// ONE Phoenix CRM module, on its own page (owner, 2026-09-30: "a page that has the SPLIT modules").
// The chooser at /employee-portals/field-crm lists them; this renders the one he picked, at its own
// address, so he can keep the link and the browser's Back works between them.
//
// A module his role cannot reach is NOT a 404 — the sentence names it, exactly as the chooser omits it,
// because a rep following a shared link should read why rather than meet a dead page. An unknown
// segment IS a 404: nothing in the app produces one.
export default async function PhoenixCrmModulePage({
  params,
  searchParams,
}: {
  params: Promise<{ module: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { module: slug } = await params;
  const entry = phoenixCrmModuleForSlug(slug);
  if (!entry) notFound();
  const moduleKey = entry.key;

  const access = await resolveAccessContextFromPage();
  if (access.source === "guest") redirect("/login");
  if (resolveNavigationMode(access) !== "employee-portal") {
    redirect(`${PHOENIX_CRM_ADMIN_PATH}${phoenixCrmTabQuery(moduleKey)}`);
  }

  const label = entry.label;
  // A rep opens Phoenix CRM with the phone's own fingerprint or face (owner, 26 Dec 2026). Null for everybody else.
  const lock = await crmLockForPage(access);
  if (lock && lock.openUntil === null) {
    return (
      <EmployeePortalPageShell badge="CRM" title={label}>
        <CrmPanel>
          <CrmLockedPage />
        </CrmPanel>
      </EmployeePortalPageShell>
    );
  }
  // 🔴 THE UNREAD NOTICES NO LONGER HOLD THE PAGE (2026-10-31, "fix the slowest five pages"). They only decorate it, and
  // on every Phoenix CRM open the page waited for whichever of the two reads was slower — usually these. They start beside
  // the page load, are never awaited by it, and fill in under their own Suspense. The read never rejects (a failed read is
  // null, a card without a pulse), so it is safe to leave running when the page answers without it.
  const unreadRead = loadPhoenixCrmUnreadByModule(access, { photos: true });
  // "Get help" (owner, 5 Dec 2026) lives on the List's validation screens alone, and whether THIS person is
  // shown it is the server's answer: the support bot is set up, they are signed in as themself, and the
  // owner's dial on the Phoenix Support screen reaches them. Started beside the page load, never throws,
  // and answers "no" by itself after a second and a half, so it cannot hold the page.
  const helpRead = moduleKey === "list" ? supportHelpButtonFor(access) : Promise.resolve(false);
  const load = await loadPhoenixCrmPage(access);
  // `?add=visit` / `?add=week` still arrive here from the portal's "+", and the shell reads them.
  void (await searchParams);

  if (load.kind === "ready") {
    if (!load.overview.tabs[moduleKey]) {
      return (
        <EmployeePortalPageShell badge="CRM" description={`Phoenix CRM · ${label}`} title={label}>
          <CrmPanel>
            <CrmEmpty message={`${label} is not open for you in Phoenix CRM.`} title={`${label} is not yours to open`} />
          </CrmPanel>
        </EmployeePortalPageShell>
      );
    }
    // The tab's first read, started now and never awaited: it rides in this page's stream (first-read.ts).
    const firstRead = await startPhoenixCrmFirstRead(access, load.overview, moduleKey, "portal");
    // Visits and Plan, the two pages a tablet may open from its saved copy; null for every other module.
    const copyPath = instantOpenPathFor(moduleKey);
    const help = await helpRead;
    return (
      <EmployeePortalPageShell badge="CRM" description={`Phoenix CRM · ${label}`} title={label}>
        {lock?.openUntil ? <CrmLockWatch openUntil={lock.openUntil} /> : null}
        <div className="grid min-w-0 gap-3">
          {/* The way back, because a separated page carries no bar of the others. */}
          <p className="min-w-0">
            <AnnouncedLink className="text-xs font-black text-slate-600 underline underline-offset-2 hover:text-orange-700" href={PHOENIX_CRM_PORTAL_PATH}>
              ← All of Phoenix CRM
            </AnnouncedLink>
          </p>
          {/* The page's one answer to "is this person shown Get help", around the notices and the screens alike. */}
          <CrmSupportHelpProvider available={help}>
            {/* What is new for him here (owner, 2026-10-08), cleared once this page is really on his screen. */}
            <Suspense fallback={null}>
              <ModuleNotices moduleKey={moduleKey} unreadRead={unreadRead} />
            </Suspense>
            <CrmFirstReadProvider firstRead={firstRead}>
              <PhoenixCrmApp initialDetails={load.details} initialOverview={load.overview} initialTab={moduleKey} single surface="portal" />
            </CrmFirstReadProvider>
            {/* Visits and Plan open at once on an enrolled rep's tablet, from the copy it saved (src/lib/phoenix-crm/instant-open.ts).
                For anyone else this takes the worker away and deletes any copy. */}
            {copyPath ? (
              <InstantOpenVisits copyUntil={visitDayEndsAt(new Date())} enrolled={instantOpenVisitsFor(access)} path={copyPath} who={access.hrId ?? null} />
            ) : null}
          </CrmSupportHelpProvider>
        </div>
      </EmployeePortalPageShell>
    );
  }

  if (load.kind === "failed") {
    logPortalFailure(
      { hrId: access.hrId, module: "phoenix-crm", role: access.role, route: `${PHOENIX_CRM_PORTAL_PATH}/${slug}` },
      load.error,
    );
  }

  return (
    <EmployeePortalPageShell badge="CRM" title={label}>
      <CrmPanel>
        {load.kind === "failed" ? (
          <CrmEmpty
            message="The page could not be read just now. Nothing is lost; reload it in a minute."
            title="Phoenix CRM could not load"
          />
        ) : (
          <CrmEmpty message={load.message} title="Phoenix CRM is not open for you" />
        )}
      </CrmPanel>
    </EmployeePortalPageShell>
  );
}
