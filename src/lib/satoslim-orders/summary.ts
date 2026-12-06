import "server-only";

import { getSupabaseAdmin } from "@/lib/supabase/server";

import { parseSummary, type SatoslimSummary } from "./summary-shape";

/**
 * The Satoslim dashboard's and the daily email's figures for a Cairo date range, read in one call
 * (phx_satoslim_orders_summary). A failed read is said to be failed — never shown as zero orders.
 */

export type SatoslimSyncStatus = {
  newestNumber: number | null;
  backfillFloor: number | null;
  lastRunAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
  ordersHeld: number | null;
  oldestHeldAt: string | null;
};

export type SatoslimSummaryRead =
  | { ok: true; summary: SatoslimSummary; sync: SatoslimSyncStatus | null }
  | { ok: false; message: string; sync: SatoslimSyncStatus | null };

export async function readSatoslimSyncStatus(): Promise<SatoslimSyncStatus | null> {
  const supabase = getSupabaseAdmin();
  const [state, count, oldest] = await Promise.all([
    supabase
      .from("satoslim_order_sync_state")
      .select("newest_number, backfill_floor, last_run_at, last_success_at, last_error")
      .eq("id", 1)
      .maybeSingle(),
    supabase.from("satoslim_online_orders").select("easy_orders_id", { count: "exact", head: true }),
    supabase.from("satoslim_online_orders").select("ordered_at").order("ordered_at", { ascending: true }).limit(1).maybeSingle(),
  ]);
  if (state.error) return null;
  return {
    newestNumber: state.data?.newest_number ?? null,
    backfillFloor: state.data?.backfill_floor ?? null,
    lastRunAt: state.data?.last_run_at ?? null,
    lastSuccessAt: state.data?.last_success_at ?? null,
    lastError: state.data?.last_error ?? null,
    ordersHeld: count.error ? null : (count.count ?? 0),
    oldestHeldAt: oldest.error ? null : ((oldest.data?.ordered_at as string | undefined) ?? null),
  };
}

export async function readSatoslimSummary(from: string, to: string): Promise<SatoslimSummaryRead> {
  const sync = await readSatoslimSyncStatus().catch(() => null);
  const { data, error } = await getSupabaseAdmin().rpc("phx_satoslim_orders_summary", { p_from: from, p_to: to });
  if (error) return { ok: false, message: "The Satoslim orders could not be read just now.", sync };
  return { ok: true, summary: parseSummary(data), sync };
}
