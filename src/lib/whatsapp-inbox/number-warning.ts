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
// 🔴 A SAVE THAT FAILS AFTER TELEGRAM TOOK THE MESSAGE NEVER SENDS IT AGAIN from the same process: the next run only saves.

import { isProductionRuntime } from "@/config/system-settings";
import { resolveAdminTelegramChatIds } from "@/lib/email/admin-telegram-mirror";
import { sendTelegramNotification } from "@/lib/notifications/telegram";
import { logError, logWarning } from "@/lib/observability/log";
import { fetchAllRowsKeyset } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { graphApiVersion } from "@/lib/whatsapp-inbox/graph";
import { hrHandsetInboxLine, recruitmentInboxLine, whatsAppApprovalsLine } from "@/lib/whatsapp-inbox/lines";

import {
  accountToldOf,
  newsAboutAccount,
  newsAboutNumber,
  NUMBER_WARNING_TITLE,
  numberToldOf,
  numberWarningMessage,
  readingOf,
  type AccountTold,
  type NumberReading,
  type NumberTold,
  type WatchedNumber,
} from "./number-warning-rules";

const READ_TIMEOUT_MS = 8_000;
const DAY_MS = 24 * 60 * 60 * 1000;
const TABLE = "whatsapp_number_health";
const FIELDS = "quality_rating,whatsapp_business_manager_messaging_limit,health_status";

/** The saved row of a company account, beside the rows of its numbers. */
const accountRow = (accountId: string) => `account:${accountId}`;

/** Every company number, the approvals one only once it is set up. */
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

/**
 * What Meta says about one number, or null when it did not answer. Never throws. A refusal (a 4xx) is logged as an error,
 * so the day Meta retires one of these fields this warning does not go quiet without a trace.
 */
export async function readWhatsAppNumber(phoneNumberId: string, token: string, fetcher: typeof fetch = fetch): Promise<NumberReading | null> {
  try {
    const response = await fetcher(`https://graph.facebook.com/${graphApiVersion()}/${encodeURIComponent(phoneNumberId)}?fields=${FIELDS}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(READ_TIMEOUT_MS),
    });
    if (response.ok) return readingOf(await response.json());
    const refused = response.status >= 400 && response.status < 500 && response.status !== 429;
    const labels = { event: "whatsapp_number_read_refused", httpStatus: response.status, phoneNumberId };
    if (refused) logError("Meta refused to say how a WhatsApp number is doing", { labels });
    else logWarning("Meta could not say how a WhatsApp number is doing", { labels });
    return null;
  } catch {
    return null;
  }
}

/**
 * How many different people were sent a message outside an open chat, from these numbers, since `since`. Outside an open
 * chat only a template can be sent. 🔴 META COUNTS WHAT IT DELIVERED, so a message it refused is left out: in the 30 days
 * to 24 Dec 2026 that was 147 of Satoslim's 756. The approvals line keeps its own store. THROWS when a table cannot be
 * read: half a count would read as "far from the limit".
 */
export async function peopleMessagedSince(phoneNumberIds: string[], since: Date): Promise<number> {
  const supabase = getSupabaseAdmin();
  type Sent = { id: string; contact_wa_id: string | null; contact_user_id: string | null };
  const sentFrom = (table: "whatsapp_inbox_messages" | "approvals_whatsapp_messages") =>
    fetchAllRowsKeyset<Sent>(
      () =>
        supabase
          .from(table)
          .select("id,contact_wa_id,contact_user_id")
          .in("phone_number_id", phoneNumberIds)
          .eq("direction", "outbound")
          .not("template_name", "is", null)
          .neq("status", "failed")
          .gte("sent_at", since.toISOString()),
      { cursorColumn: "id", cursorOf: (row) => row.id },
    );
  const sent = (await Promise.all([sentFrom("whatsapp_inbox_messages"), sentFrom("approvals_whatsapp_messages")])).flat();
  return new Set(sent.map((row) => row.contact_wa_id ?? row.contact_user_id).filter(Boolean)).size;
}

/** What he was last told, by row. THROWS when it cannot be read: the run must not guess what he already knows. */
async function loadTold(): Promise<Map<string, unknown>> {
  const { data, error } = await getSupabaseAdmin().from(TABLE).select("phone_number_id,told");
  if (error) throw error;
  return new Map(((data ?? []) as Array<{ phone_number_id: string; told: unknown }>).map((row) => [row.phone_number_id, row.told]));
}

async function saveTold(rowId: string, told: NumberTold | AccountTold, at: string, wasTold: boolean): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from(TABLE)
    .upsert({ phone_number_id: rowId, read_at: at, told, ...(wasTold ? { told_at: at } : {}) }, { onConflict: "phone_number_id" });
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
  load: () => Promise<Map<string, unknown>>;
  save: (rowId: string, told: NumberTold | AccountTold, at: string, wasTold: boolean) => Promise<void>;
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

/** What Telegram took and the database could not save, by row: the next run starts from it, so it is not sent again. */
const takenButNotSaved = new Map<string, NumberTold | AccountTold>();

/** For tests: a fresh process. */
export function forgetTakenWhatsAppWarnings(): void {
  takenButNotSaved.clear();
}

/**
 * One check of every number and every company account. A number Meta did not answer for is left exactly as it was, and one
 * row's failure never stops the others: the first failure is thrown at the end, when everything else has been told.
 */
export async function runWhatsAppNumberWarning(overrides: Partial<WhatsAppNumberWarningDeps> = {}): Promise<WhatsAppNumberWarningResult> {
  const deps = { ...realDeps, ...overrides };
  const token = deps.token();
  if (!token) return { ran: false, reason: "not connected" };
  if (!deps.production()) return { ran: false, reason: "production only" };

  const numbers = deps.numbers();
  const [saved, readings] = await Promise.all([deps.load(), Promise.all(numbers.map((number) => deps.read(number.phoneNumberId, token)))]);
  const now = deps.now();
  const at = now.toISOString();
  const failures: unknown[] = [];
  let told = 0;
  let waiting = 0;

  const lastTold = (rowId: string): unknown => takenButNotSaved.get(rowId) ?? saved.get(rowId) ?? null;
  const settle = async (rowId: string, about: string, news: { sentences: string[]; told: NumberTold | AccountTold }): Promise<void> => {
    try {
      if (news.sentences.length > 0) {
        if (!(await deps.tell(numberWarningMessage(about, news.sentences)))) {
          waiting += 1;
          return;
        }
        told += 1;
        takenButNotSaved.set(rowId, news.told);
      }
      await deps.save(rowId, news.told, at, takenButNotSaved.has(rowId));
      takenButNotSaved.delete(rowId);
    } catch (error) {
      failures.push(error);
    }
  };

  const accounts = new Map<string, Array<{ number: WatchedNumber; reading: NumberReading | null }>>();
  for (const [index, number] of numbers.entries()) {
    const reading = readings[index];
    const row = lastTold(number.phoneNumberId);
    const before = row ? numberToldOf(row) : null;
    // A number Meta did not answer for this time still belongs to the account it was last seen under.
    const accountId = reading?.accountId ?? before?.accountId;
    if (accountId) accounts.set(accountId, [...(accounts.get(accountId) ?? []), { number, reading }]);
    if (reading) await settle(number.phoneNumberId, `${number.label} (${number.displayNumber})`, newsAboutNumber(reading, before));
  }

  for (const [accountId, members] of accounts) {
    const people = await deps.countPeople(members.map((member) => member.number.phoneNumberId), new Date(now.getTime() - DAY_MS)).catch((error) => {
      logWarning("The people messaged on WhatsApp in 24 hours could not be counted", { error, labels: { event: "whatsapp_number_count_failed" } });
      return null;
    });
    const rowId = accountRow(accountId);
    const row = lastTold(rowId);
    const news = newsAboutAccount({
      before: row ? accountToldOf(row) : null,
      carries: members.map((member) => member.number.carries),
      limit: members.map((member) => member.reading?.limit ?? null).find((limit) => limit !== null) ?? null,
      people,
    });
    const names = members.map((member) => member.number.label).join(" and ");
    await settle(rowId, members.length > 1 ? `${names} (they share one limit)` : names, news);
  }

  if (failures.length > 0) throw failures[0];
  return { answered: readings.filter(Boolean).length, asked: numbers.length, ran: true, told, waiting };
}
