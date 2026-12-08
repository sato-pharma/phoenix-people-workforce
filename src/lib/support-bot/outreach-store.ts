// Phoenix Support — the rows behind what the bot starts itself (Phase 3): a screen that failed for several
// people, and every message the bot sent without being asked.
//
// Server only (the service role). This file reads and writes rows and holds ONE rule, where it is enforced:
//   🔒 NOBODY IS TOLD THE SAME THING TWICE. A message is CLAIMED by its key before it is sent
//      (`claimSupportOutreach`): the key is unique in the database, so a job that fires twice, two jobs
//      that overlap, and a person who writes in while the announcement is going out all meet the same
//      refusal. A claim that was never finished stays "claimed" — it is not sent again.
//   🔒 A MESSAGE TELEGRAM DID NOT TAKE IS OFFERED AGAIN BY ONE FIRE, NEVER TWO (owner, 8 Dec 2026: "make
//      Phoenix Support send its own lost messages again too"). The row stays "failed" and is OWED while
//      `resend_until` is set; a later try is claimed by moving the count of tries from the value the fire
//      read (`claimOwedSupportOutreach`), exactly as a lost reply is (resend-store.ts). What was kept to send
//      it is emptied the moment it is delivered or given up.
// Every decision (which screen, who, when) is made in outage.ts, outreach.ts, report.ts and resend-outreach.ts.

import { canonicalHrIdKey, hrIdForStorage, hrIdLookupKeys } from "@/lib/hr-id";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import type { SupportBotLanguage, SupportOwnResendPlan } from "@/lib/support-bot/rules";

type Row = Record<string, unknown>;

const OUTAGES = "support_bot_outages";
const OUTREACH = "support_bot_outreach";
const IDENTITIES = "support_bot_identities";
const PAGE = 1000;

const text = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null);
const count = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.round(value) : 0);
const isUniqueViolation = (error: unknown) => Boolean(error && typeof error === "object" && (error as { code?: unknown }).code === "23505");

function throwIfError(error: unknown): void {
  if (error) throw error;
}

// ── A screen that failed for several people ──

export type SupportOutageStatus = "proposed" | "announced" | "dismissed" | "ended";
export type SupportOutageEndedBy = "owner" | "expired" | "quiet";

export type SupportOutage = {
  announcedAt: string | null;
  createdAt: string;
  decidedAt: string | null;
  endedAt: string | null;
  endedBy: SupportOutageEndedBy | null;
  errorCount: number;
  firstSeenAt: string;
  id: string;
  lastSeenAt: string;
  peopleCount: number;
  screenKey: string;
  screenLabel: string;
  status: SupportOutageStatus;
  toldCount: number;
};

const OUTAGE_COLUMNS = "id,screen_key,screen_label,status,people_count,error_count,first_seen_at,last_seen_at,decided_at,announced_at,ended_at,ended_by,told_count,created_at";
const OUTAGE_STATUSES: readonly SupportOutageStatus[] = ["proposed", "announced", "dismissed", "ended"];

function outageFrom(row: Row): SupportOutage {
  const status = OUTAGE_STATUSES.find((candidate) => candidate === row.status) ?? "ended";
  const endedBy = row.ended_by === "owner" || row.ended_by === "expired" || row.ended_by === "quiet" ? row.ended_by : null;
  return {
    announcedAt: text(row.announced_at),
    createdAt: text(row.created_at) ?? "",
    decidedAt: text(row.decided_at),
    endedAt: text(row.ended_at),
    endedBy,
    errorCount: count(row.error_count),
    firstSeenAt: text(row.first_seen_at) ?? "",
    id: String(row.id ?? ""),
    lastSeenAt: text(row.last_seen_at) ?? "",
    peopleCount: count(row.people_count),
    screenKey: text(row.screen_key) ?? "",
    screenLabel: text(row.screen_label) ?? "",
    status,
    toldCount: count(row.told_count),
  };
}

/** Waiting for him, or announced and still running. At most one per screen (the table's own partial unique index). */
export async function listOpenSupportOutages(): Promise<SupportOutage[]> {
  const { data, error } = await getSupabaseAdmin().from(OUTAGES).select(OUTAGE_COLUMNS).in("status", ["proposed", "announced"]).order("created_at", { ascending: false }).limit(50);
  throwIfError(error);
  return ((data ?? []) as Row[]).map(outageFrom);
}

export async function listRecentSupportOutages(since: Date, limit: number): Promise<SupportOutage[]> {
  const { data, error } = await getSupabaseAdmin().from(OUTAGES).select(OUTAGE_COLUMNS).gte("created_at", since.toISOString()).order("created_at", { ascending: false }).limit(limit);
  throwIfError(error);
  return ((data ?? []) as Row[]).map(outageFrom);
}

export async function getSupportOutage(id: string): Promise<SupportOutage | null> {
  const { data, error } = await getSupabaseAdmin().from(OUTAGES).select(OUTAGE_COLUMNS).eq("id", id).maybeSingle();
  throwIfError(error);
  return data ? outageFrom(data as Row) : null;
}

/** A new proposal. Null when that screen already has one open: two fires of the job make one proposal. */
export async function createSupportOutage(input: { errorCount: number; firstSeenAt: string; lastSeenAt: string; peopleCount: number; screenKey: string; screenLabel: string }): Promise<SupportOutage | null> {
  const { data, error } = await getSupabaseAdmin()
    .from(OUTAGES)
    .insert({
      error_count: input.errorCount,
      first_seen_at: input.firstSeenAt,
      last_seen_at: input.lastSeenAt,
      people_count: input.peopleCount,
      screen_key: input.screenKey.slice(0, 120),
      screen_label: input.screenLabel.slice(0, 120),
      status: "proposed",
    })
    .select(OUTAGE_COLUMNS)
    .maybeSingle();
  if (error && isUniqueViolation(error)) return null;
  throwIfError(error);
  return data ? outageFrom(data as Row) : null;
}

/** The same screen seen failing again while its outage is open: the counts only ever grow. */
export async function noteSupportOutageSighting(outage: SupportOutage, seen: { errorCount: number; lastSeenAt: string; peopleCount: number }): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from(OUTAGES)
    .update({ error_count: Math.max(outage.errorCount, seen.errorCount), last_seen_at: seen.lastSeenAt, people_count: Math.max(outage.peopleCount, seen.peopleCount) })
    .eq("id", outage.id)
    .in("status", ["proposed", "announced"]);
  throwIfError(error);
}

export type SupportOutageMove = {
  announcedAt?: string;
  decidedAt?: string;
  decidedByHrId?: string | null;
  endedAt?: string;
  endedBy?: SupportOutageEndedBy;
  status: SupportOutageStatus;
};

/**
 * Moves an outage from one of `from` to a new status, and answers the row ONLY when this call moved it.
 * Null means somebody else already did (two taps, a tap and the job at the same second): the caller then
 * sends nothing, which is the whole point of asking the database instead of reading first.
 */
export async function moveSupportOutage(id: string, from: readonly SupportOutageStatus[], move: SupportOutageMove): Promise<SupportOutage | null> {
  const patch: Row = { status: move.status };
  if (move.announcedAt !== undefined) patch.announced_at = move.announcedAt;
  if (move.decidedAt !== undefined) patch.decided_at = move.decidedAt;
  if (move.decidedByHrId !== undefined) patch.decided_by_hr_id = hrIdForStorage(move.decidedByHrId);
  if (move.endedAt !== undefined) patch.ended_at = move.endedAt;
  if (move.endedBy !== undefined) patch.ended_by = move.endedBy;
  const { data, error } = await getSupabaseAdmin().from(OUTAGES).update(patch).eq("id", id).in("status", [...from]).select(OUTAGE_COLUMNS);
  throwIfError(error);
  const row = ((data ?? []) as Row[])[0];
  return row ? outageFrom(row) : null;
}

/** How many people the notice reached, counted from the messages themselves and written on the outage. */
export async function refreshSupportOutageToldCount(outageId: string): Promise<number> {
  const db = getSupabaseAdmin();
  const { count: told, error } = await db.from(OUTREACH).select("id", { count: "exact", head: true }).eq("outage_id", outageId).eq("kind", "outage").eq("status", "sent");
  throwIfError(error);
  const toldCount = told ?? 0;
  const { error: writeError } = await db.from(OUTAGES).update({ told_count: toldCount }).eq("id", outageId);
  throwIfError(writeError);
  return toldCount;
}

// ── Every message the bot started itself ──

export type SupportOutreachKind = "outage" | "outage_over" | "returned_seen" | "returned_reminder" | "joiner_guide";
export type SupportOutreachStatus = "claimed" | "sent" | "failed" | "noted";

export type SupportOutreach = {
  chatId: string | null;
  createdAt: string;
  dedupeKey: string;
  detail: string | null;
  hrId: string | null;
  id: string;
  kind: SupportOutreachKind;
  outageId: string | null;
  personName: string | null;
  /** Set while the message is still being offered again: the last moment a new try may start. */
  resendUntil?: string | null;
  /** When a later try reached the person, for a message that did not arrive on its first sending. */
  resentAt?: string | null;
  sendError: string | null;
  sentAt: string | null;
  status: SupportOutreachStatus;
};

const OUTREACH_COLUMNS = "id,dedupe_key,kind,hr_id,chat_id,person_name,detail,status,send_error,outage_id,created_at,sent_at,resend_until,resent_at";
const OUTREACH_KINDS: readonly SupportOutreachKind[] = ["outage", "outage_over", "returned_seen", "returned_reminder", "joiner_guide"];
const OUTREACH_STATUSES: readonly SupportOutreachStatus[] = ["claimed", "sent", "failed", "noted"];

function outreachFrom(row: Row): SupportOutreach {
  return {
    chatId: text(row.chat_id),
    createdAt: text(row.created_at) ?? "",
    dedupeKey: text(row.dedupe_key) ?? "",
    detail: text(row.detail),
    hrId: text(row.hr_id),
    id: String(row.id ?? ""),
    kind: OUTREACH_KINDS.find((candidate) => candidate === row.kind) ?? "outage",
    outageId: text(row.outage_id),
    personName: text(row.person_name),
    resendUntil: text(row.resend_until),
    resentAt: text(row.resent_at),
    sendError: text(row.send_error),
    sentAt: text(row.sent_at),
    status: OUTREACH_STATUSES.find((candidate) => candidate === row.status) ?? "claimed",
  };
}

export type SupportOutreachClaim = {
  chatId?: string | null;
  dedupeKey: string;
  detail?: string | null;
  hrId: string;
  kind: SupportOutreachKind;
  /** "noted" writes a marker and sends nothing (a returned request seen for the first time). */
  noted?: boolean;
  outageId?: string | null;
  personName?: string | null;
};

/**
 * 🔒 Claims one message by its key BEFORE it is sent. The row's id when this call won it; null when the key
 * is already there — sent, failed, noted, or claimed by a run that is still going — and nothing is sent.
 */
export async function claimSupportOutreach(claim: SupportOutreachClaim): Promise<string | null> {
  const { data, error } = await getSupabaseAdmin()
    .from(OUTREACH)
    .insert({
      chat_id: claim.chatId ?? null,
      dedupe_key: claim.dedupeKey.slice(0, 240),
      detail: claim.detail?.trim().slice(0, 400) || null,
      hr_id: hrIdForStorage(claim.hrId) || claim.hrId,
      kind: claim.kind,
      outage_id: claim.outageId ?? null,
      person_name: claim.personName?.trim().slice(0, 200) || null,
      status: claim.noted ? "noted" : "claimed",
    })
    .select("id")
    .maybeSingle();
  if (error && isUniqueViolation(error)) return null;
  throwIfError(error);
  const id = (data as Row | null)?.id;
  return typeof id === "string" ? id : null;
}

/**
 * What became of a claimed message. `owed`: Telegram did not take it in a way that can clear by itself, so
 * what was offered is kept and the watch offers it again (`supportOwnResendPlan`, rules.ts).
 */
export type SupportOutreachFinish = { error?: string | null; ok: boolean; owed?: SupportOwnResendPlan | null };

/** What became of a claimed message. Telegram's own reason is kept on the row, never shown to an employee. */
export async function finishSupportOutreach(id: string, result: SupportOutreachFinish): Promise<void> {
  const owed = result.ok ? null : (result.owed ?? null);
  const patch: Row = result.ok
    ? { sent_at: new Date().toISOString(), status: "sent" }
    : {
        send_error: (result.error ?? "Telegram refused it.").slice(0, 400),
        status: "failed",
        ...(owed ? { resend_payload: { also: owed.also, guide: owed.guide, requests: owed.requests, text: owed.text }, resend_until: owed.until } : {}),
      };
  const { error } = await getSupabaseAdmin().from(OUTREACH).update(patch).eq("id", id);
  throwIfError(error);
}

// ── A message Telegram did not take, offered again later (resend-outreach.ts) ──

export type SupportOwedOutreach = {
  chatId: string | null;
  /** When another fire last started a try for it, or null. */
  claimedAt: string | null;
  hrId: string | null;
  id: string;
  /** As the row names it. Read by `supportOwnMessageKind`, never trusted as it stands. */
  kind: string | null;
  outageId: string | null;
  /** What was offered to Telegram, as the row keeps it. Read by `parseSupportOwnResendPayload`. */
  payload: unknown;
  tries: number;
  until: string;
};

/** The bot's own messages still owed, oldest first. */
export async function listOwedSupportOutreach(limit: number): Promise<SupportOwedOutreach[]> {
  const { data, error } = await getSupabaseAdmin()
    .from(OUTREACH)
    .select("id,kind,hr_id,chat_id,outage_id,resend_payload,resend_until,resend_tries,resend_claimed_at,created_at")
    .not("resend_until", "is", null)
    .order("created_at", { ascending: true })
    .limit(limit);
  throwIfError(error);
  return ((data ?? []) as Row[]).flatMap((row) => {
    const id = text(row.id);
    const until = text(row.resend_until);
    if (!id || !until) return [];
    const tries = typeof row.resend_tries === "number" && Number.isFinite(row.resend_tries) ? Math.max(0, Math.trunc(row.resend_tries)) : 0;
    return [{ chatId: text(row.chat_id), claimedAt: text(row.resend_claimed_at), hrId: text(row.hr_id), id, kind: text(row.kind), outageId: text(row.outage_id), payload: row.resend_payload ?? null, tries, until }];
  });
}

/**
 * 🔒 Takes one owed message for this fire. False when it is no longer this fire's to send: another fire moved
 * the count first, or the message stopped being owed in between.
 */
export async function claimOwedSupportOutreach(message: Pick<SupportOwedOutreach, "id" | "tries">, at: string): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin()
    .from(OUTREACH)
    .update({ resend_claimed_at: at, resend_tries: message.tries + 1 })
    .eq("id", message.id)
    .eq("resend_tries", message.tries)
    .not("resend_until", "is", null)
    .select("id");
  throwIfError(error);
  return (data ?? []).length > 0;
}

/**
 * A later try reached the person: the message is sent, late, and owes nothing more. `also` are the other
 * rows that rode in the same message (a reminder that named several requests): they failed with it and are
 * sent with it — and only a row that still says "failed" is touched.
 */
export async function markOwedSupportOutreachDelivered(id: string, input: { also: readonly string[]; at: string }): Promise<void> {
  const db = getSupabaseAdmin();
  const { error } = await db
    .from(OUTREACH)
    .update({ resend_claimed_at: null, resend_payload: null, resend_until: null, resent_at: input.at, send_error: null, sent_at: input.at, status: "sent" })
    .eq("id", id);
  throwIfError(error);
  const also = [...new Set(input.also.filter((other) => other && other !== id))];
  if (also.length === 0) return;
  const { error: alsoError } = await db.from(OUTREACH).update({ resent_at: input.at, send_error: null, sent_at: input.at, status: "sent" }).in("id", also).eq("status", "failed");
  throwIfError(alsoError);
}

/** Telegram again did not take it, in a way that can still clear: it stays owed, with Telegram's latest reason, and the claim is let go. */
export async function keepOwedSupportOutreach(id: string, sendError: string): Promise<void> {
  const { error } = await getSupabaseAdmin().from(OUTREACH).update({ resend_claimed_at: null, send_error: sendError.slice(0, 400) }).eq("id", id);
  throwIfError(error);
}

/**
 * The message is given up: it stays "failed", and what was kept to send it is emptied. `sendError` replaces
 * the row's reason only when a later try was refused for good. True when THIS call ended it.
 */
export async function endOwedSupportOutreach(id: string, sendError: string | null = null): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin()
    .from(OUTREACH)
    .update({ resend_claimed_at: null, resend_payload: null, resend_until: null, ...(sendError ? { send_error: sendError.slice(0, 400) } : {}) })
    .eq("id", id)
    .not("resend_until", "is", null)
    .select("id");
  throwIfError(error);
  return (data ?? []).length > 0;
}

/** The rows that hold these keys, by key. A key that is not there was never claimed. */
export async function findSupportOutreach(dedupeKeys: readonly string[]): Promise<Map<string, SupportOutreach>> {
  const found = new Map<string, SupportOutreach>();
  const keys = [...new Set(dedupeKeys.filter(Boolean))];
  for (let start = 0; start < keys.length; start += 200) {
    const { data, error } = await getSupabaseAdmin().from(OUTREACH).select(OUTREACH_COLUMNS).in("dedupe_key", keys.slice(start, start + 200));
    throwIfError(error);
    for (const row of (data ?? []) as Row[]) {
      const outreach = outreachFrom(row);
      found.set(outreach.dedupeKey, outreach);
    }
  }
  return found;
}

/** Everybody one outage's notice was sent to and reached: they are the ones told when it works again. */
export async function listSupportOutageTold(outageId: string): Promise<SupportOutreach[]> {
  const { data, error } = await getSupabaseAdmin().from(OUTREACH).select(OUTREACH_COLUMNS).eq("outage_id", outageId).eq("kind", "outage").eq("status", "sent").limit(PAGE);
  throwIfError(error);
  return ((data ?? []) as Row[]).map(outreachFrom);
}

/** What the bot sent on its own between two moments, newest first. A first-sight marker is not a message and is left out. */
export async function listSupportOutreachBetween(from: Date, to: Date, limit: number): Promise<SupportOutreach[]> {
  const { data, error } = await getSupabaseAdmin()
    .from(OUTREACH)
    .select(OUTREACH_COLUMNS)
    .neq("kind", "returned_seen")
    .gte("created_at", from.toISOString())
    .lt("created_at", to.toISOString())
    .order("created_at", { ascending: false })
    .limit(limit);
  throwIfError(error);
  return ((data ?? []) as Row[]).map(outreachFrom);
}

/** Everything of one kind the bot holds for one person — the markers and the messages alike. */
export async function listSupportOutreachOfPerson(hrId: string, kind: SupportOutreachKind): Promise<SupportOutreach[]> {
  const keys = hrIdLookupKeys(hrId);
  if (keys.length === 0) return [];
  const { data, error } = await getSupabaseAdmin().from(OUTREACH).select(OUTREACH_COLUMNS).in("hr_id", keys).eq("kind", kind).order("created_at", { ascending: false }).limit(PAGE);
  throwIfError(error);
  return ((data ?? []) as Row[]).map(outreachFrom);
}

/**
 * Forgets first-sight markers of requests that are no longer returned, so that a request returned a SECOND
 * time later is seen afresh and reminded again. It can delete a marker and nothing else: a message the bot
 * sent is never removed from the record.
 */
export async function forgetSupportReturnedSeen(ids: readonly string[]): Promise<void> {
  const wanted = [...new Set(ids.filter(Boolean))];
  if (wanted.length === 0) return;
  const { error } = await getSupabaseAdmin().from(OUTREACH).delete().in("id", wanted).eq("kind", "returned_seen").eq("status", "noted");
  throwIfError(error);
}

// ── Who can be written to ──

export type SupportConnectedPerson = { chatId: string; hrId: string; language: SupportBotLanguage | null };

/**
 * Everybody who has confirmed who they are with the bot, once each: the chat they used last. Whether each
 * may still be served (an active login, an employment that has not ended) is asked per person, right
 * before anything is sent (`loadSupportPerson`) — never from this list.
 */
export async function listSupportConnectedPeople(): Promise<SupportConnectedPerson[]> {
  const people = new Map<string, SupportConnectedPerson>();
  for (let start = 0; ; start += PAGE) {
    const { data, error } = await getSupabaseAdmin()
      .from(IDENTITIES)
      .select("chat_id,hr_id,language,last_seen_at")
      .order("last_seen_at", { ascending: false })
      .order("chat_id", { ascending: true })
      .range(start, start + PAGE - 1);
    throwIfError(error);
    const rows = (data ?? []) as Row[];
    for (const row of rows) {
      const chatId = text(row.chat_id);
      const hrId = text(row.hr_id);
      const key = canonicalHrIdKey(hrId);
      // Newest first, so the first chat met for a person is the one they used last.
      if (!chatId || !hrId || !key || people.has(key)) continue;
      people.set(key, { chatId, hrId, language: row.language === "ar" || row.language === "en" ? row.language : null });
    }
    if (rows.length < PAGE) break;
  }
  return [...people.values()];
}
