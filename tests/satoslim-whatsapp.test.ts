// Satoslim order-confirmation WhatsApp bot (owner, 6 Dec 2026; the chat rebuilt 8 Dec 2026) — the pure rules only. No
// database, no network, no send: the start guards, the inbound routing and split, the template's three blanks and button
// payloads, and what each reply does to a chat — Arabic only, Confirm closes the chat, and the two choices
// (العروض والأسعار with the specialist, سؤال طبي with the six approved health answers and the doctor's page).

import assert from "node:assert/strict";
import { createHash } from "node:crypto";

import {
  decideInboundStep,
  decisionButtonsMessage,
  effectiveAutoReplies,
  faqMenuMessage,
  healthReplyId,
  isRoutableConversation,
  normaliseArabic,
  orderSkipReason,
  outgoingMessage,
  parseAsk,
  parseBuyerDecision,
  parseMidChatQuestion,
  parseOfferChoice,
  pickConversation,
  readStoredReplyKey,
  replyVars,
  SATOSLIM_AUTO_REPLIES,
  SATOSLIM_CHANGE_STEP,
  SATOSLIM_DECISION_PAYLOADS,
  SATOSLIM_DEFAULT_BUTTONS,
  SATOSLIM_DEFAULT_TEMPLATE_BODY,
  SATOSLIM_DOCTOR_PAGE,
  SATOSLIM_FAQ_BUTTONS,
  SATOSLIM_HEALTH_TITLES,
  SATOSLIM_LIST_ROW_MAX,
  SATOSLIM_LIST_ROWS_MAX,
  SATOSLIM_OFFERS,
  SATOSLIM_REPLY_BUTTONS_MAX,
  SATOSLIM_TEAM_PHONE,
  satoslimCandidateSenders,
  satoslimTemplateMessage,
  sendsTodayToNumber,
  settingsFromRow,
  splitSatoslimDelivery,
  startGateRefusal,
  templateSubmissionRequest,
  templateValues,
  templateViolations,
  waIdFromPhone,
  type SatoslimConversationState,
  type SatoslimOutgoing,
  type SatoslimStepContext,
} from "../src/lib/satoslim-orders/whatsapp/rules.ts";
import { SATOSLIM_HEALTH_ANSWERS, type SatoslimHealthKey } from "../src/lib/satoslim-orders/health-answers.ts";
import { healthAnswersFor, healthConditionsIn } from "../src/lib/satoslim-orders/whatsapp/health-conditions.ts";

const LINE = "1319071451278873";
const OTHER_LINE = "477586495433549";
const NOW = new Date("2026-12-06T12:00:00Z"); // 14:00 Cairo

const ORDER = {
  customer_first_name: "منى",
  customer_phone: "+201001234567",
  easy_orders_id: "6b7e0a52-0000-4000-8000-000000000001",
  governorate: "Cairo",
  order_number: 25412,
  ordered_at: "2026-12-06T11:30:00Z",
  total_value: 1250,
  units: 2,
};

function delivery(...changes: Array<{ line: string; messages?: unknown[]; statuses?: unknown[] }>) {
  return {
    entry: [
      {
        changes: changes.map((change) => ({
          field: "messages",
          value: { messaging_product: "whatsapp", metadata: { display_phone_number: "201098500699", phone_number_id: change.line }, ...(change.messages ? { messages: change.messages } : {}), ...(change.statuses ? { statuses: change.statuses } : {}) },
        })),
        id: "2265574670642375",
      },
    ],
    object: "whatsapp_business_account",
  };
}

function context(): SatoslimStepContext {
  return { buttons: SATOSLIM_DEFAULT_BUTTONS, replies: effectiveAutoReplies(new Map()), vars: replyVars(ORDER) };
}

function state(partial: Partial<SatoslimConversationState>): SatoslimConversationState {
  return { answers: {}, buyerDecision: null, currentQuestionKey: null, doneReplySent: false, status: "sent", ...partial };
}

export async function runSatoslimWhatsAppTests() {
  // ── The start guards: nothing is sent unless every lock is open ──
  assert.equal(startGateRefusal({ enabled: true, hasLine: true, hasToken: true, production: true }), null);
  assert.match(startGateRefusal({ enabled: false, hasLine: true, hasToken: true, production: true }) ?? "", /switch/, "the switch off sends nothing");
  assert.match(startGateRefusal({ enabled: true, hasLine: true, hasToken: true, production: false }) ?? "", /production/, "staging and local never send");
  assert.ok(startGateRefusal({ enabled: true, hasLine: true, hasToken: false, production: true }), "no token, no send");
  assert.ok(startGateRefusal({ enabled: true, hasLine: false, hasToken: true, production: true }), "no line, no send");
  assert.equal(settingsFromRow(null).enabled, false, "a missing settings row is OFF");
  assert.equal(settingsFromRow({ enabled: null }).enabled, false, "a NULL switch is OFF");

  assert.equal(orderSkipReason(ORDER, { now: NOW, sentTodayToNumber: 0 }), null, "a fresh order with a phone is greeted");
  assert.equal(orderSkipReason({ ...ORDER, customer_phone: null }, { now: NOW, sentTodayToNumber: 0 }), "no_phone");
  assert.equal(orderSkipReason({ ...ORDER, customer_phone: "12" }, { now: NOW, sentTodayToNumber: 0 }), "no_phone");
  assert.equal(orderSkipReason({ ...ORDER, ordered_at: "2026-12-06T09:59:00Z" }, { now: NOW, sentTodayToNumber: 0 }), "too_old", "older than two hours is never greeted");
  assert.equal(orderSkipReason({ ...ORDER, ordered_at: "2026-12-06T10:01:00Z" }, { now: NOW, sentTodayToNumber: 0 }), null, "just inside two hours is greeted");
  assert.equal(orderSkipReason({ ...ORDER, ordered_at: "not a date" }, { now: NOW, sentTodayToNumber: 0 }), "too_old");
  assert.equal(orderSkipReason(ORDER, { now: NOW, sentTodayToNumber: 3 }), "daily_cap", "a fourth template to one number in a day is refused");
  assert.equal(orderSkipReason(ORDER, { now: NOW, sentTodayToNumber: 2 }), null);
  assert.equal(waIdFromPhone("+201001234567"), "201001234567");

  // The daily cap counts Cairo days and only real sends.
  const claims = [
    { created_at: "2026-12-05T22:30:00Z", status: "sent" }, // 00:30 Cairo on 6 Dec — today
    { created_at: "2026-12-05T21:30:00Z", status: "done" }, // 23:30 Cairo on 5 Dec — yesterday
    { created_at: "2026-12-06T08:00:00Z", status: "failed" },
    { created_at: "2026-12-06T09:00:00Z", status: "skipped" },
    { created_at: "2026-12-06T10:00:00Z", status: "claimed" },
  ];
  assert.equal(sendsTodayToNumber(claims, NOW), 2, "yesterday (Cairo), failures and skips are not counted");

  // ── The template: three blanks in order, the three buttons carry fixed payloads ──
  assert.deepEqual(templateValues(ORDER), { "body:1": "منى", "body:2": "2", "body:3": "1,250" });
  assert.equal(templateValues({ ...ORDER, customer_first_name: "  " })["body:1"], "عميلنا", "an empty name is never sent as a blank");
  const message = satoslimTemplateMessage(settingsFromRow(null), ORDER) as { type: string; template: { name: string; language: { code: string }; components: Array<Record<string, unknown>> } };
  assert.equal(message.type, "template");
  assert.equal(message.template.name, "satoslim_order_confirmation");
  assert.equal(message.template.language.code, "ar");
  const body = message.template.components.find((component) => component.type === "body") as { parameters: Array<{ text: string }> };
  assert.deepEqual(body.parameters.map((parameter) => parameter.text), ["منى", "2", "1,250"]);
  const buttons = message.template.components.filter((component) => component.type === "button") as Array<{ index: string; parameters: Array<{ payload: string }> }>;
  assert.deepEqual(buttons.map((button) => [button.index, button.parameters[0]!.payload]), [["0", "SATOSLIM_CONFIRM"], ["1", "SATOSLIM_CHANGE"], ["2", "SATOSLIM_CANCEL"]]);

  const defaults = settingsFromRow(null);
  assert.deepEqual(templateViolations({ body: defaults.templateBody, buttons: defaults.buttons, language: "ar", name: defaults.templateName }), [], "the default wording is submittable");
  assert.ok(templateViolations({ body: "أهلاً {{1}} عندك {{2}} علبة", buttons: defaults.buttons, language: "ar", name: "x" }).some((problem) => problem.includes("{{3}}")), "dropping a blank is refused");
  assert.ok(templateViolations({ body: SATOSLIM_DEFAULT_TEMPLATE_BODY, buttons: { ...defaults.buttons, cancel: defaults.buttons.confirm }, language: "ar", name: "x" }).length > 0, "two identical buttons are refused");
  const request = templateSubmissionRequest(defaults) as { category: string; components: Array<{ type: string; buttons?: Array<{ type: string }>; example?: { body_text: string[][] } }> };
  assert.equal(request.category, "UTILITY");
  assert.equal(request.components[0]!.example!.body_text[0]!.length, 3);
  assert.deepEqual(request.components[1]!.buttons!.map((button) => button.type), ["QUICK_REPLY", "QUICK_REPLY", "QUICK_REPLY"]);

  // ── Routing: only a buyer the bot is talking to leaves the recruitment pipeline ──
  assert.equal(isRoutableConversation({ status: "sent", template_sent_at: "2026-12-05T12:00:00Z" }, NOW), true);
  assert.equal(isRoutableConversation({ status: "open", template_sent_at: "2026-12-06T11:00:00Z" }, NOW), true);
  assert.equal(isRoutableConversation({ status: "done", template_sent_at: "2026-12-06T11:00:00Z" }, NOW), true, "a thank-you after the end reaches the bot, not the CV bot");
  assert.equal(isRoutableConversation({ status: "sent", template_sent_at: "2026-11-28T12:00:00Z" }, NOW), false, "older than seven days goes back to recruitment");
  assert.equal(isRoutableConversation({ status: "failed", template_sent_at: null }, NOW), false);
  assert.equal(isRoutableConversation({ status: "skipped", template_sent_at: null }, NOW), false);
  assert.equal(isRoutableConversation({ status: "claimed", template_sent_at: null }, NOW), false);
  const newer = { id: "b", status: "open", template_sent_at: "2026-12-06T11:00:00Z" };
  assert.equal(pickConversation([{ id: "a", status: "done", template_sent_at: "2026-12-04T11:00:00Z" }, newer], NOW)?.id, "b", "a buyer with two orders answers the newer one");

  const buyerTap = { button: { payload: "SATOSLIM_CONFIRM", text: "تأكيد الطلب" }, from: "201001234567", id: "wamid.buyer", timestamp: "1765022400", type: "button" };
  const applicantCv = { document: { filename: "cv.pdf", id: "media1", mime_type: "application/pdf" }, from: "201112223334", id: "wamid.cv", type: "document" };
  const handsetMessage = { from: "201001234567", id: "wamid.handset", text: { body: "hi" }, type: "text" };
  const mixed = delivery({ line: LINE, messages: [buyerTap, applicantCv], statuses: [{ id: "wamid.out", status: "read" }] }, { line: OTHER_LINE, messages: [handsetMessage] });
  assert.deepEqual(satoslimCandidateSenders(mixed, LINE).sort(), ["201001234567", "201112223334"]);
  const split = splitSatoslimDelivery(mixed, LINE, new Set(["201001234567"]));
  assert.equal(split.taken.length, 1);
  assert.deepEqual(split.taken[0], { messageType: "button", phoneNumberId: LINE, replyId: "SATOSLIM_CONFIRM", text: "تأكيد الطلب", waId: "201001234567", wamid: "wamid.buyer" });
  const keptChanges = (split.payload as typeof mixed).entry[0]!.changes;
  assert.deepEqual((keptChanges[0]!.value as { messages: unknown[] }).messages, [applicantCv], "the applicant's CV in the same change still reaches recruitment");
  assert.ok((keptChanges[0]!.value as { statuses?: unknown[] }).statuses, "ticks stay");
  assert.deepEqual((keptChanges[1]!.value as { messages: unknown[] }).messages, [handsetMessage], "the same number on another line is untouched");
  assert.equal(splitSatoslimDelivery(mixed, LINE, new Set()).payload, mixed, "no buyer, the very same object");
  assert.equal(splitSatoslimDelivery(mixed, LINE, new Set(["209999999999"])).payload, mixed);
  assert.equal(mixed.entry[0]!.changes[0]!.value.messages!.length, 2, "the input is never mutated");

  // ── Reading the decision ──
  assert.equal(parseBuyerDecision({ replyId: SATOSLIM_DECISION_PAYLOADS.cancel, text: "anything" }, SATOSLIM_DEFAULT_BUTTONS), "cancel", "the payload wins over the words");
  assert.equal(parseBuyerDecision({ replyId: null, text: "إلغاء الطلب" }, SATOSLIM_DEFAULT_BUTTONS), "cancel");
  assert.equal(parseBuyerDecision({ replyId: null, text: "الغاء" }, SATOSLIM_DEFAULT_BUTTONS), "cancel", "hamza or none");
  assert.equal(parseBuyerDecision({ replyId: null, text: "ايوه اكد" }, SATOSLIM_DEFAULT_BUTTONS), "confirmed");
  assert.equal(parseBuyerDecision({ replyId: null, text: "عايز تعديل" }, SATOSLIM_DEFAULT_BUTTONS), "change");
  assert.equal(parseBuyerDecision({ replyId: null, text: "اكد بس عايز تعديل" }, SATOSLIM_DEFAULT_BUTTONS), null, "two decisions at once is not understood");
  assert.equal(parseBuyerDecision({ replyId: null, text: "السلام عليكم" }, SATOSLIM_DEFAULT_BUTTONS), null);

  // ── The chat (owner, 8 Dec 2026): Arabic only, no question after Confirm, and two choices in their place ──
  const ctx = context();
  type Sent = { kind: string; text?: string; body?: string };
  const sent = (step: { send: unknown[] }, index = 0) => step.send[index] as Sent;
  type Wire = { interactive: { body: { text: string }; action: { buttons: Array<{ reply: { id: string; title: string } }> } } };
  const wire = (step: { send: SatoslimOutgoing[] }, index = 0) => outgoingMessage(step.send[index]!, SATOSLIM_DEFAULT_BUTTONS) as unknown as Wire;
  const TWO_CHOICES = [
    { id: "FAQ|offers", title: "العروض والأسعار" },
    { id: "FAQ|medical", title: "سؤال طبي" },
  ];

  // 🔒 A tap on Confirm IS the confirmation: the chat ends there, with ONE message and the two buttons.
  const confirmed = decideInboundStep(state({}), { replyId: "SATOSLIM_CONFIRM", text: "تأكيد الطلب" }, ctx);
  assert.equal(confirmed.outcome, "confirmed");
  assert.equal(confirmed.patch.buyer_decision, "confirmed");
  assert.equal(confirmed.patch.status, "done", "confirm closes the chat at once");
  assert.equal(confirmed.patch.current_question_key, null, "no question follows confirm: no language, no delivery time, no address");
  assert.deepEqual(confirmed.patch.answers, {}, "nothing is asked, so nothing is kept");
  assert.equal(confirmed.send.length, 1, "one message");
  assert.equal(sent(confirmed).kind, "faq_menu");
  assert.match(sent(confirmed).body ?? "", /طلبك اتأكد يا منى/, "the confirmation names the buyer");
  assert.deepEqual(wire(confirmed).interactive.action.buttons.map((button) => button.reply), TWO_CHOICES, "العروض والأسعار and سؤال طبي");
  const typedYes = decideInboundStep(state({}), { replyId: null, text: "تمام" }, ctx);
  assert.equal(typedYes.outcome, "confirmed", "a typed yes is the same as the button");
  assert.equal(typedYes.patch.status, "done");
  // An English buyer is understood, and answered in Arabic.
  const englishYes = decideInboundStep(state({}), { replyId: null, text: "ok" }, ctx);
  assert.equal(englishYes.outcome, "confirmed");
  assert.match(sent(englishYes).body ?? "", /طلبك اتأكد/, "the answer is Arabic");
  assert.doesNotMatch(sent(englishYes).body ?? "", /[A-Za-z]/, "with no English word in it");
  assert.equal(decideInboundStep(state({}), { replyId: "SATOSLIM_CONFIRM", text: null }, ctx).outcome, "confirmed", "a tap with no words is still a tap");

  const changed = decideInboundStep(state({}), { replyId: "SATOSLIM_CHANGE", text: null }, ctx);
  assert.equal(changed.outcome, "change_requested");
  assert.equal(changed.patch.buyer_decision, "change");
  assert.equal(changed.patch.current_question_key, SATOSLIM_CHANGE_STEP, "change asks what to change, with no language question first");
  assert.match(sent(changed).text ?? "", /اكتب لنا التعديل/);
  const atChange = (answers: Record<string, unknown> = {}) => state({ answers, buyerDecision: "change", currentQuestionKey: SATOSLIM_CHANGE_STEP, status: "open" });
  const changeText = decideInboundStep(atChange(), { replyId: null, text: "عايز اغير العنوان" }, ctx);
  assert.equal(changeText.outcome, "completed");
  assert.equal(changeText.patch.status, "done");
  assert.deepEqual(changeText.patch.answers, { change_request: "عايز اغير العنوان" }, "the change is kept as written");
  assert.equal(sent(changeText).kind, "faq_menu", "then the two buttons");
  assert.match(sent(changeText).body ?? "", /شكراً يا منى/);
  assert.deepEqual(wire(changeText).interactive.action.buttons.map((button) => button.reply), TWO_CHOICES);
  const changeOffer = decideInboundStep(atChange(), { replyId: null, text: "عايزها 3 علب" }, ctx);
  assert.equal(changeOffer.outcome, "offer_chosen");
  assert.equal(changeOffer.patch.status, "done");
  assert.deepEqual(changeOffer.patch.answers, { change_request: "عايزها 3 علب", offer_choice: { boxes: 3, price: 660 } }, "a change that names an offer keeps the words and the offer");

  const cancelled = decideInboundStep(state({}), { replyId: "SATOSLIM_CANCEL", text: null }, ctx);
  assert.equal(cancelled.outcome, "cancelled");
  assert.equal(cancelled.patch.buyer_decision, "cancel");
  assert.equal(cancelled.patch.status, "done");
  assert.match(sent(cancelled).text ?? "", /25412/, "the cancellation names the order");

  const mumble = decideInboundStep(state({}), { replyId: null, text: "مين معايا" }, ctx);
  assert.equal(mumble.outcome, "unrecognised");
  assert.equal(sent(mumble).kind, "decision_buttons", "the three choices are offered again");

  // 🔒 A chat parked on a step that no longer exists (two were left on the language question on 8 Dec 2026) is never
  // told "not understood": its next message moves it on.
  for (const parkedAt of ["__language", "delivery_time", "address_check"]) {
    const parked = decideInboundStep(state({ buyerDecision: "confirmed", currentQuestionKey: parkedAt, status: "open" }), { replyId: null, text: parkedAt === "__language" ? "عربي" : "صحيح" }, ctx);
    assert.equal(parked.outcome, "completed", `a confirmed chat parked at ${parkedAt} closes`);
    assert.equal(parked.patch.status, "done");
    assert.equal(parked.patch.current_question_key, null);
    assert.equal(sent(parked).kind, "faq_menu", "with the confirmation and the two buttons");
    assert.match(sent(parked).body ?? "", /طلبك اتأكد/);
  }
  const parkedAsking = decideInboundStep(state({ buyerDecision: "confirmed", currentQuestionKey: "__language", status: "open" }), { replyId: null, text: "العروض" }, ctx);
  assert.equal(sent(parkedAsking).kind, "offer_list", "a parked chat that asks is answered");
  assert.equal(parkedAsking.patch.status, "done");
  const parkedChange = decideInboundStep(state({ buyerDecision: "change", currentQuestionKey: "__language", status: "open" }), { replyId: null, text: "English" }, ctx);
  assert.equal(parkedChange.outcome, "change_requested", "a parked change is asked for");
  assert.equal(parkedChange.patch.current_question_key, SATOSLIM_CHANGE_STEP);
  assert.equal(decideInboundStep(state({ buyerDecision: "cancel", currentQuestionKey: "__language", status: "open" }), { replyId: null, text: "عربي" }, ctx).outcome, "cancelled");
  const parkedUndecided = decideInboundStep(state({ currentQuestionKey: "__language", status: "open" }), { replyId: null, text: "تأكيد الطلب" }, ctx);
  assert.equal(parkedUndecided.outcome, "confirmed", "a parked chat with no decision yet takes this message as its decision");
  assert.equal(parkedUndecided.patch.current_question_key, null);

  // ── The two choices ──
  const done = (partial: Partial<SatoslimConversationState> = {}) => state({ buyerDecision: "confirmed", status: "done", ...partial });
  // العروض والأسعار: the offers as a list of five rows, the fifth the specialist.
  const offersTap = decideInboundStep(done(), { replyId: "FAQ|offers", text: "العروض والأسعار" }, ctx);
  assert.equal(offersTap.outcome, "faq_answered");
  assert.equal(sent(offersTap).kind, "offer_list");
  for (const price of ["330", "495", "660", "990", "1650", "25%", "33%", "40%"]) assert.ok((sent(offersTap).body ?? "").includes(price), `the offers carry ${price}`);
  assert.equal(offersTap.patch.answers?.offers_shown, true, "the list is remembered, so a bare \"2\" next is read as an offer");
  assert.equal(offersTap.patch.done_reply_sent, undefined, "a choice never uses up the after-chat reply");
  type ListWire = { interactive: { type: string; action: { button: string; sections: Array<{ rows: Array<{ id: string; title: string; description?: string }> }> } } };
  const list = outgoingMessage(offersTap.send[0]!, SATOSLIM_DEFAULT_BUTTONS) as unknown as ListWire;
  assert.equal(list.interactive.type, "list");
  const rows = list.interactive.action.sections[0]!.rows;
  assert.deepEqual(rows.map((row) => row.id), ["OFFER|1", "OFFER|2", "OFFER|3", "OFFER|5", "TEAM|contact"], "all four prices, then the specialist");
  assert.equal(rows[1]!.title, "علبتين - 495 جنيه");
  assert.equal(rows[1]!.description, "بدل 660 (خصم 25%)");
  assert.equal(rows[4]!.title, "التواصل مع مختص");
  assert.ok(rows.length <= SATOSLIM_LIST_ROWS_MAX, "Meta takes at most ten rows");
  for (const row of rows) assert.ok(row.title.length <= SATOSLIM_LIST_ROW_MAX, `${row.title} fits a list row`);
  // التواصل مع مختص: the team line, and the chat is marked for a person (the team alert follows in inbound.ts).
  const TEAM = `للتواصل مع المختص: اتصل أو ابعت واتساب على ${SATOSLIM_TEAM_PHONE} 📞`;
  const contact = decideInboundStep(done(), { replyId: "TEAM|contact", text: "التواصل مع مختص" }, ctx);
  assert.equal(contact.outcome, "handed_over");
  assert.equal(sent(contact).text, TEAM);
  assert.equal(SATOSLIM_TEAM_PHONE, "01050277042", "the team line he chose");
  assert.deepEqual(contact.patch.answers?.needs_human, ["التواصل مع مختص"], "the chat reads \"Needs a person\"");
  assert.equal(parseAsk({ replyId: null, text: "عايز اكلم مختص" }), "contact", "asked in words too");
  // سؤال طبي (owner, 31 Dec 2026: "Send the six answers", "Open a list of six"): the list, with the doctor's page in it.
  const DOCTOR = `لأي سؤال طبي، كلم دكتور ساتوسليم على صفحتنا على فيسبوك:\n${SATOSLIM_DOCTOR_PAGE} 🩺`;
  assert.equal(SATOSLIM_DOCTOR_PAGE, "https://www.facebook.com/share/1GTaJyMMQ9/");
  const medicalTap = decideInboundStep(done(), { replyId: "FAQ|medical", text: "سؤال طبي" }, ctx);
  const HEALTH_LIST = `سؤالك عن حاجة من دي؟ اختار من القائمة 👇\n\n${DOCTOR}`;
  assert.deepEqual(medicalTap.send, [{ body: HEALTH_LIST, kind: "medical_list" }], "one message: the list, and the doctor's page for anything else");
  type HealthListWire = { interactive: { type: string; body: { text: string }; action: { button: string; sections: Array<{ title: string; rows: Array<{ id: string; title: string }> }> } } };
  const healthList = (outgoingMessage(medicalTap.send[0]!, SATOSLIM_DEFAULT_BUTTONS) as unknown as HealthListWire).interactive;
  assert.equal(healthList.type, "list");
  assert.equal(healthList.body.text, HEALTH_LIST);
  assert.deepEqual(healthList.action.sections.flatMap((section) => section.rows.map((row) => row.title)), ["الحمل", "الرضاعة", "مشاكل الكلى", "مشاكل الكبد", "السكر أو الضغط", "حالة تانية أو أدوية"], "the six, by the names he picked");
  for (const title of [...Object.values(SATOSLIM_HEALTH_TITLES), healthList.action.sections[0]!.title]) assert.ok(title.length <= SATOSLIM_LIST_ROW_MAX, `${title} fits a list row`);
  assert.ok(healthList.action.button.length <= 20, "the list's button fits");

  // 🔒 The words are the owner's, letter for letter: the comments' own for pregnancy and breastfeeding, and his "Fit men
  // and women" wording for the four a man can get.
  const healthReply = (key: SatoslimHealthKey) => ctx.replies[`health_${key}`];
  const healthWords = SATOSLIM_HEALTH_ANSWERS.map((answer) => healthReply(answer.key));
  assert.equal(createHash("sha256").update(healthWords.join("\n")).digest("hex").slice(0, 16), "5aab8558af0d3ddd", "these words were approved one by one: a changed letter needs the owner's new yes, and then this fingerprint moves");
  for (const words of healthWords) {
    assert.ok(words.includes("مكمل غذائي") && words.includes("طبيبك"), "a supplement, and ask your doctor");
    assert.doesNotMatch(words, /علاج|دواء|آمن|طبيعي|فعال|حرق|تخسيس|مضمون|الدم|إنسولين|انسولين|وزن|كيلو|http|[0-9٠-٩]/, "no cure, no promise, no weight, no number and no link");
    assert.doesNotMatch(words, /(?<!مش )مناسب/, "it never says that Satoslim suits somebody");
  }
  for (const { key } of SATOSLIM_HEALTH_ANSWERS) {
    const forAWomanOnly = key === "pregnancy" || key === "breastfeeding";
    assert.equal(/بيكي|تاخديه|تسألي|اسألي|بتاخدي/.test(healthReply(key)), forAWomanOnly, `${key}: only pregnancy and breastfeeding speak to a woman alone`);
    // A row of the list sends its answer alone: the doctor's page stands on the list just above it.
    const row = decideInboundStep(done({ doneReplySent: true }), { replyId: healthReplyId(key), text: SATOSLIM_HEALTH_TITLES[key] }, ctx);
    assert.equal(row.outcome, "faq_answered");
    assert.deepEqual(row.send, [{ kind: "text", text: healthReply(key) }], `the ${key} row sends the ${key} answer`);
  }

  // A buyer who TYPES the condition gets its answer, with the doctor's page under it. Written the way buyers
  // write, never one buyer's own message: this repository is public.
  const TYPED: Array<[string, SatoslimHealthKey]> = [
    ["الجرعات المناسبه لمريض السكر النوع التاني", "diabetes"],
    ["ينفع لمريض ضغط عالي", "diabetes"],
    ["انا عندي ضغط وبخد دوا ليه", "diabetes"],
    ["انا برضع دلوقتي", "breastfeeding"],
    ["سمعت انه مينفعش مع الرضاعه", "breastfeeding"],
    ["عندي دهون علي الكبد ومقاومة انسولين هل ينفعني", "liver"],
    ["عايزه العرض التالت بس هو يناسب مرضى الغده واللي عامل دعامه", "other"],
    ["انا حامل ينفع اخده؟", "pregnancy"],
    ["للحوامل", "pregnancy"],
    ["is it safe in pregnancy?", "pregnancy"],
    ["ana 7amel", "pregnancy"],
    ["I have diabetes", "diabetes"],
    ["عندي ضغط علي شويه", "diabetes"],
    ["معنديش فيس بوك وعندي ضغط", "diabetes"],
    ["ينفع لمرضى الكلى", "kidney"],
    ["عندي كبد دهني", "liver"],
  ];
  for (const [worry, key] of TYPED) {
    const answered = decideInboundStep(done(), { replyId: null, text: worry }, ctx);
    assert.equal(answered.outcome, "faq_answered", `"${worry}" is answered`);
    assert.deepEqual(answered.send, [{ kind: "text", text: `${healthReply(key)}\n\n${DOCTOR}` }], `"${worry}" gets the ${key} answer, then the doctor's page`);
  }
  // Kidney and diabetes are two answers; "do not take it" stands alone.
  assert.deepEqual(decideInboundStep(done(), { replyId: null, text: "عندي سكر وكلى" }, ctx).send, [{ kind: "text", text: healthReply("diabetes") }, { kind: "text", text: `${healthReply("kidney")}\n\n${DOCTOR}` }]);
  assert.deepEqual(healthAnswersFor(["diabetes", "breastfeeding", "other"]), ["breastfeeding"]);
  assert.deepEqual(healthAnswersFor(["other", "kidney"]), ["kidney"], "the nearer answer goes, never the general one beside it");
  // What none of the six is for: a condition the buyer does not have, a side effect they are having, a mis-tap, a total.
  const conditions = (text: string) => healthConditionsIn(normaliseArabic(text));
  for (const text of ["معنديش ضغط ولا سكر", "مش حامل ولا برضع", "الدوا عمل لي حساسيه", "من ساعة ما اخدته عندي مغص والضغط عالي", "لا شكرا ضغط علي الطلب بالخطا", "المبلغ الكلي كام", "عمليه الدفع ازاي", "شكرا من القلب", "باخد الدوا ازاي", "الجرعه", "ينفع لسن 14 سنة", "هو بيخسس قد ايه"]) {
    assert.deepEqual(conditions(text), [], `"${text}" names no condition to answer`);
  }
  assert.deepEqual(conditions("معلش انا عندي تعب في معدتي"), ["other"]);
  assert.deepEqual(conditions("يصلح بعد عمليه التكميم"), ["other"]);
  assert.deepEqual(conditions("باخد دوا للسيوله"), ["other"]);
  assert.equal(sent(decideInboundStep(done(), { replyId: null, text: "معنديش ضغط ولا سكر" }, ctx)).text, DOCTOR, "a medical message that names none of the six gets the doctor's page, as before");
  assert.equal(parseAsk({ replyId: null, text: "لا شكرا ضغط علي الطلب بالخطا" }), null, "pressing the button by mistake is not blood pressure");
  assert.equal(sent(decideInboundStep(done(), { replyId: null, text: "عندي سؤال طبي" }, ctx)).kind, "medical_list", "the button's words, typed");
  assert.equal(sent(decideInboundStep(done(), { replyId: "FAQ|med_pregnancy", text: null }, ctx)).kind, "medical_list", "an old medical button still tapped gets the list");
  // Before the choice: the list, then the answer, and the three choices come again each time. A cancel stays a cancel.
  assert.deepEqual(decideInboundStep(state({}), { replyId: "FAQ|medical", text: "سؤال طبي" }, ctx).send.map((outgoing) => outgoing.kind), ["medical_list", "decision_buttons"]);
  const pickedFirst = decideInboundStep(state({}), { replyId: healthReplyId("liver"), text: "مشاكل الكبد" }, ctx);
  assert.deepEqual(pickedFirst.send.map((outgoing) => outgoing.kind), ["text", "decision_buttons"]);
  assert.equal(pickedFirst.patch.buyer_decision, undefined);
  assert.equal(decideInboundStep(state({}), { replyId: null, text: "الغي الطلب عندي كبد" }, ctx).outcome, "cancelled", "a cancel that says why is still a cancel");
  assert.equal(decideInboundStep(done(), { replyId: null, text: "الغي الطلب انا حامل" }, ctx).outcome, "cancelled", "after the chat too");
  // 🔒 No delivery time, anywhere: when the order arrives is the specialist's to say.
  for (const when of ["الشحن هيوصل امتي؟", "هيوصل امتى", "when will it arrive?"]) {
    const asked = decideInboundStep(done({ doneReplySent: true }), { replyId: null, text: when }, ctx);
    assert.equal(asked.outcome, "faq_answered", `"${when}" is answered`);
    assert.equal(sent(asked).text, TEAM, `"${when}" gets the specialist's number, never a time`);
  }
  assert.equal(sent(decideInboundStep(done(), { replyId: "FAQ|delivery", text: "مواعيد التوصيل" }, ctx)).text, TEAM, "an old delivery button still tapped gets the specialist");
  for (const reply of SATOSLIM_AUTO_REPLIES) {
    assert.doesNotMatch(reply.defaultBody, /48 ساعة|أيام عمل|إمتى|امتى|يوصلك|صحيح/, `the "${reply.label}" reply states no delivery time and asks nothing back`);
    assert.doesNotMatch(reply.defaultBody, /آمن/, `the "${reply.label}" reply never tells a buyer the product is safe`);
    const words = reply.defaultBody.replace(/https?:\/\/\S+/g, "").replace(/\{(?:name|units|total|order|offer|price)\}/g, "");
    assert.doesNotMatch(words, /[A-Za-z]/, `the "${reply.label}" reply has no English`);
  }
  for (const gone of ["language_ask", "faq_delivery", "faq_chronic", "faq_medical_menu", "faq_pregnancy"]) {
    assert.ok(!SATOSLIM_AUTO_REPLIES.some((reply) => reply.key === gone), `the "${gone}" reply is gone`);
    assert.equal(readStoredReplyKey(gone), null, `a saved "${gone}" row is never read`);
  }
  assert.equal(readStoredReplyKey("faq_offers.en"), null, "an English row is never read");
  assert.equal(readStoredReplyKey("faq_doctor"), "faq_doctor");
  const overrides = new Map([["closing", "خلاص"], ["closing.en", "All set"]]);
  assert.equal(effectiveAutoReplies(overrides).closing, "خلاص", "his Arabic wording is the one sent");
  assert.equal(effectiveAutoReplies(new Map()).faq_doctor, DOCTOR, "a reset keeps the doctor's link");

  // After the chat: anything else gets the after-chat reply once, with the two buttons.
  const afterDone = decideInboundStep(done(), { replyId: null, text: "شكرا" }, ctx);
  assert.equal(afterDone.outcome, "after_done");
  assert.equal(afterDone.patch.done_reply_sent, true);
  assert.deepEqual(wire(afterDone).interactive.action.buttons.map((button) => button.reply), TWO_CHOICES);
  const afterDoneAgain = decideInboundStep(done({ doneReplySent: true }), { replyId: null, text: "تمام" }, ctx);
  assert.equal(afterDoneAgain.send.length, 0, "the after-the-end reply goes once per order");
  assert.deepEqual(afterDoneAgain.patch.answers, { later_messages: ["تمام"] }, "later messages are still kept");

  // 🔒 Meta's own limits: at most three reply buttons, at most ten rows, titles of 20.
  assert.equal(SATOSLIM_REPLY_BUTTONS_MAX, 3);
  const buttonsOf = (message: Record<string, unknown>) => (message as unknown as Wire).interactive.action.buttons;
  assert.equal(buttonsOf(faqMenuMessage("x")).length, 2);
  assert.equal(buttonsOf(decisionButtonsMessage("x", SATOSLIM_DEFAULT_BUTTONS)).length, 3);
  for (const title of Object.values(SATOSLIM_FAQ_BUTTONS)) assert.ok(title.length <= 20, `${title} fits a button`);

  // ── Picking an offer (owner, 7 Dec 2026: "when i choose the offers it didn't understand") ──
  const twoBoxes = decideInboundStep(done({ answers: { offers_shown: true }, doneReplySent: true }), { replyId: null, text: "علبتين" }, ctx);
  assert.equal(twoBoxes.outcome, "offer_chosen", "\"علبتين\" is the two-box offer, never the after-chat reply");
  assert.match(sent(twoBoxes).body ?? "", /علبتين بـ 495 جنيه/);
  assert.match(sent(twoBoxes).body ?? "", /25412/, "the reply names the order");
  assert.equal(sent(twoBoxes).kind, "faq_menu", "the two buttons come back under it");
  assert.deepEqual(twoBoxes.patch.answers, { later_messages: ["علبتين"], offer_choice: { boxes: 2, price: 495 }, offers_shown: true }, "the choice is kept for Easy Orders");
  const tapped = decideInboundStep(done(), { replyId: "OFFER|5", text: "5 علب - 990 جنيه" }, ctx);
  assert.match(sent(tapped).body ?? "", /5 علب بـ 990 جنيه/);
  assert.equal(parseOfferChoice({ replyId: null, text: "عايز ٣ علب" }, { offersShown: false })?.boxes, 3, "Arabic digits and a box word");
  assert.equal(parseOfferChoice({ replyId: null, text: "عرض الخمسه" }, { offersShown: false })?.boxes, 5);
  assert.equal(parseOfferChoice({ replyId: null, text: "علبة واحدة" }, { offersShown: false })?.boxes, 1);
  assert.equal(parseOfferChoice({ replyId: null, text: "2" }, { offersShown: true })?.boxes, 2, "a bare count right after the list");
  assert.equal(parseOfferChoice({ replyId: null, text: "2" }, { offersShown: false }), null, "a bare count with no list shown is not an order change");
  assert.equal(parseOfferChoice({ replyId: null, text: "العلبتين بكام" }, { offersShown: true }), null, "asking the two-box price is a question, not a choice");
  assert.equal(sent(decideInboundStep(done(), { replyId: null, text: "العلبتين بكام" }, ctx)).kind, "offer_list", "and it gets the offers list");
  assert.equal(parseOfferChoice({ replyId: null, text: "العلبتين" }, { offersShown: false })?.boxes, 2, "the article is read through");
  assert.equal(parseOfferChoice({ replyId: null, text: "هيوصل خلال 3 ايام؟" }, { offersShown: true }), null, "a number in a delivery question is not an offer");
  assert.equal(parseOfferChoice({ replyId: null, text: "شكرا" }, { offersShown: true }), null);
  assert.equal(parseOfferChoice({ replyId: "TEAM|contact", text: "التواصل مع مختص" }, { offersShown: true }), null, "the specialist row is not an offer");
  assert.deepEqual(SATOSLIM_OFFERS.map((offer) => offer.price), [330, 495, 660, 990], "the same prices as the offers reply");

  // ── Real chats, read back (owner, 7 Dec 2026: "check the previous questions and train yourself on similar situations") ──
  for (const yes of ["تمام", "اوكي", "ok", "ماشي", "اكيد", "ايوة", "تمام شكرا"]) assert.equal(parseBuyerDecision({ replyId: null, text: yes }, SATOSLIM_DEFAULT_BUTTONS), "confirmed", `"${yes}" is a confirm`);
  assert.equal(parseBuyerDecision({ replyId: null, text: "عايز اغير العنوان" }, SATOSLIM_DEFAULT_BUTTONS), "change");
  assert.equal(parseBuyerDecision({ replyId: null, text: "مش عايزه الطلب" }, SATOSLIM_DEFAULT_BUTTONS), "cancel", "\"I don't want it\" is a cancel");
  assert.equal(parseBuyerDecision({ replyId: null, text: "تمام بس عايز اعدل" }, SATOSLIM_DEFAULT_BUTTONS), null, "a yes and a change at once is still not guessed");

  // He pressed Change, then asked "ايه العروض المتاحة": answered, and the change is asked for again.
  const askedAtChange = decideInboundStep(atChange(), { replyId: null, text: "ايه العروض المتاحة" }, ctx);
  assert.equal(askedAtChange.outcome, "faq_answered", "a question at the change step is answered, never kept as the change");
  assert.deepEqual(askedAtChange.send.map((outgoing) => outgoing.kind), ["offer_list", "text"]);
  assert.match(sent(askedAtChange, 1).text ?? "", /اكتب لنا التعديل/);
  assert.equal(askedAtChange.patch.status, undefined, "the chat stays open");
  assert.equal(askedAtChange.patch.answers?.change_request, undefined);
  assert.equal(askedAtChange.patch.answers?.offers_shown, true);
  // Then "علبتين" from the list: the offer IS the change, and the chat ends on the offer's reply.
  const pickedAtChange = decideInboundStep(atChange({ offers_shown: true }), { replyId: null, text: "علبتين" }, ctx);
  assert.equal(pickedAtChange.outcome, "offer_chosen");
  assert.equal(pickedAtChange.patch.status, "done");
  assert.deepEqual(pickedAtChange.patch.answers, { change_request: "علبتين", offer_choice: { boxes: 2, price: 495 }, offers_shown: true });
  const deliveryAtChange = decideInboundStep(atChange(), { replyId: null, text: "الشحن هيوصل امتي؟" }, ctx);
  assert.equal(deliveryAtChange.outcome, "faq_answered", "a delivery question too");
  assert.equal(sent(deliveryAtChange).text, TEAM, "answered with the specialist's number");
  const realChange = decideInboundStep(atChange(), { replyId: null, text: "عايز اغير العنوان والتوصيل بعد الضهر" }, ctx);
  assert.equal(realChange.outcome, "completed", "a change that only mentions delivery is still the change");
  assert.equal(realChange.patch.answers?.change_request, "عايز اغير العنوان والتوصيل بعد الضهر");
  assert.equal(parseMidChatQuestion({ replyId: null, text: "العروض" }), "offers", "the topic alone is a question");
  assert.equal(parseMidChatQuestion({ replyId: null, text: "التوصيل بكره" }), null, "a topic word inside an instruction is not");

  // The same at the three buttons: a question is answered and the three choices come again.
  const askedFirst = decideInboundStep(state({}), { replyId: null, text: "ايه العروض المتاحة" }, ctx);
  assert.deepEqual(askedFirst.send.map((outgoing) => outgoing.kind), ["offer_list", "decision_buttons"]);
  assert.match(sent(askedFirst, 1).body ?? "", /25412/, "asked again by order number");
  assert.equal(askedFirst.patch.buyer_decision, undefined, "no choice is made for the buyer");
  const worryFirst = decideInboundStep(state({}), { replyId: null, text: "عندي سكر" }, ctx);
  assert.equal(worryFirst.outcome, "faq_answered", "a worry written before the buttons is answered too");
  assert.deepEqual(worryFirst.send.map((outgoing) => outgoing.kind), ["text", "decision_buttons"]);
  assert.equal(sent(worryFirst).text, `${ctx.replies.health_diabetes}\n\n${DOCTOR}`);
  const offerFirst = decideInboundStep(state({ answers: { offers_shown: true } }), { replyId: "OFFER|3", text: "3 علب - 660 جنيه" }, ctx);
  assert.equal(offerFirst.outcome, "offer_chosen", "an offer picked before the buttons ends the chat on the offer, with no language question");
  assert.equal(offerFirst.patch.buyer_decision, "change", "it is a change to the order");
  assert.equal(offerFirst.patch.status, "done");
  assert.match(sent(offerFirst).body ?? "", /3 علب بـ 660 جنيه/);
}
