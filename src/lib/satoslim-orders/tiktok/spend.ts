// Satoslim — what each order costs in TikTok ads: the reads, the saving, the report file and the hourly run.
// The rules (which Cairo day an hour is, what the dashboard says) are pure, in ./spend-shape.ts; the file's in ./report-shape.ts.
//
// 🔴 READ ONLY: every call is a GET, with the key in the Access-Token header and never in an address. Budgets and switching an
// ad on or off stay the owner's, in TikTok Ads Manager.
//
// 🔴 A FAILED READ SAVES NOTHING: when any part of any ad account's answer cannot be trusted, the days already held stay as
// they were, with the time they were read and why the newer read failed.

import { isProductionRuntime } from "@/config/system-settings";
import { logWarning } from "@/lib/observability/log";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { loadAdCosts } from "../meta/ad-spend";
import { adDayLabel, cairoSpendDays, dayThatDoesNotAddUp, parseAdCosts, periodBefore, SATOSLIM_CONFIRMED_FROM, spendWindow, type AdCosts, type AdSpendView, type MetaSpendHour } from "../meta/ad-spend-shape";
import type { MetaFetch } from "../meta/health";
import type { MetaReading } from "../meta/health-shape";
import { sheetRowsOf } from "../returns-workbook";
import { cairoToday, shiftDay } from "../summary-shape";
import { parseTikTokReport, tiktokReportGap, type TikTokReport, type TikTokReportRow } from "./report-shape";
import { adPlacesView, tiktokHistoryWindow, tiktokHour, tiktokSpendView, TIKTOK_RUN_MAX_DAYS, type AdPlacesView, type TikTokState } from "./spend-shape";

export const TIKTOK_TOKEN_ENV = "TIKTOK_MARKETING_ACCESS_TOKEN";
export const TIKTOK_ACCOUNTS_ENV = "TIKTOK_ADVERTISER_IDS";

const API = "https://business-api.tiktok.com/open_api/v1.3";
const TIMEOUT_MS = 12_000;
const REASON_MAX = 300;
const PAGE_SIZE = 1000;
/** A day of 24 hours over some 15 campaigns is one page; past this something is wrong, and nothing is saved. */
const MAX_PAGES = 20;
/** TikTok answers ten calls a second for a new app. */
const AT_ONCE = 4;
/** Past this the run leaves the older days to the next hour: the timer that calls it stops waiting after 30 seconds. */
const HISTORY_IF_WITHIN_MS = 10_000;

export type TikTokConnection = { token: string; advertiserIds: string[] };

/** The key and the ad accounts, or null when this server does not hold both. */
export function tiktokConnection(env: Record<string, string | undefined> = process.env): TikTokConnection | null {
  const token = env[TIKTOK_TOKEN_ENV]?.trim() ?? "";
  const advertiserIds = [...new Set((env[TIKTOK_ACCOUNTS_ENV] ?? "").split(/[\s,]+/).filter((id) => /^\d{6,25}$/.test(id)))];
  return token && advertiserIds.length > 0 ? { token, advertiserIds } : null;
}

// ── Reading TikTok ───────────────────────────────────────────────────────────────────────────────

const failed = (reason: string): { ok: false; reason: string; refused: boolean } => ({ ok: false, reason, refused: false });
const recordOf = (value: unknown) => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const textOf = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : typeof value === "number" && Number.isSafeInteger(value) ? String(value) : null);

/** One GET on TikTok's Business API. Never throws: a failure is a reading that says why. TikTok answers 200 with a code of its own. */
async function tiktokGet(path: string, params: Record<string, unknown>, token: string, fetcher: MetaFetch): Promise<MetaReading<Record<string, unknown>>> {
  const query = new URLSearchParams(Object.entries(params).map(([key, value]) => [key, typeof value === "string" ? value : JSON.stringify(value)]));
  let response: Awaited<ReturnType<MetaFetch>>;
  try {
    response = await fetcher(`${API}/${path}?${query}`, { cache: "no-store", headers: { Accept: "application/json", "Access-Token": token }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    return failed(name === "TimeoutError" || name === "AbortError" ? "TikTok did not answer in time." : "TikTok could not be reached.");
  }
  const body = recordOf(await response.json().catch(() => null));
  if (!response.ok || body.code !== 0) {
    const said = textOf(body.message) ?? `TikTok answered ${response.status}.`;
    // 40100 to 40105 are TikTok's own words for a key it no longer takes.
    const refused = response.status === 401 || (typeof body.code === "number" && body.code >= 40100 && body.code <= 40105);
    return { ok: false, reason: said.split(token).join("[token]").slice(0, REASON_MAX), refused };
  }
  return { ok: true, value: recordOf(body.data) };
}

/** Every line of one report. One page that fails, or a list whose pages do not hold what TikTok says it holds, fails it whole. */
async function reportLines(params: Record<string, unknown>, token: string, fetcher: MetaFetch): Promise<MetaReading<Record<string, unknown>[]>> {
  const lines: Record<string, unknown>[] = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const reading = await tiktokGet("report/integrated/get/", { ...params, page, page_size: PAGE_SIZE }, token, fetcher);
    if (!reading.ok) return reading;
    const info = recordOf(reading.value.page_info);
    const [pages, whole] = [Number(info.total_page), Number(info.total_number)];
    if (!Array.isArray(reading.value.list) || !Number.isInteger(pages) || !Number.isInteger(whole)) return failed("TikTok answered without a list of spend.");
    lines.push(...reading.value.list.map(recordOf));
    if (page >= pages) return lines.length === whole ? { ok: true, value: lines } : failed("TikTok's list of spend is not whole.");
  }
  return failed("TikTok's list of spend did not end.");
}

/** Runs the jobs a few at a time, in order, and stops asking once one has failed. */
async function inTurns<T>(jobs: ReadonlyArray<() => Promise<MetaReading<T>>>): Promise<MetaReading<T[]>> {
  const done: T[] = [];
  for (let at = 0; at < jobs.length; at += AT_ONCE) {
    for (const reading of await Promise.all(jobs.slice(at, at + AT_ONCE).map((job) => job()))) {
      if (!reading.ok) return reading;
      done.push(reading.value);
    }
  }
  return { ok: true, value: done };
}

function spendHourOf(line: Record<string, unknown>): MetaSpendHour | null {
  const [dimensions, metrics] = [recordOf(line.dimensions), recordOf(line.metrics)];
  const campaignId = textOf(dimensions.campaign_id);
  const at = tiktokHour(dimensions.stat_time_hour);
  const name = textOf(metrics.campaign_name);
  const spend = metrics.spend === null || metrics.spend === "" ? Number.NaN : Number(metrics.spend);
  // The name is what an order is met by, so a line without one is not understood.
  if (!campaignId || !at || !name || !Number.isFinite(spend) || spend < 0) return null;
  return { campaignId, campaignName: name, objective: null, day: at.day, hour: at.hour, orders: 0, spend };
}

const dayIn = (timeZone: string, now: Date) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);

export type TikTokReading = { timeZone: string; rows: TikTokReportRow[] };

/** One ad account's spend per campaign for whole Cairo days, asked for by the hour. Anything not trusted fails it whole. */
async function readAdvertiser(advertiserId: string, from: string, to: string, token: string, now: Date, fetcher: MetaFetch): Promise<MetaReading<TikTokReading>> {
  const info = await tiktokGet("advertiser/info/", { advertiser_ids: [advertiserId], fields: ["advertiser_id", "currency", "display_timezone", "timezone"] }, token, fetcher);
  if (!info.ok) return info;
  const account = (Array.isArray(info.value.list) ? info.value.list : []).map(recordOf).find((entry) => textOf(entry.advertiser_id) === advertiserId);
  const currency = textOf(account?.currency);
  const timeZone = textOf(account?.display_timezone) ?? textOf(account?.timezone);
  if (!currency || !timeZone) return failed("TikTok did not say the ad account's currency and time zone.");
  if (currency !== "EGP") return failed(`TikTok reports this ad account in ${currency}, not Egyptian pounds.`);
  let accountToday: string;
  try {
    accountToday = dayIn(timeZone, now);
  } catch {
    return failed(`TikTok names a time zone Phoenix does not know (${timeZone}).`);
  }

  // A day further each side: the account's own days and Cairo's may not start together. A day that has not come is not asked for.
  const since = shiftDay(from, -1);
  const until = shiftDay(to, 1) < accountToday ? shiftDay(to, 1) : accountToday;
  const days: string[] = [];
  for (let day = since; day <= until; day = shiftDay(day, 1)) days.push(day);
  // TikTok leaves a deleted campaign out unless every status is asked for.
  const every = [{ field_name: "campaign_status", filter_type: "IN", filter_value: JSON.stringify(["STATUS_ALL"]) }];
  const report = { advertiser_id: advertiserId, report_type: "BASIC", service_type: "AUCTION" };
  const byHour = await inTurns(
    days.map(
      (day) => () =>
        reportLines({ ...report, data_level: "AUCTION_CAMPAIGN", dimensions: ["campaign_id", "stat_time_hour"], end_date: day, filtering: every, metrics: ["campaign_name", "spend"], start_date: day }, token, fetcher),
    ),
  );
  if (!byHour.ok) return byHour;
  const hours: MetaSpendHour[] = [];
  for (const line of byHour.value.flat()) {
    const hour = spendHourOf(line);
    if (!hour || hour.day < since || hour.day > until) return failed("TikTok answered with a line of spend Phoenix could not read.");
    hours.push(hour);
  }

  const whole = await reportLines({ ...report, data_level: "AUCTION_ADVERTISER", dimensions: ["advertiser_id", "stat_time_day"], end_date: until, metrics: ["spend"], start_date: since }, token, fetcher);
  if (!whole.ok) return whole;
  const wholeDays = new Map<string, number>();
  for (const line of whole.value) {
    const day = textOf(recordOf(line.dimensions).stat_time_day)?.slice(0, 10) ?? "";
    const spend = Number(recordOf(line.metrics).spend);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(spend)) return failed("TikTok answered with a day's spend Phoenix could not read.");
    wholeDays.set(day, (wholeDays.get(day) ?? 0) + spend);
  }
  const wrong = dayThatDoesNotAddUp(hours, wholeDays);
  if (wrong) return failed(`TikTok's hours do not add up to what it says was spent on ${adDayLabel(wrong)}.`);
  const rows = cairoSpendDays(hours, timeZone, from, to).map(({ campaign_id, campaign_name, day, spend }) => ({ campaign_id, campaign_name, day, spend }));
  return { ok: true, value: { rows, timeZone } };
}

/** Every ad account's spend, or the first reason one of them could not be read: a part of the spend is never saved as all of it. */
export async function readTikTokSpend(from: string, to: string, connection: TikTokConnection, now: Date, fetcher: MetaFetch = fetch): Promise<MetaReading<TikTokReading>> {
  const readings: TikTokReading[] = [];
  for (const id of connection.advertiserIds) {
    const reading = await readAdvertiser(id, from, to, connection.token, now, fetcher);
    if (!reading.ok) return connection.advertiserIds.length === 1 ? reading : { ...reading, reason: `Ad account ${id}: ${reading.reason}` };
    readings.push(reading.value);
  }
  return { ok: true, value: { rows: readings.flatMap((reading) => reading.rows), timeZone: [...new Set(readings.map((reading) => reading.timeZone))].join(", ") } };
}

// ── The saved days ───────────────────────────────────────────────────────────────────────────────

const NOTHING_HELD: TikTokState = { heldFrom: null, heldTo: null, lastError: null, lastReadAt: null, reportLoadedAt: null, reportName: null };

export async function loadTikTokState(): Promise<TikTokState> {
  const { data, error } = await getSupabaseAdmin().from("satoslim_tiktok_spend_state").select("held_from, held_to, last_read_at, last_error, report_name, report_loaded_at").eq("id", 1).maybeSingle();
  if (error) throw new Error(`The TikTok ad spend's state could not be read: ${error.message}`);
  if (!data) return NOTHING_HELD;
  return { heldFrom: data.held_from, heldTo: data.held_to, lastError: data.last_error, lastReadAt: data.last_read_at, reportLoadedAt: data.report_loaded_at, reportName: data.report_name };
}

async function saveDays(input: { source: "tiktok" | "report"; from: string; to: string; at: string; timeZone: string | null; reportName: string | null; rows: readonly TikTokReportRow[] }): Promise<number> {
  const { data, error } = await getSupabaseAdmin().rpc("phx_satoslim_tiktok_spend_save", {
    p_at: input.at,
    p_from: input.from,
    p_report_name: input.reportName,
    p_rows: input.rows,
    p_source: input.source,
    p_time_zone: input.timeZone,
    p_to: input.to,
  });
  if (error) throw new Error(`The TikTok ad spend could not be saved: ${error.message}`);
  return Number(data ?? 0);
}

async function saveFailure(at: string, reason: string): Promise<void> {
  const { error } = await getSupabaseAdmin().from("satoslim_tiktok_spend_state").upsert({ id: 1, last_error: reason, last_run_at: at }, { onConflict: "id" });
  if (error) throw new Error(`The failed TikTok ad spend read could not be recorded: ${error.message}`);
}

/** The spend beside the orders for a range of Cairo days. THROWS when Phoenix's own database cannot be read. */
async function loadTikTokCosts(from: string, to: string): Promise<AdCosts> {
  const { data, error } = await getSupabaseAdmin().rpc("phx_satoslim_tiktok_costs", { p_confirmed_from: SATOSLIM_CONFIRMED_FROM, p_from: from, p_to: to });
  if (error) throw new Error(`The Satoslim TikTok ad costs could not be read: ${error.message}`);
  return parseAdCosts(data);
}

const unread = (error: unknown) => logWarning("The Satoslim TikTok ad costs could not be read for the dashboard", { error, labels: { event: "satoslim_tiktok_spend_read_failed" } });

/** The same figures, or null when Phoenix's own database cannot be read. Never throws. */
export async function readTikTokCostsOrNull(from: string, to: string): Promise<AdCosts | null> {
  try {
    return await loadTikTokCosts(from, to);
  } catch (error) {
    unread(error);
    return null;
  }
}

export type SatoslimTikTokViews = { spend: AdSpendView; /** Null when there is nothing to set beside Meta. */ places: AdPlacesView | null; connected: boolean };

/** For the dashboard, from the SAVED days. It never calls TikTok and never throws. */
export async function readSatoslimTikTokViews(from: string, to: string): Promise<SatoslimTikTokViews> {
  const now = Date.now();
  const connected = tiktokConnection() !== null;
  const asked = { askedFrom: from, askedTo: to, connected, now };
  const earlier = periodBefore(from, to);
  try {
    const state = await loadTikTokState();
    const [costs, before, places] = await Promise.all([
      loadTikTokCosts(from, to),
      earlier ? loadTikTokCosts(earlier.from, earlier.to) : null,
      state.heldFrom && state.heldTo ? Promise.all([loadAdCosts(state.heldFrom, state.heldTo), loadTikTokCosts(state.heldFrom, state.heldTo)]) : null,
    ]);
    return { connected, places: places && adPlacesView({ askedFrom: from, askedTo: to, meta: places[0], tiktok: places[1] }), spend: tiktokSpendView({ ...asked, before, costs, state }) };
  } catch (error) {
    unread(error);
    return { connected, places: null, spend: tiktokSpendView({ ...asked, before: null, costs: null, state: null }) };
  }
}

// ── The report file, until TikTok itself can be read ─────────────────────────────────────────────

export const TIKTOK_REPORT_MAX_BYTES = 5 * 1024 * 1024;

export type TikTokReportSaved = { ok: true; report: Omit<TikTokReport, "rows"> } | { ok: false; reason: string };

/** Reads one report file and saves its days, or says by name why it cannot. A file loaded twice changes nothing. */
export async function saveTikTokReportFile(input: { bytes: Buffer; fileName: string; pounds: boolean; now?: Date }): Promise<TikTokReportSaved> {
  const now = input.now ?? new Date();
  let table: unknown[][];
  try {
    table = await sheetRowsOf(input.bytes, input.fileName);
  } catch {
    return { ok: false, reason: "The file could not be opened as an Excel or CSV file." };
  }
  const reading = parseTikTokReport(table, { pounds: input.pounds, today: cairoToday(now) });
  if (!reading.ok) return reading;
  const { rows, ...report } = reading.report;
  const state = await loadTikTokState();
  const gap = tiktokReportGap(report, { from: state.heldFrom, to: state.heldTo });
  if (gap) return { ok: false, reason: gap };
  await saveDays({ at: now.toISOString(), from: report.from, reportName: input.fileName.slice(0, 200), rows, source: "report", timeZone: null, to: report.to });
  return { ok: true, report };
}

// ── The hourly run ───────────────────────────────────────────────────────────────────────────────

export type TikTokSpendDeps = {
  connection: () => TikTokConnection | null;
  production: () => boolean;
  now: () => Date;
  state: () => Promise<TikTokState>;
  read: (from: string, to: string, connection: TikTokConnection, now: Date) => Promise<MetaReading<TikTokReading>>;
  save: (from: string, to: string, at: string, reading: TikTokReading) => Promise<number>;
  saveFailure: (at: string, reason: string) => Promise<void>;
};

const realDeps: TikTokSpendDeps = {
  connection: () => tiktokConnection(),
  now: () => new Date(),
  production: isProductionRuntime,
  read: (from, to, connection, now) => readTikTokSpend(from, to, connection, now),
  save: (from, to, at, reading) => saveDays({ at, from, reportName: null, rows: reading.rows, source: "tiktok", timeZone: reading.timeZone, to }),
  saveFailure,
  state: loadTikTokState,
};

export type TikTokSpendResult = { ran: false; reason: "not connected" | "production only" } | { ran: true; read: boolean; daysSaved: number };

/**
 * One hourly run: the last ten Cairo days again, then two weeks more of the past until 1 Oct 2026 is held. It THROWS only when
 * Phoenix's own database fails: a TikTok failure is recorded and shown.
 */
export async function runSatoslimTikTokSpend(overrides: Partial<TikTokSpendDeps> = {}): Promise<TikTokSpendResult> {
  const deps: TikTokSpendDeps = { ...realDeps, ...overrides };
  const connection = deps.connection();
  if (!connection) return { ran: false, reason: "not connected" };
  if (!deps.production()) return { ran: false, reason: "production only" };
  const now = deps.now();
  const startedAt = Date.now();
  const at = now.toISOString();
  const read = (from: string, to: string) =>
    deps.read(from, to, connection, now).catch((error: unknown) => {
      logWarning("Satoslim's TikTok ad spend could not be worked out", { error, labels: { event: "satoslim_tiktok_spend_unreadable" } });
      return failed("Phoenix could not work out TikTok's answer.");
    });

  const state = await deps.state();
  const window = spendWindow(state.heldTo, cairoToday(now), TIKTOK_RUN_MAX_DAYS);
  const reading = await read(window.from, window.to);
  if (!reading.ok) {
    await deps.saveFailure(at, reading.reason);
    return { daysSaved: 0, ran: true, read: false };
  }
  let daysSaved = await deps.save(window.from, window.to, at, reading.value);

  // The past is a convenience: a trouble with it is only logged, and the next run asks again.
  const older = tiktokHistoryWindow(state.heldFrom === null || window.from < state.heldFrom ? window.from : state.heldFrom);
  if (older && Date.now() - startedAt < HISTORY_IF_WITHIN_MS) {
    const past = await read(older.from, older.to);
    if (past.ok) daysSaved += await deps.save(older.from, older.to, at, past.value);
    else logWarning("Older days of Satoslim's TikTok ad spend could not be read", { labels: { event: "satoslim_tiktok_spend_history_failed" }, context: { reason: past.reason } });
  }
  return { daysSaved, ran: true, read: true };
}
