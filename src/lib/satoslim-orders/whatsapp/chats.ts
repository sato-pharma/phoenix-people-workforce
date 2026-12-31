import { cairoMidnightUtcIso } from "@/lib/attendance/timezone";
import { namesByHrId } from "@/lib/employees/names-by-hr-id";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { WHATSAPP_INBOX_MESSAGES_TABLE } from "@/lib/whatsapp-inbox/record";
import { recruitmentInboxLine } from "@/lib/whatsapp-inbox/lines";

import { correctedAddressOf } from "./address-form";
import { easyOrdersSentLabel, readEasyOrdersRecord } from "./easy-orders-plan";
import {
  bubbleOf,
  cairoChatTime,
  chatMessageWindow,
  chatNeedsPerson,
  chatStateMatches,
  SATOSLIM_CHATS_LIST_MAX,
  voiceTextsOf,
  type SatoslimChatBubble,
  type SatoslimChatFilter,
  type SatoslimChatInboxRow,
} from "./chats-shape";
import { collectUnanswered, offerPickedLabel, stillWaiting, whatsAppStateLabel, type SatoslimUnanswered } from "./rules";
import { loadSatoslimSettings, type SatoslimConversationRow } from "./store";

/**
 * The Satoslim WhatsApp chats page's reading (pure shaping in chats-shape.ts). The CALLER checks canViewSatoslimChats
 * — the Super Admin and OF-0001 — before calling anything here. Read-only: nothing here writes or sends.
 *
 * The list is the chats themselves (satoslim_whatsapp_conversations, with their order); one opened chat adds its
 * messages from the WhatsApp inbox (whatsapp_inbox_messages, the Recruitment line, the buyer's number, the chat's own
 * window). The buyer's first name is the only personal detail drawn; never the phone, the full name or the address.
 */

const CONVERSATIONS = "satoslim_whatsapp_conversations";
const ORDERS = "satoslim_online_orders";
const COLUMNS =
  "id, easy_orders_id, wa_id, status, current_question_key, answers, buyer_decision, template_sent_at, last_inbound_at, last_outbound_at, done_reply_sent_at, reminder_sent_at, team_answered_through, team_answered_at, team_answered_by_hr_id, failure, created_at";
/** Chats read before the filters: enough for months at today's pace; the list shows the newest 200 that match. */
const READ_MAX = 2000;
const MESSAGES_MAX = 400;

type OrderBits = { easy_orders_id: string; order_number: number; customer_first_name: string | null; governorate: string | null; units: number; total_value: number };

export type SatoslimChatListRow = {
  id: string;
  orderNumber: number | null;
  firstName: string | null;
  governorate: string | null;
  boxes: number | null;
  totalEgp: number | null;
  state: string;
  offerPicked: string;
  sentToEasyOrders: string;
  needsPerson: boolean;
  lastAt: string | null;
  lastAtText: string;
};

export type SatoslimChatThread = {
  chat: SatoslimChatListRow;
  startedAtText: string;
  bubbles: SatoslimChatBubble[];
  /** What the buyer asked to change, as typed. */
  changeRequest: string | null;
  /** True once the buyer sent the address page. The address itself is never on the chats page: the store and the export have it. */
  addressCorrected: boolean;
  /** What still waits for a person from the team, in the buyer's own words. */
  needsHuman: string[];
  /** The buyer's last message on this page: what "Answered" is pressed through. */
  answeredThrough: string;
  /** Who marked the chat answered and when; null while it waits, or when nobody did. */
  answered: { by: string | null; atText: string } | null;
};

export type SatoslimChatsBoard = {
  chats: SatoslimChatListRow[];
  /** All chats matching the filters, before the list is cut to 200. */
  matching: number;
  thread: SatoslimChatThread | null;
  unanswered: SatoslimUnanswered[];
  /** Easy Orders refused Phoenix's writes for want of the key's update permission (the latest word on any chat). */
  waitingForEasyOrdersKey: boolean;
};

function listRow(chat: SatoslimConversationRow, order: OrderBits | undefined, now: Date): SatoslimChatListRow {
  const lastAt = [chat.last_inbound_at, chat.last_outbound_at, chat.template_sent_at, chat.created_at].filter((value): value is string => Boolean(value)).sort().pop() ?? null;
  return {
    boxes: order ? Number(order.units ?? 0) : null,
    firstName: order?.customer_first_name ?? null,
    governorate: order?.governorate ?? null,
    id: chat.id,
    lastAt,
    lastAtText: cairoChatTime(lastAt),
    needsPerson: chatNeedsPerson(chat.answers, chat.team_answered_through),
    offerPicked: offerPickedLabel(chat.answers),
    orderNumber: order ? Number(order.order_number) : null,
    sentToEasyOrders: easyOrdersSentLabel(chat, now),
    state: whatsAppStateLabel(chat),
    totalEgp: order ? Number(order.total_value ?? 0) : null,
  };
}

async function ordersFor(ids: string[]): Promise<Map<string, OrderBits>> {
  const out = new Map<string, OrderBits>();
  const supabase = getSupabaseAdmin();
  for (let start = 0; start < ids.length; start += 200) {
    const { data, error } = await supabase
      .from(ORDERS)
      .select("easy_orders_id, order_number, customer_first_name, governorate, units, total_value")
      .in("easy_orders_id", ids.slice(start, start + 200));
    if (error) throw new Error(`The Satoslim orders could not be read: ${error.message}`);
    for (const order of (data ?? []) as OrderBits[]) out.set(String(order.easy_orders_id), order);
  }
  return out;
}

async function threadFor(chat: SatoslimConversationRow, row: SatoslimChatListRow, order: OrderBits | undefined): Promise<SatoslimChatThread> {
  const supabase = getSupabaseAdmin();
  const answers = chat.answers ?? {};
  const marked = !row.needsPerson && chat.team_answered_at ? chat.team_answered_at : null;
  const base = {
    answered: marked
      ? { atText: cairoChatTime(marked), by: (await namesByHrId([chat.team_answered_by_hr_id]).catch(() => null))?.get(chat.team_answered_by_hr_id) ?? null }
      : null,
    answeredThrough: chat.last_inbound_at ?? chat.created_at,
    bubbles: [] as SatoslimChatBubble[],
    addressCorrected: correctedAddressOf(answers) !== null,
    changeRequest: typeof answers.change_request === "string" ? answers.change_request : null,
    chat: row,
    needsHuman: stillWaiting(answers, "needs_human", chat.team_answered_through),
    startedAtText: cairoChatTime(chat.template_sent_at ?? chat.created_at),
  };
  const line = recruitmentInboxLine().phoneNumberId;
  if (!chat.wa_id || !line) return base;

  // The chat ends where the same number's next Satoslim chat begins.
  const { data: later, error: laterError } = await supabase
    .from(CONVERSATIONS)
    .select("template_sent_at")
    .eq("wa_id", chat.wa_id)
    .gt("template_sent_at", chat.template_sent_at ?? chat.created_at)
    .order("template_sent_at", { ascending: true })
    .limit(1);
  if (laterError) throw new Error(`The buyer's later chats could not be read: ${laterError.message}`);
  const window = chatMessageWindow(chat, ((later ?? [])[0] as { template_sent_at: string | null } | undefined)?.template_sent_at ?? null);

  const { data, error } = await supabase
    .from(WHATSAPP_INBOX_MESSAGES_TABLE)
    .select("id, wamid, direction, message_type, body, event, template_name, payload, sent_at, received_at, status, sent_by_hr_id")
    .eq("phone_number_id", line)
    .eq("contact_wa_id", chat.wa_id)
    .or(`and(sent_at.gte.${window.from},sent_at.lt.${window.until}),and(received_at.gte.${window.from},received_at.lt.${window.until})`)
    .limit(MESSAGES_MAX);
  if (error) throw new Error(`The chat's messages could not be read: ${error.message}`);
  const rows = ((data ?? []) as SatoslimChatInboxRow[])
    // What Phoenix sent is the bot's (its events) or a person's from the inbox; a recruitment message is not this chat.
    .filter((message) => message.direction === "inbound" || (message.event ?? "").startsWith("satoslim_") || Boolean(message.sent_by_hr_id))
    .sort((a, b) => String(a.sent_at ?? a.received_at ?? "").localeCompare(String(b.sent_at ?? b.received_at ?? "")));
  const settings = await loadSatoslimSettings();
  const ctx = { buttons: settings.buttons, order: order ?? null, templateBody: settings.templateBody, voiceTexts: voiceTextsOf(answers) };
  return { ...base, bubbles: rows.map((message) => bubbleOf(message, ctx)) };
}

/** The list, filtered, newest first, and one chat opened when `chatId` names one. Throws on a failed read. */
export async function readSatoslimChatsBoard(filter: SatoslimChatFilter, chatId: string | null, now = new Date()): Promise<SatoslimChatsBoard> {
  const supabase = getSupabaseAdmin();
  let query = supabase.from(CONVERSATIONS).select(COLUMNS).order("created_at", { ascending: false }).limit(READ_MAX);
  if (filter.from) query = query.gte("created_at", cairoMidnightUtcIso(filter.from, 0, "Africa/Cairo"));
  if (filter.to) query = query.lt("created_at", cairoMidnightUtcIso(filter.to, 1, "Africa/Cairo"));
  const { data, error } = await query;
  if (error) throw new Error(`The Satoslim WhatsApp chats could not be read: ${error.message}`);
  const chats = (data ?? []) as SatoslimConversationRow[];
  const orders = await ordersFor([...new Set(chats.map((chat) => chat.easy_orders_id))]);

  const rows = chats.map((chat) => ({ chat, row: listRow(chat, orders.get(chat.easy_orders_id), now) }));
  const matching = rows.filter(({ row }) => chatStateMatches(row.state, filter.state) && (!filter.needsPerson || row.needsPerson) && (!filter.offerPicked || row.offerPicked !== ""));

  let thread: SatoslimChatThread | null = null;
  if (chatId) {
    let chosen = rows.find(({ chat }) => chat.id === chatId) ?? null;
    if (!chosen && /^[0-9a-f-]{36}$/i.test(chatId)) {
      // A chat outside the filters (a link kept from before) still opens.
      const { data: one, error: oneError } = await supabase.from(CONVERSATIONS).select(COLUMNS).eq("id", chatId).maybeSingle();
      if (oneError) throw new Error(`The Satoslim WhatsApp chat could not be read: ${oneError.message}`);
      if (one) {
        const chat = one as SatoslimConversationRow;
        const order = (await ordersFor([chat.easy_orders_id])).get(chat.easy_orders_id);
        chosen = { chat, row: listRow(chat, order, now) };
        if (order) orders.set(chat.easy_orders_id, order);
      }
    }
    if (chosen) thread = await threadFor(chosen.chat, chosen.row, orders.get(chosen.chat.easy_orders_id));
  }

  const newest = chats.find((chat) => readEasyOrdersRecord(chat.answers).state !== null);
  return {
    chats: matching.slice(0, SATOSLIM_CHATS_LIST_MAX).map(({ row }) => row),
    matching: matching.length,
    thread,
    unanswered: collectUnanswered(
      rows.map(({ chat, row }) => ({ answers: chat.answers, id: chat.id, last_inbound_at: chat.last_inbound_at, order_number: row.orderNumber, team_answered_through: chat.team_answered_through })),
      10,
    ),
    waitingForEasyOrdersKey: newest ? readEasyOrdersRecord(newest.answers).state === "no_permission" : false,
  };
}
