import { isProductionRuntime } from "@/config/system-settings";
import { logError, logWarning } from "@/lib/observability/log";

import { addOrderNote, easyOrdersApiKey, fetchOrderByNumber, setOrderStatus, type EasyOrdersWriteResult, type FetchOrderResult } from "../easy-orders-client";
import {
  EASY_ORDERS_CHATS_PER_RUN,
  EASY_ORDERS_MAX_TRIES,
  EASY_ORDERS_WRITE_CALLS_PER_RUN,
  pendingEasyOrdersWrites,
  readEasyOrdersRecord,
  statusAlreadySet,
  statusWriteAllowed,
  type SatoslimEasyOrdersRecord,
} from "./easy-orders-plan";
import {
  loadSatoslimConversation,
  loadSatoslimSettings,
  satoslimChatsForEasyOrders,
  saveSatoslimTurn,
  setSatoslimOrderStatus,
  type SatoslimChatForEasyOrders,
  type SatoslimConversationRow,
} from "./store";

/**
 * Writes what the WhatsApp buyers said to the agency's Easy Orders store — the status and the private notes that
 * easy-orders-plan.ts works out — inside the two-minute orders sync, BEFORE its reads.
 *
 *   - At most EASY_ORDERS_CHATS_PER_RUN chats and EASY_ORDERS_WRITE_CALLS_PER_RUN Easy Orders calls a run; the route
 *     hands the sync what is left, so reads plus writes stay inside the run's budget (40 a minute is Easy Orders' cap).
 *   - Each chat starts with a FRESH read of its order, so a status the agency set since the last sync is never
 *     overwritten, and a status is never moved backwards.
 *   - A 401/403 means the key may not update orders yet (the owner ticks `orders:update` on it): the run stops, the
 *     chat reads "Waiting for the Easy Orders key", and the next run tries again — it never counts as a refusal.
 *   - Any other refusal is kept with Easy Orders' own words and tried again, at most EASY_ORDERS_MAX_TRIES runs.
 *   - A 429 ends the run where it stands; what was written is recorded.
 *
 * Gated like the bot itself: production only, the bot's main switch on, and a key. Never throws past the route's
 * catch; the key is never logged.
 */

export type SatoslimEasyOrdersWritesResult =
  | { ran: false; reason: "no-key" | "switched-off" | "not-production" }
  | {
      ran: true;
      /** Easy Orders calls spent (reads and writes) — the sync gets the rest of the run's budget. */
      calls: number;
      chats: number;
      written: number;
      stoppedBy: "done" | "budget" | "rate-limited" | "no-permission" | "time";
    };

export type SatoslimEasyOrdersDeps = {
  apiKey: () => string | null;
  production: () => boolean;
  enabled: () => Promise<boolean>;
  chats: (now: Date) => Promise<SatoslimChatForEasyOrders[]>;
  fetchOrder: (apiKey: string, orderNumber: number) => Promise<FetchOrderResult>;
  setStatus: (apiKey: string, orderId: string, status: "confirmed" | "canceled") => Promise<EasyOrdersWriteResult>;
  addNote: (apiKey: string, input: { orderId: string; storeId: string; note: string }) => Promise<EasyOrdersWriteResult>;
  /** Saves the record on the chat; false when the chat could not be saved. */
  saveRecord: (chat: SatoslimConversationRow, record: SatoslimEasyOrdersRecord) => Promise<boolean>;
  setLocalStatus: (easyOrdersId: string, status: string) => Promise<void>;
  clock: () => number;
};

/** No new Easy Orders call is started after this long: the route's whole run has 60 seconds. */
const WRITE_TIME_MS = 15_000;
const SAVE_ATTEMPTS = 3;

/**
 * 🔴 THE RECORD IS SAVED ONLY WHERE THE CHAT HAS NOT MOVED: a buyer's message saved meanwhile keeps its answers, and
 * the record is laid on top of them. The keys done are joined with whatever an earlier save already held.
 */
async function saveRecord(chat: SatoslimConversationRow, record: SatoslimEasyOrdersRecord): Promise<boolean> {
  let row: SatoslimConversationRow | null = chat;
  for (let attempt = 1; attempt <= SAVE_ATTEMPTS && row; attempt += 1) {
    const held = readEasyOrdersRecord(row.answers);
    const merged: SatoslimEasyOrdersRecord = {
      ...record,
      done: [...new Set([...held.done, ...record.done])],
      gave_up: [...new Set([...held.gave_up, ...record.gave_up])],
    };
    if (await saveSatoslimTurn(row.id, row.last_inbound_at, { answers: { ...(row.answers ?? {}), easy_orders: merged } })) return true;
    row = await loadSatoslimConversation(row.id);
  }
  return false;
}

const DEFAULT_DEPS: SatoslimEasyOrdersDeps = {
  addNote: addOrderNote,
  apiKey: easyOrdersApiKey,
  chats: satoslimChatsForEasyOrders,
  clock: () => Date.now(),
  enabled: async () => (await loadSatoslimSettings()).enabled,
  fetchOrder: fetchOrderByNumber,
  production: isProductionRuntime,
  saveRecord,
  setLocalStatus: setSatoslimOrderStatus,
  setStatus: setOrderStatus,
};

const refusalWords = (result: { status: number; message: string }): string =>
  `Easy Orders answered ${result.status || "no answer"}${result.message ? `: ${result.message}` : ""}`.slice(0, 240);

export async function writeSatoslimChatsToEasyOrders(now = new Date(), deps: SatoslimEasyOrdersDeps = DEFAULT_DEPS): Promise<SatoslimEasyOrdersWritesResult> {
  if (!deps.production()) return { ran: false, reason: "not-production" };
  const apiKey = deps.apiKey();
  if (!apiKey) return { ran: false, reason: "no-key" };
  if (!(await deps.enabled())) return { ran: false, reason: "switched-off" };

  const started = deps.clock();
  let calls = 0;
  let chatsWritten = 0;
  let written = 0;
  let stoppedBy: "done" | "budget" | "rate-limited" | "no-permission" | "time" = "done";
  const at = now.toISOString();

  for (const chat of await deps.chats(now)) {
    const pending = pendingEasyOrdersWrites(chat);
    if (pending.length === 0 || chat.order_number === null) continue;
    if (chatsWritten >= EASY_ORDERS_CHATS_PER_RUN || calls + 1 + pending.length > EASY_ORDERS_WRITE_CALLS_PER_RUN) {
      stoppedBy = "budget";
      break;
    }
    if (deps.clock() - started > WRITE_TIME_MS) {
      stoppedBy = "time";
      break;
    }
    chatsWritten += 1;

    const before = readEasyOrdersRecord(chat.answers);
    const record: SatoslimEasyOrdersRecord = { ...before, at, done: [...before.done], gave_up: [...before.gave_up] };
    calls += 1;
    const fresh = await deps.fetchOrder(apiKey, chat.order_number);
    if (fresh.kind === "rate-limited") {
      stoppedBy = "rate-limited";
      break;
    }

    let failure: string | null = null;
    let noPermission: string | null = null;
    let rateLimited = false;
    let wroteAny = false;
    let finalStatus: string | null = null;

    if (fresh.kind === "missing") {
      // Deleted on the store: nothing will ever take these writes.
      record.gave_up = [...new Set([...record.gave_up, ...pending.map((write) => write.key)])];
      record.state = "refused";
      record.last_error = "The order is no longer on Easy Orders.";
      await deps.saveRecord(chat, record);
      continue;
    }
    if (fresh.kind === "failed") {
      failure = refusalWords(fresh);
    } else {
      const order = fresh.order;
      let status = (order.status ?? "").trim().toLowerCase();
      finalStatus = status || null;
      for (const write of pending) {
        if (write.kind === "status") {
          // Already so, or the agency has moved the order on: settled with nothing to write. Never backwards.
          if (statusAlreadySet(write.status, status) || !statusWriteAllowed(write.status, status)) {
            record.done.push(write.key);
            continue;
          }
          calls += 1;
          const result = await deps.setStatus(apiKey, order.id, write.status);
          if (result.kind === "done") {
            record.done.push(write.key);
            status = write.status;
            finalStatus = write.status;
            wroteAny = true;
            written += 1;
            continue;
          }
          if (result.kind === "rate-limited") rateLimited = true;
          else if (result.kind === "no-permission") noPermission = refusalWords(result);
          else failure = refusalWords(result);
          break;
        }
        const storeId = typeof order.store_id === "string" ? order.store_id.trim() : "";
        if (!storeId) {
          failure = "Easy Orders gave no store for this order, so a note cannot be added.";
          break;
        }
        calls += 1;
        const result = await deps.addNote(apiKey, { note: write.note, orderId: order.id, storeId });
        if (result.kind === "done") {
          record.done.push(write.key);
          wroteAny = true;
          written += 1;
          continue;
        }
        if (result.kind === "rate-limited") rateLimited = true;
        else if (result.kind === "no-permission") noPermission = refusalWords(result);
        else failure = refusalWords(result);
        break;
      }
    }

    if (wroteAny) record.tries = 0;
    const left = pending.filter((write) => !record.done.includes(write.key));
    if (left.length === 0) {
      record.state = "sent";
      record.last_error = null;
    } else if (noPermission) {
      if (before.state !== "no_permission") logWarning("Easy Orders refused Phoenix's write: the key may not update orders yet", { context: { refusal: noPermission }, labels: { event: "satoslim_easy_orders_no_permission" } });
      record.state = "no_permission";
      record.last_error = noPermission;
    } else if (failure) {
      record.tries += 1;
      record.last_error = failure;
      if (record.tries >= EASY_ORDERS_MAX_TRIES) {
        record.gave_up = [...new Set([...record.gave_up, ...left.map((write) => write.key)])];
        record.state = "refused";
        logError("Easy Orders kept refusing a Satoslim chat's writes; they were given up", { context: { orderNumber: chat.order_number, refusal: failure }, labels: { event: "satoslim_easy_orders_gave_up" } });
      } else {
        record.state = "waiting";
      }
    } else {
      record.state = "waiting";
    }

    const saved = await deps.saveRecord(chat, record);
    if (!saved) logWarning("A Satoslim chat's Easy Orders record could not be saved; its next run may repeat a note", { context: { orderNumber: chat.order_number }, labels: { event: "satoslim_easy_orders_record_unsaved" } });
    if (finalStatus && finalStatus !== (chat.order_status ?? "").trim().toLowerCase()) {
      await deps.setLocalStatus(chat.easy_orders_id, finalStatus).catch((error: unknown) => {
        logError("Phoenix's copy of a Satoslim order's status could not be saved", { error, labels: { event: "satoslim_easy_orders_local_status_failed" } });
      });
    }

    if (rateLimited) {
      stoppedBy = "rate-limited";
      break;
    }
    if (noPermission) {
      stoppedBy = "no-permission";
      break;
    }
  }

  return { calls, chats: chatsWritten, ran: true, stoppedBy, written };
}
