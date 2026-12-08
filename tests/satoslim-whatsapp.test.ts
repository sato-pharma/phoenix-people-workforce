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
  outgoingMessage,
  parseBuyerDecision,
  parseBuyerLanguage,
  parseFaqTopic,
  parseMidChatQuestion,
  parseOfferChoice,
  SATOSLIM_OFFERS,
  pickConversation,
  questionMessage,
  questionOptionReplyId,
  readStoredReplyKey,
  replyVars,
  SATOSLIM_AUTO_REPLIES,
  SATOSLIM_DECISION_PAYLOADS,
  SATOSLIM_DEFAULT_BUTTONS,
  SATOSLIM_FAQ_BUTTONS,
  SATOSLIM_LANGUAGE_REPLY_IDS,
  SATOSLIM_LANGUAGE_STEP,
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
  type SatoslimOutgoing,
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
  type Sent = { kind: string; text?: string; body?: string; menu?: string; language?: string };
  const sent = (step: { send: unknown[] }, index = 0) => step.send[index] as Sent;
  type Wire = { interactive: { body: { text: string }; action: { buttons: Array<{ reply: { id: string; title: string } }> } } };
  const wire = (step: { send: SatoslimOutgoing[] }, index = 0) => outgoingMessage(step.send[index]!, SATOSLIM_DEFAULT_BUTTONS) as unknown as Wire;

  // Every first tap is followed by the language question (owner, 6 Dec 2026: "ask the customer, does he want the reply
  // with Arabic or with English"), the decision kept until the buyer answers it.
  const confirmed = decideInboundStep(state({}), { replyId: "SATOSLIM_CONFIRM", text: "تأكيد الطلب" }, ctx);
  assert.equal(confirmed.outcome, "language_asked");
  assert.equal(confirmed.patch.buyer_decision, "confirmed");
  assert.equal(confirmed.patch.current_question_key, SATOSLIM_LANGUAGE_STEP, "confirm asks the language first");
  assert.equal(sent(confirmed).kind, "language_buttons");
  assert.match(sent(confirmed).body ?? "", /Arabic or English/, "the language question is written in both languages");
  assert.deepEqual(wire(confirmed).interactive.action.buttons.map((button) => button.reply), [
    { id: SATOSLIM_LANGUAGE_REPLY_IDS.ar, title: "عربي" },
    { id: SATOSLIM_LANGUAGE_REPLY_IDS.en, title: "English" },
  ]);

  const atLanguage = (decision: "confirmed" | "change" | "cancel") => state({ buyerDecision: decision, currentQuestionKey: SATOSLIM_LANGUAGE_STEP, status: "open" });
  const arabicChosen = decideInboundStep(atLanguage("confirmed"), { replyId: SATOSLIM_LANGUAGE_REPLY_IDS.ar, text: "عربي" }, ctx);
  assert.equal(arabicChosen.outcome, "confirmed");
  assert.deepEqual(arabicChosen.patch.answers, { language: "ar" }, "the language is kept on the chat");
  assert.equal(arabicChosen.patch.current_question_key, "delivery_time", "then the first question");
  assert.match(wire(arabicChosen).interactive.body.text, /إمتى/);

  const englishChosen = decideInboundStep(atLanguage("confirmed"), { replyId: null, text: "English please" }, ctx);
  assert.deepEqual(englishChosen.patch.answers, { language: "en" }, "a typed English is understood");
  assert.match(wire(englishChosen).interactive.body.text, /When would you like it delivered/, "an English buyer is asked in English");
  assert.deepEqual(wire(englishChosen).interactive.action.buttons.map((button) => button.reply.title), ["Morning", "Afternoon", "Evening"], "and answers in English");
  assert.equal(parseBuyerLanguage({ replyId: null, text: "بالإنجليزي" }), "en");
  assert.equal(parseBuyerLanguage({ replyId: null, text: "١" }), "ar");
  assert.equal(parseBuyerLanguage({ replyId: null, text: "ماشي" }), null);
  const languageUnclear = decideInboundStep(atLanguage("confirmed"), { replyId: null, text: "ماشي" }, ctx);
  assert.equal(languageUnclear.outcome, "unrecognised");
  assert.equal(sent(languageUnclear).kind, "language_buttons", "the language is asked again");
  assert.equal(languageUnclear.patch.answers, undefined);

  const timeAnswered = decideInboundStep(state({ answers: { language: "ar" }, currentQuestionKey: "delivery_time", status: "open" }), { replyId: questionOptionReplyId("delivery_time", "evening"), text: "بالليل" }, ctx);
  assert.deepEqual(timeAnswered.patch.answers, { delivery_time: "بالليل", language: "ar" }, "the tapped answer is saved");
  assert.equal(timeAnswered.patch.current_question_key, "address_check");
  const englishTap = decideInboundStep(state({ answers: { language: "en" }, currentQuestionKey: "delivery_time", status: "open" }), { replyId: null, text: "evening" }, ctx);
  assert.deepEqual(englishTap.patch.answers, { delivery_time: "بالليل", language: "en" }, "an English answer is matched, and kept in the Arabic the agency reads");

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
  assert.equal(sent(last).kind, "text");
  assert.match(sent(last).text ?? "", /منى/, "the closing reply names the buyer");
  assert.equal(sent(last, 1).kind, "faq_menu", "the questions menu follows the closing reply");
  assert.deepEqual(wire(last, 1).interactive.action.buttons.map((button) => button.reply.id), ["FAQ|delivery", "FAQ|offers", "FAQ|medical"]);
  const lastEnglish = decideInboundStep(state({ answers: { delivery_time: "بالليل", language: "en" }, currentQuestionKey: "address_check", status: "open" }), { replyId: null, text: "correct" }, ctx);
  assert.match(sent(lastEnglish).text ?? "", /^Thank you منى/, "the closing reply goes in English");
  assert.equal(sent(lastEnglish, 1).language, "en");

  const changed = decideInboundStep(state({}), { replyId: "SATOSLIM_CHANGE", text: null }, ctx);
  assert.equal(changed.patch.buyer_decision, "change");
  const changeAsk = decideInboundStep(atLanguage("change"), { replyId: SATOSLIM_LANGUAGE_REPLY_IDS.en, text: "English" }, ctx);
  assert.equal(changeAsk.outcome, "change_requested");
  assert.match(sent(changeAsk).text ?? "", /write the change/, "change is asked in the chosen language");
  const changeText = decideInboundStep(state({ answers: { language: "ar" }, buyerDecision: "change", currentQuestionKey: changeAsk.patch.current_question_key ?? null, status: "open" }), { replyId: null, text: "عايزها 3 علب" }, ctx);
  assert.deepEqual(changeText.patch.answers, { change_request: "عايزها 3 علب", language: "ar", offer_choice: { boxes: 3, price: 660 } }, "a change that names an offer keeps the words and the offer");
  assert.equal(changeText.outcome, "offer_chosen");
  assert.equal(changeText.patch.status, "done");

  const cancelTap = decideInboundStep(state({}), { replyId: "SATOSLIM_CANCEL", text: null }, ctx);
  assert.equal(cancelTap.patch.buyer_decision, "cancel");
  const cancelled = decideInboundStep(atLanguage("cancel"), { replyId: SATOSLIM_LANGUAGE_REPLY_IDS.ar, text: "عربي" }, ctx);
  assert.equal(cancelled.outcome, "cancelled");
  assert.equal(cancelled.patch.status, "done");
  assert.match(sent(cancelled).text ?? "", /25412/, "the cancellation names the order");

  const mumble = decideInboundStep(state({}), { replyId: null, text: "مين معايا" }, ctx);
  assert.equal(mumble.outcome, "unrecognised");
  assert.equal(sent(mumble).kind, "decision_buttons", "the three choices are offered again");

  // ── After the chat: the questions menu (owner, 6 Dec 2026, from the agency's answers) ──
  const done = (partial: Partial<SatoslimConversationState> = {}) => state({ status: "done", ...partial });
  const deliveryAnswer = decideInboundStep(done(), { replyId: "FAQ|delivery", text: "مواعيد التوصيل" }, ctx);
  assert.equal(deliveryAnswer.outcome, "faq_answered");
  assert.match(sent(deliveryAnswer).body ?? "", /48 ساعة/);
  assert.match(sent(deliveryAnswer).body ?? "", /3 إلى 5 أيام عمل/);
  assert.equal(sent(deliveryAnswer).menu, "main", "the menu comes back under the answer");
  assert.equal(deliveryAnswer.patch.done_reply_sent, undefined, "a menu question never uses up the after-chat reply");
  const offers = decideInboundStep(done({ answers: { language: "en" } }), { replyId: "FAQ|offers", text: "Offers & prices" }, ctx);
  for (const price of ["330", "495", "660", "990", "1650", "25%", "33%", "40%"]) assert.ok((sent(offers).body ?? "").includes(price), `the offers carry ${price}`);
  assert.match(sent(offers).body ?? "", /boxes/, "in English for an English buyer");
  const medical = decideInboundStep(done(), { replyId: "FAQ|medical", text: "سؤال طبي" }, ctx);
  assert.equal(sent(medical).menu, "medical");
  assert.deepEqual(wire(medical).interactive.action.buttons.map((button) => button.reply.id), ["FAQ|med_pregnancy", "FAQ|med_chronic", "FAQ|med_other"]);
  assert.match(sent(decideInboundStep(done(), { replyId: "FAQ|med_pregnancy", text: null }, ctx)).body ?? "", /لا يُستخدم أثناء الحمل أو الرضاعة/, "pregnancy or breastfeeding: not to be taken");
  assert.match(sent(decideInboundStep(done(), { replyId: "FAQ|med_chronic", text: null }, ctx)).body ?? "", /استشير طبيبك الأول/, "diabetes or pressure: ask your doctor first");
  assert.match(sent(decideInboundStep(done(), { replyId: "FAQ|med_other", text: null }, ctx)).body ?? "", /فيسبوك/, "anything else goes to the doctor");
  // 🔒 Diabetes or blood pressure with NOTHING saved (owner, 8 Dec 2026, "Doctor, plus our page", then "Change the
  // fallback"): the code's own wording is his, word for word, in both languages. It is the text of the saved rows
  // `faq_chronic` and `faq_chronic.en`, so a reset on the page sends the same line, and no wording the bot holds in
  // code tells a buyer the product is safe for them.
  const CHRONIC_AR = "لو عندك سكر أو ضغط، استشير طبيبك الأول، وتقدر كمان تسأل دكتور ساتوسليم على صفحتنا على فيسبوك 🩺";
  const CHRONIC_EN = "If you have diabetes or high blood pressure, ask your doctor first. You can also message the Satoslim doctor on our Facebook page 🩺";
  assert.equal(effectiveAutoReplies(new Map(), "ar").faq_chronic, CHRONIC_AR, "with no saved row the Arabic answer is the doctor wording");
  assert.equal(effectiveAutoReplies(new Map(), "en").faq_chronic, CHRONIC_EN, "with no saved row the English answer is the doctor wording");
  assert.equal(sent(decideInboundStep(done(), { replyId: "FAQ|med_chronic", text: null }, ctx)).body, CHRONIC_AR, "the diabetes button sends it to an Arabic buyer");
  assert.equal(sent(decideInboundStep(done({ answers: { language: "en" } }), { replyId: "FAQ|med_chronic", text: null }, ctx)).body, CHRONIC_EN, "and to an English buyer");
  for (const reply of SATOSLIM_AUTO_REPLIES) {
    assert.doesNotMatch(reply.defaultBody, /آمن/, `the code's "${reply.label}" reply never tells a buyer the product is safe`);
    assert.doesNotMatch(reply.defaultBodyEn, /\bsafe\b/i, `the code's English "${reply.label}" reply never tells a buyer the product is safe`);
  }
  // A typed question is answered too; a medical worry wins over a price word.
  assert.equal(parseFaqTopic({ replyId: null, text: "الشحن بياخد قد ايه؟" }), "delivery");
  assert.equal(parseFaqTopic({ replyId: null, text: "العلبتين بكام" }), "offers");
  assert.equal(parseFaqTopic({ replyId: null, text: "انا حامل ينفع اخده؟ وبكام" }), "med_pregnancy");
  assert.equal(parseFaqTopic({ replyId: null, text: "I have diabetes" }), "med_chronic");
  assert.equal(parseFaqTopic({ replyId: null, text: "شكرا" }), null);
  const typedAfter = decideInboundStep(done({ doneReplySent: true }), { replyId: null, text: "عندي ضغط ينفع؟" }, ctx);
  assert.equal(typedAfter.outcome, "faq_answered", "a typed question is answered even after the after-chat reply");
  assert.deepEqual(typedAfter.patch.answers, { later_messages: ["عندي ضغط ينفع؟"] }, "and still kept");

  const afterDone = decideInboundStep(done(), { replyId: null, text: "شكرا" }, ctx);
  assert.equal(afterDone.outcome, "after_done");
  assert.equal(afterDone.patch.done_reply_sent, true);
  assert.equal(sent(afterDone).kind, "faq_menu", "the after-chat reply carries the menu");
  const afterDoneAgain = decideInboundStep(done({ doneReplySent: true }), { replyId: null, text: "تمام" }, ctx);
  assert.equal(afterDoneAgain.send.length, 0, "the after-the-end reply goes once per order");
  assert.deepEqual(afterDoneAgain.patch.answers, { later_messages: ["تمام"] }, "later messages are still kept");

  // ── Picking an offer (owner, 7 Dec 2026: "when i choose the offers it didn't understand") ──
  // The offers answer is a list of the four offers; the buyer taps one, or writes it.
  const offersAr = decideInboundStep(done(), { replyId: "FAQ|offers", text: "العروض والأسعار" }, ctx);
  assert.equal(sent(offersAr).kind, "offer_list", "the offers come with a list to pick from");
  assert.equal(offersAr.patch.answers?.offers_shown, true, "the list is remembered, so a bare \"2\" next is read as an offer");
  type ListWire = { interactive: { type: string; action: { button: string; sections: Array<{ rows: Array<{ id: string; title: string; description?: string }> }> } } };
  const list = outgoingMessage(offersAr.send[0]!, SATOSLIM_DEFAULT_BUTTONS) as unknown as ListWire;
  assert.equal(list.interactive.type, "list");
  const rows = list.interactive.action.sections[0]!.rows;
  assert.deepEqual(rows.map((row) => row.id), ["OFFER|1", "OFFER|2", "OFFER|3", "OFFER|5"]);
  assert.equal(rows[1]!.title, "علبتين - 495 جنيه");
  assert.equal(rows[1]!.description, "بدل 660 (خصم 25%)");
  for (const row of rows) assert.ok(row.title.length <= 24, `${row.title} fits a list row`);
  // The exact message he sent: "علبتين" typed after the offers.
  const twoBoxes = decideInboundStep(done({ doneReplySent: true, answers: { offers_shown: true } }), { replyId: null, text: "علبتين" }, ctx);
  assert.equal(twoBoxes.outcome, "offer_chosen", "\"علبتين\" is the two-box offer, never the after-chat reply");
  assert.match(sent(twoBoxes).body ?? "", /علبتين بـ 495 جنيه/);
  assert.match(sent(twoBoxes).body ?? "", /25412/, "the reply names the order");
  assert.equal(sent(twoBoxes).menu, "main", "the questions menu comes back under it");
  assert.deepEqual(twoBoxes.patch.answers, { offers_shown: true, later_messages: ["علبتين"], offer_choice: { boxes: 2, price: 495 } }, "the choice is kept for the agency");
  const tapped = decideInboundStep(done({ answers: { language: "en" } }), { replyId: "OFFER|5", text: "5 boxes - 990 EGP" }, ctx);
  assert.match(sent(tapped).body ?? "", /5 boxes offer for 990 EGP/, "in English for an English buyer");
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
  assert.deepEqual(SATOSLIM_OFFERS.map((offer) => offer.price), [330, 495, 660, 990], "the same prices as the offers reply");

  // ── Today's real chats, read back (owner, 7 Dec 2026: "check the previous questions and train yourself on similar
  // situations") — each case is the buyer's exact words. ──
  // 1. "تمام" typed at the template's three buttons was "not understood". The everyday yes, change and no are read.
  for (const yes of ["تمام", "اوكي", "ok", "ماشي", "اكيد", "ايوة", "تمام شكرا"]) assert.equal(parseBuyerDecision({ replyId: null, text: yes }, SATOSLIM_DEFAULT_BUTTONS), "confirmed", `"${yes}" is a confirm`);
  assert.equal(parseBuyerDecision({ replyId: null, text: "عايز اغير العنوان" }, SATOSLIM_DEFAULT_BUTTONS), "change");
  assert.equal(parseBuyerDecision({ replyId: null, text: "مش عايزه الطلب" }, SATOSLIM_DEFAULT_BUTTONS), "cancel", "\"I don't want it\" is a cancel");
  assert.equal(parseBuyerDecision({ replyId: null, text: "تمام بس عايز اعدل" }, SATOSLIM_DEFAULT_BUTTONS), null, "a yes and a change at once is still not guessed");
  const typedYes = decideInboundStep(state({}), { replyId: null, text: "تمام" }, ctx);
  assert.equal(typedYes.outcome, "language_asked", "the first buyer's \"تمام\" goes on, like the button");
  assert.equal(typedYes.patch.buyer_decision, "confirmed");

  // 2. He pressed Change, then asked "ايه العروض المتاحة": the bot kept the question as his change and closed the chat.
  const atChange = (answers: Record<string, unknown> = { language: "ar" }) => state({ answers, buyerDecision: "change", currentQuestionKey: changeAsk.patch.current_question_key ?? null, status: "open" });
  const askedAtChange = decideInboundStep(atChange(), { replyId: null, text: "ايه العروض المتاحة" }, ctx);
  assert.equal(askedAtChange.outcome, "faq_answered", "a question at the change step is answered, never kept as the change");
  assert.deepEqual(askedAtChange.send.map((outgoing) => outgoing.kind), ["offer_list", "text"], "the offers list, then the change is asked again");
  assert.match(sent(askedAtChange, 1).text ?? "", /اكتب لنا التعديل/);
  assert.equal(askedAtChange.patch.status, undefined, "the chat stays open");
  assert.equal(askedAtChange.patch.answers?.change_request, undefined);
  assert.equal(askedAtChange.patch.answers?.offers_shown, true);
  // 3. Then "علبتين" from the list: the offer IS the change, and the chat ends on the offer's reply.
  const pickedAtChange = decideInboundStep(atChange({ language: "ar", offers_shown: true }), { replyId: null, text: "علبتين" }, ctx);
  assert.equal(pickedAtChange.outcome, "offer_chosen");
  assert.equal(pickedAtChange.patch.status, "done");
  assert.deepEqual(pickedAtChange.patch.answers, { change_request: "علبتين", language: "ar", offers_shown: true, offer_choice: { boxes: 2, price: 495 } });
  assert.match(sent(pickedAtChange).body ?? "", /علبتين بـ 495 جنيه/);
  assert.equal(decideInboundStep(atChange(), { replyId: null, text: "الشحن هيوصل امتي؟" }, ctx).outcome, "faq_answered", "a delivery question too");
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
  assert.equal(worryFirst.outcome, "faq_answered", "a worry written as a statement before the buttons is answered too");
  assert.deepEqual(worryFirst.send.map((outgoing) => outgoing.kind), ["text", "decision_buttons"]);
  assert.match(sent(worryFirst).text ?? "", /استشير طبيبك الأول/);
  const offerFirst = decideInboundStep(state({ answers: { offers_shown: true } }), { replyId: "OFFER|3", text: "3 علب - 660 جنيه" }, ctx);
  assert.equal(offerFirst.patch.buyer_decision, "change", "an offer picked before the buttons is a change to it");
  assert.equal(offerFirst.patch.current_question_key, SATOSLIM_LANGUAGE_STEP);
  const offerAfterLanguage = decideInboundStep(state({ answers: { offer_choice: { boxes: 3, price: 660 }, offers_shown: true }, buyerDecision: "change", currentQuestionKey: SATOSLIM_LANGUAGE_STEP, status: "open" }), { replyId: SATOSLIM_LANGUAGE_REPLY_IDS.ar, text: "عربي" }, ctx);
  assert.equal(offerAfterLanguage.outcome, "offer_chosen", "and once the language is known the chat ends on the offer, never asking for the change again");
  assert.match(sent(offerAfterLanguage).body ?? "", /3 علب بـ 660 جنيه/);

  // Between the chat's questions: answered, then the same question again; nothing is saved as the answer.
  const askedMidQuestion = decideInboundStep(state({ answers: { language: "ar" }, currentQuestionKey: "delivery_time", status: "open" }), { replyId: null, text: "الشحن بياخد قد ايه؟" }, ctx);
  assert.equal(askedMidQuestion.outcome, "faq_answered");
  assert.deepEqual(askedMidQuestion.send.map((outgoing) => outgoing.kind), ["text", "question"]);
  assert.match(sent(askedMidQuestion).text ?? "", /48 ساعة/);
  const askedAtAddress = decideInboundStep(state({ answers: { delivery_time: "بالليل", language: "ar" }, currentQuestionKey: "address_check", status: "open" }), { replyId: null, text: "انا حامل ينفع اخده؟" }, ctx);
  assert.equal(askedAtAddress.outcome, "faq_answered", "a question at the address is answered, never saved as the address");
  assert.match(sent(askedAtAddress).text ?? "", /الحمل أو الرضاعة/);
  const addressAndOffer = decideInboundStep(state({ answers: { delivery_time: "بالليل", language: "ar" }, currentQuestionKey: "address_check", status: "open" }), { replyId: null, text: "العنوان صح بس عايزها 3 علب" }, ctx);
  assert.equal(addressAndOffer.patch.answers?.address_check, "العنوان صح بس عايزها 3 علب", "the address answer is kept whole");
  assert.deepEqual(addressAndOffer.patch.answers?.offer_choice, { boxes: 3, price: 660 }, "and the offer it names is kept for the agency");

  // English wording: saved under "<key>.en"; with none saved, the English default; the shared language question has none.
  const overrides = new Map([["closing", "خلاص"], ["closing.en", "All set"], ["faq_doctor", "الدكتور هنا"]]);
  assert.equal(effectiveAutoReplies(overrides, "en").closing, "All set");
  assert.equal(effectiveAutoReplies(overrides, "ar").closing, "خلاص");
  assert.match(effectiveAutoReplies(overrides, "en").faq_offers, /boxes/);
  assert.equal(effectiveAutoReplies(overrides, "en").language_ask, effectiveAutoReplies(overrides, "ar").language_ask);
  assert.deepEqual(readStoredReplyKey("faq_offers.en"), { key: "faq_offers", language: "en" });
  assert.equal(readStoredReplyKey("language_ask.en"), null, "the shared language question has no English copy");
  assert.equal(readStoredReplyKey("nonsense"), null);
  // Every button the bot draws fits Meta's 20 characters.
  for (const language of ["ar", "en"] as const) for (const title of Object.values(SATOSLIM_FAQ_BUTTONS[language])) assert.ok(title.length <= 20, `${title} fits a button`);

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
