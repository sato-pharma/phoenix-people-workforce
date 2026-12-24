// Recruitment / ATS — durable inbound-CV intake queue (ats_inbound_intake_queue).
//
// Receipt is decoupled from processing: the WhatsApp webhook and the email poller ENQUEUE a
// lightweight reference (never file bytes), and intake-worker.ts drains this queue, re-materializes
// the bytes, and runs ingestInboundCv. This gives the webhook a sub-second ack (so Meta never
// disables it under load) and gives BOTH channels retry-with-backoff + dead-lettering, so a
// transient failure (media 5xx, OpenAI blip, storage hiccup) is retried instead of lost.
//
// Mirrors the proven public.background_jobs pattern (service.ts + claim_next_background_job RPC).

import { recruitmentDb } from "@/lib/recruitment/db";
import type { WhatsAppSourceContext } from "@/lib/recruitment/candidate-source-context";

export type InboundQueueChannel = "whatsapp" | "email" | "facebook";
type InboundQueueStatus = "queued" | "processing" | "done" | "dead";

// Payloads carry REFERENCES only — the worker downloads WhatsApp media by id and re-fetches the
// email by UID, so no (potentially large) bytes ever sit in a jsonb row.
export type WhatsAppQueuePayload = {
  kind: "whatsapp";
  wamid: string;
  // Null for a WhatsApp username sender who shared no phone number, whose CV is processed with its
  // identity read from the CV (owner decision, 15 Sep 2026). userId and username are optional because
  // rows enqueued by an older build carry neither key.
  from: string | null;
  userId?: string | null;
  username?: string | null;
  messageType: string;
  mediaId: string;
  mimeType: string;
  filename: string | null;
  caption: string | null;
  contactName: string | null;
  forwarded: boolean;
  // Set by the webhook when this came from a coexistence history backfill rather than a live
  // message. Optional on purpose: rows enqueued by an older build have no such key, and reading
  // one back must not become a type lie during a rolling deploy.
  historical?: boolean;
  // When they sent it, by WhatsApp's clock: what the webhook went by when it asked them something, or did not.
  // Absent on a row from an older build.
  sentAt?: string | null;
  deliveredToPhoneNumberId: string | null;
  deliveredToDisplayNumber: string | null;
  // Assembled at webhook time (caption + the sender's preceding buffered messages) so the context
  // reflects what was true when the CV arrived, not minutes later when the worker runs.
  sourceContext: WhatsAppSourceContext | null;
};

export type EmailQueuePayload = {
  kind: "email";
  mailboxLabel: string;
  // The IMAP folder the UID lives in ("INBOX" or the junk folder) — the worker must open the same
  // folder to re-fetch, since a UID is only unique within a folder.
  folderPath: string;
  uid: number;
  messageId: string | null;
  // Set only for a multi-attachment email fan-out (Phase 2) — which attachment this row is.
  attachmentIndex?: number | null;
};

// One Facebook lead, by its ids: the worker reads the answers from Meta, so no applicant's details sit here.
export type FacebookQueuePayload = {
  kind: "facebook";
  leadId: string;
  formId: string | null;
  pageId: string;
  createdAt: string | null;
};

export type InboundQueuePayload = WhatsAppQueuePayload | EmailQueuePayload | FacebookQueuePayload;

export type InboundQueueRow = {
  id: string;
  channel: InboundQueueChannel;
  provider_message_id: string;
  source: string;
  payload: InboundQueuePayload;
  status: InboundQueueStatus;
  attempts: number;
  max_attempts: number;
  next_attempt_at: string;
  last_error: string | null;
  /** When it was queued, seconds after it reached us. */
  created_at: string;
};

// Retry backoff: first failure waits BASE, then doubles, capped at MAX. `attempts` is the
// post-claim attempt number (the claim RPC increments before the worker runs), so attempt 1 is
// the first try; its failure schedules a BASE-length wait.
const BACKOFF_BASE_MS = 30_000;
const BACKOFF_MAX_MS = 60 * 60_000;

export function backoffMs(attempts: number): number {
  const n = Math.max(1, Math.floor(attempts));
  return Math.min(BACKOFF_BASE_MS * 2 ** (n - 1), BACKOFF_MAX_MS);
}

/**
 * A Facebook lead and an emailed CV wait longer than the table's own five attempts: everything about them is
 * still at Meta or in the mailbox, and an outage there fails every one at once. Twelve attempts is about five
 * hours of the backoff above; five was 16 minutes, which Yahoo's refusals outlasted on 24 Dec 2026.
 */
const OUTAGE_MAX_ATTEMPTS = 12;

// A message is dead-lettered once it has used up its attempts. Pure so the boundary is testable.
export function shouldDeadLetter(attempts: number, maxAttempts: number): boolean {
  return attempts >= maxAttempts;
}

/**
 * Enqueue one inbound item. Idempotent on (channel, provider_message_id): a redelivered webhook or
 * a re-seen UID is a no-op, so the same message is never queued twice. Returns whether a NEW row
 * was created (false = it was already queued/processed).
 */
export async function enqueueInbound(input: {
  channel: InboundQueueChannel;
  providerMessageId: string;
  source: string;
  payload: InboundQueuePayload;
}): Promise<{ enqueued: boolean }> {
  const supabase = recruitmentDb();
  const { data, error } = await supabase
    .from("ats_inbound_intake_queue")
    .upsert(
      {
        channel: input.channel,
        ...(input.channel === "whatsapp" ? {} : { max_attempts: OUTAGE_MAX_ATTEMPTS }),
        payload: input.payload,
        provider_message_id: input.providerMessageId,
        source: input.source,
      },
      { ignoreDuplicates: true, onConflict: "channel,provider_message_id" },
    )
    .select("id");
  if (error) throw error;
  return { enqueued: Array.isArray(data) && data.length > 0 };
}

/**
 * Manually re-queue a dead-lettered row (admin "retry" action): resets it to queued with a fresh
 * attempt budget and an immediate next_attempt_at. Only a `dead` row is eligible — a queued/
 * processing row is already in flight. Returns whether a row was actually re-queued.
 */
export async function requeueInbound(id: string): Promise<boolean> {
  const supabase = recruitmentDb();
  const now = new Date().toISOString();
  const { data, error } = await supabase
    .from("ats_inbound_intake_queue")
    .update({ attempts: 0, finished_at: null, last_error: null, next_attempt_at: now, status: "queued", updated_at: now })
    .eq("id", id)
    .eq("status", "dead")
    .select("id");
  if (error) throw error;
  return Array.isArray(data) && data.length > 0;
}

/** The same fresh start for the Facebook leads among these that ran out of attempts. Returns how many. */
export async function requeueDeadFacebookLeads(leadIds: readonly string[]): Promise<number> {
  const now = new Date().toISOString();
  let requeued = 0;
  for (let at = 0; at < leadIds.length; at += 100) {
    const { data, error } = await recruitmentDb()
      .from("ats_inbound_intake_queue")
      .update({ attempts: 0, finished_at: null, last_error: null, next_attempt_at: now, status: "queued", updated_at: now })
      .eq("channel", "facebook")
      .eq("status", "dead")
      .in("provider_message_id", leadIds.slice(at, at + 100))
      .select("id");
    if (error) throw error;
    requeued += Array.isArray(data) ? data.length : 0;
  }
  return requeued;
}

export type DeadLetteredInboundRow = {
  id: string;
  channel: string;
  provider_message_id: string;
  last_error: string | null;
  attempts: number;
  created_at: string;
};

/** The dead-lettered rows for the admin intake-health panel (newest first). */
export async function listDeadLetteredInbound(limit = 50): Promise<DeadLetteredInboundRow[]> {
  const supabase = recruitmentDb();
  const { data, error } = await supabase
    .from("ats_inbound_intake_queue")
    .select("id,channel,provider_message_id,last_error,attempts,created_at")
    .eq("status", "dead")
    .order("created_at", { ascending: false })
    .limit(Math.max(1, limit));
  if (error) throw error;
  return (Array.isArray(data) ? data : []) as DeadLetteredInboundRow[];
}

/** Atomically claim up to `limit` ready rows (queued+due, or a stale 'processing' left by a crash). */
export async function claimNextInbound(limit: number): Promise<InboundQueueRow[]> {
  const supabase = recruitmentDb();
  const { data, error } = await supabase.rpc("claim_next_inbound_intake", { p_limit: Math.max(1, limit) });
  if (error) throw error;
  return (Array.isArray(data) ? data : []) as InboundQueueRow[];
}

export async function markInboundDone(id: string): Promise<void> {
  const supabase = recruitmentDb();
  const now = new Date().toISOString();
  const { error } = await supabase
    .from("ats_inbound_intake_queue")
    .update({ finished_at: now, last_error: null, status: "done", updated_at: now })
    .eq("id", id);
  if (error) throw error;
}

/**
 * Puts a claimed row back untried: the attempt the claim counted is given back, and it waits one short
 * backoff so the run that released it does not claim it again.
 */
export async function releaseInboundUntried(row: Pick<InboundQueueRow, "id" | "attempts">): Promise<void> {
  const now = new Date();
  const { error } = await recruitmentDb()
    .from("ats_inbound_intake_queue")
    .update({
      attempts: Math.max(0, row.attempts - 1),
      next_attempt_at: new Date(now.getTime() + BACKOFF_BASE_MS).toISOString(),
      status: "queued",
      updated_at: now.toISOString(),
    })
    .eq("id", row.id);
  if (error) throw error;
}

/**
 * Record a failed attempt: dead-letter if attempts are exhausted, else re-queue with backoff.
 * Returns which happened so the worker can fire a dead-letter alert exactly once.
 */
export async function markInboundFailure(
  row: Pick<InboundQueueRow, "id" | "attempts" | "max_attempts">,
  errorMessage: string,
): Promise<"dead" | "retry"> {
  const supabase = recruitmentDb();
  const now = new Date();
  const dead = shouldDeadLetter(row.attempts, row.max_attempts);
  const patch = dead
    ? { finished_at: now.toISOString(), last_error: errorMessage.slice(0, 2000), status: "dead" as const, updated_at: now.toISOString() }
    : {
        last_error: errorMessage.slice(0, 2000),
        next_attempt_at: new Date(now.getTime() + backoffMs(row.attempts)).toISOString(),
        status: "queued" as const,
        updated_at: now.toISOString(),
      };
  const { error } = await supabase.from("ats_inbound_intake_queue").update(patch).eq("id", row.id);
  if (error) throw error;
  return dead ? "dead" : "retry";
}
