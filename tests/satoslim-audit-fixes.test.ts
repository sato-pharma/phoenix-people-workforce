// The Satoslim deep audit of 19 Dec 2026 (owner: "deeep audit the satoslim in phoenix", then "Fix them in one PR"). One
// assertion block per finding: a cancel after the chat ended, a typed cancel that names a medicine, a refused team
// alert, Meta's second payment wording, the governorate spellings, the export's live count, the returns that are
// never a bare zero, the sync note in the emails, a chat never left "claimed", and the fence round the buyers' chats.
// Pure code, plus the start step with its dependencies stood in. No network, no database, no send.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { buildDailyReportContent, syncProblemNote } from "../src/lib/satoslim-orders/daily-report-content.ts";
import { splitGovernorate, SATOSLIM_GOVERNORATE_SPELLINGS } from "../src/lib/satoslim-orders/normalize.ts";
import { liveExportRows } from "../src/lib/satoslim-orders/orders-workbook.ts";
import { parseSummary } from "../src/lib/satoslim-orders/summary-shape.ts";
import { isSyncQuietNote, REFRESH_READS_PER_RUN, REFRESH_WINDOW_DAYS, refreshReadsFor, SYNC_QUIET_NOTE_PREFIX } from "../src/lib/satoslim-orders/sync-plan.ts";
import {
  refusalsToAlert,
  SATOSLIM_TEAM_ALERT_REFUSED_MIN,
  SATOSLIM_TEAM_ALERT_REFUSED_TITLE,
  SATOSLIM_UNDELIVERED_ALERT_TITLE,
  teamAlertOrderNumber,
  undeliveredAlertMessage,
  undeliveredAlertTitle,
  undeliveredReason,
} from "../src/lib/satoslim-orders/whatsapp/delivery-shape.ts";
import {
  decideInboundStep,
  effectiveAutoReplies,
  isLateCancel,
  replyVars,
  SATOSLIM_DECISION_PAYLOADS,
  SATOSLIM_DEFAULT_BUTTONS,
  settingsFromRow,
  type SatoslimConversationState,
  type SatoslimStepContext,
} from "../src/lib/satoslim-orders/whatsapp/rules.ts";
import { decideSmartStep, type SatoslimSmartReading } from "../src/lib/satoslim-orders/whatsapp/smart.ts";
import { startSatoslimConfirmations, type SatoslimStartDeps } from "../src/lib/satoslim-orders/whatsapp/start.ts";

const ORDER = { customer_first_name: "منى", order_number: 25751, total_value: 495, units: 2 };

function context(): SatoslimStepContext {
  return { buttons: SATOSLIM_DEFAULT_BUTTONS, replies: effectiveAutoReplies(new Map()), vars: replyVars(ORDER) };
}
function state(partial: Partial<SatoslimConversationState>): SatoslimConversationState {
  return { answers: {}, buyerDecision: null, currentQuestionKey: null, doneReplySent: false, status: "sent", ...partial };
}
function reading(partial: Partial<SatoslimSmartReading>): SatoslimSmartReading {
  return { intent: "unclear", needsHuman: false, offerBoxes: null, reply: null, topic: null, ...partial };
}

export async function runSatoslimAuditFixesTests() {
  const ctx = context();
  const confirmed = state({ buyerDecision: "confirmed", status: "done" });

  // ── 1. A cancel after the chat ended still cancels (orders 25751, 25724, 25708, 25691, 25631, 25562, 25534) ──
  const tapped = decideInboundStep(confirmed, { replyId: SATOSLIM_DECISION_PAYLOADS.cancel, text: "إلغاء الطلب" }, ctx);
  assert.equal(tapped.outcome, "cancelled", "🔴 the template's cancel tap after a confirm cancels");
  assert.equal(tapped.patch.buyer_decision, "cancel", "the decision moves to cancel, so the Easy Orders write follows");
  assert.equal(tapped.patch.status, "done");
  assert.equal(decideInboundStep(confirmed, { replyId: null, text: "لو سمحت الغي الطلب" }, ctx).outcome, "cancelled", "a typed cancel word after a confirm cancels");
  assert.equal(decideInboundStep(state({ buyerDecision: "change", status: "done" }), { replyId: null, text: "الغاء" }, ctx).outcome, "cancelled", "after a change too");
  assert.notEqual(decideInboundStep(confirmed, { replyId: null, text: "شكرا مش عايز حاجة تانية" }, ctx).outcome, "cancelled", "🔒 \"I want nothing else\" after a confirm is never a cancel");
  assert.notEqual(decideInboundStep(confirmed, { replyId: null, text: "تمام الغاء" }, ctx).outcome, "cancelled", "a cancel word beside a yes is not clear, so it is not a cancel");
  const again = decideInboundStep(state({ buyerDecision: "cancel", status: "done" }), { replyId: SATOSLIM_DECISION_PAYLOADS.cancel, text: null }, ctx);
  assert.notEqual(again.outcome, "cancelled", "a chat already cancelled is not cancelled twice");
  assert.equal(isLateCancel({ replyId: SATOSLIM_DECISION_PAYLOADS.confirmed, text: null }, SATOSLIM_DEFAULT_BUTTONS), false, "a confirm tap is never a late cancel");
  assert.equal(isLateCancel({ replyId: null, text: SATOSLIM_DEFAULT_BUTTONS.cancel }, SATOSLIM_DEFAULT_BUTTONS), true, "the button's label typed is a cancel");

  // ── 2. A typed cancel that names a medicine is a cancel, never the doctor's page ──
  const words = "سلام عليكم انا لغيت الطلب بعد التأكد من انه يتعارض مع أدوية النفسية";
  const deciding = state({ status: "sent" });
  const smartDeciding = decideSmartStep(deciding, { replyId: null, text: words }, reading({ intent: "cancel", topic: "medical" }), ctx, decideInboundStep(deciding, { replyId: null, text: words }, ctx));
  assert.equal(smartDeciding.outcome, "cancelled", "🔴 before the choice: the cancel outranks the medical topic it mentions");
  const smartDone = decideSmartStep(confirmed, { replyId: null, text: words }, reading({ intent: "cancel", topic: "medical" }), ctx, decideInboundStep(confirmed, { replyId: null, text: words }, ctx));
  assert.equal(smartDone.outcome, "cancelled", "🔴 after a confirm: the same words cancel the order");
  assert.equal(smartDone.patch.buyer_decision, "cancel");
  const medical = decideSmartStep(confirmed, { replyId: null, text: "هل ينفع مع الضغط" }, reading({ intent: "question", topic: "medical" }), ctx, decideInboundStep(confirmed, { replyId: null, text: "هل ينفع مع الضغط" }, ctx));
  assert.notEqual(medical.outcome, "cancelled", "a medical question with no cancel still goes to the doctor's page");

  // ── 3. A refused team alert is news on its own, and Meta's second payment wording is its own reason ──
  const payload = { template: { components: [{ parameters: [{ text: "25751", type: "text" }, { text: "عايزه حد يكلمني", type: "text" }], type: "body" }], name: "satoslim_team_alert" } };
  assert.equal(teamAlertOrderNumber(payload), 25751, "the order number is the template's first body parameter");
  assert.equal(teamAlertOrderNumber({}), null);
  assert.equal(teamAlertOrderNumber(null), null);
  const now = new Date("2026-12-19T12:00:00.000Z");
  const teamRefusal = { contact_wa_id: "201050277042", failure_detail: "Message failed to send because no payment method is set up", sent_at: "2026-12-19T10:59:00.000Z" };
  assert.equal(SATOSLIM_TEAM_ALERT_REFUSED_MIN, 1);
  assert.equal(refusalsToAlert([teamRefusal], null, now, SATOSLIM_TEAM_ALERT_REFUSED_MIN).length, 1, "🔴 one refused team alert is enough to tell him");
  assert.equal(refusalsToAlert([teamRefusal], null, now).length, 0, "the confirmations keep their threshold of three");
  const teamOnly = undeliveredAlertMessage([], [25735, 25751]);
  assert.match(teamOnly, /refused 2 alerts to the team's line 01050277042 \(orders 25735, 25751\)/);
  assert.doesNotMatch(teamOnly, /also/, "with no confirmation refused, the team line stands alone");
  assert.equal(undeliveredAlertTitle([]), SATOSLIM_TEAM_ALERT_REFUSED_TITLE);
  assert.equal(undeliveredAlertTitle([teamRefusal]), SATOSLIM_UNDELIVERED_ALERT_TITLE);
  const SECOND_WORDING = "Message failed to send because there were one or more errors related to your payment method.";
  assert.equal(undeliveredReason(SECOND_WORDING), "Meta could not charge the WhatsApp Business account's payment method", "🔴 a card on the account is never called \"no payment method\"");
  assert.equal(undeliveredReason("Message failed to send because no payment method is set up for your WhatsApp Business account."), "the WhatsApp Business account has no payment method, so Meta refuses every confirmation");
  const three = [0, 1, 2].map((n) => ({ contact_wa_id: `20100000000${n}`, failure_detail: SECOND_WORDING, sent_at: `2026-12-19T11:0${n}:00.000Z` }));
  assert.match(undeliveredAlertMessage(three), /check the card on the WhatsApp Business account/);
  assert.doesNotMatch(undeliveredAlertMessage(three), /add a payment method/);

  // ── 4. One spelling per governorate ──
  assert.equal(splitGovernorate("Cairo").governorate, "القاهرة", "the English names of September 2025");
  assert.equal(splitGovernorate("Kafr Alsheikh").governorate, "كفر الشيخ");
  assert.equal(splitGovernorate("الاسكندرية").governorate, "الإسكندرية");
  assert.equal(splitGovernorate("الاسمعيلية").governorate, "الإسماعيلية");
  assert.equal(splitGovernorate("القاهره (مدينة نصر)").governorate, "القاهرة", "a district does not stop the governorate's spelling");
  assert.equal(splitGovernorate("القاهره (مدينة نصر)").district, "مدينة نصر");
  assert.equal(splitGovernorate("الاسماعيلية").governorate, "الإسماعيلية", "the 8 Dec rule still holds");
  assert.equal(splitGovernorate("الجيزه (العمرانية)").governorate, "الجيزة", "the 10 Dec rule still holds");
  assert.equal(splitGovernorate("الاسكندرية محرم بك").governorate, "الاسكندرية محرم بك", "🔒 an address typed into the field is left as the buyer wrote it");
  const migration = readFileSync(new URL("../supabase/migrations/20261219193600_satoslim_one_spelling_per_governorate.sql", import.meta.url), "utf8");
  for (const [spelled, store] of Object.entries(SATOSLIM_GOVERNORATE_SPELLINGS)) {
    assert.ok(migration.includes(`('${spelled}', '${store}')`), `the migration rewrote the held rows of ${spelled} the same way as the code`);
  }
  assert.match(migration, /satoslim_backup_20261219\.governorate_spellings/, "the pre-image is kept before the rewrite");

  // ── 5. The export's summary counts the live orders ──
  const rows = [{ status: "Pending" }, { status: "Cancelled" }, { status: "Confirmed" }];
  assert.deepEqual(liveExportRows(rows), [{ status: "Pending" }, { status: "Confirmed" }], "🔴 a canceled order is left out, as on the dashboard");
  const workbook = readFileSync(new URL("../src/lib/satoslim-orders/orders-workbook.ts", import.meta.url), "utf8");
  assert.match(workbook, /block\("Easy Orders status", groupBy\(rows,/, "the Easy Orders status block still lists every order");
  assert.match(workbook, /block\("Governorate", groupBy\(live,/);
  assert.match(workbook, /block\("Source", groupBy\(live,/);
  assert.match(workbook, /block\("WhatsApp status", groupBy\(live,/);

  // ── 6. Returns are never a bare zero; the sync's note reaches the emails ──
  const empty = parseSummary({});
  const daily = buildDailyReportContent({ day: "2026-12-18", monthToDate: empty, staleForHours: null, syncError: `${SYNC_QUIET_NOTE_PREFIX} 25865 has been found for more than a day; the read may be sitting behind deleted order numbers.`, yesterday: empty });
  const dailyText = JSON.stringify(daily);
  assert.match(dailyText, /Note: the order copy from Easy Orders reported a problem \(no order newer than number 25865/, "🔴 a stuck copy is never mailed as a plain \"no orders\"");
  assert.doesNotMatch(JSON.stringify(buildDailyReportContent({ day: "2026-12-18", monthToDate: empty, staleForHours: null, syncError: null, yesterday: empty })), /reported a problem/, "a clean state adds no note");
  assert.equal(syncProblemNote("  "), null);
  assert.equal(isSyncQuietNote(`${SYNC_QUIET_NOTE_PREFIX} 1 has been found`), true);
  assert.equal(isSyncQuietNote("Easy Orders answered 500: down"), false);
  const dashboard = readFileSync(new URL("../src/components/admin/satoslim/satoslim-dashboard.tsx", import.meta.url), "utf8");
  assert.match(dashboard, /read\.summary\.returns\.orders \? formatCount\(read\.summary\.returns\.orders\) : "None recorded"/, "🔴 the Returns tile never shows a bare 0");
  assert.match(dashboard, /r\?\.orders \? formatCount\(r\.orders\) : "None"/, "nor does the By-day column");
  assert.doesNotMatch(dashboard, /governorates\.slice\(0, 30\)/, "every governorate is listed, never the first 30");
  const content = readFileSync(new URL("../src/lib/satoslim-orders/daily-report-content.ts", import.meta.url), "utf8");
  assert.match(content, /\["Returns", returnsCount\(current\.returns\.orders\), returnsCount\(previous\.returns\.orders\)/, "the weekly and monthly comparison never shows a bare 0");

  // ── 7. The sync reads recent orders again ──
  assert.equal(REFRESH_WINDOW_DAYS, 14);
  assert.equal(refreshReadsFor(30), REFRESH_READS_PER_RUN);
  assert.equal(refreshReadsFor(3), 3, "never more than the budget left");
  assert.equal(refreshReadsFor(0), 0);
  const sync = readFileSync(new URL("../src/lib/satoslim-orders/sync.ts", import.meta.url), "utf8");
  assert.match(sync, /\.gte\("ordered_at", since\)\s*\.order\("synced_at", \{ ascending: true \}\)/, "🔴 the refresh reads the least recently read recent orders first");

  // ── 8. A chat is never left "claimed"; a failed status read says so ──
  const recent = new Date(Date.now() - 5 * 60_000).toISOString();
  const order = { customer_first_name: "منى", customer_phone: "01012345678", easy_orders_id: "eo-1", order_number: 25900, ordered_at: recent, total_value: 495, units: 2 };
  const updates: Array<{ id: string; patch: Record<string, unknown> }> = [];
  let failUpdates = 0;
  const base: Partial<SatoslimStartDeps> = {
    claim: (async () => "chat-1") as unknown as SatoslimStartDeps["claim"],
    claimsToNumber: async () => [],
    line: () => ({ businessAccountId: "waba", phoneNumberId: "line" }),
    now: () => new Date(),
    production: () => true,
    replacementClaims: async () => [],
    settings: async () => settingsFromRow({ enabled: true }),
    templateStatus: async () => "approved",
    token: () => "token",
    update: (async (id: string, patch: Record<string, unknown>) => {
      if (failUpdates > 0) {
        failUpdates -= 1;
        throw new Error("fetch failed");
      }
      updates.push({ id, patch });
    }) as unknown as SatoslimStartDeps["update"],
  };
  const threw = await startSatoslimConfirmations([order], { deps: { ...base, send: async () => { throw new Error("socket hang up"); } } });
  assert.equal(threw.failed, 1, "🔴 a send that throws is a failed send, never a crash that leaves the chat claimed");
  assert.equal(updates.at(-1)?.patch.status, "failed");
  assert.match(String(updates.at(-1)?.patch.failure), /the send threw: socket hang up/);
  failUpdates = 1;
  const retried = await startSatoslimConfirmations([order], { deps: { ...base, send: async () => ({ ok: true, wamid: "w1" }) } });
  assert.equal(retried.sent, 1);
  assert.equal(updates.at(-1)?.patch.status, "sent", "🔴 a save that failed once after the send is asked again");
  const unreadable = await startSatoslimConfirmations([order], { deps: { ...base, send: async () => ({ ok: true, wamid: "w2" }), templateStatus: async () => { throw new Error("Graph down"); } } });
  assert.equal(unreadable.outcome, "off");
  assert.match(String(unreadable.because), /could not be asked whether the template is approved/, "🔴 a failed read is never called \"not approved yet\"");

  // ── 9. The buyers' chats are fenced from the Talent Acquisition seat ──
  const fence = readFileSync(new URL("../src/lib/recruitment/workspace/fence.ts", import.meta.url), "utf8");
  const body = fence.slice(fence.indexOf("export async function inboxConversationsHiddenFrom"), fence.indexOf("export async function fenceDistrictBoards"));
  assert.match(body, /\.from\("satoslim_whatsapp_conversations"\)\.select\("wa_id"\)\.in\("wa_id", batch\)/, "🔴 a Satoslim buyer's number is hidden from the seat like an HR applicant's");
  assert.match(body, /hrWaIds\.add\(buyer\.wa_id\)/);
}
