import type { EasyOrdersOrder } from "./normalize";

/**
 * Easy Orders' public API: one order by its number, and — since 8 Dec 2026 — the two writes the WhatsApp bot owes the
 * agency: an order's status (confirmed / canceled) and a PRIVATE note on the order (the buyer never sees it).
 *
 * 🔴 THE KEY IS THE UUID IN THE KEY'S "ID" COLUMN (Easy Orders dashboard → Settings → Public API), not the
 * `ek_…` text the dashboard also shows — that one is answered "Api-Key not valid". The key Phoenix uses is the
 * store's "Orders" key. It lives in EASY_ORDERS_API_KEY and is never logged. The writes need the key's
 * `orders:update` permission; until the owner ticks it, Easy Orders answers 401/403 and the writes wait.
 *
 * Easy Orders has NO call that changes an order's items, boxes or total (docs, 8 Dec 2026): an offer picked on
 * WhatsApp reaches the agency as a note, and the agency changes the order.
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

export type EasyOrdersWriteResult =
  | { kind: "done" }
  | { kind: "rate-limited" }
  /** 401 / 403: the key may not update orders yet (its `orders:update` permission is not ticked). */
  | { kind: "no-permission"; status: number; message: string }
  | { kind: "failed"; status: number; message: string };

async function writeOrder(apiKey: string, method: "PATCH" | "POST", path: string, body: Record<string, unknown>): Promise<EasyOrdersWriteResult> {
  let response: Response;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      body: JSON.stringify(body),
      cache: "no-store",
      headers: { Accept: "application/json", "Api-Key": apiKey, "Content-Type": "application/json" },
      method,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    return { kind: "failed", message: error instanceof Error ? error.name : "network error", status: 0 };
  }
  if (response.ok) return { kind: "done" };
  if (response.status === 429) return { kind: "rate-limited" };
  const message = (await response.text().catch(() => "")).replace(/\s+/g, " ").trim().slice(0, 200);
  if (response.status === 401 || response.status === 403) return { kind: "no-permission", message, status: response.status };
  return { kind: "failed", message, status: response.status };
}

/** Sets one order's status on Easy Orders. `orderId` is the order's UUID (`id`), never its short number. */
export function setOrderStatus(apiKey: string, orderId: string, status: "confirmed" | "canceled"): Promise<EasyOrdersWriteResult> {
  return writeOrder(apiKey, "PATCH", `/orders/${encodeURIComponent(orderId)}/status`, { status });
}

/** Adds a PRIVATE note to one order: the agency's team reads it, the buyer never does. */
export function addOrderNote(apiKey: string, input: { orderId: string; storeId: string; note: string }): Promise<EasyOrdersWriteResult> {
  return writeOrder(apiKey, "POST", "/order-notes", { note: input.note, order_id: input.orderId, store_id: input.storeId, type: "private" });
}
