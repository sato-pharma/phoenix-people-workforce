/**
 * A new page says so — the server half (owner, 25 Dec 2026). The rules are in module-launches.ts.
 *
 * WHO RECORDS A LAUNCH: the first page the new version serves on Railway. A version whose checks have not
 * passed answers /api/readyz 503 and is given no traffic, so it cannot start a page's 72 hours early; and a
 * copy on somebody's laptop points at PRODUCTION's database while it runs code nobody has shipped, so it
 * reads and never records.
 *
 * WHO TELLS A PERSON: his own shell. It has just worked out exactly which rows he has, so the notice names
 * a page only to somebody whose sidebar offers it — no second copy of "who may see this" to drift. The bell
 * alone: no email, no Telegram, no phone notice.
 *
 * FAILS QUIET: a sign on a menu row must never slow a page down or take one away. Every failure is logged
 * and answered with "nothing is new".
 */

import { PORTAL_NAV_REGISTRY, visiblePortalNavEntries } from "@/components/employee-portal/employee-portal-nav-registry";
import { getNavigationSections } from "@/config/system-navigation";
import { normalizeHrId, resolveEmployeeIdentityId, type AccessContext } from "@/lib/auth/permissions";
import { isReadOnlyViewer } from "@/lib/auth/read-only-viewer";
import type { EmployeePortalNavVisibility } from "@/lib/employee-portal/navigation";
import { hrIdForStorage } from "@/lib/hr-id";
import { afterResponse } from "@/lib/http/after-response";
import {
  launchNoticesFor,
  launchNoticeSince,
  launchRecordsFor,
  type LaunchRow,
  type ModuleLaunch,
} from "@/lib/navigation/module-launches";
import { MOVED_PAGE_HREFS } from "@/lib/navigation/personal-layout";
import { logError } from "@/lib/observability/log";
import { fetchAllRows } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";

const TABLE = "module_launches";

/** The portal sidebar's rows that the phone bar's registry leaves out, each with the flag that shows it. */
export const PORTAL_ROWS_OUTSIDE_THE_REGISTRY: ReadonlyArray<LaunchRow & { flag: keyof EmployeePortalNavVisibility }> = [
  { flag: "showPrivateCalendarTab", href: "/employee-portals/private-calendar", label: "Private Calendar" },
  { flag: "showManagerEngagementTab", href: "/employee-portals/recruitment-engagement", label: "Manager CV Engagement" },
  { flag: "showMarketingWatchedProductsTab", href: "/employee-portals/marketing-requests/watching", label: "Watched Products" },
];

/** Every page any sidebar offers to anybody. */
export function offeredPages(): LaunchRow[] {
  return [
    ...(["admin", "hr", "employee-portal"] as const).flatMap((mode) =>
      getNavigationSections(mode).flatMap((section) => section.items.map(({ href, label }) => ({ href, label }))),
    ),
    ...PORTAL_NAV_REGISTRY.map(({ fullLabel, href }) => ({ href, label: fullLabel })),
    ...PORTAL_ROWS_OUTSIDE_THE_REGISTRY.map(({ href, label }) => ({ href, label })),
  ];
}

/** The rows one person's employee-portal sidebar holds. */
export function portalRowsFor(visibility: EmployeePortalNavVisibility): LaunchRow[] {
  return [
    ...visiblePortalNavEntries(visibility).map(({ fullLabel, href }) => ({ href, label: fullLabel })),
    ...PORTAL_ROWS_OUTSIDE_THE_REGISTRY.filter((row) => Boolean(visibility[row.flag])).map(({ href, label }) => ({ href, label })),
  ];
}

/** Only a server on Railway serves the version that is live. */
export function speaksForTheLiveVersion(env: Record<string, string | undefined> = process.env): boolean {
  return Boolean(env.RAILWAY_ENVIRONMENT_NAME?.trim());
}

/** Record every page on offer that is not recorded yet. Two servers doing it at once write the same rows once. */
export async function recordOfferedPages(offered: readonly LaunchRow[] = offeredPages(), now = new Date()): Promise<number> {
  const client = getSupabaseAdmin();
  const rows = await fetchAllRows<{ live_at: string | null; nav_key: string }>(() => client.from(TABLE).select("nav_key,live_at"), "nav_key");
  const records = launchRecordsFor({
    moved: MOVED_PAGE_HREFS,
    now,
    offered,
    recorded: new Map(rows.map((row) => [row.nav_key, row.live_at])),
  });
  if (records.length === 0) return 0;
  const { error } = await client.from(TABLE).upsert(records, { ignoreDuplicates: true, onConflict: "nav_key" });
  if (error) throw error;
  return records.length;
}

/** A launch is recorded once per version, so a five-minute-old answer is a right one. */
const CACHE_MS = 5 * 60_000;
/** The most a page ever waits for this: only the first one a new process serves can wait at all. */
const FIRST_READ_MS = 1_500;

let cache: { at: number; launches: ModuleLaunch[] } | null = null;
let reading: Promise<ModuleLaunch[]> | null = null;
let recorded = false;
const told = new Set<string>();

/** For tests: forget everything this process has read, recorded and told. */
export function resetModuleLaunchMemory() {
  cache = null;
  reading = null;
  recorded = false;
  told.clear();
}

async function readLaunches(): Promise<ModuleLaunch[]> {
  try {
    if (!recorded && speaksForTheLiveVersion()) {
      await recordOfferedPages();
      recorded = true;
    }
    const { data, error } = await getSupabaseAdmin()
      .from(TABLE)
      .select("nav_key,live_at")
      .gt("live_at", launchNoticeSince(Date.now()));
    if (error) throw error;
    const launches = ((data ?? []) as { live_at: string; nav_key: string }[]).map((row) => ({ key: row.nav_key, liveAt: row.live_at }));
    cache = { at: Date.now(), launches };
    return launches;
  } catch (error) {
    logError("The new pages could not be read, so no sidebar row is marked New", {
      error,
      labels: { event: "module_launches_unreadable" },
    });
    // Kept for the same five minutes, so a database that is down is not asked again by every page.
    cache = { at: Date.now(), launches: cache?.launches ?? [] };
    return cache.launches;
  }
}

/** The pages that went live in the last two weeks. Never throws, and never holds a page up. */
export async function recentModuleLaunches(): Promise<ModuleLaunch[]> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.launches;
  reading ??= readLaunches().finally(() => {
    reading = null;
  });
  if (cache) return cache.launches;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const waitedEnough = new Promise<ModuleLaunch[]>((resolve) => {
    timer = setTimeout(() => resolve([]), FIRST_READ_MS);
  });
  try {
    return await Promise.race([reading, waitedEnough]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Is there an employee behind this login? A session with no HR ID carries its login name in that place, so
 * only the employees table can say. Phoenix's own health check signs in as such a login every three hours,
 * and the database files a notice under an employee or not at all: 19 errors in two minutes (25 Dec 2026).
 */
async function hasAnEmployeeRecord(hrId: string): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin().from("employees").select("hr_id").eq("hr_id", hrIdForStorage(hrId)).limit(1);
  if (error) throw error;
  return ((data ?? []) as unknown[]).length > 0;
}

/** Tell this person, in the bell and once each, about the new pages on his own sidebar. */
export async function tellAboutLaunches(access: AccessContext, rows: readonly LaunchRow[], launches: readonly ModuleLaunch[]): Promise<number> {
  const hrId = normalizeHrId(resolveEmployeeIdentityId(access));
  // A test account and a seat view look at somebody else's Phoenix: the notice is that person's to receive.
  if (!hrId || isReadOnlyViewer(access) || !speaksForTheLiveVersion()) return 0;
  const owed = launchNoticesFor({ hrId, launches, now: Date.now(), rows }).filter((notice) => !told.has(notice.key));
  if (owed.length === 0) return 0;

  const { data, error } = await getSupabaseAdmin()
    .from("notification_events")
    .select("event_key")
    .in("event_key", owed.map((notice) => notice.key));
  if (error) throw error;
  for (const row of (data ?? []) as { event_key: string }[]) told.add(row.event_key);

  const fresh = owed.filter((notice) => !told.has(notice.key));
  if (fresh.length === 0) return 0;
  if (!(await hasAnEmployeeRecord(hrId))) {
    // Remembered like a notice already sent, so the next page this login opens asks nothing.
    for (const notice of fresh) told.add(notice.key);
    return 0;
  }
  // Loaded only when there is something to say: every page draws a shell, and the notification engine is large.
  const { createSystemNotification } = await import("@/lib/notifications/system");
  for (const notice of fresh) {
    await createSystemNotification({
      actionUrl: notice.href,
      category: "general",
      channels: ["in_app"],
      eventType: "module_live",
      message: notice.message,
      metadata: { idempotencyKey: notice.key },
      module: "module_launch",
      recipientHrId: hrId,
      title: notice.title,
    });
    told.add(notice.key);
  }
  return fresh.length;
}

/** The shell's one call: queue the notices for after the page has gone. Costs nothing when nothing is new. */
export function tellAboutLaunchesAfterResponse(access: AccessContext, rows: () => readonly LaunchRow[], launches: readonly ModuleLaunch[]): void {
  if (launches.length === 0) return;
  void afterResponse("module-launch-notices", () => tellAboutLaunches(access, rows(), launches));
}
