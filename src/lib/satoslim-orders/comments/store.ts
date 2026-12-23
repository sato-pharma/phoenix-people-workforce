import { namesByHrId } from "@/lib/employees/names-by-hr-id";
import { hrIdForStorage } from "@/lib/hr-id";
import { fetchAllRows } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import {
  COMMENT_CAMPAIGN,
  COMMENT_INSTAGRAM_CLOSED,
  COMMENT_PERSON_KEPT_MS,
  COMMENT_SKIP_WORDS,
  commentKey,
  commentSettingsFromRow,
  commentSettingsWrite,
  keptCommentText,
  personKey,
  type CommentConnection,
  type CommentPlatform,
  type CommentSettings,
  type CommentSettingsPatch,
  type CommentSettingsRow,
  type SatoslimComment,
} from "./rules";

/**
 * The private replies' database half. Rules: ./rules.ts.
 *
 * Every read and write THROWS: the run must not guess who was already answered, and the screen must not show "Off" for a
 * switch it could not read.
 */

const SETTINGS = "satoslim_comment_settings";
const REPLIES = "satoslim_comment_replies";

export async function loadCommentSettings(): Promise<CommentSettings> {
  const { data, error } = await getSupabaseAdmin().from(SETTINGS).select("*").eq("id", 1).maybeSingle();
  if (error) throw new Error(`The comment reply settings could not be read: ${error.message}`);
  return commentSettingsFromRow((data ?? null) as CommentSettingsRow | null);
}

export async function saveCommentSettings(patch: CommentSettingsPatch, actorHrId: string | null, now = new Date()): Promise<CommentSettings> {
  const row = commentSettingsWrite(await loadCommentSettings(), patch, now);
  // The saved row comes back with the save: a second read that failed would show "OFF" over a switch that is on.
  const { data, error } = await getSupabaseAdmin()
    .from(SETTINGS)
    .upsert({ ...row, id: 1, updated_at: now.toISOString(), updated_by_hr_id: hrIdForStorage(actorHrId) }, { onConflict: "id" })
    .select("*")
    .single();
  if (error) throw new Error(`The comment reply settings could not be saved: ${error.message}`);
  return commentSettingsFromRow(data as CommentSettingsRow);
}

/**
 * What the run found. Written only while the switch is still on, so a run that ends after another one was blocked, or
 * after he turned it off, never writes over that. `alert` waits in the row until Telegram takes it.
 */
export type CommentRunPatch = {
  connection: CommentConnection;
  detail: string | null;
  at: string;
  /** Everything was read and nothing refused: `last_read_at` is the last such run. */
  allRight: boolean;
  switchOff: boolean;
  alert: string | null;
  /** Nothing is sent before this time; null = nothing holds the next message back. */
  nextSendAt: string | null;
  /** What was read, or null when nothing was, and then the last figures stay. */
  read: { posts: number; comments: number } | null;
};

export async function saveCommentRun(patch: CommentRunPatch): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from(SETTINGS)
    .update({
      connection: patch.connection,
      connection_detail: patch.detail,
      last_run_at: patch.at,
      next_send_at: patch.nextSendAt,
      ...(patch.read ? { comments_read: patch.read.comments, posts_read: patch.read.posts } : {}),
      ...(patch.allRight ? { last_read_at: patch.at } : {}),
      ...(patch.alert ? { pending_alert: patch.alert } : {}),
      ...(patch.switchOff ? { enabled: false } : {}),
    })
    .eq("id", 1)
    .eq("enabled", true);
  if (error) throw new Error(`The comment run could not be saved: ${error.message}`);
}

/** Telegram took it. Only that same message is cleared, never a newer one. */
export async function clearCommentAlert(message: string): Promise<void> {
  const { error } = await getSupabaseAdmin().from(SETTINGS).update({ pending_alert: null }).eq("id", 1).eq("pending_alert", message);
  if (error) throw new Error(`The comment alert could not be cleared: ${error.message}`);
}

/** Which of these comments are settled in the table. Asked in small groups: the ids travel in the address. */
export async function knownComments(comments: readonly SatoslimComment[]): Promise<Set<string>> {
  const known = new Set<string>();
  for (let start = 0; start < comments.length; start += 100) {
    const ids = comments.slice(start, start + 100).map((comment) => comment.id);
    // "waiting" is not settled: Meta refused the connection, so the comment is offered again.
    const { data, error } = await getSupabaseAdmin().from(REPLIES).select("platform, comment_id").in("comment_id", ids).neq("status", "waiting");
    if (error) throw new Error(`The answered comments could not be read: ${error.message}`);
    for (const row of (data ?? []) as Array<{ platform: string; comment_id: string }>) known.add(commentKey({ id: row.comment_id, platform: row.platform }));
  }
  return known;
}

export type RecentReplies = {
  /** Everyone who got a private message, from Phoenix or from the page itself, or may have. */
  people: Set<string>;
  /** Everyone on the team's list since then, and everyone who still waits there, however long. */
  withTeam: Set<string>;
  /** Tries that went to Meta, refused ones too. */
  count: number;
  /** Meta already refused Instagram since `countSince`, so he has been told today. */
  instagramClosed: boolean;
};

/**
 * Who was answered or passed to the team since `peopleSince`, and how many tries went to Meta since `countSince`. Both
 * count from `acted_at`: a comment refused yesterday and sent today is today's message, not yesterday's.
 */
export async function recentReplies(peopleSince: string, countSince: string): Promise<RecentReplies> {
  const rows = await fetchAllRows<{ platform: string; person_id: string | null; acted_at: string; status: CommentRowStatus; reason: string | null; tries: number | null }>(
    () => getSupabaseAdmin().from(REPLIES).select("id, platform, person_id, acted_at, status, reason, tries").gte("acted_at", peopleSince),
    "id",
  );
  // 🔴 A mother who asked a month ago and still has no answer must not get an advert instead of one.
  const unanswered = await fetchAllRows<{ platform: string; person_id: string }>(
    () => getSupabaseAdmin().from(REPLIES).select("id, platform, person_id").eq("status", "team").is("answered_at", null).not("person_id", "is", null),
    "id",
  );
  const recent: RecentReplies = { count: 0, instagramClosed: false, people: new Set(), withTeam: new Set() };
  for (const row of unanswered) recent.withTeam.add(personKey({ personId: row.person_id, platform: row.platform }) as string);
  for (const row of rows) {
    const key = personKey({ personId: row.person_id, platform: row.platform });
    // A refused try reached nobody, so that person may still be answered under another comment.
    const reached = row.status === "claimed" || row.status === "sent" || row.status === "unsure" || (row.status === "skipped" && row.reason === COMMENT_SKIP_WORDS.answered);
    if (key && reached) recent.people.add(key);
    if (key && row.status === "team") recent.withTeam.add(key);
    if (Date.parse(row.acted_at) < Date.parse(countSince)) continue;
    recent.count += row.tries ?? 0;
    if (row.status === "team" && row.reason === COMMENT_INSTAGRAM_CLOSED) recent.instagramClosed = true;
  }
  return recent;
}

export type CommentRowStatus = "claimed" | "sent" | "unsure" | "failed" | "waiting" | "skipped" | "team";

/** A row this run holds, and how many times its comment has now been offered to Meta. */
export type CommentClaim = { id: string; tries: number };

/**
 * THE CLAIM. Unique on the comment: null means another run holds it or it is settled, and the caller sends nothing. A
 * comment that waits after a refusal is taken up again, only from "waiting" and only from the count that was read.
 */
export async function claimComment(comment: SatoslimComment, status: "claimed" | "skipped" | "team", reason: string | null, at: string): Promise<CommentClaim | null> {
  const supabase = getSupabaseAdmin();
  const sending = status === "claimed" ? 1 : 0;
  const { data, error } = await supabase
    .from(REPLIES)
    .insert({ acted_at: at, comment_id: comment.id, comment_text: keptCommentText(comment.text), commented_at: comment.at, link: comment.link, person_id: comment.personId, platform: comment.platform, reason, status, tries: sending })
    .select("id")
    .single();
  if (!error) return { id: String((data as { id: string }).id), tries: sending };
  if (error.code !== "23505") throw new Error(`The comment could not be claimed: ${error.message}`);

  const { data: rows, error: readError } = await supabase.from(REPLIES).select("id, tries").eq("platform", comment.platform).eq("comment_id", comment.id).eq("status", "waiting").limit(1);
  if (readError) throw new Error(`The waiting comment could not be read: ${readError.message}`);
  const waiting = (rows as Array<{ id: string; tries: number }> | null)?.[0];
  if (!waiting) return null;
  const tries = waiting.tries + sending;
  const { data: taken, error: takeError } = await supabase.from(REPLIES).update({ acted_at: at, reason, status, tries }).eq("id", waiting.id).eq("status", "waiting").eq("tries", waiting.tries).select("id");
  if (takeError) throw new Error(`The waiting comment could not be claimed: ${takeError.message}`);
  return (taken ?? []).length === 1 ? { id: waiting.id, tries } : null;
}

/** `tries` is given only to take a try back: Meta was busy, or refused the whole page, which is not this comment's fault. */
export async function settleComment(id: string, status: "sent" | "unsure" | "failed" | "waiting" | "skipped" | "team", reason: string | null, at: string, tries?: number): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from(REPLIES)
    .update({ reason, sent_at: status === "sent" ? at : null, status, ...(tries === undefined ? {} : { tries }) })
    .eq("id", id);
  if (error) throw new Error(`The private reply could not be recorded: ${error.message}`);
}

const DAY_MS = 24 * 60 * 60 * 1000;
const daysAgo = (now: Date, days: number): string => new Date(now.getTime() - days * DAY_MS).toISOString();

/**
 * Nothing a stranger wrote is kept longer than it is used: Meta's id of the person for the one-message-in-seven-days
 * rule, or while they wait for the team; the words and the link for the lists on the pages. The row stays, so no comment
 * is ever answered twice.
 */
export async function forgetOldComments(now: Date): Promise<void> {
  const supabase = getSupabaseAdmin();
  const weekOver = new Date(now.getTime() - COMMENT_PERSON_KEPT_MS).toISOString();
  const answers = await Promise.all([
    supabase.from(REPLIES).update({ person_id: null }).lt("acted_at", weekOver).neq("status", "team").not("person_id", "is", null),
    supabase.from(REPLIES).update({ person_id: null }).lt("acted_at", weekOver).eq("status", "team").not("answered_at", "is", null).not("person_id", "is", null),
    supabase.from(REPLIES).update({ person_id: null }).lt("acted_at", daysAgo(now, COMMENT_TEAM_DAYS)).eq("status", "team").not("person_id", "is", null),
    supabase.from(REPLIES).update({ comment_text: "", link: null }).lt("acted_at", daysAgo(now, COMMENT_LISTED_DAYS)).neq("status", "team").neq("comment_text", ""),
    supabase.from(REPLIES).update({ comment_text: "", link: null }).lt("acted_at", daysAgo(now, COMMENT_TEAM_DAYS)).eq("status", "team").neq("comment_text", ""),
  ]);
  for (const answer of answers) if (answer.error) throw new Error(`The old comments could not be emptied: ${answer.error.message}`);
}

// ── What the two pages show ──

/** `actedAt` is when Phoenix last took it up. */
export type CommentListing = { id: string; platform: CommentPlatform; text: string; status: CommentRowStatus; reason: string | null; link: string | null; commentedAt: string; actedAt: string };
export type AnsweredComment = CommentListing & { answeredAt: string; /** Null when the name could not be read. */ answeredBy: string | null };
export type CommentOverview = { rows: CommentListing[]; sent30: number; orders30: number };
export type CommentTeamList = { /** Nobody answered these yet, newest first. */ waiting: CommentListing[]; /** All of them, also past the rows shown. */ waitingTotal: number; answered: AnsweredComment[] };

type ListedRow = { id: string; platform: CommentPlatform; comment_text: string; status: CommentRowStatus; reason: string | null; link: string | null; commented_at: string; acted_at: string; answered_at?: string | null; answered_by_hr_id?: string | null };

const LISTED = "id, platform, comment_text, status, reason, link, commented_at, acted_at";
export const COMMENT_TEAM_ROWS = 200;
export const COMMENT_ANSWERED_ROWS = 50;
export const COMMENT_LATEST_ROWS = 100;
export const COMMENT_LISTED_DAYS = 30;
/** A comment nobody answered stays on the team's list this long. */
export const COMMENT_TEAM_DAYS = 90;

function listing(row: ListedRow): CommentListing {
  return { actedAt: row.acted_at, commentedAt: row.commented_at, id: row.id, link: row.link, platform: row.platform, reason: row.reason, status: row.status, text: row.comment_text };
}

/** The price questions and the two counts, last 30 days. Throws: the page says it could not be read, never zero. */
export async function loadCommentOverview(now = new Date()): Promise<CommentOverview> {
  const since = daysAgo(now, COMMENT_LISTED_DAYS);
  const supabase = getSupabaseAdmin();
  const [rows, sent, orders] = await Promise.all([
    supabase.from(REPLIES).select(LISTED).gte("acted_at", since).neq("status", "team").order("commented_at", { ascending: false }).limit(COMMENT_LATEST_ROWS),
    supabase.from(REPLIES).select("id", { count: "exact", head: true }).eq("status", "sent").gte("acted_at", since),
    supabase.from("satoslim_online_orders").select("easy_orders_id", { count: "exact", head: true }).eq("utm_campaign", COMMENT_CAMPAIGN).neq("status", "canceled").gte("ordered_at", since),
  ]);
  for (const answer of [rows, sent, orders]) if (answer.error) throw new Error(`The comments could not be read: ${answer.error.message}`);
  return { orders30: orders.count ?? 0, rows: ((rows.data ?? []) as ListedRow[]).map(listing), sent30: sent.count ?? 0 };
}

/** The team's list, for both pages: who still waits, and what was answered and by whom. Throws, like the rest. */
export async function loadCommentTeam(now = new Date()): Promise<CommentTeamList> {
  const team = (columns: string, options?: { count: "exact" }) => getSupabaseAdmin().from(REPLIES).select(columns, options).eq("status", "team");
  const [waiting, answered] = await Promise.all([
    team(LISTED, { count: "exact" }).is("answered_at", null).gte("acted_at", daysAgo(now, COMMENT_TEAM_DAYS)).order("commented_at", { ascending: false }).limit(COMMENT_TEAM_ROWS),
    team(`${LISTED}, answered_at, answered_by_hr_id`).gte("answered_at", daysAgo(now, COMMENT_LISTED_DAYS)).order("answered_at", { ascending: false }).limit(COMMENT_ANSWERED_ROWS),
  ]);
  for (const answer of [waiting, answered]) if (answer.error) throw new Error(`The team's comments could not be read: ${answer.error.message}`);
  const waitingRows = ((waiting.data ?? []) as unknown as ListedRow[]).map(listing);
  const answeredRows = (answered.data ?? []) as unknown as ListedRow[];
  // A name that could not be read is left out; the list itself is never lost over it.
  const names = await namesByHrId(answeredRows.map((row) => row.answered_by_hr_id)).catch(() => null);
  return {
    answered: answeredRows.map((row) => ({ ...listing(row), answeredAt: row.answered_at ?? row.acted_at, answeredBy: names?.get(row.answered_by_hr_id) ?? null })),
    waiting: waitingRows,
    waitingTotal: waiting.count ?? waitingRows.length,
  };
}

/**
 * A person answered it, or takes that back. Two people pressing at once keeps the first one's name. False = there is no
 * such comment on the team's list. It records what a person did; it sends nothing to anyone.
 */
export async function markCommentAnswered(id: string, answered: boolean, byHrId: string | null, now = new Date()): Promise<boolean> {
  const supabase = getSupabaseAdmin();
  const row = supabase.from(REPLIES).update(answered ? { answered_at: now.toISOString(), answered_by_hr_id: byHrId } : { answered_at: null, answered_by_hr_id: null }).eq("id", id).eq("status", "team");
  const { data, error } = await (answered ? row.is("answered_at", null) : row).select("id");
  if (error) throw new Error(`"Answered" could not be saved: ${error.message}`);
  if ((data ?? []).length > 0) return true;
  const { data: there, error: readError } = await supabase.from(REPLIES).select("id").eq("id", id).eq("status", "team").limit(1);
  if (readError) throw new Error(`The comment could not be read: ${readError.message}`);
  return (there ?? []).length > 0;
}

// ── The bell ──

/** The comments nobody was told of, newest first, since when the oldest waits, and when the team was last told of any. */
export async function untoldTeamComments(now: Date): Promise<{ ids: string[]; lastToldAt: string | null; oldestAt: string | null }> {
  const team = () => getSupabaseAdmin().from(REPLIES).select("id, told_at, acted_at").eq("status", "team");
  const untoldRows = () => team().is("answered_at", null).is("told_at", null).gte("acted_at", daysAgo(now, COMMENT_TEAM_DAYS));
  const [untold, oldest, last] = await Promise.all([
    untoldRows().order("acted_at", { ascending: false }).order("id", { ascending: false }).limit(COMMENT_TEAM_ROWS),
    untoldRows().order("acted_at", { ascending: true }).limit(1),
    team().not("told_at", "is", null).order("told_at", { ascending: false }).limit(1),
  ]);
  for (const answer of [untold, oldest, last]) if (answer.error) throw new Error(`The team's new comments could not be read: ${answer.error.message}`);
  const told = (last.data ?? []) as Array<{ told_at: string }>;
  return {
    ids: ((untold.data ?? []) as Array<{ id: string }>).map((row) => row.id),
    lastToldAt: told[0]?.told_at ?? null,
    oldestAt: ((oldest.data ?? []) as Array<{ acted_at: string }>)[0]?.acted_at ?? null,
  };
}

export async function markTeamTold(ids: readonly string[], at: string): Promise<void> {
  for (let start = 0; start < ids.length; start += 100) {
    const { error } = await getSupabaseAdmin().from(REPLIES).update({ told_at: at }).in("id", ids.slice(start, start + 100)).is("told_at", null);
    if (error) throw new Error(`The team's comments could not be marked as told: ${error.message}`);
  }
}
