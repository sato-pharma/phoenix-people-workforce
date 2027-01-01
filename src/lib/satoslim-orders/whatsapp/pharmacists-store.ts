import { logWarning } from "@/lib/observability/log";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { cairoChatTime } from "./chats-shape";
import { NO_PHARMACISTS_PRIVATE, pharmacistsGroupLink, type PharmacistRow, type PharmacistsPrivate } from "./pharmacists-shape";
import { stillWaiting, type SatoslimAnswers } from "./rules";

/**
 * The pharmacists' database half. Rules: ./pharmacists-shape.ts.
 *
 * READS HERE THROW, except the two the webhook asks: a table that is not there yet, or a failed read, must never cost
 * Meta its answer, and the delivery then goes on as if there were no campaign.
 */

const PHARMACISTS = "satoslim_pharmacists";
const SENDS = "satoslim_pharmacist_sends";
/** The closed store the WhatsApp Inbox already uses. */
const PICTURES = "whatsapp-inbox-media";
const COLUMNS = "wa_id, source, agreed_at, pharmacy, answers, last_inbound_at, last_sent_at, team_answered_through, created_at";

type DbError = { code?: string; message: string };
const failed = (what: string, error: DbError): Error => new Error(`${what}: ${error.message}`);
/** The tables are not in this database yet. */
const notInstalled = (error: DbError): boolean => error.code === "42P01" || error.code === "PGRST205";

// ── The chat ──

/** What Phoenix holds of these numbers, for the webhook. NEVER throws: unread means nobody, and the delivery goes on. */
export async function pharmacistsAmong(waIds: readonly string[]): Promise<Map<string, PharmacistRow>> {
  const out = new Map<string, PharmacistRow>();
  if (waIds.length === 0) return out;
  try {
    const { data, error } = await getSupabaseAdmin().from(PHARMACISTS).select(COLUMNS).in("wa_id", [...new Set(waIds)]);
    if (error && !notInstalled(error)) throw error;
    for (const row of (data ?? []) as PharmacistRow[]) out.set(row.wa_id, row);
  } catch (error) {
    logWarning("The Satoslim pharmacists could not be read for routing", { error, labels: { event: "satoslim_pharmacists_route_read_failed" } });
  }
  return out;
}

const words = (value: unknown, max: number): string | null => (typeof value === "string" && value.trim() && value.length <= max ? value : null);

/**
 * The trade price's words, its picture and the group's link, kept out of the open code. NEVER throws: unread, or not saved,
 * the chat goes on without them and a person answers what was earned.
 */
export async function readPharmacistsPrivate(): Promise<PharmacistsPrivate> {
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase.from("satoslim_whatsapp_settings").select("pharmacists_private").eq("id", 1).maybeSingle();
    if (error) throw error;
    const kept = ((data as { pharmacists_private?: Record<string, unknown> | null } | null)?.pharmacists_private ?? {}) as Record<string, unknown>;
    const path = words(kept.profit_picture, 200);
    const signed = path ? await supabase.storage.from(PICTURES).createSignedUrl(path, 60 * 60) : null;
    if (signed?.error) logWarning("The pharmacists' profit picture could not be opened", { error: signed.error, labels: { event: "satoslim_pharmacists_picture_unread" } });
    return { body: words(kept.body, 1024), file: words(kept.file, 1000), groupLink: pharmacistsGroupLink(words(kept.group_link, 200)), profit: words(kept.profit, 800), profitPicture: signed?.data?.signedUrl ?? null };
  } catch (error) {
    logWarning("The pharmacists' private words could not be read", { error, labels: { event: "satoslim_pharmacists_private_unread" } });
    return NO_PHARMACISTS_PRIVATE;
  }
}

/** One number's row, read for the answer itself. Throws. */
export async function pharmacistRow(waId: string): Promise<PharmacistRow | null> {
  const { data, error } = await getSupabaseAdmin().from(PHARMACISTS).select(COLUMNS).eq("wa_id", waId).maybeSingle();
  if (error) throw failed("The Satoslim pharmacist could not be read", error);
  return (data as PharmacistRow | null) ?? null;
}

/** The first message of a number nobody holds. False = another message of the same number made the row first. */
export async function openPharmacist(waId: string, source: PharmacistRow["source"], answers: SatoslimAnswers, patch: PharmacistPatch): Promise<boolean> {
  const { error } = await getSupabaseAdmin().from(PHARMACISTS).insert({ ...patch, answers, source, wa_id: waId });
  if (!error) return true;
  if (error.code === "23505") return false;
  throw failed("The Satoslim pharmacist could not be saved", error);
}

export type PharmacistPatch = Partial<{ agreed_at: string; agreed_how: string; answers: SatoslimAnswers; last_inbound_at: string; pharmacy: string }>;

/** Saves one turn only where the chat has not moved since it was read, as `saveSatoslimTurn` does for a buyer. */
export async function savePharmacistTurn(waId: string, readInboundAt: string | null, patch: PharmacistPatch): Promise<boolean> {
  const update = getSupabaseAdmin().from(PHARMACISTS).update(patch).eq("wa_id", waId);
  const { data, error } = await (readInboundAt === null ? update.is("last_inbound_at", null) : update.eq("last_inbound_at", readInboundAt)).select("wa_id");
  if (error) throw failed("The Satoslim pharmacist could not be saved", error);
  return (data ?? []).length === 1;
}

// ── The list a person reads ──

export type PharmacistWaiting = { waId: string; phone: string; pharmacy: string | null; words: string[]; files: number; at: string; atText: string };
export type PharmacistsBoard = { waiting: PharmacistWaiting[]; people: number; agreed: number };

/** Who waits for a person, oldest first, and how many there are. Null while the tables are not in this database. Throws. */
export async function readPharmacistsBoard(): Promise<PharmacistsBoard | null> {
  const supabase = getSupabaseAdmin();
  const [rows, people, agreed] = await Promise.all([
    supabase.from(PHARMACISTS).select(COLUMNS).not("answers->needs_human", "is", null).order("last_inbound_at", { ascending: true }),
    supabase.from(PHARMACISTS).select("wa_id", { count: "exact", head: true }),
    supabase.from(PHARMACISTS).select("wa_id", { count: "exact", head: true }).not("agreed_at", "is", null),
  ]);
  const error = rows.error ?? people.error ?? agreed.error;
  if (error && notInstalled(error)) return null;
  if (error) throw failed("The Satoslim pharmacists could not be read", error);
  const waiting = ((rows.data ?? []) as PharmacistRow[]).flatMap((row) => {
    const words = stillWaiting(row.answers, "needs_human", row.team_answered_through);
    if (words.length === 0 || !row.last_inbound_at) return [];
    return [{ at: row.last_inbound_at, atText: cairoChatTime(row.last_inbound_at), files: Array.isArray(row.answers?.files) ? row.answers.files.length : 0, pharmacy: row.pharmacy, phone: `+${row.wa_id}`, waId: row.wa_id, words: [...new Set(words)] }];
  });
  return { agreed: agreed.count ?? 0, people: people.count ?? 0, waiting };
}

/** "Answered" beside a pharmacist, never past the last message. False = no such number. */
export async function markPharmacistAnswered(waId: string, input: { through: string; byHrId: string | null }, now = new Date()): Promise<boolean> {
  const row = await pharmacistRow(waId);
  if (!row) return false;
  const last = row.last_inbound_at ?? row.created_at;
  const through = Date.parse(input.through) < Date.parse(last) ? input.through : last;
  const { data, error } = await getSupabaseAdmin()
    .from(PHARMACISTS)
    .update({ team_answered_at: now.toISOString(), team_answered_by_hr_id: input.byHrId, team_answered_through: through })
    .eq("wa_id", waId)
    .select("wa_id");
  if (error) throw failed("The Satoslim pharmacist could not be marked", error);
  return (data ?? []).length === 1;
}

// ── The paid message ──

/** The numbers that said yes and were never sent this template, the oldest yes first. Throws. */
export async function pharmacistsToWrite(template: string): Promise<string[]> {
  const supabase = getSupabaseAdmin();
  const [agreed, sent] = await Promise.all([
    supabase.from(PHARMACISTS).select("wa_id").not("agreed_at", "is", null).order("agreed_at", { ascending: true }),
    supabase.from(SENDS).select("wa_id").eq("template", template),
  ]);
  if (agreed.error) throw failed("The pharmacists who agreed could not be read", agreed.error);
  if (sent.error) throw failed("The pharmacists already written to could not be read", sent.error);
  const done = new Set(((sent.data ?? []) as Array<{ wa_id: string }>).map((row) => row.wa_id));
  return ((agreed.data ?? []) as Array<{ wa_id: string }>).map((row) => row.wa_id).filter((waId) => !done.has(waId));
}

/** THE CLAIM. False = this number already had this message, and the caller sends nothing. */
export async function claimPharmacistSend(waId: string, template: string, at: string): Promise<boolean> {
  const supabase = getSupabaseAdmin();
  const { error } = await supabase.from(SENDS).insert({ sent_at: at, template, wa_id: waId });
  if (error?.code === "23505") return false;
  if (error) throw failed("The pharmacists' claim could not be written", error);
  const { error: stampError } = await supabase.from(PHARMACISTS).update({ last_sent_at: at }).eq("wa_id", waId);
  if (stampError) throw failed("The pharmacists' claim could not be stamped", stampError);
  return true;
}

/** Keeps why Meta refused one. The claim stays: it is never sent again. */
export async function notePharmacistRefusal(waId: string, template: string, failure: string): Promise<void> {
  const { error } = await getSupabaseAdmin().from(SENDS).update({ failure }).eq("wa_id", waId).eq("template", template);
  if (error) throw failed("The refused pharmacists' message could not be recorded", error);
}
