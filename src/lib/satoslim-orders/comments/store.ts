import { fetchAllRows } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import {
  COMMENT_CAMPAIGN,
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
  const { error } = await getSupabaseAdmin()
    .from(SETTINGS)
    .upsert({ ...row, id: 1, updated_at: now.toISOString(), updated_by_hr_id: actorHrId }, { onConflict: "id" });
  if (error) throw new Error(`The comment reply settings could not be saved: ${error.message}`);
  return loadCommentSettings();
}

/**
 * What the run found. Written only while the switch is still on, so a run that ends after another one was blocked, or
 * after he turned it off, never writes over that. `alert` waits in the row until Telegram takes it.
 */
export async function saveCommentRun(patch: { connection: CommentConnection; detail: string | null; at: string; read: boolean; switchOff: boolean; alert: string | null }): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from(SETTINGS)
    .update({
      connection: patch.connection,
      connection_detail: patch.detail,
      last_run_at: patch.at,
      ...(patch.read ? { last_read_at: patch.at } : {}),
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

/** Which of these comments are already in the table. Asked in small groups: the ids travel in the address. */
export async function knownComments(comments: readonly SatoslimComment[]): Promise<Set<string>> {
  const known = new Set<string>();
  for (let start = 0; start < comments.length; start += 100) {
    const ids = comments.slice(start, start + 100).map((comment) => comment.id);
    const { data, error } = await getSupabaseAdmin().from(REPLIES).select("platform, comment_id").in("comment_id", ids);
    if (error) throw new Error(`The answered comments could not be read: ${error.message}`);
    for (const row of (data ?? []) as Array<{ platform: string; comment_id: string }>) known.add(commentKey({ id: row.comment_id, platform: row.platform }));
  }
  return known;
}

/** Everyone privately answered since then, and how many went out since the second time. */
export async function recentReplies(peopleSince: string, countSince: string): Promise<{ people: Set<string>; count: number }> {
  const rows = await fetchAllRows<{ platform: string; person_id: string | null; created_at: string }>(
    () => getSupabaseAdmin().from(REPLIES).select("id, platform, person_id, created_at").in("status", ["claimed", "sent", "unsure"]).gte("created_at", peopleSince),
    "id",
  );
  const people = new Set<string>();
  let count = 0;
  for (const row of rows) {
    const key = personKey({ personId: row.person_id, platform: row.platform });
    if (key) people.add(key);
    if (Date.parse(row.created_at) >= Date.parse(countSince)) count += 1;
  }
  return { count, people };
}

export type CommentRowStatus = "claimed" | "sent" | "unsure" | "failed" | "skipped" | "team";

/** THE CLAIM. Unique on the comment: false means another run holds it, and the caller sends nothing. */
export async function claimComment(comment: SatoslimComment, status: "claimed" | "skipped" | "team", reason: string | null): Promise<string | null> {
  const { data, error } = await getSupabaseAdmin()
    .from(REPLIES)
    .insert({ comment_id: comment.id, comment_text: keptCommentText(comment.text), commented_at: comment.at, link: comment.link, person_id: comment.personId, platform: comment.platform, reason, status })
    .select("id")
    .single();
  if (error) {
    if (error.code === "23505") return null;
    throw new Error(`The comment could not be claimed: ${error.message}`);
  }
  return String((data as { id: string }).id);
}

export async function settleComment(id: string, status: "sent" | "unsure" | "failed", reason: string | null, at: string): Promise<void> {
  const { error } = await getSupabaseAdmin().from(REPLIES).update({ reason, sent_at: status === "sent" ? at : null, status }).eq("id", id);
  if (error) throw new Error(`The private reply could not be recorded: ${error.message}`);
}

/** Gives a claim back when Meta refused the whole connection, so the comment is answered once it is put right. */
export async function releaseComment(id: string): Promise<void> {
  const { error } = await getSupabaseAdmin().from(REPLIES).delete().eq("id", id).eq("status", "claimed");
  if (error) throw new Error(`The comment could not be given back: ${error.message}`);
}

export type CommentListing = { id: string; platform: CommentPlatform; text: string; status: CommentRowStatus; reason: string | null; link: string | null; commentedAt: string };
export type CommentOverview = { rows: CommentListing[]; sent30: number; team30: number; orders30: number };

/** The page's list and its three counts, last 30 days. Throws: the page says it could not be read, never zero. */
export async function loadCommentOverview(now = new Date()): Promise<CommentOverview> {
  const since = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const supabase = getSupabaseAdmin();
  const counted = (status: CommentRowStatus) => supabase.from(REPLIES).select("id", { count: "exact", head: true }).eq("status", status).gte("created_at", since);
  const [rows, sent, team, orders] = await Promise.all([
    supabase.from(REPLIES).select("id, platform, comment_text, status, reason, link, commented_at").order("commented_at", { ascending: false }).limit(100),
    counted("sent"),
    counted("team"),
    supabase.from("satoslim_online_orders").select("easy_orders_id", { count: "exact", head: true }).eq("utm_campaign", COMMENT_CAMPAIGN).neq("status", "canceled").gte("ordered_at", since),
  ]);
  for (const answer of [rows, sent, team, orders]) if (answer.error) throw new Error(`The comments could not be read: ${answer.error.message}`);
  return {
    orders30: orders.count ?? 0,
    rows: ((rows.data ?? []) as Array<{ id: string; platform: CommentPlatform; comment_text: string; status: CommentRowStatus; reason: string | null; link: string | null; commented_at: string }>).map((row) => ({
      commentedAt: row.commented_at,
      id: row.id,
      link: row.link,
      platform: row.platform,
      reason: row.reason,
      status: row.status,
      text: row.comment_text,
    })),
    sent30: sent.count ?? 0,
    team30: team.count ?? 0,
  };
}
