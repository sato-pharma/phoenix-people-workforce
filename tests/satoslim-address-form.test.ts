// The Satoslim address form (owner, 31 Dec 2026: "WhatsApp forms: the buyer corrects the address in the chat"). The rules
// and the page first, then the real path — the buyer's message through the webhook, the button's own link opened and sent
// through the page's two handlers — on the in-memory database, with Meta answered from memory: no network, no send, and
// every name, number and address here is made up.

import assert from "node:assert/strict";

import { GET as openPage, POST as sendPage } from "../app/api/public/satoslim-address/[token]/route.ts";
import {
  addressPageUrl,
  asksForAddressChange,
  correctedAddressText,
  heldAddressForm,
  SATOSLIM_ADDRESS_FORM_BUTTON,
  SATOSLIM_ADDRESS_FORM_VALID_MS,
  SATOSLIM_ADDRESS_TOKEN,
} from "../src/lib/satoslim-orders/whatsapp/address-form.ts";
import { addressPageStanding, decideAddressForm, missingAddressFields, readAddressForm, SATOSLIM_FORM_GOVERNORATES, type SatoslimAddressFields } from "../src/lib/satoslim-orders/whatsapp/address-form-answer.ts";
import { satoslimAddressPage, type SatoslimAddressPageView } from "../src/lib/satoslim-orders/whatsapp/address-page.ts";
import { bubbleOf } from "../src/lib/satoslim-orders/whatsapp/chats-shape.ts";
import { EASY_ORDERS_NOTES, owedToEasyOrders, replacementOrderBody } from "../src/lib/satoslim-orders/whatsapp/easy-orders-plan.ts";
import { handleSatoslimInbound, takeSatoslimMessages } from "../src/lib/satoslim-orders/whatsapp/inbound.ts";
import {
  decideInboundStep,
  effectiveAutoReplies,
  normaliseArabic,
  outgoingMessage,
  replyVars,
  SATOSLIM_AUTO_REPLIES,
  SATOSLIM_CHANGE_STEP,
  SATOSLIM_DECISION_PAYLOADS,
  SATOSLIM_DECISION_STEP,
  SATOSLIM_DEFAULT_BUTTONS,
  settingsFromRow,
  type SatoslimConversationState,
  type SatoslimStepContext,
} from "../src/lib/satoslim-orders/whatsapp/rules.ts";
import { outboundCalls, withPostgrestStandIn, type Row, type StandIn } from "./support/postgrest-stand-in.ts";

const LINE = "1319071451278873";
const BUYER = "201000000001";
const OTHER_BUYER = "201000000002";
const HOUR = 60 * 60 * 1000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

const REPLIES = effectiveAutoReplies(new Map());
const ORDER = { customer_first_name: "تجربة", customer_phone: `+${BUYER}`, easy_orders_id: "eo-1", governorate: "Cairo", order_number: 90001, ordered_at: ago(HOUR), total_value: 495, units: 2 };
const tokenOf = (word: string) => word.padEnd(32, "x");
const FORM = { at: "2026-12-31T10:00:00.000Z", token: tokenOf("made-up") };
const plain: SatoslimStepContext = { buttons: SATOSLIM_DEFAULT_BUTTONS, replies: REPLIES, vars: replyVars(ORDER) };
const withForm: SatoslimStepContext = { ...plain, addressForm: FORM };
const asking: SatoslimConversationState = { answers: {}, buyerDecision: null, currentQuestionKey: SATOSLIM_DECISION_STEP, doneReplySent: false, status: "sent" };
const typed = (text: string) => ({ replyId: null, text });
const CHANGE_TAP = { replyId: SATOSLIM_DECISION_PAYLOADS.change, text: SATOSLIM_DEFAULT_BUTTONS.change };

const filled = (over: Partial<SatoslimAddressFields> = {}): SatoslimAddressFields => ({ area: "حي  التجربة\n", governorate: "giza", landmark: "جنب مدرسة المثال", street: "3 شارع المثال، الدور 2", ...over });
const ADDRESS_LINE = "الجيزة - حي التجربة - 3 شارع المثال، الدور 2 - علامة مميزة: جنب مدرسة المثال";

// ── The page ──

function checkPage() {
  const VIEWS: SatoslimAddressPageView[] = [{ view: "form" }, { typed: filled({ area: " ", street: "" }), view: "form" }, { typed: filled(), unsaved: true, view: "form" }, { chat: "201098500699", view: "done" }, { view: "closed" }, { view: "later" }];
  for (const view of VIEWS) {
    const html = satoslimAddressPage(view);
    assert.ok(html.startsWith("<!doctype html>") && html.includes('<html lang="ar" dir="rtl">') && html.includes("width=device-width"), view.view);
    assert.ok(!/<script/i.test(html), "no script: it opens where scripts do not");
    assert.ok(html.includes("default-src 'none'") && html.includes("form-action 'self'") && html.includes('name="robots" content="noindex,nofollow"'), "nothing from anywhere else, and never in a search");
    assert.deepEqual([...html.matchAll(/(?:src|href)="([^"]*)"/g)].map((match) => match[1]!).filter((link) => !/^(?:\/brand\/satoslim\/|https:\/\/wa\.me\/201(?:050277042|098500699)(?:\?|$)|tel:\+201050277042$|$)/.test(link)), [], "only our own drawings and our own two numbers");
    // Neutral to a woman and to a man, and never a price, a promise or a health word.
    const words = html.slice(html.indexOf("<body>")).replace(/<[^>]*>/g, " ");
    assert.doesNotMatch(words, /اكتبي|اكتب |اختاري|اختار |جنيه|خصم|تخسيس|وزنك|علاج/, view.view);
    assert.ok(words.includes("مكمل غذائي يدعم التحكم في الوزن، كجزء من نظام غذائي متوازن ونمط حياة صحي.") && words.includes("2025/12088"), "the fixed line whole, and today's licence number");
  }

  const form = satoslimAddressPage({ view: "form" });
  assert.deepEqual([...form.matchAll(/<(?:input|select|textarea) id="(\w+)" name="\1"( required)?/g)].map((match) => [match[1], Boolean(match[2])]), [["governorate", true], ["area", true], ["street", true], ["landmark", false]], "four questions, and none about a name, a phone or health");
  assert.ok(/<form method="post">/.test(form), "it is sent to its own address");
  assert.equal([...form.matchAll(/<option value="[a-z_]+">/g)].length, 27);
  for (const id of ["governorate", "area", "street", "landmark"]) assert.ok(form.includes(`<label for="${id}">`), id);

  // What was typed comes back to whoever typed it, never as part of the page.
  const back = satoslimAddressPage({ typed: filled({ area: "", landmark: `"><script>alert(1)</script>`, street: "</textarea><img src=x onerror=1>" }), view: "form" });
  assert.ok(!/<script|<img src=x/.test(back) && back.includes("&#60;script&#62;"), "🔴 what a buyer types is never read as the page's own code");
  assert.ok(back.includes('<option value="giza" selected>') && back.includes("اكتبوا المنطقة أو المدينة."), "the rest is kept, and the missing answer is named");
  assert.equal([...back.matchAll(/aria-invalid="true"/g)].length, 1);

  assert.equal(SATOSLIM_FORM_GOVERNORATES.length, 27, "every governorate");
  assert.equal(new Set(SATOSLIM_FORM_GOVERNORATES.map((option) => option.title)).size, 27, "each once");
  assert.ok(SATOSLIM_FORM_GOVERNORATES.every((option) => /^[a-z_]+$/.test(option.id) && /^[\p{Script=Arabic} ]+$/u.test(option.title)), "in the store's own Arabic");
  assert.deepEqual(SATOSLIM_FORM_GOVERNORATES.slice(0, 4).map((option) => option.title), ["القاهرة", "الجيزة", "الإسكندرية", "القليوبية"]);
}

// ── When it is offered ──

function checkOffer() {
  assert.equal(settingsFromRow({}).addressFormEnabled, false, "🔴 off until he turns it on");
  assert.equal(settingsFromRow(null).addressFormEnabled, false);
  const today = decideInboundStep(asking, CHANGE_TAP, plain);
  assert.deepEqual(today.send, [{ kind: "text", text: REPLIES.change_ask }], "🔴 with no form the buyer is asked to type, as before");
  assert.deepEqual(today.patch, { answers: {}, buyer_decision: "change", current_question_key: SATOSLIM_CHANGE_STEP, status: "open" });
  assert.equal(decideInboundStep(asking, typed("العنوان غلط"), plain).outcome, "unrecognised", "and the words alone are read as they always were");

  // Change tapped: the same words, then the form. The chat still takes a typed change.
  const offered = decideInboundStep(asking, CHANGE_TAP, withForm);
  assert.deepEqual(offered.send.map((outgoing) => outgoing.kind), ["text", "address_form"]);
  assert.deepEqual(offered.send[0], today.send[0], "today's words still go first");
  assert.deepEqual(heldAddressForm(offered.patch.answers), { answered_at: null, sent_at: FORM.at, token: FORM.token });
  assert.equal(offered.patch.current_question_key, SATOSLIM_CHANGE_STEP);
  const wire = outgoingMessage(offered.send[1]!, SATOSLIM_DEFAULT_BUTTONS) as { interactive: { type: string; action: { name: string; parameters: Record<string, unknown> } }; type: string };
  assert.deepEqual([wire.type, wire.interactive.type, wire.interactive.action.name], ["interactive", "cta_url", "cta_url"], "a free message inside the chat, not a paid template and not a form Meta blocks");
  assert.deepEqual(wire.interactive.action.parameters, { display_text: SATOSLIM_ADDRESS_FORM_BUTTON, url: `https://phoenix-hr.satopharma.com/api/public/satoslim-address/${FORM.token}` });
  assert.ok(SATOSLIM_ADDRESS_FORM_BUTTON.length <= 20 && !/\p{Extended_Pictographic}/u.test(SATOSLIM_ADDRESS_FORM_BUTTON), "Meta refuses a longer button");
  const bubble = bubbleOf({ body: REPLIES.address_form_ask, direction: "outbound", event: null, id: "m1", message_type: "interactive", payload: wire, received_at: null, sent_at: FORM.at, sent_by_hr_id: null, status: "read", template_name: null, wamid: "w" }, { buttons: SATOSLIM_DEFAULT_BUTTONS, order: null, templateBody: "", voiceTexts: {} });
  assert.deepEqual([bubble.text, bubble.choices], [REPLIES.address_form_ask, [SATOSLIM_ADDRESS_FORM_BUTTON]], "the team's chats page shows the button, never its link");
  const changing: SatoslimConversationState = { ...asking, answers: offered.patch.answers!, buyerDecision: "change", currentQuestionKey: SATOSLIM_CHANGE_STEP, status: "open" };
  const byHand = decideInboundStep(changing, typed("شارع المثال عمارة 3"), withForm);
  assert.deepEqual([byHand.outcome, byHand.patch.answers?.change_request], ["completed", "شارع المثال عمارة 3"], "a buyer who types the address instead is taken at once");

  // "My address is wrong": the form at once, with the words kept for the team.
  const wrong = decideInboundStep(asking, typed("العنوان غلط"), withForm);
  assert.deepEqual(wrong.send.map((outgoing) => (outgoing.kind === "address_form" ? outgoing.fallback : "?")), [REPLIES.change_ask], "alone, with today's words behind it for a button Meta refuses");
  assert.deepEqual([wrong.patch.buyer_decision, wrong.patch.answers?.change_request], ["change", "العنوان غلط"]);
  assert.ok(!decideInboundStep(changing, typed("العنوان غلط"), withForm).send.some((outgoing) => outgoing.kind === "address_form"), "one form a chat");
  const done: SatoslimConversationState = { ...asking, buyerDecision: "confirmed", currentQuestionKey: null, status: "done" };
  assert.equal(decideInboundStep(done, typed("عايز اغير العنوان"), withForm).send[0]?.kind, "address_form", "after a confirm too");
  assert.ok(!decideInboundStep({ ...done, buyerDecision: "cancel" }, typed("العنوان غلط"), withForm).send.some((outgoing) => outgoing.kind === "address_form"), "never for a cancelled order");
  assert.ok(!decideInboundStep(asking, typed("انا حامل والعنوان غلط"), withForm).send.some((outgoing) => outgoing.kind === "address_form"), "🔴 a health matter is answered first");

  const reads = (text: string, atChange = false) => asksForAddressChange(normaliseArabic(text), atChange);
  for (const text of ["العنوان غلط", "عايز أغيّر العنوان", "ممكن تعديل عنواني", "عنواني اتغير", "my address is wrong", "3ayez aghayar el 3enwan"]) assert.ok(reads(text), text);
  for (const text of ["العنوان شارع المثال عمارة 3", "غير العنوان ل 5 حي التجربة", "العنوان", "تمام", "عايز اغير الموعد", "العنوان صح"]) assert.ok(!reads(text), text);
  assert.ok(reads("العنوان", true), "after \"what should change?\" the word alone is enough");
}

// ── What a form sent back does ──

function checkAnswer() {
  const at = new Date(Date.parse(FORM.at) + HOUR).toISOString();
  const state: SatoslimConversationState = { answers: { address_form: { sent_at: FORM.at, token: FORM.token }, kept: "x" }, buyerDecision: "change", currentQuestionKey: SATOSLIM_CHANGE_STEP, doneReplySent: false, status: "open" };
  const step = decideAddressForm(state, { at, fields: filled(), token: FORM.token }, plain);
  assert.ok(step.outcome === "address_corrected");
  assert.deepEqual([step.patch.status, step.patch.buyer_decision, step.patch.current_question_key, step.patch.answers?.kept], ["done", "change", null, "x"]);
  assert.equal(correctedAddressText(step.patch.answers), ADDRESS_LINE, "on one line, trimmed, the governorate in Arabic");
  assert.deepEqual(step.send, decideInboundStep(state, typed("حي التجربة"), plain).send, "the buyer reads what a typed change is answered with");

  const answered: SatoslimConversationState = { ...state, answers: step.patch.answers!, status: "done" };
  const after = (over: Partial<SatoslimConversationState>, input: Partial<{ token: string; at: string; fields: SatoslimAddressFields }> = {}) => decideAddressForm({ ...state, ...over }, { at, fields: filled(), token: FORM.token, ...input }, plain);
  assert.deepEqual(decideAddressForm(answered, { at, fields: filled({ area: "مكان تاني" }), token: FORM.token }, plain), { outcome: "form_answered" }, "🔴 a second answer changes nothing");
  assert.deepEqual(after({}, { token: tokenOf("another-chat") }), { outcome: "form_closed" }, "🔴 another chat's token changes nothing");
  assert.deepEqual(after({ answers: {} }), { outcome: "form_closed" }, "a chat that was sent no page takes none");
  assert.deepEqual(after({ buyerDecision: "cancel" }), { outcome: "form_closed" }, "a cancelled order takes none");
  const sentAt = Date.parse(FORM.at);
  assert.deepEqual(after({}, { at: new Date(sentAt + SATOSLIM_ADDRESS_FORM_VALID_MS + 1).toISOString() }), { outcome: "form_closed" }, "🔴 a late answer changes nothing");
  assert.equal(after({}, { at: new Date(sentAt + SATOSLIM_ADDRESS_FORM_VALID_MS).toISOString() }).outcome, "address_corrected", "the last minute is still in time");
  assert.deepEqual([addressPageStanding(state, FORM.token, at), addressPageStanding(answered, FORM.token, at)], ["form", "done"]);
  for (const [why, over, missing] of [["no street", { street: " " }, ["street"]], ["a governorate the page does not offer", { governorate: "atlantis" }, ["governorate"]], ["no area, no street", { area: "", street: "\n" }, ["area", "street"]]] as const) {
    assert.deepEqual(after({}, { fields: filled(over) }), { outcome: "form_incomplete" }, why);
    assert.deepEqual(missingAddressFields(filled(over)), missing, why);
  }
  assert.equal(readAddressForm(filled({ landmark: "" }), at)?.landmark, null, "the landmark may be left empty");
  assert.equal(readAddressForm(filled({ street: "م".repeat(900) }), at)?.street.length, 200, "cut to its own limit");

  // It reaches Easy Orders as a private note: the store has no call that changes an address.
  const owed = owedToEasyOrders({ answers: step.patch.answers!, buyer_decision: "change" });
  const note = owed.find((write) => write.key.startsWith("note:address:"));
  assert.ok(note?.kind === "note" && note.note === EASY_ORDERS_NOTES.address(ADDRESS_LINE));
  assert.ok(!owed.some((write) => write.kind !== "note"), "an address never replaces an order and never moves its status");
  const source = { address: "1 شارع قديم", cart_items: [{ price: 330, product_id: "p", quantity: 1, variant_id: null }], payment_method: "cod", full_name: "تجربة", id: "eo-1", phone: "01000000001", short_id: 90001 } as unknown as Parameters<typeof replacementOrderBody>[0];
  assert.ok(String(replacementOrderBody(source, { boxes: 2, price: 495 }, ADDRESS_LINE).note).includes(ADDRESS_LINE), "an order replaced later for its offer still carries the new address");
  assert.ok(!String(replacementOrderBody(source, { boxes: 2, price: 495 }).note).includes("العنوان الجديد"));
}

// ── The real path ──

type Sent = { to: string; type: string; interactive?: { type: string; body?: { text: string }; action?: { parameters?: { url?: string } } }; text?: { body: string } };

function world(chat: Row, settings: Row = {}): { standIn: StandIn; sent: Sent[]; refuse: { button: boolean; all: boolean }; tries: { left: number } } {
  const sent: Sent[] = [];
  const refuse = { all: false, button: false };
  const tries = { left: Infinity };
  const standIn: StandIn = {
    outbound: (seen) => {
      const message = seen.body as Sent;
      if (refuse.all || (refuse.button && message.interactive?.type === "cta_url")) return { body: { error: { code: 131009, message: "Parameter value is not valid" } }, status: 400 };
      sent.push(message);
      return { body: { messages: [{ id: `wamid.out.${sent.length}` }] }, status: 200 };
    },
    rpc: { api_rate_limit_consume: () => ((tries.left -= 1) >= 0 ? [{ allowed: true, retry_after_seconds: 0 }] : [{ allowed: false, retry_after_seconds: 60 }]) },
    tables: {
      satoslim_online_orders: [{ ...ORDER }],
      satoslim_reorder_reminders: [],
      satoslim_whatsapp_auto_replies: [],
      satoslim_whatsapp_conversations: [
        { answers: {}, buyer_decision: null, created_at: ago(HOUR), current_question_key: SATOSLIM_DECISION_STEP, done_reply_sent_at: null, easy_orders_id: "eo-1", id: "chat-1", last_inbound_at: null, status: "sent", template_sent_at: ago(HOUR), wa_id: BUYER, ...chat },
        { answers: {}, buyer_decision: null, created_at: ago(HOUR), current_question_key: SATOSLIM_DECISION_STEP, done_reply_sent_at: null, easy_orders_id: "eo-2", id: "chat-2", last_inbound_at: null, status: "sent", template_sent_at: ago(HOUR), wa_id: OTHER_BUYER },
      ],
      satoslim_whatsapp_opt_outs: [],
      satoslim_whatsapp_settings: [{ address_form_enabled: true, enabled: true, id: 1, smart_replies: false, team_alerts: false, ...settings }],
      whatsapp_inbox_messages: [],
    },
  };
  return { refuse, sent, standIn, tries };
}

const ENV = { WHATSAPP_ACCESS_TOKEN: "stand-in-token-never-sent" };
const delivery = (...messages: Row[]) => ({ entry: [{ changes: [{ value: { messages, metadata: { phone_number_id: LINE } } }] }] });
const tap = (id: string) => ({ button: { payload: SATOSLIM_DECISION_PAYLOADS.change, text: SATOSLIM_DEFAULT_BUTTONS.change }, from: BUYER, id, type: "button" });
const chatIn = (standIn: StandIn, id = "chat-1") => standIn.tables.satoslim_whatsapp_conversations!.find((row) => row.id === id)! as Row & { answers: Record<string, unknown> };

/** One delivery through the webhook's two halves. */
async function deliver(...messages: Row[]): Promise<{ outcomes: string[]; left: unknown[] }> {
  const { payload, taken } = await takeSatoslimMessages(delivery(...messages));
  const outcomes = (await handleSatoslimInbound(taken)).map((entry) => entry.outcome);
  const left = (payload as ReturnType<typeof delivery>).entry.flatMap((entry) => entry.changes.flatMap((change) => change.value.messages ?? []));
  return { left, outcomes };
}

/** The page's own address opened, or its four answers sent, as a browser does. */
async function browse(token: string, fields?: SatoslimAddressFields): Promise<{ status: number; html: string; headers: Headers }> {
  const context = { params: Promise.resolve({ token }) };
  const answer = fields ? await sendPage(new Request(addressPageUrl(token), { body: new URLSearchParams(fields), method: "POST" }), context) : await openPage(new Request(addressPageUrl(token)), context);
  return { headers: answer.headers, html: await answer.text(), status: answer.status };
}
const heading = (html: string) => /<h1>(.*?)<\/h1>/.exec(html)?.[1];
const ASKING = "عنوان التوصيل";
const DONE = "وصلنا العنوان الجديد";
const CLOSED = "اللينك ده اتقفل";
const LATER = "ثواني ونكمّل";

async function checkPath() {
  const lines: string[] = [];
  const spied = ["log", "info", "warn", "error"] as const;
  const originals = spied.map((name) => [name, console[name]] as const);
  for (const [name] of originals) console[name] = (...args: unknown[]) => void lines.push(args.map(String).join(" "));
  try {
    const { sent, standIn } = world({});
    await withPostgrestStandIn(standIn, async (seen) => {
      assert.deepEqual((await deliver(tap("w1"))).outcomes, ["satoslim_change_requested"]);
      assert.deepEqual(sent.map((message) => message.interactive?.type ?? message.type), ["text", "cta_url"]);
      const token = sent[1]!.interactive!.action!.parameters!.url!.split("/").pop()!;
      assert.equal(heldAddressForm(chatIn(standIn).answers)?.token, token, "the link sent is the one the chat keeps");
      assert.ok(SATOSLIM_ADDRESS_TOKEN.test(token) && !token.includes(BUYER) && !token.includes("90001"), "a random link, never the number or the order");

      // Opening it, and guessing at others, writes nothing and sends nothing.
      const before = structuredClone(standIn.tables.satoslim_whatsapp_conversations);
      const opened = await browse(token);
      assert.deepEqual([opened.status, heading(opened.html)], [200, ASKING]);
      for (const mine of ["تجربة", BUYER, "90001", " selected", token]) assert.ok(!opened.html.includes(mine), "🔴 the page shows nothing about the buyer or the order");
      assert.deepEqual([opened.headers.get("cache-control"), opened.headers.get("x-robots-tag")], ["no-store", "noindex, nofollow"]);
      for (const guess of [tokenOf("a-guess"), "short", `${token}x`, "%", ""]) {
        assert.deepEqual([(await browse(guess)).status, (await browse(guess, filled())).status], [410, 410], guess);
      }
      const partly = await browse(token, filled({ street: "  " }));
      assert.deepEqual([partly.status, heading(partly.html), partly.html.includes("اكتبوا الشارع والعمارة.")], [422, ASKING, true]);
      assert.deepEqual(standIn.tables.satoslim_whatsapp_conversations, before, "🔴 an opened page, a guessed link and a missing answer change no chat");
      assert.equal(sent.length, 2, "and send nothing");

      const taken = await browse(token, filled());
      assert.deepEqual([taken.status, taken.headers.get("location"), taken.html], [303, `/api/public/satoslim-address/${token}`, ""], "sent back to the same address, so a refresh sends nothing twice");
      const chat = chatIn(standIn);
      assert.deepEqual([chat.status, chat.buyer_decision, correctedAddressText(chat.answers)], ["done", "change", ADDRESS_LINE]);
      assert.equal(sent.length, 3);
      assert.ok(sent[2]!.to.includes(BUYER) && sent[2]!.interactive?.body?.text.startsWith("شكراً يا تجربة"), "the buyer is thanked in the chat, as for a typed change");
      const seenAfter = await browse(token);
      assert.deepEqual([seenAfter.status, heading(seenAfter.html), seenAfter.html.includes("حي التجربة")], [200, DONE, false], "and the page says so, without the address");

      const kept = structuredClone(chat);
      assert.equal((await browse(token, filled({ area: "مكان تاني" }))).status, 303);
      assert.deepEqual(chatIn(standIn), kept, "🔴 the same page sent twice is taken once");
      assert.equal(sent.length, 3);
      assert.equal(standIn.tables.satoslim_online_orders![0]!.governorate, "Cairo", "the store's own order row is not touched");
      assert.ok(outboundCalls(seen).every((call) => call.target === "graph.facebook.com"));

      // 🔴 What the buyer wrote, and the link, are in no log line.
      const log = lines.join("\n");
      for (const secret of [token, "شارع المثال", "حي التجربة", "مدرسة المثال"]) assert.ok(!log.includes(secret), "no log line carries the address or its link");
    }, { env: ENV });

    // Two presses in the same second: one address, one thank-you.
    const token = tokenOf("one-chat");
    const waiting = { answers: { address_form: { sent_at: ago(HOUR), token } }, buyer_decision: "change", current_question_key: SATOSLIM_CHANGE_STEP, last_inbound_at: ago(HOUR), status: "open" };
    const twice = world(waiting);
    await withPostgrestStandIn(twice.standIn, async () => {
      const both = await Promise.all([browse(token, filled()), browse(token, filled({ area: "مكان تاني" }))]);
      assert.deepEqual(both.map((answer) => answer.status), [303, 303]);
      assert.equal(twice.sent.length, 1, "🔴 two presses are one answer");
    }, { env: ENV });

    // A day later, a cancelled order, and the switch turned off after the button went: closed, and nothing is written.
    for (const [why, chat, settings] of [
      ["late", { answers: { address_form: { sent_at: ago(25 * HOUR), token } } }, {}],
      ["cancelled", { buyer_decision: "cancel" }, {}],
      ["switched off", {}, { address_form_enabled: false }],
    ] as const) {
      const shut = world({ ...waiting, ...chat }, settings);
      await withPostgrestStandIn(shut.standIn, async () => {
        const before = structuredClone(chatIn(shut.standIn));
        const pages = [await browse(token), await browse(token, filled())];
        assert.deepEqual(pages.map((page) => [page.status, heading(page.html)]), [[410, CLOSED], [410, CLOSED]], why);
        assert.deepEqual([chatIn(shut.standIn), shut.sent], [before, []], why);
      }, { env: ENV });
    }

    // A buyer with two orders: the address lands on the chat its button was sent in, not on the first one found.
    const two = world({});
    Object.assign(chatIn(two.standIn, "chat-2"), { answers: { address_form: { sent_at: ago(HOUR), token } }, status: "open", wa_id: BUYER });
    await withPostgrestStandIn(two.standIn, async () => {
      assert.equal((await browse(token, filled())).status, 303);
      assert.deepEqual([correctedAddressText(chatIn(two.standIn).answers), correctedAddressText(chatIn(two.standIn, "chat-2").answers)], ["", ADDRESS_LINE]);
    }, { env: ENV });

    // Phoenix cannot read or save: the buyer is told it was not saved and keeps what was typed. Never "closed", never "done".
    const down = world(waiting);
    const broken = { body: { message: "down" }, status: 500 };
    down.standIn.failWrites = { satoslim_whatsapp_conversations: broken };
    await withPostgrestStandIn(down.standIn, async () => {
      const page = await browse(token, filled());
      assert.deepEqual([page.status, heading(page.html), page.html.includes("العنوان ما اتحفظش."), page.html.includes("3 شارع المثال")], [503, ASKING, true, true]);
      down.standIn.failReads = { satoslim_whatsapp_conversations: broken };
      const unread = await browse(token);
      assert.deepEqual([unread.status, heading(unread.html), down.sent.length], [503, LATER, 0]);
    }, { env: ENV });

    // Too many tries are turned away before the database is asked for the chat, and a body too big for four answers too.
    const hammered = world(waiting);
    hammered.tries.left = 0;
    await withPostgrestStandIn(hammered.standIn, async (seen) => {
      assert.deepEqual([(await browse(token)).status, (await browse(token, filled())).status], [429, 429]);
      assert.ok(!seen.some((call) => call.table === "satoslim_whatsapp_conversations"));
    }, { env: ENV });

    // The thanks cannot go: the address is still saved, and the page still says so.
    const quiet = world(waiting);
    quiet.refuse.all = true;
    await withPostgrestStandIn(quiet.standIn, async () => {
      assert.equal((await browse(token, filled())).status, 303);
      assert.equal(correctedAddressText(chatIn(quiet.standIn).answers), ADDRESS_LINE);
    }, { env: ENV });

    // A button Meta refuses: the buyer is asked to type, and the chat is not marked as failed.
    const refused = world({});
    refused.refuse.button = true;
    await withPostgrestStandIn(refused.standIn, async () => {
      await deliver({ from: BUYER, id: "w1", text: { body: "العنوان غلط" }, type: "text" });
      assert.deepEqual(refused.sent.map((message) => message.text?.body), [REPLIES.change_ask], "🔴 a refused button never leaves the buyer with no answer");
      assert.equal(chatIn(refused.standIn).current_question_key, SATOSLIM_CHANGE_STEP);
      assert.ok(!chatIn(refused.standIn).failure);
    }, { env: ENV });

    // Switched off, or a database without the column: exactly as before.
    for (const settings of [{ address_form_enabled: false }, { address_form_enabled: undefined }]) {
      const off = world({}, settings);
      await withPostgrestStandIn(off.standIn, async () => {
        await deliver(tap("w1"));
        assert.deepEqual(off.sent.map((message) => message.text?.body), [REPLIES.change_ask]);
        assert.equal(heldAddressForm(chatIn(off.standIn).answers), null);
      }, { env: ENV });
    }

    // A job applicant's own form goes on to recruitment, even from a number that is also a buyer's.
    const applicant = world({});
    await withPostgrestStandIn(applicant.standIn, async () => {
      const screening = { from: BUYER, id: "w9", interactive: { nfm_reply: { response_json: JSON.stringify({ flow_token: "phx-screening:x" }) }, type: "nfm_reply" }, type: "interactive" };
      const { left, outcomes } = await deliver(screening);
      assert.deepEqual([outcomes, left], [[], [screening]]);
    }, { env: ENV });
  } finally {
    for (const [name, original] of originals) console[name] = original;
  }
}

export async function runSatoslimAddressFormTests() {
  checkPage();
  checkOffer();
  checkAnswer();
  await checkPath();

  // The wording: neutral to a woman and to a man, and the owner can reword it like every other reply.
  const ask = SATOSLIM_AUTO_REPLIES.find((reply) => reply.key === "address_form_ask");
  assert.ok(ask && ask.defaultBody.length <= 1024);
  assert.doesNotMatch(ask.defaultBody, /اكتبي|اكتب |ابعتي|اضغطي|اضغط /, "no verb is addressed to a woman or to a man");
}
