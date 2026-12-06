// Satoslim order-confirmation WhatsApp bot (owner, 6 Dec 2026) — the pure rules only. No database, no network, no
// send: the start guards, the inbound routing and split, the template's three blanks and button payloads, and what
// each reply does to a chat.

import assert from "node:assert/strict";

import {
  decideInboundStep,
  effectiveAutoReplies,
  isRoutableConversation,
  mergeQuestions,
  nextQuestion,
  orderSkipReason,
  parseBuyerDecision,
  pickConversation,
  questionMessage,
  questionOptionReplyId,
  replyVars,
  SATOSLIM_DECISION_PAYLOADS,
  SATOSLIM_DEFAULT_BUTTONS,
  SATOSLIM_DEFAULT_TEMPLATE_BODY,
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
  type SatoslimStepContext,
} from "../src/lib/satoslim-orders/whatsapp/rules.ts";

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
  return { buttons: SATOSLIM_DEFAULT_BUTTONS, questions: mergeQuestions([]), replies: effectiveAutoReplies(new Map()), vars: replyVars(ORDER) };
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

  // ── The next step of the chat ──
  const ctx = context();
  const confirmed = decideInboundStep(state({}), { replyId: "SATOSLIM_CONFIRM", text: "تأكيد الطلب" }, ctx);
  assert.equal(confirmed.outcome, "confirmed");
  assert.equal(confirmed.patch.buyer_decision, "confirmed");
  assert.equal(confirmed.patch.current_question_key, "delivery_time", "confirm asks the first question");
  assert.equal(confirmed.send[0]!.kind, "question");

  const timeAnswered = decideInboundStep(state({ currentQuestionKey: "delivery_time", status: "open" }), { replyId: questionOptionReplyId("delivery_time", "evening"), text: "بالليل" }, ctx);
  assert.deepEqual(timeAnswered.patch.answers, { delivery_time: "بالليل" }, "the tapped answer is saved");
  assert.equal(timeAnswered.patch.current_question_key, "address_check");

  const typedNumber = decideInboundStep(state({ currentQuestionKey: "delivery_time", status: "open" }), { replyId: null, text: "٢" }, ctx);
  assert.deepEqual(typedNumber.patch.answers, { delivery_time: "بعد الضهر" }, "a typed Arabic number picks that answer");

  const unclear = decideInboundStep(state({ currentQuestionKey: "delivery_time", status: "open" }), { replyId: null, text: "مش عارف" }, ctx);
  assert.equal(unclear.outcome, "unrecognised");
  assert.equal(unclear.patch.answers, undefined, "nothing is saved for an answer that is not one of the choices");
  assert.deepEqual(unclear.send.map((outgoing) => outgoing.kind), ["text", "question"], "the question is asked again");

  const last = decideInboundStep(state({ answers: { delivery_time: "بالليل" }, currentQuestionKey: "address_check", status: "open" }), { replyId: null, text: "صحيح" }, ctx);
  assert.equal(last.outcome, "completed");
  assert.equal(last.patch.status, "done");
  assert.deepEqual(last.patch.answers, { address_check: "صحيح", delivery_time: "بالليل" });
  assert.equal(last.send[0]!.kind, "text");
  assert.match((last.send[0] as { text: string }).text, /منى/, "the closing reply names the buyer");

  const changed = decideInboundStep(state({}), { replyId: "SATOSLIM_CHANGE", text: null }, ctx);
  assert.equal(changed.patch.buyer_decision, "change");
  const changeText = decideInboundStep(state({ buyerDecision: "change", currentQuestionKey: changed.patch.current_question_key ?? null, status: "open" }), { replyId: null, text: "عايزها 3 علب" }, ctx);
  assert.deepEqual(changeText.patch.answers, { change_request: "عايزها 3 علب" });
  assert.equal(changeText.patch.status, "done");

  const cancelled = decideInboundStep(state({}), { replyId: "SATOSLIM_CANCEL", text: null }, ctx);
  assert.equal(cancelled.patch.status, "done");
  assert.equal(cancelled.patch.buyer_decision, "cancel");
  assert.match((cancelled.send[0] as { text: string }).text, /25412/, "the cancellation names the order");

  const mumble = decideInboundStep(state({}), { replyId: null, text: "مين معايا" }, ctx);
  assert.equal(mumble.outcome, "unrecognised");
  assert.equal(mumble.send[0]!.kind, "decision_buttons", "the three choices are offered again");

  const afterDone = decideInboundStep(state({ status: "done" }), { replyId: null, text: "شكرا" }, ctx);
  assert.equal(afterDone.outcome, "after_done");
  assert.equal(afterDone.patch.done_reply_sent, true);
  const afterDoneAgain = decideInboundStep(state({ doneReplySent: true, status: "done" }), { replyId: null, text: "تمام" }, ctx);
  assert.equal(afterDoneAgain.send.length, 0, "the after-the-end reply goes once per order");
  assert.deepEqual(afterDoneAgain.patch.answers, { later_messages: ["تمام"] }, "later messages are still kept");

  // A switched-off question is skipped; a reordered list follows his order.
  const reordered = mergeQuestions([{ key: "delivery_time", is_active: false }, { key: "address_check", position: 1 }]);
  assert.equal(nextQuestion(reordered, {})?.key, "address_check");
  const withAdded = mergeQuestions([{ is_active: true, key: "q_extra", kind: "free_text", position: 15, prompt: "سؤال إضافي" }]);
  assert.deepEqual(withAdded.map((question) => question.key), ["delivery_time", "q_extra", "address_check"]);
  assert.equal(mergeQuestions([{ key: "q_broken", kind: "list", options: [{ id: "a", title: "x" }], prompt: "?" }]).length, 2, "an added list with one answer is never asked");

  // Three short answers become buttons, more become a list.
  assert.equal((questionMessage(mergeQuestions([])[0]!) as unknown as { interactive: { type: string } }).interactive.type, "button");
  const many = { ...mergeQuestions([])[0]!, options: [1, 2, 3, 4].map((n) => ({ id: `o${n}`, title: `خيار ${n}` })) };
  assert.equal((questionMessage(many) as unknown as { interactive: { type: string } }).interactive.type, "list");
}
