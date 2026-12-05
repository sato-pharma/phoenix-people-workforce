import { logError } from "@/lib/observability/log";
import { sendTelegramNotification } from "@/lib/notifications/telegram";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * The one standing admin who receives a copy of EVERY automated email the system sends, as a
 * Telegram message (mirrorEmailToAdminTelegram below). Until 2026-11-06 he was also blind-copied on
 * the mail itself; the owner stopped that ("Stop the BCC copies" — the copies taught Yahoo that
 * satopharma.com mail is junk), so the Telegram mirror is now his only copy of an automated email —
 * except a job offer, which blind-copies him again on its own (owner, 2026-11-10, offers/owner-copy.ts).
 * The address is still the offers' Reply-To and the Sato composer's, so it is declared once here.
 */
export const ADMIN_STANDING_EMAIL = "omar.anwar@satopharma.com";

export type AdminMirrorEmail = {
  subject: string;
  to?: string[];
  cc?: string[];
  text?: string | null;
  html?: string | null;
};

const PREVIEW_MAX = 500;
const MAX_RECIPIENTS_SHOWN = 5;
const ADMIN_CHAT_TTL_MS = 5 * 60_000;

/**
 * Drops every `<tag>…</tag>` block with what is inside it, close tag written any way (`</script >`).
 * A walk rather than `/<style[\s\S]*?<\/style>/`: that lazy scan runs to the end of the mail from
 * every `<style` it meets, which is quadratic on a body holding many of them and no close.
 */
function dropBlocks(html: string, tag: "script" | "style"): string {
  const open = new RegExp(`<${tag}`, "gi");
  const close = new RegExp(`</${tag}`, "gi");
  let kept = "";
  let at = 0;
  for (;;) {
    open.lastIndex = at;
    const start = open.exec(html);
    if (!start) break;
    close.lastIndex = start.index + start[0].length;
    const end = close.exec(html);
    if (!end) break;
    const shut = html.indexOf(">", end.index + end[0].length);
    if (shut < 0) break;
    kept += `${html.slice(at, start.index)} `;
    at = shut + 1;
  }
  return kept + html.slice(at);
}

// The result is the Telegram message's plain text (sendMessage carries no parse_mode), never HTML.
function stripHtml(html: string): string {
  const blockless = dropBlocks(dropBlocks(html, "style"), "script");
  // Every tag ends at a `>`, so the tail after the last one holds none. Leaving it out of the scan
  // is the same result, and stops `/<[^>]+>/` re-reading that tail to the end once per `<` in it.
  const lastTag = blockless.lastIndexOf(">") + 1;
  return (blockless.slice(0, lastTag).replace(/<[^>]+>/g, " ") + blockless.slice(lastTag))
    .replace(/&nbsp;/gi, " ")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#39;/gi, "'")
    .replace(/&quot;/gi, '"')
    // LAST, so `&amp;lt;` reads as the text `&lt;`, never as a second decode.
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Pure builder for the Telegram twin of an email: a short "To: … / preview" body the admin can
 * read at a glance. No IO — unit-tested directly so the formatting is covered without ever
 * touching the network or the database.
 */
export function buildAdminMirrorMessage(email: AdminMirrorEmail): { title: string; message: string } {
  const recipients = [...(email.to ?? []), ...(email.cc ?? [])]
    .map((recipient) => (recipient ?? "").trim())
    .filter(Boolean);
  const shown = recipients.slice(0, MAX_RECIPIENTS_SHOWN).join(", ");
  const more =
    recipients.length > MAX_RECIPIENTS_SHOWN ? ` (+${recipients.length - MAX_RECIPIENTS_SHOWN} more)` : "";

  const rawPreview =
    email.text && email.text.trim().length > 0 ? email.text : email.html ? stripHtml(email.html) : "";
  const normalizedPreview = rawPreview.replace(/\s+/g, " ").trim();
  const preview =
    normalizedPreview.length > PREVIEW_MAX ? `${normalizedPreview.slice(0, PREVIEW_MAX)}…` : normalizedPreview;

  const message = [
    recipients.length > 0 ? `To: ${shown}${more}` : null,
    preview.length > 0 ? preview : null,
  ]
    .filter(Boolean)
    .join("\n\n");

  return { message, title: email.subject?.trim() || "Phoenix email" };
}

let adminChatCache: { at: number; chatIds: string[] } | null = null;

/**
 * The standing admin's connected Telegram chats. Exported so every channel that mirrors to him
 * resolves the SAME person: this module's whole reason for declaring ADMIN_STANDING_EMAIL once is
 * that two channels must never drift to two different recipients, and the WhatsApp conversation
 * mirror is now a second such channel.
 */
export async function resolveAdminTelegramChatIds(): Promise<string[]> {
  const now = Date.now();
  if (adminChatCache && now - adminChatCache.at < ADMIN_CHAT_TTL_MS) return adminChatCache.chatIds;

  const supabase = getSupabaseAdmin();
  const { data: employees, error: employeesError } = await supabase
    .from("employees")
    .select("hr_id")
    .ilike("work_email", ADMIN_STANDING_EMAIL)
    .limit(1);
  if (employeesError) throw employeesError;

  const hrId = (employees?.[0] as { hr_id?: string | null } | undefined)?.hr_id ?? null;
  if (!hrId) {
    adminChatCache = { at: now, chatIds: [] };
    return [];
  }

  const { data: connections, error: connectionsError } = await supabase
    .from("telegram_connections")
    .select("telegram_chat_id")
    .eq("hr_id", hrId)
    .eq("status", "connected");
  if (connectionsError) throw connectionsError;

  const chatIds = ((connections ?? []) as Array<{ telegram_chat_id?: string | number | null }>)
    .map((row) => String(row.telegram_chat_id ?? "").trim())
    .filter(Boolean);

  adminChatCache = { at: now, chatIds };
  return chatIds;
}

/**
 * A DROPPED CONNECTION IS RETRIED; TELEGRAM'S OWN ANSWER IS NOT (5 Dec 2026).
 *
 * The mirror used to try once. Every one of its 23 failures on production from 3 Oct to 5 Dec 2026
 * was undici's bare `TypeError: fetch failed`: the request never got an answer from Telegram at all.
 * None was Telegram refusing a message. Each one lost that email's only copy for good. The retrying
 * Telegram queue (`notification_deliveries`) went through the same drops in the same window: 27,085
 * sent, 19 of them saved by a retry, 3 lost. 14 of the mirror's 23 were one-off drops, with no other
 * Telegram send needing a retry within ten minutes either side. A fresh connection a few seconds
 * later is what saves those. The other nine fell inside two longer Telegram outages (12 Oct, 19 Nov),
 * which these few seconds cannot outlast.
 *
 * Only `fetch failed` is retried. A timeout may already have delivered the message, and a refusal
 * ("chat not found", a bad token) gives the same answer every time. A drop after the request went out
 * can rarely deliver a copy twice. A second copy is better than none.
 * The waits cost nothing: the one caller fires this with `void` once the email has gone.
 */
export const MIRROR_RETRY_DELAYS_MS: readonly number[] = [2_000, 10_000];

/** True when the send never got an answer from Telegram — undici's own `fetch failed`. */
export function isTelegramConnectionDrop(error: unknown): boolean {
  return error instanceof Error && error.message.trim().toLowerCase() === "fetch failed";
}

/**
 * The reason undici keeps in `cause` (`ECONNRESET read ECONNRESET`, `UND_ERR_SOCKET other side
 * closed`, `ENOTFOUND …`). The logged row used to keep only "fetch failed", which names none of them,
 * so the 23 rows above could not say WHY. It now rides in a label, at the front of the row's stack.
 */
export function connectionDropReason(error: unknown): string | null {
  const cause = error instanceof Error ? (error as Error & { cause?: unknown }).cause : null;
  if (!cause || typeof cause !== "object") return null;
  const { code, message } = cause as { code?: unknown; message?: unknown };
  const reason = [code, message]
    .filter((part): part is string => typeof part === "string" && part.trim() !== "")
    .join(" ")
    .trim();
  return reason === "" ? null : reason.slice(0, 200);
}

type MirrorCopy = { chatId: string; message: string; title: string };

/**
 * One chat's copy: the first send, then one more per entry in MIRROR_RETRY_DELAYS_MS while the
 * connection keeps dropping. Never throws; a copy that never got through comes back with its last error
 * for the caller to log. `send` and `sleep` are injectable so a test drives every branch without the
 * network or a real wait.
 */
export async function sendMirrorCopy(
  copy: MirrorCopy,
  deps: { send?: (copy: MirrorCopy) => Promise<unknown>; sleep?: (ms: number) => Promise<void> } = {},
): Promise<{ attempts: number; ok: true } | { attempts: number; error: unknown; ok: false }> {
  // Called by name, never passed as a value: the notification type registry finds a Telegram send by
  // reading `sendTelegramNotification(` (tests/notification-type-registry.test.ts, UNTYPED_SENDS).
  const send = deps.send ?? ((sent: MirrorCopy) => sendTelegramNotification(sent));
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  let attempts = 0;
  for (;;) {
    attempts += 1;
    try {
      await send(copy);
      return { attempts, ok: true };
    } catch (error) {
      const delay = MIRROR_RETRY_DELAYS_MS[attempts - 1];
      if (delay === undefined || !isTelegramConnectionDrop(error)) return { attempts, error, ok: false };
      await sleep(delay);
    }
  }
}

/**
 * The standing admin's copy of every automated email: after an email has been dispatched, send him
 * a Telegram copy (the mail BCC that used to accompany it stopped on 2026-11-06). Best-effort by design —
 *
 *  • Fire-and-forget (never awaited into the email result) and it can NEVER throw: a Telegram
 *    outage, a missing bot token, or an unconnected admin must not affect the email that just
 *    went out. Every failure is swallowed and logged.
 *  • A dropped connection is tried again (sendMirrorCopy above); a refusal is logged at once.
 *  • It only ever runs for a live, just-sent email — it never re-sends history.
 *  • Payslip mail never reaches the email send path at all (it is hard-blocked upstream), so no
 *    payslip content can ever be mirrored here.
 */
export async function mirrorEmailToAdminTelegram(email: AdminMirrorEmail): Promise<void> {
  try {
    const chatIds = await resolveAdminTelegramChatIds();
    if (chatIds.length === 0) return;
    const { message, title } = buildAdminMirrorMessage(email);
    for (const chatId of chatIds) {
      const outcome = await sendMirrorCopy({ chatId, message, title });
      if (outcome.ok) continue;
      logError("Admin Telegram email-mirror: send failed", {
        labels: { event: "admin_telegram_mirror_send_failed", attempts: outcome.attempts, cause: connectionDropReason(outcome.error) },
        error: outcome.error,
      });
    }
  } catch (error) {
    logError("Admin Telegram email-mirror: could not resolve or deliver", {
      labels: { event: "admin_telegram_mirror_error" },
      error,
    });
  }
}
