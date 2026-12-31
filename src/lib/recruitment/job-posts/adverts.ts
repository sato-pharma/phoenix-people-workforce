// Recruitment — the job posts that carry a QR code, and what each one brought in.
//
// The code itself is worked out in advert-code.ts. This module writes down which advert a code belongs to,
// the moment something leaves the Job Posts page with it, and reads back the chats and CVs it started.
//
// 🔴 THE ROW IS WRITTEN BEFORE THE PICTURE IS HANDED OVER. A poster with a code nobody recorded would bring
// people Phoenix cannot place, for as long as the paper hangs, so a failed write refuses the download.
//
// SERVER ONLY — it reaches the database through the recruitment service-role client.

import { hrIdForStorage } from "@/lib/hr-id";
import { recruitmentDb, textOrNull } from "@/lib/recruitment/db";
import { JOB_POST_ADVERT_CODE_START, isJobPostAdvertCode, jobPostAdvertCode, jobPostAdvertKey, type JobPostAdvert } from "@/lib/recruitment/job-posts/advert-code";
import { printedAreaName } from "@/lib/recruitment/job-posts/area-names";
import { extractChannelCode, normalizeChannelCode } from "@/lib/recruitment/outreach/channel-code";
import { listJobPostChannels } from "@/lib/recruitment/outreach/job-post-channels";
import { fetchAllRows } from "@/lib/supabase/paginated";

const TABLE = "ats_job_post_adverts";
const COLUMNS = "code,title,area_noun,areas,line,channel_code,created_at,last_made_at";

/** One recorded advert, with the name of the place it is posted in. */
export type RecordedAdvert = JobPostAdvert & { code: string; place: string; lastMadeAt: string | null };

/** An advert that cannot be recorded as asked, in words the person can act on. */
export class JobPostAdvertError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "JobPostAdvertError";
  }
}

function mapAdvert(row: Record<string, unknown>, places: ReadonlyMap<string, string>): RecordedAdvert {
  const channelCode = String(row.channel_code ?? "");
  return {
    areaNoun: row.area_noun === "region" ? "region" : "area",
    areas: Array.isArray(row.areas) ? row.areas.map(String) : [],
    channelCode,
    code: String(row.code ?? ""),
    lastMadeAt: textOrNull(row.last_made_at),
    line: textOrNull(row.line),
    place: places.get(channelCode) ?? "A place no longer listed",
    title: String(row.title ?? ""),
  };
}

/**
 * The places a post can be put up in: the list of places, less the two rows that stand for a phone CVs are
 * forwarded from. Those name who sent a CV on, and nobody posts there.
 */
export async function listPostPlaces(): Promise<Array<{ code: string; name: string }>> {
  return (await listJobPostChannels()).filter((channel) => channel.forwarderIdentifiers.length === 0).map(({ code, name }) => ({ code, name }));
}

/** The place a post may be sent to: on that list and in use. The browser names it; this decides. */
export async function requireAdvertPlace(channelCode: string | null | undefined): Promise<{ code: string; name: string }> {
  const code = normalizeChannelCode(channelCode);
  const found = code ? (await listPostPlaces()).find((place) => place.code === code) : undefined;
  if (!found) throw new JobPostAdvertError("That place is not on the list of places you post in. Choose it again.");
  return found;
}

/**
 * Write down every advert about to leave the page. The same advert again only moves its "last made" time.
 * Two different adverts that work out to one code (about one chance in a billion for a pair) are refused:
 * the second would count its people under the first.
 */
export async function recordJobPostAdverts(adverts: readonly JobPostAdvert[], made: { design: string | null; hrId: string | null }): Promise<void> {
  if (!adverts.length) return;
  const byCode = new Map(adverts.map((advert) => [jobPostAdvertCode(advert), advert] as const));
  const supabase = recruitmentDb();
  const now = new Date().toISOString();
  const { error } = await supabase.from(TABLE).upsert(
    [...byCode].map(([code, advert]) => ({
      area_noun: advert.areaNoun,
      areas: [...advert.areas],
      channel_code: advert.channelCode,
      code,
      created_by_hr_id: hrIdForStorage(made.hrId),
      design: made.design,
      line: advert.line,
      title: advert.title,
    })),
    { ignoreDuplicates: true, onConflict: "code" },
  );
  if (error) throw new Error(error.message);
  const { data, error: touchError } = await supabase
    .from(TABLE)
    .update({ last_made_at: now, ...(made.design ? { design: made.design } : {}) })
    .in("code", [...byCode.keys()])
    .select(COLUMNS);
  if (touchError) throw new Error(touchError.message);
  const stored = new Map((data ?? []).map((row) => [String((row as Record<string, unknown>).code), mapAdvert(row as Record<string, unknown>, new Map())] as const));
  for (const [code, advert] of byCode) {
    const row = stored.get(code);
    if (!row) throw new Error(`The advert ${code} was not recorded.`);
    if (jobPostAdvertKey(row) !== jobPostAdvertKey(advert)) {
      throw new JobPostAdvertError("Another advert already uses this code. Change the job title slightly, or choose another place, and try again.");
    }
  }
}

/** Every recorded advert, the newest first. */
export async function listJobPostAdverts(): Promise<RecordedAdvert[]> {
  const [rows, channels] = await Promise.all([
    fetchAllRows<Record<string, unknown>>(() => recruitmentDb().from(TABLE).select(COLUMNS), "code"),
    listJobPostChannels({ includeInactive: true }),
  ]);
  const places = new Map(channels.map((channel) => [channel.code, channel.name] as const));
  return rows.map((row) => mapAdvert(row, places)).sort((a, b) => (b.lastMadeAt ?? "").localeCompare(a.lastMadeAt ?? "") || a.code.localeCompare(b.code));
}

/** What one advert brought in. */
export type AdvertResult = RecordedAdvert & {
  /** Different people whose WhatsApp message carried this advert's code. */
  chats: number;
  /** Different candidates whose CV was traced to it. */
  candidates: number;
};

/** Counts people, never messages: one person who writes three times, or sends three files, is one. */
export function countAdvertResults(
  adverts: readonly RecordedAdvert[],
  messages: ReadonlyArray<{ body: string | null; person: string | null }>,
  intake: ReadonlyArray<{ code: string | null; candidateId: string | null }>,
): AdvertResult[] {
  const chats = new Map<string, Set<string>>();
  const candidates = new Map<string, Set<string>>();
  const add = (into: Map<string, Set<string>>, code: string | null, who: string | null) => {
    if (!code || !who) return;
    const set = into.get(code) ?? new Set<string>();
    set.add(who);
    into.set(code, set);
  };
  for (const message of messages) add(chats, extractChannelCode([message.body]), message.person);
  for (const event of intake) add(candidates, normalizeChannelCode(event.code), event.candidateId);
  return adverts.map((advert) => ({ ...advert, candidates: candidates.get(advert.code)?.size ?? 0, chats: chats.get(advert.code)?.size ?? 0 }));
}

/** Every advert with the people it brought: chats from the WhatsApp Inbox, CVs from the intake record. */
export async function listJobPostAdvertResults(): Promise<AdvertResult[]> {
  const supabase = recruitmentDb();
  const [adverts, messages, intake] = await Promise.all([
    listJobPostAdverts(),
    fetchAllRows<Record<string, unknown>>(
      () => supabase.from("whatsapp_inbox_messages").select("id,body,conversation_id").eq("direction", "inbound").ilike("body", `%${JOB_POST_ADVERT_CODE_START}%`),
      "id",
    ),
    fetchAllRows<Record<string, unknown>>(
      () =>
        supabase
          .from("ats_cv_intake_events")
          .select("id,candidate_id,source_channel_code")
          .like("source_channel_code", `${JOB_POST_ADVERT_CODE_START}%`)
          .in("outcome", ["candidate_created", "candidate_matched"]),
      "id",
    ),
  ]);
  return countAdvertResults(
    adverts,
    messages.map((row) => ({ body: textOrNull(row.body), person: textOrNull(row.conversation_id) })),
    intake.map((row) => ({ candidateId: textOrNull(row.candidate_id), code: textOrNull(row.source_channel_code) })),
  );
}

/** "Medical Representative, Nasr City and Heliopolis, CNS line", the way a person would name the post. */
export function advertWords(advert: Pick<JobPostAdvert, "title" | "areas" | "line">): string {
  const names = advert.areas.map(printedAreaName);
  const where = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : (names[0] ?? "");
  return [advert.title, where, advert.line ? `${advert.line} line` : ""].filter(Boolean).join(", ");
}

/**
 * The post one candidate came from, for their record: the first code any of their messages or CVs carried.
 * An advert names the job and the place; an older channel code names the place alone. Null when no code came,
 * and for a place that stands for a phone CVs are forwarded from: that says who sent the CV on, not a post.
 */
export async function candidateAdvert(candidateId: string): Promise<{ post: string | null; place: string } | null> {
  const supabase = recruitmentDb();
  const { data, error } = await supabase
    .from("ats_cv_intake_events")
    .select("source_channel_code,created_at")
    .eq("candidate_id", candidateId)
    .not("source_channel_code", "is", null)
    .order("created_at", { ascending: true })
    .limit(1);
  if (error) throw new Error(error.message);
  const code = normalizeChannelCode(textOrNull((data?.[0] as Record<string, unknown> | undefined)?.source_channel_code));
  if (!code) return null;
  const channels = await listJobPostChannels({ includeInactive: true });
  if (!isJobPostAdvertCode(code)) {
    const channel = channels.find((one) => one.code === code);
    return channel && channel.forwarderIdentifiers.length === 0 ? { place: channel.name, post: null } : null;
  }
  const { data: row, error: advertError } = await supabase.from(TABLE).select(COLUMNS).eq("code", code).maybeSingle();
  if (advertError) throw new Error(advertError.message);
  if (!row) return null;
  const advert = mapAdvert(row as Record<string, unknown>, new Map(channels.map((channel) => [channel.code, channel.name] as const)));
  return { place: advert.place, post: advertWords(advert) };
}
