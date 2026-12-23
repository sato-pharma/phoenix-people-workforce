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
  adAccountAlerts,
  adAlertMessages,
  adDayLabel,
  adSpendAlerts,
  adSpendView,
  cairoSpendDays,
  dayThatDoesNotAddUp,
  hourOfMetaBucket,
  parseAdCosts,
  periodBefore,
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
/**
 * Every campaign that can have spent, by name: Meta leaves a DELETED campaign out of a list by campaign unless it is asked
 * for, while the account's own total still counts what it spent.
 */
const SPENT_STATUSES = ["ACTIVE", "PAUSED", "DELETED", "ARCHIVED", "IN_PROCESS", "WITH_ISSUES"];

// ── Reading Meta ─────────────────────────────────────────────────────────────────────────────────

export type AdSpendReading = { name: string | null; currency: string; timeZone: string; rows: AdSpendDayRow[] };

const failed = (reason: string): { ok: false; reason: string; refused: boolean } => ({ ok: false, reason, refused: false });
const recordOf = (value: unknown) => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const textOf = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);

/** How Meta can tie an order to an ad: a click in the last 7 days, or only having seen or watched it in the last day. */
const META_WINDOWS = ["7d_click", "1d_view", "1d_ev"] as const;

/**
 * The orders Meta counts on one line that came AFTER A CLICK: the only ones whose link the store can hold. Meta's plain
 * count adds buyers who saw the ad and never clicked it, and beside the store's that reads as a broken link. A line that
 * lists no purchase brought none; a purchase Meta ties to the ad in no way it was asked about is not understood.
 */
function metaOrdersOf(actions: unknown): number {
  if (!Array.isArray(actions)) return 0;
  const bought = actions.map(recordOf).find((action) => action.action_type === "purchase");
  if (!bought) return 0;
  if (!META_WINDOWS.some((window) => window in bought)) return Number.NaN;
  const count = Number(bought["7d_click"] ?? 0);
  return Number.isInteger(count) && count >= 0 ? count : Number.NaN;
}

function spendHourOf(entry: unknown): MetaSpendHour | null {
  const row = recordOf(entry);
  const campaignId = textOf(row.campaign_id);
  const day = textOf(row.date_start);
  const hour = hourOfMetaBucket(row.hourly_stats_aggregated_by_advertiser_time_zone);
  const spend = Number(row.spend);
  const orders = metaOrdersOf(row.actions);
  if (!campaignId || !day || !/^\d{4}-\d{2}-\d{2}$/.test(day) || hour === null || !Number.isFinite(spend) || spend < 0 || Number.isNaN(orders)) return null;
  return { campaignId, campaignName: textOf(row.campaign_name) ?? "A campaign with no name", objective: textOf(row.objective), day, hour, orders, spend };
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
  const fields = "campaign_id,campaign_name,objective,spend,actions";
  const every = encodeURIComponent(JSON.stringify([{ field: "campaign.effective_status", operator: "IN", value: SPENT_STATUSES }]));
  const windows = encodeURIComponent(JSON.stringify(META_WINDOWS));
  const base = `act_${accountId}/insights?level=campaign&fields=${fields}&action_attribution_windows=${windows}&time_increment=1&breakdowns=hourly_stats_aggregated_by_advertiser_time_zone&filtering=${every}&time_range=${range}&limit=${PAGE_SIZE}`;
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

  const whole = await graphGet(`act_${accountId}/insights?fields=spend&time_increment=1&time_range=${range}&limit=100`, token, fetcher);
  if (!whole.ok) return whole;
  if (!Array.isArray(whole.value.data) || textOf(recordOf(whole.value.paging).next)) return failed("Meta answered without the whole spend of each day.");
  const metaDays = new Map<string, number>();
  for (const entry of whole.value.data.map(recordOf)) {
    const day = textOf(entry.date_start);
    const spend = Number(entry.spend);
    if (!day || !Number.isFinite(spend)) return failed("Meta answered with a day's spend Phoenix could not read.");
    metaDays.set(day, spend);
  }
  const wrong = dayThatDoesNotAddUp(hours, metaDays);
  if (wrong) return failed(`Meta's hours do not add up to what it says was spent on ${adDayLabel(wrong)}.`);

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

/** The same figures, or null when Phoenix's own database cannot be read. Never throws. */
export async function readAdCostsOrNull(from: string, to: string): Promise<AdCosts | null> {
  try {
    return await loadAdCosts(from, to);
  } catch (error) {
    logWarning("The Satoslim ad costs could not be read for the dashboard", { error, labels: { event: "satoslim_ad_spend_read_failed" } });
    return null;
  }
}

/** For the dashboard, from the SAVED days. It never calls Meta and never throws. */
export async function readSatoslimAdSpendView(from: string, to: string): Promise<AdSpendView> {
  const now = Date.now();
  const earlier = periodBefore(from, to);
  try {
    const [costs, before, accounts] = await Promise.all([loadAdCosts(from, to), earlier ? loadAdCosts(earlier.from, earlier.to) : null, loadAdSpendAccounts()]);
    return adSpendView({ accounts, askedFrom: from, askedTo: to, before, costs, now });
  } catch (error) {
    logWarning("The Satoslim ad costs could not be read for the dashboard", { error, labels: { event: "satoslim_ad_spend_read_failed" } });
    return adSpendView({ accounts: null, askedFrom: from, askedTo: to, before: null, costs: null, now });
  }
}

/** When the store's orders were last copied into Phoenix, or null when they never were. */
async function loadOrdersCopiedAt(): Promise<string | null> {
  const { data, error } = await getSupabaseAdmin().from("satoslim_order_sync_state").select("last_success_at").eq("id", 1).maybeSingle();
  if (error) throw new Error(`The Satoslim order copy could not be read: ${error.message}`);
  return textOf(data?.last_success_at);
}

// ── Telling the Super Admin (Telegram only — never email) ────────────────────────────────────────

async function loadAlertedOn(): Promise<Map<string, string>> {
  const { data, error } = await getSupabaseAdmin().from("satoslim_ad_spend_alerts").select("campaign_id, alerted_on");
  if (error) throw new Error(`The ad spend alerts could not be read: ${error.message}`);
  return new Map((data ?? []).map((row) => [row.campaign_id as string, row.alerted_on as string]));
}

/** `campaign_id` holds the alert's key: a campaign's Meta number, or "account:" and an ad account's. */
async function saveAlertedOn(keys: string[], today: string, at: string): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from("satoslim_ad_spend_alerts")
    .upsert(keys.map((key) => ({ alerted_at: at, alerted_on: today, campaign_id: key })), { onConflict: "campaign_id" });
  if (error) throw new Error(`The ad spend alerts could not be recorded: ${error.message}`);
}

const telegram = {
  chats: resolveAdminTelegramChatIds,
  /** True when the chat took the message. */
  send: async (chatId: string, message: string) =>
    !(await sendTelegramNotification({ actionUrl: "/admin/satoslim", chatId, keepParagraphs: true, message, title: AD_ALERT_TITLE })).skipped,
};

/** Sends the alerts and answers the keys of those that reached at least one of the Super Admin's chats. Never throws. */
export async function deliverAdAlerts(alerts: AdSpendAlert[], door: typeof telegram = telegram): Promise<string[]> {
  const sent: string[] = [];
  const lost = (error: unknown) => logWarning("A Satoslim ad spend alert could not be delivered", { error, labels: { event: "satoslim_ad_spend_alert_failed" } });
  try {
    const chatIds = await door.chats();
    for (const { keys, text } of adAlertMessages(alerts)) {
      let reached = false;
      for (const chatId of chatIds) {
        try {
          if (await door.send(chatId, text)) reached = true;
        } catch (error) {
          lost(error);
        }
      }
      if (reached) sent.push(...keys);
    }
  } catch (error) {
    lost(error);
  }
  return sent;
}

// ── The hourly run ───────────────────────────────────────────────────────────────────────────────

export type AdSpendDeps = {
  token: () => string | null;
  production: () => boolean;
  now: () => Date;
  accounts: () => Promise<Array<AdSpendAccountRow & { heldTo: string | null }>>;
  read: (accountId: string, from: string, to: string, token: string) => Promise<MetaReading<AdSpendReading>>;
  save: (accountId: string, from: string, to: string, at: string, reading: AdSpendReading) => Promise<number>;
  saveFailure: (accountId: string, at: string, reason: string) => Promise<void>;
  costs: (from: string, to: string) => Promise<AdCosts>;
  ordersCopiedAt: () => Promise<string | null>;
  alertedOn: () => Promise<Map<string, string>>;
  saveAlerted: (keys: string[], today: string, at: string) => Promise<void>;
  /** The keys of the alerts that were really sent. */
  deliver: (alerts: AdSpendAlert[]) => Promise<string[]>;
};

const realDeps: AdSpendDeps = {
  accounts: loadAdSpendAccounts,
  alertedOn: loadAlertedOn,
  costs: loadAdCosts,
  deliver: (alerts) => deliverAdAlerts(alerts),
  now: () => new Date(),
  ordersCopiedAt: loadOrdersCopiedAt,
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
 * One hourly run. `days` reads one chosen range instead of the last ten days (loading the past, by hand), and says
 * nothing on Telegram. It THROWS only when Phoenix's own database fails, and only after every account had its turn: a Meta
 * failure is recorded and shown.
 */
export async function runSatoslimAdSpend(options: { days?: { from: string; to: string } } = {}, overrides: Partial<AdSpendDeps> = {}): Promise<AdSpendResult> {
  const deps: AdSpendDeps = { ...realDeps, ...overrides };
  const token = deps.token();
  if (!token) return { ran: false, reason: "not connected" };
  if (!deps.production()) return { ran: false, reason: "production only" };

  const now = deps.now();
  const at = now.toISOString();
  const today = cairoToday(now);
  const accounts = await deps.accounts();
  const held = new Map(accounts.map((account) => [account.accountId, account.heldTo]));

  const readings = await Promise.all(
    SATOSLIM_META_AD_ACCOUNTS.map(async ({ id }) => {
      const window = options.days ?? spendWindow(held.get(id) ?? null, today);
      const reading = await deps.read(id, window.from, window.to, token).catch((error: unknown) => {
        logWarning("A Satoslim ad account's spend could not be worked out", { error, labels: { event: "satoslim_ad_spend_unreadable" } });
        return failed("Phoenix could not work out Meta's answer.");
      });
      return { id, window, reading };
    }),
  );
  let accountsRead = 0;
  let daysSaved = 0;
  const notSaved: unknown[] = [];
  for (const { id, window, reading } of readings) {
    const account = accounts.find((row) => row.accountId === id);
    try {
      if (reading.ok) {
        daysSaved += await deps.save(id, window.from, window.to, at, reading.value);
        accountsRead += 1;
        if (account) Object.assign(account, { lastError: null, lastReadAt: at });
      } else {
        if (account) account.lastError = reading.reason;
        await deps.saveFailure(id, at, reading.reason);
      }
    } catch (error) {
      notSaved.push(error);
    }
  }

  let alertsSent = 0;
  const hour = cairoHour(now);
  if (!options.days && hour >= AD_ALERT_HOURS.from && hour <= AD_ALERT_HOURS.to) {
    const to = shiftDay(today, -1);
    const from = shiftDay(today, -AD_ALERT_DAYS);
    const [recent, base, alertedOn, ordersCopiedAt] = await Promise.all([deps.costs(from, to), deps.costs(shiftDay(today, -AD_ALERT_BASE_DAYS), to), deps.alertedOn(), deps.ordersCopiedAt()]);
    const alerts = [
      ...adAccountAlerts({ accounts, alertedOn, now: now.getTime(), today }),
      ...adSpendAlerts({ alertedOn, base, from, now: now.getTime(), ordersCopiedAt, recent, to, today }),
    ];
    const sent = alerts.length > 0 ? await deps.deliver(alerts) : [];
    if (sent.length > 0) await deps.saveAlerted(sent, today, at);
    alertsSent = sent.length;
  }
  if (notSaved.length > 0) throw notSaved[0];
  return { accountsFailed: readings.length - accountsRead, accountsRead, alertsSent, daysSaved, ran: true };
}
