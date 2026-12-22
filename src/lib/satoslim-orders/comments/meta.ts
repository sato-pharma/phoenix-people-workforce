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
import { SATOSLIM_COMMENTS_TOKEN_ENV, type CommentPlatform, type CommentSendResult, type SatoslimComment } from "./rules";

const GRAPH_TIMEOUT_MS = 12_000;
const REASON_MAX = 300;
const POSTS_PER_PLATFORM = 15;
const AD_POSTS_PER_PLATFORM = 40;
const AT_ONCE = 6;

export type GraphFetch = (url: string, init: RequestInit) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

type GraphAnswer = { ok: true; value: Record<string, unknown> } | { ok: false; code: number | null; reason: string; unsure: boolean };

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
    return { code: null, ok: false, reason: "Meta did not answer.", unsure: true };
  }
  const answer = record(await response.json().catch(() => null));
  const failure = record(answer?.error);
  if (!response.ok || failure) {
    // Meta's own trouble (a 5xx, or its codes 1 and 2) may come after the message went, so it is never "not sent".
    const code = typeof failure?.code === "number" ? failure.code : null;
    return { code, ok: false, reason: scrub(words(failure?.message) ?? `Meta answered ${response.status}.`), unsure: response.status >= 500 || code === 1 || code === 2 };
  }
  // A 200 that cannot be read may still have been acted on.
  if (!answer) return { code: null, ok: false, reason: "Meta answered with something Phoenix could not read.", unsure: true };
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

export type CommentFailure = { code: number | null; reason: string };

export type CommentReading =
  | { ok: false; failure: CommentFailure }
  | { ok: true; pageToken: string; comments: SatoslimComment[]; postsRead: number; postsAsked: number; failure: CommentFailure | null };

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

/** Every comment Meta shows under the posts and running ads. Never throws. */
export async function readSatoslimComments(token: string, on: Record<CommentPlatform, boolean>, since: Date, fetcher: GraphFetch = fetch): Promise<CommentReading> {
  const page = await graph(`${SATOSLIM_META_PAGE_ID}?fields=${encodeURIComponent("access_token,instagram_business_account{id}")}`, token, fetcher);
  if (!page.ok) return { failure: { code: page.code, reason: page.reason }, ok: false };
  const pageToken = words(page.value.access_token);
  if (!pageToken) return { failure: { code: 200, reason: "Meta did not give the Satoslim page's own token: this token may not manage the page." }, ok: false };
  const instagramId = words(record(page.value.instagram_business_account)?.id);

  let failure: CommentFailure | null = null;
  const note = (answer: GraphAnswer) => {
    if (!answer.ok && !failure) failure = { code: answer.code, reason: answer.reason };
  };
  if (on.instagram && !instagramId) failure = { code: null, reason: "Meta shows no Instagram account linked to the Satoslim page." };

  const adFields = encodeURIComponent("creative{effective_object_story_id,effective_instagram_media_id}");
  const active = encodeURIComponent('["ACTIVE"]');
  const [posts, media, ...ads] = await Promise.all([
    on.facebook ? graph(`${SATOSLIM_META_PAGE_ID}/published_posts?fields=id&limit=${POSTS_PER_PLATFORM}`, pageToken, fetcher) : null,
    on.instagram && instagramId ? graph(`${instagramId}/media?fields=id&limit=${POSTS_PER_PLATFORM}`, pageToken, fetcher) : null,
    ...SATOSLIM_META_AD_ACCOUNTS.filter((account) => account.inUse).map((account) => graph(`act_${account.id}/ads?fields=${adFields}&effective_status=${active}&limit=100`, token, fetcher)),
  ]);
  for (const answer of [posts, media, ...ads]) if (answer) note(answer);

  const creatives = ads.flatMap((answer) => (answer.ok ? list(answer.value) : [])).map((ad) => record(ad.creative));
  const idsOf = (answer: GraphAnswer | null) => (answer?.ok ? list(answer.value).map((entry) => words(entry.id)) : []);
  const pick = (own: Array<string | null>, fromAds: Array<string | null>) => {
    const adIds = [...new Set(fromAds.filter((id): id is string => id !== null))].slice(0, AD_POSTS_PER_PLATFORM);
    return [...new Set([...adIds, ...own.filter((id): id is string => id !== null)])];
  };
  // An ad can carry another page's post; only Satoslim's own can be answered.
  const facebookIds = on.facebook
    ? pick(idsOf(posts), creatives.map((creative) => words(creative?.effective_object_story_id)).map((id) => (id?.startsWith(`${SATOSLIM_META_PAGE_ID}_`) ? id : null)))
    : [];
  const instagramIds = on.instagram && instagramId ? pick(idsOf(media), creatives.map((creative) => words(creative?.effective_instagram_media_id))) : [];

  const facebookFields = encodeURIComponent("id,message,created_time,from{id},can_reply_privately,permalink_url");
  const instagramFields = encodeURIComponent("permalink,comments.limit(50){id,text,timestamp,username,replies.limit(50){id,text,timestamp,username}}");
  const sinceSeconds = Math.floor(since.getTime() / 1000);
  const [facebook, instagram] = await Promise.all([
    inTurns(facebookIds, (id) => graph(`${id}/comments?filter=stream&order=reverse_chronological&limit=100&since=${sinceSeconds}&fields=${facebookFields}`, pageToken, fetcher)),
    inTurns(instagramIds, (id) => graph(`${id}?fields=${instagramFields}`, pageToken, fetcher)),
  ]);
  for (const answer of [...facebook, ...instagram]) note(answer);

  const comments = new Map<string, SatoslimComment>();
  for (const answer of facebook) {
    if (!answer.ok) continue;
    for (const entry of list(answer.value)) {
      const comment = facebookCommentFrom(entry);
      if (comment) comments.set(`facebook:${comment.id}`, comment);
    }
  }
  for (const answer of instagram) {
    if (!answer.ok) continue;
    const link = words(answer.value.permalink);
    for (const entry of list(answer.value.comments)) for (const comment of instagramCommentsFrom(entry, link)) comments.set(`instagram:${comment.id}`, comment);
  }
  const answers = [...facebook, ...instagram];
  const postsRead = answers.filter((answer) => answer.ok).length;
  // Nothing at all could be read: that is a failure, never "no comments".
  if (postsRead === 0 && failure) return { failure, ok: false };
  return { comments: [...comments.values()], failure, ok: true, pageToken, postsAsked: answers.length, postsRead };
}

/** The one private reply to one comment. Meta answers with a message id; anything else is a refusal. */
export async function sendPrivateReply(pageToken: string, commentId: string, text: string, fetcher: GraphFetch = fetch): Promise<CommentSendResult> {
  const answer = await graph(`${SATOSLIM_META_PAGE_ID}/messages`, pageToken, fetcher, { message: { text }, recipient: { comment_id: commentId } });
  if (!answer.ok) return { code: answer.code, ok: false, reason: answer.reason, unsure: answer.unsure };
  if (!words(answer.value.message_id)) return { code: null, ok: false, reason: "Meta did not confirm the message.", unsure: true };
  return { ok: true };
}
