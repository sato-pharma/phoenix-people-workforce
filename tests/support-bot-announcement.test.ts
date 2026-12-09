import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { operatorWatchBlocksTelegramFallback } from "../src/lib/notifications/operator-watch-channel-guard.ts";
import {
  SUPPORT_ANNOUNCEMENT,
  SUPPORT_ANNOUNCEMENT_CHANNELS,
  SUPPORT_ANNOUNCEMENT_FAILURES_PER_FIRE,
  SUPPORT_ANNOUNCEMENT_PER_FIRE,
  SUPPORT_PORTAL_PAGE,
  readSupportAnnouncementSwitch,
  supportAnnouncementFingerprint,
  supportAnnouncementHrIdFromKey,
  supportAnnouncementKey,
  supportAnnouncementKeyPrefix,
  supportAnnouncementNext,
} from "../src/lib/support-bot/announcement.ts";
import { runSupportAnnouncement, supportAnnouncementNotification, type SupportAnnouncementPorts } from "../src/lib/support-bot/announcement-live.ts";
import { SUPPORT_NO_TELEGRAM, SUPPORT_PRESS_START } from "../src/lib/support-bot/help-words.ts";
import { supportForbiddenTextProblems } from "../src/lib/support-bot/wording.ts";
import { stripComments } from "./support/comment-strip.ts";

// Phoenix Support — the announcement, the START line and the menu page (owner, 9 Dec 2026: "Add the START
// line", "Phoenix Support in the menu", "Release the announcement"). Four reps pressed Get help on 6–8 Dec
// and none of them reached the bot: Telegram shows START first, and nothing arrives until it is pressed.

/**
 * 🔴 THE TEXT HE APPROVES IS PINNED BY ITS FINGERPRINT. Changing one word of the announcement moves this,
 * and the saved approval on production names the old one, so the new text waits for him again. Update this
 * line only together with his approval of the new text.
 */
const APPROVED_FINGERPRINT = "50010f89b2de8189";

// A Wednesday, 11:00 Cairo (09:00 UTC): inside the hours the bot may write first.
const WORKING = new Date("2026-12-09T09:00:00.000Z");
// The same Wednesday, 20:00 Cairo.
const EVENING = new Date("2026-12-09T18:00:00.000Z");
// Friday 11 Dec 2026, 11:00 Cairo.
const FRIDAY = new Date("2026-12-11T09:00:00.000Z");

const FP = supportAnnouncementFingerprint();
const RELEASED = { fingerprint: FP, maxPeople: 30 };
/** Obviously fake HR ids — the repository is public. */
const PEOPLE = Array.from({ length: 20 }, (_, index) => `ZZ-${String(9100 + index)}`);

type World = {
  audienceReads: number;
  doneKeys: string[];
  failFor: Set<string>;
  sent: Array<{ hrId: string; key: string }>;
  stamped: Array<{ at: string; row: unknown }>;
  switchRow: unknown;
  throwFor: Set<string>;
};

function world(overrides: Partial<World> = {}): { ports: SupportAnnouncementPorts; state: World } {
  const state: World = { audienceReads: 0, doneKeys: [], failFor: new Set(), sent: [], stamped: [], switchRow: RELEASED, throwFor: new Set(), ...overrides };
  const ports: SupportAnnouncementPorts = {
    loadAudience: async () => {
      state.audienceReads += 1;
      return [...PEOPLE];
    },
    loadDoneKeys: async (prefix) => state.doneKeys.filter((key) => key.startsWith(prefix)),
    readSwitch: async () => state.switchRow,
    send: async (hrId, key) => {
      if (state.throwFor.has(hrId)) throw new Error(`provider down for ${hrId}`);
      state.sent.push({ hrId, key });
      return !state.failFor.has(hrId);
    },
    stampFinished: async (row, at) => {
      state.stamped.push({ at, row });
    },
  };
  return { ports, state };
}

function testTheTextAndItsFingerprint() {
  assert.equal(FP, APPROVED_FINGERPRINT, "🔴 the announcement's words changed: its saved approval no longer matches, so it waits for the owner again — update the pin only with his approval of the new text");
  assert.equal(supportAnnouncementFingerprint({ message: `${SUPPORT_ANNOUNCEMENT.message} `, title: SUPPORT_ANNOUNCEMENT.title }) === FP, false, "one changed character is a different text");
  assert.equal(SUPPORT_ANNOUNCEMENT.title, "Phoenix Support is open");
  const message = SUPPORT_ANNOUNCEMENT.message;
  for (const label of ["Phoenix Support in the menu", "press Open Phoenix Support", "press START", "Google Play", "App Store", "Arabic or English", "Omar Gawish, HR Manager", "never asks for your password"]) {
    assert.ok(message.includes(label), `the English text says "${label}"`);
  }
  for (const label of ["دعم فينيكس", "اضغط START", "Open Phoenix Support", "عمر جاويش", "كلمة المرور أبداً"]) {
    assert.ok(message.includes(label), `the Arabic text says "${label}"`);
  }
  assert.ok(!/https?:\/\//.test(message), "it names no web address: the button opens the Phoenix Support page, which opens the bot already knowing the person");
  assert.ok(!/\b(bot|AI)\b/i.test(message), "it never calls Phoenix Support a bot or AI (the owner's rule: AI stays invisible)");
  assert.deepEqual(supportForbiddenTextProblems(`${SUPPORT_ANNOUNCEMENT.title}\n${message}`), [], "it says nothing the bot itself may not say");
  assert.ok(message.length < 4000, "it fits one Telegram message");
}

function testTheSwitch() {
  assert.deepEqual(readSupportAnnouncementSwitch(null, FP), { on: false, reason: "not_released" }, "🔴 no row is OFF");
  assert.deepEqual(readSupportAnnouncementSwitch("yes", FP), { on: false, reason: "not_released" }, "a row of the wrong shape is OFF");
  assert.deepEqual(readSupportAnnouncementSwitch({ maxPeople: 30 }, FP), { on: false, reason: "not_released" }, "a row naming no text is OFF");
  assert.deepEqual(readSupportAnnouncementSwitch({ fingerprint: "0000000000000000", maxPeople: 30 }, FP), { on: false, reason: "different_text" }, "🔴 an approval of another text releases nothing");
  assert.deepEqual(readSupportAnnouncementSwitch({ fingerprint: FP }, FP), { on: false, reason: "no_ceiling" }, "🔴 an approval with no number of people releases nothing");
  assert.deepEqual(readSupportAnnouncementSwitch({ fingerprint: FP, maxPeople: 0 }, FP), { on: false, reason: "no_ceiling" });
  assert.deepEqual(readSupportAnnouncementSwitch({ fingerprint: FP, maxPeople: 12.5 }, FP), { on: false, reason: "no_ceiling" });
  assert.deepEqual(readSupportAnnouncementSwitch({ finishedAt: "2026-12-09T12:00:00.000Z", fingerprint: FP, maxPeople: 30 }, FP), { on: false, reason: "finished" }, "a finished announcement stays off");
  assert.deepEqual(readSupportAnnouncementSwitch(RELEASED, FP), { maxPeople: 30, on: true }, "the exact text and a ceiling: released");
}

function testTheKeysAndTheOrder() {
  const key = supportAnnouncementKey(FP, " zz-9101 ");
  assert.equal(key, `phoenix_support_announcement:${FP}:ZZ-9101`, "one key per person and text, upper case");
  assert.ok(key.startsWith(supportAnnouncementKeyPrefix(FP)));
  assert.equal(supportAnnouncementHrIdFromKey(key, FP), "ZZ-9101");
  assert.equal(supportAnnouncementHrIdFromKey(`phoenix_support_announcement:0000000000000000:ZZ-9101`, FP), null, "another text's key is not this one's");
  assert.equal(supportAnnouncementHrIdFromKey("something_else", FP), null);
  assert.deepEqual(
    supportAnnouncementNext({ audience: ["ZZ-3", "zz-1", "ZZ-2", "ZZ-1", "ZZ-4"], done: ["zz-2"], limit: 2 }),
    ["ZZ-1", "ZZ-3"],
    "the people without it, each once, in HR id order, at most the limit",
  );
  assert.deepEqual(supportAnnouncementNext({ audience: ["ZZ-1"], done: ["ZZ-1"], limit: 15 }), [], "nobody twice");
}

function testTheNotification() {
  const input = supportAnnouncementNotification("ZZ-9105", supportAnnouncementKey(FP, "ZZ-9105"));
  assert.deepEqual(input.channels, ["in_app", "push", "telegram", "email"], "his four channels, each in his words: the bell, the phone, the Telegram notification bot and work email");
  assert.deepEqual([...SUPPORT_ANNOUNCEMENT_CHANNELS], input.channels);
  assert.equal(input.recipientHrId, "ZZ-9105", "one person per notification");
  assert.equal(input.email?.includeHrInbox, false, "🔴 the email goes to the person alone, never the shared HR inbox");
  assert.equal(input.email?.recipients, undefined, "and to no list the sender names: the person's own address, or nothing");
  assert.equal(input.metadata?.idempotencyKey, `phoenix_support_announcement:${FP}:ZZ-9105`, "🔴 under the person's own key, so a second send of the same text reaches nobody twice");
  assert.equal(input.actionUrl, SUPPORT_PORTAL_PAGE, "it opens the Phoenix Support page");
  assert.equal(input.telegram?.ctaUrl, SUPPORT_PORTAL_PAGE);
  assert.equal(input.module, "system");
  assert.equal(input.eventType, "announcement", "the existing system announcement and its policy row");
  assert.equal(input.category, "system", "a bell category the bell already draws");
  assert.equal(input.title, SUPPORT_ANNOUNCEMENT.title);
  assert.equal(input.message, SUPPORT_ANNOUNCEMENT.message);
  assert.equal(operatorWatchBlocksTelegramFallback(input.eventType), false, "it is not an operator watch: a failed Telegram falls back like any other notice");
}

async function testNothingBeforeTheRelease() {
  for (const switchRow of [null, { fingerprint: "0000000000000000", maxPeople: 30 }, { fingerprint: FP }]) {
    const { ports, state } = world({ switchRow });
    const result = await runSupportAnnouncement({ now: WORKING }, ports);
    assert.equal(state.sent.length, 0, "🔴 HEADLINE: nobody is sent it before the owner released this exact text");
    assert.equal(state.audienceReads, 0, "and nothing else is read: the switch alone answers every fire until then");
    assert.equal(result.sent, 0);
    assert.ok(result.note, "the fire says why");
  }
}

async function testOnlyInWorkingHours() {
  for (const now of [EVENING, FRIDAY]) {
    const { ports, state } = world();
    const result = await runSupportAnnouncement({ now }, ports);
    assert.equal(state.sent.length, 0, "🔴 never at night and never on a Friday");
    assert.equal(state.audienceReads, 0);
    assert.equal(result.note, "Waiting for the bot's working hours.");
  }
}

async function testTheCeiling() {
  const { ports, state } = world({ switchRow: { fingerprint: FP, maxPeople: PEOPLE.length - 1 } });
  const result = await runSupportAnnouncement({ now: WORKING }, ports);
  assert.equal(state.sent.length, 0, "🔴 HEADLINE: more people than he approved is refused WHOLE, never sent in part");
  assert.equal(result.audience, PEOPLE.length);
  assert.match(result.note ?? "", /more than the 19 approved/);
}

async function testAFewEachFireEachOnce() {
  const done = PEOPLE.slice(0, 3).map((hrId) => supportAnnouncementKey(FP, hrId));
  const { ports, state } = world({ doneKeys: [...done, supportAnnouncementKey("0000000000000000", PEOPLE[5]!)] });
  const result = await runSupportAnnouncement({ now: WORKING }, ports);
  assert.equal(state.sent.length, SUPPORT_ANNOUNCEMENT_PER_FIRE, "at most fifteen people a fire");
  assert.ok(state.sent.every((entry) => !PEOPLE.slice(0, 3).includes(entry.hrId)), "🔴 nobody who already has it");
  assert.ok(state.sent.some((entry) => entry.hrId === PEOPLE[5]), "a key of another text does not count as this one");
  assert.deepEqual(state.sent.map((entry) => entry.hrId), [...state.sent.map((entry) => entry.hrId)].sort(), "in HR id order");
  assert.ok(state.sent.every((entry) => entry.key === supportAnnouncementKey(FP, entry.hrId)), "each under their own key");
  assert.deepEqual({ already: result.already, audience: result.audience, chosen: result.chosen, failed: result.failed, sent: result.sent }, { already: 3, audience: 20, chosen: 15, failed: 0, sent: 15 });
  assert.equal(state.stamped.length, 0, "not finished while people are left");

  // The next fire takes the rest, then the one after stamps the row finished.
  const second = world({ doneKeys: [...done, ...state.sent.map((entry) => entry.key)] });
  const next = await runSupportAnnouncement({ now: WORKING }, second.ports);
  assert.equal(next.sent, 2, "the two left");
  const third = world({ doneKeys: PEOPLE.map((hrId) => supportAnnouncementKey(FP, hrId)) });
  const last = await runSupportAnnouncement({ now: WORKING }, third.ports);
  assert.equal(third.state.sent.length, 0);
  assert.equal(last.finished, true);
  assert.equal(third.state.stamped.length, 1, "🔴 the row is stamped finished when everyone has it, so later fires stop at the switch");
  assert.deepEqual(third.state.stamped[0]!.row, RELEASED, "the stamp keeps the approval it was given");
}

async function testFailuresStopTheFire() {
  // Every send fails: the first two throw, every other is refused.
  const { ports, state } = world({ throwFor: new Set(PEOPLE.slice(0, 2)), failFor: new Set(PEOPLE.slice(2)) });
  const result = await runSupportAnnouncement({ now: WORKING }, ports);
  assert.equal(state.sent.length, 1, "🔴 a provider that is unwell is asked three times, never fifteen (two threw, one refused)");
  assert.equal(result.failed, SUPPORT_ANNOUNCEMENT_FAILURES_PER_FIRE, "three failures");
  assert.equal(result.sent, 0, "nobody counted as sent");
  assert.match(result.note ?? "", /Stopped after repeated failures/);
}

async function testADryRunSendsNothing() {
  const { ports, state } = world();
  const result = await runSupportAnnouncement({ dryRun: true, now: WORKING }, ports);
  assert.equal(state.sent.length, 0, "a dry run sends nothing");
  assert.equal(result.chosen, SUPPORT_ANNOUNCEMENT_PER_FIRE, "and says who would have been sent it");
  const finished = world({ doneKeys: PEOPLE.map((hrId) => supportAnnouncementKey(FP, hrId)) });
  await runSupportAnnouncement({ dryRun: true, now: WORKING }, finished.ports);
  assert.equal(finished.state.stamped.length, 0, "and writes nothing");
}

function testTheWiring() {
  const watch = stripComments(readFileSync("src/lib/support-bot/watch.ts", "utf8"));
  assert.ok(watch.includes('part("announcement", result.failed, () => runSupportAnnouncement({ dryRun, now }))'), "the watch runs the announcement on every fire, as a part of its own");

  // The START line, on the rep's Get help and on the Phoenix Support page alike.
  assert.equal(SUPPORT_PRESS_START, "In Telegram, press START to send your question.");
  const getHelp = stripComments(readFileSync("src/components/phoenix-crm/get-help.tsx", "utf8"));
  assert.ok(getHelp.includes("{SUPPORT_PRESS_START}") && getHelp.includes("{SUPPORT_NO_TELEGRAM}"), "🔴 Get help says to press START, and what to do with no Telegram, once Telegram is opened");
  assert.ok(SUPPORT_NO_TELEGRAM.includes("Google Play") && SUPPORT_NO_TELEGRAM.includes("App Store"));
  const page = stripComments(readFileSync("src/components/employee-portal/phoenix-support-page.tsx", "utf8"));
  assert.ok(page.includes("SUPPORT_PRESS_START") && page.includes("{SUPPORT_NO_TELEGRAM}"), "the page says it too");
  assert.ok(page.includes('fetch("/api/support-bot/help-link"') && page.includes("body: JSON.stringify({})"), "🔴 the page asks for the person's own link with NO screen context, so the bot greets them and shows its menu");
  assert.ok(page.includes('url.startsWith("https://t.me/")'), "and opens only a Telegram address");
  assert.ok(page.includes('window.open("", "_blank")'), "the tab is opened inside the press, before any wait");
  assert.ok(page.includes("Open Phoenix Support"), "the button says what the announcement tells people to press");

  const route = stripComments(readFileSync("app/employee-portals/phoenix-support/page.tsx", "utf8"));
  assert.ok(route.includes('assertPermission(access, "internal_messages", "read")'), "the page is gated as the link route is");
  assert.ok(route.includes("supportLinkCaller(access)"), "a test account or a seat view is told why before it presses anything");
  const layout = readFileSync("src/components/employee-portal/employee-portal-layout.tsx", "utf8");
  assert.ok(layout.includes('...(showPhoenixSupportTab ? [{ href: "/employee-portals/phoenix-support", label: "Phoenix Support", icon: LifeBuoy }] : [])'), "🔴 HEADLINE: Phoenix Support is a row in the portal menu");
  const navigation = readFileSync("src/lib/employee-portal/navigation.ts", "utf8");
  assert.ok(navigation.includes("showPhoenixSupportTab: true,"), "for every portal role");
}

export async function runSupportBotAnnouncementTests() {
  testTheTextAndItsFingerprint();
  testTheSwitch();
  testTheKeysAndTheOrder();
  testTheNotification();
  await testNothingBeforeTheRelease();
  await testOnlyInWorkingHours();
  await testTheCeiling();
  await testAFewEachFireEachOnce();
  await testFailuresStopTheFire();
  await testADryRunSendsNothing();
  testTheWiring();
}
