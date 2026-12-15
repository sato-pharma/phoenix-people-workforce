import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { OPENAI_FAST_MODEL } from "../src/lib/ai/openai-client.ts";
import { operatorWatchBlocksTelegramFallback } from "../src/lib/notifications/operator-watch-channel-guard.ts";
import { JOB_SCHEDULES } from "../src/lib/observability/job-schedule.ts";
import {
  SUPPORT_AI_PRICES,
  parseSupportAiSwitch,
  supportAiMeter,
  supportAiPriceOf,
  supportUsdText,
  type SupportAiUsageRow,
} from "../src/lib/support-bot/cost.ts";
import { SUPPORT_GUIDES, supportGuideEditProblems, supportGuideFingerprint, type SupportGuideApproval } from "../src/lib/support-bot/guides.ts";
import { SUPPORT_JOINER_GUIDE_KEYS } from "../src/lib/support-bot/guides-joiner.ts";
import {
  SUPPORT_BOT_OUTAGE_EVENT,
  invalidateSupportOutageCache,
  pressSupportOutageButton,
  runSupportOutageWatch,
  supportFailingScreens,
  supportOutageButtons,
  supportOutageProposalText,
  supportOutageScreenName,
  supportOutageText,
  supportScreensWithErrors,
  tellSupportWriterOfOutages,
  type SupportOutagePorts,
} from "../src/lib/support-bot/outage.ts";
import type { SupportConnectedPerson, SupportOutage, SupportOutreach, SupportOutreachClaim, SupportOutreachKind, SupportOutreachStatus } from "../src/lib/support-bot/outreach-store.ts";
import {
  runSupportOutreach,
  supportDaysSinceHire,
  supportIsNewJoiner,
  supportJoinerGuideKey,
  supportNextJoinerGuide,
  supportReturnedPlan,
  supportReturnedReminderKey,
  supportReturnedSeenKey,
  type SupportOutreachPorts,
} from "../src/lib/support-bot/outreach.ts";
import {
  SUPPORT_BOT_REPORT_EVENT,
  SUPPORT_REFUSAL_BASELINE,
  supportAnswerLabel,
  supportOutreachCounts,
  supportRefusalRate,
  supportReportIsDue,
  supportWeekNumbers,
  supportWeeklyReportText,
  type SupportWeeklyReport,
} from "../src/lib/support-bot/report.ts";
import {
  SUPPORT_JOINER_DAYS,
  SUPPORT_OUTAGE_ACTIONS,
  SUPPORT_OUTAGE_ANNOUNCED_HOURS,
  SUPPORT_OUTAGE_MIN_PEOPLE,
  SUPPORT_OUTAGE_PROPOSAL_HOURS,
  SUPPORT_OUTAGE_QUIET_HOURS,
  SUPPORT_OUTAGE_WINDOW_MINUTES,
  SUPPORT_OUTREACH_FROM_HOUR,
  SUPPORT_OUTREACH_TO_HOUR,
  SUPPORT_REPORT_HOUR,
  SUPPORT_REPORT_WEEKDAY,
  decodeSupportOutageTap,
  decodeSupportOwnerTap,
  encodeSupportOutageTap,
  encodeSupportOwnerTap,
  supportOutreachAllowedAt,
  supportOutreachHourOf,
} from "../src/lib/support-bot/rules.ts";
import type { SupportReturnedRequest } from "../src/lib/support-bot/self-service-live.ts";
import type { SupportConversation, SupportMessage, SupportPerson } from "../src/lib/support-bot/store.ts";
import { TELEGRAM_CALLBACK_DATA_LIMIT, type SupportBotSendInput } from "../src/lib/support-bot/telegram-api.ts";
import { SUPPORT_WATCH_JOB_SLUG, supportWatchHourStamp } from "../src/lib/support-bot/watch.ts";
import { SUPPORT_WORDING, supportForbiddenTextProblems, supportWordingViolations } from "../src/lib/support-bot/wording.ts";
import type { AppErrorEventRow } from "../src/lib/system-audit/signature.ts";
import { stripComments } from "./support/comment-strip.ts";

// ─────────────────────────────────────────────────────────────────────────────
// PHOENIX SUPPORT, PHASE 3 — what the bot starts itself, and what it costs. Nothing here reaches a
// database or Telegram: the rules are pure, and the three passes run against ports held in memory.
// Every person, HR ID and chat below is made up.
//
// Pinned here:
//   A. 🔴 A screen is "failing" only when several DIFFERENT real people met an error on it inside the
//      window. One person failing ten times, a test account, a development row, the browser's own
//      network wording and a row with nobody behind it are not an outage.
//   B. 🔴 The job only PROPOSES. Finding a failing screen sends nothing to any employee; it is put to
//      the owner once, not on every fire, and a screen he set aside is left alone for a while.
//   C. 🔴 "Tell them" reaches exactly the people who met the error AND have a chat with the bot AND may
//      still be served — each claimed by key BEFORE the send, so a second press sends nothing. Somebody
//      who writes in while the notice is on is told once. "It is fixed" tells exactly those who were told.
//   D. A screen whose name is a catch-all, or carries a word no rep may read, is never named to a rep.
//   E. A returned request is noted the first time it is seen and reminded ONCE, a day later, in one
//      message; a list that could not be read reminds nobody; nothing is sent outside 09:00–17:00 or on
//      a Friday; a request that moved on is forgotten, so a later return is reminded again.
//   F. 🔴 A new joiner's page is sent only once the owner approved that exact text, one a day, each once.
//   G. The weekly report's arithmetic, and that a part which could not be read is said in words — never
//      shown as a zero.
//   H. The cost meter never prices a model it has no published price for, and never shows a cost as free.
//   I. 🔴 The words no rep may read, and a line asking for a secret in the chat, are refused on the
//      owner's own edit of a bot text and of a guide page.
//   J. The watch job is declared the same way everywhere, on minutes no other around-the-clock job holds.
// ─────────────────────────────────────────────────────────────────────────────

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** Monday 7 Dec 2026, 12:00 in Cairo (UTC+2 in December). */
const NOON = new Date("2026-12-07T10:00:00.000Z");
const iso = (at: number | Date): string => new Date(at).toISOString();
const hasEllipsis = (value: string): boolean => /\.{3}|…/.test(value);

const HR = (n: number): string => `ZZ-91${String(n).padStart(2, "0")}`;
const CHAT = (n: number): string => `9100${String(n).padStart(2, "0")}`;
const NAMES = ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];
const person = (n: number): SupportPerson => ({ firstName: "Test", fullName: `Test Person ${NAMES[n]}`, hrId: HR(n) });
const uuid = (n: number): string => `0a0b0c0d-0000-4000-8000-${String(n).padStart(12, "0")}`;

let errorSeq = 0;
function failure(n: number | null, minutesAgo: number, values: Partial<AppErrorEventRow> = {}, now: Date = NOON): AppErrorEventRow {
  errorSeq += 1;
  return {
    created_at: iso(now.getTime() - minutesAgo * MINUTE),
    environment: "production",
    hr_id: n === null ? null : HR(n),
    id: `error-${errorSeq}`,
    login_id: null,
    message: "The page could not be loaded.",
    module_key: "phoenix_crm",
    module_label: "Phoenix CRM",
    role: "Medical Rep",
    route: "/phoenix-crm/list",
    source: "server",
    stack: null,
    ...values,
  };
}

// ── A. Which screens are failing ──

function testWhatCountsAsAFailingScreen() {
  assert.ok(SUPPORT_OUTAGE_MIN_PEOPLE >= 3, "one or two people is one person's own trouble, never 'several people'");
  const enough = Array.from({ length: SUPPORT_OUTAGE_MIN_PEOPLE }, (_, index) => failure(index + 1, 5 + index));
  const found = supportFailingScreens(enough, NOON);
  assert.deepEqual(
    found.map((screen) => ({ errors: screen.errorCount, key: screen.screenKey, label: screen.screenLabel, people: screen.people.length })),
    [{ errors: SUPPORT_OUTAGE_MIN_PEOPLE, key: "phoenix_crm", label: "Phoenix CRM", people: SUPPORT_OUTAGE_MIN_PEOPLE }],
    "several different people on one screen inside the window is a failing screen",
  );

  const oneShort = enough.slice(0, SUPPORT_OUTAGE_MIN_PEOPLE - 1);
  const notEnough = (rows: AppErrorEventRow[], why: string) => assert.deepEqual(supportFailingScreens(rows, NOON), [], `🔴 HEADLINE A: ${why}`);
  notEnough(oneShort, "one person fewer than the rule is not an outage");
  notEnough([...oneShort, ...Array.from({ length: 10 }, () => failure(1, 3))], "one person failing ten times is still one person");
  notEnough([...oneShort, failure(1, 2, { hr_id: HR(1).toLowerCase() })], "the same person in another spelling of their HR ID is counted once");
  notEnough([...oneShort, failure(9, SUPPORT_OUTAGE_WINDOW_MINUTES + 1)], "an error older than the window does not count");
  notEnough([...oneShort, failure(9, 2, { login_id: "test-rep-one" })], "a test account is not a person the screen failed for");
  notEnough([...oneShort, failure(9, 2, { environment: "development" })], "a development row is not production failing");
  notEnough([...oneShort, failure(9, 2, { message: "Failed to fetch", source: "client" })], "the browser's own lost-connection wording is not the screen failing");
  notEnough([...oneShort, failure(null, 2)], "a row with nobody behind it cannot make 'several people'");
  notEnough([...oneShort, failure(9, 2, { module_key: "payroll", module_label: "Payroll" })], "people failing on DIFFERENT screens are not one failing screen");

  // The same rows, read with nobody left out, do carry every screen — so the refusals above are the rule and not an empty read.
  assert.equal(supportScreensWithErrors([...oneShort, failure(9, 2, { module_key: "payroll", module_label: "Payroll" })], NOON).length, 2);
}

// ── D. What a rep may be told the screen is called ──

function testTheScreenNameARepMayRead() {
  assert.equal(supportOutageScreenName({ screenKey: "phoenix_crm", screenLabel: "Phoenix CRM" }), "Phoenix CRM");
  for (const [screenKey, screenLabel] of [
    ["api", "Api"],
    ["other", "Other"],
    ["unknown", "Unknown"],
    ["", ""],
  ] as const) {
    assert.equal(supportOutageScreenName({ screenKey, screenLabel }), null, `"${screenLabel}" is a catch-all, not a screen a person knows`);
  }
  for (const screenLabel of ["Device Tracking", "Deductions", "Fraud Review", "Audit Log", "GPS Accuracy"]) {
    assert.equal(supportOutageScreenName({ screenKey: "admin_screen", screenLabel }), null, `🔴 HEADLINE D: a screen called "${screenLabel}" fails like any other and is never named to a rep`);
  }
  assert.equal(supportOutageScreenName({ screenKey: "x", screenLabel: "A".repeat(61) }), null, "a label too long to be a name is not sent");
  assert.equal(supportOutageScreenName({ screenKey: "x", screenLabel: "Leave {link}" }), null, "a label that could be read as a blank is not sent");

  const crm = { screenKey: "phoenix_crm", screenLabel: "Phoenix CRM" };
  const english = supportOutageText("notice", crm, "en", new Map());
  assert.equal(english.key, "outage_notice");
  assert.match(english.text, /“Phoenix CRM” is not working properly for several people right now\. It is not you/);
  const arabic = supportOutageText("notice", crm, "ar", new Map());
  assert.match(arabic.text, /«Phoenix CRM»/);
  assert.match(arabic.text, /[؀-ۿ]/, "an Arabic reader gets the Arabic text");
  assert.ok(!/It is not you/.test(arabic.text), "and only the Arabic text");
  const both = supportOutageText("notice", crm, null, new Map()).text;
  assert.ok(both.includes(english.text) && both.includes(arabic.text), "somebody whose language is not known yet reads both");

  const general = supportOutageText("notice", { screenKey: "api", screenLabel: "Api" }, "en", new Map());
  assert.equal(general.key, "outage_notice_general");
  assert.ok(!general.text.includes("Api") && !general.text.includes("{"), "the general text names no screen and leaves no blank unfilled");
  assert.equal(supportOutageText("over", crm, "en", new Map()).key, "outage_over");
  assert.equal(supportOutageText("over", { screenKey: "other", screenLabel: "Other" }, "en", new Map()).key, "outage_over_general");

  // Whatever the bot starts itself reads cleanly in both languages: no checked word, no secret asked for, nothing cut with dots.
  const outreach = SUPPORT_WORDING.filter((entry) => entry.group === "outreach");
  assert.deepEqual(outreach.map((entry) => entry.key).sort(), ["outage_notice", "outage_notice_general", "outage_over", "outage_over_general", "returned_reminder"]);
  for (const entry of outreach) {
    for (const body of [entry.en, entry.ar]) {
      assert.deepEqual(supportForbiddenTextProblems(body), [], `${entry.key}: nothing the bot starts itself may let somebody feel checked`);
      assert.ok(!hasEllipsis(body), `${entry.key} is never cut with dots`);
    }
  }
}

// ── The owner's three buttons ──

function testTheOutageButtons() {
  const id = uuid(1);
  for (const action of SUPPORT_OUTAGE_ACTIONS) {
    const data = encodeSupportOutageTap({ action, outageId: id });
    assert.ok(Buffer.byteLength(data, "utf8") <= TELEGRAM_CALLBACK_DATA_LIMIT, `"${data}" fits Telegram's ${TELEGRAM_CALLBACK_DATA_LIMIT} bytes`);
    assert.deepEqual(decodeSupportOutageTap(data), { action, outageId: id }, `${action} reads back as what was sent`);
    assert.equal(decodeSupportOwnerTap(data), null, "an outage button is never read as a ticket button");
  }
  for (const bad of [`x:delete:${id}`, "x:tell:not-an-id", `x:tell:${id}x`, `y:tell:${id}`, "", `x:TELL:${id}`]) {
    assert.equal(decodeSupportOutageTap(bad), null, `"${bad}" is not one of the three buttons`);
  }
  assert.equal(decodeSupportOutageTap(encodeSupportOwnerTap({ action: "send", conversationId: id })), null, "a ticket button is never read as an outage button");

  const labels = (status: SupportOutage["status"]) => supportOutageButtons({ id, status }).map((row) => row.map((entry) => entry.label));
  assert.deepEqual(labels("proposed"), [["Tell them"], ["It is nothing"]]);
  assert.deepEqual(labels("announced"), [["It is fixed"]]);
  assert.deepEqual(labels("dismissed"), []);
  assert.deepEqual(labels("ended"), []);

  const proposal = supportOutageProposalText({ errorCount: 7, firstSeenAt: "2026-12-07T09:41:00.000Z", peopleCount: 4, screenLabel: "Phoenix CRM" });
  assert.match(proposal.message, /“Phoenix CRM” gave an error to 4 people in the last 30 minutes \(7 errors, the first at 11:41 Cairo time\)/, "the time he reads is Cairo's");
  assert.match(proposal.message, /Nothing is sent unless you press “Tell them”\./);
  assert.ok(!hasEllipsis(proposal.message + proposal.title));
}

// ── B and C. The watch and the buttons, against ports held in memory ──

type Claimed = { at: number; claim: SupportOutreachClaim; error: string | null; id: string; status: SupportOutreachStatus };
type OutageWorld = {
  claims: Claimed[];
  connected: SupportConnectedPerson[];
  errors: AppErrorEventRow[];
  gone: Set<string>;
  log: string[];
  now: Date;
  outages: SupportOutage[];
  ports: SupportOutagePorts;
  proposals: string[];
  refused: Set<string>;
  sent: SupportBotSendInput[];
};

const asOutreach = (entry: Claimed): SupportOutreach => ({
  chatId: entry.claim.chatId ?? null,
  createdAt: iso(entry.at),
  dedupeKey: entry.claim.dedupeKey,
  detail: entry.claim.detail ?? null,
  hrId: entry.claim.hrId,
  id: entry.id,
  kind: entry.claim.kind,
  outageId: entry.claim.outageId ?? null,
  personName: entry.claim.personName ?? null,
  sendError: entry.error,
  sentAt: entry.status === "sent" ? iso(entry.at) : null,
  status: entry.status,
});

function makeOutageWorld(now: Date = NOON): OutageWorld {
  invalidateSupportOutageCache();
  const world: OutageWorld = { claims: [], connected: [], errors: [], gone: new Set(), log: [], now, outages: [], ports: null as unknown as SupportOutagePorts, proposals: [], refused: new Set(), sent: [] };
  const open = (outage: SupportOutage) => outage.status === "proposed" || outage.status === "announced";
  world.ports = {
    async claim(claim) {
      if (world.claims.some((entry) => entry.claim.dedupeKey === claim.dedupeKey)) return null;
      const id = `claim-${world.claims.length + 1}`;
      world.claims.push({ at: world.now.getTime(), claim, error: null, id, status: claim.noted ? "noted" : "claimed" });
      world.log.push(`claim ${claim.dedupeKey}`);
      return id;
    },
    async connected() {
      return world.connected.map((entry) => ({ ...entry }));
    },
    async create(input) {
      if (world.outages.some((outage) => open(outage) && outage.screenKey === input.screenKey)) return null;
      const outage: SupportOutage = { ...input, announcedAt: null, createdAt: iso(world.now), decidedAt: null, endedAt: null, endedBy: null, id: uuid(world.outages.length + 1), status: "proposed", toldCount: 0 };
      world.outages.push(outage);
      return { ...outage };
    },
    async finish(id, result) {
      const entry = world.claims.find((candidate) => candidate.id === id)!;
      entry.status = result.ok ? "sent" : "failed";
      entry.error = result.ok ? null : (result.error ?? null);
    },
    async get(id) {
      const outage = world.outages.find((candidate) => candidate.id === id);
      return outage ? { ...outage } : null;
    },
    async listOpen() {
      return world.outages.filter(open).map((outage) => ({ ...outage }));
    },
    async listRecent(since) {
      return world.outages.filter((outage) => Date.parse(outage.createdAt) >= since.getTime()).map((outage) => ({ ...outage }));
    },
    async listTold(outageId) {
      return world.claims.filter((entry) => entry.claim.outageId === outageId && entry.claim.kind === "outage" && entry.status === "sent").map(asOutreach);
    },
    async loadErrors(since) {
      return world.errors.filter((row) => Date.parse(row.created_at) >= since.getTime());
    },
    async loadPerson(hrId) {
      if (world.gone.has(hrId)) return null;
      const n = Number(hrId.slice(-2));
      return person(n);
    },
    async move(id, from, move) {
      const outage = world.outages.find((candidate) => candidate.id === id);
      if (!outage || !from.includes(outage.status)) return null;
      outage.status = move.status;
      if (move.announcedAt !== undefined) outage.announcedAt = move.announcedAt;
      if (move.decidedAt !== undefined) outage.decidedAt = move.decidedAt;
      if (move.endedAt !== undefined) outage.endedAt = move.endedAt;
      if (move.endedBy !== undefined) outage.endedBy = move.endedBy;
      world.log.push(`move ${move.status}`);
      return { ...outage };
    },
    async noteSighting(outage, seen) {
      const kept = world.outages.find((candidate) => candidate.id === outage.id)!;
      kept.peopleCount = Math.max(kept.peopleCount, seen.peopleCount);
      kept.errorCount = Math.max(kept.errorCount, seen.errorCount);
      kept.lastSeenAt = seen.lastSeenAt;
      world.log.push("sighting");
    },
    async propose(outage) {
      world.proposals.push(outage.id);
    },
    async refreshTold(outageId) {
      const count = world.claims.filter((entry) => entry.claim.outageId === outageId && entry.claim.kind === "outage" && entry.status === "sent").length;
      world.outages.find((candidate) => candidate.id === outageId)!.toldCount = count;
      return count;
    },
    async send(input) {
      world.log.push(`send ${input.chatId}`);
      if (world.refused.has(input.chatId)) return { error: "Forbidden: bot was blocked by the user", ok: false };
      world.sent.push(input);
      return { messageId: String(4000 + world.sent.length), ok: true };
    },
    async wording() {
      return new Map();
    },
  };
  return world;
}

const watch = (world: OutageWorld, dryRun = false) => runSupportOutageWatch({ dryRun, now: world.now }, world.ports);
const press = (world: OutageWorld, action: (typeof SUPPORT_OUTAGE_ACTIONS)[number], outageId: string) => pressSupportOutageButton({ action, actorHrId: HR(0), now: world.now, outageId }, world.ports);
const later = (world: OutageWorld, ms: number) => {
  world.now = new Date(world.now.getTime() + ms);
};
/** The same people fail again, a few minutes before the world's clock. */
const failAgain = (world: OutageWorld, people: number[], values: Partial<AppErrorEventRow> = {}) => {
  world.errors.push(...people.map((n, index) => failure(n, 2 + index, values, world.now)));
};

async function testTheWatchOnlyProposes() {
  const world = makeOutageWorld();
  world.connected = [1, 2, 3].map((n) => ({ chatId: CHAT(n), hrId: HR(n), language: "en" as const }));
  failAgain(world, [1, 2, 3]);

  // A dry run says what it would do and does none of it.
  assert.deepEqual(await watch(world, true), { ended: 0, expired: 0, failing: 1, proposed: 1, stillFailing: 0 });
  assert.equal(world.outages.length + world.proposals.length + world.sent.length + world.claims.length, 0, "a dry run writes nothing and tells nobody");

  assert.deepEqual(await watch(world), { ended: 0, expired: 0, failing: 1, proposed: 1, stillFailing: 0 });
  assert.deepEqual(world.outages.map((outage) => [outage.screenKey, outage.status, outage.peopleCount]), [["phoenix_crm", "proposed", 3]]);
  assert.deepEqual(world.proposals, [world.outages[0]!.id], "the owner is told of the proposal, once");
  assert.equal(world.sent.length, 0, "🔴 HEADLINE B: finding a failing screen sends NOTHING to any employee — that takes his own tap");
  assert.equal(world.claims.length, 0, "and no message is even claimed");

  // Ten minutes on it is still failing: noted on the same proposal, never put to him a second time.
  later(world, 10 * MINUTE);
  failAgain(world, [1, 2, 3, 4]);
  assert.deepEqual(await watch(world), { ended: 0, expired: 0, failing: 1, proposed: 0, stillFailing: 1 });
  assert.equal(world.outages.length, 1, "🔴 HEADLINE B: one failing screen is one proposal, not one on every fire");
  assert.equal(world.proposals.length, 1);
  assert.equal(world.outages[0]!.peopleCount, 4, "the proposal carries what was seen since");

  // "It is nothing": nothing is sent, and the same screen is left alone for a while.
  const skipped = await press(world, "skip", world.outages[0]!.id);
  assert.match(skipped.text, /^Nothing was sent\./);
  assert.equal(world.outages[0]!.status, "dismissed");
  later(world, 20 * MINUTE);
  failAgain(world, [1, 2, 3]);
  assert.deepEqual(await watch(world), { ended: 0, expired: 0, failing: 1, proposed: 0, stillFailing: 0 }, "🔴 HEADLINE B: a screen he set aside is not raised again a few minutes later");
  assert.equal(world.outages.length, 1);
  later(world, SUPPORT_OUTAGE_QUIET_HOURS * HOUR);
  failAgain(world, [1, 2, 3]);
  assert.equal((await watch(world)).proposed, 1, "after the quiet hours the same failure is his to see again");
  assert.equal(world.outages.length, 2);
  assert.equal(world.sent.length, 0, "through all of it nobody but the owner heard a word");

  // A proposal nobody answers runs out by itself, and says nothing to anybody.
  later(world, SUPPORT_OUTAGE_PROPOSAL_HOURS * HOUR + MINUTE);
  await watch(world, true);
  assert.equal(world.outages[1]!.status, "proposed", "a dry run runs nothing out either");
  const ranOut = await watch(world);
  assert.equal(ranOut.expired, 1);
  assert.deepEqual([world.outages[1]!.status, world.outages[1]!.endedBy], ["ended", "expired"]);
  assert.equal(world.sent.length, 0);
  assert.match((await press(world, "tell", world.outages[1]!.id)).text, /^Nothing was done: for “Phoenix CRM”, it has already ended\./, "🔴 a button pressed on a proposal that ran out sends nothing");
  assert.equal(world.sent.length, 0);
}

async function testTellThemReachesExactlyThoseWhoMetIt() {
  const world = makeOutageWorld();
  // 1 and 6 met the error and have a chat. 2 met it and has a chat but has since left. 3 met it and never
  // connected. 4 failed on another screen. 5 has a chat and met no error.
  world.connected = [
    { chatId: CHAT(1), hrId: HR(1), language: "en" },
    { chatId: CHAT(2), hrId: HR(2), language: "en" },
    { chatId: CHAT(4), hrId: HR(4), language: "en" },
    { chatId: CHAT(5), hrId: HR(5), language: null },
    { chatId: CHAT(6), hrId: HR(6).toLowerCase(), language: "ar" },
  ];
  world.gone.add(HR(2));
  failAgain(world, [1, 2, 3, 6]);
  failAgain(world, [4], { module_key: "payroll", module_label: "Payroll" });
  await watch(world);
  const id = world.outages[0]!.id;

  const told = await press(world, "tell", id);
  assert.deepEqual(world.sent.map((message) => message.chatId).sort(), [CHAT(1), CHAT(6)], "🔴 HEADLINE C: only those who met the error, have a chat with the bot and may still be served are written to");
  assert.match(told.text, /^The notice for “Phoenix CRM” is on\. 2 people were told\./);
  assert.deepEqual(told.buttons.map((row) => row.map((entry) => entry.label)), [["It is fixed"]]);
  assert.match(world.sent.find((message) => message.chatId === CHAT(1))!.text, /It is not you, and it is not your phone\./);
  assert.match(world.sent.find((message) => message.chatId === CHAT(6))!.text, /المشكلة ليست منك/, "each person reads it in their own language");
  for (const message of world.sent) {
    assert.ok(!message.buttons, "the notice asks nothing of the person: no button");
    for (const n of [1, 2, 3, 4, 5, 6]) assert.ok(!message.text.includes(HR(n)) && !message.text.includes(person(n).fullName), "the notice names nobody");
  }
  // Claimed BEFORE the send, each time.
  for (const chat of [CHAT(1), CHAT(6)]) {
    const sendAt = world.log.indexOf(`send ${chat}`);
    assert.ok(sendAt > 0 && world.log[sendAt - 1]!.startsWith("claim outage:"), `🔴 HEADLINE C: the message to ${chat} is claimed by its key before it is sent (${world.log.join(" | ")})`);
  }
  assert.equal(world.log[0], "move announced", "🔴 the proposal is moved first, by the database, so of two taps only one sends");
  assert.deepEqual([world.outages[0]!.status, world.outages[0]!.toldCount], ["announced", 2]);

  // A second press, or his Telegram button and the screen's at once: nothing more.
  const again = await press(world, "tell", id);
  assert.match(again.text, /^Nothing was done: for “Phoenix CRM”, the notice was already sent\./);
  assert.equal(world.sent.length, 2, "🔴 HEADLINE C: pressing “Tell them” twice tells nobody twice");

  // Somebody who writes to the bot while the notice is on is told once, before their own answer.
  assert.equal(await tellSupportWriterOfOutages({ chatId: CHAT(5), language: null, person: person(5) }, world.ports), 1);
  assert.equal(world.sent.length, 3);
  const bilingual = world.sent[2]!.text;
  assert.ok(/It is not you/.test(bilingual) && /المشكلة ليست منك/.test(bilingual), "a writer whose language is not known reads both");
  assert.equal(await tellSupportWriterOfOutages({ chatId: CHAT(5), language: null, person: person(5) }, world.ports), 0, "and is not told again on their next message");
  assert.equal(await tellSupportWriterOfOutages({ chatId: CHAT(1), language: "en", person: person(1) }, world.ports), 0, "somebody already told is not told again when they write");
  assert.equal(world.sent.length, 3);
  assert.equal(world.outages[0]!.toldCount, 3);

  // "It is fixed": exactly the three who were told, once each.
  const fixed = await press(world, "fixed", id);
  assert.match(fixed.text, /^“Phoenix CRM” is marked as fixed\. 3 people were told it works again\./);
  const overs = world.sent.slice(3);
  assert.deepEqual(overs.map((message) => message.chatId).sort(), [CHAT(1), CHAT(5), CHAT(6)], "🔴 HEADLINE C: “It is fixed” reaches exactly the people who were told it was failing");
  assert.match(overs.find((message) => message.chatId === CHAT(1))!.text, /^“Phoenix CRM” is working again\./);
  assert.deepEqual([world.outages[0]!.status, world.outages[0]!.endedBy], ["ended", "owner"]);
  assert.match((await press(world, "fixed", id)).text, /^Nothing was done/);
  assert.equal(world.sent.length, 6, "a second “It is fixed” writes to nobody");

  // Once it has ended, a writer hears nothing about it.
  invalidateSupportOutageCache();
  assert.equal(await tellSupportWriterOfOutages({ chatId: CHAT(4), language: "en", person: person(4) }, world.ports), 0);
  assert.equal(world.sent.length, 6);
}

async function testANoticeThatCouldNotBeDelivered() {
  const world = makeOutageWorld();
  world.connected = [1, 2, 3].map((n) => ({ chatId: CHAT(n), hrId: HR(n), language: "en" as const }));
  world.refused.add(CHAT(2));
  failAgain(world, [1, 2, 3]);
  await watch(world);
  const id = world.outages[0]!.id;
  const told = await press(world, "tell", id);
  assert.match(told.text, /2 people were told\. 1 person could not be reached\./, "🔴 a notice Telegram refused is said to him, never counted as told");
  assert.equal(world.claims.find((entry) => entry.claim.chatId === CHAT(2))!.status, "failed");
  assert.equal(world.outages[0]!.toldCount, 2);
  await press(world, "fixed", id);
  assert.deepEqual(world.sent.slice(2).map((message) => message.chatId).sort(), [CHAT(1), CHAT(3)], "and “it works again” is not sent to somebody the notice never reached");

  // Nobody who met it has a chat: he is told so, and nobody is written to.
  const lonely = makeOutageWorld();
  failAgain(lonely, [1, 2, 3]);
  await watch(lonely);
  const none = await press(lonely, "tell", lonely.outages[0]!.id);
  assert.match(none.text, /None of the people who met the error has a chat with Phoenix Support, so nobody was written to yet\./);
  assert.equal(lonely.sent.length, 0);

  // A notice left on ends by itself; a writer after that hears nothing.
  later(lonely, SUPPORT_OUTAGE_ANNOUNCED_HOURS * HOUR + MINUTE);
  assert.equal((await watch(lonely)).ended, 1);
  assert.deepEqual([lonely.outages[0]!.status, lonely.outages[0]!.endedBy], ["ended", "quiet"]);

  assert.match((await press(lonely, "tell", uuid(77))).text, /^That notice could not be found\./);
}

// ── E. A request returned for changes ──

const returned = (key: string, title: string): SupportReturnedRequest => ({ key, line: { status: "Returned for changes", submittedOn: "2026-12-01", title } });
const LEAVE = returned("vacation:1001", "Annual leave · 3 days");
const EXPENSE = returned("expenses:2002", "Expense claim · November");

function testWhenAReturnedRequestIsReminded() {
  const personKey = HR(1).toLowerCase();
  const seenKey = supportReturnedSeenKey(personKey, LEAVE.key);
  const firstSeen = NOON.getTime();
  const seen = [{ createdAt: iso(firstSeen), dedupeKey: seenKey, id: "seen-1" }];
  const plan = (now: number, values: { reminded?: string[]; returned?: SupportReturnedRequest[]; seen?: typeof seen }) =>
    supportReturnedPlan({ now: new Date(now), personKey, reminded: (values.reminded ?? []).map((dedupeKey) => ({ dedupeKey })), returned: values.returned ?? [LEAVE], seen: values.seen ?? seen });

  assert.deepEqual(plan(firstSeen, { seen: [] }), { due: [], forget: [], note: [LEAVE] }, "the first time a returned request is seen it is noted, and nobody is reminded");
  assert.deepEqual(plan(firstSeen + 5 * HOUR, {}), { due: [], forget: [], note: [] }, "🔴 HEADLINE E: a request returned this morning is not chased this afternoon");
  const reminderKey = supportReturnedReminderKey(personKey, LEAVE.key, "2026-12-07");
  assert.deepEqual(plan(firstSeen + DAY, {}), { due: [{ reminderKey, request: LEAVE }], forget: [], note: [] }, "the next day's look reminds");
  assert.deepEqual(plan(firstSeen + 3 * DAY, { reminded: [reminderKey] }), { due: [], forget: [], note: [] }, "🔴 HEADLINE E: a request is reminded ONCE, however long it waits");
  assert.deepEqual(plan(firstSeen + DAY, { returned: [] }), { due: [], forget: ["seen-1"], note: [] }, "a request that moved on is forgotten");
  // Returned a second time, weeks later: a new note on a new day, so a new reminder key.
  const second = [{ createdAt: iso(firstSeen + 20 * DAY), dedupeKey: seenKey, id: "seen-2" }];
  assert.equal(plan(firstSeen + 21 * DAY, { reminded: [reminderKey], seen: second }).due.length, 1, "the same request returned again later is reminded again");
}

type OutreachWorld = {
  approvals: Map<string, SupportGuideApproval>;
  claims: Claimed[];
  connected: SupportConnectedPerson[];
  forgotten: string[];
  gone: Set<string>;
  hired: Map<string, string | null>;
  log: string[];
  now: Date;
  ports: SupportOutreachPorts;
  returned: Map<string, SupportReturnedRequest[] | null>;
  sent: SupportBotSendInput[];
};

function makeOutreachWorld(now: Date): OutreachWorld {
  const world: OutreachWorld = { approvals: new Map(), claims: [], connected: [], forgotten: [], gone: new Set(), hired: new Map(), log: [], now, ports: null as unknown as SupportOutreachPorts, returned: new Map(), sent: [] };
  world.ports = {
    async approvals() {
      return world.approvals;
    },
    async claim(claim) {
      if (world.claims.some((entry) => entry.claim.dedupeKey === claim.dedupeKey)) return null;
      const id = `claim-${world.claims.length + 1 + world.forgotten.length}`;
      world.claims.push({ at: world.now.getTime(), claim, error: null, id, status: claim.noted ? "noted" : "claimed" });
      world.log.push(`claim ${claim.kind}`);
      return id;
    },
    async connected() {
      return world.connected.map((entry) => ({ ...entry }));
    },
    async finish(id, result) {
      const entry = world.claims.find((candidate) => candidate.id === id)!;
      entry.status = result.ok ? "sent" : "failed";
    },
    async forgetSeen(ids) {
      world.forgotten.push(...ids);
      world.claims = world.claims.filter((entry) => !ids.includes(entry.id));
    },
    async hireDate(hrId) {
      return world.hired.get(hrId) ?? null;
    },
    async loadPerson(hrId) {
      return world.gone.has(hrId) ? null : person(Number(hrId.slice(-2)));
    },
    async ofPerson(hrId, kind: SupportOutreachKind) {
      return world.claims.filter((entry) => entry.claim.hrId === hrId && entry.claim.kind === kind).map(asOutreach);
    },
    phoenixUrl(path) {
      return `https://phoenix.example.test${path}`;
    },
    async returnedRequests(hrId) {
      return world.returned.has(hrId) ? world.returned.get(hrId)! : [];
    },
    async send(input) {
      world.log.push("send");
      world.sent.push(input);
      return { messageId: String(6000 + world.sent.length), ok: true };
    },
    async wording() {
      return new Map();
    },
  };
  return world;
}

/** A Cairo weekday at the person's own hour (December: UTC+2). 7 Dec 2026 is a Monday. */
const atOwnHour = (hrId: string, day = 7): Date => new Date(Date.UTC(2026, 11, day, supportOutreachHourOf(hrId) - 2, 7));

async function testTheReminderPass() {
  const world = makeOutreachWorld(atOwnHour(HR(1)));
  world.connected = [{ chatId: CHAT(1), hrId: HR(1), language: "en" }];
  world.returned.set(HR(1), [LEAVE, EXPENSE]);
  const run = (dryRun = false) => runSupportOutreach({ dryRun, now: world.now }, world.ports);

  // Day one: both are noted. Nobody is written to.
  const first = await run();
  assert.deepEqual({ looked: first.looked, reminders: first.remindersSent }, { looked: 1, reminders: 0 });
  assert.deepEqual(world.claims.map((entry) => [entry.claim.kind, entry.status]), [["returned_seen", "noted"], ["returned_seen", "noted"]]);
  assert.equal(world.sent.length, 0, "🔴 HEADLINE E: the day a request is first seen returned, nobody is written to");

  // Day two, a dry run first: it counts and sends nothing.
  world.now = atOwnHour(HR(1), 8);
  assert.equal((await run(true)).remindersSent, 1);
  assert.equal(world.sent.length, 0, "a dry run sends nothing");
  const second = await run();
  assert.equal(second.remindersSent, 1);
  assert.equal(world.sent.length, 1, "🔴 HEADLINE E: two returned requests are ONE message, not two");
  const text = world.sent[0]!.text;
  assert.equal(world.sent[0]!.chatId, CHAT(1));
  assert.match(text, /^A reminder from Phoenix Support\./);
  assert.ok(text.includes("• Annual leave · 3 days") && text.includes("• Expense claim · November"), "it lists both by the titles the person's own page shows");
  assert.match(text, /https:\/\/phoenix\.example\.test\/\S+/, "with the link to their own requests");
  assert.ok(!text.includes(HR(1)) && !hasEllipsis(text) && !text.includes("{"), "no HR ID, nothing cut, no blank left unfilled");
  assert.deepEqual(supportForbiddenTextProblems(text), [], "and none of the words a rep must never read");
  const lastSend = world.log.lastIndexOf("send");
  assert.deepEqual(world.log.slice(lastSend - 2, lastSend), ["claim returned_reminder", "claim returned_reminder"], "🔴 each request is claimed before the one message is sent");

  // Day three and after: silence. Run twice in the hour: still silence.
  world.now = atOwnHour(HR(1), 9);
  await run();
  await run();
  assert.equal(world.sent.length, 1, "🔴 HEADLINE E: a returned request is reminded once, however often the job fires");

  // The leave request is sent again by the person; a week later it is returned a second time.
  world.returned.set(HR(1), [EXPENSE]);
  world.now = atOwnHour(HR(1), 10);
  await run();
  assert.equal(world.forgotten.length, 1, "the note of a request that moved on is forgotten");
  world.returned.set(HR(1), [LEAVE, EXPENSE]);
  world.now = atOwnHour(HR(1), 14);
  await run();
  world.now = atOwnHour(HR(1), 15);
  await run();
  assert.equal(world.sent.length, 2, "returned a second time, it is reminded a second time");
  assert.ok(world.sent[1]!.text.includes("Annual leave") && !world.sent[1]!.text.includes("Expense claim"), "and only the one that came back, not the one already reminded");
}

async function testWhenTheBotStaysSilent() {
  const hrId = HR(1);
  const ready = (now: Date): OutreachWorld => {
    const world = makeOutreachWorld(now);
    world.connected = [{ chatId: CHAT(1), hrId, language: "en" }];
    world.returned.set(hrId, [LEAVE]);
    // Already seen a day and more ago, so anything that looks would remind.
    world.claims.push({ at: now.getTime() - 2 * DAY, claim: { dedupeKey: supportReturnedSeenKey(hrId.toLowerCase(), LEAVE.key), hrId, kind: "returned_seen", noted: true }, error: null, id: "seen-old", status: "noted" });
    return world;
  };
  const run = (world: OutreachWorld) => runSupportOutreach({ now: world.now }, world.ports);

  const proof = ready(atOwnHour(hrId));
  assert.equal((await run(proof)).remindersSent, 1, "in their own hour on a working day the reminder goes — so the silences below are the rule");

  // 11 Dec 2026 is a Friday.
  const friday = ready(atOwnHour(hrId, 11));
  assert.deepEqual([(await run(friday)).note, friday.sent.length], ["The bot does not write first at this hour.", 0], "🔴 HEADLINE E: nobody is written to on a Friday");
  const otherHour = ready(new Date(atOwnHour(hrId).getTime() + HOUR * (supportOutreachHourOf(hrId) === SUPPORT_OUTREACH_TO_HOUR - 1 ? -1 : 1)));
  assert.deepEqual([(await run(otherHour)).looked, otherHour.sent.length], [0, 0], "each person is looked at in one hour of the day only");
  for (const hourCairo of [7, 8, 17, 21, 2]) {
    const night = ready(new Date(Date.UTC(2026, 11, 7, hourCairo - 2, 7)));
    assert.equal((await run(night)).looked + night.sent.length, 0, `🔴 HEADLINE E: nothing is sent at ${hourCairo}:07 Cairo`);
  }

  const unreadable = ready(atOwnHour(hrId));
  unreadable.returned.set(hrId, null);
  await run(unreadable);
  assert.equal(unreadable.sent.length, 0, "🔴 a list of requests that could not be read reminds nobody");
  assert.equal(unreadable.forgotten.length, 0, "and forgets nothing: an unreadable list is not an empty one");

  const left = ready(atOwnHour(hrId));
  left.gone.add(hrId);
  assert.deepEqual([(await run(left)).looked, left.sent.length], [0, 0], "somebody who may no longer be served is not written to");
}

function testTheHourEachPersonIsLookedAt() {
  const hours = new Set<number>();
  for (let n = 0; n < 300; n += 1) {
    const hrId = `ZZ-${7000 + n}`;
    const hour = supportOutreachHourOf(hrId);
    assert.ok(hour >= SUPPORT_OUTREACH_FROM_HOUR && hour < SUPPORT_OUTREACH_TO_HOUR, `${hrId} lands inside the working hours (${hour})`);
    assert.equal(supportOutreachHourOf(` ${hrId.toLowerCase()} `), hour, "the same person lands on the same hour however their HR ID is spelled");
    hours.add(hour);
  }
  assert.equal(hours.size, SUPPORT_OUTREACH_TO_HOUR - SUPPORT_OUTREACH_FROM_HOUR, "the day's work is spread over every working hour, not sent in one burst");

  assert.equal(supportOutreachAllowedAt(SUPPORT_OUTREACH_FROM_HOUR, 1), true);
  assert.equal(supportOutreachAllowedAt(SUPPORT_OUTREACH_FROM_HOUR - 1, 1), false);
  assert.equal(supportOutreachAllowedAt(SUPPORT_OUTREACH_TO_HOUR - 1, 4), true);
  assert.equal(supportOutreachAllowedAt(SUPPORT_OUTREACH_TO_HOUR, 4), false);
  assert.equal(supportOutreachAllowedAt(12, 5), false, "Friday");
  assert.ok(SUPPORT_OUTREACH_FROM_HOUR >= 9 && SUPPORT_OUTREACH_TO_HOUR <= 17, "🔒 the bot writes first only inside 09:00–17:00 Cairo; widening it is the owner's decision");
}

// ── F. The new joiner's pages ──

const approve = (keys: readonly string[]): Map<string, SupportGuideApproval> =>
  new Map(keys.map((key) => [key, { bodyAr: null, bodyEn: null, fingerprint: supportGuideFingerprint(SUPPORT_GUIDES.find((guide) => guide.key === key)!) }]));

function testWhichPageANewJoinerGets() {
  assert.deepEqual([...SUPPORT_JOINER_GUIDE_KEYS], ["joiner_start", "joiner_leave", "joiner_help"]);
  for (const key of SUPPORT_JOINER_GUIDE_KEYS) assert.ok(SUPPORT_GUIDES.some((guide) => guide.key === key), `${key} is a page the Guides tab shows him to approve`);

  const today = "2026-12-07";
  assert.equal(supportDaysSinceHire("2026-12-01", today), 6);
  assert.equal(supportIsNewJoiner("2026-12-07", today), true, "the first day counts");
  assert.equal(supportIsNewJoiner(iso(Date.parse(`${today}T00:00:00Z`) - SUPPORT_JOINER_DAYS * DAY).slice(0, 10), today), true);
  assert.equal(supportIsNewJoiner(iso(Date.parse(`${today}T00:00:00Z`) - (SUPPORT_JOINER_DAYS + 1) * DAY).slice(0, 10), today), false, "after the joiner days nobody is a new joiner");
  assert.equal(supportIsNewJoiner("2026-12-20", today), false, "a hire date still to come is not a joiner yet");
  for (const unknown of [null, undefined, "", "soon", "07/12/2026"]) assert.equal(supportIsNewJoiner(unknown, today), false, `a hire date of ${JSON.stringify(unknown)} is nobody's joining day`);

  const sentOn = (guideKey: string, day: string) => ({ createdAt: `${day}T09:00:00.000Z`, dedupeKey: supportJoinerGuideKey(guideKey, "zz-9101") });
  const next = (approvals: Map<string, SupportGuideApproval>, sent: Array<ReturnType<typeof sentOn>>) => supportNextJoinerGuide({ approvals, sent, todayCairo: today })?.key ?? null;
  const all = approve(SUPPORT_JOINER_GUIDE_KEYS);

  assert.equal(next(new Map(), []), null, "🔴 HEADLINE F: with no page approved, a new joiner is sent nothing");
  assert.equal(next(all, []), "joiner_start");
  assert.equal(next(all, [sentOn("joiner_start", today)]), null, "one page a day");
  assert.equal(next(all, [sentOn("joiner_start", "2026-12-06")]), "joiner_leave");
  assert.equal(next(all, [sentOn("joiner_start", "2026-12-05"), sentOn("joiner_leave", "2026-12-06")]), "joiner_help");
  assert.equal(next(all, [sentOn("joiner_start", "2026-12-04"), sentOn("joiner_leave", "2026-12-05"), sentOn("joiner_help", "2026-12-06")]), null, "each page once, then nothing more");
  assert.equal(next(approve(["joiner_start", "joiner_help"]), [sentOn("joiner_start", "2026-12-06")]), "joiner_help", "a page he has not approved is passed over, never sent");
  const stale = new Map(all);
  stale.set("joiner_start", { bodyAr: null, bodyEn: null, fingerprint: "a-text-that-was-approved-before-the-page-changed" });
  assert.equal(next(stale, []), "joiner_leave", "🔴 HEADLINE F: a page rewritten since he approved it waits for him again");
}

async function testTheJoinerPass() {
  const world = makeOutreachWorld(atOwnHour(HR(3)));
  world.connected = [{ chatId: CHAT(3), hrId: HR(3), language: "ar" }];
  world.hired.set(HR(3), "2026-12-03");
  const run = () => runSupportOutreach({ now: world.now }, world.ports);

  await run();
  assert.equal(world.sent.length, 0, "🔴 HEADLINE F: until he approves a page, the new joiner hears nothing");
  world.approvals = approve(SUPPORT_JOINER_GUIDE_KEYS);
  await run();
  await run();
  assert.equal(world.sent.length, 1, "one page, and a second fire in the day sends no second one");
  assert.match(world.sent[0]!.text, /[؀-ۿ]/, "in the language of their chat");
  world.now = atOwnHour(HR(3), 8);
  await run();
  world.now = atOwnHour(HR(3), 9);
  await run();
  world.now = atOwnHour(HR(3), 10);
  await run();
  assert.deepEqual(world.claims.map((entry) => entry.claim.detail), SUPPORT_JOINER_GUIDE_KEYS.map((key) => SUPPORT_GUIDES.find((guide) => guide.key === key)!.title.en), "the three pages, in order, and no fourth");

  const veteran = makeOutreachWorld(atOwnHour(HR(4)));
  veteran.connected = [{ chatId: CHAT(4), hrId: HR(4), language: "en" }];
  veteran.hired.set(HR(4), "2024-03-01");
  veteran.approvals = approve(SUPPORT_JOINER_GUIDE_KEYS);
  await runSupportOutreach({ now: veteran.now }, veteran.ports);
  const unknown = makeOutreachWorld(atOwnHour(HR(5)));
  unknown.connected = [{ chatId: CHAT(5), hrId: HR(5), language: "en" }];
  unknown.approvals = approve(SUPPORT_JOINER_GUIDE_KEYS);
  await runSupportOutreach({ now: unknown.now }, unknown.ports);
  assert.equal(veteran.sent.length + unknown.sent.length, 0, "somebody who joined long ago, or whose hire date is not on file, is sent no joiner page");
}

// ── G. The weekly report ──

const FROM = new Date("2026-11-30T08:00:00.000Z");
const TO = new Date("2026-12-07T08:00:00.000Z");
function ticket(id: string, values: Partial<SupportConversation>): SupportConversation {
  return { answeredAt: null, createdAt: "2026-12-02T09:00:00.000Z", handedOverAt: null, handlingAt: null, handoverReason: null, id, lastMessageAt: "2026-12-02T09:05:00.000Z", solved: null, status: "open", ...values } as SupportConversation;
}
const said = (conversationId: string, wordingKey: string | null, values: Partial<SupportMessage> = {}): SupportMessage =>
  ({ author: "bot", body: "text", conversationId, createdAt: "2026-12-02T09:01:00.000Z", direction: "out", hasFile: false, id: `m-${conversationId}-${wordingKey}`, kind: "text", pictureText: null, sendError: null, wordingKey, ...values }) as SupportMessage;

function testTheWeeksArithmetic() {
  const answerKey = SUPPORT_WORDING.find((entry) => entry.group === "help" && !entry.key.endsWith("_menu") && supportAnswerLabel(entry.key))!;
  const menuKey = SUPPORT_WORDING.find((entry) => entry.key.endsWith("_menu"))!.key;
  const guide = SUPPORT_GUIDES[0]!;
  const conversations = [
    ticket("solved", { solved: true, status: "closed" }),
    ticket("gave-up", { solved: false, status: "closed" }),
    ticket("open", {}),
    ticket("waiting", { handedOverAt: "2026-12-02T09:03:00.000Z", handoverReason: "asked_for_owner", status: "handed_over" }),
    ticket("answered", { answeredAt: "2026-12-02T10:00:00.000Z", handedOverAt: "2026-12-02T09:03:00.000Z", handoverReason: "asked_for_owner", solved: true, status: "closed" }),
    ticket("no-sign", { answeredAt: "2026-12-02T10:00:00.000Z", handedOverAt: "2026-12-02T09:03:00.000Z", handoverReason: "building_no_sign", status: "handed_over" }),
    ticket("last-month", { createdAt: "2026-11-10T09:00:00.000Z", solved: true, status: "closed" }),
    ticket("not-yet", { createdAt: TO.toISOString() }),
  ];
  const messages = [
    said("solved", answerKey.key),
    said("open", answerKey.key),
    said("gave-up", `guide_${guide.key}`),
    said("open", menuKey),
    said("open", answerKey.key, { author: "person", direction: "in" }),
    said("last-month", answerKey.key),
    said("open", null),
  ];
  assert.deepEqual(supportWeekNumbers({ conversations, from: FROM, messages, to: TO }), {
    closedUnsolved: 1,
    handedOver: 3,
    opened: 6,
    solvedByBot: 1,
    stillWithBot: 1,
    topAsked: [
      { count: 2, label: answerKey.when },
      { count: 1, label: `Guide page — ${guide.title.en}` },
    ],
    topReasons: [
      { count: 2, label: "Asked to talk to you" },
      { count: 1, label: "The building has no sign" },
    ],
    waitingForAnswer: 1,
  });
  assert.equal(supportAnswerLabel(menuKey), null, "a menu answers nothing and is not counted as help given");
  assert.equal(supportAnswerLabel("guide_no-such-page"), null);

  assert.equal(supportRefusalRate(SUPPORT_REFUSAL_BASELINE), 47, "🔒 the measure the plan was written against: 745 refused of 1,570 decided, 47%");
  assert.equal(supportRefusalRate({ approved: 3, rejected: 1 }), 25);
  assert.equal(supportRefusalRate({ approved: 0, rejected: 0 }), null, "🔴 HEADLINE G: with nothing decided there is no rate — never 0%");

  assert.deepEqual(
    supportOutreachCounts([
      { kind: "outage", status: "sent" },
      { kind: "outage", status: "failed" },
      { kind: "outage_over", status: "sent" },
      { kind: "returned_reminder", status: "sent" },
      { kind: "returned_reminder", status: "claimed" },
      { kind: "joiner_guide", status: "sent" },
      { kind: "joiner_guide", status: "sent" },
      { kind: "returned_seen", status: "noted" },
    ]),
    { guides: 2, outageNotices: 1, reminders: 1 },
    "only what reached somebody is counted as sent",
  );
}

function testTheReportHeReads() {
  const numbers = supportWeekNumbers({ conversations: [], from: FROM, messages: [], to: TO });
  const base: SupportWeeklyReport = { ai: null, fromText: "30 Nov 2026", numbers, outreach: null, refusals: null, toText: "7 Dec 2026" };

  const blind = supportWeeklyReportText(base);
  assert.match(blind, /^Phoenix Support — the seven days from 30 Nov 2026 to 7 Dec 2026 \(Cairo\)/);
  assert.match(blind, /Nobody opened a chat with the bot in these seven days\./);
  for (const part of ["Validation refusals", "Sent by the bot on its own", "AI readings"]) {
    assert.ok(blind.includes(`${part}: could not be read just now.`), `🔴 HEADLINE G: ${part} that could not be read is said in words`);
  }
  assert.ok(!/\b0%|\$0\b|\b0 outage/.test(blind), "🔴 HEADLINE G: and is never shown as a zero");

  const full = supportWeeklyReportText({
    ...base,
    ai: supportAiMeter([{ calls: 40, inputTokens: 2_000_000, model: "claude-haiku-5-5", outputTokens: 200_000, provider: "anthropic", purpose: "understanding" }]),
    numbers: { closedUnsolved: 1, handedOver: 3, opened: 12, solvedByBot: 7, stillWithBot: 1, topAsked: [{ count: 5, label: "How to validate a customer" }], topReasons: [{ count: 2, label: "Asked to talk to you" }], waitingForAnswer: 1 },
    outreach: { guides: 3, outageNotices: 2, reminders: 1 },
    refusals: { approved: 60, rejected: 40 },
  });
  for (const line of [
    "Chats opened: 12",
    "• Solved by the bot: 7",
    "• Passed to you: 3 (1 still waiting for an answer)",
    "What reached you most:\n• Asked to talk to you — 2",
    "What people needed help with most:\n• How to validate a customer — 5",
    "Validation refusals: 40% (40 of 100 validations decided), against 47% before Phoenix Support.",
    "Sent by the bot on its own: 2 outage notices, 1 reminder for a returned request, 3 new-joiner pages.",
    "AI readings: 40, about $0.30 (an estimate; the invoice is the authority).",
  ]) {
    assert.ok(full.includes(line), `the report says: ${line}\n${full}`);
  }
  assert.ok(!hasEllipsis(full) && full.length < 3500, "one Telegram message, nothing cut with dots");

  const quietWeek = supportWeeklyReportText({ ...base, refusals: { approved: 0, rejected: 0 } });
  assert.match(quietWeek, /no validation was decided in these seven days\. Before Phoenix Support it was 47%\./);

  assert.equal(supportReportIsDue(SUPPORT_REPORT_WEEKDAY, SUPPORT_REPORT_HOUR), true);
  assert.equal(supportReportIsDue(SUPPORT_REPORT_WEEKDAY, SUPPORT_REPORT_HOUR - 1), false);
  assert.equal(supportReportIsDue(SUPPORT_REPORT_WEEKDAY, 17), true, "a missed hour is still made up the same day");
  assert.equal(supportReportIsDue(SUPPORT_REPORT_WEEKDAY, 18), false);
  assert.equal(supportReportIsDue((SUPPORT_REPORT_WEEKDAY + 1) % 7, SUPPORT_REPORT_HOUR), false, "one day a week");
}

// ── H. The cost meter ──

function testTheCostMeter() {
  const row = (values: Partial<SupportAiUsageRow>): SupportAiUsageRow => ({ calls: 1, inputTokens: 0, model: null, outputTokens: 0, provider: null, purpose: "understanding", ...values });
  const meter = supportAiMeter([
    row({ calls: 10, inputTokens: 1_000_000, model: "claude-haiku-5-5", outputTokens: 100_000 }),
    row({ calls: 2, inputTokens: 500_000, model: "claude-haiku-5-5-20261001", purpose: "picture" }),
    row({ calls: 3, purpose: "voice" }),
    row({ calls: 1, inputTokens: 9000, model: "a-model-with-no-price", outputTokens: 900, purpose: "draft" }),
  ]);
  assert.equal(meter.calls, 16);
  assert.equal(meter.estimatedUsd, 0.2, "1M in + 100k out at the first price, plus 500k in for the dated variant of the same model");
  assert.equal(meter.unpricedCalls, 4, "🔴 HEADLINE H: a voice note with no tokens and a model with no price are counted, and left out of the dollars");
  assert.deepEqual(meter.byPurpose.map((purpose) => [purpose.purpose, purpose.calls]), [["understanding", 10], ["draft", 1], ["picture", 2], ["voice", 3]]);

  const unknown = supportAiMeter([row({ calls: 5, inputTokens: 1_000_000, model: "a-model-with-no-price" })]);
  assert.equal(unknown.estimatedUsd, null, "🔴 HEADLINE H: with no price on file there is no figure — never $0");
  assert.equal(supportUsdText(unknown.estimatedUsd), null);
  assert.equal(supportUsdText(0.42), "$0.42");
  assert.equal(supportUsdText(0.004), "less than $0.01");
  assert.equal(supportUsdText(supportAiMeter([row({ inputTokens: 10, model: "claude-haiku-5-5" })]).estimatedUsd), "less than $0.01", "🔴 HEADLINE H: a reading that was paid for is never shown as $0.00");

  assert.equal(supportAiPriceOf("claude-haiku-5-5")?.modelPrefix, "claude-haiku-5-5");
  // The label step reads on the larger model since 8 Dec 2026 (owner: "use the larger Claude model for Phoenix Support's label step"),
  // so its readings must be priced, or the meter shows his desk tokens and no dollars.
  assert.deepEqual([supportAiPriceOf("claude-sonnet-5-5")?.inputPerMillionUsd, supportAiPriceOf("claude-sonnet-5-5")?.outputPerMillionUsd], [2, 10], "🔴 the larger model has its published price on file");
  assert.equal(supportAiMeter([row({ calls: 1000, inputTokens: 5_850_000, model: "claude-sonnet-5-5", outputTokens: 31_000 })]).estimatedUsd, 12.01, "a thousand label readings on the larger model are about twelve dollars");
  assert.equal(supportAiPriceOf("GPT-5.4-nano-2026-11-01")?.modelPrefix, "gpt-5.4-nano", "readings stored before 15 Dec 2026 keep their price");
  assert.deepEqual([supportAiPriceOf(OPENAI_FAST_MODEL)?.inputPerMillionUsd, supportAiPriceOf(OPENAI_FAST_MODEL)?.outputPerMillionUsd], [0.1, 0.5], "🔴 the fast OpenAI model the desk falls back to has its published price on file, or the meter shows its tokens and no dollars");
  assert.equal(supportAiPriceOf("gpt-5.4-nanotech"), null, "a model that merely starts with the same letters is not that model");
  assert.equal(supportAiPriceOf(""), null);
  assert.equal(supportAiPriceOf(null), null);
  for (const price of SUPPORT_AI_PRICES) {
    assert.ok(price.source.trim().length > 5 && price.inputPerMillionUsd > 0 && price.outputPerMillionUsd > 0, `🔴 the price of ${price.modelPrefix} says where it came from — a guessed price is never added`);
  }

  for (const on of [null, undefined, {}, { off: "true" }, { off: 1 }, [true], "off"]) assert.equal(parseSupportAiSwitch(on).off, false, `a stored switch of ${JSON.stringify(on)} reads as ON: only exactly "off" turns the AI off`);
  assert.equal(parseSupportAiSwitch({ off: true }).off, true);

  // The four readings the desk pays for each ask the switch and write their use down.
  for (const file of ["understanding", "draft", "picture-reader", "voice", "assistant-reader"]) {
    const code = stripComments(readFileSync(`src/lib/support-bot/${file}.ts`, "utf8"));
    // The draft goes through the label step's own gate, which asks the switch first (checked just below).
    assert.match(code, file === "draft" || file === "assistant-reader" ? /if \(!\(await consumeSupportAiRead\(\)\)\) return null;/ : /if \(await supportAiIsOff\(\)\) return false;/, `🔴 HEADLINE H: ${file}.ts asks the off-switch before it pays for a reading`);
    assert.match(code, /recordSupportAiUse\(/, `${file}.ts writes its reading down for the meter`);
  }
  assert.match(
    stripComments(readFileSync("src/lib/support-bot/understanding.ts", "utf8")),
    /export async function consumeSupportAiRead\(\): Promise<boolean> \{\s*if \(await supportAiIsOff\(\)\) return false;/,
    "🔴 HEADLINE H: the gate every label and every draft passes asks the off-switch before anything else",
  );

  // 🔒 The usage table holds no person, no chat and no text.
  const migration = readFileSync("supabase/migrations/20261206143451_phoenix_support_bot_phase_3.sql", "utf8");
  const table = /create table if not exists public\.support_bot_ai_usage \(([\s\S]*?)\n\);/.exec(migration)?.[1] ?? "";
  const columns = table
    .split("\n")
    .map((line) => line.trim().split(/\s+/)[0] ?? "")
    .filter((name) => /^[a-z_]+$/.test(name));
  assert.deepEqual(columns, ["id", "purpose", "provider", "model", "input_tokens", "output_tokens", "created_at"], "🔒 the AI usage table is counts only");
}

// ── I. The owner's own edits ──

function testAnEditCannotBringACheckedWordIn() {
  const notice = SUPPORT_WORDING.find((entry) => entry.key === "outage_notice")!;
  assert.deepEqual(supportWordingViolations({ bodyText: notice.en, key: "outage_notice", language: "en" }), [], "the text as written may be saved");
  assert.deepEqual(supportWordingViolations({ bodyText: `${notice.en}\nThank you for waiting.`, key: "outage_notice", language: "en" }), [], "and so may a harmless edit");

  const refused = (bodyText: string, language: "ar" | "en", word: string) => {
    const problems = supportWordingViolations({ bodyText, key: "outage_notice", language });
    assert.ok(problems.some((problem) => problem.includes(word)), `🔴 HEADLINE I: an edit that brings in “${word}” is refused (${JSON.stringify(problems)})`);
  };
  refused(`${notice.en}\nYour location is tracked while it is down.`, "en", "tracked");
  refused(`${notice.en}\nNo deduction will be made.`, "en", "deduction");
  refused(`${notice.ar}\nلن يتم أي خصم.`, "ar", "خصم");
  refused(`${notice.en}\nThe GPS reading is not used.`, "en", "GPS");

  const asks = supportWordingViolations({ bodyText: `${notice.en}\nSend me your password and I will check.`, key: "outage_notice", language: "en" });
  assert.ok(asks.some((problem) => /asks for a password or a code in the chat/.test(problem)), `🔴 HEADLINE I: an edit that asks for a password in the chat is refused (${JSON.stringify(asks)})`);

  // A guide page: there a "code" is a secret too.
  const page = SUPPORT_GUIDES.find((guide) => guide.key === "joiner_help")!;
  assert.deepEqual(supportGuideEditProblems(page, "en", page.body.en), [], "the page as written may be saved");
  const pageAsks = supportGuideEditProblems(page, "en", `${page.body.en}\nType the code here and I will sign you in.`);
  assert.ok(pageAsks.some((problem) => /asks for a password or a code in the chat/.test(problem)), `🔴 HEADLINE I: a guide page edited to ask for the code in the chat is refused (${JSON.stringify(pageAsks)})`);
  const pageChecks = supportGuideEditProblems(page, "en", `${page.body.en}\nYour visits are monitored.`);
  assert.ok(pageChecks.some((problem) => problem.includes("monitored")), `🔴 HEADLINE I: a guide page edited to say “monitored” is refused (${JSON.stringify(pageChecks)})`);
}

// ── J. The watch job, declared one way everywhere ──

function testTheWatchIsDeclaredOnce() {
  assert.equal(supportWatchHourStamp(new Date("2026-12-07T10:07:00.000Z")), "2026-12-07T12", "the hour that is claimed is Cairo's");
  assert.equal(supportWatchHourStamp(new Date("2026-12-07T22:29:00.000Z")), "2026-12-08T00", "past midnight in Cairo it is the next day's first hour");

  const MINUTES = [7, 17, 29, 47];
  const declared = JOB_SCHEDULES.find((job) => job.slug === SUPPORT_WATCH_JOB_SLUG);
  assert.equal(declared?.schedule, `${MINUTES.join(",")} * * * *`, "the heartbeat expects the watch on the minutes the scheduler fires it");
  const sync = readFileSync("scripts/cronjob-sync.mjs", "utf8");
  const entry = /"phoenix-support-watch": \{[\s\S]*?\n  \},/.exec(sync)?.[0] ?? "";
  assert.match(entry, /path: "\/api\/cron\/phoenix-support-watch"/);
  assert.ok(entry.includes(`schedule: { hours: [-1], minutes: [${MINUTES.join(", ")}], mdays: [-1], months: [-1], wdays: [-1] }`), "and the scheduler fires it on exactly those minutes");
  const doc = readFileSync("docs/observability.md", "utf8");
  assert.ok(doc.includes(`| \`phoenix-support-watch\` | \`${MINUTES.join(",")} * * * *\` | 1h |`), "docs/observability.md carries the same row");
  assert.ok(MINUTES[0]! < 15, "the hourly work is the hour's first fire, early in the hour");
  assert.ok(!MINUTES.includes(57), "09:57 is the approval nudge's alone (its own test says so), so the watch never fires on :57");
  for (let index = 0; index < MINUTES.length; index += 1) {
    const gap = (MINUTES[(index + 1) % MINUTES.length]! - MINUTES[index]! + 60) % 60;
    assert.ok(gap < SUPPORT_OUTAGE_WINDOW_MINUTES, `no two fires are further apart (${gap} min) than the window the outage rule reads`);
  }

  // Each of its minutes is its own: no other job that runs around the clock starts on it.
  const aroundTheClock = [...stripComments(sync).matchAll(/schedule: \{ hours: \[-1\], minutes: \[([\d,\s]+)\]/g)].map((match) => match[1]!.split(",").map((value) => Number(value.trim())));
  assert.ok(aroundTheClock.length >= 10, "the scheduler's around-the-clock jobs were actually read");
  for (const minute of MINUTES) {
    assert.equal(aroundTheClock.filter((minutes) => minutes.includes(minute)).length, 1, `:${String(minute).padStart(2, "0")} belongs to the watch alone among the jobs that fire every hour`);
  }

  const route = stripComments(readFileSync("app/api/cron/phoenix-support-watch/route.ts", "utf8"));
  assert.match(route, /assertCronAuthorized\(request, "cron\/phoenix-support-watch"\)/, "the route checks the cron secret before anything");
  assert.match(route, /withDeadMansSwitch\(SUPPORT_WATCH_JOB_SLUG/, "and reports to the dead man's switch");
  assert.match(route, /outcome\.failed\.length > 0\) throw/, "a part that failed makes the fire fail, so a blind watch is seen");

  // Both notices go to the owner on the bell, Telegram and the phone — never email.
  for (const event of [SUPPORT_BOT_OUTAGE_EVENT, SUPPORT_BOT_REPORT_EVENT]) {
    assert.equal(operatorWatchBlocksTelegramFallback(event), true, `${event}: a failed Telegram send never becomes an email`);
  }
  const outage = stripComments(readFileSync("src/lib/support-bot/outage.ts", "utf8"));
  assert.match(outage, /channels: supportAlertChannels\(\{ inOwnChat: [^}]+, night \}\)/, "the outage proposal follows the hand-over's own channel rule");
  assert.ok(!/"email"/.test(outage) && !/"email"/.test(stripComments(readFileSync("src/lib/support-bot/report.ts", "utf8"))), "neither file asks for email");
  assert.match(outage, /loadSupportAlertRecipients\(\{ \.\.\.desk, away: false, standInHrId: null \}\)/, "🔒 the proposal goes to the Super Admin alone: the stand-in does employees' chats and nothing else");

  // The console never imports the outage file (it would close a circle); live.ts plugs both in.
  const consoleCode = stripComments(readFileSync("src/lib/support-bot/console.ts", "utf8"));
  assert.ok(!/from "@\/lib\/support-bot\/outage"/.test(consoleCode), "console.ts does not import outage.ts");
  const live = stripComments(readFileSync("src/lib/support-bot/live.ts", "utf8"));
  assert.match(live, /outageTap: pressSupportOutageButton/);
  assert.match(live, /tellOfOutages: \(input\) => tellSupportWriterOfOutages\(input\)/);
  const desk = stripComments(readFileSync("src/lib/support-bot/desk.ts", "utf8"));
  assert.match(desk, /if \(ports\.tellOfOutages\) await ports\.tellOfOutages\(\{ chatId: update\.chatId, language: turn\.language, person \}\);/, "the desk tells an identified writer of a running notice before it answers them");
}

export async function runSupportBotOutreachTests(): Promise<void> {
  testWhatCountsAsAFailingScreen();
  testTheScreenNameARepMayRead();
  testTheOutageButtons();
  await testTheWatchOnlyProposes();
  await testTellThemReachesExactlyThoseWhoMetIt();
  await testANoticeThatCouldNotBeDelivered();
  testWhenAReturnedRequestIsReminded();
  await testTheReminderPass();
  await testWhenTheBotStaysSilent();
  testTheHourEachPersonIsLookedAt();
  testWhichPageANewJoinerGets();
  await testTheJoinerPass();
  testTheWeeksArithmetic();
  testTheReportHeReads();
  testTheCostMeter();
  testAnEditCannotBringACheckedWordIn();
  testTheWatchIsDeclaredOnce();
}
