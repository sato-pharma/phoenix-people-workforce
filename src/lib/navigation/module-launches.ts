/**
 * A NEW PAGE SAYS SO — the rules (owner, 25 Dec 2026: "when a new module is built a notification in the
 * bell shows that for example xxxxx is now live click here to check … also in a sidebar have a sign new
 * until 48 hrs pass of its live the new sign disappear"). The sign is a small dot, his choice (new-page-dot.tsx).
 *
 * NOBODY KEEPS A LIST. A page is new when a sidebar offers an address Phoenix has never recorded; the
 * recording (module-launch-store.ts) happens once, on the first page the new version serves in production,
 * so the 72 hours start when people can really open it and not when the code was written or merged.
 *
 * Pure: no database, no React, no navigation config. The server half, both sidebars and the tests share it.
 */

/** How long a sidebar row wears the dot, from the moment the page went live. His number: 48 at first, "make it 72 hrs" the same night. */
export const NEW_SIGN_HOURS = 72;

/**
 * How long after a launch a person is still told in the bell. Longer than the sign on purpose: someone back
 * from a week's leave still learns the page exists, and nobody is told about one that is months old.
 */
export const LAUNCH_NOTICE_DAYS = 14;

const HOUR_MS = 60 * 60 * 1000;

/** A page that went live, as the table holds it. */
export type ModuleLaunch = { key: string; liveAt: string };

/** One sidebar row, reduced to what a launch needs. */
export type LaunchRow = { href: string; label: string };

/** What a sidebar is handed: the new page, and the moment (epoch ms) its sign goes away. */
export type NewPage = { key: string; until: number };

/**
 * The one address a page is known by, whichever sidebar offers it.
 *
 * The HR shell serves the admin pages under /hr, so that prefix is dropped: a page the admin side has had
 * for a year is not new because an HR seat gained a row for it. A tab IS part of the address (some modules
 * are a tab with a row of its own); every other query word is not, so a shortcut to a page that already
 * exists ("?from=queues") never reads as a new one.
 */
export function launchKey(href: string): string {
  const [address, query = ""] = href.split("#")[0].split("?");
  const path = address === "/hr" ? "/" : address.startsWith("/hr/") ? address.slice(3) : address;
  const params = new URLSearchParams(query);
  const tab = params.get("action") ?? params.get("tab");
  return tab ? `${path}?tab=${tab}` : path;
}

export type LaunchRecord = { label: string; live_at: string | null; nav_key: string };

/**
 * What to record for the pages on offer now, given the pages already recorded.
 *
 *  - nothing recorded yet: this is the first run ever, and every page was already there. None is new.
 *  - a page that only moved address keeps the date of its old one, so a rename is never announced.
 *  - anything else that is missing went live now.
 */
export function launchRecordsFor(input: {
  /** Old address → new address (MOVED_PAGE_HREFS). */
  moved: Readonly<Record<string, string>>;
  now: Date;
  offered: readonly LaunchRow[];
  recorded: ReadonlyMap<string, string | null>;
}): LaunchRecord[] {
  const firstRun = input.recorded.size === 0;
  const oldKeyOf = new Map(Object.entries(input.moved).map(([from, to]) => [launchKey(to), launchKey(from)]));
  const records = new Map<string, LaunchRecord>();
  for (const row of input.offered) {
    const key = launchKey(row.href);
    if (input.recorded.has(key) || records.has(key)) continue;
    const oldKey = oldKeyOf.get(key);
    const live_at = firstRun
      ? null
      : oldKey !== undefined && input.recorded.has(oldKey)
        ? (input.recorded.get(oldKey) ?? null)
        : input.now.toISOString();
    records.set(key, { label: row.label, live_at, nav_key: key });
  }
  return [...records.values()];
}

/** The pages still wearing the sign at `now`, each with the moment it comes off. */
export function pagesStillNew(launches: readonly ModuleLaunch[], now: number = Date.now()): NewPage[] {
  return launches
    .map((launch) => ({ key: launch.key, until: Date.parse(launch.liveAt) + NEW_SIGN_HOURS * HOUR_MS }))
    .filter((page) => page.until > now);
}

/** The oldest launch a person is still told about. */
export function launchNoticeSince(now: number): string {
  return new Date(now - LAUNCH_NOTICE_DAYS * 24 * HOUR_MS).toISOString();
}

/** Is this bell row a launch notice? It is news: it opens a page, and nobody has to act on it. */
export function isLaunchNotice(notification: { module?: string | null }): boolean {
  return notification.module === "module_launch";
}

export type LaunchNotice = { href: string; key: string; message: string; title: string };

/**
 * The notices one person is owed: a launched page that is on HIS OWN sidebar, once, whatever number of rows
 * lead to it. A page he cannot open is never named to him.
 */
export function launchNoticesFor(input: {
  hrId: string;
  launches: readonly ModuleLaunch[];
  now: number;
  rows: readonly LaunchRow[];
}): LaunchNotice[] {
  const since = Date.parse(launchNoticeSince(input.now));
  const launched = new Set(input.launches.filter((launch) => Date.parse(launch.liveAt) >= since).map((launch) => launch.key));
  const notices = new Map<string, LaunchNotice>();
  for (const row of input.rows) {
    const key = launchKey(row.href);
    if (!launched.has(key) || notices.has(key)) continue;
    notices.set(key, {
      href: row.href,
      key: `module_launch:${key}:${input.hrId}`,
      message: "Click here to check it.",
      title: `${row.label} is now live`,
    });
  }
  return [...notices.values()];
}
