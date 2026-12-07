import { cairoMidnightUtcIso } from "@/lib/attendance/timezone";
import { fetchAllRows } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { statusLabel } from "./normalize";
import { localPhoneOf, type SatoslimOrderExportItem, type SatoslimOrderExportRow } from "./orders-workbook";

/**
 * The orders placed in [from, to] (Cairo days), every detail the export carries, newest first, each with its
 * return when the agency's returns sheet named it. The dashboard's seats only — the CALLER checks
 * canViewSatoslimDashboard.
 */

type OrderRecord = {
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

export async function readSatoslimOrdersForExport(from: string, to: string): Promise<SatoslimOrderExportRow[]> {
  const supabase = getSupabaseAdmin();
  const start = cairoMidnightUtcIso(from, 0, "Africa/Cairo");
  const end = cairoMidnightUtcIso(to, 1, "Africa/Cairo");
  const orders = await fetchAllRows<OrderRecord>(
    () =>
      supabase
        .from("satoslim_online_orders")
        .select(
          "order_number, ordered_at, source_updated_at, status, governorate, district, units, products_value, shipping_value, total_value, payment_method, payment_status, traffic_source, utm_campaign, low_quality, items, customer_name, customer_address, customer_phone, customer_phone_typed, details_copied",
        )
        .gte("ordered_at", start)
        .lt("ordered_at", end),
    "order_number",
  );
  if (orders.length === 0) return [];
  orders.sort((a, b) => b.order_number - a.order_number);

  const returns = new Map<number, { returned_on: string; reason: string | null }>();
  const numbers = orders.map((order) => order.order_number);
  for (let index = 0; index < numbers.length; index += 300) {
    const { data, error } = await supabase
      .from("satoslim_order_returns")
      .select("order_number, returned_on, reason")
      .in("order_number", numbers.slice(index, index + 300));
    if (error) throw new Error(`The Satoslim returns could not be read: ${error.message}`);
    for (const row of (data ?? []) as Array<{ order_number: number; returned_on: string; reason: string | null }>) {
      returns.set(row.order_number, { returned_on: row.returned_on, reason: row.reason });
    }
  }

  return orders.map((order) => {
    const returned = returns.get(order.order_number);
    return {
      orderNumber: order.order_number,
      orderedAt: order.ordered_at,
      status: statusLabel(order.status),
      buyerName: order.customer_name,
      phone: localPhoneOf(order.customer_phone, order.customer_phone_typed),
      governorate: order.governorate,
      district: order.district,
      address: order.customer_address,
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
