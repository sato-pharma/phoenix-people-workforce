// Satoslim — what each order costs in Meta ads: the reads, the saving, the alert and the hourly run.
// The rules (which Cairo day an hour is, what the dashboard says, when a campaign is named) are pure, in ./ad-spend-shape.ts.
//
// 🔴 READ ONLY, like ./health.ts and through its one door (graphGet): every call is a GET with the read-only token in the
// Authorization header. Budgets and switching an ad on or off stay the owner's, in Ads Manager.
//
// 🔴 A FAILED READ SAVES NOTHING: the days already held stay as they were, with the time they were read and why the newer
// read failed. A day nobody read is never a day with no spend.

import { isProductionRuntime } from "@/config/system-settings";
import { resolveAdminTelegramChatIds } from "@/lib/email/admin-telegram-mirror";
import { sendTelegramNotification } from "@/lib/notifications/telegram";
import { logWarning } from "@/lib/observability/log";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { cairoToday, shiftDay } from "../summary-shape";
import {
  AD_ALERT_BASE_DAYS,
  AD_ALERT_DAYS,
  AD_ALERT_HOURS,
  AD_ALERT_TITLE,
  adSpendAlerts,
  adSpendView,
  cairoSpendDays,
  hourOfMetaBucket,
  hoursAddUp,
  parseAdCosts,
  SATOSLIM_AD_SPEND_ACCOUNT_IDS,
  SATOSLIM_CONFIRMED_FROM,
  spendWindow,
  type AdCosts,
  type AdSpendAccountRow,
  type AdSpendAlert,
  type AdSpendDayRow,
  type AdSpendView,
  type MetaSpendHour,
} from "./ad-spend-shape";
import { graphGet, metaMarketingToken, type MetaFetch } from "./health";
import { SATOSLIM_META_AD_ACCOUNTS, type MetaReading } from "./health-shape";

const PAGE_SIZE = 500;
/** 31 days of 24 hours over some 15 campaigns is about 25 pages; past this something is wrong, and nothing is saved. */
const MAX_PAGES = 60;

// ── Reading Meta ─────────────────────────────────────────────────────────────────────────────────

export type AdSpendReading = { name: string | null; currency: string; timeZone: string; rows: AdSpendDayRow[] };

const failed = (reason: string): { ok: false; reason: string; refused: boolean } => ({ ok: false, reason, refused: false });
const recordOf = (value: unknown) => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const textOf = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);

function spendHourOf(entry: unknown): MetaSpendHour | null {
  const row = recordOf(entry);
  const campaignId = textOf(row.campaign_id);
  const day = textOf(row.date_start);
  const hour = hourOfMetaBucket(row.hourly_stats_aggregated_by_advertiser_time_zone);
  const spend = Number(row.spend);
  if (!campaignId || !day || !/^\d{4}-\d{2}-\d{2}$/.test(day) || hour === null || !Number.isFinite(spend) || spend < 0) return null;
  return { campaignId, campaignName: textOf(row.campaign_name) ?? "A campaign with no name", objective: textOf(row.objective), day, hour, spend };
}

/** One account's spend per campaign for whole Cairo days. Any part that cannot be trusted fails the whole reading. */
export async function readAccountAdSpend(accountId: string, from: string, to: string, token: string, fetcher: MetaFetch = fetch): Promise<MetaReading<AdSpendReading>> {
  const account = await graphGet(`act_${accountId}?fields=name,currency,timezone_name`, token, fetcher);
  if (!account.ok) return account;
  const currency = textOf(account.value.currency);
  const timeZone = textOf(account.value.timezone_name);
  if (!currency || !timeZone) return failed("Meta did not say the account's currency and time zone.");
  if (currency !== "EGP") return failed(`Meta reports this account in ${currency}, not Egyptian pounds.`);

  // A day further each side: the account's own days and Cairo's do not start together.
  const range = encodeURIComponent(JSON.stringify({ since: shiftDay(from, -1), until: shiftDay(to, 1) }));
  const fields = "campaign_id,campaign_name,objective,spend";
  const base = `act_${accountId}/insights?level=campaign&fields=${fields}&time_increment=1&breakdowns=hourly_stats_aggregated_by_advertiser_time_zone&time_range=${range}&limit=${PAGE_SIZE}`;
  const hours: MetaSpendHour[] = [];
  let after: string | null = null;
  for (let page = 0; ; page += 1) {
    if (page === MAX_PAGES) return failed("Meta's list of spend did not end.");
    const reading: MetaReading<Record<string, unknown>> = await graphGet(after ? `${base}&after=${encodeURIComponent(after)}` : base, token, fetcher);
    if (!reading.ok) return reading;
    if (!Array.isArray(reading.value.data)) return failed("Meta answered without a list of spend.");
    for (const entry of reading.value.data) {
      const row = spendHourOf(entry);
      if (!row) return failed("Meta answered with a line of spend Phoenix could not read.");
      hours.push(row);
    }
    const paging = recordOf(reading.value.paging);
    after = textOf(paging.next) ? textOf(recordOf(paging.cursors).after) : null;
    if (!after) break;
  }

  const whole = await graphGet(`act_${accountId}/insights?fields=spend&time_range=${range}`, token, fetcher);
  if (!whole.ok) return whole;
  if (!Array.isArray(whole.value.data)) return failed("Meta answered without the total spend.");
  const total = whole.value.data.reduce((sum: number, entry) => sum + Number(recordOf(entry).spend ?? 0), 0);
  const added = hours.reduce((sum, row) => sum + row.spend, 0);
  if (!Number.isFinite(total) || !hoursAddUp(added, total)) return failed("Meta's hours do not add up to its total spend for these days.");

  return { ok: true, value: { name: textOf(account.value.name), currency, timeZone, rows: cairoSpendDays(hours, timeZone, from, to) } };
}

// ── The saved days ───────────────────────────────────────────────────────────────────────────────

export async function loadAdSpendAccounts(): Promise<Array<AdSpendAccountRow & { heldTo: string | null }>> {
  const { data, error } = await getSupabaseAdmin().from("satoslim_ad_spend_accounts").select("account_id, currency, held_to, last_read_at, last_error");
  if (error) throw new Error(`The Meta ad spend accounts could not be read: ${error.message}`);
  return (data ?? []).map((row) => ({ accountId: row.account_id, currency: row.currency, heldTo: row.held_to, lastError: row.last_error, lastReadAt: row.last_read_at }));
}

async function saveAdSpend(accountId: string, from: string, to: string, at: string, reading: AdSpendReading): Promise<number> {
  const { data, error } = await getSupabaseAdmin().rpc("phx_satoslim_ad_spend_save", {
    p_account_id: accountId,
    p_currency: reading.currency,
    p_from: from,
    p_name: reading.name,
    p_read_at: at,
    p_rows: reading.rows,
    p_time_zone: reading.timeZone,
    p_to: to,
  });
  if (error) throw new Error(`The Meta ad spend could not be saved: ${error.message}`);
  return Number(data ?? 0);
}

async function saveAdSpendFailure(accountId: string, at: string, reason: string): Promise<void> {
  const { error } = await getSupabaseAdmin().from("satoslim_ad_spend_accounts").upsert({ account_id: accountId, last_error: reason, last_run_at: at }, { onConflict: "account_id" });
  if (error) throw new Error(`The failed Meta ad spend read could not be recorded: ${error.message}`);
}

/** The spend beside the orders for a range of Cairo days. THROWS when Phoenix's own database cannot be read. */
export async function loadAdCosts(from: string, to: string): Promise<AdCosts> {
  const { data, error } = await getSupabaseAdmin().rpc("phx_satoslim_ad_costs", {
    p_accounts: [...SATOSLIM_AD_SPEND_ACCOUNT_IDS],
    p_confirmed_from: SATOSLIM_CONFIRMED_FROM,
    p_from: from,
    p_to: to,
  });
  if (error) throw new Error(`The Satoslim ad costs could not be read: ${error.message}`);
  return parseAdCosts(data);
}

/** For the dashboard, from the SAVED days. It never calls Meta and never throws. */
export async function readSatoslimAdSpendView(from: string, to: string): Promise<AdSpendView> {
  const now = Date.now();
  try {
    const [costs, accounts] = await Promise.all([loadAdCosts(from, to), loadAdSpendAccounts()]);
    return adSpendView({ accounts, askedFrom: from, askedTo: to, costs, now });
  } catch (error) {
    logWarning("The Satoslim ad costs could not be read for the dashboard", { error, labels: { event: "satoslim_ad_spend_read_failed" } });
    return adSpendView({ accounts: null, askedFrom: from, askedTo: to, costs: null, now });
  }
}

// ── Telling the Super Admin (Telegram only — never email) ────────────────────────────────────────

async function loadAlertedOn(): Promise<Map<string, string>> {
  const { data, error } = await getSupabaseAdmin().from("satoslim_ad_spend_alerts").select("campaign_id, alerted_on");
  if (error) throw new Error(`The ad spend alerts could not be read: ${error.message}`);
  return new Map((data ?? []).map((row) => [row.campaign_id as string, row.alerted_on as string]));
}

async function saveAlertedOn(campaignIds: string[], today: string, at: string): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from("satoslim_ad_spend_alerts")
    .upsert(campaignIds.map((id) => ({ alerted_at: at, alerted_on: today, campaign_id: id })), { onConflict: "campaign_id" });
  if (error) throw new Error(`The ad spend alerts could not be recorded: ${error.message}`);
}

/** One message naming every campaign. True once at least one of the Super Admin's chats took it. Never throws. */
async function deliverByTelegram(alerts: AdSpendAlert[]): Promise<boolean> {
  let reached = false;
  try {
    const message = [...alerts.map((alert) => alert.text), "Phoenix only reads Meta: switching an ad off is done in Ads Manager."].join("\n\n");
    for (const chatId of await resolveAdminTelegramChatIds()) {
      const sent = await sendTelegramNotification({ actionUrl: "/admin/satoslim", chatId, keepParagraphs: true, message, title: AD_ALERT_TITLE });
      if (!sent.skipped) reached = true;
    }
  } catch (error) {
    logWarning("The Satoslim ad spend alert could not be delivered", { error, labels: { event: "satoslim_ad_spend_alert_failed" } });
  }
  return reached;
}

// ── The hourly run ───────────────────────────────────────────────────────────────────────────────

export type AdSpendDeps = {
  token: () => string | null;
  production: () => boolean;
  now: () => Date;
  accounts: () => Promise<Array<{ accountId: string; heldTo: string | null }>>;
  read: (accountId: string, from: string, to: string, token: string) => Promise<MetaReading<AdSpendReading>>;
  save: (accountId: string, from: string, to: string, at: string, reading: AdSpendReading) => Promise<number>;
  saveFailure: (accountId: string, at: string, reason: string) => Promise<void>;
  costs: (from: string, to: string) => Promise<AdCosts>;
  alertedOn: () => Promise<Map<string, string>>;
  saveAlerted: (campaignIds: string[], today: string, at: string) => Promise<void>;
  deliver: (alerts: AdSpendAlert[]) => Promise<boolean>;
};

const realDeps: AdSpendDeps = {
  accounts: loadAdSpendAccounts,
  alertedOn: loadAlertedOn,
  costs: loadAdCosts,
  deliver: deliverByTelegram,
  now: () => new Date(),
  production: isProductionRuntime,
  read: (accountId, from, to, token) => readAccountAdSpend(accountId, from, to, token),
  save: saveAdSpend,
  saveAlerted: saveAlertedOn,
  saveFailure: saveAdSpendFailure,
  token: metaMarketingToken,
};

export type AdSpendResult = { ran: false; reason: "not connected" | "production only" } | { ran: true; accountsRead: number; accountsFailed: number; daysSaved: number; alertsSent: number };

const cairoHour = (now: Date) => Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", hour: "2-digit", hourCycle: "h23" }).format(now));

/**
 * One hourly run. `days` reads one chosen range instead of the last week (the first load of the past, by hand), and says
 * nothing on Telegram. It THROWS only when Phoenix's own database fails: a Meta failure is recorded and shown.
 */
export async function runSatoslimAdSpend(options: { days?: { from: string; to: string } } = {}, overrides: Partial<AdSpendDeps> = {}): Promise<AdSpendResult> {
  const deps: AdSpendDeps = { ...realDeps, ...overrides };
  const token = deps.token();
  if (!token) return { ran: false, reason: "not connected" };
  if (!deps.production()) return { ran: false, reason: "production only" };

  const now = deps.now();
  const at = now.toISOString();
  const today = cairoToday(now);
  const held = new Map((await deps.accounts()).map((account) => [account.accountId, account.heldTo]));

  const readings = await Promise.all(
    SATOSLIM_META_AD_ACCOUNTS.map(async ({ id }) => {
      const window = options.days ?? spendWindow(held.get(id) ?? null, today);
      return { id, window, reading: await deps.read(id, window.from, window.to, token) };
    }),
  );
  let accountsRead = 0;
  let daysSaved = 0;
  for (const { id, window, reading } of readings) {
    if (reading.ok) {
      daysSaved += await deps.save(id, window.from, window.to, at, reading.value);
      accountsRead += 1;
    } else {
      await deps.saveFailure(id, at, reading.reason);
    }
  }

  let alertsSent = 0;
  const hour = cairoHour(now);
  if (!options.days && hour >= AD_ALERT_HOURS.from && hour <= AD_ALERT_HOURS.to) {
    const to = shiftDay(today, -1);
    const from = shiftDay(today, -AD_ALERT_DAYS);
    const [recent, base, alertedOn] = await Promise.all([deps.costs(from, to), deps.costs(shiftDay(today, -AD_ALERT_BASE_DAYS), to), deps.alertedOn()]);
    const alerts = adSpendAlerts({ alertedOn, base, from, recent, to, today });
    if (alerts.length > 0 && (await deps.deliver(alerts))) {
      await deps.saveAlerted(alerts.map((alert) => alert.campaignId), today, at);
      alertsSent = alerts.length;
    }
  }
  return { accountsFailed: readings.length - accountsRead, accountsRead, alertsSent, daysSaved, ran: true };
}
