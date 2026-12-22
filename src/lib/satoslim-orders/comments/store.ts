import { fetchAllRows } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import {
  COMMENT_CAMPAIGN,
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
    .upsert({ ...row, id: 1, updated_at: now.toISOString(), updated_by_hr_id: actorHrId }, { onConflict: "id" })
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
  /** Everyone on the team's list. */
  withTeam: Set<string>;
  /** Tries that went to Meta, refused ones too. */
  count: number;
};

/** Who was answered or passed to the team since `peopleSince`, and how many tries went to Meta since `countSince`. */
export async function recentReplies(peopleSince: string, countSince: string): Promise<RecentReplies> {
  const rows = await fetchAllRows<{ platform: string; person_id: string | null; created_at: string; status: CommentRowStatus; reason: string | null; tries: number | null }>(
    () => getSupabaseAdmin().from(REPLIES).select("id, platform, person_id, created_at, status, reason, tries").gte("created_at", peopleSince),
    "id",
  );
  const recent: RecentReplies = { count: 0, people: new Set(), withTeam: new Set() };
  for (const row of rows) {
    const key = personKey({ personId: row.person_id, platform: row.platform });
    // A refused try reached nobody, so that person may still be answered under another comment.
    const reached = row.status === "claimed" || row.status === "sent" || row.status === "unsure" || (row.status === "skipped" && row.reason === COMMENT_SKIP_WORDS.answered);
    if (key && reached) recent.people.add(key);
    if (key && row.status === "team") recent.withTeam.add(key);
    if (Date.parse(row.created_at) >= Date.parse(countSince)) recent.count += row.tries ?? 0;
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
export async function claimComment(comment: SatoslimComment, status: "claimed" | "skipped" | "team", reason: string | null): Promise<CommentClaim | null> {
  const supabase = getSupabaseAdmin();
  const sending = status === "claimed" ? 1 : 0;
  const { data, error } = await supabase
    .from(REPLIES)
    .insert({ comment_id: comment.id, comment_text: keptCommentText(comment.text), commented_at: comment.at, link: comment.link, person_id: comment.personId, platform: comment.platform, reason, status, tries: sending })
    .select("id")
    .single();
  if (!error) return { id: String((data as { id: string }).id), tries: sending };
  if (error.code !== "23505") throw new Error(`The comment could not be claimed: ${error.message}`);

  const { data: rows, error: readError } = await supabase.from(REPLIES).select("id, tries").eq("platform", comment.platform).eq("comment_id", comment.id).eq("status", "waiting").limit(1);
  if (readError) throw new Error(`The waiting comment could not be read: ${readError.message}`);
  const waiting = (rows as Array<{ id: string; tries: number }> | null)?.[0];
  if (!waiting) return null;
  const tries = waiting.tries + sending;
  const { data: taken, error: takeError } = await supabase.from(REPLIES).update({ reason, status, tries }).eq("id", waiting.id).eq("status", "waiting").eq("tries", waiting.tries).select("id");
  if (takeError) throw new Error(`The waiting comment could not be claimed: ${takeError.message}`);
  return (taken ?? []).length === 1 ? { id: waiting.id, tries } : null;
}

/** `tries` is given only to take a try back: Meta was busy, or refused the whole page, which is not this comment's fault. */
export async function settleComment(id: string, status: "sent" | "unsure" | "failed" | "waiting", reason: string | null, at: string, tries?: number): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from(REPLIES)
    .update({ reason, sent_at: status === "sent" ? at : null, status, ...(tries === undefined ? {} : { tries }) })
    .eq("id", id);
  if (error) throw new Error(`The private reply could not be recorded: ${error.message}`);
}

/** Meta's id of a person is kept only as long as the one-message-in-seven-days rule needs it. */
export async function forgetPeople(before: string): Promise<void> {
  const { error } = await getSupabaseAdmin().from(REPLIES).update({ person_id: null }).lt("created_at", before).not("person_id", "is", null);
  if (error) throw new Error(`The old person ids could not be emptied: ${error.message}`);
}

export type CommentListing = { id: string; platform: CommentPlatform; text: string; status: CommentRowStatus; reason: string | null; link: string | null; commentedAt: string; createdAt: string };
export type CommentOverview = { /** For a person, last 30 days, on its own so a busy day of answers never pushes one off. */ team: CommentListing[]; rows: CommentListing[]; sent30: number; team30: number; orders30: number };

type ListedRow = { id: string; platform: CommentPlatform; comment_text: string; status: CommentRowStatus; reason: string | null; link: string | null; commented_at: string; created_at: string };

export const COMMENT_TEAM_ROWS = 200;
export const COMMENT_LATEST_ROWS = 100;

/** The page's two lists and its three counts, last 30 days. Throws: the page says it could not be read, never zero. */
export async function loadCommentOverview(now = new Date()): Promise<CommentOverview> {
  const since = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const supabase = getSupabaseAdmin();
  const counted = (status: CommentRowStatus) => supabase.from(REPLIES).select("id", { count: "exact", head: true }).eq("status", status).gte("created_at", since);
  const listed = () => supabase.from(REPLIES).select("id, platform, comment_text, status, reason, link, commented_at, created_at").gte("created_at", since).order("commented_at", { ascending: false });
  const [team, rows, sent, teamCount, orders] = await Promise.all([
    listed().eq("status", "team").limit(COMMENT_TEAM_ROWS),
    listed().neq("status", "team").limit(COMMENT_LATEST_ROWS),
    counted("sent"),
    counted("team"),
    supabase.from("satoslim_online_orders").select("easy_orders_id", { count: "exact", head: true }).eq("utm_campaign", COMMENT_CAMPAIGN).neq("status", "canceled").gte("ordered_at", since),
  ]);
  for (const answer of [team, rows, sent, teamCount, orders]) if (answer.error) throw new Error(`The comments could not be read: ${answer.error.message}`);
  const listing = (data: unknown): CommentListing[] =>
    ((data ?? []) as ListedRow[]).map((row) => ({
      commentedAt: row.commented_at,
      createdAt: row.created_at,
      id: row.id,
      link: row.link,
      platform: row.platform,
      reason: row.reason,
      status: row.status,
      text: row.comment_text,
    }));
  return { orders30: orders.count ?? 0, rows: listing(rows.data), sent30: sent.count ?? 0, team: listing(team.data), team30: teamCount.count ?? 0 };
}
