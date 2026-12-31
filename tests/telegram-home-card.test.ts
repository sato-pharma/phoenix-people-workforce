import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  TELEGRAM_HOME_CARD_ANSWERED_KEY,
  isTelegramHomeCardAnswered,
  shouldShowTelegramHomeCard,
  withTelegramHomeCardAnswered,
} from "../src/lib/notifications/telegram-home-card-rules.ts";
import { HOME_NOTICES_LIMIT_MS, NOBODY_ASKED, homeNoticesFor, homeNoticesInTime } from "../src/lib/notifications/home-notices.ts";
import { PUSH_OPT_IN_NUDGE_DISMISSED_KEY } from "../src/lib/notifications/push-opt-in-nudge-rules.ts";
import { stripComments } from "./support/comment-strip.ts";

// The home page's "Connect Telegram" card (owner, 13 Nov 2026: "Every home page, once"). Measured on
// production that day: 55 people connected, 34 started and 32 of those never finished.
//
//   1  who is asked: everybody not connected, never a test account
//   2  ONCE: an answer (closed, or connected through the card) is permanent, and additive in module_preferences
//   3  the SERVER decides, while it prepares the page, and the card is drawn only for whoever is asked
//   4  the answer is written by its own route, with the permission of whoever is shown the card
//   5  the card is on every home page, directly under the push card, and the two share one settings read
//   7  both are on the page WHEN IT OPENS or not at all this visit (owner, 25 Dec 2026: "fix the notices"): they
//      used to ask after the page was on screen, then push everything under the banner down by 110 px
//   6  its one button goes into the existing connect flow: there is no second way to connect

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

/** Screens the server draws: they place the notices themselves. */
const SERVER_SCREENS = [
  "src/components/admin/ceo-command-center.tsx",
  "src/components/admin/finance-command-center.tsx",
  "src/components/admin/system-admin-overview.tsx",
  "src/components/employee-portal/portal-command-center.tsx",
];
/** Screens that run in the browser: their page hands them the notices the server drew. */
const BROWSER_SCREENS = [
  "src/components/hr/hr-command-center.tsx",
  "src/components/hr/hr-operations-overview.tsx",
  "src/components/hr/talent-acquisition-overview.tsx",
];
/** The pages that open those screens. Each starts the read on its first lines. */
const PAGES = [
  "app/(admin)/admin/page.tsx",
  "app/(admin)/admin/ceo-command-center/page.tsx",
  "app/(admin)/admin/finance-command-center/page.tsx",
  "app/(admin)/admin/hr-command-center/page.tsx",
  "app/(admin)/admin/sfe-command-center/page.tsx",
  "app/employee-portals/page.tsx",
  "app/employee-portals/training-manager/page.tsx",
];

export async function runTelegramHomeCardTests() {
  // 1. Who is asked.
  const fresh = { isTestAccount: false, modulePreferences: {} };
  for (const status of ["not_connected", "pending", "failed", "disabled", null, undefined]) {
    assert.equal(
      shouldShowTelegramHomeCard({ ...fresh, telegramStatus: status }),
      true,
      `a person whose Telegram reads ${String(status)} is asked: a link never finished reaches nobody, the same as no link`,
    );
  }
  assert.equal(shouldShowTelegramHomeCard({ ...fresh, telegramStatus: "connected" }), false, "a connected person is never asked");
  assert.equal(
    shouldShowTelegramHomeCard({ isTestAccount: true, modulePreferences: {}, telegramStatus: "not_connected" }),
    false,
    "a test account is never asked: its messages go nowhere real",
  );
  assert.equal(
    shouldShowTelegramHomeCard({ isTestAccount: false, modulePreferences: null, telegramStatus: "not_connected" }),
    true,
    "a person with no notification_preferences row at all is still asked",
  );

  // 2. Once.
  const answeredAt = "2026-11-13T18:00:00.000Z";
  const answered = withTelegramHomeCardAnswered({ someOtherFeatureFlag: true, [PUSH_OPT_IN_NUDGE_DISMISSED_KEY]: "2026-09-06T10:00:00.000Z" }, answeredAt);
  assert.equal(answered[TELEGRAM_HOME_CARD_ANSWERED_KEY], answeredAt, "the answer is recorded under its own key");
  assert.equal(answered.someOtherFeatureFlag, true, "and erases nothing else stored in module_preferences");
  assert.equal(answered[PUSH_OPT_IN_NUDGE_DISMISSED_KEY], "2026-09-06T10:00:00.000Z", "the push card's own answer least of all");
  assert.equal(isTelegramHomeCardAnswered(answered), true);
  for (const status of ["not_connected", "pending", "failed", "disabled"]) {
    assert.equal(
      shouldShowTelegramHomeCard({ isTestAccount: false, modulePreferences: answered, telegramStatus: status }),
      false,
      `once answered, the card never returns, whatever Telegram reads later (${status}): a card asked twice becomes wallpaper`,
    );
  }
  assert.equal(isTelegramHomeCardAnswered({ [TELEGRAM_HOME_CARD_ANSWERED_KEY]: true }), false, "only a real timestamp is an answer");
  assert.equal(
    isTelegramHomeCardAnswered({ [PUSH_OPT_IN_NUDGE_DISMISSED_KEY]: answeredAt }),
    false,
    "answering the push card is not answering this one: two cards, two keys",
  );
  assert.notEqual(TELEGRAM_HOME_CARD_ANSWERED_KEY, PUSH_OPT_IN_NUDGE_DISMISSED_KEY);

  // 3. The server decides, on its own facts: the stored answer, the stored connection, the devices, the test account.
  const settings = (over: { answered?: string; devices?: number; pushAnswered?: string; telegram?: "connected" | "not_connected" } = {}) => ({
    preferences: {
      emailEnabled: true, inAppEnabled: true, preferredChannel: "email" as const, pushEnabled: true, quietHoursEnd: null, quietHoursStart: null, telegramEnabled: false,
      modulePreferences: {
        ...(over.answered ? { [TELEGRAM_HOME_CARD_ANSWERED_KEY]: over.answered } : {}),
        ...(over.pushAnswered ? { [PUSH_OPT_IN_NUDGE_DISMISSED_KEY]: over.pushAnswered } : {}),
      },
    },
    push: { desktopCount: 0, deviceCount: over.devices ?? 0, lastDroppedSubscribedAt: null, mobileCount: over.devices ?? 0 },
    telegram: { connectedAt: null, status: over.telegram ?? ("not_connected" as const), telegramUsername: null },
  });
  assert.deepEqual(homeNoticesFor(settings(), false), { push: true, telegram: true }, "somebody with neither is asked both");
  assert.deepEqual(homeNoticesFor(settings({ devices: 1 }), false), { push: false, telegram: true }, "a device receiving push: only Telegram");
  assert.deepEqual(homeNoticesFor(settings({ telegram: "connected" }), false), { push: true, telegram: false }, "Telegram connected: only push");
  assert.deepEqual(homeNoticesFor(settings({ answered: answeredAt, pushAnswered: answeredAt }), false), NOBODY_ASKED, "both answered: neither");
  assert.equal(homeNoticesFor(settings(), true).telegram, false, "a test account is never asked about Telegram");
  const decider = stripComments(read("src/lib/notifications/home-notices.ts"));
  assert.match(decider, /homeNoticesFor\(await getNotificationSettings\(access\), Boolean\(access\.testPersona\)\)/, "the page asks with the server's own facts");
  assert.match(decider, /await assertPermission\(access, "employee_profile", "read"\);/, "and only for a person who may be read");
  assert.match(decider, /\} catch \{\s*return NOBODY_ASKED;/, "settings that cannot be read ask nobody");
  const card = stripComments(read("src/components/notifications/telegram-home-card.tsx"));
  assert.ok(!card.includes("telegram-home-card-rules"), "the card does not decide for itself who is asked");

  // 4. The answer's own route.
  const answerRoute = stripComments(read("app/api/notifications/telegram/home-card/route.ts"));
  assert.match(answerRoute, /export async function POST\(/);
  assert.match(answerRoute, /await assertPermission\(access, "employee_profile", "read"\);\s*await recordTelegramHomeCardAnswered\(access\);/, "whoever is shown the card can answer it, and the permission is asserted before the write");
  const settingsSource = read("src/lib/notifications/settings.ts");
  const writerAt = settingsSource.indexOf("export async function recordTelegramHomeCardAnswered");
  assert.notEqual(writerAt, -1);
  const writer = settingsSource.slice(writerAt, settingsSource.indexOf("\n}\n", writerAt));
  assert.ok(writer.includes("mergeIntoModulePreferences(") && writer.includes("withTelegramHomeCardAnswered("), "the answer is merged into module_preferences, never written over it");
  assert.ok(
    read("src/lib/security/access-registry.ts").includes('pattern: "/api/notifications/telegram/home-card", permission: { resource: "employee_profile", action: "read" }'),
    "the route is in the access registry with the permission it asserts",
  );
  assert.equal((card.match(/recordAnswer\(\)/g) ?? []).length, 4, "the answer is written when the card is closed and at both places it learns of a connection (plus its own definition)");
  assert.match(card, /function close\(\) \{\s*setState\("hidden"\);\s*recordAnswer\(\);/, "closing the card is an answer");

  // 5. Every home page, under the push card, one read between them.
  const shown = stripComments(read("src/components/notifications/home-notices-shown.tsx"));
  assert.match(shown, /\{opened\.push \? <PushOptInNudge \/> : null\}\s*\{opened\.telegram \? <TelegramHomeCard \/> : null\}/, "the Telegram card is drawn directly under the push card");
  for (const screen of SERVER_SCREENS) {
    assert.equal(stripComments(read(screen)).split("<HomeNoticeCards />").length - 1, 1, `${screen} draws the two notices once`);
  }
  const hrPage = stripComments(read("app/(admin)/admin/hr-command-center/page.tsx"));
  assert.equal(hrPage.split("notices={<HomeNoticeCards />}").length - 1, BROWSER_SCREENS.length, "the HR page hands the notices to each of its three screens");
  for (const screen of BROWSER_SCREENS) {
    const code = stripComments(read(screen));
    assert.equal(code.split("{notices}").length - 1, 1, `${screen} draws the notices its page handed it, once`);
    assert.ok(!code.includes("home-notice"), `${screen} runs in the browser and never imports the server's read`);
  }
  const pushCard = stripComments(read("src/components/notifications/push-opt-in-nudge.tsx"));

  // 7. On the page when it opens, or not at all this visit.
  for (const [name, code] of [["the push card", pushCard], ["the Telegram card", card]] as const) {
    assert.ok(!code.includes("/api/notifications/settings") && !code.includes('"checking"'), `${name} asks the server nothing after the page is on screen: that is what pushed the page down`);
    assert.match(code, /useState<\w+>\(\(\) => \(answeredHere \? "hidden" : "(?:visible|ask)"\)\)/, `${name} is drawn from its first moment, unless it was answered in this very tab`);
    assert.match(code, /function recordAnswer\(\) \{\s*answeredHere = true;/, `${name} remembers its answer, so a page brought back from memory never asks again`);
  }
  assert.match(shown, /const \[opened\] = useState\(\{ push, telegram \}\);/, "a page that refreshes itself keeps what it opened with: no card comes or goes under the reader");
  assert.match(
    stripComments(read("src/components/notifications/home-notice-cards.tsx")),
    /const \{ push, telegram \} = await homeNoticesInTime\(readHomeNotices\(\)\);/,
    "the server waits for the answer, for a moment only",
  );
  for (const screen of [...SERVER_SCREENS, "app/(admin)/admin/hr-command-center/page.tsx"]) {
    assert.doesNotMatch(stripComments(read(screen)), /<Suspense[^>]*>\s*<HomeNoticeCards/, `${screen}: under a Suspense of their own the notices arrive after the page again`);
  }
  for (const page of PAGES) {
    const code = stripComments(read(page));
    const starts = code.indexOf("void readHomeNotices();");
    assert.ok(starts > code.indexOf("resolveA") && starts !== -1, `${page} starts the read once it knows who is reading`);
    const reads = [code.indexOf("getPortalHomeSnapshot("), code.indexOf("<Suspense")].filter((at) => at !== -1);
    assert.ok(reads.length > 0 && reads.every((at) => starts < at), `${page} starts it before its own reads, so nothing waits for it`);
  }
  const both = { push: true, telegram: true };
  assert.deepEqual(await homeNoticesInTime(Promise.resolve(both), 20), both, "an answer that is here is shown");
  assert.deepEqual(await homeNoticesInTime(new Promise((resolve) => setTimeout(() => resolve(both), 5)), 500), both, "and one that comes within the wait");
  let slow: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<typeof both>((resolve) => {
    slow = setTimeout(() => resolve(both), 1_500);
  });
  assert.deepEqual(await homeNoticesInTime(late, 20), NOBODY_ASKED, "one that comes later asks nobody this visit, and the page goes on without it");
  clearTimeout(slow);
  assert.ok(HOME_NOTICES_LIMIT_MS <= 250, "a notice never holds a page a person can feel");

  // 6. One connect flow.
  assert.ok(card.includes("openTelegramConnectInsidePress()") && card.includes("readTelegramConnectionStatus()"), "the card connects through the one client helper");
  assert.ok(!card.includes("/api/integrations/telegram"), "and never calls a Telegram route of its own");
  assert.ok(!/rounded-(?!none)/.test(card), "square edges, like the push card beside it");
}
