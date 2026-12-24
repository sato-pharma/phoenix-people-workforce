// The WhatsApp number warning (owner, 24 Dec 2026: "Build the warning"): the reads, the saved row and the message.
// What counts as news, and its words, are pure, in ./number-warning-rules.ts.
//
// It runs inside the ten-minute intake job (app/api/cron/recruitment-email-intake), beside the WhatsApp health check, so
// it needs no scheduled job of its own.
//
// 🔴 READ ONLY ON META: one GET per number. The key travels in the Authorization header and nowhere else.
// 🔴 PRODUCTION ONLY. A local server writes production's database and staging holds a copy of it: either one would move
//    the saved row and the real warning would never be told.
// 🔴 TELEGRAM ONLY, TO THE SUPER ADMIN. Never an email.
// 🔴 THE SAVED ROW MOVES ONLY AFTER TELEGRAM TOOK THE MESSAGE. A failed send leaves the row as it was, so the next run
//    finds the same news and tells it.

import { isProductionRuntime } from "@/config/system-settings";
import { resolveAdminTelegramChatIds } from "@/lib/email/admin-telegram-mirror";
import { sendTelegramNotification } from "@/lib/notifications/telegram";
import { logWarning } from "@/lib/observability/log";
import { fetchAllRowsKeyset } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { graphApiVersion } from "@/lib/whatsapp-inbox/graph";
import { hrHandsetInboxLine, recruitmentInboxLine, whatsAppApprovalsLine } from "@/lib/whatsapp-inbox/lines";

import {
  newsAbout,
  NUMBER_WARNING_TITLE,
  numberWarningMessage,
  readingOf,
  toldOf,
  type NumberReading,
  type NumberTold,
  type WatchedNumber,
} from "./number-warning-rules";

const READ_TIMEOUT_MS = 8_000;
const DAY_MS = 24 * 60 * 60 * 1000;
const TABLE = "whatsapp_number_health";
const FIELDS = "quality_rating,whatsapp_business_manager_messaging_limit,health_status";

/** Every company number, the approvals one only once it is set up. The first one of an account speaks for its limit. */
export function watchedWhatsAppNumbers(): WatchedNumber[] {
  const recruitment = recruitmentInboxLine();
  const handset = hrHandsetInboxLine();
  const approvals = whatsAppApprovalsLine();
  return [
    { carries: "Satoslim order confirmations", displayNumber: recruitment.displayNumber, label: recruitment.label, phoneNumberId: recruitment.phoneNumberId },
    { carries: "messages to applicants", displayNumber: handset.displayNumber, label: handset.label, phoneNumberId: handset.phoneNumberId },
    ...(approvals
      ? [{ carries: "approval reminders", displayNumber: "+20 10 40631155", label: "Approvals line", phoneNumberId: approvals.phoneNumberId }]
      : []),
  ];
}

/** What Meta says about one number, or null when it did not answer. Never throws. */
export async function readWhatsAppNumber(phoneNumberId: string, token: string, fetcher: typeof fetch = fetch): Promise<NumberReading | null> {
  try {
    const response = await fetcher(`https://graph.facebook.com/${graphApiVersion()}/${encodeURIComponent(phoneNumberId)}?fields=${FIELDS}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(READ_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    return readingOf(await response.json());
  } catch {
    return null;
  }
}

/**
 * How many different people these numbers started a chat with since `since`. Meta counts people messaged outside an open
 * chat, and outside one only a template can be sent, so the templates it accepted are counted. The approvals line keeps
 * its own store. THROWS when a table cannot be read: half a count would read as "far from the limit".
 */
export async function peopleMessagedSince(phoneNumberIds: string[], since: Date): Promise<number> {
  const supabase = getSupabaseAdmin();
  const from = since.toISOString();
  const [chats, approvals] = await Promise.all([
    fetchAllRowsKeyset<{ id: string; to_wa_id: string | null }>(
      () =>
        supabase
          .from("ats_whatsapp_outbound_messages")
          .select("id,to_wa_id")
          .in("phone_number_id", phoneNumberIds)
          .eq("message_type", "template")
          .eq("ok", true)
          .gte("created_at", from),
      { cursorColumn: "id", cursorOf: (row) => row.id },
    ),
    fetchAllRowsKeyset<{ id: string; contact_wa_id: string | null }>(
      () =>
        supabase
          .from("approvals_whatsapp_messages")
          .select("id,contact_wa_id")
          .in("phone_number_id", phoneNumberIds)
          .eq("direction", "outbound")
          .not("template_name", "is", null)
          .neq("status", "failed")
          .gte("sent_at", from),
      { cursorColumn: "id", cursorOf: (row) => row.id },
    ),
  ]);
  return new Set([...chats.map((row) => row.to_wa_id), ...approvals.map((row) => row.contact_wa_id)].filter(Boolean)).size;
}

/** What he was last told, by number. THROWS when it cannot be read: the run must not guess what he already knows. */
async function loadTold(phoneNumberIds: string[]): Promise<Map<string, NumberTold>> {
  const { data, error } = await getSupabaseAdmin().from(TABLE).select("phone_number_id,told").in("phone_number_id", phoneNumberIds);
  if (error) throw error;
  const rows = new Map<string, NumberTold>();
  for (const row of (data ?? []) as Array<{ phone_number_id: string; told: unknown }>) {
    const told = toldOf(row.told);
    if (told) rows.set(row.phone_number_id, told);
  }
  return rows;
}

async function saveTold(phoneNumberId: string, told: NumberTold, at: string, wasTold: boolean): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from(TABLE)
    .upsert({ phone_number_id: phoneNumberId, read_at: at, told, ...(wasTold ? { told_at: at } : {}) }, { onConflict: "phone_number_id" });
  if (error) throw error;
}

/** Sends one message to the Super Admin's connected Telegram. True only when at least one chat took it. Never throws. */
async function tellSuperAdmin(message: string): Promise<boolean> {
  let reached = false;
  try {
    for (const chatId of await resolveAdminTelegramChatIds()) {
      try {
        const sent = await sendTelegramNotification({ chatId, keepParagraphs: true, message, title: NUMBER_WARNING_TITLE });
        if (!sent.skipped) reached = true;
      } catch (error) {
        logWarning("A WhatsApp number warning was not sent", { error, labels: { event: "whatsapp_number_warning_send_failed" } });
      }
    }
  } catch (error) {
    logWarning("The WhatsApp number warning could not find the Super Admin's Telegram", { error, labels: { event: "whatsapp_number_warning_failed" } });
  }
  return reached;
}

export type WhatsAppNumberWarningDeps = {
  token: () => string | null;
  production: () => boolean;
  now: () => Date;
  numbers: () => WatchedNumber[];
  read: (phoneNumberId: string, token: string) => Promise<NumberReading | null>;
  countPeople: (phoneNumberIds: string[], since: Date) => Promise<number>;
  load: (phoneNumberIds: string[]) => Promise<Map<string, NumberTold>>;
  save: (phoneNumberId: string, told: NumberTold, at: string, wasTold: boolean) => Promise<void>;
  tell: (message: string) => Promise<boolean>;
};

const realDeps: WhatsAppNumberWarningDeps = {
  countPeople: peopleMessagedSince,
  load: loadTold,
  now: () => new Date(),
  numbers: watchedWhatsAppNumbers,
  production: isProductionRuntime,
  read: (phoneNumberId, token) => readWhatsAppNumber(phoneNumberId, token),
  save: saveTold,
  tell: tellSuperAdmin,
  token: () => process.env.WHATSAPP_ACCESS_TOKEN?.trim() || null,
};

export type WhatsAppNumberWarningResult =
  | { ran: false; reason: "not connected" | "production only" }
  | { ran: true; answered: number; asked: number; told: number; waiting: number };

/**
 * One check of every number. It THROWS only when Phoenix's own database cannot be read or written; a number Meta did not
 * answer for is left exactly as it was.
 */
export async function runWhatsAppNumberWarning(overrides: Partial<WhatsAppNumberWarningDeps> = {}): Promise<WhatsAppNumberWarningResult> {
  const deps = { ...realDeps, ...overrides };
  const token = deps.token();
  if (!token) return { ran: false, reason: "not connected" };
  if (!deps.production()) return { ran: false, reason: "production only" };

  const numbers = deps.numbers();
  const ids = numbers.map((number) => number.phoneNumberId);
  const [before, readings] = await Promise.all([deps.load(ids), Promise.all(ids.map((id) => deps.read(id, token)))]);

  const now = deps.now();
  const at = now.toISOString();
  // A number Meta did not answer for this time still belongs to its account, so the same number keeps speaking for it.
  const accountIds = numbers.map((number, index) => readings[index]?.accountId ?? before.get(number.phoneNumberId)?.accountId ?? null);

  let told = 0;
  let waiting = 0;
  for (const [index, number] of numbers.entries()) {
    const reading = readings[index];
    if (!reading) continue;
    const accountId = accountIds[index];
    const speaks = accountId !== null && accountIds.indexOf(accountId) === index;
    const sharing = speaks ? numbers.filter((_, other) => accountIds[other] === accountId) : [];
    const account = speaks
      ? {
          carries: sharing.map((other) => other.carries),
          labels: sharing.map((other) => other.label),
          people: await deps.countPeople(sharing.map((other) => other.phoneNumberId), new Date(now.getTime() - DAY_MS)).catch((error) => {
            logWarning("The people messaged on WhatsApp in 24 hours could not be counted", { error, labels: { event: "whatsapp_number_count_failed" } });
            return null;
          }),
        }
      : null;

    const news = newsAbout({ account, before: before.get(number.phoneNumberId) ?? null, number, reading });
    if (news.sentences.length === 0) {
      await deps.save(number.phoneNumberId, news.told, at, false);
      continue;
    }
    if (await deps.tell(numberWarningMessage(number, news.sentences))) {
      told += 1;
      await deps.save(number.phoneNumberId, news.told, at, true);
    } else {
      waiting += 1;
    }
  }

  return { answered: readings.filter(Boolean).length, asked: numbers.length, ran: true, told, waiting };
}
