import { cairoMidnightUtcIso } from "@/lib/attendance/timezone";
import { logWarning } from "@/lib/observability/log";
import { fetchAllRows } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { recruitmentInboxLine } from "@/lib/whatsapp-inbox/lines";
import { WHATSAPP_INBOX_MESSAGES_TABLE } from "@/lib/whatsapp-inbox/record";

import { readEasyOrdersRecord } from "./easy-orders-plan";
import { reorderDueAt, SATOSLIM_REORDER_LOOKBACK_MS, SATOSLIM_REORDER_SOONEST_MS, type ReorderFacts } from "./reorder-shape";
import { cairoDay, SATOSLIM_ROUTE_WINDOW_MS, type SatoslimAnswers } from "./rules";

/**
 * The reorder reminder's database half. Rules: ./reorder-shape.ts.
 *
 * `satoslim_reorder_reminders` holds one row for each order reminded, written BEFORE its send: the row is the claim, and
 * its key (the order) is what makes it one reminder for each order, ever. The message to an earlier buyer is claimed there
 * too, with kind "earlier" (./earlier-store.ts). `satoslim_whatsapp_opt_outs` holds the numbers
 * that asked for no more reminders. READS HERE THROW — a list that could not be read sends nothing — except the one the
 * webhook asks (`reorderRemindersTo`), which must never cost Meta its answer.
 */

const REMINDERS = "satoslim_reorder_reminders";
const OPT_OUTS = "satoslim_whatsapp_opt_outs";
const CONVERSATIONS = "satoslim_whatsapp_conversations";
const ORDERS = "satoslim_online_orders";
const RETURNS = "satoslim_order_returns";
const CHUNK = 200;

type DbError = { code?: string; message: string };

const failed = (what: string, error: DbError): Error => new Error(`${what}: ${error.message}`);
/** The table is not in this database yet: the migration waits for the owner's word. */
const notInstalled = (error: DbError): boolean => error.code === "42P01" || error.code === "PGRST205";

/** Reads `column in (values)` in chunks and hands every row to `take`. */
async function readIn<Row>(table: string, columns: string, column: string, values: readonly string[], what: string, take: (row: Row) => void): Promise<void> {
  const distinct = [...new Set(values)];
  for (let start = 0; start < distinct.length; start += CHUNK) {
    const { data, error } = await getSupabaseAdmin().from(table).select(columns).in(column, distinct.slice(start, start + CHUNK));
    if (error) throw failed(what, error);
    for (const row of (data ?? []) as Row[]) take(row);
  }
}

// ── The opt-out ──

/** Of these numbers, the ones that asked for no more reminders. Throws on a failed read. */
export async function satoslimOptOuts(waIds: readonly string[]): Promise<Set<string>> {
  const out = new Set<string>();
  await readIn<{ wa_id: string }>(OPT_OUTS, "wa_id", "wa_id", waIds, "The Satoslim opt-outs could not be read", (row) => out.add(row.wa_id));
  return out;
}

/** The same, for the reminder that existed before opt-outs did: with no such table yet, nobody has opted out. */
export async function satoslimOptOutsIfKept(waIds: readonly string[]): Promise<Set<string>> {
  if (waIds.length === 0) return new Set();
  const { data, error } = await getSupabaseAdmin().from(OPT_OUTS).select("wa_id").in("wa_id", [...new Set(waIds)]);
  if (error && notInstalled(error)) return new Set();
  if (error) throw failed("The Satoslim opt-outs could not be read", error);
  return new Set(((data ?? []) as Array<{ wa_id: string }>).map((row) => row.wa_id));
}

/** Keeps a number's "stop these messages", for ever. The first one stands. Throws when it could not be kept. */
export async function recordSatoslimOptOut(waId: string, how: "button" | "typed"): Promise<void> {
  const { error } = await getSupabaseAdmin().from(OPT_OUTS).upsert({ how, wa_id: waId }, { ignoreDuplicates: true, onConflict: "wa_id" });
  if (error) throw failed("The Satoslim opt-out could not be kept", error);
}

// ── The claim ──

/** The reorder reminder before the boxes run out, or the message to a buyer of months ago. */
export type PaidMessageKind = "reminder" | "earlier";

/** Reminders claimed since midnight in Cairo, the refused ones too. */
export async function reorderRemindersToday(now: Date): Promise<number> {
  const { count, error } = await getSupabaseAdmin()
    .from(REMINDERS)
    .select("easy_orders_id", { count: "exact", head: true })
    .gte("sent_at", cairoMidnightUtcIso(cairoDay(now), 0, "Africa/Cairo"));
  if (error) throw failed("Today's Satoslim reorder reminders could not be counted", error);
  return count ?? 0;
}

/** THE CLAIM. False = this order already had its one reminder, and the caller sends nothing. */
export async function claimReorderReminder(input: { easyOrdersId: string; waId: string; at: string; kind: PaidMessageKind }): Promise<boolean> {
  const { error } = await getSupabaseAdmin().from(REMINDERS).insert({ easy_orders_id: input.easyOrdersId, kind: input.kind, sent_at: input.at, wa_id: input.waId });
  if (!error) return true;
  if (error.code === "23505") return false;
  throw failed("The Satoslim reorder claim could not be written", error);
}

/** Keeps why Meta refused one. The claim stays: a refused reminder is never sent again. */
export async function noteReorderRefusal(easyOrdersId: string, failure: string): Promise<void> {
  const { error } = await getSupabaseAdmin().from(REMINDERS).update({ failure }).eq("easy_orders_id", easyOrdersId);
  if (error) throw failed("The refused Satoslim reorder reminder could not be recorded", error);
}

// ── Who is due ──

export type ReorderCandidate = { easyOrdersId: string; orderNumber: number; firstName: string | null; waId: string | null; dueAt: Date; facts: ReorderFacts };

type ChatRow = { id: string; easy_orders_id: string; wa_id: string | null; answers: SatoslimAnswers | null; buyer_decision: string | null; template_sent_at: string };
type OrderRow = { easy_orders_id: string; order_number: number; status: string | null; units: number; customer_first_name: string | null; customer_phone: string | null; ordered_at: string };

/**
 * The confirmed orders whose reminder falls due between `from` and `until`, each with everything `reorderRefusal` asks.
 * When Phoenix replaced the order with the offer its buyer picked, the replacement's boxes, status and return count, and
 * neither of the two is "an order since".
 */
export async function reorderCandidates(range: { from: Date; until: Date }, now: Date): Promise<ReorderCandidate[]> {
  const supabase = getSupabaseAdmin();
  const chats = await fetchAllRows<ChatRow>(
    () =>
      supabase
        .from(CONVERSATIONS)
        .select("id, easy_orders_id, wa_id, answers, buyer_decision, template_sent_at")
        .eq("buyer_decision", "confirmed")
        .gte("template_sent_at", new Date(now.getTime() - SATOSLIM_REORDER_LOOKBACK_MS).toISOString())
        .lte("template_sent_at", new Date(range.until.getTime() - SATOSLIM_REORDER_SOONEST_MS).toISOString()),
    "id",
  ).catch((error: DbError) => {
    throw failed("The confirmed Satoslim chats could not be read", error);
  });

  const standing = (chat: ChatRow) => {
    const replacement = readEasyOrdersRecord(chat.answers).replacement;
    return replacement && !replacement.undone ? replacement.order_id : chat.easy_orders_id;
  };
  const orders = new Map<string, OrderRow>();
  await readIn<OrderRow>(
    ORDERS,
    "easy_orders_id, order_number, status, units, customer_first_name, customer_phone, ordered_at",
    "easy_orders_id",
    chats.flatMap((chat) => [chat.easy_orders_id, standing(chat)]),
    "The confirmed Satoslim orders could not be read",
    (row) => orders.set(String(row.easy_orders_id), row),
  );

  const due = chats.flatMap((chat) => {
    const own = orders.get(chat.easy_orders_id);
    if (!own) return [];
    const kept = orders.get(standing(chat)) ?? null;
    // The turn that confirmed is stamped since 31 Dec 2026; an older chat counts from its first message, answered within hours.
    const confirmedAt = typeof chat.answers?.confirmed_at === "string" ? chat.answers.confirmed_at : chat.template_sent_at;
    const boxes = Number(kept?.units ?? 0);
    const dueAt = reorderDueAt(confirmedAt, boxes);
    return dueAt && dueAt >= range.from && dueAt <= range.until ? [{ boxes, chat, confirmedAt, dueAt, kept, own }] : [];
  });
  if (due.length === 0) return [];

  const phonesOf = (entry: (typeof due)[number]) => [entry.own.customer_phone, entry.chat.wa_id ? `+${entry.chat.wa_id}` : null].filter((phone): phone is string => Boolean(phone));
  const numbersOf = (entry: (typeof due)[number]) => [Number(entry.own.order_number), Number(entry.kept?.order_number ?? entry.own.order_number)];
  const ofPhone = new Map<string, Array<{ number: number; at: number }>>();
  const returned = new Set<number>();
  const reminded = new Set<string>();
  const [optedOut] = await Promise.all([
    satoslimOptOuts(due.flatMap((entry) => (entry.chat.wa_id ? [entry.chat.wa_id] : []))),
    readIn<{ customer_phone: string; order_number: number; ordered_at: string }>(ORDERS, "customer_phone, order_number, ordered_at", "customer_phone", due.flatMap(phonesOf), "The buyers' later Satoslim orders could not be read", (row) => {
      ofPhone.set(row.customer_phone, [...(ofPhone.get(row.customer_phone) ?? []), { at: Date.parse(row.ordered_at), number: Number(row.order_number) }]);
    }),
    readIn<{ order_number: number }>(RETURNS, "order_number", "order_number", due.flatMap(numbersOf).map(String), "The Satoslim returns could not be read", (row) => returned.add(Number(row.order_number))),
    readIn<{ easy_orders_id: string }>(REMINDERS, "easy_orders_id", "easy_orders_id", due.map((entry) => entry.chat.easy_orders_id), "The Satoslim reorder reminders could not be read", (row) => reminded.add(String(row.easy_orders_id))),
  ]);

  return due.map((entry) => {
    const { boxes, chat, confirmedAt, dueAt, kept, own } = entry;
    const itsOwn = new Set(numbersOf(entry));
    const placed = Date.parse(own.ordered_at);
    return {
      dueAt,
      easyOrdersId: chat.easy_orders_id,
      facts: {
        answers: chat.answers,
        boxes,
        confirmedAt,
        decision: chat.buyer_decision,
        optedOut: chat.wa_id !== null && optedOut.has(chat.wa_id),
        orderStatus: kept?.status ?? null,
        orderedAgain: phonesOf(entry).some((phone) => (ofPhone.get(phone) ?? []).some((order) => order.at > placed && !itsOwn.has(order.number))),
        reminded: reminded.has(chat.easy_orders_id),
        returned: numbersOf(entry).some((number) => returned.has(number)),
        waId: chat.wa_id,
      },
      firstName: own.customer_first_name,
      orderNumber: Number(own.order_number),
      waId: chat.wa_id,
    };
  });
}

/**
 * Everything this number has written to the Recruitment line, newest first: the last look before a reminder goes, because
 * a health question answered before 31 Dec 2026, or tapped at the three buttons, is nowhere else. Throws on a failed read.
 */
export async function buyerWords(waId: string): Promise<string[]> {
  const { data, error } = await getSupabaseAdmin()
    .from(WHATSAPP_INBOX_MESSAGES_TABLE)
    .select("body")
    .eq("phone_number_id", recruitmentInboxLine().phoneNumberId)
    .eq("contact_wa_id", waId)
    .eq("direction", "inbound")
    .order("sent_at", { ascending: false })
    .limit(400);
  if (error) throw failed("What the buyer wrote could not be read", error);
  return ((data ?? []) as Array<{ body: string | null }>).flatMap((row) => (row.body ? [row.body] : []));
}

// ── The buyer's answer ──

export type SentReorderReminder = { easyOrdersId: string; sentAt: string; kind: PaidMessageKind };

/**
 * The latest reorder reminder of each of these numbers that it may be answering: whoever answers one is the bot's, never
 * a job applicant to be asked for a CV. Words count for seven days; a tap on its own buttons (`tapped`) counts for ever,
 * or a late "stop these messages" would be lost. NEVER throws: a failed read answers none, and the delivery goes on.
 */
export async function reorderRemindersTo(waIds: string[], now: Date, tapped: ReadonlySet<string>): Promise<Map<string, SentReorderReminder>> {
  const out = new Map<string, SentReorderReminder>();
  if (waIds.length === 0) return out;
  try {
    const { data, error } = await getSupabaseAdmin()
      .from(REMINDERS)
      .select("easy_orders_id, wa_id, sent_at, kind")
      .in("wa_id", waIds)
      .is("failure", null)
      .order("sent_at", { ascending: true });
    if (error && !notInstalled(error)) throw error;
    for (const row of (data ?? []) as Array<{ easy_orders_id: string; wa_id: string; sent_at: string; kind?: string | null }>) {
      if (tapped.has(row.wa_id) || now.getTime() - Date.parse(row.sent_at) <= SATOSLIM_ROUTE_WINDOW_MS) out.set(row.wa_id, { easyOrdersId: String(row.easy_orders_id), kind: row.kind === "earlier" ? "earlier" : "reminder", sentAt: row.sent_at });
    }
  } catch (error) {
    logWarning("The Satoslim reorder reminders could not be read for routing", { error, labels: { event: "satoslim_reorder_route_read_failed" } });
  }
  return out;
}
