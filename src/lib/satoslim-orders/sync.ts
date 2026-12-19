import { logError } from "@/lib/observability/log";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { easyOrdersApiKey, fetchOrderByNumber, type FetchOrderResult } from "./easy-orders-client";
import { normalizeEasyOrder, type SatoslimOrderRow } from "./normalize";
import { backfillNumbers, detailsReadsFor, REFRESH_WINDOW_DAYS, refreshReadsFor, SYNC_QUIET_NOTE_PREFIX, SYNC_READS_PER_RUN } from "./sync-plan";

type SyncStopReason = "caught-up" | "budget" | "rate-limited" | "failed";

/**
 * One run of the Satoslim orders sync (cron every two minutes, /api/cron/satoslim-orders-sync).
 *
 *   1. FORWARD: read the order numbers after the newest held, until Easy Orders answers "not found"
 *      MISSING_IN_A_ROW_TO_STOP times in a row or the budget runs out. New orders reach Phoenix within two minutes.
 *      🔴 Deleted orders leave gaps, and they come in runs (test orders removed together): a read that gives up
 *      inside a run starts from the same number on every run, and every later order waits behind it for ever while
 *      the run still reports "caught-up". So with no new order for six hours the read looks further still, and
 *      after a day the state says so (the dashboard shows it).
 *   2. DETAILS: re-read up to DETAILS_READS_PER_RUN held orders copied before the buyer's name and address were
 *      kept (7 Dec 2026), newest first, so the orders export fills from the recent months back.
 *   3. BACKFILL: spend what is left of the budget on the numbers below the backfill floor, down to order 1.
 *   4. REFRESH: re-read up to REFRESH_READS_PER_RUN orders placed in the last REFRESH_WINDOW_DAYS, the least recently
 *      read first, so a status the agency sets on the store (a cancel above all) reaches the figures.
 *   5. Every order read is upserted by its Easy Orders id, so a re-read only refreshes the row.
 *
 * A 429 (rate limit) or a failed read ends the run where it stands; the next minute carries on from the saved
 * state. With no key the run does nothing and says so — it never pretends there were no orders.
 */

export type SatoslimSyncResult =
  | { ran: false; reason: "no-key" }
  | {
      ran: true;
      reads: number;
      newOrders: number;
      backfilled: number;
      /** Older orders re-read this run for the buyer's name, address and typed phone. */
      detailed: number;
      /** Recent orders read again this run for the status the store holds now. */
      refreshed: number;
      newest: number | null;
      backfillFloor: number | null;
      stoppedBy: "caught-up" | "budget" | "rate-limited" | "failed";
      error?: string;
      /** Orders placed since the last run (the forward read), new to Phoenix: the only ones the WhatsApp step may greet. */
      freshOrders: SatoslimOrderRow[];
    };

type SyncState = { newest_number: number | null; backfill_floor: number | null; last_error: string | null };

const STATE_TABLE = "satoslim_order_sync_state";
const ORDERS_TABLE = "satoslim_online_orders";
/** Missing numbers in a row that end the forward read. With details pending the backfill still moves every run. */
const MISSING_IN_A_ROW_TO_STOP = 8;
/** With no new order for this long the read looks this much further: the run of deleted numbers may be longer. */
const QUIET_BEFORE_LOOKING_FURTHER_MS = 6 * 60 * 60 * 1000;
const MISSING_IN_A_ROW_WHEN_QUIET = 20;
/** With no new order for this long the state says so: the store rarely goes a day without one. */
const QUIET_BEFORE_SAYING_SO_MS = 24 * 60 * 60 * 1000;

async function readState(): Promise<SyncState> {
  const { data, error } = await getSupabaseAdmin()
    .from(STATE_TABLE)
    .select("newest_number, backfill_floor, last_error")
    .eq("id", 1)
    .maybeSingle();
  if (error) throw new Error(`Satoslim sync state could not be read: ${error.message}`);
  return { newest_number: data?.newest_number ?? null, backfill_floor: data?.backfill_floor ?? null, last_error: data?.last_error ?? null };
}

/** How long ago the newest held order was placed, in milliseconds; 0 when that cannot be told. */
async function quietFor(newest: number): Promise<number> {
  const { data, error } = await getSupabaseAdmin().from(ORDERS_TABLE).select("ordered_at").eq("order_number", newest).limit(1).maybeSingle();
  const placed = error || !data?.ordered_at ? Number.NaN : new Date(String(data.ordered_at)).getTime();
  return Number.isFinite(placed) ? Math.max(0, Date.now() - placed) : 0;
}

/** Rows that are new to Phoenix (not merely refreshed), so the WhatsApp step knows whom to greet. */
async function upsertOrders(rows: SatoslimOrderRow[]): Promise<SatoslimOrderRow[]> {
  if (rows.length === 0) return [];
  const supabase = getSupabaseAdmin();
  const ids = rows.map((row) => row.easy_orders_id);
  const { data: existing, error: readError } = await supabase.from(ORDERS_TABLE).select("easy_orders_id").in("easy_orders_id", ids);
  if (readError) throw new Error(`Satoslim orders could not be read: ${readError.message}`);
  const held = new Set((existing ?? []).map((row) => String(row.easy_orders_id)));
  const now = new Date().toISOString();
  const { error } = await supabase
    .from(ORDERS_TABLE)
    .upsert(rows.map((row) => ({ ...row, synced_at: now })), { onConflict: "easy_orders_id" });
  if (error) throw new Error(`Satoslim orders could not be saved: ${error.message}`);
  return rows.filter((row) => !held.has(row.easy_orders_id));
}

/**
 * The store's newest order number, found by doubling then halving (about 30 reads, once, when nothing is held).
 * Returns null when the store has no orders at all.
 */
async function findNewest(apiKey: string, budget: { left: number }): Promise<number | null | "out-of-budget"> {
  const exists = async (n: number): Promise<boolean | "stop"> => {
    if (budget.left <= 0) return "stop";
    budget.left -= 1;
    const result = await fetchOrderByNumber(apiKey, n);
    if (result.kind === "found") return true;
    if (result.kind === "missing") return false;
    return "stop";
  };
  const first = await exists(1);
  if (first === "stop") return "out-of-budget";
  if (!first) return null;
  let low = 1;
  let high = 2;
  for (;;) {
    const hit = await exists(high);
    if (hit === "stop") return "out-of-budget";
    if (!hit) break;
    low = high;
    high *= 2;
  }
  while (high - low > 1) {
    const mid = (low + high) >> 1;
    const hit = await exists(mid);
    if (hit === "stop") return "out-of-budget";
    if (hit) low = mid;
    else high = mid;
  }
  return low;
}

export async function runSatoslimOrdersSync(readsPerRun = SYNC_READS_PER_RUN): Promise<SatoslimSyncResult> {
  const apiKey = easyOrdersApiKey();
  if (!apiKey) return { ran: false, reason: "no-key" };

  const supabase = getSupabaseAdmin();
  const state = await readState();
  const budget = { left: readsPerRun };
  let newest = state.newest_number;
  let floor = state.backfill_floor;
  let stoppedBy: SyncStopReason = "caught-up";
  let error: string | undefined;
  const rows: SatoslimOrderRow[] = [];
  const forwardIds = new Set<string>();
  let forwardRows = 0;

  const stopOn = (result: FetchOrderResult): boolean => {
    if (result.kind === "rate-limited") {
      stoppedBy = "rate-limited";
      return true;
    }
    if (result.kind === "failed") {
      stoppedBy = "failed";
      error = `Easy Orders answered ${result.status}: ${result.message}`;
      return true;
    }
    return false;
  };

  // First run ever: find where the store stands, then start the backfill from there.
  if (newest === null) {
    const found = await findNewest(apiKey, budget);
    if (found === "out-of-budget") {
      stoppedBy = "budget";
    } else if (found !== null) {
      newest = found;
      floor = found + 1; // the backfill reads `found` itself first
    }
  }

  // 1. Forward.
  if (newest !== null && stoppedBy === "caught-up") {
    const heldBefore = newest;
    const quiet = await quietFor(heldBefore);
    const giveUpAfter = quiet >= QUIET_BEFORE_LOOKING_FURTHER_MS ? MISSING_IN_A_ROW_WHEN_QUIET : MISSING_IN_A_ROW_TO_STOP;
    let missingInARow = 0;
    let probe = newest + 1;
    while (budget.left > 0 && missingInARow < giveUpAfter) {
      budget.left -= 1;
      const result = await fetchOrderByNumber(apiKey, probe);
      if (stopOn(result)) break;
      if (result.kind === "found") {
        const row = normalizeEasyOrder(result.order);
        rows.push(row);
        forwardIds.add(row.easy_orders_id);
        forwardRows += 1;
        newest = probe;
        missingInARow = 0;
      } else {
        missingInARow += 1;
      }
      probe += 1;
    }
    // Nothing newer for a day, and Easy Orders answered every read: said in the state, and logged once per number.
    if (forwardRows === 0 && (stoppedBy as SyncStopReason) === "caught-up" && quiet >= QUIET_BEFORE_SAYING_SO_MS) {
      error = `${SYNC_QUIET_NOTE_PREFIX} ${heldBefore} has been found for more than a day; the read may be sitting behind deleted order numbers.`;
      if (state.last_error !== error) logError("Satoslim orders sync has found no new order for a day", { labels: { event: "satoslim_orders_sync_quiet" }, context: { newest: heldBefore } });
    }
  }

  // 2. Details of the orders copied before 7 Dec 2026.
  let detailed = 0;
  const vanished: number[] = [];
  if (stoppedBy === "caught-up" && newest !== null && budget.left > 0) {
    const { data: pending, error: pendingError } = await supabase
      .from(ORDERS_TABLE)
      .select("order_number")
      .eq("details_copied", false)
      .order("order_number", { ascending: false })
      .limit(detailsReadsFor(budget.left));
    if (pendingError) throw new Error(`Satoslim orders could not be read: ${pendingError.message}`);
    for (const { order_number: n } of (pending ?? []) as Array<{ order_number: number }>) {
      budget.left -= 1;
      const result = await fetchOrderByNumber(apiKey, n);
      if (stopOn(result)) break;
      if (result.kind === "found") {
        rows.push(normalizeEasyOrder(result.order));
        detailed += 1;
      } else {
        vanished.push(n); // deleted on the store since: nothing left to copy, so it is never asked again
      }
    }
  }

  // 3. Backfill.
  let backfilled = 0;
  if (stoppedBy === "caught-up" && newest !== null) {
    for (const n of backfillNumbers({ newest, backfillFloor: floor }, budget.left)) {
      budget.left -= 1;
      const result = await fetchOrderByNumber(apiKey, n);
      if (stopOn(result)) break;
      if (result.kind === "found") {
        rows.push(normalizeEasyOrder(result.order));
        backfilled += 1;
      }
      floor = n; // found or missing, the floor moves past it
    }
  }

  // 4. Refresh: the recent orders read again, so a status the agency set on the store reaches the figures.
  let refreshed = 0;
  const unreadable: number[] = [];
  if (stoppedBy === "caught-up" && newest !== null && budget.left > 0) {
    const since = new Date(Date.now() - REFRESH_WINDOW_DAYS * 86_400_000).toISOString();
    const readThisRun = new Set(rows.map((row) => row.order_number));
    const { data: recent, error: recentError } = await supabase
      .from(ORDERS_TABLE)
      .select("order_number")
      .gte("ordered_at", since)
      .order("synced_at", { ascending: true })
      .limit(refreshReadsFor(budget.left) + readThisRun.size);
    if (recentError) throw new Error(`Satoslim orders could not be read: ${recentError.message}`);
    const due = ((recent ?? []) as Array<{ order_number: number }>).map((row) => Number(row.order_number)).filter((n) => !readThisRun.has(n));
    for (const n of due.slice(0, refreshReadsFor(budget.left))) {
      budget.left -= 1;
      const result = await fetchOrderByNumber(apiKey, n);
      if (stopOn(result)) break;
      if (result.kind === "found") {
        rows.push(normalizeEasyOrder(result.order));
        refreshed += 1;
      } else {
        unreadable.push(n); // deleted on the store: its read time still moves, so it waits its turn like the rest
      }
    }
  }
  if (stoppedBy === "caught-up" && budget.left <= 0) stoppedBy = "budget";

  const inserted = await upsertOrders(rows);
  if (unreadable.length > 0) {
    const { error: unreadableError } = await supabase.from(ORDERS_TABLE).update({ synced_at: new Date().toISOString() }).in("order_number", unreadable);
    if (unreadableError) throw new Error(`Satoslim orders could not be saved: ${unreadableError.message}`);
  }
  if (vanished.length > 0) {
    const { error: vanishedError } = await supabase.from(ORDERS_TABLE).update({ details_copied: true }).in("order_number", vanished);
    if (vanishedError) throw new Error(`Satoslim orders could not be saved: ${vanishedError.message}`);
  }
  const now = new Date().toISOString();
  const { error: stateError } = await supabase
    .from(STATE_TABLE)
    .update({
      newest_number: newest,
      backfill_floor: floor,
      last_run_at: now,
      // stopOn() sets stoppedBy inside a closure, which TypeScript's narrowing cannot see — widen it back.
      ...((stoppedBy as SyncStopReason) === "failed" ? {} : { last_success_at: now }),
      last_error: error ?? null,
      reads_last_run: readsPerRun - budget.left,
    })
    .eq("id", 1);
  if (stateError) throw new Error(`Satoslim sync state could not be saved: ${stateError.message}`);

  return {
    ran: true,
    reads: readsPerRun - budget.left,
    newOrders: forwardRows,
    backfilled,
    detailed,
    refreshed,
    newest,
    backfillFloor: floor,
    stoppedBy,
    error,
    freshOrders: inserted.filter((row) => forwardIds.has(row.easy_orders_id)),
  };
}
