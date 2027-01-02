import { fetchAllRowsKeyset } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { earlierFirst, earlierRefusal, type EarlierFacts } from "./earlier-shape";
import type { SentReorderReminder } from "./reorder-store";
import type { SatoslimAnswers } from "./rules";

/**
 * The database half of the message to earlier buyers. Rules: ./earlier-shape.ts. The claim and the stop list are the reorder
 * reminder's own tables (./reorder-store.ts), so one order never brings two paid messages. READS HERE THROW: a list that
 * could not be read writes to nobody.
 */

const CONVERSATIONS = "satoslim_whatsapp_conversations";
const CHUNK = 200;
/** How many of the first in line are looked at closely in one run: far more than a run may send. */
const SHORTLIST = 200;

type OrderRow = { easy_orders_id: string; order_number: number; status: string | null; units: number | null; customer_first_name: string | null; customer_phone: string | null; ordered_at: string };
type ChatRow = { easy_orders_id: string; status: string; buyer_decision: string | null; answers: SatoslimAnswers | null };

export type EarlierCandidate = { easyOrdersId: string; orderNumber: number; firstName: string | null; waId: string | null; facts: EarlierFacts };

/** A whole table by its key, so a row that arrives while it is read never pushes another one out of sight. */
async function readAll<Row extends object>(table: string, columns: string, key: string): Promise<Row[]> {
  return fetchAllRowsKeyset<Row>(() => getSupabaseAdmin().from(table).select(columns), { cursorColumn: key, cursorOf: (row) => (row as Record<string, string | number>)[key] }).catch((error: unknown) => {
    throw new Error(`The earlier Satoslim buyers could not be read (${table}): ${String((error as { message?: unknown })?.message ?? error)}`);
  });
}

const waIdOf = (phone: string): string | null => (/^\+201[0125]\d{8}$/.test(phone) ? phone.slice(1) : null);

/**
 * The earlier buyers who may be written to now, first in line first, and how many wait in all. What they wrote in their
 * chats is judged for the first in line only: the last look at everything they ever wrote is the run's.
 */
export async function earlierCandidates(now: Date): Promise<{ waiting: number; first: EarlierCandidate[] }> {
  const [orders, returns, written, optOuts] = await Promise.all([
    readAll<OrderRow>("satoslim_online_orders", "easy_orders_id, order_number, status, units, customer_first_name, customer_phone, ordered_at", "easy_orders_id"),
    readAll<{ order_number: number }>("satoslim_order_returns", "order_number", "order_number"),
    readAll<{ easy_orders_id: string }>("satoslim_reorder_reminders", "easy_orders_id", "easy_orders_id"),
    readAll<{ wa_id: string }>("satoslim_whatsapp_opt_outs", "wa_id", "wa_id"),
  ]);
  const returned = new Set(returns.map((row) => Number(row.order_number)));
  const writtenTo = new Set(written.map((row) => String(row.easy_orders_id)));
  const stopped = new Set(optOuts.map((row) => row.wa_id));

  const byPhone = new Map<string, OrderRow[]>();
  for (const order of orders) if (order.customer_phone) byPhone.set(order.customer_phone, [...(byPhone.get(order.customer_phone) ?? []), order]);

  const waiting = [...byPhone].flatMap(([phone, theirs]) => {
    const last = theirs.reduce((a, b) => (Date.parse(b.ordered_at) > Date.parse(a.ordered_at) ? b : a));
    const waId = waIdOf(phone);
    const facts: EarlierFacts = {
      answers: [],
      boxes: Number(last.units ?? 0),
      cancelledInChat: false,
      optedOut: waId !== null && stopped.has(waId),
      orderedAt: last.ordered_at,
      returned: theirs.some((order) => returned.has(Number(order.order_number))),
      statuses: theirs.map((order) => order.status),
      unreachable: false,
      waId,
      writtenTo: writtenTo.has(String(last.easy_orders_id)),
    };
    return earlierRefusal(facts, now) === null ? [{ facts, last, orderedAt: last.ordered_at, orders: theirs.length, theirs, waId }] : [];
  });
  const shortlist = waiting.sort(earlierFirst).slice(0, SHORTLIST);

  const chats = new Map<string, ChatRow>();
  const ids = shortlist.flatMap((buyer) => buyer.theirs.map((order) => order.easy_orders_id));
  for (let start = 0; start < ids.length; start += CHUNK) {
    const { data, error } = await getSupabaseAdmin().from(CONVERSATIONS).select("easy_orders_id, status, buyer_decision, answers").in("easy_orders_id", ids.slice(start, start + CHUNK));
    if (error) throw new Error(`The earlier Satoslim buyers' chats could not be read: ${error.message}`);
    for (const row of (data ?? []) as ChatRow[]) chats.set(String(row.easy_orders_id), row);
  }
  const first = shortlist.map(({ facts, last, theirs, waId }): EarlierCandidate => {
    const own = theirs.flatMap((order) => chats.get(String(order.easy_orders_id)) ?? []);
    return {
      easyOrdersId: String(last.easy_orders_id),
      facts: { ...facts, answers: own.map((chat) => chat.answers), cancelledInChat: own.some((chat) => chat.buyer_decision === "cancel"), unreachable: own.some((chat) => chat.status === "failed") },
      firstName: last.customer_first_name,
      orderNumber: Number(last.order_number),
      waId,
    };
  });
  return { first, waiting: waiting.length };
}

/**
 * The chat an earlier buyer's answer is kept on: their order is older than the bot, so it has none. 🔴 IT CARRIES NO
 * `template_sent_at`: the figures count a chat with one as an order asked to confirm, and this order never was. A chat that
 * another message of the same buyer made first is left as it is.
 */
export async function openEarlierChat(written: SentReorderReminder, waId: string): Promise<void> {
  const { error } = await getSupabaseAdmin().from(CONVERSATIONS).insert({ answers: {}, created_at: written.sentAt, easy_orders_id: written.easyOrdersId, status: "done", wa_id: waId });
  if (error && error.code !== "23505") throw new Error(`The earlier Satoslim buyer's chat could not be made: ${error.message}`);
}
