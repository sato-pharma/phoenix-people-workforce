// Satoslim ads — "the same money, the same weeks": the reads of Meta and the saving. The rules are pure, in
// ./ad-compare-shape.ts. Run by the hourly ad spend job (./ad-spend.ts), which asks again every five hours.
//
// 🔴 READ ONLY, through graphGet and the read-only token. 🔴 A FAILED READ SAVES NOTHING: the weeks held stay as they were.

import { logWarning } from "@/lib/observability/log";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { cairoToday, shiftDay } from "../summary-shape";
import { adCompareView, mondayOf, parseAdCompare, splitsDue, splitsWindow, type AdCompareView } from "./ad-compare-shape";
import { adDayLabel, dayThatDoesNotAddUp, SATOSLIM_AD_SPEND_ACCOUNT_IDS } from "./ad-spend-shape";
import type { MetaFetch } from "./health";
import type { MetaReading } from "./health-shape";
import { graphList, META_ORDER_WINDOWS, metaOrdersAfterClick } from "./insights";

/** A year of weeks by age and gender is about two pages; past this something is wrong, and nothing is saved. */
const MAX_PAGES = 30;

export type AdSplitRow = { split: "place" | "people"; part: string; week: string; spend: number; meta_orders: number };
export type AdSplitsAccount = { accountId: string; splitsTo: string | null; readAt: string | null; error: string | null };

const failed = (reason: string): { ok: false; reason: string; refused: boolean } => ({ ok: false, reason, refused: false });
const textOf = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);

/** One account's weeks, by place and by age and gender. `from` and `to` are Mondays. A week that does not add up fails the whole reading. */
export async function readAccountAdSplits(accountId: string, from: string, to: string, token: string, fetcher: MetaFetch = fetch): Promise<MetaReading<AdSplitRow[]>> {
  const range = encodeURIComponent(JSON.stringify({ since: from, until: shiftDay(to, 6) }));
  const windows = encodeURIComponent(JSON.stringify(META_ORDER_WINDOWS));
  const ask = (breakdowns: string) =>
    graphList(`act_${accountId}/insights?fields=spend,actions&action_attribution_windows=${windows}&time_increment=7${breakdowns}&time_range=${range}`, token, fetcher, MAX_PAGES);
  const [whole, places, people] = await Promise.all([ask(""), ask("&breakdowns=publisher_platform"), ask("&breakdowns=age,gender")]);
  if (!whole.ok) return whole;
  if (!places.ok) return places;
  if (!people.ok) return people;

  const unreadable = failed("Meta answered with a week of spend Phoenix could not read.");
  const lineOf = (line: Record<string, unknown>) => {
    const week = textOf(line.date_start);
    const spend = Number(line.spend);
    const orders = metaOrdersAfterClick(line.actions);
    return week && /^\d{4}-\d{2}-\d{2}$/.test(week) && mondayOf(week) === week && Number.isFinite(spend) && spend >= 0 && !Number.isNaN(orders) ? { day: week, orders, spend } : null;
  };

  const weeks = new Map<string, number>();
  for (const entry of whole.value) {
    const line = lineOf(entry);
    if (!line) return unreadable;
    weeks.set(line.day, line.spend);
  }
  const rows: AdSplitRow[] = [];
  for (const [split, lines] of [["place", places.value], ["people", people.value]] as const) {
    const read: Array<{ day: string; spend: number }> = [];
    for (const entry of lines) {
      const line = lineOf(entry);
      const part = split === "place" ? textOf(entry.publisher_platform) : textOf(entry.gender) && textOf(entry.age) ? `${textOf(entry.gender)}|${textOf(entry.age)}` : null;
      if (!line || !part) return unreadable;
      read.push(line);
      rows.push({ meta_orders: line.orders, part, spend: line.spend, split, week: line.day });
    }
    const wrong = dayThatDoesNotAddUp(read, weeks);
    if (wrong) return failed(`Meta's split by ${split === "place" ? "place" : "age and gender"} does not add up to what it says was spent in the week of ${adDayLabel(wrong)}.`);
  }
  return { ok: true, value: rows };
}

// ── The saved weeks ──────────────────────────────────────────────────────────────────────────────

async function loadSplitsAccounts(): Promise<AdSplitsAccount[]> {
  const { data, error } = await getSupabaseAdmin().from("satoslim_ad_spend_accounts").select("account_id, splits_to, splits_read_at, splits_error");
  if (error) throw new Error(`The weeks held of the Meta ads could not be read: ${error.message}`);
  return (data ?? []).map((row) => ({ accountId: row.account_id, error: row.splits_error, readAt: row.splits_read_at, splitsTo: row.splits_to }));
}

async function saveSplits(accountId: string, from: string, to: string, at: string, rows: AdSplitRow[]): Promise<number> {
  const { data, error } = await getSupabaseAdmin().rpc("phx_satoslim_ad_splits_save", { p_account_id: accountId, p_from: from, p_read_at: at, p_rows: rows, p_to: to });
  if (error) throw new Error(`The weeks of the Meta ads could not be saved: ${error.message}`);
  return Number(data ?? 0);
}

async function saveSplitsFailure(accountId: string, reason: string): Promise<void> {
  const { error } = await getSupabaseAdmin().from("satoslim_ad_spend_accounts").upsert({ account_id: accountId, splits_error: reason }, { onConflict: "account_id" });
  if (error) throw new Error(`The failed read of the Meta ads' weeks could not be recorded: ${error.message}`);
}

/** For the dashboard, from the SAVED weeks. It never calls Meta and never throws. */
export async function readSatoslimAdCompareView(): Promise<AdCompareView> {
  const input = { accountIds: SATOSLIM_AD_SPEND_ACCOUNT_IDS, now: Date.now() };
  try {
    const { data, error } = await getSupabaseAdmin().rpc("phx_satoslim_ad_compare", { p_accounts: [...SATOSLIM_AD_SPEND_ACCOUNT_IDS] });
    if (error) throw new Error(`The comparison of the Meta ads could not be read: ${error.message}`);
    return adCompareView({ ...input, compare: parseAdCompare(data) });
  } catch (error) {
    logWarning("The Satoslim ads could not be compared for the dashboard", { error, labels: { event: "satoslim_ad_compare_read_failed" } });
    return adCompareView({ ...input, compare: null });
  }
}

// ── The run ──────────────────────────────────────────────────────────────────────────────────────

export type AdSplitsDeps = {
  accounts: () => Promise<AdSplitsAccount[]>;
  read: (accountId: string, from: string, to: string, token: string) => Promise<MetaReading<AdSplitRow[]>>;
  save: (accountId: string, from: string, to: string, at: string, rows: AdSplitRow[]) => Promise<number>;
  saveFailure: (accountId: string, reason: string) => Promise<void>;
};
const realDeps: AdSplitsDeps = { accounts: loadSplitsAccounts, read: (id, from, to, token) => readAccountAdSplits(id, from, to, token), save: saveSplits, saveFailure: saveSplitsFailure };

/** Reads the weeks of every account that is due. It THROWS only when Phoenix's own database fails, after every account had its turn. */
export async function runSatoslimAdSplits(token: string, now: Date, overrides: Partial<AdSplitsDeps> = {}): Promise<{ read: number; failed: number; rows: number }> {
  const deps: AdSplitsDeps = { ...realDeps, ...overrides };
  const accounts = await deps.accounts();
  const none = { error: null, readAt: null, splitsTo: null };
  const due = SATOSLIM_AD_SPEND_ACCOUNT_IDS.map((id) => ({ id, held: accounts.find((account) => account.accountId === id) ?? none })).filter(({ held }) => splitsDue(held, now.getTime()));
  const result = { failed: 0, read: 0, rows: 0 };
  const notSaved: unknown[] = [];
  await Promise.all(
    due.map(async ({ id, held }) => {
      const window = splitsWindow(held.splitsTo, cairoToday(now));
      const reading = await deps.read(id, window.from, window.to, token).catch((error: unknown) => {
        logWarning("The weeks of a Satoslim ad account could not be worked out", { error, labels: { event: "satoslim_ad_splits_unreadable" } });
        return failed("Phoenix could not work out Meta's answer.");
      });
      try {
        if (reading.ok) {
          result.rows += await deps.save(id, window.from, window.to, now.toISOString(), reading.value);
          result.read += 1;
        } else {
          result.failed += 1;
          await deps.saveFailure(id, reading.reason);
        }
      } catch (error) {
        notSaved.push(error);
      }
    }),
  );
  if (notSaved.length > 0) throw notSaved[0];
  return result;
}
