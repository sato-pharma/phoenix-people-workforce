import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { hrNamespaceRemainder, isHrRewritablePath } from "../../src/lib/navigation/shell-headers.ts";

/**
 * "Is this address a page?" — the route table read from `app/`, and the one resolver over it.
 *
 * Moved here from `tests/nav-hrefs-resolve.test.ts` on 23 Dec 2026, unchanged, when a second test
 * (`tests/dead-links-attendance-cell-and-support-notice.test.ts`) needed the same answer for links
 * that sit outside the navigation catalogues. A second spelling of the `/hr` rule below is the
 * defect the namespace helpers exist to prevent, so there is one resolver and both tests ask it.
 * The account of why the `/hr` half reads the way it does is in that first test's header.
 *
 * What it cannot say: that the page renders, or that a viewer's permission admits it. Query strings
 * are dropped — `?view=` is read by the page, not the router. A redirect source is NOT a page.
 */

const repoRoot = fileURLToPath(new URL("../..", import.meta.url));

/** Every page URL the app can serve, derived from the files rather than from a list. */
export function pageRoutes(): Set<string> {
  const routes = new Set<string>();
  const walk = (dir: string, url: string) => {
    let entries: string[];
    try {
      entries = readdirSync(dir);
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) {
        // Route groups — `(admin)`, `(desks)` — organise files without appearing in the URL, and
        // `@modal` parallel routes / `_private` folders are not URL segments either.
        const isGroup = entry.startsWith("(") && entry.endsWith(")");
        const isNonSegment = entry.startsWith("@") || entry.startsWith("_");
        walk(full, isGroup || isNonSegment ? url : `${url}/${entry}`);
      } else if (/^page\.tsx?$/.test(entry)) {
        routes.add(url || "/");
      }
    }
  };
  walk(join(repoRoot, "app"), "");
  return routes;
}

export function resolvesToPage(href: string, routes: Set<string>): boolean {
  // The query and the fragment come off FIRST, and not for tidiness: `isHrRewritablePath("/hr?x=1")`
  // is false — that address equals neither `/hr` nor anything starting `/hr/` — so testing the raw
  // href would read a namespace row as an ordinary one and report it dead. The router matches the
  // pathname alone; `?view=` is read by the page.
  const pathname = href.split("?")[0].split("#")[0];
  // `/hr/employees` is served by `/employees` — a `proxy.ts` rewrite, no `app/` folder. The predicate is
  // `isHrRewritablePath`, never `isHrNamespacePath`: `/hr/api/**` is deliberately NOT rewritten, so
  // stripping its prefix would resolve an address nothing serves.
  const address = isHrRewritablePath(pathname) ? hrNamespaceRemainder(pathname) : pathname;
  const segments = address.replace(/\/+$/, "").split("/").filter(Boolean);
  if (segments.length === 0) return routes.has("/");
  for (const candidate of routes) {
    const parts = candidate.split("/").filter(Boolean);
    if (parts.length !== segments.length) continue;
    // `[hrId]` is an App Router dynamic segment and matches whatever the row put there.
    if (parts.every((part, i) => part.startsWith("[") || part === segments[i])) return true;
  }
  return false;
}
