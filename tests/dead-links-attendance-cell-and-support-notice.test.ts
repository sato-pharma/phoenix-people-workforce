import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { FINGERPRINT_REPORT_PATH, fingerprintReportDayHref } from "../src/lib/attendance/fingerprint-report-link.ts";
import { notificationHrefForViewerRole } from "../src/lib/notifications/hrefs.ts";
import { SUPPORT_ADMIN_REVIEW_URL } from "../src/lib/support-requests/types.ts";
import { stripComments } from "./support/comment-strip.ts";
import { pageRoutes, resolvesToPage } from "./support/page-routes.ts";

/**
 * Two links that opened "page not found", found by the 23 Dec 2026 audit of every internal address
 * written in `app/` and `src/` against the real route table. Neither sat in a navigation catalogue,
 * so `tests/nav-hrefs-resolve.test.ts` could not see them.
 *
 * 1. THE HEAD OFFICE ATTENDANCE GRID. Every punched ("P") and missing ("M") day cell linked to
 *    `/admin/attendance/passport/<hrId>`. The attendance passport page was removed with the weekly
 *    attendance digest on 22 Jul 2026 (and had lived at `/attendance/passport/…`, never under
 *    `/admin`), so every click was Not Found. The cell now opens that person's day on the
 *    Fingerprint Report, and only for a viewer the route says can open that report.
 *
 * 2. THE "NEW HR SUPPORT REQUEST" NOTICE. Its button carried `/admin/notifications`, which has no
 *    page — only `/admin/notifications/email`, `/email-tracking` and `/telegram` do. The sender now
 *    writes the review screen's address, and a notice stored before the fix (13 on production that
 *    day) is sent there when it is read.
 *
 * Each address is resolved against the route table read from `app/`, by the navigation test's own
 * resolver: the claim under test is "this opens a page", not "this string is spelled so".
 */

function read(path: string): string {
  return readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
}

function liveRoutes(): Set<string> {
  const routes = pageRoutes();
  // Guard the guard: a walk that stops matching would make every "does not resolve" below true of
  // everything, and every "resolves" false for a reason that has nothing to do with the link.
  assert.ok(routes.size > 350, `route table looks broken: only ${routes.size} page routes found`);
  return routes;
}

const PANEL = "src/components/field-workforce-compliance/head-office-attendance-panel.tsx";
const PANEL_ROUTE = "app/api/admin/field-workforce-compliance/head-office-attendance/route.ts";
const FINGERPRINT_PAGE = "app/(admin)/attendance/fingerprint-report/page.tsx";

export function runHeadOfficeAttendanceCellLinkTests() {
  const routes = liveRoutes();

  // ── The address a day cell opens ────────────────────────────────────────────────────────────────
  const href = fingerprintReportDayHref({ dateIso: "2026-12-21", hrId: "B-10" });
  assert.ok(
    resolvesToPage(href, routes),
    `a Head Office day cell opens ${href}, which is not a page — every punched or missing day would be Not Found again`,
  );
  assert.ok(resolvesToPage(FINGERPRINT_REPORT_PATH, routes), "the Fingerprint Report must be a page at the path the cell links to");

  const url = new URL(href, "https://phoenix.invalid");
  assert.equal(url.pathname, FINGERPRINT_REPORT_PATH);
  assert.equal(url.searchParams.get("employeeHrId"), "B-10", "the cell carries the person");
  assert.equal(url.searchParams.get("dateFrom"), "2026-12-21", "the cell carries the day as the start of the range");
  assert.equal(
    url.searchParams.get("dateTo"),
    "2026-12-21",
    "and as its end: the report loads rows only when BOTH dates are present, so one day is the same date twice",
  );
  assert.equal(
    new URL(fingerprintReportDayHref({ dateIso: "2026-12-21", hrId: "A 3&x=1" }), "https://phoenix.invalid").searchParams.get("employeeHrId"),
    "A 3&x=1",
    "an HR id is encoded as ONE value, never spilled into the query as a second parameter",
  );

  // Every parameter the link sends is one the page reads off its address. A parameter the page does
  // not declare is dropped without a word, and the cell would open the report unfiltered.
  const page = stripComments(read(FINGERPRINT_PAGE));
  for (const name of url.searchParams.keys()) {
    assert.match(page, new RegExp(`\\b${name}\\?: string`), `the Fingerprint Report page no longer reads "${name}" from its address`);
  }
  assert.match(page, /getFingerprintAttendanceReport\(filters\)/, "the page hands what it read off the address to the report");

  // ── The panel uses it, and names no page that does not exist ────────────────────────────────────
  const panel = stripComments(read(PANEL));
  assert.equal((panel.match(/\bhref=/g) ?? []).length, 1, "the panel draws exactly one link: the punched or missing day cell");
  assert.match(
    panel,
    /\bhref=\{\s*fingerprintReportDayHref\(\s*\{\s*dateIso:\s*cell\.dateIso\s*,\s*hrId\s*\}\s*\)\s*\}/,
    "HEADLINE: the day cell's link is built by fingerprintReportDayHref from the cell's own date and the row's HR id — " +
      "it was a hand-written /admin/attendance/passport/<hrId>, a page removed on 22 Jul 2026",
  );
  // Any page address written into the panel by hand must be a route. Template holes become one
  // segment, so `/admin/attendance/passport/${…}` is asked as `/admin/attendance/passport/x`.
  const written = [...panel.matchAll(/["'`](\/[A-Za-z][^"'`]*)["'`]/g)].map((match) => match[1]!.replace(/\$\{[^}]*\}/g, "x"));
  assert.ok(written.some((address) => address.startsWith("/api/")), "the panel's own data fetch was not found, so the scan below reads nothing");
  const deadInPanel = written.filter((address) => !address.startsWith("/api/") && !resolvesToPage(address, routes));
  assert.deepEqual(deadInPanel, [], `the Head Office attendance panel links to addresses that are not pages: ${deadInPanel.join(", ")}`);
  assert.doesNotMatch(panel, /passport/i, "the panel must not promise an attendance passport: that page no longer exists");

  // ── Offered only to a viewer who can open the report ────────────────────────────────────────────
  // The grid asks hr_calendar:read, the report asks employees:read. A seat with the first and not
  // the second would be sent to its landing page by every cell.
  assert.match(
    panel,
    /const opensReport = canOpenFingerprintReport && \(cell\.status === "present" \|\| cell\.status === "missing"\);/,
    "a cell is a link only when the route said this viewer can open the Fingerprint Report",
  );
  const route = stripComments(read(PANEL_ROUTE));
  assert.match(route, /canAccessFingerprintReport\(access\)/, "the route asks the report's own gate, not a copy of it");
  assert.match(
    route,
    /canOpenFingerprintReport:\s*readsFingerprintReport\s*&&\s*!isPageFencedForRole\(access\.role,\s*FINGERPRINT_REPORT_PATH\)/,
    "and the seat fence on the report's page, so a fenced seat is not handed the link either",
  );
}

export function runSupportNoticeReviewLinkTests() {
  const routes = liveRoutes();

  assert.ok(
    resolvesToPage(SUPPORT_ADMIN_REVIEW_URL, routes),
    `HEADLINE: the button on a "New HR support request" notice opens ${SUPPORT_ADMIN_REVIEW_URL}, which is not a page — ` +
      "it was /admin/notifications, and only /admin/notifications/email, /email-tracking and /telegram exist under that",
  );
  assert.ok(
    stripComments(read("app/(admin)/admin/support-requests/page.tsx")).includes("SupportRequestsWorkspace"),
    "and that page is the HR review screen, not merely some page",
  );

  // The sender writes that constant and keeps no address of its own.
  const service = stripComments(read("src/lib/support-requests/service.ts"));
  assert.match(service, /actionUrl:\s*SUPPORT_ADMIN_REVIEW_URL\b/, "the support notice's button is the review screen");
  assert.doesNotMatch(
    service,
    /\bconst\s+SUPPORT_ADMIN_REVIEW_URL\b/,
    "the service imports the address from types.ts; a second copy here is how the reader of stored notices and the sender drift apart",
  );
  assert.equal((service.match(/\bactionUrl:/g) ?? []).length, 1, "the service sends one kind of notice; a second needs its own address checked here");
}

export function runStoredSupportNoticeRemapTests() {
  const routes = liveRoutes();
  const RETIRED = "/admin/notifications";

  // The premise: the stored address is dead. If a page is ever built there, this remap would start
  // hijacking it and must be rethought rather than kept.
  assert.ok(!resolvesToPage(RETIRED, routes), `${RETIRED} is now a page — the remap of stored support notices would send its readers elsewhere`);

  for (const role of ["Super Admin", "HR Operations"]) {
    for (const stored of [RETIRED, `${RETIRED}/`, `${RETIRED}?from=email`, `${RETIRED}#top`]) {
      const opened = notificationHrefForViewerRole({ fallbackHref: stored, role });
      assert.ok(
        resolvesToPage(opened, routes),
        `HEADLINE: a stored support notice carrying ${stored} opens ${opened} for ${role}, which is not a page — ` +
          "notices written before the sender was fixed keep the old address, so the reader must repair it",
      );
      assert.equal(opened, SUPPORT_ADMIN_REVIEW_URL, `and it is the HR review screen (${role}, ${stored})`);
    }
  }
  // The bell reads the address from metadata.href when the row has one — the same function, the same answer.
  assert.equal(notificationHrefForViewerRole({ fallbackHref: RETIRED, metadata: { supportRequestId: "t1" }, role: "Super Admin" }), SUPPORT_ADMIN_REVIEW_URL);

  // The three real screens under that address are not touched: the match is the WHOLE path.
  for (const live of [
    "/admin/notifications/email",
    "/admin/notifications/email-tracking",
    "/admin/notifications/telegram",
    "/admin/notifications/telegram/templates",
  ]) {
    assert.ok(resolvesToPage(live, routes), `${live} is no longer a page, so it no longer proves the remap leaves real screens alone`);
    assert.equal(notificationHrefForViewerRole({ fallbackHref: live, role: "Super Admin" }), live, `${live} is a real screen and must open as itself`);
  }

  // A notice that names its own address for the viewer's role still wins, as for every other remap.
  assert.equal(
    notificationHrefForViewerRole({ fallbackHref: RETIRED, metadata: { roleHrefs: { "Super Admin": "/overview" } }, role: "Super Admin" }),
    "/overview",
  );
}
