// Phoenix Support — the rows behind Phase 4: a correction a person asked for on their own record, and a
// Claude session the owner started from a ticket or a failing screen.
//
// Server only (the service role). This file reads and writes rows and holds three rules, where they are enforced:
//   🔒 A DECISION IS TAKEN BY THE DATABASE, NOT BY A READ. `moveSupportFix` updates only a row still in one of
//      the statuses it expects and answers the row only when THIS call moved it, so two taps, or a tap and the
//      screen at the same second, decide once.
//   🔒 AN UNDO HAPPENS INSIDE ITS DAY OR NOT AT ALL: the move to "undone" carries `undo_until >= now` in the
//      same statement.
//   🔒 THE VALUES ARE KEPT FOR THE UNDO AND NO LONGER (`wipeDueSupportFixValues`): a refused or undone
//      change at once, an approved one when its day has passed. Two plain updates — never one `or(...)`
//      filter string with values spliced into it.
// Every decision (what to propose, what to change, what to say) is made in fixes.ts and fix-session.ts.

import { hrIdForStorage } from "@/lib/hr-id";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { parseSupportFixValue, type SupportFixStatus, type SupportFixValue } from "@/lib/support-bot/fix-rules";
import { SUPPORT_FIX_FIELDS, supportClaudeClaimStaleBefore, type SupportBotLanguage, type SupportFixField } from "@/lib/support-bot/rules";

type Row = Record<string, unknown>;

const FIXES = "support_bot_fixes";
const SESSIONS = "support_bot_fix_sessions";

const text = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null);
const isUniqueViolation = (error: unknown) => Boolean(error && typeof error === "object" && (error as { code?: unknown }).code === "23505");

function throwIfError(error: unknown): void {
  if (error) throw error;
}

// ── A correction to somebody's own record ──

export type SupportFix = {
  chatId: string | null;
  conversationId: string | null;
  createdAt: string;
  decidedAt: string | null;
  decidedByHrId: string | null;
  field: SupportFixField;
  hrId: string;
  id: string;
  language: SupportBotLanguage;
  /** Null once wiped. */
  newValue: SupportFixValue | null;
  /** What the record held: written when the change was asked for, and again at the moment it was approved. Null once wiped. */
  oldValue: SupportFixValue | null;
  personName: string | null;
  status: SupportFixStatus;
  undoneAt: string | null;
  undoneByHrId: string | null;
  undoUntil: string | null;
  valuesWipedAt: string | null;
};

const FIX_COLUMNS =
  "id,conversation_id,hr_id,chat_id,person_name,language,field,old_value,new_value,status,decided_by_hr_id,decided_at,undo_until,undone_at,undone_by_hr_id,values_wiped_at,created_at";
const FIX_STATUSES: readonly SupportFixStatus[] = ["proposed", "approved", "rejected", "undone"];

function fixFrom(row: Row): SupportFix {
  const field = SUPPORT_FIX_FIELDS.find((candidate) => candidate === row.field) ?? "mobile_number";
  return {
    chatId: text(row.chat_id),
    conversationId: text(row.conversation_id),
    createdAt: text(row.created_at) ?? "",
    decidedAt: text(row.decided_at),
    decidedByHrId: text(row.decided_by_hr_id),
    field,
    hrId: text(row.hr_id) ?? "",
    id: String(row.id ?? ""),
    language: row.language === "ar" ? "ar" : "en",
    newValue: parseSupportFixValue(field, row.new_value),
    oldValue: parseSupportFixValue(field, row.old_value),
    personName: text(row.person_name),
    // An unknown status reads as decided-and-closed: it is never offered a button.
    status: FIX_STATUSES.find((candidate) => candidate === row.status) ?? "rejected",
    undoneAt: text(row.undone_at),
    undoneByHrId: text(row.undone_by_hr_id),
    undoUntil: text(row.undo_until),
    valuesWipedAt: text(row.values_wiped_at),
  };
}

export type SupportFixDraft = {
  chatId: string | null;
  conversationId: string | null;
  field: SupportFixField;
  hrId: string;
  language: SupportBotLanguage;
  newValue: SupportFixValue;
  oldValue: SupportFixValue;
  personName: string | null;
};

/** A new request. Null when that person already has one waiting for the same detail (the table's own unique index). */
export async function createSupportFix(draft: SupportFixDraft): Promise<SupportFix | null> {
  const { data, error } = await getSupabaseAdmin()
    .from(FIXES)
    .insert({
      chat_id: draft.chatId && /^[0-9]{1,20}$/.test(draft.chatId) ? draft.chatId : null,
      conversation_id: draft.conversationId,
      field: draft.field,
      hr_id: hrIdForStorage(draft.hrId),
      language: draft.language,
      new_value: draft.newValue,
      old_value: draft.oldValue,
      person_name: draft.personName?.slice(0, 200) ?? null,
      status: "proposed",
    })
    .select(FIX_COLUMNS)
    .maybeSingle();
  if (error && isUniqueViolation(error)) return null;
  throwIfError(error);
  return data ? fixFrom(data as Row) : null;
}

export async function getSupportFix(id: string): Promise<SupportFix | null> {
  const { data, error } = await getSupabaseAdmin().from(FIXES).select(FIX_COLUMNS).eq("id", id).maybeSingle();
  throwIfError(error);
  return data ? fixFrom(data as Row) : null;
}

/** The newest requests first, for the owner's Fixes tab. */
export async function listSupportFixes(limit: number): Promise<SupportFix[]> {
  const { data, error } = await getSupabaseAdmin().from(FIXES).select(FIX_COLUMNS).order("created_at", { ascending: false }).limit(limit);
  throwIfError(error);
  return ((data ?? []) as Row[]).map(fixFrom);
}

export type SupportFixMove = {
  decidedAt?: string | null;
  decidedByHrId?: string | null;
  oldValue?: SupportFixValue;
  status: SupportFixStatus;
  undoneAt?: string | null;
  undoneByHrId?: string | null;
  undoUntil?: string | null;
  /** Wipe both values now, at this time. */
  wipeAt?: string;
};

/**
 * Moves a request from one of `from` to a new status, and answers the row ONLY when this call moved it. Null
 * means somebody else already did, or — with `undoUntilAtLeast` — that its day to be undone has passed.
 */
export async function moveSupportFix(id: string, from: readonly SupportFixStatus[], move: SupportFixMove, guard: { undoUntilAtLeast?: string } = {}): Promise<SupportFix | null> {
  const patch: Row = { status: move.status, updated_at: new Date().toISOString() };
  if (move.decidedAt !== undefined) patch.decided_at = move.decidedAt;
  if (move.decidedByHrId !== undefined) patch.decided_by_hr_id = move.decidedByHrId === null ? null : hrIdForStorage(move.decidedByHrId);
  if (move.undoUntil !== undefined) patch.undo_until = move.undoUntil;
  if (move.undoneAt !== undefined) patch.undone_at = move.undoneAt;
  if (move.undoneByHrId !== undefined) patch.undone_by_hr_id = move.undoneByHrId === null ? null : hrIdForStorage(move.undoneByHrId);
  if (move.oldValue !== undefined) patch.old_value = move.oldValue;
  if (move.wipeAt !== undefined) Object.assign(patch, { new_value: null, old_value: null, values_wiped_at: move.wipeAt });
  let query = getSupabaseAdmin().from(FIXES).update(patch).eq("id", id).in("status", [...from]);
  if (guard.undoUntilAtLeast) query = query.gte("undo_until", guard.undoUntilAtLeast);
  const { data, error } = await query.select(FIX_COLUMNS);
  throwIfError(error);
  const row = ((data ?? []) as Row[])[0];
  return row ? fixFrom(row) : null;
}

/**
 * Wipes the values no undo can need any more: a refused or undone request at once, an approved one whose day
 * has passed. A waiting request keeps them — the owner has not read it yet. Answers how many rows were wiped.
 */
export async function wipeDueSupportFixValues(now: Date): Promise<number> {
  const db = getSupabaseAdmin();
  const stamp = now.toISOString();
  const wipe = { new_value: null, old_value: null, updated_at: stamp, values_wiped_at: stamp };
  const closed = await db.from(FIXES).update(wipe).in("status", ["rejected", "undone"]).is("values_wiped_at", null).select("id");
  throwIfError(closed.error);
  const expired = await db.from(FIXES).update(wipe).eq("status", "approved").lt("undo_until", stamp).is("values_wiped_at", null).select("id");
  throwIfError(expired.error);
  return (closed.data ?? []).length + (expired.data ?? []).length;
}

// ── A Claude session started from a ticket or a failing screen ──

export type SupportFixSessionStatus = "claimed" | "failed" | "started";

export type SupportFixSession = {
  conversationId: string | null;
  createdAt: string;
  failCode: string | null;
  id: string;
  outageId: string | null;
  sessionId: string | null;
  sessionUrl: string | null;
  startedAt: string | null;
  startedByHrId: string | null;
  status: SupportFixSessionStatus;
};

const SESSION_COLUMNS = "id,conversation_id,outage_id,status,session_id,session_url,fail_code,started_by_hr_id,created_at,started_at";

function sessionFrom(row: Row): SupportFixSession {
  const status: SupportFixSessionStatus = row.status === "claimed" || row.status === "started" ? row.status : "failed";
  const url = text(row.session_url);
  return {
    conversationId: text(row.conversation_id),
    createdAt: text(row.created_at) ?? "",
    failCode: text(row.fail_code),
    id: String(row.id ?? ""),
    outageId: text(row.outage_id),
    sessionId: text(row.session_id),
    // Only an address on claude.ai is ever handed on as "the session" (the table refuses any other too).
    sessionUrl: url && url.startsWith("https://claude.ai/") ? url : null,
    startedAt: text(row.started_at),
    startedByHrId: text(row.started_by_hr_id),
    status,
  };
}

export type SupportFixSessionSource = { conversationId: string; outageId?: undefined } | { conversationId?: undefined; outageId: string };

/** The session already claimed or started for this ticket or screen, or null. */
export async function findOpenSupportFixSession(source: SupportFixSessionSource): Promise<SupportFixSession | null> {
  let query = getSupabaseAdmin().from(SESSIONS).select(SESSION_COLUMNS).in("status", ["claimed", "started"]);
  query = source.conversationId ? query.eq("conversation_id", source.conversationId) : query.eq("outage_id", source.outageId!);
  const { data, error } = await query.order("created_at", { ascending: false }).limit(1);
  throwIfError(error);
  const row = ((data ?? []) as Row[])[0];
  return row ? sessionFrom(row) : null;
}

/**
 * 🔴 A CLAIM THAT NEVER FINISHED IS A START THAT NEVER HAPPENED. A server that stops between the claim and the start
 * (a deploy) leaves the row "claimed" for ever: the one-open-per-ticket index then refuses every later press, and
 * the row counts against the day. Every claim older than `supportClaudeClaimStaleBefore` is written as failed, so
 * the next press takes the ticket over. Answers how many were released.
 */
export async function releaseStaleSupportFixClaims(now: Date): Promise<number> {
  const { data, error } = await getSupabaseAdmin()
    .from(SESSIONS)
    .update({ fail_code: "never_finished", status: "failed" })
    .eq("status", "claimed")
    .lt("created_at", supportClaudeClaimStaleBefore(now))
    .select("id");
  throwIfError(error);
  return (data ?? []).length;
}

/** How many sessions were claimed or started since a moment. One that failed to start used up nothing. */
export async function countSupportFixSessionsSince(since: Date): Promise<number> {
  const { count, error } = await getSupabaseAdmin().from(SESSIONS).select("id", { count: "exact", head: true }).in("status", ["claimed", "started"]).gte("created_at", since.toISOString());
  throwIfError(error);
  return count ?? 0;
}

/** Claims the start BEFORE it is made. Null when this ticket or screen already has one claimed or started. */
export async function claimSupportFixSession(input: SupportFixSessionSource & { startedByHrId: string | null }): Promise<SupportFixSession | null> {
  const { data, error } = await getSupabaseAdmin()
    .from(SESSIONS)
    .insert({
      conversation_id: input.conversationId ?? null,
      outage_id: input.outageId ?? null,
      started_by_hr_id: input.startedByHrId ? hrIdForStorage(input.startedByHrId) : null,
      status: "claimed",
    })
    .select(SESSION_COLUMNS)
    .maybeSingle();
  if (error && isUniqueViolation(error)) return null;
  throwIfError(error);
  return data ? sessionFrom(data as Row) : null;
}

/** Writes how the start ended. A failure keeps only a short code, so the ticket can be tried again. */
export async function finishSupportFixSession(id: string, result: { ok: true; sessionId: string; sessionUrl: string; startedAt: string } | { failCode: string; ok: false }): Promise<SupportFixSession | null> {
  const patch: Row = result.ok
    ? { session_id: result.sessionId.slice(0, 200), session_url: result.sessionUrl.slice(0, 400), started_at: result.startedAt, status: "started" }
    : { fail_code: result.failCode.slice(0, 80), status: "failed" };
  const { data, error } = await getSupabaseAdmin().from(SESSIONS).update(patch).eq("id", id).eq("status", "claimed").select(SESSION_COLUMNS);
  throwIfError(error);
  const row = ((data ?? []) as Row[])[0];
  return row ? sessionFrom(row) : null;
}

export async function listSupportFixSessions(limit: number): Promise<SupportFixSession[]> {
  const { data, error } = await getSupabaseAdmin().from(SESSIONS).select(SESSION_COLUMNS).order("created_at", { ascending: false }).limit(limit);
  throwIfError(error);
  return ((data ?? []) as Row[]).map(sessionFrom);
}
