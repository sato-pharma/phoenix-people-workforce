// What /api/telemetry/page-timing will accept from a browser, and nothing else.
//
// WHY IT IS NARROW. The beacon is open to any caller, so everything it stores is decided here: a PAGE
// SHAPE (never a URL with a query, a name or an id), a KIND (a hard load, or a tap inside the app), a
// DEVICE CLASS (low or high, read off the core count and the memory — never a user agent) and
// MILLISECONDS. No user id, no name, no address and no business data reaches the process-health line
// or the page_timings table, and the number of distinct page names is capped so an anonymous script
// cannot grow the in-process map.
//
// Pure, so every rule is tested without a request. No node: imports; the browser beacon imports it too.

import { hrNamespaceRemainder, isHrRewritablePath } from "@/lib/navigation/shell-headers";

/** A hard-load beacon is ~200 bytes; a batch of ten taps is ~700. */
export const PAGE_TIMING_MAX_BODY_BYTES = 1_024;
/** Distinct page shapes the process will keep; the application has about 520 pages. */
export const PAGE_TIMING_MAX_NAMES = 600;
/** Beacons one address may send per window; a person opens a page every few seconds at most. */
export const PAGE_TIMING_RATE_LIMIT = 60;
export const PAGE_TIMING_RATE_WINDOW_MS = 60_000;
/** Anything above two minutes is a sleeping tab, not a page load. */
const PAGE_TIMING_MAX_MS = 120_000;
/** Taps one beacon may carry. The browser sends a batch at this many, or when the tab hides. */
export const PAGE_TIMING_SOFT_BATCH_LIMIT = 10;

/**
 * The first part of every signed-in page's address, and only those. Every page under them is timed: the
 * portal, the admin shell and the office sections (sales, the workspace, recruitment, attendance, coaching,
 * leave, Customer 360, probation and the rest). Until 19 November 2026 only the portal and the admin shell
 * were kept, so 106 office pages were never timed (enterprise audit, F-PLT-015). Public, print and share
 * pages stay out: login, password set-up and reset, privacy, terms, share, join, print, the connector, dev
 * and the WhatsApp link.
 *
 * tests/page-timings.test.ts reads app/ and fails when a section is added or removed without this list.
 */
export const PAGE_TIMING_SECTIONS: readonly string[] = [
  "employee-portals",
  "admin",
  // The office sections, in app/(admin)/.
  "attendance",
  "business-cards",
  "business-review",
  "coaching",
  "contracts",
  "customer-360",
  "cv-database",
  "cv-lookup",
  "devices",
  "employee-360",
  "employees",
  "hiring-documents",
  "hiring-pack",
  "hr-calendar",
  "hr-reminders",
  "hr-reports",
  "leave-management",
  "mailbox-offboarding",
  "medical-insurance",
  "milestones",
  "new-hire-mailboxes",
  "offers",
  "organogram",
  "payroll",
  "performance-record",
  "probation",
  "recruitment",
  "reports",
  "resignations",
  "retention",
  "sales",
  "spotlight",
  "workspace",
  // Signed-in pages at the top of app/.
  "aegis",
  "employee",
  "marketing-requests",
  "overview",
  "payslips",
];

/**
 * Page names that hold a digit and are not ids. Every other part holding a digit is an id and becomes
 * `:id`; before 19 November 2026 these two did too, so the Employee 360 pages were filed as `:id`.
 */
export const PAGE_TIMING_DIGIT_PAGE_NAMES: readonly string[] = ["customer-360", "employee-360"];

/** Parts after the section. The deepest page today has four (a rep's day: `/admin/field-crm/day/:id/:id`). */
const PAGE_TIMING_MAX_DEPTH = 5;

const SECTIONS = new Set(PAGE_TIMING_SECTIONS);
const DIGIT_PAGE_NAMES = new Set(PAGE_TIMING_DIGIT_PAGE_NAMES);
const PAGE_NAME = /^[a-z][a-z-]{0,48}$/;

/**
 * `/employee-portals/phoenix-crm/visits?x=1` -> `/employee-portals/phoenix-crm/visits`; ids -> `:id`.
 * Null if the page is not a signed-in page, is deeper than the application goes, or has a part that is
 * neither a page name nor an id.
 *
 * An `/hr` address is filed as the page it serves: the HR seats (HR Operations, HR Resourcing) browse
 * every page under `/hr/…`, which `proxy.ts` rewrites to the bare page, so `/hr/employees/record-gaps`
 * is `/employees/record-gaps`. Until 19 Nov 2026 the `hr` part was read as an unknown section and every
 * HR seat's page was dropped — 11 page views that morning, none timed. `/hr/api/…` is not a page and
 * stays refused, and `/hr/login` is still the public login.
 */
export function normalisePagePath(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 200) return null;
  const asked = raw.split(/[?#]/)[0]!.toLowerCase().replace(/\/+$/, "");
  if (!asked.startsWith("/")) return null;
  const bare = isHrRewritablePath(asked) ? hrNamespaceRemainder(asked) : asked;
  const [section, ...rest] = bare.slice(1).split("/");
  if (!section || !SECTIONS.has(section) || rest.length > PAGE_TIMING_MAX_DEPTH) return null;
  const shaped = [section];
  for (const part of rest) {
    if (DIGIT_PAGE_NAMES.has(part)) shaped.push(part);
    else if (/\d/.test(part)) shaped.push(":id");
    else if (PAGE_NAME.test(part)) shaped.push(part);
    else return null;
  }
  return `/${shaped.join("/")}`;
}

/**
 * `hard`: the document loaded (a sign-in, a bookmark, a reload). `soft`: a tap inside the app reached its page.
 * `copy`: the document loaded from the tablet's saved copy of Visits (src/lib/phoenix-crm/instant-open.ts) — kept
 * apart, so it never makes the network loads look fast. The Slowest pages tab reads hard and soft only.
 */
export type PageTimingKind = "copy" | "hard" | "soft";
/** `low`: four cores or fewer, or 4 GB or less — a rep's phone. `high`: more. `unknown`: the browser said neither. */
export type PageTimingDevice = "high" | "low" | "unknown";
/**
 * How good the connection was, as the browser itself grades it from its own measured round trip and bandwidth
 * (navigator.connection.effectiveType; owner, 19 Dec 2026, "record the connection type with each page timing").
 * `4g` is the browser's best grade and also covers a good Wi-Fi; `unknown` when the browser does not say (Safari,
 * Firefox). Five fixed words, never a carrier, an address or a person.
 */
export type PageTimingNetwork = "2g" | "3g" | "4g" | "slow-2g" | "unknown";
/** The grades the table takes, in page_timings_network_check (20261219015723). */
export const PAGE_TIMING_NETWORKS: readonly PageTimingNetwork[] = ["4g", "3g", "2g", "slow-2g", "unknown"];
const KNOWN_NETWORKS = new Set<string>(["4g", "3g", "2g", "slow-2g"]);

/** The browser's grade as one of the five words; anything else is `unknown`, never a guess. */
export function networkOf(effectiveType: unknown): PageTimingNetwork {
  return typeof effectiveType === "string" && KNOWN_NETWORKS.has(effectiveType) ? (effectiveType as PageTimingNetwork) : "unknown";
}
/**
 * ttfb: the first byte · fcp: the first content painted · lcp: the largest content painted (the page looks
 * ready) · interactive: the document is parsed and the app can take a tap · first_data: the first answer
 * to the page's own data read landed (isPageDataRequest) · soft: a tap inside the app to its page rendering.
 * The hard load's road to its first byte, as DURATIONS (owner, 18 Dec 2026, "Measure the connection"):
 * lookup: finding the server's address · connect: opening the connection, the secure handshake included ·
 * wait: the request sent to the first byte back (the server's work and one trip there and back) ·
 * download: the first byte of the page to its last. lookup and connect are kept only when they happened, so
 * their count beside ttfb's says how many loads opened a new connection.
 * All in milliseconds.
 */
export type PageTimingMetric = "connect" | "download" | "fcp" | "first_data" | "interactive" | "lcp" | "lookup" | "soft" | "ttfb" | "wait";

/** The navigation entry's fields the connection stages are read from (PerformanceNavigationTiming has them all). */
export type PageTimingNavigationEntry = {
  domainLookupStart: number;
  domainLookupEnd: number;
  connectStart: number;
  connectEnd: number;
  requestStart: number;
  responseStart: number;
  responseEnd: number;
};

/**
 * The hard load's four connection stages, each a duration, or absent. A stage the browser did not run (the
 * address already known, a connection already open) reads 0 and is left OUT, never sent as 0, so its median
 * is the median of the loads that paid it. A stage whose end the browser has not reached yet (the page still
 * streaming when the tab was hidden) is left out too.
 */
export function connectionStages(entry: PageTimingNavigationEntry | null | undefined): {
  lookup?: number;
  connect?: number;
  wait?: number;
  download?: number;
} {
  if (!entry) return {};
  const span = (start: number, end: number): number | undefined =>
    Number.isFinite(start) && Number.isFinite(end) && start > 0 && end > start ? end - start : undefined;
  const stages: { lookup?: number; connect?: number; wait?: number; download?: number } = {};
  const lookup = span(entry.domainLookupStart, entry.domainLookupEnd);
  const connect = span(entry.connectStart, entry.connectEnd);
  const wait = span(entry.requestStart, entry.responseStart);
  const download = span(entry.responseStart, entry.responseEnd);
  if (lookup !== undefined) stages.lookup = lookup;
  if (connect !== undefined) stages.connect = connect;
  if (wait !== undefined) stages.wait = wait;
  if (download !== undefined) stages.download = download;
  return stages;
}

export type PageTimingReport = {
  device: PageTimingDevice;
  kind: PageTimingKind;
  metrics: Partial<Record<PageTimingMetric, number>>;
  network: PageTimingNetwork;
  path: string;
};

/** The API families the shell calls on every page, whatever page it is. */
const SHELL_API_FAMILIES = ["/api/auth", "/api/activity", "/api/telemetry", "/api/notifications", "/api/messages", "/api/navigation"];
/** The sidebar's badges: `/api/approvals-hub/pending-count`, `/api/direct-orders/unbooked-count`. */
const SHELL_BADGE_ENDPOINT = /-count$/;

/**
 * True when this resource is the page's own data read: an API call on this site that is not the shell's
 * heartbeat, activity beacon, bell, envelope, navigation or sidebar badges. Those answer first on every
 * page, so counting them would report the heartbeat's speed as the moment the page had its data.
 */
export function isPageDataRequest(resourceUrl: string, origin: string): boolean {
  let url: URL;
  try {
    url = new URL(resourceUrl, origin);
  } catch {
    return false;
  }
  if (url.origin !== origin || !url.pathname.startsWith("/api/")) return false;
  if (SHELL_BADGE_ENDPOINT.test(url.pathname)) return false;
  return !SHELL_API_FAMILIES.some((family) => url.pathname === family || url.pathname.startsWith(`${family}/`));
}

/** One resource entry as the beacon reads it: where it went, when it was asked, when its answer ended. */
export type PageTimingResourceEntry = { name: string; startTime: number; responseEnd: number };

/**
 * The first answer to the LOADED page's own data read — the hard load's `first_data` (owner, 18 Dec 2026:
 * "Fix the page timer").
 *
 * WHY. A tap inside the app starts no new document, so the browser keeps the first page's load entries
 * while the address moves on. The beacon sends when the tab hides, and it used to send the address of THAT
 * moment and the earliest data answer of the whole visit: a manager who read the Direct Orders list for
 * half a minute and then opened an order filed "order window, first data 30 s" — the list's own load,
 * which makes no data read, plus the time he spent reading it. The order window was never slow.
 *
 * SO. Only a request asked before the first tap away (`leftAt`, the tap's own start) counts. If the address
 * moved and no tap was recorded — the code navigated, not a link — nothing is counted: no figure is better
 * than one that belongs to another page.
 */
export function hardLoadFirstData(input: {
  entries: ReadonlyArray<PageTimingResourceEntry>;
  origin: string;
  /** When the first tap away started (performance.now() clock); null while he has not left the page. */
  leftAt: number | null;
  loadedPath: string;
  currentPath: string;
}): number | null {
  if (input.leftAt === null && input.currentPath !== input.loadedPath) return null;
  let first: number | null = null;
  for (const entry of input.entries) {
    if (!isPageDataRequest(entry.name, input.origin) || !(entry.responseEnd > 0)) continue;
    if (input.leftAt !== null && entry.startTime >= input.leftAt) continue;
    if (first === null || entry.responseEnd < first) first = entry.responseEnd;
  }
  return first;
}

/** Four cores or fewer, or 4 GB or less, is a rep's phone. Neither figure offered: unknown, never a guess. */
export function deviceClassOf(reading: { deviceMemory?: unknown; hardwareConcurrency?: unknown }): PageTimingDevice {
  const cores = typeof reading.hardwareConcurrency === "number" ? reading.hardwareConcurrency : null;
  const memory = typeof reading.deviceMemory === "number" ? reading.deviceMemory : null;
  if (cores === null && memory === null) return "unknown";
  return (cores !== null && cores <= 4) || (memory !== null && memory <= 4) ? "low" : "high";
}

/** The hard-load body's number fields, and the metric each feeds. */
const HARD_FIELDS: ReadonlyArray<readonly [key: string, metric: PageTimingMetric]> = [
  ["ttfb", "ttfb"],
  ["fcp", "fcp"],
  ["lcp", "lcp"],
  ["interactive", "interactive"],
  ["firstData", "first_data"],
  ["lookup", "lookup"],
  ["connect", "connect"],
  ["wait", "wait"],
  ["download", "download"],
];

function milliseconds(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > PAGE_TIMING_MAX_MS) return null;
  return Math.round(value);
}

/** The device class as the body spelt it; anything else is `unknown`, never a guess. */
function pageTimingDevice(value: unknown): PageTimingDevice {
  return value === "low" || value === "high" ? value : "unknown";
}

function hardReport(body: Record<string, unknown>, device: PageTimingDevice, network: PageTimingNetwork): PageTimingReport | null {
  const path = normalisePagePath(body.path);
  if (!path) return null;
  const metrics: PageTimingReport["metrics"] = {};
  for (const [key, metric] of HARD_FIELDS) {
    const ms = milliseconds(body[key]);
    if (ms !== null) metrics[metric] = ms;
  }
  return Object.keys(metrics).length > 0 ? { device, kind: body.copy === true ? "copy" : "hard", metrics, network, path } : null;
}

/**
 * The reports one beacon carries, or none. A body is
 * `{ device, net?, hard?: { path, ttfb, fcp, lcp, interactive, firstData, lookup, connect, wait, download, net? }, soft?: [{ path, ms }] }`;
 * `hard.net` is the connection's grade when the page loaded, the top-level `net` its grade when the taps were sent
 * (a beacon from before 19 Dec 2026 has neither, and is filed `unknown`). The first
 * beacon put the hard load's `path`, `fcp` and `lcp` at the top level, and a browser holding that bundle
 * for a day still sends it. Unknown fields are dropped; a path outside the signed-in sections, a
 * negative or absurd number, a tap with no page and anything past the tap limit are refused.
 */
export function sanitizePageTimings(parsed: unknown): PageTimingReport[] {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return [];
  const body = parsed as Record<string, unknown>;
  const device = pageTimingDevice(body.device);
  const network = networkOf(body.net);
  const reports: PageTimingReport[] = [];
  const hard = body.hard && typeof body.hard === "object" && !Array.isArray(body.hard)
    ? (body.hard as Record<string, unknown>)
    : "path" in body
      ? body
      : null;
  if (hard) {
    const report = hardReport(hard, device, hard === body ? network : "net" in hard ? networkOf(hard.net) : network);
    if (report) reports.push(report);
  }
  if (Array.isArray(body.soft)) {
    for (const item of body.soft.slice(0, PAGE_TIMING_SOFT_BATCH_LIMIT)) {
      if (!item || typeof item !== "object") continue;
      const tap = item as Record<string, unknown>;
      const path = normalisePagePath(tap.path);
      const ms = milliseconds(tap.ms);
      if (path && ms !== null) reports.push({ device, kind: "soft", metrics: { soft: ms }, network, path });
    }
  }
  return reports;
}

/** True when this path may be recorded: already known, or the cap still has room. Adds it when new. */
export function admitPageTimingName(known: Set<string>, path: string): boolean {
  if (known.has(path)) return true;
  if (known.size >= PAGE_TIMING_MAX_NAMES) return false;
  known.add(path);
  return true;
}
