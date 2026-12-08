// Satoslim WhatsApp chats page (owner, 8 Dec 2026: "a page for Ahmed Amin in Phoenix with all the WhatsApp
// conversations so he can review"). The pure shaping only — the window of one chat, the bubbles, the filters — and
// the doors: who the pages let in, and that the page only reads. No database, no network, no send.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  bubbleOf,
  cairoChatTime,
  chatMessageWindow,
  chatNeedsPerson,
  chatStateMatches,
  fillTemplateText,
  readSatoslimChatFilter,
  SATOSLIM_CHAT_STATES,
  satoslimChatsHref,
  voiceTextsOf,
  type SatoslimChatInboxRow,
} from "../src/lib/satoslim-orders/whatsapp/chats-shape.ts";
import { SATOSLIM_DEFAULT_BUTTONS, SATOSLIM_DEFAULT_TEMPLATE_BODY, SATOSLIM_REMINDER_TEMPLATE } from "../src/lib/satoslim-orders/whatsapp/rules.ts";

const ORDER = { customer_first_name: "منى", total_value: 495, units: 2 };
const CTX = { buttons: SATOSLIM_DEFAULT_BUTTONS, order: ORDER, templateBody: SATOSLIM_DEFAULT_TEMPLATE_BODY, voiceTexts: { "wamid.voice": "عايز علبتين" } };

function row(over: Partial<SatoslimChatInboxRow>): SatoslimChatInboxRow {
  return { body: null, direction: "inbound", event: null, id: "m1", message_type: "text", payload: null, received_at: "2026-12-08T10:05:00Z", sent_at: null, sent_by_hr_id: null, status: null, template_name: null, wamid: null, ...over };
}

export async function runSatoslimWhatsAppChatsTests() {
  // ── 🔴 One chat is one order's window, never the buyer's whole history ──
  const chat = { created_at: "2026-12-08T09:59:00Z", template_sent_at: "2026-12-08T10:00:00Z" };
  assert.deepEqual(chatMessageWindow(chat, null), { from: "2026-12-08T09:59:00.000Z", until: "2026-12-15T10:00:00.000Z" }, "from a minute before the template, for seven days");
  assert.deepEqual(chatMessageWindow(chat, "2026-12-10T08:00:00Z").until, "2026-12-10T08:00:00.000Z", "it ends where the same buyer's next Satoslim chat begins");
  assert.deepEqual(chatMessageWindow(chat, "2026-12-30T08:00:00Z").until, "2026-12-15T10:00:00.000Z", "and never past seven days");
  assert.deepEqual(chatMessageWindow(chat, "2026-12-01T08:00:00Z").until, "2026-12-15T10:00:00.000Z", "an earlier chat is not this chat's end");
  assert.equal(chatMessageWindow({ created_at: "2026-12-08T09:00:00Z", template_sent_at: null }, null).from, "2026-12-08T08:59:00.000Z", "a chat whose template never went starts at its claim");
  const reading = readFileSync("src/lib/satoslim-orders/whatsapp/chats.ts", "utf8");
  assert.ok(reading.includes('.eq("phone_number_id", line)') && reading.includes('.eq("contact_wa_id", chat.wa_id)'), "the messages are the Recruitment line's, of this buyer's number");
  assert.ok(reading.includes('message.direction === "inbound" || (message.event ?? "").startsWith("satoslim_") || Boolean(message.sent_by_hr_id)'), "🔴 what Phoenix sent counts only when the bot sent it or a person did: a job message to the same number is left out");
  assert.doesNotMatch(reading, /\.(insert|update|upsert|delete)\(/, "🔒 the page's reading writes nothing");
  const columnsRead = [...reading.matchAll(/\.select\("([^"]+)"\)/g)].map((match) => match[1]).join(", ");
  assert.match(columnsRead, /customer_first_name/, "the buyer's first name is read");
  assert.doesNotMatch(columnsRead, /customer_phone|customer_name|\baddress\b|district/, "🔒 never the buyer's phone, full name or address: the first name only");

  // ── Each message, as the page draws it ──
  const template = bubbleOf(row({ body: "Template: satoslim_order_confirmation", direction: "outbound", event: "satoslim_order_template", message_type: "template", sent_at: "2026-12-08T10:00:00Z", status: "read", template_name: "satoslim_order_confirmation" }), CTX);
  assert.equal(template.side, "bot");
  assert.equal(template.kind, "template");
  assert.ok(template.text.includes("منى") && template.text.includes("495"), "the first message is rebuilt with the buyer's name and the order's total");
  assert.doesNotMatch(template.text, /\{\{\d\}\}/, "no blank is left");
  assert.deepEqual(template.choices, [SATOSLIM_DEFAULT_BUTTONS.confirm, SATOSLIM_DEFAULT_BUTTONS.change, SATOSLIM_DEFAULT_BUTTONS.cancel], "with its three buttons");
  assert.equal(template.status, "read");
  assert.equal(template.atText, "8 Dec 2026, 12:00", "in Cairo's clock");
  const reminder = bubbleOf(row({ body: "Template: x", direction: "outbound", event: "satoslim_order_reminder_template", message_type: "template", sent_at: "2026-12-09T10:00:00Z", template_name: SATOSLIM_REMINDER_TEMPLATE.name }), CTX);
  assert.ok(reminder.text.startsWith(fillTemplateText(SATOSLIM_REMINDER_TEMPLATE.body, ORDER).slice(0, 20)), "the reminder is rebuilt from its own wording");
  const tap = bubbleOf(row({ body: "تأكيد الطلب", message_type: "button" }), CTX);
  assert.deepEqual([tap.side, tap.kind, tap.text], ["buyer", "tap", "تأكيد الطلب"], "a tap shows the words tapped");
  assert.equal(tap.status, null, "a buyer's message has no delivery status");
  const voice = bubbleOf(row({ message_type: "audio", wamid: "wamid.voice" }), CTX);
  assert.deepEqual([voice.kind, voice.text], ["voice", "عايز علبتين"], "a voice note shows what the bot heard");
  assert.equal(bubbleOf(row({ message_type: "audio", wamid: "wamid.other" }), CTX).text, "A voice note (not written out)");
  assert.equal(bubbleOf(row({ message_type: "image" }), CTX).text, "A picture");
  const menu = bubbleOf(row({ body: "تمام ✅ طلبك اتأكد", direction: "outbound", event: "satoslim_faq_menu", message_type: "interactive", payload: { interactive: { action: { buttons: [{ reply: { id: "FAQ|offers", title: "العروض والأسعار" } }, { reply: { id: "FAQ|medical", title: "سؤال طبي" } }] } } }, sent_at: "2026-12-08T10:06:00Z" }), CTX);
  assert.deepEqual(menu.choices, ["العروض والأسعار", "سؤال طبي"], "the buttons a message offered are drawn under it");
  const list = bubbleOf(row({ body: "العروض", direction: "outbound", event: "satoslim_offer_list", message_type: "interactive", payload: { interactive: { action: { sections: [{ rows: [{ title: "علبة واحدة - 330 جنيه" }, { title: "التواصل مع مختص" }] }] } } }, sent_at: "2026-12-08T10:07:00Z" }), CTX);
  assert.deepEqual(list.choices, ["علبة واحدة - 330 جنيه", "التواصل مع مختص"], "and a list's rows");
  assert.equal(bubbleOf(row({ body: "أهلاً", direction: "outbound", message_type: "text", sent_at: "2026-12-08T11:00:00Z", sent_by_hr_id: "OF-0001" }), CTX).side, "team", "a person's reply from the inbox is the team's");
  assert.deepEqual(voiceTextsOf({ voice_notes: { a: "x", b: 3 } }), { a: "x" });
  assert.deepEqual(voiceTextsOf(null), {});
  assert.equal(fillTemplateText("{{1}} · {{2}} · {{3}}", null), "عميلنا · … · …", "an order not found still fills every blank");
  assert.equal(cairoChatTime(null), "");
  assert.equal(cairoChatTime("not a date"), "");

  // ── The filters, and the page's address ──
  const filter = readSatoslimChatFilter({ from: "2026-12-01", needs: "1", offer: "1", state: "Confirmed", to: "2026-12-08" });
  assert.deepEqual(filter, { from: "2026-12-01", needsPerson: true, offerPicked: true, state: "Confirmed", to: "2026-12-08" });
  assert.equal(satoslimChatsHref("/admin/satoslim/chats", filter, "abc"), "/admin/satoslim/chats?from=2026-12-01&to=2026-12-08&state=Confirmed&needs=1&offer=1&chat=abc");
  assert.deepEqual(readSatoslimChatFilter(Object.fromEntries(new URLSearchParams(satoslimChatsHref("/x", filter).split("?")[1]))), filter, "the address reads back as the same filters");
  assert.deepEqual(readSatoslimChatFilter({ from: "yesterday", state: "Everything", to: ["2026-12-08", "x"] }), { from: null, needsPerson: false, offerPicked: false, state: null, to: "2026-12-08" }, "anything malformed is ignored");
  assert.equal(satoslimChatsHref("/x", readSatoslimChatFilter({})), "/x");
  assert.equal(chatStateMatches("Not sent: the number is not on WhatsApp", "Not sent"), true, "\"Not sent\" covers every reason");
  assert.equal(chatStateMatches("Confirmed", "Cancelled"), false);
  assert.equal(chatStateMatches("No reply", null), true);
  assert.deepEqual([...SATOSLIM_CHAT_STATES], ["Confirmed", "Cancelled", "Change requested", "Replied, no decision", "No reply", "Not sent"]);
  assert.equal(chatNeedsPerson({ needs_human: ["التواصل مع مختص"] }), true, "the buyer asked for the specialist");
  assert.equal(chatNeedsPerson({ unanswered: ["بتشحنوا للسعودية؟"] }), true);
  assert.equal(chatNeedsPerson({ needs_human: [] }), false);
  assert.equal(chatNeedsPerson(null), false);

  // ── 🔒 The doors: the Super Admin and Ahmed Amin, on the server, and the page only reads ──
  for (const [file, home] of [["app/(admin)/admin/satoslim/chats/page.tsx", "/admin/satoslim"], ["app/employee-portals/satoslim/chats/page.tsx", "/employee-portals"]] as const) {
    const page = readFileSync(file, "utf8");
    assert.ok(page.includes(`if (access.source === "guest" || !canViewSatoslimChats(access.role, access.hrId)) redirect("${home}");`), `${file} asks canViewSatoslimChats with the HR id before anything is read`);
    assert.ok(page.indexOf("canViewSatoslimChats(") < page.indexOf("<SatoslimWhatsAppChats"));
  }
  const view = readFileSync("src/components/admin/satoslim/satoslim-whatsapp-chats.tsx", "utf8");
  assert.doesNotMatch(view, /method="post"|textarea|"use server"|onSubmit/i, "🔒 no reply box: the page cannot send");
  assert.match(view, /method="get"/, "the one form is the filters");
  assert.doesNotMatch(view, /wa_id|waId|customer_phone|contact_wa_id/, "🔒 no phone number on screen: the buyer's number is never handed to the page");
  assert.doesNotMatch(reading.slice(reading.indexOf("export type SatoslimChatListRow"), reading.indexOf("export type SatoslimChatThread")), /wa_id|waId|phone/, "🔒 and a list row carries no number");
  assert.doesNotMatch(view, /rounded|overflow-x-auto|overflow-x-scroll|min-w-\[|truncate|line-clamp/, "🔒 square edges, no sideways scroll, text wraps (never an ellipsis)");
  // ── 🔴 Arabic beside English reads the right way round (production, 8 Dec 2026: "1 الشرقية box") ──
  assert.match(view, /<bdi>\{part\}<\/bdi>/, "each part of an order's line is isolated, so an Arabic name or governorate never swaps places with the box count");
  assert.doesNotMatch(view, /(?<!=)\{orderLine\(chat\)\}|(?<!=)\{orderFacts\(chat\)\}|\.join\(" · "\)/, "🔴 and the line is never one joined string, where the parts' directions run into each other");
  assert.match(view, /const OWN_DIRECTION_PER_LINE = "\[unicode-bidi:plaintext\]"/, "every line of a message finds its own direction");
  const preWrapped = view.split("\n").filter((line) => line.includes("whitespace-pre-wrap"));
  assert.ok(preWrapped.length >= 4, "the messages, the unanswered questions, the change asked and the waiting questions are all drawn");
  for (const line of preWrapped) {
    assert.ok(line.includes("OWN_DIRECTION_PER_LINE") || line.includes("border-amber-500"), `🔴 a message with an Arabic line and an English line sets each the right way round: ${line.trim().slice(0, 80)}`);
  }
  assert.match(view, /<bdi>\{thread\.changeRequest\}<\/bdi>/, "the change the buyer typed is isolated from its English label");
  assert.match(readFileSync("src/lib/employee-portal/navigation.ts", "utf8"), /showSatoslimChatsTab = canViewSatoslimChats\(resolvedRole, viewerHrId\)/, "the portal rail offers the row to exactly the people the page lets in");
}
