/**
 * SATOSLIM ONLINE ORDERS — turning one Easy Orders order into the row Phoenix keeps.
 *
 * Satoslim is also sold to consumers online, through an agency's store on Easy Orders (app.easy-orders.net).
 * Phoenix reads that store's orders through Easy Orders' public API and keeps one row per order for the
 * Satoslim orders page. Pure functions only: no database, no network, so the tests can load this file.
 *
 * 🔴 THE BUYER'S DETAILS ARE KEPT FOR TWO USES ONLY: the WhatsApp order confirmation (first name, +20 phone) and,
 * since 7 Dec 2026, the orders export on the Satoslim dashboard (full name, delivery address, phone as typed — the
 * owner: "full details address and number and everything related to the order"). The IP and e-mail are never
 * copied. The dashboard's screens and the daily email still never show a name, a phone or an address.
 *
 * 🔴 THE STATUS IS EASY ORDERS' OWN, AND IT IS MOSTLY "pending" FOR EVER. The agency confirms and ships outside
 * Easy Orders, so (sampled 6 Dec 2026) about 93% of orders never leave "pending". The page shows the status as
 * Easy Orders holds it and never presents it as delivered or returned counts.
 *
 * Satoslim is a Head Office product: these orders are their own channel and never enter Monthly Closing.
 */

import { westernDigits } from "@/lib/phone/digits";
import { egyptianMobile } from "@/lib/phone/egypt-phone";

export type EasyOrdersCartItem = {
  price?: number | null;
  quantity?: number | null;
  /** The store's product id — a replacement order names it (whatsapp/easy-orders-writes.ts). Never copied into Phoenix. */
  product_id?: string | null;
  variant_id?: string | null;
  product?: { name?: string | null; sku?: string | null } | null;
};

export type EasyOrdersOrder = {
  id: string;
  short_id: number;
  /** The store the order belongs to — the note call needs it. Never copied into Phoenix's row. */
  store_id?: string | null;
  created_at: string;
  updated_at?: string | null;
  status?: string | null;
  cost?: number | null;
  shipping_cost?: number | null;
  total_cost?: number | null;
  government?: string | null;
  full_name?: string | null;
  phone?: string | null;
  phone_alt?: string | null;
  address?: string | null;
  /** The buyer's own note at checkout; a replacement order carries it over. */
  note?: string | null;
  payment_method?: string | null;
  payment_status?: string | null;
  utm_source?: string | null;
  utm_campaign?: string | null;
  is_low_quality?: boolean | null;
  ip_country?: string | null;
  metadata?: { tracking?: { referrer?: string | null } | null } | null;
  cart_items?: EasyOrdersCartItem[] | null;
};

export type SatoslimOrderItem = { name: string; quantity: number; unitPrice: number };

export type SatoslimOrderRow = {
  easy_orders_id: string;
  order_number: number;
  ordered_at: string;
  source_updated_at: string | null;
  status: string;
  governorate: string | null;
  district: string | null;
  units: number;
  products_value: number;
  shipping_value: number;
  total_value: number;
  payment_method: string | null;
  payment_status: string | null;
  traffic_source: TrafficSource;
  utm_campaign: string | null;
  low_quality: boolean;
  items: SatoslimOrderItem[];
  customer_first_name: string | null;
  customer_phone: string | null;
  customer_name: string | null;
  customer_address: string | null;
  customer_phone_typed: string | null;
  /** Always true for a row built here: the name, address and typed phone were read with the order. */
  details_copied: true;
};

export type TrafficSource = "Facebook" | "Instagram" | "TikTok" | "Google" | "WhatsApp" | "Direct" | "Other";

const SOURCE_PATTERNS: ReadonlyArray<readonly [TrafficSource, RegExp]> = [
  ["Instagram", /(^|[^a-z])(ig|instagram)/i],
  ["Facebook", /(^|[^a-z])(fb|facebook)/i],
  ["TikTok", /tiktok/i],
  ["Google", /google|gclid/i],
  ["WhatsApp", /whatsapp|wa\.me/i],
];

/** Where the order came from: the ad's utm_source first, then the page that referred the buyer. */
export function trafficSourceOf(utmSource: string | null | undefined, referrer: string | null | undefined): TrafficSource {
  for (const raw of [utmSource, referrer]) {
    const value = (raw ?? "").trim();
    if (!value) continue;
    for (const [source, pattern] of SOURCE_PATTERNS) if (pattern.test(value)) return source;
    return "Other";
  }
  return "Direct";
}

/**
 * One spelling per place name. The store's shipping list spelled Ismailia without the hamza until 8 Dec 2026, and
 * orders placed before then still carry it, so the same governorate showed twice. A re-read of an old order must
 * not bring the old spelling back.
 */
// One place, one spelling (Ismailia 8 Dec 2026; Giza written with ه instead of ة, 10 Dec 2026, seen once the emails listed
// every governorate). A spelling that is only the end of a longer word is left alone.
const SAME_PLACE: ReadonlyArray<[RegExp, string]> = [
  [/الاسماعيلية/g, "الإسماعيلية"],
  [/الجيزه(?![\u0600-\u06FF])/g, "الجيزة"],
];
const oneSpelling = (text: string) => SAME_PLACE.reduce((out, [from, to]) => out.replace(from, to), text);

/**
 * 🔴 A WHOLE GOVERNORATE NAME WRITTEN ANOTHER WAY → the store's own spelling (19 Dec 2026 audit: 1,187 orders of
 * September 2025 carry English names, and 300 more a second Arabic spelling, so "Since the store opened" split Cairo,
 * Alexandria and others into two or three lines). Matched on the WHOLE name only; an address typed into the field
 * is left as the buyer wrote it. supabase/migrations/20261219…_satoslim_one_spelling_per_governorate.sql rewrote the
 * rows already held; a new spelling goes here AND in a migration like it.
 */
export const SATOSLIM_GOVERNORATE_SPELLINGS: Readonly<Record<string, string>> = {
  Alexandria: "الإسكندرية",
  Aswan: "أسوان",
  Assuit: "أسيوط",
  "Bani Suif": "بني سويف",
  Behira: "البحيرة",
  Cairo: "القاهرة",
  Dakahlia: "الدقهلية",
  Damietta: "دمياط",
  "El Kalioubia": "القليوبية",
  Fayoum: "الفيوم",
  Gharbia: "الغربية",
  Giza: "الجيزة",
  Ismailia: "الإسماعيلية",
  "Kafr Alsheikh": "كفر الشيخ",
  Luxor: "الأقصر",
  Matrouh: "مطروح",
  Menya: "المنيا",
  Monufia: "المنوفية",
  "New Valley": "الوادي الجديد",
  "North Sinai": "شمال سيناء",
  "Port Said": "بورسعيد",
  Qena: "قنا",
  "Red Sea": "البحر الأحمر",
  Sharqia: "الشرقية",
  Sohag: "سوهاج",
  "South Sinai": "جنوب سيناء",
  Suez: "السويس",
  "اسكندريه": "الإسكندرية",
  "اسوان": "أسوان",
  "اسيوط": "أسيوط",
  "الاسكندرية": "الإسكندرية",
  "الاسكندريه": "الإسكندرية",
  "الاسمعيلية": "الإسماعيلية",
  "الدقهليه": "الدقهلية",
  "الشرقيه": "الشرقية",
  "القاهره": "القاهرة",
};

const storeSpelling = (name: string | null): string | null => (name ? (SATOSLIM_GOVERNORATE_SPELLINGS[name] ?? name) : name);

/** "الجيزة (العمرانية)" → governorate "الجيزة", district "العمرانية". A plain name has no district. */
export function splitGovernorate(value: string | null | undefined): { governorate: string | null; district: string | null } {
  const text = oneSpelling((value ?? "").trim());
  if (!text) return { governorate: null, district: null };
  const match = /^(.*?)\s*\((.*)\)\s*$/.exec(text);
  if (!match) return { governorate: storeSpelling(text), district: null };
  return { governorate: storeSpelling(match[1].trim() || null), district: match[2].trim() || null };
}

/** The first word of the name the buyer typed, for a greeting; nothing else of the name is kept. */
export function firstNameOf(fullName: string | null | undefined): string | null {
  const first = (fullName ?? "").trim().split(/\s+/)[0] ?? "";
  return first ? first.slice(0, 40) : null;
}

// The one copy of the digit fold now lives in src/lib/phone/digits.ts; re-exported so the Satoslim callers keep their import.
export { westernDigits };

/**
 * A phone as Easy Orders' API takes it, or null when it would be refused (10 Dec 2026: a buyer's second phone typed
 * in Arabic digits, ٠١٢٢…, which Easy Orders' own checkout kept as typed, had its API refuse the replacement order
 * six times — "phone_alt must contain 7 to 15 digits, optionally prefixed by + and separated by spaces, dashes,
 * dots or parentheses"). Digits become 0–9; what is left must be exactly that rule.
 */
export function easyOrdersPhone(value: string | null | undefined): string | null {
  const western = westernDigits(value).trim();
  if (!/^\+?[0-9\s\-.()]+$/.test(western)) return null;
  const digits = western.replace(/\D/g, "").length;
  return digits >= 7 && digits <= 15 ? western : null;
}

/**
 * An Egyptian mobile number in international form (+201XXXXXXXXX), or null when the text is not one.
 * Buyers type 01…, 201…, +20 1…, 0020 1… and Arabic-Indic digits; anything else is not messaged.
 */
export function egyptianMobileE164(phone: string | null | undefined): string | null {
  // Read by the world phone plan (libphonenumber), so a new Egyptian mobile range is learned by updating the library.
  return egyptianMobile(phone);
}

/** Free text the buyer typed: trimmed, inner runs of spaces and line breaks folded to one space, capped. */
function cleanText(value: string | null | undefined, max: number): string | null {
  const text = (value ?? "").replace(/\s+/g, " ").trim();
  return text ? text.slice(0, max) : null;
}

const money = (value: number | null | undefined) => (Number.isFinite(Number(value)) ? Number(value) : 0);

/**
 * Units of Satoslim in the order. Only lines whose product is Satoslim count: units of different products are
 * never added together.
 */
export function satoslimUnits(items: readonly EasyOrdersCartItem[] | null | undefined): number {
  let units = 0;
  for (const item of items ?? []) {
    if (!/sato\s*slim/i.test(item.product?.name ?? "")) continue;
    units += Math.max(0, Math.trunc(money(item.quantity)));
  }
  return units;
}

export function normalizeEasyOrder(order: EasyOrdersOrder): SatoslimOrderRow {
  const { governorate, district } = splitGovernorate(order.government);
  return {
    easy_orders_id: order.id,
    order_number: order.short_id,
    ordered_at: order.created_at,
    source_updated_at: order.updated_at ?? null,
    status: (order.status ?? "").trim() || "unknown",
    governorate,
    district,
    units: satoslimUnits(order.cart_items),
    products_value: money(order.cost),
    shipping_value: money(order.shipping_cost),
    total_value: money(order.total_cost),
    payment_method: order.payment_method ?? null,
    payment_status: order.payment_status ?? null,
    traffic_source: trafficSourceOf(order.utm_source, order.metadata?.tracking?.referrer),
    utm_campaign: order.utm_campaign?.trim() || null,
    low_quality: order.is_low_quality === true,
    customer_first_name: firstNameOf(order.full_name),
    customer_phone: egyptianMobileE164(order.phone),
    customer_name: cleanText(order.full_name, 160),
    customer_address: cleanText(order.address, 600),
    customer_phone_typed: cleanText(order.phone, 40),
    details_copied: true,
    items: (order.cart_items ?? []).map((item) => ({
      name: (item.product?.name ?? "").trim() || "Unknown product",
      quantity: Math.max(0, Math.trunc(money(item.quantity))),
      unitPrice: money(item.price),
    })),
  };
}

/** Easy Orders' status words, in the order an order moves through them, with the label the page shows. */
export const EASY_ORDERS_STATUS_LABELS: Readonly<Record<string, string>> = {
  pending: "Pending",
  confirmed: "Confirmed",
  pending_payment: "Awaiting payment",
  paid: "Paid",
  paid_failed: "Payment failed",
  processing: "Processing",
  waiting_for_pickup: "Waiting for pickup",
  in_delivery: "In delivery",
  delivered: "Delivered",
  canceled: "Cancelled",
  returning_from_delivery: "Returning",
  request_refund: "Refund requested",
  refund_in_progress: "Refund in progress",
  refunded: "Refunded",
};

export function statusLabel(status: string): string {
  return EASY_ORDERS_STATUS_LABELS[status] ?? status.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}
