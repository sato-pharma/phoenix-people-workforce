// Satoslim — where the shop's visitors leave before ordering (owner, 23 Dec 2026). No network: Google is a stand-in here.

import assert from "node:assert/strict";
import { createVerify, generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";

import { _resetSharedReadCache } from "../src/lib/cache/shared-read.ts";
import { mintServiceAccountToken, parseServiceAccountKey } from "../src/lib/google/service-account-token.ts";
import { ANALYTICS_ENDPOINT, ANALYTICS_SCOPE, readSatoslimVisitorSteps } from "../src/lib/satoslim-orders/visitor-steps.ts";
import {
  biggestLeak,
  parseVisitorSteps,
  shareLabel,
  VISITOR_CHECK_SOURCE,
  VISITOR_STEPS_SINCE,
  visitorSourceName,
  visitorStepsRequest,
  visitorStepsView,
  visitorWindow,
  type StepCounts,
  type VisitorStepsRead,
} from "../src/lib/satoslim-orders/visitor-steps-shape.ts";

const NOW = new Date("2026-12-30T10:00:00.000Z");
// Made at run time so no key-shaped text sits in the repository.
const PAIR = generateKeyPairSync("rsa", { modulusLength: 2048 });
const ROBOT = { client_email: "robot@example.test", private_key: String(PAIR.privateKey.export({ type: "pkcs8", format: "pem" })) };
const KEY = JSON.stringify(ROBOT);
const env = { ANDROID_MANAGEMENT_KEY: Buffer.from(KEY).toString("base64") };

const row = (names: string[], value: string) => ({ dimensionValues: names.map((name) => ({ value: name })), metricValues: [{ value }] });
const report = (rows: unknown[]) => ({ metricHeaders: [{ name: "totalUsers" }], rows });
const ANSWER = {
  reports: [
    report([row(["page_view"], "1000"), row(["view_item"], "900"), row(["begin_checkout"], "90"), row(["purchase"], "30")]),
    report([
      row(["20261224", "page_view"], "600"),
      row(["20261225", "page_view"], "500"),
      row(["20261225", "view_item"], "450"),
      row(["20261225", "purchase"], "12"),
    ]),
    report([
      row(["tiktok", "page_view"], "300"),
      row(["fb", "page_view"], "400"),
      row(["l.facebook.com", "page_view"], "50"),
      row(["fb", "purchase"], "20"),
      row(["ig", "page_view"], "200"),
      row(["(not set)", "page_view"], "10"),
      row(["(direct)", "page_view"], "5"),
    ]),
  ],
};
const viewOf = (read: VisitorStepsRead | null, extra: Partial<Parameters<typeof visitorStepsView>[0]> = {}) =>
  visitorStepsView({ read, from: "2026-12-24", to: "2026-12-25", orderDays: [{ day: "2026-12-24", orders: 20 }, { day: "2026-12-25", orders: 16 }], now: NOW, ...extra });
const words = (view: ReturnType<typeof visitorStepsView>) => view.notices.map((notice) => notice.text).join(" ");

function noDayBeforeTheCountingIsAskedFor() {
  assert.equal(VISITOR_STEPS_SINCE, "2026-12-23");
  assert.equal(visitorWindow("2026-12-01", "2026-12-22"), null);
  assert.deepEqual(visitorWindow("2026-12-01", "2026-12-25"), { from: "2026-12-23", to: "2026-12-25", by: "day" });
  assert.equal(visitorWindow("2026-12-24", "2027-01-23")?.by, "day", "31 days are still listed by day");
  assert.equal(visitorWindow("2026-12-24", "2027-01-24")?.by, "month");
}

function theRequestAsksForThePeriodByItself() {
  const { requests } = visitorStepsRequest({ from: "2026-12-24", to: "2026-12-25", by: "day" });
  assert.deepEqual(requests.map((one) => one.dimensions.map((dimension) => dimension.name)), [["eventName"], ["date", "eventName"], ["sessionSource", "eventName"]], "🔴 the period is its own report, never the days added up");
  for (const one of requests) {
    assert.deepEqual(one.metrics, [{ name: "totalUsers" }]);
    assert.ok(JSON.stringify(one.dimensionFilter.andGroup.expressions[1]).includes(`"value":"${VISITOR_CHECK_SOURCE}"`), "check visits are left out of every report");
    assert.ok("notExpression" in one.dimensionFilter.andGroup.expressions[1]);
  }
  assert.equal(visitorStepsRequest({ from: "2026-12-24", to: "2027-02-25", by: "month" }).requests[1].dimensions[0].name, "yearMonth");
}

function theAnswerIsReadStrictly() {
  const steps = parseVisitorSteps(ANSWER);
  assert.deepEqual(steps.total, [1000, 900, 90, 30]);
  assert.deepEqual(steps.spans, [{ span: "2026-12-25", counts: [500, 450, 0, 12] }, { span: "2026-12-24", counts: [600, 0, 0, 0] }], "newest first");
  assert.deepEqual(steps.sources.map((source) => [source.source, source.counts[0]]), [["Facebook", 450], ["TikTok", 300], ["Instagram", 200], ["Not known yet", 10], ["Direct", 5]]);
  assert.equal(visitorSourceName("some.blog"), "Other");
  for (const broken of [null, {}, { reports: ANSWER.reports.slice(1) }, { reports: [{}, {}, {}] }, { reports: [report([row(["page_view"], "a few")]), report([]), report([])] }, { reports: [report([row(["scroll"], "5")]), report([]), report([])] }, { reports: [report([]), report([row(["20261399", "page_view"], "5")]), report([])] }]) {
    assert.throws(() => parseVisitorSteps(broken), "🔴 an answer Phoenix does not fully know is refused, never a smaller number");
  }
}

function theDashboardSaysWhereTheyLeave() {
  const view = viewOf({ state: "read", steps: parseVisitorSteps(ANSWER) });
  assert.deepEqual(view.cards.map((card) => card.value), ["1,000", "900", "90", "30"]);
  assert.equal(view.cards[2].description, "9% of the visitors");
  assert.equal(view.cards[3].description, "3% of the visitors. The store holds 36 live orders for these days");
  assert.equal(view.verdict, "Most leave after they saw the product: 810 of 900 (90%) never started the order form.");
  assert.deepEqual(view.sources[0], ["Facebook", "450", "None", "None", "20", "4.4"]);
  assert.deepEqual(view.spans.rows[1], ["24 Dec 2026", "600", "None", "None", "None", "None"]);
  assert.deepEqual(view.notices, [], "finished days with Google and the store in step need no note");
  assert.equal(shareLabel(4, 1000), "0.4%");
  assert.equal(biggestLeak([10, 12, 12, 12] as StepCounts), null, "a step above the one before it loses nobody");
  assert.match(words(viewOf({ state: "read", steps: { ...parseVisitorSteps(ANSWER), total: [1000, 900, 90, 0] } })), /told of none of the store's 36 live orders/, "🔴 a silent last step is said, never read as nobody buying");
  assert.match(words(viewOf({ state: "read", steps: parseVisitorSteps(ANSWER) }, { from: "2026-12-01", to: "2026-12-30" })), /begin on 23 Dec 2026.*still growing/);
}

function nothingUnreadIsAZero() {
  const empty = parseVisitorSteps({ reports: [report([]), report([]), report([])] });
  const states: Array<[ReturnType<typeof visitorStepsView>, RegExp]> = [
    [viewOf(null, { from: "2026-12-01", to: "2026-12-20" }), /counted since 23 Dec 2026/],
    [viewOf({ state: "not_connected" }), /Not connected.*unread, not zero/],
    [viewOf({ state: "failed", reason: "Google answered 500" }), /Google answered 500\. They are unread, not zero/],
    [viewOf({ state: "read", steps: empty }), /no figures ready for these days yet/],
  ];
  for (const [view, expected] of states) {
    assert.match(words(view), expected);
    assert.deepEqual([view.cards, view.sources, view.spans.rows, view.verdict], [[], [], [], null], "🔴 no figure is drawn beside it");
  }
}

async function theReadIsReadOnlyAndNeverThrows() {
  const now = () => NOW.getTime();
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const google = (status: number, body: unknown) =>
    (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} });
      return String(url).includes("oauth2") ? Response.json({ access_token: "made-up" }) : Response.json(body, { status });
    }) as typeof fetch;
  const ask = (fetchImpl: typeof fetch, from = "2026-12-01") => readSatoslimVisitorSteps(from, "2026-12-25", { env, fetchImpl, now });

  _resetSharedReadCache();
  assert.equal(await readSatoslimVisitorSteps("2026-12-01", "2026-12-20", { env, fetchImpl: google(200, ANSWER), now }), null);
  assert.deepEqual(await readSatoslimVisitorSteps("2026-12-24", "2026-12-25", { env: {}, fetchImpl: google(200, ANSWER), now }), { state: "not_connected" });
  assert.equal(calls.length, 0, "Google is not asked for days it cannot hold, nor without a key");

  const first = await ask(google(200, ANSWER));
  assert.equal(first?.state, "read");
  const claims = JSON.parse(Buffer.from(String(new URLSearchParams(String(calls[0].init.body)).get("assertion")).split(".")[1], "base64url").toString());
  assert.equal(claims.scope, ANALYTICS_SCOPE);
  assert.ok(ANALYTICS_SCOPE.endsWith("analytics.readonly"), "🔒 Phoenix can only read");
  assert.equal(calls[1].url, ANALYTICS_ENDPOINT);
  assert.ok(ANALYTICS_ENDPOINT.endsWith("/properties/571376733:batchRunReports"));
  assert.ok(String(calls[1].init.body).includes('"startDate":"2026-12-23"'), "the period is cut to the first counted day");
  await ask(google(200, ANSWER));
  assert.equal(calls.length, 2, "the same period within a minute is answered from memory");

  for (const [status, body, reason] of [[403, {}, /no longer lets Phoenix in/], [429, {}, /free limit/], [500, {}, /answered 500/], [200, { reports: [] }, /did not answer properly/]] as const) {
    _resetSharedReadCache();
    const read = await ask(google(status, body));
    assert.ok(read?.state === "failed" && reason.test(read.reason), `${status} is said, never thrown`);
  }
  _resetSharedReadCache();
  const broken = await readSatoslimVisitorSteps("2026-12-24", "2026-12-25", { env: { ANDROID_MANAGEMENT_KEY: "not a key" }, fetchImpl: google(200, ANSWER), now });
  assert.ok(broken?.state === "failed" && /cannot be read/.test(broken.reason) && !broken.reason.includes("not a key"));
  _resetSharedReadCache();
}

async function theGoogleSignInIsSignedForOneScopeAndLeaksNothing() {
  const base64 = (text: string) => Buffer.from(text).toString("base64");
  for (const text of [KEY, `  ${KEY}\n`, base64(KEY), base64(`\uFEFF${KEY}`)]) assert.deepEqual(parseServiceAccountKey(text), ROBOT);
  for (const text of ["", "not a key", "{", JSON.stringify({ client_email: ROBOT.client_email }), JSON.stringify({ ...ROBOT, private_key: 5 }), "null"]) {
    assert.equal(parseServiceAccountKey(text), null, "a key that cannot be read is null, never an error that could carry it");
  }

  const asked: Array<{ url: string; body: URLSearchParams }> = [];
  const mint = (answer: () => Response) =>
    mintServiceAccountToken({
      key: ROBOT,
      scope: "scope-one",
      nowMs: NOW.getTime(),
      timeoutMs: 1_000,
      fetchImpl: (async (url: string | URL | Request, init?: RequestInit) => {
        asked.push({ url: String(url), body: new URLSearchParams(String(init?.body)) });
        return answer();
      }) as typeof fetch,
    });
  assert.equal(await mint(() => Response.json({ access_token: "made-up" })), "made-up");
  assert.equal(asked[0].url, "https://oauth2.googleapis.com/token");
  assert.equal(asked[0].body.get("grant_type"), "urn:ietf:params:oauth:grant-type:jwt-bearer");
  const [header, claims, signature] = String(asked[0].body.get("assertion")).split(".");
  const seconds = NOW.getTime() / 1000;
  assert.deepEqual(JSON.parse(Buffer.from(claims, "base64url").toString()), { aud: asked[0].url, exp: seconds + 3600, iat: seconds, iss: ROBOT.client_email, scope: "scope-one" });
  assert.ok(createVerify("RSA-SHA256").update(`${header}.${claims}`).verify(PAIR.publicKey, Buffer.from(signature, "base64url")), "Google can check the signature with the public half");

  await assert.rejects(mint(() => Response.json({ error: "invalid_grant" }, { status: 400 })), { message: "Google refused the sign-in (400)" });
  await assert.rejects(mint(() => Response.json({})), /returned no token/, "an answer without a token is never used as one");
}

function theWiringHolds() {
  const dashboard = readFileSync(new URL("../src/components/admin/satoslim/satoslim-dashboard.tsx", import.meta.url), "utf8").replace(/\s+/g, " ");
  assert.ok(dashboard.includes("</AdminTableShell> } > <SatoslimVisitorSteps from={from} to={to} orderDays={read.ok ? read.summary.days : null} /> </Suspense>"), "drawn after the page, so Google never holds it");
}

export async function runSatoslimVisitorStepsTests() {
  noDayBeforeTheCountingIsAskedFor();
  theRequestAsksForThePeriodByItself();
  theAnswerIsReadStrictly();
  theDashboardSaysWhereTheyLeave();
  nothingUnreadIsAZero();
  await theReadIsReadOnlyAndNeverThrows();
  await theGoogleSignInIsSignedForOneScopeAndLeaksNothing();
  theWiringHolds();
}
