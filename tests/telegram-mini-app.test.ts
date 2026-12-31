import assert from "node:assert/strict";

import type { AccessContext } from "../src/lib/auth/permissions.ts";
import { pageContentSecurityPolicy } from "../src/lib/security/content-security-policy.ts";
import {
  MINI_APP_MAX_AGE_SECONDS,
  signMiniAppFields,
  verifyMiniAppInitData,
} from "../src/lib/notifications/telegram-mini-app/init-data.ts";
import {
  decideMiniAppItem,
  listMiniAppItems,
  resolveMiniAppViewer,
  type MiniAppDeps,
  type MiniAppItem,
} from "../src/lib/notifications/telegram-mini-app/service.ts";

const BOT = "123456:TEST-bot-token-for-the-suite";
const NOW_MS = Date.UTC(2026, 11, 15, 10, 0, 0);
const NOW_S = Math.floor(NOW_MS / 1000);
const LEAVE_ID = "11111111-1111-4111-8111-111111111111";
const EXCUSE_ID = "22222222-2222-4222-8222-222222222222";

/** An initData string Telegram would hand the page, signed with `token`. */
function initData(fields: Record<string, string>, token = BOT): string {
  const pairs = Object.entries(fields);
  const hash = signMiniAppFields(pairs, token);
  return new URLSearchParams([...pairs, ["hash", hash]]).toString();
}

function fresh(userId: number | string = 777, authDate = NOW_S - 60): string {
  return initData({ auth_date: String(authDate), query_id: "AAE", user: JSON.stringify({ first_name: "Test", id: userId }) });
}

function testInitDataSignature() {
  const good = verifyMiniAppInitData(fresh(), BOT, NOW_MS);
  assert.deepEqual(good, { authDate: NOW_S - 60, ok: true, telegramUserId: "777" }, "a string Telegram signed for this bot names its user");

  assert.equal(verifyMiniAppInitData(fresh(), "999:another-bot", NOW_MS).ok, false, "another bot's key never verifies — the key is derived from THIS bot's token");

  const tampered = fresh().replace(encodeURIComponent('"id":777'), encodeURIComponent('"id":778'));
  assert.notEqual(tampered, fresh(), "the fixture must actually change the user");
  assert.deepEqual(verifyMiniAppInitData(tampered, BOT, NOW_MS), { ok: false, reason: "bad_signature" }, "🔴 changing the user breaks the signature — a person cannot claim another chat");

  const noHash = new URLSearchParams({ auth_date: String(NOW_S), user: JSON.stringify({ id: 1 }) }).toString();
  assert.deepEqual(verifyMiniAppInitData(noHash, BOT, NOW_MS), { ok: false, reason: "malformed" }, "an unsigned string is refused, never trusted");
  assert.deepEqual(verifyMiniAppInitData("", BOT, NOW_MS), { ok: false, reason: "missing" });
  assert.deepEqual(verifyMiniAppInitData(fresh(), "", NOW_MS), { ok: false, reason: "no_bot" }, "no bot token means nothing can be verified, so nothing is");
  assert.deepEqual(verifyMiniAppInitData(42, BOT, NOW_MS), { ok: false, reason: "missing" });

  const doubled = `${fresh()}&user=${encodeURIComponent(JSON.stringify({ id: 1 }))}`;
  assert.deepEqual(verifyMiniAppInitData(doubled, BOT, NOW_MS), { ok: false, reason: "malformed" }, "a repeated key cannot hide a second value behind one signature");
}

function testInitDataAge() {
  const atLimit = verifyMiniAppInitData(fresh(777, NOW_S - MINI_APP_MAX_AGE_SECONDS), BOT, NOW_MS);
  assert.equal(atLimit.ok, true, "exactly the allowed age still works");
  assert.deepEqual(
    verifyMiniAppInitData(fresh(777, NOW_S - MINI_APP_MAX_AGE_SECONDS - 1), BOT, NOW_MS),
    { ok: false, reason: "expired" },
    "🔴 a copied or long-open string dies after an hour",
  );
  assert.deepEqual(verifyMiniAppInitData(fresh(777, NOW_S + 3600), BOT, NOW_MS), { ok: false, reason: "expired" }, "a date in the future is refused too");
  const noUser = initData({ auth_date: String(NOW_S) });
  assert.deepEqual(verifyMiniAppInitData(noUser, BOT, NOW_MS), { ok: false, reason: "no_user" }, "a signed string with no user names nobody");
}

const ACCESS = { hrId: "M-1", role: "District Manager", scope: "team", source: "session" } as unknown as AccessContext;

function leaveItem(overrides: Partial<MiniAppItem> = {}): MiniAppItem {
  return {
    aegisDays: null,
    balance: { after: 18, before: 21 },
    code: "VR-1",
    earlierWaiting: null,
    employeeName: "Rep One",
    id: LEAVE_ID,
    kind: "leave",
    note: null,
    openUrl: null,
    submittedAt: "2026-12-14T08:00:00.000Z",
    title: "Annual leave · 3 days",
    when: "16 Dec 2026 to 18 Dec 2026",
    ...overrides,
  };
}

type Decided = Parameters<MiniAppDeps["decide"]>[0];

function deps(overrides: Partial<MiniAppDeps> & { decided?: Decided[] } = {}): MiniAppDeps {
  const decided = overrides.decided ?? [];
  return {
    accessFor: async (hrId) => (hrId === "M-1" ? ACCESS : null),
    botToken: () => BOT,
    chatHrIds: async (chatId) => (chatId === "777" ? ["M-1"] : chatId === "888" ? ["M-1", "M-2"] : chatId === "999" ? ["X-9"] : []),
    decide: async (input) => {
      decided.push(input);
    },
    earlierWaiting: async () => null,
    loadExcuses: async () => [
      { ...leaveItem({ id: EXCUSE_ID, kind: "excuse", submittedAt: "2026-12-13T08:00:00.000Z", title: "Morning excuse · 2 hours" }), balance: null },
    ],
    loadLeave: async () => [leaveItem()],
    nowMs: () => NOW_MS,
    ...overrides,
  };
}

async function testWhoIsDeciding() {
  const one = await resolveMiniAppViewer(fresh(777), deps());
  assert.ok(one.ok && one.viewer.hrId === "M-1" && one.viewer.access === ACCESS, "the connected private chat names the person, as the one-tap does");

  const none = await resolveMiniAppViewer(fresh(555), deps());
  assert.ok(!none.ok && none.status === 403, "a Telegram account connected to nobody decides nothing");

  const two = await resolveMiniAppViewer(fresh(888), deps());
  assert.ok(!two.ok && two.status === 409, "🔴 one chat connected to two accounts decides nothing — never a guess between them");

  const inactive = await resolveMiniAppViewer(fresh(999), deps());
  assert.ok(!inactive.ok && inactive.status === 403, "an account that is not active decides nothing");

  const forged = await resolveMiniAppViewer(fresh(777).replace(/hash=[0-9a-f]+/, `hash=${"0".repeat(64)}`), deps());
  assert.ok(!forged.ok && forged.status === 401, "a forged signature never reaches the chat lookup");
}

async function testTheList() {
  const items = await listMiniAppItems({ access: ACCESS, hrId: "M-1" }, deps({ earlierWaiting: async (id) => (id === LEAVE_ID ? "An earlier leave is waiting." : null) }));
  assert.deepEqual(items.map((item) => item.id), [EXCUSE_ID, LEAVE_ID], "oldest first, across both kinds");
  assert.equal(items.find((item) => item.id === LEAVE_ID)?.earlierWaiting, "An earlier leave is waiting.", "a leave carries the earlier-waiting warning onto the screen");
}

async function testTheDecision() {
  const viewer = { access: ACCESS, hrId: "M-1" };

  const decided: Decided[] = [];
  const approved = await decideMiniAppItem(viewer, { decision: "approve", id: LEAVE_ID, kind: "leave", reason: "ignored" }, deps({ decided }));
  assert.deepEqual(approved, { decision: "approve", ok: true });
  assert.deepEqual(decided, [{ access: ACCESS, decision: "approve", id: LEAVE_ID, kind: "leave", reason: null, version: 0 }], "the service is called as THIS person, once, with no reason on an approval");

  for (const kind of ["expense", "outstation", "direct_order", "weekly_plan"]) {
    const refused = await decideMiniAppItem(viewer, { decision: "approve", id: LEAVE_ID, kind, reason: "" }, deps());
    assert.ok(!refused.ok && refused.status === 400, `🔴 ${kind} is never decided in the Mini App — money stays on its own screen`);
  }

  const noReason = await decideMiniAppItem(viewer, { decision: "reject", id: EXCUSE_ID, kind: "excuse", reason: "   " }, deps());
  assert.ok(!noReason.ok && noReason.status === 400, "🔴 a rejection without a reason decides nothing");

  const rejectedLog: Decided[] = [];
  const rejected = await decideMiniAppItem(viewer, { decision: "reject", id: EXCUSE_ID, kind: "excuse", reason: "  Busy   day  " }, deps({ decided: rejectedLog }));
  assert.ok(rejected.ok);
  assert.equal(rejectedLog[0]?.reason, "Busy day", "the typed reason reaches the service, tidied");

  const blocked: Decided[] = [];
  const earlier = await decideMiniAppItem(
    viewer,
    { decision: "approve", id: LEAVE_ID, kind: "leave", reason: "" },
    deps({ decided: blocked, earlierWaiting: async () => "Approve the earlier one first." }),
  );
  assert.ok(!earlier.ok && earlier.status === 409 && earlier.message === "Approve the earlier one first.", "🔴 leave is never approved over an earlier waiting one");
  assert.equal(blocked.length, 0, "and the service is never called");

  // A check that could not be read is not "nothing earlier is waiting": until 23 Dec 2026 it was read so.
  const unchecked: Decided[] = [];
  const unreadable = await decideMiniAppItem(
    viewer,
    { decision: "approve", id: LEAVE_ID, kind: "leave", reason: "" },
    deps({ decided: unchecked, earlierWaiting: async () => { throw new Error("the read timed out"); } }),
  );
  assert.ok(!unreadable.ok && unreadable.status === 503, "🔴 leave is never approved when the earlier-waiting check itself failed");
  assert.ok(!unreadable.ok && /could not be checked/i.test(unreadable.message) && !/timed out/.test(unreadable.message), "the person is told to decide in Phoenix, never shown the error");
  assert.equal(unchecked.length, 0, "and the service is never called");

  const refusedByService = await decideMiniAppItem(
    viewer,
    { decision: "approve", id: EXCUSE_ID, kind: "excuse", reason: "" },
    deps({ decide: async () => { throw new Error("Only the assigned manager can decide this request."); } }),
  );
  assert.ok(!refusedByService.ok && refusedByService.status === 422, "the service's refusal is shown and nothing changes");

  const badId = await decideMiniAppItem(viewer, { decision: "approve", id: "not-a-uuid", kind: "leave", reason: "" }, deps());
  assert.ok(!badId.ok && badId.status === 400);
}

function testOnlyTelegramWebMayFrameIt() {
  const env = { allowedOrigins: "", isProduction: true };
  const frameAncestors = (path: string) =>
    pageContentSecurityPolicy(path, "bm9uY2U=", env).split("; ").find((part) => part.startsWith("frame-ancestors"));
  assert.equal(frameAncestors("/telegram-app"), "frame-ancestors https://web.telegram.org", "Telegram Web frames the Mini App");
  assert.equal(frameAncestors("/"), "frame-ancestors 'none'", "🔴 every other page still refuses every frame");
  assert.equal(frameAncestors("/telegram-app/other"), "frame-ancestors 'none'", "only the one page widens");
}

export async function runTelegramMiniAppTests() {
  testInitDataSignature();
  testInitDataAge();
  await testWhoIsDeciding();
  await testTheList();
  await testTheDecision();
  testOnlyTelegramWebMayFrameIt();
}
