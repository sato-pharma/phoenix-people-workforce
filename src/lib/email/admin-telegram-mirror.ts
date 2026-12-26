import crypto from "crypto";

import { isUuid } from "@/lib/http/uuid";
import { logError } from "@/lib/observability/log";
import { editTelegramNotification, sendTelegramNotification } from "@/lib/notifications/telegram";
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

/** The bare address of `Name <a@b.com>` or `a@b.com`, lower-cased. */
function bareAddress(value: string | null | undefined): string {
  const text = String(value ?? "").trim();
  const angled = /<([^<>]+)>\s*$/.exec(text);
  return (angled ? angled[1] : text).trim().toLowerCase();
}

/** Is the standing admin's own address among these recipients (To, Cc and Bcc together)? */
export function emailReachesStandingAdmin(addresses: ReadonlyArray<string | null | undefined>): boolean {
  const admin = ADMIN_STANDING_EMAIL.toLowerCase();
  return addresses.some((address) => bareAddress(address) === admin);
}

export type AdminMirrorEmail = {
  subject: string;
  to?: string[];
  cc?: string[];
  /**
   * Shown in the copy since 21 Dec 2026. A fan-out moves every real recipient into Bcc behind one visible
   * To (care.phx@), so a copy that showed only To and Cc read the same for every team it went to — eight
   * identical-looking Anti Infective target notices in four minutes that day.
   */
  bcc?: string[];
  text?: string | null;
  html?: string | null;
  /** The email's row in notification_send_reviews, written into its admin_telegram_mirror_copies row. */
  reviewId?: string | null;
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
  // A `<wbr>` is a place an address MAY wrap, never a space in it: "name@satopharma.com" stays whole.
  const blockless = dropBlocks(dropBlocks(html, "style"), "script").replace(/<wbr ?\/?>/gi, "");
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

function cleanRecipients(list: ReadonlyArray<string | null | undefined> | null | undefined): string[] {
  return (list ?? []).map((recipient) => (recipient ?? "").trim()).filter(Boolean);
}

function shownRecipients(recipients: string[]): string {
  const shown = recipients.slice(0, MAX_RECIPIENTS_SHOWN).join(", ");
  const more = recipients.length > MAX_RECIPIENTS_SHOWN ? ` (+${recipients.length - MAX_RECIPIENTS_SHOWN} more)` : "";
  return `${shown}${more}`;
}

/** The email's whole readable body on one line: the text part, else the HTML stripped. */
function mirrorBody(email: AdminMirrorEmail): string {
  const raw = email.text && email.text.trim().length > 0 ? email.text : email.html ? stripHtml(email.html) : "";
  return raw.replace(/\s+/g, " ").trim();
}

function mirrorTitle(email: AdminMirrorEmail): string {
  return email.subject?.trim() || "Phoenix email";
}

/**
 * Pure builder for the Telegram twin of an email: a short "To: … / Bcc: … / preview" body the admin
 * can read at a glance. No IO — unit-tested directly so the formatting is covered without ever
 * touching the network or the database.
 *
 * `fold.sends` above 1 is the same email sent that many times within MIRROR_FOLD_WINDOW_MS; the
 * recipients passed are then all of theirs together, and the message opens by saying so.
 */
export function buildAdminMirrorMessage(email: AdminMirrorEmail, fold?: { sends: number }): { title: string; message: string } {
  const recipients = [...cleanRecipients(email.to), ...cleanRecipients(email.cc)];
  const hidden = cleanRecipients(email.bcc);

  const body = mirrorBody(email);
  const preview = body.length > PREVIEW_MAX ? `${body.slice(0, PREVIEW_MAX)}…` : body;

  const sends = fold?.sends ?? 1;
  const addresses = new Set([...recipients, ...hidden].map(bareAddress)).size;
  const foldLine =
    sends > 1
      ? `This same email went out ${sends} times, to ${addresses} ${addresses === 1 ? "address" : "addresses"} in all.`
      : null;

  const message = [
    foldLine,
    recipients.length > 0 ? `To: ${shownRecipients(recipients)}` : null,
    hidden.length > 0 ? `Bcc: ${shownRecipients(hidden)}` : null,
    preview.length > 0 ? preview : null,
  ]
    .filter(Boolean)
    .join("\n\n");

  return { message, title: mirrorTitle(email) };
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

/** Forgets the cached chats, so a test reads them from its own stand-in tables. */
export function clearAdminTelegramChatCache(): void {
  adminChatCache = null;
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

/** The Telegram message id a send came back with (sendTelegramNotification's providerMessageId), or null. */
function sentMessageId(result: unknown): string | null {
  if (!result || typeof result !== "object") return null;
  const id = (result as { providerMessageId?: unknown }).providerMessageId;
  return typeof id === "string" && id.trim() !== "" ? id.trim() : null;
}

/**
 * One chat's copy: the first send, then one more per entry in MIRROR_RETRY_DELAYS_MS while the
 * connection keeps dropping. Never throws; a copy that never got through comes back with its last error
 * for the caller to log. `send` and `sleep` are injectable so a test drives every branch without the
 * network or a real wait. A copy that went out carries its Telegram message id, so a repeat can be
 * folded into it (deliverAdminMirrorCopy below).
 */
export async function sendMirrorCopy(
  copy: MirrorCopy,
  deps: { send?: (copy: MirrorCopy) => Promise<unknown>; sleep?: (ms: number) => Promise<void> } = {},
): Promise<{ attempts: number; messageId: string | null; ok: true } | { attempts: number; error: unknown; ok: false }> {
  // Called by name, never passed as a value: the notification type registry finds a Telegram send by
  // reading `sendTelegramNotification(` (tests/notification-type-registry.test.ts, UNTYPED_SENDS).
  const send = deps.send ?? ((sent: MirrorCopy) => sendTelegramNotification(sent));
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  let attempts = 0;
  for (;;) {
    attempts += 1;
    try {
      const sent = await send(copy);
      return { attempts, messageId: sentMessageId(sent), ok: true };
    } catch (error) {
      const delay = MIRROR_RETRY_DELAYS_MS[attempts - 1];
      if (delay === undefined || !isTelegramConnectionDrop(error)) return { attempts, error, ok: false };
      await sleep(delay);
    }
  }
}

/**
 * THE SAME EMAIL SENT AGAIN WITHIN TEN MINUTES IS FOLDED INTO THE COPY ALREADY IN HIS CHAT (owner,
 * 21 Dec 2026, "Fix the duplicates").
 *
 * A notice that goes once per team is one email per team: the committed targets upload sends each team
 * the same sentence, To care.phx@ with the team in Bcc. Each email got its own copy, and every copy read
 * the same — 8 Anti Infective and 6 CNS copies between 13:49 and 13:53 Cairo on 21 Dec, the same on
 * 25/30 Oct and 27/28 Nov; 29 word-for-word repeats in the 30 days to 21 Dec.
 *
 * Same chat, same subject and the same WHOLE body (not just the preview) within MIRROR_FOLD_WINDOW_MS of
 * the first copy: the first copy is edited instead of a new message being sent. It then names every
 * recipient so far (the first five of each list, then a count) and opens with how many times the email
 * went out. Nothing is lost: every recipient is still counted. A failed edit is logged and sends nothing
 * new; a first copy that never went out leaves nothing to fold into, so the next one is sent fresh.
 * The window is counted from the FIRST copy, so a later batch starts a new message he will see.
 * Kept in memory: a restart, or a second server, only means one more message, never one fewer.
 */
export const MIRROR_FOLD_WINDOW_MS = 10 * 60_000;

type FoldedCopy = { bcc: string[]; cc: string[]; firstAt: number; messageId: string; sends: number; to: string[] };

export type MirrorFoldState = { chains: Map<string, Promise<void>>; copies: Map<string, FoldedCopy> };

export function createMirrorFoldState(): MirrorFoldState {
  return { chains: new Map(), copies: new Map() };
}

const mirrorFolds = createMirrorFoldState();

/** sha256 of the subject and the whole body: what makes two emails "the same email". */
function mirrorBodyDigest(email: AdminMirrorEmail): string {
  return crypto.createHash("sha256").update(`${mirrorTitle(email)}\n${mirrorBody(email)}`).digest("hex");
}

/** One chat + one subject + one whole body. The recipients are left out: they are what differs. */
export function mirrorFoldKey(chatId: string, email: AdminMirrorEmail): string {
  return `${chatId}:${mirrorBodyDigest(email)}`;
}

function mergeAddresses(kept: string[], added: string[]): string[] {
  const seen = new Set(kept.map(bareAddress));
  const merged = [...kept];
  for (const address of added) {
    const bare = bareAddress(address);
    if (seen.has(bare)) continue;
    seen.add(bare);
    merged.push(address);
  }
  return merged;
}

type MirrorEdit = { chatId: string; messageId: string; message: string; title: string };

type MirrorDeliveryDeps = {
  edit?: (edit: MirrorEdit) => Promise<{ ok: true } | { error: string; ok: false }>;
  now?: () => number;
  send?: (copy: MirrorCopy) => Promise<unknown>;
  sleep?: (ms: number) => Promise<void>;
  state?: MirrorFoldState;
};

export type MirrorDeliveryOutcome =
  | { attempts: number; kind: "sent"; messageId: string | null }
  | { kind: "folded"; messageId: string; sends: number }
  | { error: string; kind: "fold_failed" }
  | { attempts: number; error: unknown; kind: "failed" };

/**
 * One chat's copy of one email: folded into the earlier copy of the same email when there is one,
 * else sent. Copies of the same email wait for each other, so two sent at once cannot both go out
 * fresh. Never throws. Every dependency is injectable for the tests.
 */
export async function deliverAdminMirrorCopy(
  chatId: string,
  email: AdminMirrorEmail,
  deps: MirrorDeliveryDeps = {},
): Promise<MirrorDeliveryOutcome> {
  const state = deps.state ?? mirrorFolds;
  const key = mirrorFoldKey(chatId, email);
  const previous = state.chains.get(key) ?? Promise.resolve();
  const run = previous.then(() => foldOrSend(chatId, email, key, state, deps));
  const settled = run.then(
    () => undefined,
    () => undefined,
  );
  state.chains.set(key, settled);
  try {
    return await run;
  } catch (error) {
    return { attempts: 0, error, kind: "failed" };
  } finally {
    if (state.chains.get(key) === settled) state.chains.delete(key);
  }
}

async function foldOrSend(
  chatId: string,
  email: AdminMirrorEmail,
  key: string,
  state: MirrorFoldState,
  deps: MirrorDeliveryDeps,
): Promise<MirrorDeliveryOutcome> {
  const now = (deps.now ?? Date.now)();
  for (const [heldKey, held] of state.copies) {
    if (now - held.firstAt >= MIRROR_FOLD_WINDOW_MS) state.copies.delete(heldKey);
  }

  const earlier = state.copies.get(key);
  if (earlier) {
    earlier.sends += 1;
    earlier.to = mergeAddresses(earlier.to, cleanRecipients(email.to));
    earlier.cc = mergeAddresses(earlier.cc, cleanRecipients(email.cc));
    earlier.bcc = mergeAddresses(earlier.bcc, cleanRecipients(email.bcc));
    const folded = buildAdminMirrorMessage(
      { bcc: earlier.bcc, cc: earlier.cc, html: email.html, subject: email.subject, text: email.text, to: earlier.to },
      { sends: earlier.sends },
    );
    const edit = deps.edit ?? ((sent: MirrorEdit) => editTelegramNotification(sent));
    const edited = await edit({ chatId, messageId: earlier.messageId, message: folded.message, title: folded.title });
    return edited.ok ? { kind: "folded", messageId: earlier.messageId, sends: earlier.sends } : { error: edited.error, kind: "fold_failed" };
  }

  const { message, title } = buildAdminMirrorMessage(email);
  const outcome = await sendMirrorCopy({ chatId, message, title }, { send: deps.send, sleep: deps.sleep });
  if (!outcome.ok) return { attempts: outcome.attempts, error: outcome.error, kind: "failed" };
  if (outcome.messageId) {
    state.copies.set(key, {
      bcc: cleanRecipients(email.bcc),
      cc: cleanRecipients(email.cc),
      firstAt: now,
      messageId: outcome.messageId,
      sends: 1,
      to: cleanRecipients(email.to),
    });
  }
  return { attempts: outcome.attempts, kind: "sent", messageId: outcome.messageId };
}

/**
 * EVERY EMAIL THE MIRROR HANDLES LEAVES ONE ROW IN admin_telegram_mirror_copies (owner, 21 Dec 2026,
 * "Log Telegram copies").
 *
 * Until then the only answer to "what reached my Telegram?" was an inference from the email log: the mirror
 * kept no record of what it sent, folded, lost or left alone. One row per chat per email: `sent` (the new
 * message's id), `folded` (the message that was edited, and how many emails it now stands for), `failed`,
 * `fold_failed`, or `skipped` with its reason. `send_review_id` joins notification_send_reviews, which holds
 * the recipients and the text; this row keeps no email text, only the subject, a recipient count and, for an
 * email the mirror carried, the fold key's digest. A skipped credential email gets no digest: six digits
 * inside a known template are guessable from one.
 * The record can never cost the copy: it is written after the Telegram call, and a failed insert is logged
 * and dropped.
 */
export const ADMIN_MIRROR_COPIES_TABLE = "admin_telegram_mirror_copies";

export type AdminMirrorSkipReason = "credential" | "admin_already_on_telegram" | "no_connected_chat";

export type AdminMirrorCopyRow = {
  attempts: number | null;
  body_digest: string | null;
  error: string | null;
  outcome: "sent" | "folded" | "failed" | "fold_failed" | "skipped";
  recipient_count: number;
  send_review_id: string | null;
  sends: number | null;
  skip_reason: AdminMirrorSkipReason | null;
  subject: string;
  telegram_chat_id: string | null;
  telegram_message_id: string | null;
};

const ERROR_MAX = 500;

/** Distinct addresses across To, Cc and Bcc. */
function recipientCount(email: Pick<AdminMirrorEmail, "bcc" | "cc" | "to">): number {
  return new Set([...cleanRecipients(email.to), ...cleanRecipients(email.cc), ...cleanRecipients(email.bcc)].map(bareAddress)).size;
}

/** A uuid column refuses anything else, and a refused insert would lose the row, so a malformed id is left out. */
function reviewIdOf(email: Pick<AdminMirrorEmail, "reviewId">): string | null {
  const id = String(email.reviewId ?? "").trim();
  return isUuid(id) ? id : null;
}

/** The error's words, a bot token blanked out, cut to ERROR_MAX. */
function errorText(error: unknown): string {
  const words = error instanceof Error ? error.message : String(error);
  return words.replace(/bot\d+:[A-Za-z0-9_-]+/g, "bot<token>").slice(0, ERROR_MAX);
}

/** Pure: the row for one chat's copy of one email, from what deliverAdminMirrorCopy did. */
export function adminMirrorCopyRow(email: AdminMirrorEmail, chatId: string | null, outcome: MirrorDeliveryOutcome): AdminMirrorCopyRow {
  const row: AdminMirrorCopyRow = {
    attempts: null,
    body_digest: mirrorBodyDigest(email),
    error: null,
    outcome: outcome.kind,
    recipient_count: recipientCount(email),
    send_review_id: reviewIdOf(email),
    sends: null,
    skip_reason: null,
    subject: mirrorTitle(email),
    telegram_chat_id: chatId,
    telegram_message_id: null,
  };
  if (outcome.kind === "sent") return { ...row, attempts: outcome.attempts, sends: 1, telegram_message_id: outcome.messageId };
  if (outcome.kind === "folded") return { ...row, sends: outcome.sends, telegram_message_id: outcome.messageId };
  if (outcome.kind === "fold_failed") return { ...row, error: errorText(outcome.error) };
  return { ...row, attempts: outcome.attempts, error: errorText(outcome.error) };
}

/** Pure: the row for an email the mirror left alone on purpose. No body digest, whatever the reason. */
export function adminMirrorSkipRow(email: AdminMirrorEmail, reason: AdminMirrorSkipReason): AdminMirrorCopyRow {
  return {
    attempts: null,
    body_digest: null,
    error: null,
    outcome: "skipped",
    recipient_count: recipientCount(email),
    send_review_id: reviewIdOf(email),
    sends: null,
    skip_reason: reason,
    subject: mirrorTitle(email),
    telegram_chat_id: null,
    telegram_message_id: null,
  };
}

/** Writes one row. Never throws: a failed write is logged and the copy it describes stands. */
export async function recordAdminMirrorCopy(row: AdminMirrorCopyRow): Promise<void> {
  try {
    const { error } = await getSupabaseAdmin().from(ADMIN_MIRROR_COPIES_TABLE).insert(row);
    if (error) throw error;
  } catch (error) {
    logError("Admin Telegram email-mirror: could not record a copy", {
      labels: { event: "admin_telegram_mirror_record_failed", outcome: row.outcome },
      error,
    });
  }
}

/** The caller's half: an email that gets no copy on purpose still leaves its row. Never throws. */
export async function recordAdminMirrorSkip(email: AdminMirrorEmail, reason: AdminMirrorSkipReason): Promise<void> {
  await recordAdminMirrorCopy(adminMirrorSkipRow(email, reason));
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
 *  • The same email sent again within ten minutes edits the copy he already has instead of adding
 *    another (deliverAdminMirrorCopy above).
 *  • Every outcome leaves its row in admin_telegram_mirror_copies (recordAdminMirrorCopy above), a
 *    missing Telegram connection and a chat lookup that failed included.
 *
 * `deps` is for the tests: the delivery's own (send, edit, clock, fold state) and the chat lookup.
 */
export async function mirrorEmailToAdminTelegram(
  email: AdminMirrorEmail,
  deps: MirrorDeliveryDeps & { resolveChatIds?: () => Promise<string[]> } = {},
): Promise<void> {
  let chatIds: string[];
  try {
    chatIds = await (deps.resolveChatIds ?? resolveAdminTelegramChatIds)();
  } catch (error) {
    logError("Admin Telegram email-mirror: could not resolve or deliver", {
      labels: { event: "admin_telegram_mirror_error" },
      error,
    });
    await recordAdminMirrorCopy(adminMirrorCopyRow(email, null, { attempts: 0, error, kind: "failed" }));
    return;
  }
  if (chatIds.length === 0) {
    await recordAdminMirrorSkip(email, "no_connected_chat");
    return;
  }
  try {
    for (const chatId of chatIds) {
      const outcome = await deliverAdminMirrorCopy(chatId, email, deps);
      await recordAdminMirrorCopy(adminMirrorCopyRow(email, chatId, outcome));
      if (outcome.kind === "fold_failed") {
        logError("Admin Telegram email-mirror: could not fold a repeat into the first copy", {
          labels: { event: "admin_telegram_mirror_fold_failed" },
          error: new Error(outcome.error),
        });
        continue;
      }
      if (outcome.kind !== "failed") continue;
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
