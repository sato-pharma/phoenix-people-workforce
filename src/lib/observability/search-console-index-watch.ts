// THE WEEKLY CHECK THAT EVERY OPEN JOB ON THE CAREERS PAGE IS ON GOOGLE (owner, 2026-12-15).
//
// A job card on satopharma.com/careers that Google has not indexed reaches nobody who searches for it,
// and nothing in Phoenix could see that. Once a week this reads the open cards from the website's public
// list, asks Google Search Console's URL Inspection API about each card's English and Arabic apply page
// plus the two careers lists, and names every page Google does not have, in plain words.
//
// THE VERDICTS, and what each does to the job's heartbeat:
//   * healthy          every page answered and every one is on Google. Pings success, tells nobody.
//   * not set up       no Google key at all. Pings success WITH that detail: the check is dormant, not
//                      broken, and a red for a feature nobody switched on would only teach him to ignore red.
//   * not authorised   Google answered 401 or 403: the service account is not a user of the Search
//                      Console property. Pings FAIL and tells him the one click that fixes it.
//   * not indexed      some pages are not on Google. Pings success (the watch saw clearly) and sends its
//                      own notice listing them, like the GitHub workflow watch's overdue notice.
//   * could not check  the careers list, the key or Google itself could not be read. Pings fail; the
//                      heartbeat sweep carries that.
//
// Pure apart from `checkSearchConsoleIndex`, which takes its fetch, its environment and its careers read
// as arguments, so every verdict and every request is testable with no network. It never throws.

import { createSign } from "node:crypto";

import { careersApplyUrl, readOpenCareersCards } from "@/lib/recruitment/job-posts/website";
import type { OpenCareersCard } from "@/lib/recruitment/job-posts/website-cards";
import { plural } from "@/lib/format/plural";

export const SEARCH_CONSOLE_SCOPE = "https://www.googleapis.com/auth/webmasters.readonly";
export const SEARCH_CONSOLE_INSPECT_ENDPOINT = "https://searchconsole.googleapis.com/v1/urlInspection/index:inspect";
export const SEARCH_CONSOLE_DEFAULT_SITE_URL = "sc-domain:satopharma.com";
/**
 * The address the fallback key belongs to. It is the one to add in Search Console (Settings, Users and
 * permissions, Add user, Restricted) when GOOGLE_SEARCH_CONSOLE_KEY is not set.
 */
export const SEARCH_CONSOLE_FALLBACK_SERVICE_ACCOUNT = "phoenix-amapi@phoenix-hr-2026.iam.gserviceaccount.com";

const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const CAREERS_ORIGIN = "https://satopharma.com";
const CAREERS_HOST = "satopharma.com";
/** The same 30 s deadline every Google token exchange in Phoenix has. */
const TOKEN_TIMEOUT_MS = 30_000;
const INSPECT_TIMEOUT_MS = 15_000;
/**
 * Google allows 600 inspections a minute and 2,000 a day per property. Forty a week is far inside both,
 * and covers about nineteen open cards in two languages plus the two lists.
 */
export const SEARCH_CONSOLE_MAX_URLS = 40;
/** A few at a time: fast enough to finish inside the cron call, gentle enough never to near the per-minute quota. */
const INSPECT_CONCURRENCY = 4;

type ServiceAccountKey = { client_email: string; private_key: string };

export type SearchConsoleKeySource = "GOOGLE_SEARCH_CONSOLE_KEY" | "ANDROID_MANAGEMENT_KEY";

export type SearchConsoleKeyRead =
  | { kind: "missing" }
  | { kind: "unreadable"; source: SearchConsoleKeySource }
  | { kind: "key"; key: ServiceAccountKey; source: SearchConsoleKeySource };

/**
 * Which Google key the check signs with.
 *
 * GOOGLE_SEARCH_CONSOLE_KEY wins when set: a service-account JSON, raw or base64. When it is blank the
 * check borrows ANDROID_MANAGEMENT_KEY, the Managed Google Play key already in Railway (base64 JSON for
 * phoenix-amapi@phoenix-hr-2026.iam.gserviceaccount.com, see src/lib/devices/android-management-auth.ts).
 * Borrowing it is safe and enough because Search Console access is granted INSIDE Search Console, never
 * through Google Cloud IAM: the owner adds that address as a Restricted (read-only) user of the
 * property and nothing about its Cloud roles changes. A key of its own is not an option today: the
 * company's Google Cloud organisation blocks minting new service-account keys
 * (constraints/iam.disableServiceAccountKeyCreation), and lifting it is his security decision.
 *
 * A key that is set but cannot be read never falls through to the next one: the variable he set is the
 * one he meant, and a silent switch would hide the broken value.
 */
// The bag is a plain record rather than NodeJS.ProcessEnv so a test can hand it a literal.
export function readSearchConsoleKey(env: Record<string, string | undefined>): SearchConsoleKeyRead {
  const sources: SearchConsoleKeySource[] = ["GOOGLE_SEARCH_CONSOLE_KEY", "ANDROID_MANAGEMENT_KEY"];
  for (const source of sources) {
    const value = env[source]?.trim();
    if (!value) continue;
    try {
      const raw = value.startsWith("{") ? value : Buffer.from(value, "base64").toString("utf8");
      // A leading BOM survives several copy paths and makes JSON.parse fail on character 0.
      const parsed = JSON.parse(raw.replace(/^\uFEFF/, "")) as Partial<ServiceAccountKey>;
      if (typeof parsed.client_email !== "string" || typeof parsed.private_key !== "string") {
        return { kind: "unreadable", source };
      }
      return { key: { client_email: parsed.client_email, private_key: parsed.private_key }, kind: "key", source };
    } catch {
      return { kind: "unreadable", source };
    }
  }
  return { kind: "missing" };
}

function base64Url(value: Buffer | string): string {
  return Buffer.from(value).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * The JWT bearer flow, spelled here for this one read-only scope. The same flow lives in
 * android-management-auth.ts for its own scope; a token minted for one scope answers 403 on the other,
 * so neither is reused for the other.
 */
export async function mintSearchConsoleToken(
  key: ServiceAccountKey,
  fetchImpl: typeof fetch = fetch,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): Promise<string> {
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = base64Url(
    JSON.stringify({ aud: TOKEN_ENDPOINT, exp: nowSeconds + 3600, iat: nowSeconds, iss: key.client_email, scope: SEARCH_CONSOLE_SCOPE }),
  );
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${claims}`);
  const assertion = `${header}.${claims}.${base64Url(signer.sign(key.private_key))}`;

  const response = await fetchImpl(TOKEN_ENDPOINT, {
    body: new URLSearchParams({ assertion, grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer" }),
    headers: { "content-type": "application/x-www-form-urlencoded" },
    method: "POST",
    signal: AbortSignal.timeout(TOKEN_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Google refused the sign-in for Search Console (${response.status})`);
  const payload = (await response.json()) as { access_token?: string };
  if (!payload.access_token) throw new Error("Google's sign-in for Search Console returned no token");
  return payload.access_token;
}

/** The Arabic twin of an English apply page. */
export function careersApplyUrlArabic(slug: string): string {
  return `${CAREERS_ORIGIN}/ar/careers/apply?slug=${encodeURIComponent(slug)}`;
}

function isCareersSiteUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && parsed.hostname === CAREERS_HOST;
  } catch {
    return false;
  }
}

export type SearchConsolePage = { url: string; title: string | null };

/**
 * The pages to inspect: the two careers lists first, then each open card in English and Arabic. Only
 * satopharma.com addresses ever leave here, at most SEARCH_CONSOLE_MAX_URLS of them, each once.
 */
export function searchConsolePagesFor(cards: readonly OpenCareersCard[]): { pages: SearchConsolePage[]; total: number } {
  const all: SearchConsolePage[] = [
    { title: "Careers page (English)", url: `${CAREERS_ORIGIN}/en/careers` },
    { title: "Careers page (Arabic)", url: `${CAREERS_ORIGIN}/ar/careers` },
  ];
  for (const card of cards) {
    const slug = card.slug?.trim();
    if (!slug) continue;
    all.push({ title: `${card.title} (English)`, url: careersApplyUrl(slug) });
    all.push({ title: `${card.title} (Arabic)`, url: careersApplyUrlArabic(slug) });
  }
  const seen = new Set<string>();
  const unique = all.filter((page) => {
    if (!isCareersSiteUrl(page.url) || seen.has(page.url)) return false;
    seen.add(page.url);
    return true;
  });
  return { pages: unique.slice(0, SEARCH_CONSOLE_MAX_URLS), total: unique.length };
}

export type SearchConsoleRead =
  | { url: string; kind: "answered"; verdict: string | null; coverageState: string | null; lastCrawlTime: string | null }
  | { url: string; kind: "refused"; status: number; message: string | null }
  | { url: string; kind: "transient"; reason: string };

/** The URL Inspection request body. Exported so the test pins its exact shape. */
export function searchConsoleInspectBody(inspectionUrl: string, siteUrl: string): { inspectionUrl: string; siteUrl: string } {
  return { inspectionUrl, siteUrl };
}

/** One page's inspection. Never throws: a bad answer is a verdict input. */
export async function inspectSearchConsoleUrl(
  url: string,
  siteUrl: string,
  token: string,
  fetchImpl: typeof fetch = fetch,
): Promise<SearchConsoleRead> {
  let response: Response;
  try {
    response = await fetchImpl(SEARCH_CONSOLE_INSPECT_ENDPOINT, {
      body: JSON.stringify(searchConsoleInspectBody(url, siteUrl)),
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      method: "POST",
      signal: AbortSignal.timeout(INSPECT_TIMEOUT_MS),
    });
  } catch {
    return { kind: "transient", reason: "could not reach Google", url };
  }
  try {
    if (response.status === 429) return { kind: "transient", reason: "Google's quota is used up for now", url };
    if (response.status >= 400 && response.status < 500) {
      const body = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
      const message = typeof body?.error?.message === "string" ? body.error.message.slice(0, 200) : null;
      return { kind: "refused", message, status: response.status, url };
    }
    if (!response.ok) return { kind: "transient", reason: `Google answered ${response.status}`, url };
    const body = (await response.json().catch(() => null)) as {
      inspectionResult?: { indexStatusResult?: { coverageState?: string; lastCrawlTime?: string; verdict?: string } };
    } | null;
    const status = body?.inspectionResult?.indexStatusResult;
    if (!status) return { kind: "transient", reason: "Google's answer had no index status", url };
    return {
      coverageState: status.coverageState ?? null,
      kind: "answered",
      lastCrawlTime: status.lastCrawlTime ?? null,
      url,
      verdict: status.verdict ?? null,
    };
  } catch {
    return { kind: "transient", reason: "Google's answer could not be read", url };
  }
}

export type SearchConsoleNotIndexedPage = {
  url: string;
  title: string | null;
  coverageState: string | null;
  lastCrawlTime: string | null;
  /** What Google's reason means, in plain words. */
  plain: string;
};

export type SearchConsoleVerdict =
  | { state: "healthy"; outcome: "success"; detail: string; checked: number; skipped: number }
  | { state: "not_set_up"; outcome: "success"; detail: string }
  | { state: "not_authorised"; outcome: "fail"; detail: string; status: number; serviceAccount: string | null; siteUrl: string }
  | { state: "not_indexed"; outcome: "success"; detail: string; checked: number; skipped: number; pages: SearchConsoleNotIndexedPage[] }
  | { state: "could_not_check"; outcome: "fail"; detail: string; reason: string };

/** Google's coverage states, as a person who is not an engineer would say them. */
const PLAIN_COVERAGE: ReadonlyArray<[RegExp, string]> = [
  [/unknown to google/i, "Google has never seen this page."],
  [/discovered.*not indexed/i, "Google knows the address but has not visited it yet."],
  [/crawled.*not indexed/i, "Google visited the page and chose not to list it yet."],
  [/noindex/i, "The page itself tells Google not to list it (a noindex tag). The website needs fixing."],
  [/robots\.txt/i, "The website's robots.txt file blocks Google from this page. The website needs fixing."],
  [/soft 404/i, "Google thinks the page is empty or an error page."],
  [/not found|404/i, "Google got \"page not found\" when it visited."],
  [/server error|5xx/i, "The website answered Google with a server error."],
  [/redirect/i, "The address sends visitors on to another address, so Google lists that one instead."],
  [/alternate page|canonical/i, "Google treats it as a copy of another page and lists that one instead."],
  [/duplicate/i, "Google treats it as a copy of another page and lists that one instead."],
  [/unauthori[sz]ed|401|403|blocked due to access/i, "The website refused Google's visit."],
];

export function plainCoverageState(coverageState: string | null): string {
  const raw = coverageState?.trim();
  if (!raw) return "Google gave no reason.";
  for (const [pattern, plain] of PLAIN_COVERAGE) if (pattern.test(raw)) return plain;
  return `Google says: "${raw}".`;
}

export type SearchConsoleAssessInput =
  | { kind: "not_set_up" }
  | { kind: "key_unreadable"; source: SearchConsoleKeySource }
  | { kind: "careers_unreadable"; reason: string }
  | { kind: "token_failed"; reason: string; serviceAccount: string }
  | {
      kind: "inspected";
      siteUrl: string;
      serviceAccount: string;
      pages: readonly SearchConsolePage[];
      /** How many pages there were before the cap. */
      total: number;
      reads: readonly SearchConsoleRead[];
    };

/** Pure: what the run saw, as a verdict and a heartbeat detail. */
export function assessSearchConsoleIndex(input: SearchConsoleAssessInput): SearchConsoleVerdict {
  if (input.kind === "not_set_up") {
    return {
      detail: "Not set up: neither GOOGLE_SEARCH_CONSOLE_KEY nor ANDROID_MANAGEMENT_KEY is set, so nothing is checked.",
      outcome: "success",
      state: "not_set_up",
    };
  }
  if (input.kind === "key_unreadable") {
    const reason = `${input.source} is set but is not a readable service-account key.`;
    return { detail: reason, outcome: "fail", reason, state: "could_not_check" };
  }
  if (input.kind === "careers_unreadable") {
    const reason = `The careers list on satopharma.com could not be read: ${input.reason}.`;
    return { detail: reason, outcome: "fail", reason, state: "could_not_check" };
  }
  if (input.kind === "token_failed") {
    const reason = `Google refused to sign in ${input.serviceAccount}: ${input.reason}.`;
    return { detail: reason, outcome: "fail", reason, state: "could_not_check" };
  }

  const refusedAccess = input.reads.find(
    (read): read is Extract<SearchConsoleRead, { kind: "refused" }> => read.kind === "refused" && (read.status === 401 || read.status === 403),
  );
  if (refusedAccess) {
    return {
      detail:
        `Search Console refused ${input.serviceAccount} (${refusedAccess.status}) for ${input.siteUrl}. ` +
        `Add the service account as a user in Search Console (Settings, Users and permissions, Add user, Restricted).`,
      outcome: "fail",
      serviceAccount: input.serviceAccount,
      siteUrl: input.siteUrl,
      state: "not_authorised",
      status: refusedAccess.status,
    };
  }

  const refusedOther = input.reads.find((read): read is Extract<SearchConsoleRead, { kind: "refused" }> => read.kind === "refused");
  const answered = input.reads.filter((read): read is Extract<SearchConsoleRead, { kind: "answered" }> => read.kind === "answered");
  if (answered.length === 0) {
    const reason = refusedOther
      ? `Search Console refused the request (${refusedOther.status})${refusedOther.message ? `: ${refusedOther.message}` : ""}. Check that SEARCH_CONSOLE_SITE_URL (${input.siteUrl}) names the satopharma.com property.`
      : input.reads.length === 0
        ? "There was nothing to inspect."
        : `Google did not answer for any of the ${input.reads.length} pages.`;
    return { detail: reason, outcome: "fail", reason, state: "could_not_check" };
  }

  const titleOf = new Map(input.pages.map((page) => [page.url, page.title] as const));
  const notIndexed: SearchConsoleNotIndexedPage[] = answered
    .filter((read) => read.verdict !== "PASS")
    .map((read) => ({
      coverageState: read.coverageState,
      lastCrawlTime: read.lastCrawlTime,
      plain: plainCoverageState(read.coverageState),
      title: titleOf.get(read.url) ?? null,
      url: read.url,
    }));
  const skipped = input.reads.length - answered.length + Math.max(0, input.total - input.pages.length);
  const skippedNote = skipped > 0 ? ` ${skipped} ${plural(skipped, "page")} ${skipped === 1 ? "was" : "were"} not checked this week.` : "";

  if (notIndexed.length > 0) {
    return {
      checked: answered.length,
      detail: `${notIndexed.length} of ${answered.length} careers pages are not on Google: ${notIndexed.map((page) => page.url).join(", ")}.${skippedNote}`,
      outcome: "success",
      pages: notIndexed,
      skipped,
      state: "not_indexed",
    };
  }
  return {
    checked: answered.length,
    detail: `All ${answered.length} careers pages checked are on Google.${skippedNote}`,
    outcome: "success",
    skipped,
    state: "healthy",
  };
}

function cairoStamp(iso: string | null): string | null {
  const ms = iso ? Date.parse(iso) : Number.NaN;
  if (!Number.isFinite(ms)) return null;
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Cairo", year: "numeric" }).format(new Date(ms));
}

/** Pure: the notice a person reads. Empty for the verdicts that tell nobody. */
export function buildSearchConsoleMessage(verdict: SearchConsoleVerdict): string {
  if (verdict.state === "not_authorised") {
    const who = verdict.serviceAccount ?? SEARCH_CONSOLE_FALLBACK_SERVICE_ACCOUNT;
    return [
      "Phoenix cannot check whether the careers pages are on Google: Search Console has not let it in yet.",
      "",
      "To fix it, add the service account as a user in Search Console:",
      "1. Open https://search.google.com/search-console and choose the satopharma.com property.",
      "2. Settings, Users and permissions, Add user.",
      `3. Email: ${who}`,
      "4. Permission: Restricted. Press Add.",
      "",
      "The next weekly check then runs on its own.",
    ].join("\n");
  }
  if (verdict.state !== "not_indexed") return "";
  const lines = [
    verdict.pages.length === 1
      ? "One careers page on satopharma.com is not on Google, so people searching for the job will not find it."
      : `${verdict.pages.length} careers pages on satopharma.com are not on Google, so people searching for these jobs will not find them.`,
    "",
  ];
  for (const page of verdict.pages) {
    const crawled = cairoStamp(page.lastCrawlTime);
    lines.push(`• ${page.title ?? page.url}`, `  ${page.url}`, `  ${page.plain}${crawled ? ` Google last visited it on ${crawled}.` : ""}`);
  }
  lines.push(
    "",
    "A job put up in the last few days is often not listed yet. That is normal: Google usually catches up within one to two weeks.",
    "To ask Google to hurry, open Search Console, paste the address into the search bar at the top and press Request indexing.",
  );
  if (verdict.skipped > 0) lines.push("", `${verdict.skipped} ${plural(verdict.skipped, "page")} could not be checked this week and will be checked next week.`);
  return lines.join("\n");
}

/** The ISO week a Cairo moment falls in, e.g. "2026-W51". One notice per week per set of pages. */
export function cairoIsoWeekKey(nowMs: number): string {
  const cairoDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date(nowMs));
  const [year, month, day] = cairoDay.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  const weekday = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - weekday);
  const isoYear = date.getUTCFullYear();
  const week = Math.ceil(((date.getTime() - Date.UTC(isoYear, 0, 1)) / 86_400_000 + 1) / 7);
  return `${isoYear}-W${String(week).padStart(2, "0")}`;
}

async function inspectAll(
  pages: readonly SearchConsolePage[],
  siteUrl: string,
  token: string,
  fetchImpl: typeof fetch,
): Promise<SearchConsoleRead[]> {
  const reads = new Array<SearchConsoleRead>(pages.length);
  let next = 0;
  let refused = false;
  async function worker() {
    while (next < pages.length) {
      const index = next;
      next += 1;
      // One refusal of access answers for every page: stop spending the quota on the rest.
      if (refused) {
        reads[index] = { kind: "transient", reason: "not asked after Search Console refused access", url: pages[index].url };
        continue;
      }
      const read = await inspectSearchConsoleUrl(pages[index].url, siteUrl, token, fetchImpl);
      if (read.kind === "refused" && (read.status === 401 || read.status === 403)) refused = true;
      reads[index] = read;
    }
  }
  await Promise.all(Array.from({ length: Math.min(INSPECT_CONCURRENCY, pages.length) }, () => worker()));
  return reads;
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export type SearchConsoleCheckDeps = {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  readCards?: () => Promise<OpenCareersCard[]>;
};

/** The whole weekly read. Never throws: every failure becomes a verdict. */
export async function checkSearchConsoleIndex(deps: SearchConsoleCheckDeps = {}): Promise<SearchConsoleVerdict> {
  const env = deps.env ?? process.env;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const readCards = deps.readCards ?? readOpenCareersCards;
  try {
    const keyRead = readSearchConsoleKey(env);
    if (keyRead.kind === "missing") return assessSearchConsoleIndex({ kind: "not_set_up" });
    if (keyRead.kind === "unreadable") return assessSearchConsoleIndex({ kind: "key_unreadable", source: keyRead.source });

    let cards: OpenCareersCard[];
    try {
      cards = await readCards();
    } catch (error) {
      return assessSearchConsoleIndex({ kind: "careers_unreadable", reason: describe(error) });
    }

    const serviceAccount = keyRead.key.client_email;
    let token: string;
    try {
      token = await mintSearchConsoleToken(keyRead.key, fetchImpl);
    } catch (error) {
      return assessSearchConsoleIndex({ kind: "token_failed", reason: describe(error), serviceAccount });
    }

    const siteUrl = env["SEARCH_CONSOLE_SITE_URL"]?.trim() || SEARCH_CONSOLE_DEFAULT_SITE_URL;
    const { pages, total } = searchConsolePagesFor(cards);
    const reads = await inspectAll(pages, siteUrl, token, fetchImpl);
    return assessSearchConsoleIndex({ kind: "inspected", pages, reads, serviceAccount, siteUrl, total });
  } catch (error) {
    const reason = `The check stopped unexpectedly: ${describe(error)}.`;
    return { detail: reason, outcome: "fail", reason, state: "could_not_check" };
  }
}
