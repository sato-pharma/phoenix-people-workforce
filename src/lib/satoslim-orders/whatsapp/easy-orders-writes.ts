import { isProductionRuntime } from "@/config/system-settings";
import { logError, logInfo, logWarning } from "@/lib/observability/log";

import {
  addOrderNote,
  createOrder,
  easyOrdersApiKey,
  fetchOrderByNumber,
  setOrderStatus,
  type CreateOrderResult,
  type EasyOrdersWriteResult,
  type FetchOrderResult,
  type NewEasyOrder,
} from "../easy-orders-client";
import { egyptianMobileE164, type EasyOrdersOrder } from "../normalize";
import { correctedAddressText } from "./address-form";
import {
  EASY_ORDERS_CHATS_PER_RUN,
  EASY_ORDERS_CREATE_RETRY_MS,
  EASY_ORDERS_LOST_CREATE_MS,
  EASY_ORDERS_MAX_TRIES,
  EASY_ORDERS_NOTES,
  EASY_ORDERS_REPLACE_CALLS,
  EASY_ORDERS_WRITE_CALLS_PER_RUN,
  easyOrdersQueue,
  lostCreateSince,
  orderBoxes,
  pendingEasyOrdersWrites,
  readEasyOrdersRecord,
  replacementBlocker,
  replacementFinished,
  replacementOrderBody,
  statusAlreadySet,
  statusWriteAllowed,
  type EasyOrdersWrite,
  type SatoslimEasyOrdersRecord,
  type SatoslimReplacement,
} from "./easy-orders-plan";
import {
  loadSatoslimConversation,
  loadSatoslimSettings,
  satoslimChatsForEasyOrders,
  satoslimOrderPlacedSince,
  saveSatoslimTurn,
  setSatoslimOrderStatus,
  type SatoslimChatForEasyOrders,
  type SatoslimConversationRow,
} from "./store";

/**
 * Writes what the WhatsApp buyers said to the agency's Easy Orders store — the status, the private notes and the
 * replacement order that easy-orders-plan.ts works out — inside the two-minute orders sync, BEFORE its reads.
 *
 *   - At most EASY_ORDERS_CHATS_PER_RUN chats and EASY_ORDERS_WRITE_CALLS_PER_RUN Easy Orders calls a run; the route
 *     hands the sync what is left, so reads plus writes stay inside the run's budget (40 a minute is Easy Orders' cap).
 *   - Each chat starts with a FRESH read of its live order (the buyer's own, or Phoenix's replacement of it), so a
 *     status the agency set since the last sync is never overwritten, and a status is never moved backwards.
 *   - 🔴 THE REPLACEMENT (owner, 8 Dec 2026: the buyer picked 3 boxes on WhatsApp and Easy Orders still read one):
 *     create the new order → cancel the old one → note the old one with the new number → confirm the new one when the
 *     buyer confirmed. The old order is cancelled BEFORE the new one is confirmed, so two confirmed orders never stand
 *     side by side; if the agency moved the old order on meanwhile, the new one is cancelled instead.
 *   - 🔴 A CREATE IS NEVER SENT TWICE BLIND. The attempt is saved before the call; a create whose answer was lost is
 *     looked for in Phoenix's own copy of the store (same buyer, same boxes, placed since) for
 *     EASY_ORDERS_LOST_CREATE_MS, and only then sent again. A failed save sends no create at all.
 *   - A 401/403 on a status or note means the key may not update orders yet: the run stops, the chat reads "Waiting
 *     for the Easy Orders key", and the next run tries again — it never counts as a refusal. A 401/403 on a create
 *     (`orders:create` not ticked) waits EASY_ORDERS_CREATE_RETRY_MS for that chat alone; its notes still go.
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
  createOrder: (apiKey: string, body: NewEasyOrder) => Promise<CreateOrderResult>;
  /** Phoenix's own copy of a new order of this buyer with these boxes, placed since — a create whose answer was lost. */
  findPlacedOrder: (input: { phone: string; since: string; units: number; afterOrderNumber: number }) => Promise<{ id: string; orderNumber: number } | null>;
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
  createOrder,
  enabled: async () => (await loadSatoslimSettings()).enabled,
  fetchOrder: fetchOrderByNumber,
  findPlacedOrder: satoslimOrderPlacedSince,
  production: isProductionRuntime,
  saveRecord,
  setLocalStatus: setSatoslimOrderStatus,
  setStatus: setOrderStatus,
};

const refusalWords = (result: { status: number; message: string }): string =>
  `Easy Orders answered ${result.status || "no answer"}${result.message ? `: ${result.message}` : ""}`.slice(0, 240);

/** The order the writes land on: the buyer's own, or the replacement Phoenix made of it. */
type Live = { id: string; number: number; status: string; storeId: string };

/** What one step of a chat came to; the chat loop turns it into the record's state. */
type Trouble = { kind: "failure" | "no-permission" | "create-no-permission" | "waiting"; words: string } | { kind: "rate-limited" };

const lower = (value: string | null | undefined): string => (value ?? "").trim().toLowerCase();
const SEVERITY: Record<Trouble["kind"], number> = { "create-no-permission": 2, failure: 3, "no-permission": 4, "rate-limited": 5, waiting: 1 };
/** The graver of two troubles: the record's state follows it. */
const worst = (first: Trouble | null, second: Trouble | null): Trouble | null => (!first ? second : !second ? first : SEVERITY[first.kind] >= SEVERITY[second.kind] ? first : second);
const weight = (write: EasyOrdersWrite): number => (write.kind === "replace" ? EASY_ORDERS_REPLACE_CALLS : 1);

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
  /** Set once a create is refused for the key's permission: no other chat tries one this run. */
  let createRefusedThisRun = false;
  const at = now.toISOString();

  for (const chat of easyOrdersQueue(await deps.chats(now))) {
    const before = readEasyOrdersRecord(chat.answers);
    const unfinished = before.replacement && !replacementFinished(before.replacement, chat.buyer_decision) ? before.replacement : null;
    const createWaiting = Boolean(before.create_waiting_at && now.getTime() - Date.parse(before.create_waiting_at) < EASY_ORDERS_CREATE_RETRY_MS);
    // A replacement that still needs a create waits while the key may not create; one already made always finishes.
    const pending = pendingEasyOrdersWrites(chat).filter((write) => write.kind !== "replace" || unfinished || before.replacing || !(createWaiting || createRefusedThisRun));
    if (pending.length === 0 || chat.order_number === null) continue;
    const cost = 1 + pending.reduce((sum, write) => sum + weight(write), 0);
    if (chatsWritten >= EASY_ORDERS_CHATS_PER_RUN || calls + cost > EASY_ORDERS_WRITE_CALLS_PER_RUN) {
      stoppedBy = "budget";
      break;
    }
    if (deps.clock() - started > WRITE_TIME_MS) {
      stoppedBy = "time";
      break;
    }

    const record: SatoslimEasyOrdersRecord = {
      ...before,
      at,
      done: [...before.done],
      gave_up: [...before.gave_up],
      replacement: before.replacement ? { ...before.replacement } : null,
      replacing: before.replacing ? { ...before.replacing } : null,
    };
    const phone = chat.wa_id ? `+${chat.wa_id}` : null;
    const localStatus = new Map<string, string>();

    // The live order: Phoenix's replacement once it stands, else the buyer's own.
    const standing = record.replacement && !record.replacement.undone ? record.replacement : null;
    let liveNumber = chat.order_number;
    if (standing) {
      if (standing.order_number === null) {
        // Easy Orders' answer carried no number: the sync's copy of the new order gives it.
        const madeWith = standing.phone ?? phone;
        const found = madeWith ? await deps.findPlacedOrder({ afterOrderNumber: standing.replaces_number, phone: madeWith, since: lostCreateSince(standing.at), units: standing.boxes }).catch(() => null) : null;
        if (!found || found.id !== standing.order_id) continue;
        standing.order_number = found.orderNumber;
      }
      liveNumber = standing.order_number;
    }
    chatsWritten += 1;

    calls += 1;
    const fresh = await deps.fetchOrder(apiKey, liveNumber);
    if (fresh.kind === "rate-limited") {
      stoppedBy = "rate-limited";
      break;
    }
    if (fresh.kind === "missing") {
      // Deleted on the store: nothing will ever take these writes.
      record.gave_up = [...new Set([...record.gave_up, ...pending.map((write) => write.key)])];
      record.state = "refused";
      record.last_error = "The order is no longer on Easy Orders.";
      await deps.saveRecord(chat, record);
      continue;
    }

    let trouble: Trouble | null = null;
    /** Read through a function: TypeScript does not see the inner steps set it. */
    const troubleNow = (): Trouble | null => trouble;
    let replaceTrouble: Trouble | null = null;
    let wroteAny = false;
    const wrote = () => {
      wroteAny = true;
      written += 1;
    };

    if (fresh.kind === "failed") {
      trouble = { kind: "failure", words: refusalWords(fresh) };
    } else {
      const order = fresh.order;
      const storeId = typeof order.store_id === "string" ? order.store_id.trim() : "";
      const live: Live = { id: order.id, number: order.short_id, status: lower(order.status), storeId };
      localStatus.set(order.id, live.status);

      /** A status write on any order; true when it went through. */
      const writeStatus = async (orderId: string, status: "confirmed" | "canceled"): Promise<boolean> => {
        calls += 1;
        const result = await deps.setStatus(apiKey, orderId, status);
        if (result.kind === "done") {
          localStatus.set(orderId, status);
          wrote();
          return true;
        }
        trouble = result.kind === "rate-limited" ? { kind: "rate-limited" } : { kind: result.kind === "no-permission" ? "no-permission" : "failure", words: refusalWords(result) };
        return false;
      };
      /** A private note on any order of the store; true when it went through. */
      const writeNote = async (orderId: string, note: string): Promise<boolean> => {
        if (!live.storeId) {
          trouble = { kind: "failure", words: "Easy Orders gave no store for this order, so a note cannot be added." };
          return false;
        }
        calls += 1;
        const result = await deps.addNote(apiKey, { note, orderId, storeId: live.storeId });
        if (result.kind === "done") {
          wrote();
          return true;
        }
        trouble = result.kind === "rate-limited" ? { kind: "rate-limited" } : { kind: result.kind === "no-permission" ? "no-permission" : "failure", words: refusalWords(result) };
        return false;
      };

      /**
       * Old order cancelled → old order noted → new order confirmed (when the buyer confirmed). `oldStatus` is the old
       * order's fresh status when the caller has it. Stops at the first step that does not go through.
       */
      const finishReplacement = async (replacement: SatoslimReplacement, oldStatus: string | null, newStatus: string | null): Promise<void> => {
        if (!replacement.old_canceled) {
          let status = oldStatus;
          if (status === null) {
            calls += 1;
            const old = await deps.fetchOrder(apiKey, replacement.replaces_number);
            if (old.kind === "rate-limited") {
              trouble = { kind: "rate-limited" };
              return;
            }
            if (old.kind === "failed") {
              trouble = { kind: "failure", words: refusalWords(old) };
              return;
            }
            status = old.kind === "missing" ? "canceled" : lower(old.order.status);
          }
          if (statusAlreadySet("canceled", status)) {
            replacement.old_canceled = true;
            localStatus.set(replacement.replaces_id, "canceled");
          } else if (statusWriteAllowed("canceled", status)) {
            if (!(await writeStatus(replacement.replaces_id, "canceled"))) return;
            replacement.old_canceled = true;
          } else {
            // 🔴 The agency moved the old order on before it could be cancelled: it is the one delivered, so the new one goes.
            if (!(await writeStatus(replacement.order_id, "canceled"))) return;
            replacement.undone = true;
            record.settled_boxes = replacement.boxes;
            record.kept = `The agency moved order ${replacement.replaces_number} on before it could be cancelled, so Phoenix cancelled its replacement${replacement.order_number ? ` ${replacement.order_number}` : ""}.`;
            logWarning("A Satoslim replacement order was cancelled: the agency had already moved the old order on", { context: { oldOrder: replacement.replaces_number, oldStatus: status }, labels: { event: "satoslim_easy_orders_replacement_undone" } });
            await writeNote(replacement.order_id, EASY_ORDERS_NOTES.undone(replacement.replaces_number));
            live.id = replacement.replaces_id;
            live.number = replacement.replaces_number;
            live.status = status ?? "";
            return;
          }
        }
        if (!replacement.old_noted) {
          if (!(await writeNote(replacement.replaces_id, EASY_ORDERS_NOTES.replaced(replacement.order_number, replacement.boxes, replacement.price)))) return;
          replacement.old_noted = true;
        }
        if (chat.buyer_decision === "confirmed" && !replacement.confirmed) {
          let status = newStatus;
          if (status === null) {
            // An order found after a lost answer: read before it is confirmed, so nothing ever moves backwards.
            if (replacement.order_number === null) {
              trouble = { kind: "waiting", words: "Phoenix is waiting for its copy of the replacement order before confirming it." };
              return;
            }
            calls += 1;
            const made = await deps.fetchOrder(apiKey, replacement.order_number);
            if (made.kind === "rate-limited") {
              trouble = { kind: "rate-limited" };
              return;
            }
            if (made.kind === "failed") {
              trouble = { kind: "failure", words: refusalWords(made) };
              return;
            }
            status = made.kind === "missing" ? "" : lower(made.order.status);
          }
          if (statusWriteAllowed("confirmed", status)) {
            if (!(await writeStatus(replacement.order_id, "confirmed"))) return;
            live.status = "confirmed";
          }
          replacement.confirmed = true;
        }
        if (replacementFinished(replacement, chat.buyer_decision)) {
          record.settled_boxes = replacement.boxes;
          record.kept = null;
        }
      };

      /** Make the replacement, or settle why the order keeps its boxes. `order` is the live order, freshly read. */
      const replace = async (write: Extract<EasyOrdersWrite, { kind: "replace" }>, current: EasyOrdersOrder): Promise<void> => {
        if (record.replacement && !record.replacement.undone && !replacementFinished(record.replacement, chat.buyer_decision)) {
          // Made in an earlier run; the live order read above IS the new one.
          await finishReplacement(record.replacement, null, live.status);
          return;
        }
        let adopted: { id: string; orderNumber: number } | null = null;
        let madeNow = false;
        if (record.replacing) {
          // A create whose answer was lost: find it in Phoenix's copy before ever sending another.
          const sentAt = record.replacing.at;
          try {
            const sentWith = record.replacing.phone ?? phone;
            adopted = sentWith ? await deps.findPlacedOrder({ afterOrderNumber: record.replacing.replaces_number, phone: sentWith, since: lostCreateSince(sentAt), units: record.replacing.boxes }) : null;
          } catch {
            trouble = { kind: "waiting", words: "Phoenix could not look for the replacement order it sent; it looks again next run." };
            return;
          }
          if (!adopted && now.getTime() - Date.parse(sentAt) < EASY_ORDERS_LOST_CREATE_MS) {
            trouble = { kind: "waiting", words: "A replacement order was sent and Easy Orders did not answer; Phoenix is looking for it before sending another." };
            return;
          }
          if (!adopted) record.replacing = null;
        }
        const offer = { boxes: write.boxes, price: write.price };
        if (!adopted) {
          if (orderBoxes(current) === offer.boxes) {
            record.settled_boxes = offer.boxes;
            record.kept = null;
            return;
          }
          const blocker = replacementBlocker(current);
          if (blocker) {
            record.settled_boxes = offer.boxes;
            record.kept = blocker;
            return;
          }
          // 🔴 The attempt is saved BEFORE the create: a lost answer is then looked for, never created twice.
          // The number the new order is created with is the fresh one: the agency may have changed it since the chat.
          record.replacing = { at, boxes: offer.boxes, phone: egyptianMobileE164(current.phone), price: offer.price, replaces_id: current.id, replaces_number: current.short_id };
          if (!(await deps.saveRecord(chat, record))) {
            record.replacing = null;
            trouble = { kind: "failure", words: "Phoenix could not save the chat before creating the replacement order, so none was created." };
            return;
          }
          calls += 1;
          const created = await deps.createOrder(apiKey, replacementOrderBody(current, offer, correctedAddressText(chat.answers)));
          if (created.kind === "created") {
            adopted = { id: created.id, orderNumber: created.orderNumber ?? 0 };
            madeNow = true;
          } else if (created.kind === "unknown") {
            trouble = { kind: "waiting", words: `${refusalWords(created)} — the replacement order may exist; Phoenix looks for it before sending another.` };
            logWarning("A Satoslim replacement order was sent and Easy Orders' answer was lost", { context: { order: current.short_id, refusal: refusalWords(created) }, labels: { event: "satoslim_easy_orders_create_unknown" } });
            return;
          } else {
            record.replacing = null;
            if (created.kind === "rate-limited") trouble = { kind: "rate-limited" };
            else if (created.kind === "no-permission") {
              createRefusedThisRun = true;
              record.create_waiting_at = at;
              trouble = { kind: "create-no-permission", words: refusalWords(created) };
            } else trouble = { kind: "failure", words: refusalWords(created) };
            return;
          }
        }
        const replacement: SatoslimReplacement = {
          at: record.replacing?.at ?? at,
          boxes: offer.boxes,
          confirmed: false,
          old_canceled: false,
          old_noted: false,
          order_id: adopted.id,
          order_number: adopted.orderNumber > 0 ? adopted.orderNumber : null,
          phone: record.replacing?.phone ?? egyptianMobileE164(current.phone),
          price: offer.price,
          replaces_id: current.id,
          replaces_number: current.short_id,
          undone: false,
        };
        record.replacement = replacement;
        record.replacing = null;
        record.create_waiting_at = null;
        // The new order's own note names the offer; the old order's note is the replacement note.
        record.done = [...new Set([...record.done, `note:offer:${offer.boxes}`])];
        wrote();
        logInfo("Phoenix replaced a Satoslim order with the offer the buyer picked on WhatsApp", { context: { boxes: offer.boxes, newOrder: replacement.order_number, oldOrder: current.short_id }, labels: { event: "satoslim_easy_orders_replaced" } });
        if (!(await deps.saveRecord(chat, record))) logWarning("A Satoslim replacement order was made but the chat could not record it yet", { context: { newOrder: replacement.order_number }, labels: { event: "satoslim_easy_orders_replacement_unsaved" } });
        // A cash-on-delivery order is born "pending"; one found after a lost answer is read first.
        await finishReplacement(replacement, live.status, madeNow ? "pending" : null);
        if (!replacement.undone) {
          live.id = replacement.order_id;
          live.number = replacement.order_number ?? live.number;
          if (!replacement.confirmed) live.status = madeNow ? "pending" : "";
        }
      };

      for (const write of pending) {
        // A write settled earlier in this run (the replacement marks the offer's note done: the new order carries it).
        if (record.done.includes(write.key)) continue;
        if (write.kind === "replace") {
          await replace(write, order);
          const after = troubleNow();
          // The rate, or a key that may not update, ends the chat; any other trouble with the replacement holds back no
          // note — the notes land on whichever order is live.
          if (after && (after.kind === "rate-limited" || after.kind === "no-permission")) break;
          replaceTrouble = after;
          trouble = null;
          continue;
        }
        if (troubleNow()) break;
        // 🔴 Nothing more is written while the old order still stands beside its replacement, or while a create is
        // unanswered: a status would leave two confirmed orders that both ship, and a note could land on the order
        // that is then cancelled. They go once the swap is settled, onto the order that ships.
        const swap = record.replacement;
        if ((swap && !swap.undone && !swap.old_canceled) || record.replacing) continue;
        if (write.kind === "status") {
          // Already so, or the agency has moved the order on: settled with nothing to write. Never backwards.
          if (statusAlreadySet(write.status, live.status) || !statusWriteAllowed(write.status, live.status)) {
            record.done.push(write.key);
            continue;
          }
          if (!(await writeStatus(live.id, write.status))) break;
          live.status = write.status;
          record.done.push(write.key);
          continue;
        }
        if (!(await writeNote(live.id, write.note))) break;
        record.done.push(write.key);
      }
    }

    if (wroteAny) record.tries = 0;
    // What is still owed, decided by the plan itself against the record as it now stands.
    const left = pendingEasyOrdersWrites({ answers: { ...(chat.answers ?? {}), easy_orders: record }, buyer_decision: chat.buyer_decision });
    const problem = worst(troubleNow(), replaceTrouble);
    const replaceHeld = !pending.some((write) => write.kind === "replace") && left.some((write) => write.kind === "replace");
    if (left.length === 0) {
      record.state = "sent";
      record.last_error = null;
    } else if (problem && (problem.kind === "no-permission" || problem.kind === "create-no-permission")) {
      if (before.state !== "no_permission") logWarning("Easy Orders refused Phoenix's write: the key may not do it yet", { context: { refusal: problem.words }, labels: { event: "satoslim_easy_orders_no_permission" } });
      record.state = "no_permission";
      record.last_error = problem.words;
    } else if (problem && problem.kind === "failure") {
      record.tries += 1;
      record.last_error = problem.words;
      if (record.tries >= EASY_ORDERS_MAX_TRIES) {
        record.gave_up = [...new Set([...record.gave_up, ...left.map((write) => write.key)])];
        record.state = "refused";
        logError("Easy Orders kept refusing a Satoslim chat's writes; they were given up", { context: { orderNumber: chat.order_number, refusal: problem.words }, labels: { event: "satoslim_easy_orders_gave_up" } });
      } else {
        record.state = "waiting";
      }
    } else {
      if (problem && problem.kind === "waiting") record.last_error = problem.words;
      record.state = replaceHeld && (createWaiting || createRefusedThisRun) ? "no_permission" : "waiting";
    }

    const saved = await deps.saveRecord(chat, record);
    if (!saved) logWarning("A Satoslim chat's Easy Orders record could not be saved; its next run may repeat a note", { context: { orderNumber: chat.order_number }, labels: { event: "satoslim_easy_orders_record_unsaved" } });
    // Phoenix's own copies read what the store now holds, for the export. The buyer's own order is updated only when
    // it changed; an order Phoenix made is set each time (its row may not be read in yet: then nothing changes).
    for (const [easyOrdersId, status] of localStatus) {
      if (!status || (easyOrdersId === chat.easy_orders_id && status === lower(chat.order_status))) continue;
      await deps.setLocalStatus(easyOrdersId, status).catch((error: unknown) => {
        logError("Phoenix's copy of a Satoslim order's status could not be saved", { error, labels: { event: "satoslim_easy_orders_local_status_failed" } });
      });
    }

    if (problem?.kind === "rate-limited") {
      stoppedBy = "rate-limited";
      break;
    }
    if (problem?.kind === "no-permission") {
      stoppedBy = "no-permission";
      break;
    }
  }

  return { calls, chats: chatsWritten, ran: true, stoppedBy, written };
}
