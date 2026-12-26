import { redirect } from "next/navigation";
import { Suspense } from "react";

import { EmployeePortalPageShell } from "@/components/employee-portal/enterprise-shell";
import { CrmLockedPage, CrmLockWatch } from "@/components/phoenix-crm/crm-lock-watch";
import { PhoenixCrmModuleChooser } from "@/components/phoenix-crm/module-chooser";
import { CrmEmpty, CrmNote, CrmPanel } from "@/components/phoenix-crm/ui";
import { resolveNavigationMode } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { logPortalFailure } from "@/lib/observability/portal-logging";
import { crmLockForPage } from "@/lib/phoenix-crm/server/crm-lock";
import { loadPhoenixCrmUnreadByModule } from "@/lib/phoenix-crm/server/unread-notices";
import type { PhoenixCrmUnreadByModule } from "@/lib/phoenix-crm/notice-badge-rules";
import { isPhoenixCrmModuleKey, phoenixCrmModulePath } from "@/lib/phoenix-crm/modules";
import {
  loadPhoenixCrmPage,
  PHOENIX_CRM_ADMIN_PATH,
  PHOENIX_CRM_PORTAL_PATH,
  phoenixCrmPageDescription,
  phoenixCrmTabQuery,
  requestedPhoenixCrmTab,
} from "@/lib/phoenix-crm/server/page";
import { accessKey, createSharedBuild, PAGE_BUILD_SHARE_MS } from "@/lib/utils/shared-build";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// 🔴 ONE BUILD FOR THE SAME PERSON ASKING AT THE SAME MOMENT (16 Dec 2026: one phone asked for this page 53
// times in 0.4 s when its connection came back, and the database stopped answering everybody else for 15 s).
// `failed` is an answer here, not a rejection, so it is thrown on the way in and unwrapped on the way out: a
// failed load is never kept for the next request (shared-build.ts).
type ChooserLoad = Awaited<ReturnType<typeof loadPhoenixCrmPage>>;
class ChooserLoadFailed extends Error {
  constructor(readonly load: Extract<ChooserLoad, { kind: "failed" }>) {
    super("Phoenix CRM could not load");
  }
}
const chooserBuilds = createSharedBuild<ChooserLoad>({ joinForMs: PAGE_BUILD_SHARE_MS, keepMs: PAGE_BUILD_SHARE_MS });
const unreadBuilds = createSharedBuild<PhoenixCrmUnreadByModule | null>({ joinForMs: PAGE_BUILD_SHARE_MS, keepMs: PAGE_BUILD_SHARE_MS });

async function loadChooser(access: Parameters<typeof loadPhoenixCrmPage>[0]): Promise<ChooserLoad> {
  try {
    return await chooserBuilds.get(accessKey(access), async () => {
      const load = await loadPhoenixCrmPage(access);
      if (load.kind === "failed") throw new ChooserLoadFailed(load);
      return load;
    });
  } catch (error) {
    if (error instanceof ChooserLoadFailed) return error.load;
    throw error;
  }
}

// Phoenix CRM — THE CHOOSER (owner, 2026-09-30: "make the Phoenix CRM a button in the sidebar that
// does not direct me into what it directs me today — it directs me to a page that has the SPLIT
// modules"). This address used to open Today with every other module mounted beside it in one screen;
// it now lists the modules, and each one is its own page at /employee-portals/field-crm/<module>.
//
// `?tab=` is kept and FORWARDED, never dropped: the portal's "+" actions, in-app notification links
// and any address he has saved still carry it, and `?add=` rides along so "+ Add visit" still opens
// the form on arrival. The admin shell twin is /admin/field-crm, which keeps its one-screen shape.
export default async function PhoenixCrmPortalPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const access = await resolveAccessContextFromPage();
  if (access.source === "guest") redirect("/login");
  const params = await searchParams;
  const tab = requestedPhoenixCrmTab(params.tab);
  if (resolveNavigationMode(access) !== "employee-portal") {
    redirect(`${PHOENIX_CRM_ADMIN_PATH}${phoenixCrmTabQuery(tab)}`);
  }
  // A named module goes straight to its own page, carrying `?add=` with it.
  if (isPhoenixCrmModuleKey(tab)) {
    const add = requestedPhoenixCrmTab(params.add);
    redirect(`${phoenixCrmModulePath(PHOENIX_CRM_PORTAL_PATH, tab)}${add ? `?add=${add}` : ""}`);
  }

  // A rep opens Phoenix CRM with the phone's own fingerprint or face (owner, 26 Dec 2026). Null for everybody else.
  const lock = await crmLockForPage(access);
  if (lock && lock.openUntil === null) {
    return (
      <EmployeePortalPageShell badge="CRM" title="Phoenix CRM">
        <CrmPanel>
          <CrmLockedPage />
        </CrmPanel>
      </EmployeePortalPageShell>
    );
  }

  // The unread notices ride beside the page load: they only decorate the cards, and a failed read is a
  // card without a pulse (null), never a broken chooser.
  // 🔴 THE UNREAD NOTICES NO LONGER HOLD THE PAGE (2026-10-31, "fix the slowest five pages"). They only decorate it, and
  // on every Phoenix CRM open the page waited for whichever of the two reads was slower — usually these. They start beside
  // the page load, are never awaited by it, and fill in under their own Suspense. The read never rejects (a failed read is
  // null, a card without a pulse), so it is safe to leave running when the page answers without it.
  const unreadRead = unreadBuilds.get(accessKey(access), () => loadPhoenixCrmUnreadByModule(access));
  const load = await loadChooser(access);

  if (load.kind === "ready") {
    return (
      <EmployeePortalPageShell badge="CRM" description={phoenixCrmPageDescription(load.overview)} title="Phoenix CRM">
        {lock?.openUntil ? <CrmLockWatch openUntil={lock.openUntil} /> : null}
        <CrmPanel title="Phoenix CRM">
          {/* The modules are usable while the approval counts, Telegram status and unread markers load. */}
          <Suspense fallback={<PhoenixCrmModuleChooser base={PHOENIX_CRM_PORTAL_PATH} overview={load.overview} unread={null} />}>
            <ChooserWithUnread load={load} unreadRead={unreadRead} />
          </Suspense>
        </CrmPanel>
      </EmployeePortalPageShell>
    );
  }

  if (load.kind === "failed") {
    logPortalFailure({ hrId: access.hrId, module: "phoenix-crm", role: access.role, route: PHOENIX_CRM_PORTAL_PATH }, load.error);
  }

  return (
    <EmployeePortalPageShell badge="CRM" title="Phoenix CRM">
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

/** The chooser with its new-notice pulses, once the unread read is in. */
async function ChooserWithUnread({
  load,
  unreadRead,
}: {
  load: Extract<Awaited<ReturnType<typeof loadPhoenixCrmPage>>, { kind: "ready" }>;
  unreadRead: Promise<PhoenixCrmUnreadByModule | null>;
}) {
  const [unread, details] = await Promise.all([unreadRead, load.details]);
  return (
    <>
      {details === null ? <CrmNote className="mx-4 mt-4 sm:mx-5" tone="warn">Approval counts are temporarily unavailable.</CrmNote> : null}
      <PhoenixCrmModuleChooser base={PHOENIX_CRM_PORTAL_PATH} overview={{ ...load.overview, ...details }} unread={unread} />
    </>
  );
}
