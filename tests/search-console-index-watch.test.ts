import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";

import { INTEGRATIONS, integrationConfiguration } from "../src/lib/integrations/registry.ts";
import { operatorWatchBlocksTelegramFallback } from "../src/lib/notifications/operator-watch-channel-guard.ts";
import { findJobSchedule } from "../src/lib/observability/job-schedule.ts";
import {
  SEARCH_CONSOLE_DEFAULT_SITE_URL,
  SEARCH_CONSOLE_FALLBACK_SERVICE_ACCOUNT,
  SEARCH_CONSOLE_INSPECT_ENDPOINT,
  SEARCH_CONSOLE_MAX_URLS,
  SEARCH_CONSOLE_SCOPE,
  assessSearchConsoleIndex,
  buildSearchConsoleMessage,
  cairoIsoWeekKey,
  checkSearchConsoleIndex,
  inspectSearchConsoleUrl,
  plainCoverageState,
  readSearchConsoleKey,
  searchConsoleInspectBody,
  searchConsolePagesFor,
  type SearchConsolePage,
  type SearchConsoleRead,
} from "../src/lib/observability/search-console-index-watch.ts";
import { findAccessRegistryEntry } from "../src/lib/security/access-registry.ts";
import { JOBS } from "../scripts/cronjob-sync.mjs";
import { stripComments } from "./support/comment-strip.ts";

// Imports the pure watch only. Every Google and website call goes to a fake fetch handed in as an
// argument, so this suite reaches no network and sends no notice.

const TOKEN_URL = "https://oauth2.googleapis.com/token";

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const PEM = privateKey.export({ format: "pem", type: "pkcs8" }).toString();
const OWN_KEY = { client_email: "search-console@example.iam.gserviceaccount.com", private_key: PEM };
const BORROWED_KEY = { client_email: SEARCH_CONSOLE_FALLBACK_SERVICE_ACCOUNT, private_key: PEM };
const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64");

const CARDS = [
  { id: "1", location: "Cairo", slug: "medical-rep-cairo", title: "Medical Representative" },
  { id: "2", location: "Alexandria", slug: "district-manager-alex", title: "District Manager" },
];

type Call = { url: string; init?: RequestInit };

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { headers: { "content-type": "application/json" }, status });
}

/** A fake fetch: the token endpoint signs anyone in; each inspected page answers through `answer`. */
function fakeGoogle(answer: (inspectionUrl: string) => Response | Promise<Response>, tokenStatus = 200) {
  const calls: Call[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ init, url });
    if (url === TOKEN_URL) return tokenStatus === 200 ? json(200, { access_token: "tok-123" }) : json(tokenStatus, { error: "invalid_grant" });
    if (url === SEARCH_CONSOLE_INSPECT_ENDPOINT) {
      const body = JSON.parse(String(init?.body)) as { inspectionUrl: string };
      return answer(body.inspectionUrl);
    }
    throw new Error(`unexpected call to ${url}`);
  }) as typeof fetch;
  return { calls, fetchImpl };
}

function indexed(): Response {
  return json(200, {
    inspectionResult: { indexStatusResult: { coverageState: "Submitted and indexed", lastCrawlTime: "2026-12-10T08:00:00Z", verdict: "PASS" } },
  });
}

function pagesOf(count: number): SearchConsolePage[] {
  return Array.from({ length: count }, (_, index) => ({ title: `Page ${index}`, url: `https://satopharma.com/en/careers/apply?slug=p${index}` }));
}

export async function runSearchConsoleIndexWatchTests() {
  // ---------------------------------------------------------------------------
  // 1. The key: his own first, the borrowed Managed Google Play key second, never a silent fall-through.
  // ---------------------------------------------------------------------------
  assert.deepEqual(readSearchConsoleKey({}), { kind: "missing" }, "no key at all is not set up");
  assert.deepEqual(readSearchConsoleKey({ ANDROID_MANAGEMENT_KEY: "  ", GOOGLE_SEARCH_CONSOLE_KEY: "" }), { kind: "missing" }, "blank values are not keys");
  const both = readSearchConsoleKey({ ANDROID_MANAGEMENT_KEY: b64(BORROWED_KEY), GOOGLE_SEARCH_CONSOLE_KEY: b64(OWN_KEY) });
  assert.equal(both.kind === "key" && both.source, "GOOGLE_SEARCH_CONSOLE_KEY", "a key of its own wins over the borrowed one");
  assert.equal(both.kind === "key" && both.key.client_email, OWN_KEY.client_email);
  const fallback = readSearchConsoleKey({ ANDROID_MANAGEMENT_KEY: b64(BORROWED_KEY), GOOGLE_SEARCH_CONSOLE_KEY: "   " });
  assert.equal(fallback.kind === "key" && fallback.source, "ANDROID_MANAGEMENT_KEY", "with its own key blank it borrows the Managed Google Play key");
  assert.equal(fallback.kind === "key" && fallback.key.client_email, SEARCH_CONSOLE_FALLBACK_SERVICE_ACCOUNT);
  const raw = readSearchConsoleKey({ GOOGLE_SEARCH_CONSOLE_KEY: JSON.stringify(OWN_KEY) });
  assert.equal(raw.kind, "key", "raw JSON is read as well as base64");
  const bom = readSearchConsoleKey({ GOOGLE_SEARCH_CONSOLE_KEY: Buffer.from(`\uFEFF${JSON.stringify(OWN_KEY)}`).toString("base64") });
  assert.equal(bom.kind, "key", "a leading byte-order mark does not break the key");
  assert.deepEqual(
    readSearchConsoleKey({ ANDROID_MANAGEMENT_KEY: b64(BORROWED_KEY), GOOGLE_SEARCH_CONSOLE_KEY: "not-a-key" }),
    { kind: "unreadable", source: "GOOGLE_SEARCH_CONSOLE_KEY" },
    "a broken key he set is reported, never silently swapped for the borrowed one",
  );
  assert.deepEqual(
    readSearchConsoleKey({ GOOGLE_SEARCH_CONSOLE_KEY: b64({ client_email: "x@y" }) }),
    { kind: "unreadable", source: "GOOGLE_SEARCH_CONSOLE_KEY" },
    "JSON without a private key is not a key",
  );

  // ---------------------------------------------------------------------------
  // 2. The pages: satopharma.com only, both languages, each once, at most 40.
  // ---------------------------------------------------------------------------
  const planned = searchConsolePagesFor(CARDS);
  assert.deepEqual(
    planned.pages.map((page) => page.url),
    [
      "https://satopharma.com/en/careers",
      "https://satopharma.com/ar/careers",
      "https://satopharma.com/en/careers/apply?slug=medical-rep-cairo",
      "https://satopharma.com/ar/careers/apply?slug=medical-rep-cairo",
      "https://satopharma.com/en/careers/apply?slug=district-manager-alex",
      "https://satopharma.com/ar/careers/apply?slug=district-manager-alex",
    ],
    "the two lists, then each card in English and Arabic",
  );
  const odd = searchConsolePagesFor([
    ...CARDS,
    { id: "3", location: null, slug: "medical-rep-cairo", title: "Duplicate" },
    { id: "4", location: null, slug: "  ", title: "No slug" },
    { id: "5", location: null, slug: "a b/../?x=https://evil.example", title: "Hostile" },
  ]);
  for (const page of odd.pages) {
    assert.equal(new URL(page.url).hostname, "satopharma.com", `${page.url}: no address outside satopharma.com is ever inspected`);
    assert.equal(new URL(page.url).protocol, "https:");
  }
  assert.equal(new Set(odd.pages.map((page) => page.url)).size, odd.pages.length, "each page is inspected once");
  assert.ok(odd.pages.some((page) => page.url.includes("slug=a%20b%2F..%2F%3Fx%3Dhttps%3A%2F%2Fevil.example")), "a hostile slug is encoded into the query, never into the host");
  const many = searchConsolePagesFor(Array.from({ length: 30 }, (_, index) => ({ id: String(index), location: null, slug: `job-${index}`, title: `Job ${index}` })));
  assert.equal(many.pages.length, SEARCH_CONSOLE_MAX_URLS, "capped at 40 a week, far inside Google's 2,000 a day");
  assert.equal(many.total, 62, "the cap is reported, not hidden");

  // ---------------------------------------------------------------------------
  // 3. The request: the exact body Google documents, POSTed with the bearer token.
  // ---------------------------------------------------------------------------
  assert.deepEqual(searchConsoleInspectBody("https://satopharma.com/en/careers", SEARCH_CONSOLE_DEFAULT_SITE_URL), {
    inspectionUrl: "https://satopharma.com/en/careers",
    siteUrl: "sc-domain:satopharma.com",
  });
  assert.equal(SEARCH_CONSOLE_DEFAULT_SITE_URL, "sc-domain:satopharma.com");
  {
    const google = fakeGoogle(() => indexed());
    const read = await inspectSearchConsoleUrl("https://satopharma.com/en/careers", "sc-domain:satopharma.com", "tok-1", google.fetchImpl);
    assert.deepEqual(read, {
      coverageState: "Submitted and indexed",
      kind: "answered",
      lastCrawlTime: "2026-12-10T08:00:00Z",
      url: "https://satopharma.com/en/careers",
      verdict: "PASS",
    });
    const call = google.calls[0];
    assert.equal(call.url, "https://searchconsole.googleapis.com/v1/urlInspection/index:inspect");
    assert.equal(call.init?.method, "POST");
    assert.deepEqual(JSON.parse(String(call.init?.body)), { inspectionUrl: "https://satopharma.com/en/careers", siteUrl: "sc-domain:satopharma.com" });
    const headers = call.init?.headers as Record<string, string>;
    assert.equal(headers.Authorization, "Bearer tok-1");
    assert.equal(headers["Content-Type"], "application/json");
    assert.ok(call.init?.signal, "every inspection carries a deadline");
  }

  // The token exchange signs for the read-only Search Console scope and nothing else.
  {
    const google = fakeGoogle(() => indexed());
    await checkSearchConsoleIndex({ env: { GOOGLE_SEARCH_CONSOLE_KEY: b64(OWN_KEY) }, fetchImpl: google.fetchImpl, readCards: async () => CARDS });
    const tokenCall = google.calls.find((call) => call.url === TOKEN_URL);
    assert.ok(tokenCall, "a token was minted");
    const params = new URLSearchParams(String(tokenCall.init?.body));
    assert.equal(params.get("grant_type"), "urn:ietf:params:oauth:grant-type:jwt-bearer");
    const claims = JSON.parse(Buffer.from(String(params.get("assertion")).split(".")[1], "base64url").toString("utf8")) as Record<string, unknown>;
    assert.equal(claims.scope, SEARCH_CONSOLE_SCOPE);
    assert.equal(claims.scope, "https://www.googleapis.com/auth/webmasters.readonly", "read-only: the watch can change nothing in Search Console");
    assert.equal(claims.iss, OWN_KEY.client_email);
    assert.ok(tokenCall.init?.signal, "the token exchange carries a deadline");
    const inspected = google.calls.filter((call) => call.url === SEARCH_CONSOLE_INSPECT_ENDPOINT).map((call) => JSON.parse(String(call.init?.body)) as { inspectionUrl: string; siteUrl: string });
    assert.equal(inspected.length, 6);
    for (const body of inspected) {
      assert.equal(new URL(body.inspectionUrl).hostname, "satopharma.com", "only satopharma.com pages are sent to Google");
      assert.equal(body.siteUrl, "sc-domain:satopharma.com");
    }
    for (const call of google.calls) {
      assert.ok([TOKEN_URL, SEARCH_CONSOLE_INSPECT_ENDPOINT].includes(call.url), `${call.url}: the watch calls Google's two addresses and nothing else`);
    }
  }
  {
    const google = fakeGoogle(() => indexed());
    await checkSearchConsoleIndex({
      env: { GOOGLE_SEARCH_CONSOLE_KEY: b64(OWN_KEY), SEARCH_CONSOLE_SITE_URL: "https://satopharma.com/" },
      fetchImpl: google.fetchImpl,
      readCards: async () => [],
    });
    const body = JSON.parse(String(google.calls.find((call) => call.url === SEARCH_CONSOLE_INSPECT_ENDPOINT)?.init?.body)) as { siteUrl: string };
    assert.equal(body.siteUrl, "https://satopharma.com/", "SEARCH_CONSOLE_SITE_URL overrides the domain property");
  }

  // ---------------------------------------------------------------------------
  // 4. The verdicts.
  // ---------------------------------------------------------------------------
  {
    const google = fakeGoogle(() => indexed());
    const verdict = await checkSearchConsoleIndex({ env: { ANDROID_MANAGEMENT_KEY: b64(BORROWED_KEY) }, fetchImpl: google.fetchImpl, readCards: async () => CARDS });
    assert.equal(verdict.state, "healthy");
    assert.equal(verdict.outcome, "success");
    assert.equal(verdict.state === "healthy" && verdict.checked, 6);
    assert.equal(buildSearchConsoleMessage(verdict), "", "a healthy week tells nobody");
  }
  {
    let cardsRead = false;
    const google = fakeGoogle(() => indexed());
    const verdict = await checkSearchConsoleIndex({
      env: {},
      fetchImpl: google.fetchImpl,
      readCards: async () => {
        cardsRead = true;
        return CARDS;
      },
    });
    assert.equal(verdict.state, "not_set_up");
    assert.equal(verdict.outcome, "success", "no key is dormant, not a failure: the heartbeat stays green with the detail");
    assert.match(verdict.detail, /GOOGLE_SEARCH_CONSOLE_KEY/);
    assert.equal(google.calls.length, 0, "with no key nothing is called");
    assert.equal(cardsRead, false, "with no key the careers list is not even read");
    assert.equal(buildSearchConsoleMessage(verdict), "", "not set up tells nobody");
  }
  {
    // 403 on the first page: not authorised, and the quota is not spent on the rest.
    const google = fakeGoogle(() => json(403, { error: { code: 403, message: "You do not own this site, or the inspected URL is not part of this property." } }));
    const verdict = await checkSearchConsoleIndex({ env: { ANDROID_MANAGEMENT_KEY: b64(BORROWED_KEY) }, fetchImpl: google.fetchImpl, readCards: async () => CARDS });
    assert.equal(verdict.state, "not_authorised");
    assert.equal(verdict.outcome, "fail", "a refusal pings fail");
    assert.equal(verdict.state === "not_authorised" && verdict.serviceAccount, SEARCH_CONSOLE_FALLBACK_SERVICE_ACCOUNT);
    assert.match(verdict.detail, /Add the service account as a user in Search Console/);
    const message = buildSearchConsoleMessage(verdict);
    assert.match(message, /add the service account as a user in Search Console/i, "the 403 notice names the fix");
    assert.ok(message.includes("phoenix-amapi@phoenix-hr-2026.iam.gserviceaccount.com"), "the notice names the exact address to add");
    assert.match(message, /Restricted/, "read-only access is enough");
    assert.match(message, /search\.google\.com\/search-console/);
    const inspections = google.calls.filter((call) => call.url === SEARCH_CONSOLE_INSPECT_ENDPOINT).length;
    assert.ok(inspections <= 4, `after a refusal the remaining pages are not asked (${inspections} asked, at most one per worker)`);
  }
  {
    const google = fakeGoogle(() => json(401, {}));
    const verdict = await checkSearchConsoleIndex({ env: { GOOGLE_SEARCH_CONSOLE_KEY: b64(OWN_KEY) }, fetchImpl: google.fetchImpl, readCards: async () => CARDS });
    assert.equal(verdict.state, "not_authorised", "401 reads the same as 403");
    assert.ok(buildSearchConsoleMessage(verdict).includes(OWN_KEY.client_email), "the notice names the key actually in use");
  }
  {
    const google = fakeGoogle((url) => {
      if (url.includes("district-manager-alex") && url.includes("/ar/")) {
        return json(200, { inspectionResult: { indexStatusResult: { coverageState: "Discovered - currently not indexed", verdict: "NEUTRAL" } } });
      }
      if (url.endsWith("/ar/careers")) {
        return json(200, { inspectionResult: { indexStatusResult: { coverageState: "URL is unknown to Google", verdict: "NEUTRAL" } } });
      }
      return indexed();
    });
    const verdict = await checkSearchConsoleIndex({ env: { GOOGLE_SEARCH_CONSOLE_KEY: b64(OWN_KEY) }, fetchImpl: google.fetchImpl, readCards: async () => CARDS });
    assert.equal(verdict.state, "not_indexed");
    assert.equal(verdict.outcome, "success", "the watch saw clearly; its own notice carries the missing pages");
    if (verdict.state !== "not_indexed") throw new Error("unreachable");
    assert.deepEqual(verdict.pages.map((page) => page.url).sort(), [
      "https://satopharma.com/ar/careers",
      "https://satopharma.com/ar/careers/apply?slug=district-manager-alex",
    ]);
    const message = buildSearchConsoleMessage(verdict);
    assert.match(message, /2 careers pages on satopharma\.com are not on Google/);
    assert.ok(message.includes("District Manager (Arabic)"), "each page is named by its job title and language");
    assert.ok(message.includes("Google knows the address but has not visited it yet."), "the coverage state is said in plain words");
    assert.ok(message.includes("Google has never seen this page."));
    assert.match(message, /Request indexing/, "the notice says what he can do");
    assert.doesNotMatch(message, /NEUTRAL|verdict|coverageState/, "no API words reach him");
  }

  // Plain words for Google's reasons.
  assert.equal(plainCoverageState("Crawled - currently not indexed"), "Google visited the page and chose not to list it yet.");
  assert.match(plainCoverageState("Excluded by 'noindex' tag"), /noindex/);
  assert.match(plainCoverageState("Blocked by robots.txt"), /robots\.txt/);
  assert.equal(plainCoverageState("Soft 404"), "Google thinks the page is empty or an error page.");
  assert.match(plainCoverageState("Duplicate, Google chose different canonical than user"), /copy of another page/);
  assert.equal(plainCoverageState(null), "Google gave no reason.");
  assert.equal(plainCoverageState("Something new"), 'Google says: "Something new".', "an unknown state is quoted, never guessed at");

  // ---------------------------------------------------------------------------
  // 5. Every failure is a verdict, never a throw.
  // ---------------------------------------------------------------------------
  {
    const throwing = (async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    const verdict = await checkSearchConsoleIndex({ env: { GOOGLE_SEARCH_CONSOLE_KEY: b64(OWN_KEY) }, fetchImpl: throwing, readCards: async () => CARDS });
    assert.equal(verdict.state, "could_not_check", "a sign-in that cannot reach Google is a verdict");
    assert.equal(verdict.outcome, "fail");
  }
  {
    const google = fakeGoogle(() => indexed(), 400);
    const verdict = await checkSearchConsoleIndex({ env: { GOOGLE_SEARCH_CONSOLE_KEY: b64(OWN_KEY) }, fetchImpl: google.fetchImpl, readCards: async () => CARDS });
    assert.equal(verdict.state, "could_not_check");
    assert.match(verdict.detail, /refused to sign in/);
  }
  {
    const verdict = await checkSearchConsoleIndex({
      env: { GOOGLE_SEARCH_CONSOLE_KEY: b64(OWN_KEY) },
      fetchImpl: fakeGoogle(() => indexed()).fetchImpl,
      readCards: async () => {
        throw new Error("The careers list answered 502");
      },
    });
    assert.equal(verdict.state, "could_not_check", "an unreadable careers list is a verdict");
    assert.match(verdict.detail, /careers list.*502/);
  }
  {
    const verdict = await checkSearchConsoleIndex({
      env: { GOOGLE_SEARCH_CONSOLE_KEY: b64(OWN_KEY) },
      fetchImpl: fakeGoogle(() => {
        throw new TypeError("socket hang up");
      }).fetchImpl,
      readCards: async () => CARDS,
    });
    assert.equal(verdict.state, "could_not_check", "Google silent for every page is blind, never healthy");
    assert.equal(verdict.outcome, "fail");
  }
  {
    const verdict = await checkSearchConsoleIndex({
      env: { GOOGLE_SEARCH_CONSOLE_KEY: b64(OWN_KEY) },
      fetchImpl: fakeGoogle(() => new Response("<html>not json</html>", { status: 200 })).fetchImpl,
      readCards: async () => CARDS,
    });
    assert.equal(verdict.state, "could_not_check", "an unreadable answer is not a clean read");
  }
  {
    // Some pages answered, the rest timed out: judged on what answered, the rest named as unchecked.
    let n = 0;
    const verdict = await checkSearchConsoleIndex({
      env: { GOOGLE_SEARCH_CONSOLE_KEY: b64(OWN_KEY) },
      fetchImpl: fakeGoogle(() => {
        n += 1;
        return n % 2 === 0 ? json(503, {}) : indexed();
      }).fetchImpl,
      readCards: async () => CARDS,
    });
    assert.equal(verdict.state, "healthy");
    assert.equal(verdict.state === "healthy" && verdict.skipped, 3);
    assert.match(verdict.detail, /3 page\(s\) were not checked/);
  }
  {
    const read = await inspectSearchConsoleUrl("https://satopharma.com/en/careers", "sc-domain:satopharma.com", "t", fakeGoogle(() => json(429, {})).fetchImpl);
    assert.equal(read.kind, "transient", "a used-up quota passes on its own");
  }
  {
    const read = await inspectSearchConsoleUrl(
      "https://satopharma.com/en/careers",
      "sc-domain:satopharma.com",
      "t",
      fakeGoogle(() => json(400, { error: { message: "URL is not in property" } })).fetchImpl,
    );
    assert.deepEqual(read, { kind: "refused", message: "URL is not in property", status: 400, url: "https://satopharma.com/en/careers" });
    const verdict = assessSearchConsoleIndex({ kind: "inspected", pages: pagesOf(1), reads: [read], serviceAccount: "a@b", siteUrl: "sc-domain:satopharma.com", total: 1 });
    assert.equal(verdict.state, "could_not_check");
    assert.match(verdict.detail, /SEARCH_CONSOLE_SITE_URL/, "a wrong property is named as the likely cause");
  }
  {
    const reads: SearchConsoleRead[] = pagesOf(2).map((page) => ({ coverageState: null, kind: "answered", lastCrawlTime: null, url: page.url, verdict: "PASS" }));
    const capped = assessSearchConsoleIndex({ kind: "inspected", pages: pagesOf(2), reads, serviceAccount: "a@b", siteUrl: "sc-domain:satopharma.com", total: 5 });
    assert.equal(capped.state === "healthy" && capped.skipped, 3, "pages past the cap count as not checked");
  }

  // ---------------------------------------------------------------------------
  // 6. The week key: one notice per Cairo ISO week.
  // ---------------------------------------------------------------------------
  assert.equal(cairoIsoWeekKey(Date.parse("2026-12-20T07:41:00Z")), "2026-W51", "Sunday 20 Dec 2026 09:41 Cairo");
  assert.equal(cairoIsoWeekKey(Date.parse("2026-12-14T00:00:00Z")), "2026-W51", "the Monday that starts it");
  assert.equal(cairoIsoWeekKey(Date.parse("2026-12-20T22:30:00Z")), "2026-W52", "00:30 Monday in Cairo is already the next week, though UTC says Sunday");
  assert.equal(cairoIsoWeekKey(Date.parse("2027-01-03T08:00:00Z")), "2026-W53", "the ISO year, not the calendar year");

  // ---------------------------------------------------------------------------
  // 7. Wiring: the alert never emails, the route pings honestly, the job is declared everywhere.
  // ---------------------------------------------------------------------------
  const alert = stripComments(readFileSync("src/lib/observability/search-console-index-watch-alert.ts", "utf8"));
  assert.match(alert, /channels: \["in_app", "telegram", "push"\]/, "in-app, Telegram and push");
  assert.doesNotMatch(alert, /"email"/, "never email");
  assert.match(alert, /AUDIENCE_KEY = "weekly_system_health_digest"/);
  assert.match(alert, /cairoIsoWeekKey\(/, "keyed per Cairo ISO week");
  assert.match(alert, /\} catch \(error\) \{/, "the notice never throws into the route");
  assert.equal(operatorWatchBlocksTelegramFallback("search_console_not_indexed"), true, "a failed Telegram send never becomes an email");

  const route = stripComments(readFileSync("app/api/cron/search-console-index-watch/route.ts", "utf8"));
  assert.match(route, /assertCronAuthorized\(request, "cron\/search-console-index-watch"\)/);
  assert.match(route, /JOB_SLUG = "phoenix-search-console-index-watch"/);
  assert.match(route, /searchParams\.get\("dryRun"\) === "1"/);
  assert.ok(route.indexOf("if (dryRun) return") < route.indexOf("notifySearchConsoleIndex(verdict)"), "a dry run alerts nobody");
  assert.ok(route.indexOf("if (dryRun) return") < route.indexOf("pingDeadMansSwitch("), "a dry run pings nothing");
  assert.doesNotMatch(route, /withDeadMansSwitch/, "pinged directly, so a blind run is never reported as success");
  assert.match(route, /export async function POST/);

  const schedule = findJobSchedule("phoenix-search-console-index-watch");
  assert.ok(schedule && schedule.kind === "cron");
  assert.equal(schedule.kind === "cron" && schedule.schedule, "41 9 * * 0", "Sunday 09:41 Cairo");
  const job = (JOBS as Record<string, { path: string; schedule: Record<string, number[]> }>)["search-console-index-watch"];
  assert.ok(job, "cronjob-sync.mjs declares it, so the merge arms it through cron-autoarm.yml");
  assert.equal(job.path, "/api/cron/search-console-index-watch");
  assert.deepEqual(job.schedule, { hours: [9], mdays: [-1], minutes: [41], months: [-1], wdays: [0] }, "matches JOB_SCHEDULES exactly");
  assert.equal(findAccessRegistryEntry("/api/cron/search-console-index-watch", "GET")?.authMode, "cron-secret");
  assert.equal(findAccessRegistryEntry("/api/cron/search-console-index-watch", "POST")?.authMode, "cron-secret");

  const integration = INTEGRATIONS.find((entry) => entry.id === "google-search-console");
  assert.ok(integration, "the Integrations page lists Search Console");
  assert.deepEqual(integration.health, { kind: "heartbeat", slugs: ["phoenix-search-console-index-watch"] });
  assert.equal(integrationConfiguration(integration, { ANDROID_MANAGEMENT_KEY: "x" }).state, "configured", "the borrowed key alone counts as configured");
  assert.equal(integrationConfiguration(integration, { GOOGLE_SEARCH_CONSOLE_KEY: "x" }).state, "configured");
  assert.equal(integrationConfiguration(integration, {}).state, "not-configured");
}
