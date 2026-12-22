// Satoslim on Meta — "Meta account health": the reads, the saved row and the hourly run.
// The rules (what is watched, what counts as a change, what the dashboard says) are pure, in ./health-shape.ts.
//
// 🔴 READ ONLY. Every call here is a GET on Meta's Graph API with the read-only system user's token
// (META_MARKETING_ACCESS_TOKEN: ads_read, pages_read_engagement, pages_show_list, instagram_basic,
// business_management). Nothing is ever changed on Meta: budgets and switching an ad on or off are the owner's, on
// the Ads Manager screen.
//
// 🔴 THE TOKEN goes in the Authorization header only: never in a URL, never in a log line, and it is scrubbed out of
// any words Meta sends back before they are kept.
//
// 🔴 WITH NO TOKEN THE RESULT IS "not connected": nothing is read, nothing is written, nothing throws, and the
// dashboard says "Not connected" — never a zero. Only production reads Meta, so only production's token decides those
// words: a server that is not production (the spare's dev server) shows production's saved reading as it stands.

import { isProductionRuntime } from "@/config/system-settings";
import { resolveAdminTelegramChatIds } from "@/lib/email/admin-telegram-mirror";
import { sendTelegramNotification } from "@/lib/notifications/telegram";
import { logWarning } from "@/lib/observability/log";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import {
  applyMetaHealthReadings,
  mergePendingAlerts,
  META_HEALTH_ALERT_TITLE,
  metaConnectionOf,
  metaHealthAlertMessages,
  metaHealthView,
  parseMetaHealthAlerts,
  parseMetaHealthSnapshot,
  SATOSLIM_META_AD_ACCOUNTS,
  SATOSLIM_META_PAGE_ID,
  SATOSLIM_META_TOKEN_ENV,
  type MetaAccountReading,
  type MetaAudienceReading,
  type MetaConnection,
  type MetaHealthAlert,
  type MetaHealthReadings,
  type MetaHealthRow,
  type MetaHealthView,
  type MetaReading,
  type MetaRejectedAd,
} from "./health-shape";

const GRAPH_TIMEOUT_MS = 12_000;
/**
 * The Marketing API's own version, apart from WhatsApp's (graphApiVersion): Meta retires a marketing version within a year
 * or so, and v23.0 is already gone. Asked for a retired one, Meta answers as its newest, without a word: naming it keeps
 * the answer the one this code was read against. Its review day is META_ADS_API in src/lib/integrations/registry.ts.
 */
const MARKETING_API_VERSION = "v27.0";
const REASON_MAX = 300;
const TABLE = "satoslim_meta_health";

/** The read-only system user's token, or null when Railway holds none. */
export function metaMarketingToken(): string | null {
  const token = process.env[SATOSLIM_META_TOKEN_ENV]?.trim();
  return token ? token : null;
}

// ── Reading Meta ─────────────────────────────────────────────────────────────────────────────────

/** The one thing a read needs from `fetch`, so the test hands in its own. */
export type MetaFetch = (url: string, init: RequestInit) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function words(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function wholeNumber(value: unknown): number | null {
  const number = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : Number.NaN;
  return Number.isFinite(number) ? Math.round(number) : null;
}

/** Meta's words with the token taken out, should Meta ever echo it back. */
export function scrubMetaToken(message: string, token: string): string {
  const withoutThis = token ? message.split(token).join("[token]") : message;
  return withoutThis.replace(/EAA[A-Za-z0-9_-]{20,}/g, "[token]");
}

/** One GET on the Graph API. Never throws: a failure is a reading that says why. */
export async function graphGet(path: string, token: string, fetcher: MetaFetch): Promise<MetaReading<Record<string, unknown>>> {
  let response: Awaited<ReturnType<MetaFetch>>;
  try {
    response = await fetcher(`https://graph.facebook.com/${MARKETING_API_VERSION}/${path}`, {
      cache: "no-store",
      headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(GRAPH_TIMEOUT_MS),
    });
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    const timedOut = name === "TimeoutError" || name === "AbortError";
    return { ok: false, reason: timedOut ? "Meta did not answer in time." : "Meta could not be reached.", refused: false };
  }
  const body = record(await response.json().catch(() => null));
  const failure = record(body?.error);
  if (!response.ok || failure) {
    const code = wholeNumber(failure?.code);
    const message = scrubMetaToken(words(failure?.message) ?? `Meta answered ${response.status}.`, token).slice(0, REASON_MAX);
    // 190 = the access token is expired, revoked or malformed; 102 = the session behind it is gone.
    return { ok: false, reason: message, refused: code === 190 || code === 102 || response.status === 401 };
  }
  if (!body) return { ok: false, reason: "Meta answered with something Phoenix could not read.", refused: false };
  return { ok: true, value: body };
}

function reasonTitle(key: string): string {
  if (!/^[A-Z0-9_]+$/.test(key)) return key.trim();
  const lower = key.replace(/_+/g, " ").trim().toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

/** Meta's `ad_review_feedback` as plain lines: each reason's title and Meta's own description of it. */
export function metaReviewReasons(feedback: unknown): string[] {
  const reasons: string[] = [];
  const add = (group: unknown) => {
    for (const [key, description] of Object.entries(record(group) ?? {})) {
      const title = reasonTitle(key);
      const detail = words(description);
      const line = detail && detail !== title && detail !== key ? `${title}: ${detail}` : title;
      if (line && !reasons.includes(line)) reasons.push(line);
    }
  };
  const root = record(feedback);
  add(root?.global);
  for (const placement of Object.values(record(root?.placement_specific) ?? {})) add(placement);
  return reasons;
}

async function readAdAccount(id: string, token: string, fetcher: MetaFetch): Promise<MetaAccountReading> {
  const adFields = encodeURIComponent("id,name,effective_status,ad_review_feedback,campaign{name},updated_time");
  const onlyRejected = encodeURIComponent('["DISAPPROVED"]');
  const [status, ads] = await Promise.all([
    graphGet(`act_${id}?fields=name,account_status,disable_reason`, token, fetcher),
    graphGet(`act_${id}/ads?fields=${adFields}&effective_status=${onlyRejected}&limit=100`, token, fetcher),
  ]);

  let adsReading: MetaAccountReading["ads"];
  if (!ads.ok) {
    adsReading = ads;
  } else if (!Array.isArray(ads.value.data)) {
    adsReading = { ok: false, reason: "Meta answered without a list of ads.", refused: false };
  } else {
    const rejected: MetaRejectedAd[] = [];
    for (const entry of ads.value.data) {
      const row = record(entry);
      const adId = words(row?.id);
      // The filter is asked for in the request AND checked here: should Meta ever ignore it, an ad that is running
      // must never be listed as rejected.
      if (!row || !adId || String(row.effective_status ?? "").toUpperCase() !== "DISAPPROVED") continue;
      rejected.push({
        campaign: words(record(row.campaign)?.name),
        id: adId,
        name: words(row.name) ?? "An ad with no name",
        reasons: metaReviewReasons(row.ad_review_feedback),
        updatedAt: words(row.updated_time),
      });
    }
    adsReading = { ok: true, value: { ads: rejected, more: Boolean(words(record(ads.value.paging)?.next)) } };
  }

  return {
    ads: adsReading,
    id,
    status: status.ok
      ? {
          ok: true,
          value: {
            disableReasonCode: wholeNumber(status.value.disable_reason),
            name: words(status.value.name),
            statusCode: wholeNumber(status.value.account_status),
          },
        }
      : status,
  };
}

async function readPage(token: string, fetcher: MetaFetch): Promise<MetaAudienceReading> {
  const page = await graphGet(`${SATOSLIM_META_PAGE_ID}?fields=name,followers_count,fan_count`, token, fetcher);
  if (!page.ok) return page;
  return { ok: true, value: { followers: wholeNumber(page.value.followers_count) ?? wholeNumber(page.value.fan_count), name: words(page.value.name) } };
}

async function readInstagram(token: string, fetcher: MetaFetch): Promise<MetaAudienceReading> {
  const fields = encodeURIComponent("instagram_business_account{username,followers_count}");
  const page = await graphGet(`${SATOSLIM_META_PAGE_ID}?fields=${fields}`, token, fetcher);
  if (!page.ok) return page;
  const account = record(page.value.instagram_business_account);
  if (!account) return { ok: false, reason: "Meta shows no Instagram account linked to the Satoslim page.", refused: false };
  return { ok: true, value: { followers: wholeNumber(account.followers_count), name: words(account.username) } };
}

/** Everything one run reads, side by side. Never throws. */
export async function readSatoslimMetaReadings(token: string, fetcher: MetaFetch = fetch): Promise<MetaHealthReadings> {
  const [accounts, page, instagram] = await Promise.all([
    Promise.all(SATOSLIM_META_AD_ACCOUNTS.map((account) => readAdAccount(account.id, token, fetcher))),
    readPage(token, fetcher),
    readInstagram(token, fetcher),
  ]);
  return { accounts, instagram, page };
}

// ── The saved row (public.satoslim_meta_health, one row) ─────────────────────────────────────────

const COLUMNS = "snapshot, connection, connection_detail, pending_alerts, last_run_at, last_read_at, last_change_at, last_alert_at";

function rowFrom(data: Record<string, unknown> | null): MetaHealthRow {
  return {
    connection: metaConnectionOf(data?.connection),
    connectionDetail: words(data?.connection_detail),
    lastAlertAt: words(data?.last_alert_at),
    lastChangeAt: words(data?.last_change_at),
    lastReadAt: words(data?.last_read_at),
    lastRunAt: words(data?.last_run_at),
    pendingAlerts: parseMetaHealthAlerts(data?.pending_alerts),
    snapshot: parseMetaHealthSnapshot(data?.snapshot),
  };
}

/** The saved row. THROWS when Phoenix's own database cannot be read: the run must not guess what was known. */
export async function loadMetaHealthRow(): Promise<MetaHealthRow> {
  const { data, error } = await getSupabaseAdmin().from(TABLE).select(COLUMNS).eq("id", 1).maybeSingle();
  if (error) throw new Error(`The last Meta reading could not be read: ${error.message}`);
  return rowFrom(record(data));
}

/** Saves the row. THROWS on failure, so the heartbeat records the run as failed. */
export async function saveMetaHealthRow(row: MetaHealthRow): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from(TABLE)
    .upsert(
      {
        connection: row.connection,
        connection_detail: row.connectionDetail,
        id: 1,
        last_alert_at: row.lastAlertAt,
        last_change_at: row.lastChangeAt,
        last_read_at: row.lastReadAt,
        last_run_at: row.lastRunAt,
        pending_alerts: row.pendingAlerts,
        snapshot: row.snapshot,
      },
      { onConflict: "id" },
    );
  if (error) throw new Error(`The Meta reading could not be saved: ${error.message}`);
}

/** For the dashboard: the saved row, or null when it could not be read. Never throws. */
export async function readSatoslimMetaHealth(): Promise<MetaHealthRow | null> {
  try {
    return await loadMetaHealthRow();
  } catch (error) {
    logWarning("The Satoslim Meta health row could not be read for the dashboard", { error, labels: { event: "satoslim_meta_health_read_failed" } });
    return null;
  }
}

/**
 * For the dashboard: what the "Meta account health" section says right now, from the SAVED row. It never calls Meta,
 * and never throws. Only the Super Admin (the one seat that can connect it) is told how. It tells the view whether
 * this server is production, because only production's token decides "Not connected".
 */
export async function readSatoslimMetaHealthView(forSuperAdmin: boolean): Promise<MetaHealthView> {
  return metaHealthView({
    forSuperAdmin,
    now: Date.now(),
    production: isProductionRuntime(),
    row: await readSatoslimMetaHealth(),
    tokenPresent: metaMarketingToken() !== null,
  });
}

// ── Telling the Super Admin (Telegram only — never email) ────────────────────────────────────────

/**
 * Sends the alerts to the Super Admin's connected Telegram. Returns true only when every message reached at least one
 * chat; anything less leaves the alerts waiting for the next run. Never throws.
 */
async function deliverByTelegram(alerts: MetaHealthAlert[]): Promise<boolean> {
  try {
    const chatIds = await resolveAdminTelegramChatIds();
    if (chatIds.length === 0) return false;
    for (const message of metaHealthAlertMessages(alerts)) {
      let reached = false;
      for (const chatId of chatIds) {
        try {
          const sent = await sendTelegramNotification({ actionUrl: "/admin/satoslim", chatId, keepParagraphs: true, message, title: META_HEALTH_ALERT_TITLE });
          if (!sent.skipped) reached = true;
        } catch (error) {
          logWarning("A Satoslim Meta health alert was not sent", { error, labels: { event: "satoslim_meta_health_alert_send_failed" } });
        }
      }
      if (!reached) return false;
    }
    return true;
  } catch (error) {
    logWarning("The Satoslim Meta health alert could not be delivered", { error, labels: { event: "satoslim_meta_health_alert_failed" } });
    return false;
  }
}

// ── The hourly run ───────────────────────────────────────────────────────────────────────────────

export type SatoslimMetaHealthResult =
  | { ran: false; reason: "not connected" | "production only" }
  | {
      ran: true;
      connection: MetaConnection;
      /** Readings Meta answered, of the eight asked for. */
      readingsAnswered: number;
      readingsAsked: number;
      changes: number;
      alertsSent: number;
      alertsWaiting: number;
    };

export type SatoslimMetaHealthDeps = {
  token: () => string | null;
  production: () => boolean;
  now: () => Date;
  read: (token: string) => Promise<MetaHealthReadings>;
  load: () => Promise<MetaHealthRow>;
  save: (row: MetaHealthRow) => Promise<void>;
  deliver: (alerts: MetaHealthAlert[]) => Promise<boolean>;
};

const realDeps: SatoslimMetaHealthDeps = {
  deliver: deliverByTelegram,
  load: loadMetaHealthRow,
  now: () => new Date(),
  production: isProductionRuntime,
  read: (token) => readSatoslimMetaReadings(token),
  save: saveMetaHealthRow,
  token: metaMarketingToken,
};

function answeredOf(readings: MetaHealthReadings): { answered: number; asked: number } {
  const all: Array<MetaReading<unknown>> = [...readings.accounts.flatMap((account) => [account.status, account.ads]), readings.page, readings.instagram];
  return { answered: all.filter((reading) => reading.ok).length, asked: all.length };
}

/**
 * One hourly check. With no token it answers "not connected" and touches nothing. It THROWS only when Phoenix's own
 * database cannot be read or written — a Meta failure is a reading, kept and shown, never a thrown error.
 */
export async function runSatoslimMetaHealthCheck(overrides: Partial<SatoslimMetaHealthDeps> = {}): Promise<SatoslimMetaHealthResult> {
  const deps: SatoslimMetaHealthDeps = { ...realDeps, ...overrides };
  const token = deps.token();
  if (!token) return { ran: false, reason: "not connected" };
  // A local or staging server points at production's database (local) or has no business reading Meta (staging):
  // only production keeps the reading and sends the alert.
  if (!deps.production()) return { ran: false, reason: "production only" };

  const before = await deps.load();
  const readings = await deps.read(token);
  const at = deps.now().toISOString();
  const merged = applyMetaHealthReadings({ at, previous: before.snapshot, previousConnection: before.connection, readings });

  const toSend = mergePendingAlerts(before.pendingAlerts, merged.alerts);
  const delivered = toSend.length > 0 ? await deps.deliver(toSend) : false;

  await deps.save({
    connection: merged.connection,
    // A refusal keeps Meta's own words until Meta answers again, through any run that could not reach Meta at all.
    connectionDetail: merged.connection === "refused" ? (merged.connectionDetail ?? before.connectionDetail) : null,
    lastAlertAt: delivered ? at : before.lastAlertAt,
    lastChangeAt: merged.alerts.length > 0 ? at : before.lastChangeAt,
    lastReadAt: merged.anyRead ? at : before.lastReadAt,
    lastRunAt: at,
    pendingAlerts: delivered ? [] : toSend,
    snapshot: merged.snapshot,
  });

  const { answered, asked } = answeredOf(readings);
  return {
    alertsSent: delivered ? toSend.length : 0,
    alertsWaiting: delivered ? 0 : toSend.length,
    changes: merged.alerts.length,
    connection: merged.connection,
    ran: true,
    readingsAnswered: answered,
    readingsAsked: asked,
  };
}
