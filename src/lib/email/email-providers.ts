// Email provider failover.
//
// Two independent providers, Resend and Brevo. When the first one deterministically does NOT send
// (quota/429, auth), the other takes the message, so mail never stops. WHICH ONE IS FIRST depends on
// the email (owner, 2026-12-24, below). The hard rule that makes this safe against DUPLICATES:
//
//   • A cross-provider hand-off happens ONLY on a "definitely not sent" signal (429/401/402/403),
//     or when the primary ACCEPTED the message and then reported it `failed` (checkAccepted).
//   • An AMBIGUOUS failure (network / timeout / 5xx — the send MIGHT have gone out) NEVER fails
//     over. It is retried on the SAME provider via the outbox, whose per-email dedupe + the
//     provider idempotency key prevent a double send.
//   • The outbox row is the single unit of work; a row marked `sent` is never re-processed.
//
// The layer is INERT until the backup is configured (BREVO_API_KEY): with only Resend present it
// behaves exactly as before — a 429 becomes a RetryableEmailError the outbox retries later.
//
// 🔴 ONE RESEND ACCOUNT, ONE BREVO ACCOUNT — NOTHING ELSE (owner, 2026-11-06: "keep a free Resend
// account as the primary, and one Brevo account in case needed as a fallback").
//
// 🔴 RESEND IS KEPT FOR THE JOB OFFERS; ROUTINE MAIL GOES BY BREVO (owner, 2026-12-24: "Keep Resend for
// offers"). Routine mail is what already leaves from Brevo's own address, phoenix@send.satopharma.com:
//
//   routine          brevo (BREVO_API_KEY) → resend (RESEND_API_KEY)
//   everything else  resend → brevo
//
// "Everything else" is an offer, a letter from hr@, hrbp@ or ceo@ (Brevo would have to change its From)
// and a credential email — a reset code never waits behind a day's notices, and Brevo rewrites links to
// count clicks. Why: Resend's free plan is 3,000 people a month and Phoenix writes to about 4,700, so the
// allowance ran out on 20 Dec 2026 and no offer could leave through it. Offers and letters are ~110 a
// month. The second, third and fourth Resend accounts
// (send2/send3/send4.satopharma.com), the per-module Sales and People accounts
// (sales./people.satopharma.com) and the second Brevo account are RETIRED: their keys may still be
// set on Railway, and this file never reads them. Why: the company's own mail was landing in junk,
// and Phoenix spreading ~245 emails a day across seven sending addresses on six domains was the
// cause found (2026-11-06). Capacity is 100 a day on Resend's free plan plus 300 on Brevo's; an ordinary
// day is about 200 people. Past Brevo's 300 the day's last routine mail goes by Resend. Never add an account back without his word.
//
// Brevo may still put its own verified sender on a message (BREVO_EMAIL_FROM). ONE message type is
// exempt: a JOB OFFER, which by the owner's rule of 2026-10-13 fires from `HR@satopharma.com` or
// `hr@send.satopharma.com` and from nothing else. Brevo holds `send.satopharma.com`, so it sends the
// offer as `hr@send.` (owner, 2026-12-24: "Send from hr@send") — never as phoenix@. An account on any
// other domain still declines the offer (`senderOverrideRefusal`).

import { RetryableEmailError, parseRetryAfter } from "@/lib/email/email-errors";
import { ADMIN_STANDING_EMAIL } from "@/lib/email/admin-telegram-mirror";
import { splitAddressList } from "@/lib/email/receivable-address";
import { findEarlierResendCopy, keyAfterFailedCopy, type ResendSentPage } from "@/lib/email/resend-earlier-copy";
import { JOB_OFFER_SENDER_ADDRESSES, isJobOfferSender, jobOfferSenderOnDomainOf, senderAddressOf } from "@/lib/email/job-offer-sender";

export type PreparedEmailAttachment = {
  content: string;
  /** Set when the HTML draws this part inline with `<img src="cid:…">`. */
  contentId?: string;
  contentType?: string;
  filename: string;
  /** Public https copy, used by a provider that cannot carry a Content-ID. */
  remoteUrl?: string;
};

export type PreparedEmail = {
  attachments?: PreparedEmailAttachment[];
  bcc?: string[];
  cc?: string[];
  /** A reset code, a set-your-password link: never routine mail, so Resend is tried first. */
  credential?: boolean;
  from: string;
  headers?: Record<string, string>;
  html: string;
  idempotencyKey: string;
  /**
   * The module this email belongs to (`origin.module`: "sales", a template category such as "Sales").
   * Carried for the record only: since 2026-11-06 it picks nothing. The order of the two providers is
   * read from the sender (`isRoutineEmail`), never from the module.
   */
  module?: string | null;
  replyTo: string;
  subject: string;
  text: string;
  to: string[];
};

// Coarse per-attempt outcome, deliberately provider-agnostic so Resend and Brevo classify errors
// the same way and the orchestrator can reason about them uniformly.
export type ProviderSendResult =
  // Delivered — stop, record the message id.
  | { outcome: "sent"; id: string }
  // Deterministically NOT sent (quota/auth). Safe to try the next provider (no duplicate risk).
  | { outcome: "failover"; reason: string; retryAfterMs?: number }
  // Ambiguous (may have sent). Retry the SAME provider later — never fail over.
  | { outcome: "retry"; reason: string; retryAfterMs?: number }
  // Hard, deterministic rejection (bad payload). A different provider would reject it too.
  // `refused` = the provider answered 4xx, so the message certainly did not leave.
  | { outcome: "error"; reason: string; refused?: boolean };

// What the provider says, moments after accepting a message, about whether it then went out.
//   failed  → the provider accepted the request but did NOT send it. Safe to hand to the backup:
//             the message never left, so there is nothing to duplicate.
//   settled → it left, or reached a state that is not ours to second-guess (bounced, suppressed).
//   pending → still queued when we stopped asking, or the provider could not be asked. Treated as
//             sent — the same answer every send got before this check existed.
export type AcceptedSendCheck = { state: "failed"; reason: string } | { state: "pending" } | { state: "settled" };

export type EmailProvider = {
  name: string;
  isConfigured(): boolean;
  send(email: PreparedEmail): Promise<ProviderSendResult>;
  /**
   * Optional. Asked only when a backup exists to hand the message to. Resend can answer 200 with
   * an id and then mark the message `failed` a moment later (2026-09-28: every Resend send from
   * 13:00 Cairo onward, a job offer among them), and the 200 alone reads exactly like a delivery.
   */
  checkAccepted?(id: string): Promise<AcceptedSendCheck>;
};

const resendEndpoint = "https://api.resend.com/emails";
const brevoEndpoint = "https://api.brevo.com/v3/smtp/email";
const providerTimeoutMs = 15000;

// Map a non-2xx HTTP status to the coarse outcome class.
//   429/401/402/403 → the request was rejected without sending → safe to fail over.
//   5xx             → server-side/ambiguous → retry the same provider (never fail over).
//   other 4xx       → deterministic hard rejection (bad payload) → terminal.
function classifyErrorStatus(status: number): "failover" | "retry" | "error" {
  if (status === 429 || status === 401 || status === 402 || status === 403) return "failover";
  if (status >= 500) return "retry";
  return "error";
}

/**
 * Resend's attachment shape. `content_id` is what turns a part into an INLINE image the HTML can
 * reach with `<img src="cid:…">`; without it Resend sends the same bytes as a plain file, and the
 * `cid:` reference in the body resolves to nothing.
 */
function resendAttachments(email: PreparedEmail) {
  return email.attachments?.map((att) => ({
    content: att.content,
    content_id: att.contentId,
    content_type: att.contentType,
    filename: att.filename,
  }));
}

/**
 * Brevo has no Content-ID field on `attachment`, so an inline part would arrive as a stray file
 * beside an offer letter whose letterhead still pointed at nothing. Degrade instead of breaking:
 * point the `<img>` back at the public https copy — i.e. exactly the behaviour before inlining —
 * and leave the bytes out of the message. Only the FAILOVER provider is affected; Resend, which
 * sends every offer in practice, carries the real inline part.
 */
export function brevoInlineFallback(email: PreparedEmail): {
  attachments: PreparedEmailAttachment[] | undefined;
  html: string;
} {
  const inline = email.attachments?.filter((att) => att.contentId) ?? [];
  if (inline.length === 0) return { attachments: email.attachments, html: email.html };

  let html = email.html;
  for (const att of inline) {
    // `cid:` values are our own slugs, so a literal split/join is safer here than building a
    // RegExp out of one.
    html = html.split(`cid:${att.contentId}`).join(att.remoteUrl ?? "");
  }
  const rest = email.attachments?.filter((att) => !att.contentId);
  return { attachments: rest && rest.length > 0 ? rest : undefined, html };
}

// Parse a "Name <email@x>" (or bare "email@x") sender into Brevo's structured shape.
function parseSender(from: string): { email: string; name?: string } {
  const match = from.match(/^\s*(.*?)\s*<([^>]+)>\s*$/);
  if (match) return { email: match[2].trim(), name: match[1] || undefined };
  return { email: from.trim() };
}

/**
 * Resend's `reply_to` takes a STRING or an ARRAY of strings. A Reply-To that names two mailboxes
 * (a job offer routes replies to HR and to the owner) MUST go as an array — Resend does not split a
 * single comma-joined string, it would treat the whole value as one malformed address and drop it.
 * One address still goes as a plain string, so existing single-recipient sends are byte-identical.
 */
function resendReplyTo(value: string): string | string[] | undefined {
  const list = splitAddressList(value);
  if (list.length === 0) return undefined;
  return list.length === 1 ? list[0] : list;
}

// Resend's `last_event` values that mean "not decided yet". Anything else is a verdict.
const resendPendingEvents = new Set(["", "queued", "scheduled", "sent"]);

// How long to keep asking, in waits between reads: 3 s in all. A healthy Resend send reads
// `delivered` at the first read, so only a stuck or failed one uses the whole budget. Keep it
// short: the outbox drains up to 10 rows inside ONE 30 s step (scheduled-processing.ts), and the
// busiest five minutes of the week before this shipped queued 7.
export const resendAcceptedCheckDelaysMs = [1000, 2000];

/**
 * Ask Resend whether a message it accepted then went out.
 *
 * 🔴 A 200 from `POST /emails` is NOT a delivery. On 2026-09-28 Resend answered 200 with an id for
 * every send from 13:00 Cairo and marked 52 of the next 56 `failed` — a job offer among them — while
 * Phoenix recorded each as sent and never reached the backup, because the failover above only fires
 * on a REFUSED request. This read closes that: a `failed` verdict hands the message to Brevo.
 *
 * Read-only, and it never throws: any trouble asking (network, 429, a missing key) answers
 * `pending`, which keeps the pre-check behaviour — treat the accepted send as sent.
 */
export async function checkResendAccepted(
  id: string,
  options: {
    /** The key of the account that accepted the message — a Resend id is readable only by its own account. */
    apiKey?: string;
    delaysMs?: number[];
    fetchImpl?: typeof fetch;
    sleep?: (ms: number) => Promise<void>;
  } = {},
): Promise<AcceptedSendCheck> {
  const apiKey = (options.apiKey ?? process.env.RESEND_API_KEY)?.trim();
  if (!apiKey || !id) return { state: "pending" };
  const fetchImpl = options.fetchImpl ?? fetch;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  for (const delay of options.delaysMs ?? resendAcceptedCheckDelaysMs) {
    await sleep(delay);
    let lastEvent = "";
    try {
      const response = await fetchImpl(`${resendEndpoint}/${encodeURIComponent(id)}`, {
        headers: { Authorization: `Bearer ${apiKey}` },
        method: "GET",
        signal: AbortSignal.timeout(providerTimeoutMs),
      });
      if (!response.ok) return { state: "pending" };
      const payload = (await response.json().catch(() => null)) as { last_event?: string } | null;
      lastEvent = String(payload?.last_event ?? "").trim().toLowerCase();
    } catch {
      return { state: "pending" };
    }
    if (lastEvent === "failed") return { reason: "Resend accepted the message, then marked it failed.", state: "failed" };
    if (!resendPendingEvents.has(lastEvent)) return { state: "settled" };
  }
  return { state: "pending" };
}

function readEnv(name: string) {
  return process.env[name]?.trim() || "";
}

/**
 * Brevo's sender override: ONLY THE ADDRESS IS BORROWED — the message keeps its own display name.
 *
 * Owner, 20 Nov 2026: "fix the naming of the pumped emails". `BREVO_EMAIL_FROM` is
 * `Phoenix Workforce <phoenix@send.satopharma.com>`, and until then a full `Name <address>` override
 * was used as written — so on any day Resend's free allowance ran out, every email that reached Brevo
 * arrived named *Phoenix Workforce*: a CEO letter, a Sato composer letter, an interview invitation.
 * Now the verified address underneath changes and the name the reader sees does not. The override's
 * own name is used only when the message carries none.
 *
 * A JOB OFFER borrows only the DOMAIN (owner, 2026-12-24): on `send.satopharma.com` it leaves as
 * `hr@send.satopharma.com`, the second of the two addresses his rule allows, because an account that
 * holds the domain may send as any address on it. On a domain where no allowed address exists the
 * plain override comes back, and `senderOverrideRefusal` declines the message.
 */
export function applySenderOverride(from: string, override: string | undefined): string {
  const value = override?.trim();
  if (!value) return from;
  const overrideSender = parseSender(value);
  const { name } = parseSender(from);
  const offerSender = isJobOfferSender(from) ? jobOfferSenderOnDomainOf(overrideSender.email) : null;
  if (offerSender) return name ? `${name} <${offerSender}>` : offerSender;
  if (!name) return value;
  return `${name} <${overrideSender.email}>`;
}

/**
 * The one message whose From an account may NOT rewrite to an address of its own: a job offer.
 *
 * Owner rule, 2026-10-13 — an offer fires from `HR@satopharma.com` or `hr@send.satopharma.com`,
 * and from nothing else (`job-offer-sender.ts`). The override above exists because a sending
 * domain is verified in only ONE account, so the backup must put its own address on the envelope;
 * for an offer that is exactly the thing the rule forbids. Measured on production 2026-10-13, the
 * backups would have sent `Sato Pharma HR <phoenix@send2.satopharma.com>` and — on Brevo, which
 * overrides the whole header — `Phoenix Workforce <phoenix@send.satopharma.com>`.
 *
 * So the account declines the message instead of rewriting it: `failover`, which is the chain's
 * "deterministically not sent" signal, so the next account is tried and, if none can send as HR,
 * `sendPreparedEmailWithFailover` raises a RETRYABLE error: delayed, never re-branded.
 *
 * Since 2026-12-24 Brevo no longer lands here: it holds `send.satopharma.com`, so the override above
 * gives the offer `hr@send.satopharma.com`. Until then every offer stopped for the rest of the month
 * once Resend's allowance ran out (23 Dec 2026). This stays as the lock for any other domain.
 */
export function senderOverrideRefusal(
  email: PreparedEmail,
  override: string | undefined,
  label: string,
): ProviderSendResult | null {
  const rewritten = applySenderOverride(email.from, override);
  if (rewritten === email.from) return null;
  if (!isJobOfferSender(email.from) || isJobOfferSender(rewritten)) return null;
  return {
    outcome: "failover",
    reason: `${label} would have to send this job offer as ${rewritten} instead of ${email.from}; a job offer fires only from ${JOB_OFFER_SENDER_ADDRESSES.join(" or ")}.`,
  };
}

type AccountLabel = { keyEnv: string; label: string };

function createResendProvider(): EmailProvider {
  const keyEnv = "RESEND_API_KEY";
  const label = "Resend";
  return {
    name: "resend",
    isConfigured() {
      return Boolean(readEnv(keyEnv));
    },
    checkAccepted(id) {
      return checkResendAccepted(id, { apiKey: readEnv(keyEnv) });
    },
    send(email) {
      // Resend sends every message under its own From — it holds both Sato domains.
      return sendViaResend(email, { apiKey: readEnv(keyEnv), from: email.from, keyEnv, label });
    },
  };
}

/** A page of the emails this Resend account was given, newest first — `null` when it does not answer. */
async function readResendSentPage(apiKey: string, after: string): Promise<ResendSentPage> {
  const response = await fetch(`${resendEndpoint}?limit=100${after ? `&after=${encodeURIComponent(after)}` : ""}`, {
    headers: { Authorization: `Bearer ${apiKey}` },
    method: "GET",
    signal: AbortSignal.timeout(providerTimeoutMs),
  });
  return response.ok ? ((await response.json().catch(() => null)) as ResendSentPage) : null;
}

async function sendViaResend(
  email: PreparedEmail,
  account: AccountLabel & { apiKey: string; from: string },
  afterFailedCopy = false,
): Promise<ProviderSendResult> {
  const { apiKey } = account;
  if (!apiKey) return { outcome: "failover", reason: `${account.keyEnv} is missing.` };

  let response: Response;
  try {
    response = await fetch(resendEndpoint, {
      body: JSON.stringify({
        attachments: resendAttachments(email),
        bcc: email.bcc,
        cc: email.cc,
        from: account.from,
        headers: email.headers,
        html: email.html,
        // 🔴 `reply_to`, NOT `replyTo`. This is the raw REST API: only Resend's Node SDK maps the
        // camelCase name across. Resend does not reject `replyTo` — it drops it, answers 200 and
        // sends the mail with NO Reply-To header, so every reply to any Phoenix email went to the
        // From address on the sending subdomain, which has no mailbox, and bounced.
        // An array carries the several mailboxes a job offer replies to; a lone address stays a string.
        reply_to: resendReplyTo(email.replyTo),
        subject: email.subject,
        text: email.text,
        to: email.to,
      }),
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        // Resend dedupes retries with the same key — makes a same-provider retry safe.
        "Idempotency-Key": email.idempotencyKey,
      },
      method: "POST",
      signal: AbortSignal.timeout(providerTimeoutMs),
    });
  } catch (networkError) {
    // Network/timeout: the request may or may not have been delivered → ambiguous → retry same.
    return {
      outcome: "retry",
      reason: networkError instanceof Error ? `${account.label} request failed: ${networkError.message}` : `${account.label} request failed.`,
    };
  }

  const payload = (await response.json().catch(() => null)) as { error?: string; id?: string; message?: string; name?: string } | null;

  if (response.ok) {
    if (!payload?.id) return { outcome: "error", reason: `${account.label} accepted the request without returning a message id.` };
    return { outcome: "sent", id: payload.id };
  }

  // 🔴 The key was already used, in the last 24 hours, for a different body — a job offer pressed twice is
  // always one. It is sent again only when Resend itself says every earlier copy FAILED; when one may have
  // reached the person, it is not (resend-earlier-copy.ts). Asked once: a second refusal stands.
  if (response.status === 409 && payload?.name === "invalid_idempotent_request" && !afterFailedCopy) {
    const earlier = await findEarlierResendCopy({ from: account.from, subject: email.subject, to: email.to }, (after) => readResendSentPage(apiKey, after));
    if (earlier.state === "all_failed") {
      return sendViaResend({ ...email, idempotencyKey: keyAfterFailedCopy(email.idempotencyKey, earlier.lastId) }, account, true);
    }
    if (earlier.state === "may_have_gone") {
      return {
        outcome: "error",
        reason: `${account.label} already took a copy of this email in the last 24 hours and has not marked it failed, so it was not sent a second time.`,
      };
    }
  }

  const reason = response.status === 429 ? `${account.label} rate limited (429).` : payload?.message ?? payload?.error ?? `${account.label} request failed with ${response.status}.`;
  return {
    outcome: classifyErrorStatus(response.status),
    reason,
    retryAfterMs: response.status === 429 ? parseRetryAfter(response.headers.get("retry-after")) : undefined,
  };
}

export const resendProvider: EmailProvider = createResendProvider();

function createBrevoProvider(): EmailProvider {
  const keyEnv = "BREVO_API_KEY";
  const label = "Brevo";
  return {
    name: "brevo",
    isConfigured() {
      return Boolean(readEnv(keyEnv));
    },
    send(email) {
      // Brevo's sender must be a verified sender/domain on the Brevo account: BREVO_EMAIL_FROM's
      // ADDRESS, else the message's own From — and the message's own display name either way.
      const override = readEnv("BREVO_EMAIL_FROM");
      // A job offer goes out as hr@ on Brevo's own domain, and is declined when that domain has no
      // allowed offer address — it is never re-branded as *Phoenix Workforce*.
      const refusal = senderOverrideRefusal(email, override, label);
      if (refusal) return Promise.resolve(refusal);
      return sendViaBrevo(email, { apiKey: readEnv(keyEnv), keyEnv, label, sender: parseSender(applySenderOverride(email.from, override)) });
    },
  };
}

/**
 * The ONE Reply-To Brevo can carry — its transactional API takes a single object, where Resend takes a
 * list. The first address, except on a job offer: there it is the owner's mailbox whenever the list
 * names it (owner, 2026-10-13: "make sure if candidate replies the email reaches me"). Taking the first
 * sent 18 offers' replies to hr@ alone.
 */
export function brevoReplyToAddress(email: Pick<PreparedEmail, "from" | "replyTo">): string | undefined {
  const addresses = splitAddressList(email.replyTo);
  if (!isJobOfferSender(email.from)) return addresses[0];
  return addresses.find((address) => senderAddressOf(address) === ADMIN_STANDING_EMAIL.toLowerCase()) ?? addresses[0];
}

async function sendViaBrevo(
  email: PreparedEmail,
  account: AccountLabel & { apiKey: string; sender: { email: string; name?: string } },
): Promise<ProviderSendResult> {
  const { apiKey, sender } = account;
  if (!apiKey) return { outcome: "failover", reason: `${account.keyEnv} is missing.` };

  // Brevo cannot carry a Content-ID, so an inline image goes back to its public https copy here.
  const { attachments: brevoAttachments, html: brevoHtml } = brevoInlineFallback(email);

  const brevoReplyTo = brevoReplyToAddress(email);

  let response: Response;
  try {
    response = await fetch(brevoEndpoint, {
      body: JSON.stringify({
        sender,
        to: email.to.map((address) => ({ email: address })),
        cc: email.cc && email.cc.length > 0 ? email.cc.map((address) => ({ email: address })) : undefined,
        bcc: email.bcc && email.bcc.length > 0 ? email.bcc.map((address) => ({ email: address })) : undefined,
        subject: email.subject,
        htmlContent: brevoHtml,
        textContent: email.text,
        replyTo: brevoReplyTo ? { email: brevoReplyTo } : undefined,
        headers: email.headers,
        attachment:
          brevoAttachments && brevoAttachments.length > 0
            ? brevoAttachments.map((att) => ({ content: att.content, name: att.filename }))
            : undefined,
      }),
      headers: {
        accept: "application/json",
        "api-key": apiKey,
        "Content-Type": "application/json",
      },
      method: "POST",
      signal: AbortSignal.timeout(providerTimeoutMs),
    });
  } catch (networkError) {
    return {
      outcome: "retry",
      reason: networkError instanceof Error ? `${account.label} request failed: ${networkError.message}` : `${account.label} request failed.`,
    };
  }

  const payload = (await response.json().catch(() => null)) as { message?: string; messageId?: string | number } | null;

  if (response.ok) {
    const id = payload?.messageId ? String(payload.messageId) : "";
    if (!id) return { outcome: "error", reason: `${account.label} accepted the request without returning a messageId.` };
    return { outcome: "sent", id };
  }

  const reason = response.status === 429 ? `${account.label} rate limited (429).` : payload?.message ?? `${account.label} request failed with ${response.status}.`;
  const outcome = classifyErrorStatus(response.status);
  if (outcome === "error") return { outcome, reason, refused: true };
  return {
    outcome,
    reason,
    retryAfterMs: response.status === 429 ? parseRetryAfter(response.headers.get("retry-after")) : undefined,
  };
}

export const brevoProvider: EmailProvider = createBrevoProvider();

/**
 * Mail that already leaves from Brevo's own address, so Brevo sends it without changing a thing the
 * reader sees. An offer, a letter from hr@, hrbp@ or ceo@ and a credential email are not routine.
 * With no `BREVO_EMAIL_FROM` nothing is, and Resend stays first for every email.
 */
export function isRoutineEmail(email: Pick<PreparedEmail, "credential" | "from">): boolean {
  const brevoAddress = senderAddressOf(readEnv("BREVO_EMAIL_FROM"));
  return Boolean(brevoAddress) && !email.credential && !isJobOfferSender(email.from) && senderAddressOf(email.from) === brevoAddress;
}

// Both providers, in the order THIS email tries them: Brevo then Resend for routine mail, Resend then
// Brevo for everything else and when no email is named (owner, 2026-12-24 — see the header). Brevo is
// left out when its key is missing or failover is switched off (EMAIL_FAILOVER_ENABLED=false), and then
// Resend carries every email alone.
export function resolveEmailProviders(email?: Pick<PreparedEmail, "credential" | "from">): EmailProvider[] {
  const failoverDisabled = String(process.env.EMAIL_FAILOVER_ENABLED ?? "").trim().toLowerCase() === "false";
  if (failoverDisabled || !brevoProvider.isConfigured()) return [resendProvider];
  return email && isRoutineEmail(email) ? [brevoProvider, resendProvider] : [resendProvider, brevoProvider];
}

export type FailoverSendResult = { id: string; provider: string };

/**
 * A replacement for the provider chain, for the ONE message that must not ride it: a job offer sent
 * through the real `hr@` mailbox on Turbify (`job-offer-smtp.ts`, owner 2026-11-06). Handed the same
 * prepared email the chain would get; it resolves once the message is accepted, or throws.
 */
export type EmailDispatch = (email: PreparedEmail) => Promise<FailoverSendResult>;

/**
 * Dispatch a prepared email through the provider chain with duplicate-safe failover.
 * `providers` is injectable for testing; production passes the env-resolved chain.
 */
export async function sendPreparedEmailWithFailover(
  email: PreparedEmail,
  providers: EmailProvider[] = resolveEmailProviders(email),
): Promise<FailoverSendResult> {
  let lastFailover: { reason: string; retryAfterMs?: number } | null = null;

  for (let index = 0; index < providers.length; index += 1) {
    const provider = providers[index];
    const result = await provider.send(email);

    if (result.outcome === "sent") {
      // Accepted is not sent: Resend can take a message and then fail it, and that is Resend not
      // sending. Asked only when there is another provider to hand the message to; with none, the
      // accepted id is all we have.
      const hasBackup = index < providers.length - 1;
      if (hasBackup && provider.checkAccepted) {
        const check = await provider.checkAccepted(result.id);
        if (check.state === "failed") {
          console.log("Primary email provider accepted a message and then failed it; handing it to the backup", {
            level: "warning",
            tags: { component: "email", failover: "accepted_then_failed", provider: provider.name },
            extra: { primaryMessageId: result.id, reason: check.reason },
          });
          lastFailover = { reason: `${provider.name}: ${check.reason}` };
          continue;
        }
      }
      if (index > 0) {
        // Falling back means the first provider was unavailable/exhausted — surface it so the team
        // notices it is capped, even though the email itself still went out.
        console.log("Email delivered via BACKUP provider after primary failover", {
          level: "warning",
          tags: { component: "email", failover: "true", provider: provider.name },
          extra: { primaryReason: lastFailover?.reason ?? null },
        });
      }
      return { id: result.id, provider: provider.name };
    }

    if (result.outcome === "retry") {
      // Ambiguous — the send may have gone out. NEVER try another provider (would risk a duplicate).
      // The outbox tries again later. Resend's idempotency key makes that safe; Brevo's lasts 30
      // minutes only and is not used, so a Brevo timeout can, rarely, repeat a routine notice.
      throw new RetryableEmailError(`${provider.name}: ${result.reason}`, result.retryAfterMs);
    }

    if (result.outcome === "error" && result.refused && index < providers.length - 1) {
      // Brevo, going first, refused what Resend may take (a file type, a header). It answered 4xx, so
      // nothing left and there is nothing to duplicate.
      lastFailover = { reason: `${provider.name}: ${result.reason}` };
      continue;
    }

    if (result.outcome === "error") {
      // Deterministic hard rejection — a different provider would reject the same payload too.
      throw new Error(`${provider.name}: ${result.reason}`);
    }

    // outcome === "failover": deterministic NOT sent (quota/auth) → try the next provider.
    lastFailover = { reason: `${provider.name}: ${result.reason}`, retryAfterMs: result.retryAfterMs };
  }

  // Every provider was exhausted/unavailable. Retryable, so the outbox re-attempts once a quota
  // window resets — mail is delayed, never dropped.
  throw new RetryableEmailError(
    `All email providers unavailable: ${lastFailover?.reason ?? "no provider configured"}`,
    lastFailover?.retryAfterMs,
  );
}
