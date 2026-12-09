// Satoslim on Meta — "Meta account health" (owner, 7 Dec 2026). The hourly check reads, READ-ONLY, what Meta says
// about Satoslim's three ad accounts, the ads it rejected and the follower counts, and tells the Super Admin by
// Telegram only when something CHANGED. Every door is injected: no network, no database, no send.
//
// What is pinned here, each with its own assertion:
//   · the token travels in the Authorization header only, and every call is a GET;
//   · with no token the answer is "not connected": nothing read, nothing written, nothing thrown;
//   · a first reading is a baseline, a failed read is never a value, and only a CHANGE alerts;
//   · an alert Telegram did not take waits for the next run;
//   · the dashboard never shows an unread thing as a zero, "Active" or "no rejected ads".

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { canSeeSatoslimMetaHealth } from "../src/lib/satoslim-orders/access.ts";

import {
  metaReviewReasons,
  readSatoslimMetaReadings,
  runSatoslimMetaHealthCheck,
  scrubMetaToken,
  type MetaFetch,
  type SatoslimMetaHealthDeps,
} from "../src/lib/satoslim-orders/meta/health.ts";
import {
  applyMetaHealthReadings,
  mergePendingAlerts,
  META_HEALTH_PENDING_ALERT_CAP,
  META_HEALTH_STALE_MS,
  metaAccountIsRunning,
  metaAccountStatusLine,
  metaAccountStatusWords,
  metaAlertText,
  metaConnectionOf,
  metaDisableReasonWords,
  metaHealthAlertMessages,
  metaHealthView,
  parseMetaHealthAlerts,
  parseMetaHealthSnapshot,
  SATOSLIM_META_AD_ACCOUNTS,
  SATOSLIM_META_MAIN_WARNINGS_END_MS,
  SATOSLIM_META_PAGE_ID,
  SATOSLIM_META_TOKEN_ENV,
  type MetaAccountReading,
  type MetaHealthAlert,
  type MetaHealthReadings,
  type MetaHealthRow,
  type MetaReading,
  type MetaRejectedAd,
} from "../src/lib/satoslim-orders/meta/health-shape.ts";

// Built at run time so no token-shaped text sits in the repository.
const TOKEN = ["EAA", "phoenixtesttoken".repeat(3)].join("");
const [IN_USE, MAIN, SPARE] = SATOSLIM_META_AD_ACCOUNTS.map((account) => account.id);
const T1 = "2026-12-07T19:57:00.000Z"; // 21:57 Cairo
const T2 = "2026-12-07T20:57:00.000Z";
const T3 = "2026-12-07T21:57:00.000Z";

const ok = <T>(value: T): MetaReading<T> => ({ ok: true, value });
const failed = (reason: string, refused = false): { ok: false; reason: string; refused: boolean } => ({ ok: false, reason, refused });

const AD: MetaRejectedAd = {
  campaign: "December offers",
  id: "900",
  name: "Three boxes offer",
  reasons: ["Health claims: Ads must not promise a result"],
  updatedAt: "2026-12-07T10:00:00+0000",
};

function account(id: string, status: number, reason = 0, ads: MetaRejectedAd[] = []): MetaAccountReading {
  return { ads: ok({ ads, more: false }), id, status: ok({ disableReasonCode: reason, name: null, statusCode: status }) };
}

/**
 * What Meta answered on a quiet hour while the main account was restricted (24 Nov to 9 Dec 2026): "Satoslim new"
 * running, the main account disabled with one old rejected ad. The change rules are tested on it: a disabled account
 * that was already there is the baseline case.
 */
function quiet(): MetaHealthReadings {
  return {
    accounts: [account(IN_USE, 1), account(MAIN, 2, 1, [AD]), account(SPARE, 1)],
    instagram: ok({ followers: 3400, name: "satoslim.eg" }),
    page: ok({ followers: 12000, name: "Satoslim" }),
  };
}

/** A quiet hour since Meta restored the main account (9 Dec 2026): it runs again, its one old rejected ad still held. */
function restored(): MetaHealthReadings {
  const readings = quiet();
  readings.accounts[1] = account(MAIN, 1, 0, [AD]);
  return readings;
}

/** The dated note about the main account's three warnings, word for word as the dashboard says it. */
const WARNINGS_NOTE = {
  text:
    "Satoslim, the main account, is near restriction on Meta: the three warnings Meta gave it in November 2026 end on 20, 21 and 22 Feb 2027, " +
    "and Meta's support cannot remove them earlier. Until the last one ends, one more warning may restrict the account again. " +
    "Phoenix cannot read warnings from Meta: this note is from Meta's own page on 9 Dec 2026.",
  tone: "warning",
} as const;

function everyReading(reading: { ok: false; reason: string; refused: boolean }): MetaHealthReadings {
  return {
    accounts: SATOSLIM_META_AD_ACCOUNTS.map((entry) => ({ ads: reading, id: entry.id, status: reading })),
    instagram: reading,
    page: reading,
  };
}

const EMPTY_ROW: MetaHealthRow = {
  connection: "never",
  connectionDetail: null,
  lastAlertAt: null,
  lastChangeAt: null,
  lastReadAt: null,
  lastRunAt: null,
  pendingAlerts: [],
  snapshot: null,
};

// ── Meta's own words ─────────────────────────────────────────────────────────────────────────────

function metaWordsAreNeverGuessed() {
  assert.equal(metaAccountStatusWords(1), "Active");
  assert.equal(metaAccountStatusWords(2), "Disabled");
  assert.equal(metaAccountStatusWords(null), "Not read yet", "an unread status is never Active");
  assert.match(metaAccountStatusWords(77), /does not know \(Meta's number 77\)/, "🔒 a status number Meta's list does not hold is never called Active");
  assert.equal(metaDisableReasonWords(0), null, "0 is Meta's 'no reason'");
  assert.equal(metaDisableReasonWords(null), null);
  assert.match(metaDisableReasonWords(99) ?? "", /Meta's number 99/);
  assert.equal(metaAccountStatusLine(2, 1), "Disabled — Advertising policy (ads integrity)");
  assert.equal(metaAccountStatusLine(1, 0), "Active");
  assert.deepEqual(
    [1, 201, 2, 3, 7, 8, 9, 100, 101, 202, 77].filter((code) => metaAccountIsRunning(code)),
    [1, 201],
    "🔒 only Meta's two Active statuses count as running: unsettled, in review, in grace and closed never do",
  );
  assert.equal(metaAccountIsRunning(null), false);

  assert.deepEqual(
    metaReviewReasons({
      global: { HEALTH_CLAIMS: "Ads must not promise a result", "Personal attributes": "Personal attributes" },
      placement_specific: { instagram: { HEALTH_CLAIMS: "Ads must not promise a result", "Low quality": "The picture is cut" } },
    }),
    ["Health claims: Ads must not promise a result", "Personal attributes", "Low quality: The picture is cut"],
    "Meta's feedback is kept in Meta's own words, each reason once, placements included",
  );
  assert.deepEqual(metaReviewReasons(null), []);
  assert.deepEqual(metaReviewReasons("rejected"), []);
}

// ── Reading Meta ─────────────────────────────────────────────────────────────────────────────────

type Call = { url: string; init: RequestInit };
type Answer = { status?: number; body: unknown } | Error;

function fakeMeta(answer: (url: string) => Answer): { calls: Call[]; fetcher: MetaFetch } {
  const calls: Call[] = [];
  const fetcher: MetaFetch = async (url, init) => {
    calls.push({ init, url });
    const reply = answer(decodeURIComponent(url));
    if (reply instanceof Error) throw reply;
    const status = reply.status ?? 200;
    return { json: async () => reply.body, ok: status >= 200 && status < 300, status };
  };
  return { calls, fetcher };
}

function metaAnswers(url: string): Answer {
  if (url.includes("instagram_business_account")) return { body: { id: SATOSLIM_META_PAGE_ID, instagram_business_account: { followers_count: 3400, id: "178", username: "satoslim.eg" } } };
  if (url.includes(`/${SATOSLIM_META_PAGE_ID}?`)) return { body: { fan_count: 11900, followers_count: 12000, id: SATOSLIM_META_PAGE_ID, name: "Satoslim" } };
  if (url.includes("/ads?")) {
    if (!url.includes(`act_${MAIN}/`)) return { body: { data: [] } };
    return {
      body: {
        data: [
          { ad_review_feedback: { global: { HEALTH_CLAIMS: "Ads must not promise a result" } }, campaign: { name: "December offers" }, effective_status: "DISAPPROVED", id: "900", name: "Three boxes offer", updated_time: "2026-12-07T10:00:00+0000" },
          // Should Meta ever ignore the filter, an ad that is running must never be listed as rejected.
          { effective_status: "ACTIVE", id: "901", name: "A running ad" },
          { effective_status: "DISAPPROVED", id: "902" },
        ],
        paging: { next: "https://graph.facebook.com/next-page" },
      },
    };
  }
  if (url.includes(`act_${MAIN}?`)) return { body: { account_status: 2, disable_reason: 1, id: `act_${MAIN}`, name: "Satoslim" } };
  return { body: { account_status: 1, disable_reason: 0, id: "act", name: url.includes(`act_${IN_USE}?`) ? "Satoslim new" : "Satoslim3" } };
}

async function theReadIsReadOnlyAndKeepsTheTokenInTheHeader() {
  const meta = fakeMeta(metaAnswers);
  const readings = await readSatoslimMetaReadings(TOKEN, meta.fetcher);

  assert.equal(meta.calls.length, 8, "three account statuses, three rejected-ad lists, the page and its Instagram account");
  for (const call of meta.calls) {
    assert.ok(call.url.startsWith("https://graph.facebook.com/v"), `${call.url} is Meta's Graph API`);
    assert.ok(!call.url.includes(TOKEN) && !call.url.includes("access_token"), "🔒 the token is never put in an address");
    assert.equal((call.init.headers as Record<string, string>).Authorization, `Bearer ${TOKEN}`, "🔒 the token travels in the Authorization header");
    assert.ok(call.init.method === undefined || call.init.method === "GET", "🔒 READ ONLY: every call is a GET");
    assert.equal(call.init.body, undefined, "🔒 READ ONLY: nothing is ever sent to Meta");
  }
  const adCalls = meta.calls.map((call) => decodeURIComponent(call.url)).filter((url) => url.includes("/ads?"));
  assert.equal(adCalls.length, 3);
  for (const url of adCalls) assert.ok(url.includes('effective_status=["DISAPPROVED"]'), "only the rejected ads are asked for");

  const restricted = readings.accounts.find((entry) => entry.id === MAIN);
  assert.ok(restricted?.status.ok && restricted.ads.ok);
  assert.deepEqual(restricted.status.value, { disableReasonCode: 1, name: "Satoslim", statusCode: 2 });
  assert.deepEqual(
    restricted.ads.value.ads.map((ad) => ad.id),
    ["900", "902"],
    "🔒 an ad Meta returned as ACTIVE is never listed as rejected, whatever the request asked for",
  );
  assert.deepEqual(restricted.ads.value.ads[0], AD);
  assert.equal(restricted.ads.value.ads[1].name, "An ad with no name");
  assert.deepEqual(restricted.ads.value.ads[1].reasons, []);
  assert.equal(restricted.ads.value.more, true, "a further page of rejected ads is said, never hidden");
  assert.deepEqual(readings.page, ok({ followers: 12000, name: "Satoslim" }));
  assert.deepEqual(readings.instagram, ok({ followers: 3400, name: "satoslim.eg" }));

  // A page that gives only its likes count is still read; a page with no Instagram account says so.
  const likesOnly = await readSatoslimMetaReadings(
    TOKEN,
    fakeMeta((url) => (url.includes("instagram_business_account") ? { body: { id: SATOSLIM_META_PAGE_ID } } : url.includes(`/${SATOSLIM_META_PAGE_ID}?`) ? { body: { fan_count: 11900 } } : metaAnswers(url))).fetcher,
  );
  assert.deepEqual(likesOnly.page, ok({ followers: 11900, name: null }));
  assert.deepEqual(likesOnly.instagram, failed("Meta shows no Instagram account linked to the Satoslim page."));
}

async function aMetaFailureIsAReadingThatSaysWhy() {
  // Meta turns the token away: code 190, and Meta's words echo the token back.
  const refusedByMeta = await readSatoslimMetaReadings(
    TOKEN,
    fakeMeta(() => ({ body: { error: { code: 190, message: `Error validating access token ${TOKEN}: the session has expired.` } }, status: 400 })).fetcher,
  );
  for (const reading of [refusedByMeta.page, refusedByMeta.instagram, ...refusedByMeta.accounts.flatMap((entry) => [entry.status, entry.ads])]) {
    assert.ok(!reading.ok && reading.refused, "🔒 an expired or revoked token is a REFUSAL, told apart from every other failure");
    assert.ok(!reading.reason.includes(TOKEN), "🔒 the token is scrubbed out of Meta's own words before they are kept");
    assert.match(reading.reason, /^Error validating access token \[token\]: the session has expired\.$/);
  }
  assert.equal(scrubMetaToken(`bad ${TOKEN} here`, ""), "bad [token] here", "a token-shaped text is scrubbed even when it is not this token");

  // A permission or server error is a failure, never a refusal of the token.
  const serverError = await readSatoslimMetaReadings(TOKEN, fakeMeta(() => ({ body: { error: { code: 2, message: "An unexpected error has occurred." } }, status: 500 })).fetcher);
  assert.deepEqual(serverError.page, failed("An unexpected error has occurred."));
  const noWords = await readSatoslimMetaReadings(TOKEN, fakeMeta(() => ({ body: "<html>", status: 502 })).fetcher);
  assert.deepEqual(noWords.page, failed("Meta answered 502."));
  const unauthorised = await readSatoslimMetaReadings(TOKEN, fakeMeta(() => ({ body: null, status: 401 })).fetcher);
  assert.deepEqual(unauthorised.page, failed("Meta answered 401.", true));

  // The network: never thrown, never a refusal.
  const unreachable = await readSatoslimMetaReadings(TOKEN, fakeMeta(() => new Error("getaddrinfo ENOTFOUND")).fetcher);
  assert.deepEqual(unreachable.page, failed("Meta could not be reached."));
  const slow = Object.assign(new Error("The operation timed out"), { name: "TimeoutError" });
  const timedOut = await readSatoslimMetaReadings(TOKEN, fakeMeta(() => slow).fetcher);
  assert.deepEqual(timedOut.accounts[0].status, failed("Meta did not answer in time."));

  // An answer with no list is not "no rejected ads".
  const noList = await readSatoslimMetaReadings(TOKEN, fakeMeta((url) => (url.includes("/ads?") ? { body: { id: "x" } } : metaAnswers(url))).fetcher);
  assert.deepEqual(noList.accounts[0].ads, failed("Meta answered without a list of ads."), "🔒 an answer with no list of ads is a failed read, never an empty list");
}

// ── What counts as a change ──────────────────────────────────────────────────────────────────────

function onlyAChangeAlerts() {
  // The first reading ever: ONE message, and nothing in it is a "change".
  const first = applyMetaHealthReadings({ at: T1, previous: null, previousConnection: "never", readings: quiet() });
  assert.deepEqual(
    first.alerts.map((alert) => alert.key),
    ["connection:first"],
    "🔒 the first reading is a baseline: a disabled account and a rejected ad that were already there alert nothing",
  );
  assert.match(first.alerts[0].text, /Satoslim new: Active\. Satoslim: Disabled — Advertising policy \(ads integrity\)\. Satoslim3: Active\./);
  assert.match(first.alerts[0].text, /Ads Meta holds as rejected: 1\./);
  assert.equal(first.connection, "ok");
  assert.equal(first.anyRead, true);
  assert.deepEqual(
    first.snapshot.accounts.map((entry) => [entry.name, entry.statusCode, entry.disableReasonCode, entry.statusReadAt, entry.rejectedAds?.length ?? null]),
    [
      ["Satoslim new", 1, 0, T1, 0],
      ["Satoslim", 2, 1, T1, 1],
      ["Satoslim3", 1, 0, T1, 0],
    ],
  );
  assert.deepEqual(first.snapshot.page, { failure: null, followers: 12000, name: "Satoslim", readAt: T1 });

  // The same answers an hour later: silence.
  const same = applyMetaHealthReadings({ at: T2, previous: first.snapshot, previousConnection: "ok", readings: quiet() });
  assert.deepEqual(same.alerts, [], "🔒 nothing changed, so nothing is sent");

  // Meta disables the account the ads run from.
  const disabled = quiet();
  disabled.accounts[0] = account(IN_USE, 2, 1);
  const afterDisable = applyMetaHealthReadings({ at: T2, previous: first.snapshot, previousConnection: "ok", readings: disabled });
  assert.deepEqual(afterDisable.alerts, [
    {
      at: T2,
      key: `status:${IN_USE}:1/0>2/1`,
      text: "Satoslim new: Meta changed this ad account from “Active” to “Disabled — Advertising policy (ads integrity)”.",
    },
  ]);
  // The reason alone moving is a change too; and the account coming back is one.
  const otherReason = quiet();
  otherReason.accounts[0] = account(IN_USE, 2, 3);
  assert.deepEqual(
    applyMetaHealthReadings({ at: T3, previous: afterDisable.snapshot, previousConnection: "ok", readings: otherReason }).alerts.map((alert) => alert.key),
    [`status:${IN_USE}:2/1>2/3`],
  );
  assert.match(
    applyMetaHealthReadings({ at: T3, previous: afterDisable.snapshot, previousConnection: "ok", readings: quiet() }).alerts[0].text,
    /from “Disabled — Advertising policy \(ads integrity\)” to “Active”\.$/,
  );

  // A newly rejected ad alerts once, with Meta's reason; the one already known does not; one that left says nothing.
  const fresh: MetaRejectedAd = { campaign: null, id: "950", name: "Before and after", reasons: [], updatedAt: null };
  const moreRejected = quiet();
  moreRejected.accounts[0] = account(IN_USE, 1, 0, [{ ...AD, id: "940" }]);
  moreRejected.accounts[1] = account(MAIN, 2, 1, [AD, fresh]);
  const afterRejection = applyMetaHealthReadings({ at: T2, previous: first.snapshot, previousConnection: "ok", readings: moreRejected });
  assert.deepEqual(afterRejection.alerts, [
    { at: T2, key: "ad:940", text: "Meta rejected an ad on Satoslim new: “Three boxes offer” (campaign “December offers”). Meta's reason: Health claims: Ads must not promise a result" },
    { at: T2, key: "ad:950", text: "Meta rejected an ad on Satoslim: “Before and after”. Meta gave no reason with it." },
  ]);
  assert.deepEqual(
    applyMetaHealthReadings({ at: T3, previous: afterRejection.snapshot, previousConnection: "ok", readings: quiet() }).alerts,
    [],
    "an ad Meta no longer holds as rejected is not news",
  );
}

function aFailedReadIsNeverAValue() {
  const first = applyMetaHealthReadings({ at: T1, previous: null, previousConnection: "never", readings: quiet() });

  // The status and the ads of the account in use cannot be read; the followers come back without a count.
  const partly = quiet();
  partly.accounts[0] = { ads: failed("Meta did not answer in time."), id: IN_USE, status: failed("Meta could not be reached.") };
  partly.page = ok({ followers: null, name: null });
  partly.instagram = failed("An unexpected error has occurred.");
  const after = applyMetaHealthReadings({ at: T2, previous: first.snapshot, previousConnection: "ok", readings: partly });
  assert.deepEqual(after.alerts, [], "🔒 a failed read changes nothing and alerts nothing");
  const kept = after.snapshot.accounts[0];
  assert.deepEqual(
    [kept.statusCode, kept.statusReadAt, kept.statusFailure, kept.rejectedAds, kept.adsReadAt, kept.adsFailure],
    [1, T1, "Meta could not be reached.", [], T1, "Meta did not answer in time."],
    "🔒 the last value stays, with the time it was read and the reason the newer read failed",
  );
  assert.deepEqual(after.snapshot.page, { failure: "Meta answered without a follower count.", followers: 12000, name: "Satoslim", readAt: T1 }, "'not given' is never zero followers");
  assert.deepEqual(after.snapshot.instagram, { failure: "An unexpected error has occurred.", followers: 3400, name: "satoslim.eg", readAt: T1 });
  assert.equal(after.connection, "ok");

  // The baseline survives the failure: the same answer afterwards is still no change, and a new one still is.
  assert.deepEqual(applyMetaHealthReadings({ at: T3, previous: after.snapshot, previousConnection: "ok", readings: quiet() }).alerts, []);
  const changed = quiet();
  changed.accounts[0] = account(IN_USE, 9, 0, [AD]);
  assert.deepEqual(
    applyMetaHealthReadings({ at: T3, previous: after.snapshot, previousConnection: "ok", readings: changed }).alerts.map((alert) => alert.key),
    [`status:${IN_USE}:1/0>9/0`, "ad:900"],
  );

  // An account never read is never assumed clean: its first list is a baseline, even on a later run.
  const adsUnread = quiet();
  adsUnread.accounts[2] = { ads: failed("Meta could not be reached."), id: SPARE, status: failed("Meta could not be reached.") };
  const partialFirst = applyMetaHealthReadings({ at: T1, previous: null, previousConnection: "never", readings: adsUnread });
  assert.equal(partialFirst.snapshot.accounts[2].rejectedAds, null, "🔒 ads never read are null, never an empty list");
  assert.equal(partialFirst.snapshot.accounts[2].statusCode, null);
  assert.match(partialFirst.alerts[0].text, /Satoslim3: could not be read/);
  const lateBaseline = quiet();
  lateBaseline.accounts[2] = account(SPARE, 2, 9, [AD]);
  assert.deepEqual(
    applyMetaHealthReadings({ at: T2, previous: partialFirst.snapshot, previousConnection: "ok", readings: lateBaseline }).alerts,
    [],
    "🔒 the first reading of an account is its baseline whenever it comes",
  );
}

function aRefusedTokenIsSaidOnceAndANetworkFailureIsNotARefusal() {
  const first = applyMetaHealthReadings({ at: T1, previous: null, previousConnection: "never", readings: quiet() });
  const expired = everyReading(failed("Error validating access token: the session has expired.", true));

  const refused = applyMetaHealthReadings({ at: T2, previous: first.snapshot, previousConnection: "ok", readings: expired });
  assert.equal(refused.connection, "refused");
  assert.equal(refused.connectionDetail, "Error validating access token: the session has expired.");
  assert.equal(refused.anyRead, false);
  assert.deepEqual(refused.alerts.map((alert) => alert.key), [`connection:refused:${T2}`]);
  assert.match(refused.alerts[0].text, /^Meta is refusing the Phoenix Marketing token, so Satoslim's ad accounts are not being read\. Meta's words: Error validating access token/);
  assert.ok(refused.alerts[0].text.includes(SATOSLIM_META_TOKEN_ENV), "the alert names where the new token goes");
  assert.equal(refused.snapshot.accounts[1].statusCode, 2, "what was known is kept while Meta refuses");

  const stillRefused = applyMetaHealthReadings({ at: T3, previous: refused.snapshot, previousConnection: "refused", readings: expired });
  assert.deepEqual(stillRefused.alerts, [], "🔒 a refusal is said once, not every hour");
  assert.equal(stillRefused.connection, "refused");

  const back = applyMetaHealthReadings({ at: T3, previous: refused.snapshot, previousConnection: "refused", readings: quiet() });
  assert.deepEqual(back.alerts.map((alert) => alert.key), [`connection:ok:${T3}`]);
  assert.equal(back.connection, "ok");
  assert.equal(back.connectionDetail, null);

  // Meta unreachable: the connection stands as it was, and nobody is told anything.
  const unreachable = everyReading(failed("Meta could not be reached."));
  for (const was of ["never", "ok", "refused"] as const) {
    const merged = applyMetaHealthReadings({ at: T3, previous: first.snapshot, previousConnection: was, readings: unreachable });
    assert.equal(merged.connection, was, `🔒 a network failure leaves "${was}" as it was: it is never called a refusal and never ends one`);
    assert.deepEqual(merged.alerts, []);
    assert.equal(merged.connectionDetail, null);
  }

  // A token refused from the very first run is said, and nothing is called read.
  const never = applyMetaHealthReadings({ at: T1, previous: null, previousConnection: "never", readings: expired });
  assert.deepEqual(never.alerts.map((alert) => alert.key), [`connection:refused:${T1}`]);
  assert.ok(never.snapshot.accounts.every((entry) => entry.statusCode === null && entry.rejectedAds === null));
}

// ── The hourly run ───────────────────────────────────────────────────────────────────────────────

function runWith(state: { row: MetaHealthRow; readings: MetaHealthReadings; at: string; delivers: boolean }, extra: Partial<SatoslimMetaHealthDeps> = {}) {
  const log = { delivered: [] as MetaHealthAlert[][], loads: 0, readWith: [] as string[], saves: [] as MetaHealthRow[] };
  const deps: SatoslimMetaHealthDeps = {
    deliver: async (alerts) => {
      log.delivered.push(alerts);
      return state.delivers;
    },
    load: async () => {
      log.loads += 1;
      return state.row;
    },
    now: () => new Date(state.at),
    production: () => true,
    read: async (token) => {
      log.readWith.push(token);
      return state.readings;
    },
    save: async (row) => {
      log.saves.push(row);
      state.row = row;
    },
    token: () => TOKEN,
    ...extra,
  };
  return { deps, log };
}

async function theRunTouchesNothingWithoutATokenAndKeepsWhatTelegramDidNotTake() {
  const state = { at: T1, delivers: true, readings: quiet(), row: EMPTY_ROW };

  // No token: "not connected". Nothing read, nothing written, nothing sent, nothing thrown.
  const noToken = runWith(state, { token: () => null });
  assert.deepEqual(await runSatoslimMetaHealthCheck(noToken.deps), { ran: false, reason: "not connected" }, "🔒 with no token the result is 'not connected', never a zero and never a thrown error");
  assert.deepEqual([noToken.log.loads, noToken.log.readWith.length, noToken.log.saves.length, noToken.log.delivered.length], [0, 0, 0, 0], "🔒 and nothing was read, saved or sent");

  // A local or staging server holds the token's name but is not production: it reads nothing either.
  const local = runWith(state, { production: () => false });
  assert.deepEqual(await runSatoslimMetaHealthCheck(local.deps), { ran: false, reason: "production only" });
  assert.deepEqual([local.log.loads, local.log.readWith.length, local.log.saves.length, local.log.delivered.length], [0, 0, 0, 0], "🔒 only production keeps the reading and alerts anyone");

  // The first reading: one message, taken by Telegram.
  const run = runWith(state);
  assert.deepEqual(await runSatoslimMetaHealthCheck(run.deps), { alertsSent: 1, alertsWaiting: 0, changes: 1, connection: "ok", ran: true, readingsAnswered: 8, readingsAsked: 8 });
  assert.deepEqual(run.log.readWith, [TOKEN]);
  assert.deepEqual(run.log.delivered.map((alerts) => alerts.map((alert) => alert.key)), [["connection:first"]]);
  assert.deepEqual(
    [state.row.connection, state.row.lastRunAt, state.row.lastReadAt, state.row.lastChangeAt, state.row.lastAlertAt, state.row.pendingAlerts.length],
    ["ok", T1, T1, T1, T1, 0],
  );
  assert.ok(!JSON.stringify(run.log.saves).includes(TOKEN), "🔒 the token is never saved");

  // A quiet hour: nothing to say, so Telegram is not even asked.
  state.at = T2;
  assert.deepEqual(await runSatoslimMetaHealthCheck(run.deps), { alertsSent: 0, alertsWaiting: 0, changes: 0, connection: "ok", ran: true, readingsAnswered: 8, readingsAsked: 8 });
  assert.equal(run.log.delivered.length, 1, "🔒 no change, no message");
  assert.deepEqual([state.row.lastRunAt, state.row.lastReadAt, state.row.lastChangeAt, state.row.lastAlertAt], [T2, T2, T1, T1]);

  // Meta disables the account in use while Telegram is down: the alert WAITS.
  state.at = T3;
  state.delivers = false;
  state.readings = quiet();
  state.readings.accounts[0] = account(IN_USE, 2, 1);
  assert.deepEqual(await runSatoslimMetaHealthCheck(run.deps), { alertsSent: 0, alertsWaiting: 1, changes: 1, connection: "ok", ran: true, readingsAnswered: 8, readingsAsked: 8 });
  assert.deepEqual(state.row.pendingAlerts.map((alert) => alert.key), [`status:${IN_USE}:1/0>2/1`], "🔒 a change Telegram did not take is kept, never lost");
  assert.equal(state.row.lastAlertAt, T1, "an alert that did not go is not recorded as sent");

  // The next hour nothing new changed, but the waiting alert goes; then it is gone for good.
  state.at = "2026-12-07T22:57:00.000Z";
  state.delivers = true;
  assert.deepEqual(await runSatoslimMetaHealthCheck(run.deps), { alertsSent: 1, alertsWaiting: 0, changes: 0, connection: "ok", ran: true, readingsAnswered: 8, readingsAsked: 8 });
  assert.deepEqual(run.log.delivered.at(-1)?.map((alert) => alert.key), [`status:${IN_USE}:1/0>2/1`], "🔒 the waiting alert is sent with the next run");
  assert.deepEqual(state.row.pendingAlerts, []);
  const sends = run.log.delivered.length;
  state.at = "2026-12-07T23:57:00.000Z";
  await runSatoslimMetaHealthCheck(run.deps);
  assert.equal(run.log.delivered.length, sends, "and never a second time");

  // Meta refuses the token, then cannot be reached at all: the refusal and Meta's own words stand.
  const lastAnswered = state.row.lastReadAt;
  assert.equal(lastAnswered, "2026-12-07T23:57:00.000Z");
  state.at = "2026-12-08T00:57:00.000Z";
  state.readings = everyReading(failed("Error validating access token: the session has expired.", true));
  assert.deepEqual(await runSatoslimMetaHealthCheck(run.deps), { alertsSent: 1, alertsWaiting: 0, changes: 1, connection: "refused", ran: true, readingsAnswered: 0, readingsAsked: 8 });
  assert.deepEqual([state.row.lastReadAt, state.row.lastRunAt], [lastAnswered, "2026-12-08T00:57:00.000Z"], "🔒 an hour Meta refused is a run, never a reading: the last-read time stays where Meta last answered");
  state.at = "2026-12-08T01:57:00.000Z";
  state.readings = everyReading(failed("Meta could not be reached."));
  await runSatoslimMetaHealthCheck(run.deps);
  assert.deepEqual(
    [state.row.connection, state.row.connectionDetail, state.row.lastReadAt, state.row.lastRunAt],
    ["refused", "Error validating access token: the session has expired.", lastAnswered, "2026-12-08T01:57:00.000Z"],
    "🔒 an unreachable hour keeps the refusal's own words and never moves the last-read time",
  );
  state.readings = quiet();
  await runSatoslimMetaHealthCheck(run.deps);
  assert.deepEqual([state.row.connection, state.row.connectionDetail], ["ok", null]);

  // Phoenix's own database failing is the one thing that throws (so the heartbeat goes red): Meta is never asked
  // when what was known cannot be read, because every "change" would be a guess.
  const cannotLoad = runWith(state, {
    load: async () => {
      throw new Error("The last Meta reading could not be read: timeout");
    },
  });
  await assert.rejects(() => runSatoslimMetaHealthCheck(cannotLoad.deps), /could not be read/);
  assert.deepEqual([cannotLoad.log.readWith.length, cannotLoad.log.delivered.length], [0, 0], "🔒 nothing is read from Meta or sent when the last reading cannot be loaded");
  const cannotSave = runWith(state, {
    save: async () => {
      throw new Error("The Meta reading could not be saved: timeout");
    },
  });
  await assert.rejects(() => runSatoslimMetaHealthCheck(cannotSave.deps), /could not be saved/);
}

// ── The Telegram messages and the waiting list ───────────────────────────────────────────────────

function theAlertFitsTelegramAndTheWaitingListIsBounded() {
  const long: MetaHealthAlert = { at: T1, key: "ad:1", text: `Meta rejected an ad on Satoslim new: “Offer”. Meta's reason: ${"Ads must not promise a result in a number of days. ".repeat(30)}` };
  const cut = metaAlertText(long);
  assert.ok(cut.length <= 620, `one alert is held under Telegram's 900 characters (${cut.length})`);
  assert.ok(cut.endsWith("(the full text is on the Satoslim dashboard)"), "a cut alert says where the whole text is");
  assert.ok(!cut.includes("…") && !cut.includes("..."), "🔒 never an ellipsis");
  assert.equal(metaAlertText({ at: T1, key: "k", text: "  Short   one.\n" }), "Short one.");

  const many = Array.from({ length: 6 }, (_, index) => ({ at: T1, key: `ad:${index}`, text: `Alert ${index}: ${"x".repeat(290)}` }));
  const messages = metaHealthAlertMessages(many);
  assert.ok(messages.length >= 2, "many alerts go as several messages");
  for (const message of messages) assert.ok(message.length <= 800, `a message stays under Telegram's cut (${message.length})`);
  assert.equal(messages.join("\n\n").split("\n\n").length, 6, "🔒 every alert is in exactly one message");
  assert.ok(messages[0].startsWith("Alert 0:"), "oldest first");
  assert.deepEqual(metaHealthAlertMessages([]), []);

  const waiting = [{ at: T1, key: "ad:1", text: "first" }];
  assert.deepEqual(mergePendingAlerts(waiting, [{ at: T2, key: "ad:1", text: "again" }, { at: T2, key: "ad:2", text: "second" }]).map((alert) => alert.text), ["first", "second"], "one alert per key");
  const flood = Array.from({ length: META_HEALTH_PENDING_ALERT_CAP + 5 }, (_, index) => ({ at: T1, key: `ad:${index}`, text: `a${index}` }));
  const held = mergePendingAlerts([], flood);
  assert.equal(held.length, META_HEALTH_PENDING_ALERT_CAP);
  assert.equal(held.at(-1)?.key, `ad:${META_HEALTH_PENDING_ALERT_CAP + 4}`, "the newest are the ones kept");
}

// ── The saved row read back ──────────────────────────────────────────────────────────────────────

function theSavedRowIsNeverTrusted() {
  const first = applyMetaHealthReadings({ at: T1, previous: null, previousConnection: "never", readings: quiet() });
  assert.deepEqual(parseMetaHealthSnapshot(JSON.parse(JSON.stringify(first.snapshot))), first.snapshot, "a saved snapshot comes back as it was written");
  for (const junk of [null, undefined, "x", 7, [], {}, { accounts: "no" }]) assert.equal(parseMetaHealthSnapshot(junk), null);

  const odd = parseMetaHealthSnapshot({ accounts: [{ id: MAIN, rejectedAds: [{ name: "no id" }, { id: "5" }], statusCode: "2" }, { id: "999", statusCode: 1 }], page: { followers: "12000" } });
  assert.ok(odd);
  assert.deepEqual(odd.accounts.map((entry) => entry.id), [IN_USE, MAIN, SPARE], "always the three watched accounts, in their own order");
  assert.equal(odd.accounts[0].statusCode, null, "an account the saved row does not hold is 'not read yet', never Active");
  assert.equal(odd.accounts[0].rejectedAds, null);
  assert.equal(odd.accounts[1].statusCode, 2);
  assert.deepEqual(odd.accounts[1].rejectedAds, [{ campaign: null, id: "5", name: "An ad with no name", reasons: [], updatedAt: null }]);
  assert.equal(odd.page.followers, 12000);
  assert.equal(odd.instagram.followers, null);

  assert.deepEqual(parseMetaHealthAlerts([{ key: "a", text: "t" }, { key: "", text: "t" }, { key: "b" }, "x"]), [{ at: "", key: "a", text: "t" }]);
  assert.deepEqual(parseMetaHealthAlerts("x"), []);
  assert.deepEqual(["ok", "refused", "never", "", null, "connected"].map(metaConnectionOf), ["ok", "refused", "never", "never", "never", "never"]);
}

// ── What the dashboard says ──────────────────────────────────────────────────────────────────────

function theDashboardNeverShowsAnUnreadThingAsAValue() {
  const now = Date.parse(T1) + 60_000;
  const first = applyMetaHealthReadings({ at: T1, previous: null, previousConnection: "never", readings: restored() });
  const connected: MetaHealthRow = { ...EMPTY_ROW, connection: "ok", lastReadAt: T1, lastRunAt: T1, snapshot: first.snapshot };

  // Phoenix's own row unreadable.
  const unread = metaHealthView({ forSuperAdmin: true, now, production: true, row: null, tokenPresent: true });
  assert.equal(unread.empty, true);
  assert.deepEqual(unread.notices.map((notice) => notice.tone), ["danger"]);
  assert.match(unread.notices[0].text, /Nothing here is a zero: it is unread\./);

  // Not connected: said in words, with no table at all.
  const notConnected = metaHealthView({ forSuperAdmin: true, now, production: true, row: EMPTY_ROW, tokenPresent: false });
  assert.equal(notConnected.empty, true, "🔒 not connected shows no table, so nothing can read as a zero");
  assert.deepEqual([notConnected.accounts, notConnected.rejectedAds, notConnected.followers], [[], [], []]);
  assert.deepEqual(notConnected.notices.map((notice) => notice.tone), ["warning"]);
  assert.match(notConnected.notices[0].text, /^Not connected\. Phoenix is not reading Meta yet\./, "🔒 with no token the section says 'Not connected'");
  assert.ok(notConnected.notices[0].text.includes(SATOSLIM_META_TOKEN_ENV) && notConnected.notices[0].text.includes("“Phoenix Marketing”"), "the Super Admin is told what connects it");
  const forOthers = metaHealthView({ forSuperAdmin: false, now, production: true, row: EMPTY_ROW, tokenPresent: false });
  assert.equal(forOthers.notices[0].text, "Not connected. Phoenix is not reading Meta yet. The Super Admin connects it.", "🔒 the other seats are told who connects it, never handed a variable's name");

  // The token in place, no reading yet.
  assert.match(metaHealthView({ forSuperAdmin: true, now, production: true, row: EMPTY_ROW, tokenPresent: true }).notices[0].text, /The first reading arrives with the next hourly check/);

  // Connected and quiet: every figure with its words, and no notice but the dated one about the main account's warnings.
  const quietView = metaHealthView({ forSuperAdmin: true, now, production: true, row: connected, tokenPresent: true });
  assert.deepEqual(quietView.notices, [WARNINGS_NOTE], "🔒 a quiet reading raises no red notice; the main account's warnings are said as a dated note");
  // The owner, 8 Dec 2026: "the main Satoslim ad account is still restricted this is the main and the most important".
  const mainAccountLabel = quietView.accounts.find((row) => row[0] === "Satoslim")?.[1] ?? "";
  assert.ok(
    /^The main account\b/.test(mainAccountLabel) && !/not used/i.test(mainAccountLabel),
    `🔒 the "Satoslim" account is the MAIN one in the owner's words; its label says so and never "not used" (it read "${mainAccountLabel}")`,
  );
  // The owner, 9 Dec 2026: "update the Satoslim Meta health page for the restored main account". The label said
  // "restricted by Meta in November 2026" for hours after Meta restored it: a label names a dated event, never a status.
  assert.ok(
    !/restricted|disabled|active/i.test(mainAccountLabel) && mainAccountLabel.includes("restored by Meta on 9 Dec 2026"),
    `🔒 the main account's label never states a status, the Status column does (it read "${mainAccountLabel}")`,
  );
  assert.deepEqual(
    SATOSLIM_META_AD_ACCOUNTS.map((entry) => [entry.name, entry.inUse, entry.main === true]),
    [
      ["Satoslim new", true, false],
      ["Satoslim", true, true],
      ["Satoslim3", false, false],
    ],
    "🔒 ads run from the main account again, so it is watched like the other account in use",
  );
  assert.deepEqual(quietView.accounts, [
    ["Satoslim new", "Ads run from it", "Active", "None"],
    ["Satoslim", "The main account, restored by Meta on 9 Dec 2026. Ads run from it", "Active", "1"],
    ["Satoslim3", "Not used", "Active", "None"],
  ]);
  assert.deepEqual(quietView.rejectedAds, [["Three boxes offer", "December offers, in Satoslim", "Health claims: Ads must not promise a result"]]);
  assert.deepEqual(quietView.followers, [
    ["Facebook page (Satoslim)", "12,000", "07 Dec 2026 · 21:57"],
    ["Instagram (satoslim.eg)", "3,400", "07 Dec 2026 · 21:57"],
  ]);
  assert.equal(quietView.rejectedAdsEmpty, "Meta holds no rejected ad in these accounts.");
  for (const row of [...quietView.accounts, ...quietView.rejectedAds, ...quietView.followers]) {
    for (const cell of row) assert.ok(!/\d{12,}/.test(cell), `"${cell}" shows a name, never Meta's account number`);
  }

  // An account the ads run from is disabled: said in red, each by what it is. The account not in use never is.
  const noticesWhen = (change: (readings: MetaHealthReadings) => void) => {
    const readings = restored();
    change(readings);
    const snapshot = applyMetaHealthReadings({ at: T1, previous: null, previousConnection: "never", readings }).snapshot;
    return metaHealthView({ forSuperAdmin: true, now, production: true, row: { ...connected, snapshot }, tokenPresent: true }).notices;
  };
  const secondDown = { text: "Satoslim new, an account the ads run from, is “Disabled — Advertising policy (ads integrity)” on Meta. Its ads are not running.", tone: "danger" };
  const mainDown = { text: "Satoslim, the main account, is “Disabled — Advertising policy (ads integrity)” on Meta. Its ads are not running.", tone: "danger" };
  assert.deepEqual(
    noticesWhen((readings) => {
      readings.accounts[0] = account(IN_USE, 2, 1);
    }),
    [secondDown, WARNINGS_NOTE],
  );
  assert.deepEqual(
    noticesWhen((readings) => {
      readings.accounts[1] = account(MAIN, 2, 1, [AD]);
    }),
    [mainDown, WARNINGS_NOTE],
    "🔒 Meta restricting the MAIN account again is a red notice: it was unwatched while its label still said restricted",
  );
  assert.deepEqual(
    noticesWhen((readings) => {
      readings.accounts[0] = account(IN_USE, 2, 1);
      readings.accounts[1] = account(MAIN, 2, 1, [AD]);
    }),
    [secondDown, mainDown, WARNINGS_NOTE],
  );
  assert.deepEqual(
    noticesWhen((readings) => {
      readings.accounts[2] = account(SPARE, 2, 9);
    }),
    [WARNINGS_NOTE],
    "a disabled account that is NOT in use raises no red notice",
  );

  // The warnings note is dated: it stands until 22 Feb 2027 has ended in Cairo, then leaves by itself.
  assert.equal(new Date(SATOSLIM_META_MAIN_WARNINGS_END_MS).toISOString(), "2027-02-22T22:00:00.000Z", "midnight after 22 Feb 2027 in Cairo (UTC+2 in February)");
  const lastDay: MetaHealthRow = { ...connected, lastReadAt: new Date(SATOSLIM_META_MAIN_WARNINGS_END_MS - 60_000).toISOString() };
  assert.deepEqual(
    metaHealthView({ forSuperAdmin: true, now: SATOSLIM_META_MAIN_WARNINGS_END_MS - 1, production: true, row: lastDay, tokenPresent: true }).notices,
    [WARNINGS_NOTE],
    "the note is still said in the last minute of 22 Feb 2027",
  );
  assert.deepEqual(
    metaHealthView({ forSuperAdmin: true, now: SATOSLIM_META_MAIN_WARNINGS_END_MS, production: true, row: lastDay, tokenPresent: true }).notices,
    [],
    "🔒 once the last warning's end date has passed the note is gone: a dated note never outlives its date",
  );

  // Failed reads: the last value with its time and the reason; a thing never read says so.
  const partly = quiet();
  partly.accounts[0] = { ads: failed("Meta did not answer in time."), id: IN_USE, status: failed("Meta could not be reached.") };
  partly.accounts[2] = { ads: failed("Meta could not be reached."), id: SPARE, status: failed("Meta could not be reached.") };
  partly.accounts[1] = account(MAIN, 2, 1);
  partly.page = failed("Meta could not be reached.");
  partly.instagram = failed("Meta shows no Instagram account linked to the Satoslim page.");
  const neverSpare = quiet();
  neverSpare.accounts[2] = partly.accounts[2];
  neverSpare.accounts[1] = account(MAIN, 2, 1);
  neverSpare.instagram = failed("Meta shows no Instagram account linked to the Satoslim page.");
  const base = applyMetaHealthReadings({ at: T1, previous: null, previousConnection: "never", readings: neverSpare });
  const after = applyMetaHealthReadings({ at: T2, previous: base.snapshot, previousConnection: "ok", readings: partly });
  const partView = metaHealthView({ forSuperAdmin: true, now, production: true, row: { ...connected, lastReadAt: T2, snapshot: after.snapshot }, tokenPresent: true });
  assert.deepEqual(partView.accounts, [
    ["Satoslim new", "Ads run from it", "Active (read 07 Dec 2026 · 21:57; the newest read failed: Meta could not be reached.)", "None (read 07 Dec 2026 · 21:57; the newest read failed: Meta did not answer in time.)"],
    ["Satoslim", "The main account, restored by Meta on 9 Dec 2026. Ads run from it", "Disabled — Advertising policy (ads integrity)", "None"],
    ["Satoslim3", "Not used", "Could not be read: Meta could not be reached.", "Could not be read: Meta could not be reached."],
  ]);
  assert.equal(partView.rejectedAds.length, 0);
  assert.equal(
    partView.rejectedAdsEmpty,
    "No rejected ad in the accounts that could be read. The Rejected ads column above says which could not.",
    "🔒 'no rejected ad' is said only of accounts whose ads were read",
  );
  assert.deepEqual(partView.followers, [
    ["Facebook page (Satoslim)", "12,000", "07 Dec 2026 · 21:57; the newest read failed: Meta could not be reached."],
    ["Instagram (satoslim.eg)", "Could not be read: Meta shows no Instagram account linked to the Satoslim page.", "Never"],
  ]);
  for (const row of [...partView.accounts, ...partView.followers]) assert.ok(!row.slice(1).includes("0"), "🔒 an unread figure is never a zero");
  const noneRead = applyMetaHealthReadings({ at: T1, previous: null, previousConnection: "never", readings: everyReading(failed("Meta could not be reached.")) });
  assert.equal(
    metaHealthView({ forSuperAdmin: true, now, production: true, row: { ...EMPTY_ROW, snapshot: noneRead.snapshot }, tokenPresent: true }).rejectedAdsEmpty,
    "The ads could not be read. The Rejected ads column above says why.",
  );

  // An old reading, a refused token and a removed token are each said above the last reading.
  const stale = metaHealthView({ forSuperAdmin: true, now: Date.parse(T1) + META_HEALTH_STALE_MS + 1, production: true, row: connected, tokenPresent: true });
  assert.deepEqual(stale.notices, [{ text: "The last reading Meta answered is from 07 Dec 2026 · 21:57. What is below may be out of date.", tone: "warning" }, WARNINGS_NOTE]);
  assert.deepEqual(metaHealthView({ forSuperAdmin: true, now: Date.parse(T1) + META_HEALTH_STALE_MS, production: true, row: connected, tokenPresent: true }).notices, [WARNINGS_NOTE]);
  const refused = metaHealthView({ forSuperAdmin: true, now, production: true, row: { ...connected, connection: "refused", connectionDetail: "The session has expired." }, tokenPresent: true });
  assert.deepEqual(refused.notices, [
    { text: "Meta is refusing the Phoenix Marketing token: The session has expired. What is below is the last reading, not today's.", tone: "danger" },
    WARNINGS_NOTE,
  ]);
  assert.equal(refused.empty, false, "the last reading stays on screen while Meta refuses");
  const removed = metaHealthView({ forSuperAdmin: false, now, production: true, row: connected, tokenPresent: false });
  assert.equal(removed.notices[0].text, "Not connected: the Meta token is no longer in place, so nothing new is being read. The Super Admin connects it.");
  assert.equal(removed.empty, false);

  // The owner, 8 Dec 2026: "fix the spare Meta note". The spare's dev server shows production's database and holds
  // no token; only production reads Meta, so only production's token decides "Not connected".
  const copy = metaHealthView({ forSuperAdmin: true, now, production: false, row: connected, tokenPresent: false });
  assert.deepEqual(
    copy.notices,
    quietView.notices,
    `🔒 a server that is not production never says "Not connected" over production's saved reading (it said "${copy.notices[0]?.text ?? ""}")`,
  );
  assert.deepEqual([copy.accounts, copy.rejectedAds, copy.followers], [quietView.accounts, quietView.rejectedAds, quietView.followers], "the copy shows the reading production shows");
  // It still says what production's own page says about that reading: an old one, and a refused token.
  assert.deepEqual(
    metaHealthView({ forSuperAdmin: true, now: Date.parse(T1) + META_HEALTH_STALE_MS + 1, production: false, row: connected, tokenPresent: false }).notices,
    stale.notices,
    "an old reading is said on the copy too",
  );
  assert.deepEqual(
    metaHealthView({ forSuperAdmin: true, now, production: false, row: { ...connected, connection: "refused", connectionDetail: "The session has expired." }, tokenPresent: false }).notices,
    refused.notices,
    "a refused token is said on the copy too",
  );
  // With nothing saved there is no reading to stand on, so the copy says "Not connected" like any server.
  assert.equal(
    metaHealthView({ forSuperAdmin: false, now, production: false, row: EMPTY_ROW, tokenPresent: false }).notices[0].text,
    "Not connected. Phoenix is not reading Meta yet. The Super Admin connects it.",
  );
}

// ── The wiring ───────────────────────────────────────────────────────────────────────────────────

function source(path: string): string {
  return readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
}

function theWiringHolds() {
  const route = source("app/api/cron/satoslim-meta-health/route.ts");
  assert.ok(route.includes('assertCronAuthorized(request, "cron/satoslim-meta-health")'), "the route is the cron secret's alone");
  assert.ok(route.indexOf("if (denied) return denied;") < route.indexOf("withDeadMansSwitch("), "🔒 the secret is checked before anything runs");
  assert.ok(route.includes('withDeadMansSwitch("phoenix-satoslim-meta-health", () => runSatoslimMetaHealthCheck())'), "the run reports to its own heartbeat");

  const health = source("src/lib/satoslim-orders/meta/health.ts");
  assert.doesNotMatch(health, /method:\s*"(POST|PUT|PATCH|DELETE)"/, "🔒 READ ONLY: no call that could change anything on Meta");
  assert.doesNotMatch(health, /access_token=/, "🔒 the token is never written into an address");
  const emailImports = [...health.matchAll(/from "@\/lib\/email\/([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(emailImports, ["admin-telegram-mirror"], "🔒 NEVER EMAIL: the only thing taken from the email folder is the Super Admin's Telegram chat");
  assert.doesNotMatch(health, /sendEmail|queueEmail|resend/i, "🔒 NEVER EMAIL");
  assert.ok(health.includes("if (!sent.skipped) reached = true;"), "a send Telegram skipped is not a delivery");

  // Every hour at :57 except 09:57, which the Phoenix CRM approval nudge holds alone — in both places that hold it.
  const scheduler = source("scripts/cronjob-sync.mjs");
  const job = scheduler.slice(scheduler.indexOf('"satoslim-meta-health": {'), scheduler.indexOf('"brick-move-drain": {'));
  assert.ok(job.includes('path: "/api/cron/satoslim-meta-health"'));
  const hours = (/hours: \[([^\]]+)\]/.exec(job)?.[1] ?? "").split(",").map((hour) => Number(hour.trim()));
  assert.deepEqual(hours, Array.from({ length: 24 }, (_, hour) => hour).filter((hour) => hour !== 9), "every hour but 09");
  assert.match(job, /minutes: \[57\]/);
  assert.ok(source("src/lib/observability/job-schedule.ts").includes('{ slug: "phoenix-satoslim-meta-health", kind: "cron", schedule: "57 0-8,10-23 * * *", graceSeconds: 3 * HOUR }'));

  // 🔒 The section is the Super Admin's alone (owner, 8 Dec 2026: Ahmed Amin and the Finance Manager "don't need it;
  // Super Admin only"): it is not drawn for the dashboard's other seats, and its read never runs for them.
  const dashboard = source("src/components/admin/satoslim/satoslim-dashboard.tsx");
  const whole = dashboard.slice(dashboard.indexOf("export async function SatoslimDashboard("));
  assert.ok(whole.includes("{canSeeSatoslimMetaHealth(role) ? <SatoslimMetaHealth role={role} /> : null}"), "the Meta section is drawn only behind canSeeSatoslimMetaHealth");
  assert.equal(canSeeSatoslimMetaHealth("Super Admin"), true);
  for (const role of ["CEO", "Finance Manager", "Marketing Manager", "Employee"] as const) assert.equal(canSeeSatoslimMetaHealth(role), false, `${role} is not shown Meta account health`);
  assert.equal(dashboard.split("<SatoslimMetaHealth ").length - 1, 1, "and is rendered nowhere else in the file");
  for (const file of ["app/(admin)/admin/satoslim/page.tsx", "app/employee-portals/satoslim/page.tsx"]) {
    const page = source(file);
    assert.ok(page.indexOf("canViewSatoslimDashboard(access.role, access.hrId)") < page.indexOf("<SatoslimDashboard"), `${file} asks canViewSatoslimDashboard before it renders the dashboard`);
  }
  const section = dashboard.slice(dashboard.indexOf("async function SatoslimMetaHealth("), dashboard.indexOf("export async function SatoslimDashboard("));
  assert.doesNotMatch(section, /overflow-x|min-w-\[|rounded/, "🔒 no sideways scroll and no round corner in the section");
  assert.doesNotMatch(section, /fetch\(|readSatoslimMetaReadings/, "🔒 the page shows the saved reading; it never calls Meta while it loads");
  assert.ok(section.includes('await readSatoslimMetaHealthView(role === "Super Admin")'), "🔒 the section's words come from the domain layer, and only the Super Admin is told how to connect it");
  const viewReader = health.slice(health.indexOf("export async function readSatoslimMetaHealthView("), health.indexOf("// ── Telling the Super Admin"));
  assert.ok(viewReader.includes("row: await readSatoslimMetaHealth()") && !/readSatoslimMetaReadings|graphGet/.test(viewReader), "🔒 the dashboard's reader takes the SAVED row and never reads Meta");
  assert.ok(viewReader.includes("production: isProductionRuntime()"), "🔒 the dashboard's reader says whether this server is production: only production's token decides 'Not connected'");
}

export async function runSatoslimMetaHealthTests() {
  metaWordsAreNeverGuessed();
  await theReadIsReadOnlyAndKeepsTheTokenInTheHeader();
  await aMetaFailureIsAReadingThatSaysWhy();
  onlyAChangeAlerts();
  aFailedReadIsNeverAValue();
  aRefusedTokenIsSaidOnceAndANetworkFailureIsNotARefusal();
  await theRunTouchesNothingWithoutATokenAndKeepsWhatTelegramDidNotTake();
  theAlertFitsTelegramAndTheWaitingListIsBounded();
  theSavedRowIsNeverTrusted();
  theDashboardNeverShowsAnUnreadThingAsAValue();
  theWiringHolds();
}
