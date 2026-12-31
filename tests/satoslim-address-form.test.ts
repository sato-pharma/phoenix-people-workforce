// The Satoslim address form (owner, 31 Dec 2026: "WhatsApp forms: the buyer corrects the address in the chat"). The rules
// first, then the real webhook path — split, read, save, answer — on the in-memory database, with Meta answered from
// memory: no network, no send, and every name, number and address here is made up.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";

import {
  addressFormFlowId,
  addressFormToken,
  addressFormTokenIn,
  asksForAddressChange,
  correctedAddressText,
  heldAddressForm,
  SATOSLIM_ADDRESS_FORM_BUTTON,
  SATOSLIM_ADDRESS_FORM_NAME,
  SATOSLIM_ADDRESS_FORM_SCREEN,
  SATOSLIM_ADDRESS_FORM_VALID_MS,
} from "../src/lib/satoslim-orders/whatsapp/address-form.ts";
import { addressFormJson, decideAddressForm, readAddressForm, SATOSLIM_FORM_GOVERNORATES } from "../src/lib/satoslim-orders/whatsapp/address-form-answer.ts";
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
const FORM = { at: "2026-12-31T10:00:00.000Z", flowId: "form-1", token: addressFormToken("made-up") };
const plain: SatoslimStepContext = { buttons: SATOSLIM_DEFAULT_BUTTONS, replies: REPLIES, vars: replyVars(ORDER) };
const withForm: SatoslimStepContext = { ...plain, addressForm: FORM };
const asking: SatoslimConversationState = { answers: {}, buyerDecision: null, currentQuestionKey: SATOSLIM_DECISION_STEP, doneReplySent: false, status: "sent" };
const typed = (text: string) => ({ replyId: null, text });
const CHANGE_TAP = { replyId: SATOSLIM_DECISION_PAYLOADS.change, text: SATOSLIM_DEFAULT_BUTTONS.change };

const filled = (token: string, over: Record<string, unknown> = {}) =>
  JSON.stringify({ area: "حي  التجربة\n", flow_token: token, governorate: "giza", landmark: "جنب مدرسة المثال", street: "3 شارع المثال، الدور 2", ...over });
const ADDRESS_LINE = "الجيزة - حي التجربة - 3 شارع المثال، الدور 2 - علامة مميزة: جنب مدرسة المثال";

// ── The design ──

function checkDesign() {
  const form = addressFormJson() as { screens: Array<{ id: string; terminal: boolean; layout: { children: Array<{ children: Array<Record<string, unknown>> }> } }>; routing_model?: unknown; version: string };
  assert.deepEqual([form.version, form.screens.length, form.screens[0]!.id, form.screens[0]!.terminal], ["7.3", 1, SATOSLIM_ADDRESS_FORM_SCREEN, true]);
  const fields = form.screens[0]!.layout.children[0]!.children;
  assert.deepEqual(fields.flatMap((field) => (field.name ? [[field.name, field.type, field.required]] : [])), [["governorate", "Dropdown", true], ["area", "TextInput", true], ["street", "TextArea", true], ["landmark", "TextInput", false]], "four questions, and none about a name, a phone or health");
  for (const field of fields) {
    if (typeof field.label === "string") assert.ok(field.label.length <= (field.type === "Footer" ? 35 : 20), `${field.label}: Meta refuses a longer label`);
    if (typeof field["helper-text"] === "string") assert.ok(field["helper-text"].length <= 80);
  }
  const footer = fields.at(-1) as { "on-click-action": { name: string; payload: Record<string, string> } };
  assert.equal(footer["on-click-action"].name, "complete", "a form with no server behind it: it closes and comes back in the chat");
  assert.deepEqual(Object.keys(footer["on-click-action"].payload).sort(), ["area", "governorate", "landmark", "street"]);
  assert.ok(SATOSLIM_ADDRESS_FORM_BUTTON.length <= 30 && !/\p{Extended_Pictographic}/u.test(SATOSLIM_ADDRESS_FORM_BUTTON));

  assert.equal(SATOSLIM_FORM_GOVERNORATES.length, 27, "every governorate");
  assert.equal(new Set(SATOSLIM_FORM_GOVERNORATES.map((option) => option.title)).size, 27, "each once");
  assert.ok(SATOSLIM_FORM_GOVERNORATES.every((option) => /^[a-z_]+$/.test(option.id) && /^[\p{Script=Arabic} ]+$/u.test(option.title) && option.title.length <= 30), "in the store's own Arabic");
  assert.deepEqual(SATOSLIM_FORM_GOVERNORATES.slice(0, 4).map((option) => option.title), ["القاهرة", "الجيزة", "الإسكندرية", "القليوبية"]);

  // 🔴 A PUBLISHED FORM CANNOT BE EDITED. When this fails the design changed: give it a new name (_v2), then pin both here.
  assert.equal(SATOSLIM_ADDRESS_FORM_NAME, "satoslim_address_form_v1");
  assert.equal(createHash("sha256").update(JSON.stringify(addressFormJson())).digest("hex").slice(0, 16), "b3c19eeeb4f97a76", "the design under this name is the one published");
}

// ── When it is offered ──

function checkOffer() {
  // Off, or never published, or published from an older design: today's behaviour, to the letter.
  const base = { address_form_enabled: true, address_form_id: "form-1", address_form_name: SATOSLIM_ADDRESS_FORM_NAME, id: 1 };
  assert.equal(addressFormFlowId(settingsFromRow(base)), "form-1");
  assert.equal(settingsFromRow({}).addressFormEnabled, false, "🔴 off until he turns it on");
  assert.equal(settingsFromRow(null).addressFormEnabled, false);
  for (const [why, row] of [["off", { ...base, address_form_enabled: false }], ["never published", { ...base, address_form_id: null }], ["an older design", { ...base, address_form_name: "satoslim_address_form_v0" }]] as const) {
    assert.equal(addressFormFlowId(settingsFromRow(row)), null, why);
  }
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
  assert.deepEqual([wire.type, wire.interactive.type, wire.interactive.action.name], ["interactive", "flow", "flow"], "a free message inside the chat, not a paid template");
  assert.deepEqual(wire.interactive.action.parameters, { flow_action: "navigate", flow_action_payload: { screen: SATOSLIM_ADDRESS_FORM_SCREEN }, flow_cta: SATOSLIM_ADDRESS_FORM_BUTTON, flow_id: "form-1", flow_message_version: "3", flow_token: FORM.token });
  const changing: SatoslimConversationState = { ...asking, answers: offered.patch.answers!, buyerDecision: "change", currentQuestionKey: SATOSLIM_CHANGE_STEP, status: "open" };
  const byHand = decideInboundStep(changing, typed("شارع المثال عمارة 3"), withForm);
  assert.deepEqual([byHand.outcome, byHand.patch.answers?.change_request], ["completed", "شارع المثال عمارة 3"], "a buyer who types the address instead is taken at once");

  // "My address is wrong": the form at once, with the words kept for the team.
  const wrong = decideInboundStep(asking, typed("العنوان غلط"), withForm);
  assert.deepEqual(wrong.send.map((outgoing) => (outgoing.kind === "address_form" ? outgoing.fallback : "?")), [REPLIES.change_ask], "alone, with today's words behind it for a form Meta refuses");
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
  const step = decideAddressForm(state, { at, responseJson: filled(FORM.token), token: FORM.token }, plain);
  assert.ok(step.outcome === "address_corrected");
  assert.deepEqual([step.patch.status, step.patch.buyer_decision, step.patch.current_question_key, step.patch.answers?.kept], ["done", "change", null, "x"]);
  assert.equal(correctedAddressText(step.patch.answers), ADDRESS_LINE, "on one line, trimmed, the governorate in Arabic");
  assert.deepEqual(step.send, decideInboundStep(state, typed("حي التجربة"), plain).send, "the buyer reads what a typed change is answered with");

  const answered: SatoslimConversationState = { ...state, answers: step.patch.answers!, status: "done" };
  const after = (over: Partial<SatoslimConversationState>, input: Partial<{ token: string; at: string; responseJson: string }> = {}) => decideAddressForm({ ...state, ...over }, { at, responseJson: filled(FORM.token), token: FORM.token, ...input }, plain);
  assert.deepEqual(decideAddressForm(answered, { at, responseJson: filled(FORM.token, { area: "مكان تاني" }), token: FORM.token }, plain), { outcome: "form_ignored" }, "🔴 a second answer changes nothing");
  assert.deepEqual(after({}, { token: addressFormToken("another-chat") }), { outcome: "form_ignored" }, "🔴 another chat's token changes nothing");
  assert.deepEqual(after({ answers: {} }), { outcome: "form_ignored" }, "a chat that was sent no form takes none");
  assert.deepEqual(after({ buyerDecision: "cancel" }), { outcome: "form_ignored" }, "a cancelled order takes none");

  const number = [{ kind: "text", text: REPLIES.team_contact }];
  const late = after({}, { at: new Date(Date.parse(FORM.at) + SATOSLIM_ADDRESS_FORM_VALID_MS + 1).toISOString() });
  assert.deepEqual(late, { outcome: "form_late", patch: {}, send: number }, "🔴 a late form changes nothing and gives the team's number");
  assert.equal(after({}, { at: new Date(Date.parse(FORM.at) + SATOSLIM_ADDRESS_FORM_VALID_MS).toISOString() }).outcome, "address_corrected", "the last minute is still in time");
  for (const [why, over] of [["no street", { street: " " }], ["a place nobody filled", { street: "${form.street}" }], ["a governorate the form does not offer", { governorate: "atlantis" }], ["no area", { area: null }]] as const) {
    assert.deepEqual(after({}, { responseJson: filled(FORM.token, over) }), { outcome: "form_unreadable", patch: {}, send: number }, why);
  }
  assert.equal(readAddressForm(filled(FORM.token, { landmark: "${form.landmark}" }), at)?.landmark, null, "the landmark may be left empty");
  assert.equal(readAddressForm(filled(FORM.token, { street: "م".repeat(900) }), at)?.street.length, 200, "cut to its own limit");
  assert.equal(readAddressForm("not json", at), null);

  // It reaches Easy Orders as a private note: the store has no call that changes an address.
  const owed = owedToEasyOrders({ answers: step.patch.answers!, buyer_decision: "change" });
  const note = owed.find((write) => write.key.startsWith("note:address:"));
  assert.ok(note?.kind === "note" && note.note === EASY_ORDERS_NOTES.address(ADDRESS_LINE));
  assert.ok(!owed.some((write) => write.kind !== "note"), "an address never replaces an order and never moves its status");
  const source = { address: "1 شارع قديم", cart_items: [{ price: 330, product_id: "p", quantity: 1, variant_id: null }], payment_method: "cod", full_name: "تجربة", id: "eo-1", phone: "01000000001", short_id: 90001 } as unknown as Parameters<typeof replacementOrderBody>[0];
  assert.ok(String(replacementOrderBody(source, { boxes: 2, price: 495 }, ADDRESS_LINE).note).includes(ADDRESS_LINE), "an order replaced later for its offer still carries the new address");
  assert.ok(!String(replacementOrderBody(source, { boxes: 2, price: 495 }).note).includes("العنوان الجديد"));

  assert.equal(addressFormTokenIn(filled(FORM.token)), FORM.token);
  assert.equal(addressFormTokenIn(JSON.stringify({ flow_token: "phx-screening:abc" })), null, "a job applicant's form is not ours");
  assert.equal(addressFormTokenIn("not json"), null);
}

// ── The real path, from the webhook ──

type Sent = { to: string; type: string; interactive?: { type: string; body?: { text: string }; action?: { parameters?: { flow_token?: string } } }; text?: { body: string } };

function world(chat: Row, settings: Row = {}): { standIn: StandIn; sent: Sent[]; refuse: { form: boolean } } {
  const sent: Sent[] = [];
  const refuse = { form: false };
  const standIn: StandIn = {
    outbound: (seen) => {
      const message = seen.body as Sent;
      if (refuse.form && message.interactive?.type === "flow") return { body: { error: { code: 131009, message: "Parameter value is not valid" } }, status: 400 };
      sent.push(message);
      return { body: { messages: [{ id: `wamid.out.${sent.length}` }] }, status: 200 };
    },
    tables: {
      satoslim_online_orders: [{ ...ORDER }],
      satoslim_reorder_reminders: [],
      satoslim_whatsapp_auto_replies: [],
      satoslim_whatsapp_conversations: [
        { answers: {}, buyer_decision: null, created_at: ago(HOUR), current_question_key: SATOSLIM_DECISION_STEP, done_reply_sent_at: null, easy_orders_id: "eo-1", id: "chat-1", last_inbound_at: null, status: "sent", template_sent_at: ago(HOUR), wa_id: BUYER, ...chat },
        { answers: {}, buyer_decision: null, created_at: ago(HOUR), current_question_key: SATOSLIM_DECISION_STEP, done_reply_sent_at: null, easy_orders_id: "eo-2", id: "chat-2", last_inbound_at: null, status: "sent", template_sent_at: ago(HOUR), wa_id: OTHER_BUYER },
      ],
      satoslim_whatsapp_opt_outs: [],
      satoslim_whatsapp_settings: [{ address_form_enabled: true, address_form_id: "form-1", address_form_name: SATOSLIM_ADDRESS_FORM_NAME, enabled: true, id: 1, smart_replies: false, team_alerts: false, ...settings }],
      whatsapp_inbox_messages: [],
    },
  };
  return { refuse, sent, standIn };
}

const ENV = { WHATSAPP_ACCESS_TOKEN: "stand-in-token-never-sent" };
const delivery = (...messages: Row[]) => ({ entry: [{ changes: [{ value: { messages, metadata: { phone_number_id: LINE } } }] }] });
const tap = (id: string) => ({ button: { payload: SATOSLIM_DECISION_PAYLOADS.change, text: SATOSLIM_DEFAULT_BUTTONS.change }, from: BUYER, id, type: "button" });
const formBack = (id: string, token: string, from = BUYER, over: Record<string, unknown> = {}) => ({ from, id, interactive: { nfm_reply: { body: "Sent", name: "flow", response_json: filled(token, over) }, type: "nfm_reply" }, type: "interactive" });
const chatIn = (standIn: StandIn, id = "chat-1") => standIn.tables.satoslim_whatsapp_conversations!.find((row) => row.id === id)! as Row & { answers: Record<string, unknown> };

/** One delivery through the webhook's two halves. */
async function deliver(...messages: Row[]): Promise<{ outcomes: string[]; left: unknown[] }> {
  const { payload, taken } = await takeSatoslimMessages(delivery(...messages));
  const outcomes = (await handleSatoslimInbound(taken)).map((entry) => entry.outcome);
  const left = (payload as ReturnType<typeof delivery>).entry.flatMap((entry) => entry.changes.flatMap((change) => change.value.messages ?? []));
  return { left, outcomes };
}

async function checkPath() {
  const lines: string[] = [];
  const spied = ["log", "info", "warn", "error"] as const;
  const originals = spied.map((name) => [name, console[name]] as const);
  for (const [name] of originals) console[name] = (...args: unknown[]) => void lines.push(args.map(String).join(" "));
  try {
    const { sent, standIn } = world({});
    await withPostgrestStandIn(standIn, async (seen) => {
      assert.deepEqual((await deliver(tap("w1"))).outcomes, ["satoslim_change_requested"]);
      assert.deepEqual(sent.map((message) => message.interactive?.type ?? message.type), ["text", "flow"]);
      const token = sent[1]!.interactive!.action!.parameters!.flow_token!;
      assert.equal(heldAddressForm(chatIn(standIn).answers)?.token, token, "the token sent is the one the chat keeps");
      assert.ok(token.length > 40 && !token.includes(BUYER) && !token.includes("90001"), "a random token, never the number or the order");

      // A made-up token, and the right token from another number: nothing is written and nothing is answered.
      const before = structuredClone(standIn.tables.satoslim_whatsapp_conversations);
      const wrong = await deliver(formBack("w2", addressFormToken("a-guess")), formBack("w3", token, OTHER_BUYER));
      assert.deepEqual(wrong.outcomes, ["satoslim_form_ignored", "satoslim_form_ignored"]);
      assert.deepEqual(standIn.tables.satoslim_whatsapp_conversations, before, "🔴 a wrong token, or another buyer's, changes no chat");
      assert.equal(sent.length, 2, "and is answered with nothing");

      assert.deepEqual((await deliver(formBack("w4", token))).outcomes, ["satoslim_address_corrected"]);
      const chat = chatIn(standIn);
      assert.deepEqual([chat.status, chat.buyer_decision, correctedAddressText(chat.answers)], ["done", "change", ADDRESS_LINE]);
      assert.equal(sent.length, 3);
      assert.ok(sent[2]!.interactive?.body?.text.startsWith("شكراً يا تجربة"), "the buyer is thanked, as for a typed change");

      const kept = structuredClone(chat);
      assert.deepEqual((await deliver(formBack("w5", token, BUYER, { area: "مكان تاني" }))).outcomes, ["satoslim_form_ignored"]);
      assert.deepEqual(chatIn(standIn), kept, "🔴 the same form sent twice is taken once");
      assert.equal(sent.length, 3);
      assert.equal(standIn.tables.satoslim_online_orders![0]!.governorate, "Cairo", "the store's own order row is not touched");
      assert.ok(outboundCalls(seen).every((call) => call.target === "graph.facebook.com"));

      // 🔴 What the buyer wrote, and the token, are in no log line.
      const log = lines.join("\n");
      for (const secret of [token, "شارع المثال", "حي التجربة", "مدرسة المثال"]) assert.ok(!log.includes(secret), "no log line carries the form's address or its token");
    }, { env: ENV });

    // A late form: the team's number, and the order as it was.
    const lateToken = addressFormToken("late");
    const late = world({ answers: { address_form: { sent_at: ago(25 * HOUR), token: lateToken } }, buyer_decision: "change", current_question_key: SATOSLIM_CHANGE_STEP, status: "open", template_sent_at: ago(26 * HOUR) });
    await withPostgrestStandIn(late.standIn, async () => {
      assert.deepEqual((await deliver(formBack("w1", lateToken))).outcomes, ["satoslim_form_late"]);
      assert.equal(correctedAddressText(chatIn(late.standIn).answers), "");
      assert.deepEqual([chatIn(late.standIn).status, chatIn(late.standIn).buyer_decision], ["open", "change"]);
      assert.deepEqual(late.sent.map((message) => message.text?.body), [REPLIES.team_contact]);
    }, { env: ENV });

    // A buyer with two orders: the form lands on the chat it was sent in, not on the first one found.
    const twoToken = addressFormToken("second-chat");
    const two = world({});
    Object.assign(chatIn(two.standIn, "chat-2"), { answers: { address_form: { sent_at: ago(HOUR), token: twoToken } }, status: "open", wa_id: BUYER });
    await withPostgrestStandIn(two.standIn, async () => {
      assert.deepEqual((await deliver(formBack("w1", twoToken))).outcomes, ["satoslim_address_corrected"]);
      assert.deepEqual([correctedAddressText(chatIn(two.standIn).answers), correctedAddressText(chatIn(two.standIn, "chat-2").answers)], ["", ADDRESS_LINE]);
    }, { env: ENV });

    // A form Meta refuses: the buyer is asked to type, and the chat is not marked as failed.
    const refused = world({});
    refused.refuse.form = true;
    await withPostgrestStandIn(refused.standIn, async () => {
      await deliver({ from: BUYER, id: "w1", text: { body: "العنوان غلط" }, type: "text" });
      assert.deepEqual(refused.sent.map((message) => message.text?.body), [REPLIES.change_ask], "🔴 a refused form never leaves the buyer with no answer");
      assert.equal(chatIn(refused.standIn).current_question_key, SATOSLIM_CHANGE_STEP);
      assert.ok(!chatIn(refused.standIn).failure);
    }, { env: ENV });

    // Switched off, not published, or a database without the new columns and tables: exactly as before.
    for (const settings of [{ address_form_enabled: false }, { address_form_id: null }, { address_form_enabled: undefined, address_form_id: undefined, address_form_name: undefined }]) {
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
  checkDesign();
  checkOffer();
  checkAnswer();
  await checkPath();

  // The wording: neutral to a woman and to a man, and the owner can reword it like every other reply.
  const ask = SATOSLIM_AUTO_REPLIES.find((reply) => reply.key === "address_form_ask");
  assert.ok(ask && ask.defaultBody.length <= 1024);
  assert.doesNotMatch(ask.defaultBody, /اكتبي|اكتب |ابعتي|اضغطي|اضغط /, "no verb is addressed to a woman or to a man");
}
