import type { EasyOrdersOrder } from "./normalize";

/**
 * Easy Orders' public API, read-only: one order by its number.
 *
 * 🔴 THE KEY IS THE UUID IN THE KEY'S "ID" COLUMN (Easy Orders dashboard → Settings → Public API), not the
 * `ek_…` text the dashboard also shows — that one is answered "Api-Key not valid". The key Phoenix uses is the
 * store's "Orders" key, which may only read orders. It lives in EASY_ORDERS_API_KEY and is never logged.
 *
 * Rate limit: 40 requests a minute (docs, 6 Dec 2026); a 429 ends the run and the next minute carries on.
 */

const BASE_URL = "https://api.easy-orders.net/api/v1/external-apps";
const TIMEOUT_MS = 15_000;

export type FetchOrderResult =
  | { kind: "found"; order: EasyOrdersOrder }
  | { kind: "missing" }
  | { kind: "rate-limited" }
  | { kind: "failed"; status: number; message: string };

export function easyOrdersApiKey(): string | null {
  const key = process.env.EASY_ORDERS_API_KEY?.trim();
  return key ? key : null;
}

export async function fetchOrderByNumber(apiKey: string, orderNumber: number): Promise<FetchOrderResult> {
  let response: Response;
  try {
    response = await fetch(`${BASE_URL}/orders/short/${orderNumber}`, {
      headers: { "Api-Key": apiKey, Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    return { kind: "failed", status: 0, message: error instanceof Error ? error.name : "network error" };
  }
  if (response.status === 404) return { kind: "missing" };
  if (response.status === 429) return { kind: "rate-limited" };
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    // Easy Orders answers a missing order with 400 "record not found". 🔴 ONLY that is a missing order: the
    // backfill moves its floor past a missing number for good, so any other failure that merely says "not found"
    // (an outage's "route not found") must stay a failure and be read again.
    if (response.status === 400 && /record\s+not\s+found/i.test(body)) return { kind: "missing" };
    return { kind: "failed", status: response.status, message: body.slice(0, 200) };
  }
  const order = (await response.json()) as EasyOrdersOrder;
  if (!order || typeof order.id !== "string" || typeof order.short_id !== "number") {
    return { kind: "failed", status: response.status, message: "unexpected response shape" };
  }
  return { kind: "found", order };
}
