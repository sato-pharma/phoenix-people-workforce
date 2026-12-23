// Facebook and Instagram comments: the calls to Meta. The rules (which comment gets a reply) are pure, in ./rules.ts.
//
// 🔴 THIS IS THE ONE PLACE PHOENIX WRITES TO META FOR SATOSLIM, and the one write is a private reply to one comment
// (POST /{page}/messages with recipient.comment_id). It never posts, comments, hides, deletes, or touches an ad.
//
// 🔴 ITS OWN TOKEN, META_COMMENTS_ACCESS_TOKEN: the "Meta account health" token stays read-only (../meta/health.ts). The
// token goes in the Authorization header only: never in a URL, never in a log line, and it is scrubbed out of any words
// Meta sends back. Meta takes a private reply only from the PAGE's own token, which is asked for at the start of each
// run and never kept.
//
// Which posts are read: the page's and the account's latest posts, plus the post behind every running ad of the ad
// accounts in use, because an ad's post is on no page's list and most price questions are under the ads.

import { graphApiVersion } from "@/lib/whatsapp-inbox/graph";

import { SATOSLIM_META_AD_ACCOUNTS, SATOSLIM_META_INSTAGRAM_HANDLE, SATOSLIM_META_PAGE_ID } from "../meta/health-shape";
import { DEAD_TOKEN, refusalKind, SATOSLIM_COMMENTS_TOKEN_ENV, type CommentPlatform, type CommentSendResult, type SatoslimComment } from "./rules";

const GRAPH_TIMEOUT_MS = 12_000;
const REASON_MAX = 300;
const POSTS_PER_PLATFORM = 15;
const AD_POSTS_PER_PLATFORM = 60;
const AT_ONCE = 6;
/** Pages of comments under one post, and pages of ads in one account. Past it the run says so, never "all read". */
const PAGES_MAX = 5;
/** All the reading of one run. A slow Meta never holds the run past its lease (./run.ts). */
const READING_MS = 4 * 60 * 1000;

export type GraphFetch = (url: string, init: RequestInit) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

type GraphRefusal = { ok: false; code: number | null; subcode: number | null; reason: string; unsure: boolean };
type GraphAnswer = { ok: true; value: Record<string, unknown> } | GraphRefusal;

export function metaCommentsToken(): string | null {
  return process.env[SATOSLIM_COMMENTS_TOKEN_ENV]?.trim() || null;
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function list(value: unknown): Array<Record<string, unknown>> {
  const data = Array.isArray(value) ? value : record(value)?.data;
  return Array.isArray(data) ? data.map(record).filter((entry): entry is Record<string, unknown> => entry !== null) : [];
}

function words(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function scrub(message: string): string {
  return message.replace(/EAA[A-Za-z0-9_-]{20,}/g, "[token]").slice(0, REASON_MAX);
}

/** One call to the Graph API. Never throws. */
async function graph(path: string, token: string, fetcher: GraphFetch, body?: Record<string, unknown>): Promise<GraphAnswer> {
  let response: Awaited<ReturnType<GraphFetch>>;
  try {
    response = await fetcher(`https://graph.facebook.com/${graphApiVersion()}/${path}`, {
      cache: "no-store",
      headers: { Accept: "application/json", Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      method: body ? "POST" : "GET",
      signal: AbortSignal.timeout(GRAPH_TIMEOUT_MS),
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    return { code: null, ok: false, reason: "Meta did not answer.", subcode: null, unsure: true };
  }
  const answer = record(await response.json().catch(() => null));
  const failure = record(answer?.error);
  if (!response.ok || failure) {
    // Meta's own trouble (a 5xx, or its codes 1 and 2) may come after the message went, so it is never "not sent".
    // 🔴 The detail is in error_subcode: code 10 alone is a missing permission, 10 with 1893063 is a page Meta restricted.
    // A bare 429 is "too many calls" with nothing else said, never one comment's own refusal.
    const code = typeof failure?.code === "number" ? failure.code : response.status === 429 ? 4 : null;
    const subcode = typeof failure?.error_subcode === "number" ? failure.error_subcode : null;
    // A 5xx that names its reason ("too many calls", a permission, a policy) is a refusal: nothing went.
    const unsure = code === 1 || code === 2 || (response.status >= 500 && refusalKind(code, subcode) === "comment");
    return { code, ok: false, reason: scrub(words(failure?.message) ?? `Meta answered ${response.status}.`), subcode, unsure };
  }
  // A 200 that cannot be read may still have been acted on.
  if (!answer) return { code: null, ok: false, reason: "Meta answered with something Phoenix could not read.", subcode: null, unsure: true };
  return { ok: true, value: answer };
}

async function inTurns<T, R>(items: readonly T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(AT_ONCE, items.length) }, async () => {
      while (next < items.length) {
        const index = next++;
        out[index] = await work(items[index] as T);
      }
    }),
  );
  return out;
}

export type CommentFailure = { code: number | null; subcode: number | null; reason: string };

/** Which failure of a reading is told: the one that matters most, not the first to come back. */
const WEIGHT: Record<ReturnType<typeof refusalKind>, number> = { answered: 0, blocked: 4, busy: 2, comment: 0, connection: 3, passing: 1 };

/** `busy`: Meta said "too many calls" somewhere in this reading, whatever else went wrong: nothing more is asked or sent. */
export type CommentReading =
  | { ok: false; busy: boolean; failure: CommentFailure }
  | { ok: true; busy: boolean; pageToken: string; comments: SatoslimComment[]; postsRead: number; postsAsked: number; /** Posts behind running ads, of those asked. */ adPosts: number; failure: CommentFailure | null };

/** Meta writes "+0000" for UTC. */
function isoOf(value: unknown): string | null {
  const time = Date.parse(words(value) ?? "");
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

export function facebookCommentFrom(entry: Record<string, unknown>): SatoslimComment | null {
  const id = words(entry.id);
  const at = isoOf(entry.created_time);
  if (!id || !at) return null;
  const from = words(record(entry.from)?.id);
  return {
    at,
    canReply: typeof entry.can_reply_privately === "boolean" ? entry.can_reply_privately : null,
    id,
    link: words(entry.permalink_url),
    own: from === SATOSLIM_META_PAGE_ID,
    personId: from,
    platform: "facebook",
    text: words(entry.message) ?? "",
  };
}

export function instagramCommentsFrom(entry: Record<string, unknown>, link: string | null): SatoslimComment[] {
  const id = words(entry.id);
  const at = isoOf(entry.timestamp);
  const username = words(entry.username) ?? words(record(entry.from)?.username);
  const replies = list(entry.replies).flatMap((reply) => instagramCommentsFrom(reply, link));
  if (!id || !at) return replies;
  return [
    { at, canReply: null, id, link, own: username?.toLowerCase() === SATOSLIM_META_INSTAGRAM_HANDLE, personId: username, platform: "instagram", text: words(entry.text) ?? "" },
    ...replies,
  ];
}

/** Where the next page starts, or null at the end. */
function nextPage(value: unknown): string | null {
  const paging = record(record(value)?.paging);
  return paging && words(paging.next) ? words(record(paging.cursors)?.after) : null;
}

/**
 * Every comment Meta shows under the posts and running ads. Never throws.
 *
 * 🔴 META DOES NOT PROMISE THE ORDER OR THE `since` OF A FACEBOOK COMMENT LIST (its reference documents neither), so a
 * page of comments is never taken for "the newest": the pages are followed to the end, or until a whole page is older
 * than `since`, and a post with more than Phoenix can read is told as a failure.
 */
export async function readSatoslimComments(token: string, on: Record<CommentPlatform, boolean>, since: Date, fetcher: GraphFetch = fetch, clock: () => number = Date.now): Promise<CommentReading> {
  const stopAt = clock() + READING_MS;
  // 🔴 "Too many calls", a block or a dead token ends the reading there and then: every further call makes it worse.
  let ended: GraphRefusal | null = null;
  let busy = false;
  const ask = async (path: string, key: string): Promise<GraphAnswer> => {
    if (ended) return ended;
    if (clock() > stopAt) return { code: null, ok: false, reason: "Meta was too slow, so not every post was read.", subcode: null, unsure: false };
    const answer = await graph(path, key, fetcher);
    if (!answer.ok) {
      const kind = refusalKind(answer.code, answer.subcode);
      busy = busy || kind === "busy";
      if (kind === "busy" || kind === "blocked" || DEAD_TOKEN.has(answer.code)) ended = ended ?? answer;
    }
    return answer;
  };

  const page = await ask(`${SATOSLIM_META_PAGE_ID}?fields=${encodeURIComponent("access_token,instagram_business_account{id}")}`, token);
  if (!page.ok) return { busy, failure: { code: page.code, reason: page.reason, subcode: page.subcode }, ok: false };
  const pageToken = words(page.value.access_token);
  if (!pageToken) return { busy, failure: { code: 200, reason: "Meta did not give the Satoslim page's own token: this token may not manage the page.", subcode: null }, ok: false };
  const instagramId = words(record(page.value.instagram_business_account)?.id);

  const failures: CommentFailure[] = [];
  const note = (answer: CommentFailure) => void failures.push({ code: answer.code, reason: answer.reason, subcode: answer.subcode });
  if (on.instagram && !instagramId) note({ code: null, reason: "Meta shows no Instagram account linked to the Satoslim page.", subcode: null });

  const adFields = encodeURIComponent("creative{effective_object_story_id,effective_instagram_media_id}");
  const active = encodeURIComponent('["ACTIVE"]');
  const adsOf = async (account: string): Promise<Array<Record<string, unknown>>> => {
    const ads: Array<Record<string, unknown>> = [];
    let after: string | null = null;
    for (let turn = 0; turn < PAGES_MAX; turn += 1) {
      const answer: GraphAnswer = await ask(`act_${account}/ads?fields=${adFields}&effective_status=${active}&limit=100${after ? `&after=${encodeURIComponent(after)}` : ""}`, token);
      if (!answer.ok) {
        note(answer);
        return ads;
      }
      ads.push(...list(answer.value));
      after = nextPage(answer.value);
      if (!after) return ads;
    }
    note({ code: null, reason: "There are more running ads than Phoenix reads in one run.", subcode: null });
    return ads;
  };
  const [posts, media, ...ads] = await Promise.all([
    on.facebook ? ask(`${SATOSLIM_META_PAGE_ID}/published_posts?fields=id&limit=${POSTS_PER_PLATFORM}`, pageToken) : null,
    on.instagram && instagramId ? ask(`${instagramId}/media?fields=id&limit=${POSTS_PER_PLATFORM}`, pageToken) : null,
    ...SATOSLIM_META_AD_ACCOUNTS.filter((account) => account.inUse).map((account) => adsOf(account.id)),
  ]);
  for (const answer of [posts, media]) if (answer && !answer.ok) note(answer);

  const creatives = ads.flat().map((ad) => record(ad.creative));
  const idsOf = (answer: GraphAnswer | null) => (answer?.ok ? list(answer.value).map((entry) => words(entry.id)) : []);
  const adPostIds = new Set<string>();
  const pick = (own: Array<string | null>, fromAds: Array<string | null>) => {
    const adIds = [...new Set(fromAds.filter((id): id is string => id !== null))];
    for (const id of adIds) adPostIds.add(id);
    if (adIds.length > AD_POSTS_PER_PLATFORM) note({ code: null, reason: `${adIds.length} ad posts are running and Phoenix reads ${AD_POSTS_PER_PLATFORM} in one run.`, subcode: null });
    return [...new Set([...adIds.slice(0, AD_POSTS_PER_PLATFORM), ...own.filter((id): id is string => id !== null)])];
  };
  // An ad can carry another page's post; only Satoslim's own can be answered.
  const facebookIds = on.facebook
    ? pick(idsOf(posts), creatives.map((creative) => words(creative?.effective_object_story_id)).map((id) => (id?.startsWith(`${SATOSLIM_META_PAGE_ID}_`) ? id : null)))
    : [];
  const instagramIds = on.instagram && instagramId ? pick(idsOf(media), creatives.map((creative) => words(creative?.effective_instagram_media_id))) : [];

  // An empty list and a hidden one look the same, and Satoslim has posts on both: nothing at all is never a quiet day.
  if (posts?.ok && facebookIds.length === 0) note({ code: null, reason: "Meta shows Phoenix no Facebook post of Satoslim at all, so a permission is most likely missing.", subcode: null });
  if (media?.ok && instagramIds.length === 0) note({ code: null, reason: "Meta shows Phoenix no Instagram post of Satoslim at all, so a permission is most likely missing.", subcode: null });

  const comments = new Map<string, SatoslimComment>();
  const keep = (found: ReadonlyArray<SatoslimComment | null>) => {
    for (const comment of found) if (comment) comments.set(`${comment.platform}:${comment.id}`, comment);
  };
  const facebookFields = encodeURIComponent("id,message,created_time,from{id},can_reply_privately,permalink_url");
  const replyFields = "id,text,timestamp,username,from{id,username}";
  const instagramFields = `${replyFields},replies.limit(50){${replyFields}}`;
  const sinceMs = since.getTime();
  /** Newest first, and even the newest is too old: nothing on the next pages matters. Oldest first proves nothing. */
  const allOld = (rows: ReadonlyArray<Record<string, unknown>>, field: string) => {
    const times = rows.map((row) => Date.parse(words(row[field]) ?? ""));
    return times.length > 1 && times.every((time) => time < sinceMs) && Number(times[0]) > Number(times.at(-1));
  };

  /** The replies under one Instagram comment past the first fifty, which come with it. */
  const readReplies = async (row: Record<string, unknown>, link: string | null): Promise<GraphRefusal | null> => {
    let after = nextPage(row.replies);
    const id = words(row.id);
    for (let turn = 1; after && id && turn < PAGES_MAX; turn += 1) {
      const answer = await ask(`${id}/replies?limit=50&fields=${encodeURIComponent(replyFields)}&after=${encodeURIComponent(after)}`, pageToken);
      if (!answer.ok) return answer;
      keep(list(answer.value).flatMap((reply) => instagramCommentsFrom(reply, link)));
      after = nextPage(answer.value);
    }
    return after ? { code: null, ok: false, reason: "One comment has more replies than Phoenix reads in one run.", subcode: null, unsure: false } : null;
  };

  /** One post, page after page. The first refusal is the post's; a later one leaves it half read, which is told too. */
  const readPost = async (platform: CommentPlatform, id: string): Promise<GraphRefusal | null> => {
    let link: string | null = null;
    let after: string | null = null;
    for (let turn = 0; turn < PAGES_MAX; turn += 1) {
      const more: string = after ? `&after=${encodeURIComponent(after)}` : "";
      const path: string =
        platform === "facebook"
          ? `${id}/comments?filter=stream&order=reverse_chronological&limit=100&since=${Math.floor(sinceMs / 1000)}&fields=${facebookFields}${more}`
          : turn === 0
            ? `${id}?fields=${encodeURIComponent(`permalink,username,comments.limit(50){${instagramFields}}`)}`
            : `${id}/comments?limit=50&fields=${encodeURIComponent(instagramFields)}${more}`;
      const answer = await ask(path, pageToken);
      if (!answer.ok) return answer;
      // An ad can carry another account's post too; its people are not Satoslim's to message.
      if (platform === "instagram" && turn === 0) {
        const owner = words(answer.value.username);
        if (owner && owner.toLowerCase() !== SATOSLIM_META_INSTAGRAM_HANDLE) return null;
      }
      const edge: unknown = platform === "instagram" && turn === 0 ? answer.value.comments : answer.value;
      const rows = list(edge);
      if (platform === "facebook") keep(rows.map(facebookCommentFrom));
      else {
        link = link ?? words(answer.value.permalink);
        keep(rows.flatMap((row) => instagramCommentsFrom(row, link)));
        for (const row of rows) {
          const missed = await readReplies(row, link);
          if (missed) return missed;
        }
      }
      after = nextPage(edge);
      if (!after || allOld(rows, platform === "facebook" ? "created_time" : "timestamp")) return null;
    }
    return { code: null, ok: false, reason: "One post has more comments than Phoenix reads in one run.", subcode: null, unsure: false };
  };
  const targets = [...facebookIds.map((id) => ({ id, platform: "facebook" as const })), ...instagramIds.map((id) => ({ id, platform: "instagram" as const }))];
  const refusals = await inTurns(targets, (target) => readPost(target.platform, target.id));
  const postsRead = refusals.filter((refusal) => refusal === null).length;
  refusals.forEach((refusal, index) => {
    if (!refusal) return;
    // A post taken down while its ad still names it: nothing to read there, as long as its neighbours do open.
    const gone = refusal.code === 100 && refusal.subcode === 33;
    if (gone && targets.some((target, other) => target.platform === targets[index]?.platform && refusals[other] === null)) return;
    note(refusal);
  });

  const failure = failures.reduce<CommentFailure | null>((worst, next) => (worst && WEIGHT[refusalKind(worst.code, worst.subcode)] >= WEIGHT[refusalKind(next.code, next.subcode)] ? worst : next), null);
  // Nothing at all could be read: that is a failure, never "no comments".
  if (postsRead === 0 && comments.size === 0 && failure) return { busy, failure, ok: false };
  return { busy, adPosts: targets.filter((target) => adPostIds.has(target.id)).length, comments: [...comments.values()], failure, ok: true, pageToken, postsAsked: targets.length, postsRead };
}

/** The one private reply to one comment. Meta answers with a message id; anything else is a refusal. */
export async function sendPrivateReply(pageToken: string, commentId: string, text: string, fetcher: GraphFetch = fetch): Promise<CommentSendResult> {
  const answer = await graph(`${SATOSLIM_META_PAGE_ID}/messages`, pageToken, fetcher, { message: { text }, recipient: { comment_id: commentId } });
  if (!answer.ok) return { code: answer.code, ok: false, reason: answer.reason, subcode: answer.subcode, unsure: answer.unsure };
  if (!words(answer.value.message_id)) return { code: null, ok: false, reason: "Meta did not confirm the message.", subcode: null, unsure: true };
  return { ok: true };
}
