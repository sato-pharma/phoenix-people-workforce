import { cairoMidnightUtcIso } from "@/lib/attendance/timezone";
import { fetchAllRows } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { statusLabel } from "./normalize";
import {
  countsInExportPeriod,
  localPhoneOf,
  replacementNumberOf,
  SATOSLIM_REPLACEMENT_LOOKAHEAD_DAYS,
  type SatoslimOrderExportItem,
  type SatoslimOrderExportRow,
} from "./orders-workbook";
import { correctedAddressText } from "./whatsapp/address-form";
import { easyOrdersSentLabel } from "./whatsapp/easy-orders-plan";
import { offerPickedLabel, whatsAppStateLabel } from "./whatsapp/rules";
import { satoslimWhatsAppStateSince } from "./whatsapp/store";

/**
 * The orders placed in [from, to] (Cairo days), every detail the export carries, newest first, each with its
 * return when the agency's returns sheet named it, and what its buyer told the WhatsApp bot. The dashboard's seats only — the CALLER checks
 * canViewSatoslimDashboard.
 */

type OrderRecord = {
  easy_orders_id: string;
  order_number: number;
  ordered_at: string;
  source_updated_at: string | null;
  status: string;
  governorate: string | null;
  district: string | null;
  units: number;
  products_value: number | string;
  shipping_value: number | string;
  total_value: number | string;
  payment_method: string | null;
  payment_status: string | null;
  traffic_source: string;
  utm_campaign: string | null;
  low_quality: boolean;
  items: unknown;
  customer_name: string | null;
  customer_address: string | null;
  customer_phone: string | null;
  customer_phone_typed: string | null;
  details_copied: boolean;
};

/** Up to this many orders, the returns are read by their order numbers; past it, the returns table is read whole. */
const BY_NUMBER_UP_TO = 3000;

function itemsOf(value: unknown): SatoslimOrderExportItem[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => {
    const record = (item ?? {}) as { name?: unknown; quantity?: unknown; unitPrice?: unknown };
    return {
      name: String(record.name ?? "Unknown product"),
      quantity: Number(record.quantity) || 0,
      unitPrice: Number(record.unitPrice) || 0,
    };
  });
}

/**
 * Phoenix's replacement order number → the time its BUYER ordered, from the chats that made one. Few rows (a chat
 * holds a replacement only when the buyer picked an offer of other boxes), so they are read whole.
 */
async function replacementBuyerTimes(supabase: ReturnType<typeof getSupabaseAdmin>): Promise<Map<number, string>> {
  const chats = await fetchAllRows<{ id: string; easy_orders_id: string; answers: unknown }>(
    () => supabase.from("satoslim_whatsapp_conversations").select("id, easy_orders_id, answers").not("answers->easy_orders->>replacement", "is", null),
    "id",
  );
  const buyerOf = new Map<number, string>();
  for (const chat of chats) {
    const number = replacementNumberOf(chat.answers);
    if (number !== null && !buyerOf.has(number)) buyerOf.set(number, String(chat.easy_orders_id));
  }
  const ids = [...new Set(buyerOf.values())];
  const orderedAt = new Map<string, { order_number: number; ordered_at: string }>();
  for (let index = 0; index < ids.length; index += 300) {
    const { data, error } = await supabase.from("satoslim_online_orders").select("easy_orders_id, order_number, ordered_at").in("easy_orders_id", ids.slice(index, index + 300));
    if (error) throw new Error(`The Satoslim buyers' orders could not be read: ${error.message}`);
    for (const row of (data ?? []) as Array<{ easy_orders_id: string; order_number: number; ordered_at: string }>) orderedAt.set(String(row.easy_orders_id), row);
  }
  const times = new Map<number, string>();
  for (const [number, id] of buyerOf) {
    const buyer = orderedAt.get(id);
    // The buyer's order is never the replacement itself (the summary's own guard).
    if (buyer && buyer.order_number !== number) times.set(number, buyer.ordered_at);
  }
  return times;
}

export async function readSatoslimOrdersForExport(from: string, to: string): Promise<SatoslimOrderExportRow[]> {
  const supabase = getSupabaseAdmin();
  const start = cairoMidnightUtcIso(from, 0, "Africa/Cairo");
  const end = cairoMidnightUtcIso(to, 1, "Africa/Cairo");
  // 🔴 A replacement counts on its buyer's day: read the days after the period too, then keep what counts in it.
  const readEnd = cairoMidnightUtcIso(to, 1 + SATOSLIM_REPLACEMENT_LOOKAHEAD_DAYS, "Africa/Cairo");
  const read = await fetchAllRows<OrderRecord>(
    () =>
      supabase
        .from("satoslim_online_orders")
        .select(
          "easy_orders_id, order_number, ordered_at, source_updated_at, status, governorate, district, units, products_value, shipping_value, total_value, payment_method, payment_status, traffic_source, utm_campaign, low_quality, items, customer_name, customer_address, customer_phone, customer_phone_typed, details_copied",
        )
        .gte("ordered_at", start)
        .lt("ordered_at", readEnd),
    "order_number",
  );
  if (read.length === 0) return [];
  const buyerTimes = await replacementBuyerTimes(supabase);
  const orders = read.filter((order) => countsInExportPeriod(order, buyerTimes, start, end));
  if (orders.length === 0) return [];
  orders.sort((a, b) => b.order_number - a.order_number);

  const returns = new Map<number, { returned_on: string; reason: string | null }>();
  const numbers = orders.map((order) => order.order_number);
  type ReturnRow = { order_number: number; returned_on: string; reason: string | null };
  const keep = (rows: ReturnRow[]) => {
    for (const row of rows) returns.set(row.order_number, { returned_on: row.returned_on, reason: row.reason });
  };
  if (numbers.length > BY_NUMBER_UP_TO) {
    // A long period ("Since the store opened", ~20,000 orders): the returns table is read whole, in pages, instead of
    // one request per 300 order numbers — the export must finish inside the route's 60 seconds.
    const held = new Set(numbers);
    keep((await fetchAllRows<ReturnRow>(() => supabase.from("satoslim_order_returns").select("order_number, returned_on, reason"), "order_number")).filter((row) => held.has(row.order_number)));
  } else {
    for (let index = 0; index < numbers.length; index += 300) {
      const { data, error } = await supabase
        .from("satoslim_order_returns")
        .select("order_number, returned_on, reason")
        .in("order_number", numbers.slice(index, index + 300));
      if (error) throw new Error(`The Satoslim returns could not be read: ${error.message}`);
      keep((data ?? []) as ReturnRow[]);
    }
  }

  // Each order's WhatsApp chat: a chat is claimed within two hours of its order, so the chats since the period began
  // hold every one of its orders' chats.
  const chats = await satoslimWhatsAppStateSince(start);
  const now = new Date();
  // An address corrected on WhatsApp stands beside the typed one. It is kept on the chat, which the sync never rewrites, and
  // shown on Phoenix's replacement of the order too: that is the one that ships.
  const correctedOnReplacement = new Map<number, string>();
  for (const chat of chats.values()) {
    const number = replacementNumberOf(chat.answers);
    const address = correctedAddressText(chat.answers);
    if (number !== null && address) correctedOnReplacement.set(number, address);
  }

  return orders.map((order) => {
    const returned = returns.get(order.order_number);
    const chat = chats.get(String(order.easy_orders_id)) ?? null;
    return {
      orderNumber: order.order_number,
      orderedAt: order.ordered_at,
      status: statusLabel(order.status),
      whatsAppStatus: whatsAppStateLabel(chat),
      offerPicked: offerPickedLabel(chat?.answers),
      sentToEasyOrders: chat ? easyOrdersSentLabel(chat, now) : "",
      buyerName: order.customer_name,
      phone: localPhoneOf(order.customer_phone, order.customer_phone_typed),
      governorate: order.governorate,
      district: order.district,
      address: order.customer_address,
      addressCorrected: correctedAddressText(chat?.answers) || (correctedOnReplacement.get(order.order_number) ?? ""),
      items: itemsOf(order.items),
      units: order.units,
      productsValue: Number(order.products_value) || 0,
      shippingValue: Number(order.shipping_value) || 0,
      totalValue: Number(order.total_value) || 0,
      paymentMethod: order.payment_method,
      paymentStatus: order.payment_status,
      trafficSource: order.traffic_source,
      campaign: order.utm_campaign,
      lowQuality: order.low_quality,
      returnedOn: returned?.returned_on ?? null,
      returnReason: returned?.reason ?? null,
      updatedAt: order.source_updated_at,
      detailsCopied: order.details_copied,
    };
  });
}
