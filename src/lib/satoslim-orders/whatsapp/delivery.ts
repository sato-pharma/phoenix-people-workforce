import { isProductionRuntime } from "@/config/system-settings";
import { resolveAdminTelegramChatIds } from "@/lib/email/admin-telegram-mirror";
import { sendTelegramNotification } from "@/lib/notifications/telegram";
import { logInfo, logWarning } from "@/lib/observability/log";
import { fetchAllRows } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import {
  matchUndeliveredChats,
  refusalsToAlert,
  SATOSLIM_TEAM_ALERT_REFUSED_MIN,
  SATOSLIM_UNDELIVERED_LOOKBACK_MS,
  SATOSLIM_UNDELIVERED_MATCH_MS,
  teamAlertOrderNumber,
  undeliveredAlertMessage,
  undeliveredAlertTitle,
  type SatoslimDeliveryChat,
  type SatoslimRefusedMessage,
} from "./delivery-shape";
import { SATOSLIM_ALERT_TEMPLATE } from "./rules";
import { loadSatoslimSettings } from "./store";

/**
 * Marks the Satoslim chats whose confirmation Meta refused after accepting it, and tells the Super Admin by Telegram.
 * Rules: ./delivery-shape.ts. Run by /api/cron/satoslim-orders-sync every two minutes, after the greetings, so a
 * refusal that arrives seconds after its send is caught on the next run.
 *
 * Meta's refusal reaches Phoenix only as a status tick, which the webhook files on the message in the WhatsApp inbox
 * (`whatsapp_inbox_messages.status = 'failed'`); this reads it from there. Never throws: a failure here is logged and
 * the sync goes on. The mark is a conditional write (still "sent", still no reply), so a buyer who answered meanwhile
 * is never marked. 🔴 TELEGRAM ONLY, NEVER EMAIL, AND ONLY IN PRODUCTION; the time of the last alert is kept on the
 * settings row (`undelivered_alert_at`) and set only once Telegram took the message.
 */

const INBOX = "whatsapp_inbox_messages";
const CONVERSATIONS = "satoslim_whatsapp_conversations";
const SETTINGS = "satoslim_whatsapp_settings";

export type SatoslimUndeliveredRun = { refused: number; marked: number; alerted: boolean; teamAlertsRefused: number };

type RefusedTeamAlert = SatoslimRefusedMessage & { payload: unknown };

export async function flagUndeliveredSatoslimConfirmations(now: Date = new Date()): Promise<SatoslimUndeliveredRun> {
  const run: SatoslimUndeliveredRun = { alerted: false, marked: 0, refused: 0, teamAlertsRefused: 0 };
  try {
    const supabase = getSupabaseAdmin();
    const settings = await loadSatoslimSettings();
    const since = new Date(now.getTime() - SATOSLIM_UNDELIVERED_LOOKBACK_MS).toISOString();
    // Every refusal of the week, paged: an outage of several days can pass any one page.
    const refused = await fetchAllRows<SatoslimRefusedMessage>(
      () =>
        supabase
          .from(INBOX)
          .select("contact_wa_id, sent_at, failure_detail")
          .eq("direction", "outbound")
          .eq("template_name", settings.templateName)
          .eq("status", "failed")
          .gte("sent_at", since),
      "id",
    );
    run.refused = refused.length;
    // The alerts to the team's line, refused the same way: the buyer who asked for a person waits for nobody.
    const teamRefused = await fetchAllRows<RefusedTeamAlert>(
      () =>
        supabase
          .from(INBOX)
          .select("contact_wa_id, sent_at, failure_detail, payload")
          .eq("direction", "outbound")
          .eq("template_name", SATOSLIM_ALERT_TEMPLATE.name)
          .eq("status", "failed")
          .gte("sent_at", since),
      "id",
    );
    run.teamAlertsRefused = teamRefused.length;
    if (refused.length === 0) {
      if (teamRefused.length > 0) run.alerted = await alertIfDue([], teamRefused, now);
      return run;
    }

    const numbers = [...new Set(refused.map((message) => message.contact_wa_id).filter((waId): waId is string => Boolean(waId)))];
    const chats: SatoslimDeliveryChat[] = [];
    for (let start = 0; start < numbers.length; start += 100) {
      const { data, error } = await supabase
        .from(CONVERSATIONS)
        .select("id, wa_id, status, last_inbound_at, template_sent_at")
        .eq("status", "sent")
        .is("last_inbound_at", null)
        .gte("template_sent_at", new Date(new Date(since).getTime() - SATOSLIM_UNDELIVERED_MATCH_MS).toISOString())
        .in("wa_id", numbers.slice(start, start + 100));
      if (error) throw new Error(error.message);
      chats.push(...((data ?? []) as SatoslimDeliveryChat[]));
    }

    for (const mark of matchUndeliveredChats(chats, refused)) {
      const { data, error } = await supabase
        .from(CONVERSATIONS)
        .update({ failure: mark.failure, status: "failed" })
        .eq("id", mark.id)
        .eq("status", "sent")
        .is("last_inbound_at", null)
        .select("id");
      if (error) {
        logWarning("A refused Satoslim confirmation could not be marked", { context: { code: error.code ?? null }, labels: { event: "satoslim_whatsapp_undelivered_mark_failed" } });
        continue;
      }
      if ((data ?? []).length > 0) run.marked += 1;
    }

    run.alerted = await alertIfDue(refused, teamRefused, now);
    if (run.marked > 0 || run.alerted) {
      logInfo("Refused Satoslim confirmations marked", { context: { ...run }, labels: { event: "satoslim_whatsapp_undelivered" } });
    }
  } catch (error) {
    logWarning("Refused Satoslim confirmations could not be checked", { error, labels: { event: "satoslim_whatsapp_undelivered_failed" } });
  }
  return run;
}

async function alertIfDue(refused: SatoslimRefusedMessage[], teamRefused: RefusedTeamAlert[], now: Date): Promise<boolean> {
  if (!isProductionRuntime()) return false;
  const supabase = getSupabaseAdmin();
  const { data: row, error } = await supabase.from(SETTINGS).select("undelivered_alert_at").eq("id", 1).maybeSingle();
  if (error || !row) return false;
  const lastAlertAt = (row as { undelivered_alert_at: string | null }).undelivered_alert_at;
  const toAlert = refusalsToAlert(refused, lastAlertAt, now);
  const teamToAlert = refusalsToAlert(teamRefused, lastAlertAt, now, SATOSLIM_TEAM_ALERT_REFUSED_MIN) as RefusedTeamAlert[];
  if (toAlert.length === 0 && teamToAlert.length === 0) return false;

  const chatIds = await resolveAdminTelegramChatIds();
  const message = undeliveredAlertMessage(toAlert, teamToAlert.map((alert) => teamAlertOrderNumber(alert.payload)));
  let reached = false;
  for (const chatId of chatIds) {
    try {
      const sent = await sendTelegramNotification({ actionUrl: toAlert.length > 0 ? "/admin/satoslim/chats?state=Not+delivered" : "/admin/satoslim/chats", chatId, keepParagraphs: true, message, title: undeliveredAlertTitle(toAlert) });
      if (!sent.skipped) reached = true;
    } catch (sendError) {
      logWarning("A refused-confirmation alert was not sent", { error: sendError, labels: { event: "satoslim_whatsapp_undelivered_alert_failed" } });
    }
  }
  if (!reached) return false;
  const { error: saveError } = await supabase.from(SETTINGS).update({ undelivered_alert_at: now.toISOString() }).eq("id", 1);
  if (saveError) logWarning("The refused-confirmation alert time was not saved", { context: { code: saveError.code ?? null }, labels: { event: "satoslim_whatsapp_undelivered_alert_save_failed" } });
  return true;
}
