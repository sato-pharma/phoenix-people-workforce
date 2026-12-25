import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import type { AccessContext } from "../src/lib/auth/permissions.ts";
import type { EmployeePortalNavVisibility } from "../src/lib/employee-portal/navigation.ts";
import {
  offeredPages,
  PORTAL_ROWS_OUTSIDE_THE_REGISTRY,
  portalRowsFor,
  recentModuleLaunches,
  resetModuleLaunchMemory,
  tellAboutLaunches,
} from "../src/lib/navigation/module-launch-store.ts";
import { launchKey, launchNoticesFor, launchRecordsFor, pagesStillNew } from "../src/lib/navigation/module-launches.ts";
import { resolveNotificationPolicy } from "../src/lib/notifications/policy.ts";
import { stripComments } from "./support/comment-strip.ts";
import { withPostgrestStandIn, writesTo, type Row, type StandIn } from "./support/postgrest-stand-in.ts";

// A new page says so (owner, 25 Dec 2026): a bell notice for whoever has it on his own sidebar, and a small dot on the row for 72 hours.

const HOUR = 60 * 60 * 1000;

export function runModuleLaunchRuleTests() {
  assert.equal(launchKey("/hr/admin/hr-forms"), "/admin/hr-forms", "the HR shell serves the admin pages, so an old page is not new to it");
  assert.equal(launchKey("/probation?from=queues"), "/probation", "a shortcut to a page that already exists is not a new page");
  assert.equal(launchKey("/admin/field-crm?tab=team&from=queues"), "/admin/field-crm?tab=team", "a tab with a row of its own is a page of its own");
  assert.equal(launchKey("/admin/x#top"), "/admin/x");

  const now = new Date("2027-01-10T09:00:00Z");
  const offered = [{ href: "/a", label: "A" }, { href: "/b", label: "B" }, { href: "/hr/b", label: "B" }, { href: "/moved", label: "Moved" }];
  const first = launchRecordsFor({ moved: {}, now, offered, recorded: new Map() });
  assert.deepEqual(first.map((row) => [row.nav_key, row.live_at]), [["/a", null], ["/b", null], ["/moved", null]], "the first run ever announces nothing: every page was already there");
  const later = launchRecordsFor({ moved: { "/old": "/moved" }, now, offered, recorded: new Map([["/a", null], ["/old", null]]) });
  assert.deepEqual(later.map((row) => [row.nav_key, row.live_at]), [["/b", now.toISOString()], ["/moved", null]], "a page nobody had is live now; a page that only changed address is not news");

  const launches = [{ key: "/b", liveAt: now.toISOString() }];
  assert.equal(pagesStillNew(launches, now.getTime() + 72 * HOUR - 1).length, 1, "the dot is up for 72 hours");
  assert.equal(pagesStillNew(launches, now.getTime() + 72 * HOUR).length, 0, "and gone when they have passed");

  const rows = [{ href: "/hr/b", label: "Hiring Map" }, { href: "/b", label: "Hiring Map" }, { href: "/a", label: "A" }];
  assert.deepEqual(
    launchNoticesFor({ hrId: "X-1", launches, now: now.getTime() + 80 * HOUR, rows }),
    [{ href: "/hr/b", key: "module_launch:/b:X-1", message: "Click here to check it.", title: "Hiring Map is now live" }],
    "one notice per page, opening it where this person has it — also after the dot is gone",
  );
  assert.deepEqual(launchNoticesFor({ hrId: "X-1", launches, now: now.getTime(), rows: [{ href: "/a", label: "A" }] }), [], "a page he does not have is never named to him");
  assert.deepEqual(launchNoticesFor({ hrId: "X-1", launches, now: now.getTime() + 15 * 24 * HOUR, rows }), [], "a page two weeks old is not news");
}

export async function runModuleLaunchStoreTests() {
  const before = process.env.RAILWAY_ENVIRONMENT_NAME;
  const standIn: StandIn = {
    tables: { employees: ["PM-1", "MR-1"].map((hr_id): Row => ({ employment_status: "Active", full_name: hr_id, hr_id })), module_launches: [], notification_deliveries: [], notification_events: [], notification_preferences: [] },
  };
  const recorded = () => standIn.tables.module_launches!;
  const bell = () => standIn.tables.notification_events!;
  const as = (hrId: string, extra: Partial<AccessContext> = {}) => ({ hrId, loginId: hrId, role: "Product Manager", ...extra }) as AccessContext;
  const page = { href: "/employee-portals/market-watch", label: "Market Watch" };
  try {
    await withPostgrestStandIn(standIn, async (seen) => {
      delete process.env.RAILWAY_ENVIRONMENT_NAME;
      resetModuleLaunchMemory();
      await recentModuleLaunches();
      assert.equal(recorded().length, 0, "a copy on a laptop points at production's database and must not start a page's 72 hours");

      process.env.RAILWAY_ENVIRONMENT_NAME = "stand-in";
      resetModuleLaunchMemory();
      assert.deepEqual(await recentModuleLaunches(), []);
      assert.equal(recorded().length, new Set(offeredPages().map((row) => launchKey(row.href))).size, "every page is recorded once");
      assert.equal(recorded().filter((row) => row.live_at != null).length, 0, "and none of them is new");

      // The next version brings a page nobody had.
      standIn.tables.module_launches = recorded().filter((row) => row.nav_key !== page.href);
      resetModuleLaunchMemory();
      const launches = await recentModuleLaunches();
      assert.deepEqual(launches.map((launch) => launch.key), [page.href]);
      assert.equal(pagesStillNew(launches, Date.now()).length, 1);

      const writes = seen.filter((entry) => entry.kind === "write").length;
      await recentModuleLaunches();
      assert.equal(seen.filter((entry) => entry.kind === "write").length, writes, "the next page asks memory, not the database");

      assert.equal(await tellAboutLaunches(as("MR-1"), [{ href: "/employee-portals/payslips", label: "Payslips" }], launches), 0);
      assert.equal(await tellAboutLaunches(as("PM-1", { seatView: {} as AccessContext["seatView"] }), [page], launches), 0, "looking at a person's Phoenix sends that person nothing");
      assert.equal(bell().length, 0);

      // admin-HR signs in with no employee behind it. The database refuses a notice for nobody, and every page it opened logged an error.
      const nobody = as("admin-HR", { role: "Super Admin" });
      assert.equal(await tellAboutLaunches(nobody, [page], launches), 0);
      assert.equal(writesTo(seen, "notification_events").length, 0, "a sign-in with no employee behind it is sent nothing");
      const asked = seen.length;
      assert.equal(await tellAboutLaunches(nobody, [page], launches), 0);
      assert.equal(seen.length, asked, "and its next page asks the database nothing");

      assert.equal(await tellAboutLaunches(as("pm-1"), [page], launches), 1, "an employee is told, however the sign-in spells the id");
      assert.deepEqual([bell().length, bell()[0]!.subject, bell()[0]!.employee_hr_id, bell()[0]!.action_url], [1, "Market Watch is now live", "PM-1", page.href]);
      assert.equal(await tellAboutLaunches(as("PM-1"), [page], launches), 0, "told once");
      resetModuleLaunchMemory();
      assert.equal(await tellAboutLaunches(as("PM-1"), [page], launches), 0, "and still once after the next version starts");
      assert.deepEqual([...new Set(standIn.tables.notification_deliveries!.map((entry) => entry.channel))], ["in_app"], "the bell and nothing else");
      assert.equal(seen.filter((entry) => entry.kind === "outbound").length, 0, "no email, no Telegram, no phone notice");
    });

    // A database that does not answer costs the dot, never the page.
    await withPostgrestStandIn({ failReads: { module_launches: { body: { code: "PGRST205", message: "no such table" }, status: 404 } }, tables: {} }, async () => {
      resetModuleLaunchMemory();
      assert.deepEqual(await recentModuleLaunches(), []);
    });
  } finally {
    resetModuleLaunchMemory();
    if (before === undefined) delete process.env.RAILWAY_ENVIRONMENT_NAME;
    else process.env.RAILWAY_ENVIRONMENT_NAME = before;
  }
  assert.deepEqual(resolveNotificationPolicy({ eventType: "module_live", module: "module_launch" }).channels, ["in_app"]);
}

export function runModuleLaunchSidebarTests() {
  const source = (path: string) => stripComments(readFileSync(path, "utf8")).replaceAll("\r\n", "\n");
  const portal = source("src/components/employee-portal/employee-portal-layout.tsx");
  const menu = portal.slice(portal.indexOf("function buildEmployeePortalSections"), portal.indexOf("function EmployeePortalHeaderDate"));
  const known = new Set(offeredPages().map((row) => launchKey(row.href)));
  const hrefs = [...menu.matchAll(/href: "([^"]+)"/g)].map((match) => match[1]!);
  assert.ok(hrefs.length > 90, "the portal sidebar's rows were read");
  for (const href of hrefs) {
    assert.ok(known.has(launchKey(href)), `${href} is on the portal sidebar but in no list a launch is recorded from — add it to PORTAL_ROWS_OUTSIDE_THE_REGISTRY`);
  }

  // Each row left out of the registry is told to whoever its own flag shows it to, and to nobody else.
  const shownTo = (visibility: Partial<EmployeePortalNavVisibility>) => portalRowsFor(visibility as EmployeePortalNavVisibility).map((row) => row.href);
  for (const row of PORTAL_ROWS_OUTSIDE_THE_REGISTRY) {
    assert.ok(menu.includes(`...(${row.flag} ? [{ href: "${row.href}", label: "${row.label}"`), `${row.href} is shown by ${row.flag}`);
    assert.ok(shownTo({ [row.flag]: true }).includes(row.href));
    assert.ok(!shownTo({}).includes(row.href));
  }

  // The dot's box has its own size. An svg is capped at 100% of its box, and a box hung after the end of its
  // parent has no width, so without one every dot was in the page and drawn 0px wide (live, 25 Dec 2026).
  const dot = source("src/components/layout/new-page-dot.tsx");
  assert.match(dot, /className=\{cn\("[^"]*\babsolute h-1\.5 w-1\.5\b[^"]*"[^]*?data-new-page-dot=""/, "the new-page dot needs a width and a height of its own, or nobody can see it");

  // Every surface that draws a sidebar row draws the dot: the row, the folded heading, the folded rail, the pop-out.
  assert.equal(portal.match(/hasNewPage\(newPages, /g)?.length, 4);
  assert.equal(source("src/components/layout/sidebar.tsx").match(/hasNewPage\(newPages, /g)?.length, 3);
  for (const shell of ["src/components/layout/app-shell.tsx", "src/components/employee-portal/employee-portal-server-shell.tsx"]) {
    assert.match(source(shell), /pagesStillNew\(launches\)/, `${shell} hands the sidebar the new pages`);
    assert.match(source(shell), /tellAboutLaunchesAfterResponse\(/, `${shell} tells the person in the bell`);
  }
}
