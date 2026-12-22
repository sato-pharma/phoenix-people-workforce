import { isProductionRuntime } from "@/config/system-settings";
import { resolveAdminTelegramChatIds } from "@/lib/email/admin-telegram-mirror";
import { sendTelegramNotification } from "@/lib/notifications/telegram";
import { logWarning } from "@/lib/observability/log";
import { claimJobLease, newJobLeaseHolderId, type JobLeaseRpcClient } from "@/lib/platform/job-lease";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { metaCommentsToken, readSatoslimComments, sendPrivateReply, type CommentReading } from "./meta";
import { readComment } from "./reader";
import {
  answersSince,
  COMMENT_MAX_AGE_MS,
  COMMENT_MIN_AGE_MS,
  COMMENT_PAUSE_MS,
  COMMENT_PERSON_EVERY_MS,
  COMMENT_PERSON_KEPT_MS,
  COMMENT_PLATFORM_LABELS,
  COMMENT_READ_MS,
  COMMENT_SENDS_PER_DAY,
  COMMENT_SENDS_PER_RUN,
  COMMENT_TRIES,
  commentKey,
  commentReplyText,
  commentReplyViolations,
  keptCommentText,
  namelessPlatforms,
  planComments,
  refusalKind,
  type CommentConnection,
  type CommentPlan,
  type CommentPlatform,
  type CommentPreview,
  type CommentPreviewRow,
  type CommentSendResult,
  type CommentSettings,
} from "./rules";
import { claimComment, clearCommentAlert, forgetPeople, knownComments, loadCommentSettings, recentReplies, saveCommentRun, settleComment, type CommentClaim } from "./store";

/**
 * One run of the private replies, every five minutes (/api/cron/satoslim-comment-replies).
 *
 * 🔴 OFF UNTIL HE SAYS, BY THREE LOCKS THAT NEED NO MERGE: the switch on /admin/satoslim/comments (default OFF),
 * production only, and META_COMMENTS_ACCESS_TOKEN on Railway. With the switch off nothing is even read.
 *
 * 🔴 ONE RUN AT A TIME: a run holds the lease "satoslim-comment-replies" and reads nothing without it. A slow Meta can
 * make a run longer than five minutes, and two runs reading "who was answered this week" at once would each write to the
 * same person under a different comment.
 * 🔴 CLAIM BEFORE SEND, and an answer that never came back is kept as `unsure`, never sent again.
 * 🔴 META SAYING "TOO MANY" OR "AGAINST A POLICY" SWITCHES THE REPLIES OFF: the main ad account is one warning from
 * restriction, so Phoenix never pushes on. The Super Admin is told by Telegram, never by email.
 * 🔴 ANY OTHER REFUSAL IS A PAUSE OF HALF AN HOUR, then ONE try, and the rest only after that one goes. A comment is
 * offered to Meta three times at most. Every refusal is written down as it happens, so a run that dies loses nothing.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
/** Meta refusing this many comments in a row for a permission is the connection, not the comments. */
const REFUSED_IN_A_ROW = 3;
/** Meta not answering this many sends in a row: the rest wait. */
const UNSURE_IN_A_ROW = 3;
/** Meta refusing this many comments in a row one by one: something is wrong with every one of them, so the rest wait. */
const FAILED_IN_A_ROW = 5;
/** Phoenix's own database failing this many claims in a row: the run ends as an error. One alone never stops the others. */
const CLAIMS_LOST_IN_A_ROW = 3;
/** No new message starts after this long, so a run always ends well inside its lease. */
const SENDING_MS = 8 * 60 * 1000;
const LEASE_SECONDS = 15 * 60;
const LEASE_KEY = "satoslim-comment-replies";

export type CommentRunResult =
  | { ran: false; reason: "off" | "production only" | "not connected" | "wording" | "no channel" | "another run" | "pausing" | "blocked" }
  | { ran: true; connection: CommentConnection; read: number; sent: number; failed: number; team: number; skipped: number; waiting: number };

/** What this server remembers between runs, for the minutes when the database cannot. */
export type CommentRunMemory = {
  /** Meta blocked the page and the switch could not be saved as off: nothing is sent until it is. */
  blocked: { at: string; detail: string | null; told: boolean } | null;
  /** Telegram took this alert, but the row still shows it as waiting: never told twice. */
  toldAlert: string | null;
};
const processMemory: CommentRunMemory = { blocked: null, toldAlert: null };

export type CommentRunDeps = {
  now: () => Date;
  memory: CommentRunMemory;
  /** Null when another run holds it. Throws when the database could not say, and then nothing is read or sent. */
  lease: () => Promise<(() => Promise<void>) | null>;
  production: () => boolean;
  token: () => string | null;
  settings: () => Promise<CommentSettings>;
  read: (token: string, on: Record<CommentPlatform, boolean>, since: Date) => Promise<CommentReading>;
  known: typeof knownComments;
  recent: typeof recentReplies;
  claim: typeof claimComment;
  settle: typeof settleComment;
  forget: typeof forgetPeople;
  send: (pageToken: string, commentId: string, text: string) => Promise<CommentSendResult>;
  save: typeof saveCommentRun;
  /** True once at least one of the Super Admin's chats took it. */
  tell: (message: string) => Promise<boolean>;
  told: typeof clearCommentAlert;
};

async function tellSuperAdmin(message: string): Promise<boolean> {
  let reached = false;
  try {
    for (const chatId of await resolveAdminTelegramChatIds()) {
      const sent = await sendTelegramNotification({ actionUrl: "/admin/satoslim/comments", chatId, keepParagraphs: true, message, title: "Satoslim comment replies" });
      if (!sent.skipped) reached = true;
    }
  } catch (error) {
    logWarning("The Satoslim comment alert was not sent", { error, labels: { event: "satoslim_comment_alert_failed" } });
  }
  return reached;
}

async function takeLease(): Promise<(() => Promise<void>) | null> {
  const client = getSupabaseAdmin() as unknown as JobLeaseRpcClient;
  const holder = newJobLeaseHolderId();
  const claim = await claimJobLease(client, { holder, jobKey: LEASE_KEY, ttlSeconds: LEASE_SECONDS });
  // The shared lease answers "held" when it could not be read, which is right for a poller and wrong for a sender.
  if (claim.reason === "lease_unavailable") throw new Error(`The run could not make sure it is the only one: ${claim.detail}`);
  if (!claim.held) return null;
  return async () => void (await claimJobLease(client, { holder, jobKey: LEASE_KEY, ttlSeconds: 1 }));
}

const realDeps: CommentRunDeps = {
  claim: claimComment,
  forget: forgetPeople,
  known: knownComments,
  lease: takeLease,
  memory: processMemory,
  now: () => new Date(),
  production: isProductionRuntime,
  read: (token, on, since) => readSatoslimComments(token, on, since),
  recent: recentReplies,
  save: saveCommentRun,
  send: (pageToken, commentId, text) => sendPrivateReply(pageToken, commentId, text),
  settings: loadCommentSettings,
  settle: settleComment,
  tell: tellSuperAdmin,
  told: clearCommentAlert,
  token: metaCommentsToken,
};

/** One write, tried three times. The last error, or null once it is written. */
async function written(work: () => Promise<unknown>): Promise<unknown> {
  let last: unknown = null;
  for (let turn = 0; turn < 3; turn += 1) {
    try {
      await work();
      return null;
    } catch (error) {
      last = error ?? new Error("unknown");
    }
  }
  return last;
}

// ── What he is told ──

const why = (detail: string | null): string => (detail ? `\nWhy: ${detail}` : "");

/** The Telegram for a change of connection, or null when nothing worth telling changed. `sent` = a message really went. */
export function connectionMessage(before: CommentConnection, after: CommentConnection, detail: string | null, sent: boolean): string | null {
  if (before === after) return null;
  if (after === "blocked") return `Meta refused a private reply as too many or against a policy, so Phoenix switched the comment replies OFF.${why(detail)}`;
  if (after === "refused") return `Phoenix can no longer read or answer the comments. Nobody is answered until it is put right.${why(detail)}`;
  if (before !== "refused") return null;
  // Reading again proves nothing about sending, so it is never called "answers".
  const again = sent ? "Phoenix reads and answers the comments again" : "Phoenix reads the comments again";
  return after === "trouble" ? `${again}, but not all of them.${why(detail)}` : `${again}.${sent ? "" : " Nobody has asked the price since, so no answer has gone yet."}`;
}

/**
 * A trouble that does not pass is told too: after its first hour, then once a day. `since` is the last run with nothing
 * wrong. Told on the run that crosses the line, so it needs no memory of its own.
 */
export function lastingMessage(input: { connection: CommentConnection; detail: string | null; since: string | null; lastRunAt: string | null; now: Date }): string | null {
  if (input.connection !== "trouble" && input.connection !== "refused") return null;
  const since = Date.parse(input.since ?? "");
  const last = Date.parse(input.lastRunAt ?? "");
  if (!Number.isFinite(since) || !Number.isFinite(last)) return null;
  // A refusal was told the moment it began, so only the days count.
  const steps = (time: number) => {
    const lasted = time - since;
    return Math.max(0, Math.floor(lasted / DAY_MS)) + (input.connection === "trouble" && lasted >= HOUR_MS ? 1 : 0);
  };
  if (steps(input.now.getTime()) <= steps(last)) return null;
  const hours = Math.floor((input.now.getTime() - since) / HOUR_MS);
  const lasting = hours < 24 ? `${hours} ${hours === 1 ? "hour" : "hours"}` : `${Math.floor(hours / 24)} ${hours < 48 ? "day" : "days"}`;
  return input.connection === "refused"
    ? `Phoenix still cannot read or answer the comments, ${lasting} now. Nobody is answered.${why(input.detail)}`
    : `Some comments are not being read or answered, ${lasting} now.${why(input.detail)}`;
}

/** The later of the switch going on and the last run with nothing wrong. */
function rightSince(settings: CommentSettings): string | null {
  const times = [settings.enabledAt, settings.lastReadAt].filter((time): time is string => time !== null && Number.isFinite(Date.parse(time)));
  return times.sort((a, b) => Date.parse(a) - Date.parse(b)).at(-1) ?? null;
}

/** The sentence for a platform where Meta names nobody, or null. */
function namelessWords(platforms: readonly CommentPlatform[]): string | null {
  if (platforms.length === 0) return null;
  return `Meta does not say who writes the ${platforms.map((platform) => COMMENT_PLATFORM_LABELS[platform]).join(" and ")} comments, so nobody there is answered. The token most likely needs Advanced Access to read them.`;
}

/** Meta can hide comments by answering with empty lists. Told once, on the run where a whole day turned empty. */
function silenceMessage(settings: CommentSettings, read: { posts: number; comments: number } | null, adPosts: number): string | null {
  if (!read || read.comments > 0 || adPosts === 0 || settings.commentsRead === 0) return null;
  return `Phoenix found no comment at all in the last day under Satoslim's ${read.posts} posts and ads, although ads are running. If people are commenting there, Meta is hiding them from Phoenix: a permission is missing.`;
}

function readingWords(reading: Extract<CommentReading, { ok: true }>): string | null {
  if (!reading.failure) return null;
  const missed = reading.postsAsked - reading.postsRead;
  return missed > 0 ? `${missed} of ${reading.postsAsked} posts could not be read. ${reading.failure.reason}` : reading.failure.reason;
}

// ── The run ──

/** Throws only when Phoenix's own database fails; a Meta failure is kept, shown and told. */
export async function runSatoslimCommentReplies(overrides: Partial<CommentRunDeps> = {}): Promise<CommentRunResult> {
  const deps: CommentRunDeps = { ...realDeps, ...overrides };
  const settings = await deps.settings();
  const alertNow = async (message: string) => {
    if (deps.memory.toldAlert !== message && !(await deps.tell(message))) return;
    deps.memory.toldAlert = message;
    if ((await written(() => deps.told(message))) === null) deps.memory.toldAlert = null;
  };
  // An alert Telegram did not take is tried again first, even with the switch off: "switched off by itself" ends there.
  if (settings.pendingAlert && deps.production()) await alertNow(settings.pendingAlert);
  if (!settings.enabled) {
    deps.memory.blocked = null;
    return { ran: false, reason: "off" };
  }
  // A local server points at production's database: only production answers the public.
  if (!deps.production()) return { ran: false, reason: "production only" };
  // He left both out himself: nothing to read, and nothing to be told about.
  if (!settings.facebookOn && !settings.instagramOn) return { ran: false, reason: "no channel" };

  const release = await deps.lease();
  if (!release) return { ran: false, reason: "another run" };
  try {
    return await answerComments(deps, settings, alertNow);
  } finally {
    await release().catch((error: unknown) => logWarning("The comment replies' lease was not given back; it ends by itself", { error, labels: { event: "satoslim_comment_lease_kept" } }));
  }
}

type Counts = { failed: number; sent: number; skipped: number; team: number; waiting: number };

async function answerComments(deps: CommentRunDeps, settings: CommentSettings, alertNow: (message: string) => Promise<void>): Promise<CommentRunResult> {
  const { memory } = deps;
  const now = deps.now();
  const at = now.toISOString();
  const pauseUntil = () => new Date(deps.now().getTime() + COMMENT_PAUSE_MS).toISOString();

  /** The switch goes off, and he hears of it even when the database does not take it. */
  const block = async (detail: string | null) => {
    const message = connectionMessage("ok", "blocked", detail, false) as string;
    const already = memory.blocked;
    memory.blocked = already ?? { at, detail, told: false };
    const lost = await written(() => deps.save({ alert: already?.told ? null : message, allRight: false, at, connection: "blocked", detail, nextSendAt: null, read: null, switchOff: true }));
    if (lost === null) {
      memory.blocked = null;
      if (!already?.told) await alertNow(message);
      return;
    }
    if (!already?.told) memory.blocked.told = await deps.tell(`${message}\nThe switch could not be saved as off, so nothing is sent for now. Turn it off on the page too.`);
    throw lost;
  };
  if (memory.blocked) {
    // Turned on again by hand since then: his word is the newer one.
    if (Date.parse(settings.enabledAt ?? "") > Date.parse(memory.blocked.at)) memory.blocked = null;
    else {
      await block(memory.blocked.detail);
      return { ran: false, reason: "blocked" };
    }
  }

  const finish = async (found: CommentConnection, detail: string | null, more: { /** Meta let the comments be read. */ reached?: boolean; read?: { posts: number; comments: number } | null; nextSendAt?: string | null; sent?: boolean; silence?: string | null }) => {
    // One run Meta did not answer does not end a refusal, or its two messages would repeat all day.
    const connection = found === "trouble" && settings.connection === "refused" && !more.reached ? "refused" : found;
    const changed = connectionMessage(settings.connection, connection, detail, more.sent === true) ?? lastingMessage({ connection, detail, lastRunAt: settings.lastRunAt, now, since: rightSince(settings) });
    const message = [changed, more.silence].filter(Boolean).join("\n") || null;
    const lost = await written(() => deps.save({ alert: message, allRight: connection === "ok", at, connection, detail, nextSendAt: more.nextSendAt ?? null, read: more.read ?? null, switchOff: false }));
    if (lost !== null) throw lost;
    if (message) await alertNow(message);
    return connection;
  };
  const nothing: Counts = { failed: 0, sent: 0, skipped: 0, team: 0, waiting: 0 };

  // Switched on, and unable to work: never in silence.
  const token = deps.token();
  if (!token) {
    await finish("refused", "The access token for the comments is no longer on Phoenix's server.", {});
    return { ran: false, reason: "not connected" };
  }
  if (commentReplyViolations(settings.replyBody).length > 0) {
    await finish("refused", "The saved message no longer passes Phoenix's own check on its wording, so it is not sent.", {});
    return { ran: false, reason: "wording" };
  }
  // Half an hour of nothing after a refusal: no reading either, because "too many calls" counts every call.
  if (settings.nextSendAt && Date.parse(settings.nextSendAt) > now.getTime()) {
    await finish(settings.connection === "refused" ? "refused" : "trouble", settings.connectionDetail, { nextSendAt: settings.nextSendAt });
    return { ran: false, reason: "pausing" };
  }

  const since = new Date(now.getTime() - COMMENT_READ_MS);
  const reading = await deps.read(token, { facebook: settings.facebookOn, instagram: settings.instagramOn }, since);
  const readingKind = reading.failure ? refusalKind(reading.failure.code, reading.failure.subcode) : null;
  if (readingKind === "blocked") {
    await block(reading.failure?.reason ?? null);
    return { connection: "blocked", ran: true, read: 0, ...nothing };
  }
  if (!reading.ok) {
    const connection = await finish(readingKind === "connection" ? "refused" : "trouble", reading.failure.reason, { nextSendAt: readingKind === "busy" ? pauseUntil() : settings.nextSendAt });
    return { connection, ran: true, read: 0, ...nothing };
  }

  const known = await deps.known(reading.comments);
  const recent = await deps.recent(new Date(now.getTime() - COMMENT_PERSON_EVERY_MS).toISOString(), new Date(now.getTime() - DAY_MS).toISOString());
  const plans = planComments({ comments: reading.comments, known, now, people: recent.people, since: answersSince(settings), withTeam: recent.withTeam });

  const sending = await sendReplies(deps, settings, { busy: readingKind === "busy", now, pageToken: reading.pageToken, plans, room: Math.max(0, COMMENT_SENDS_PER_DAY - recent.count) }, block);
  if ((await written(() => deps.forget(new Date(now.getTime() - COMMENT_PERSON_KEPT_MS).toISOString()))) !== null) {
    logWarning("The old person ids on the Satoslim comments were not emptied; the next run tries again", { labels: { event: "satoslim_comment_people_kept" } });
  }
  const { counts } = sending;
  if (sending.blocked) return { connection: "blocked", ran: true, read: reading.comments.length, ...counts };

  // Half a reading proves nothing about how many comments there are, so it leaves the last full figures alone.
  const read = reading.failure ? null : { comments: reading.comments.filter((comment) => Date.parse(comment.at) >= since.getTime()).length, posts: reading.postsRead };
  const sent = counts.sent > 0;
  // A pause is over only when a message really goes: until then Meta has not shown that it stopped refusing.
  const unproven = settings.connection === "refused" && settings.nextSendAt !== null && !sent;
  let found: CommentConnection = "ok";
  let detail: string | null = null;
  if (sending.refused !== null || unproven) {
    found = "refused";
    detail = sending.refused ?? sending.trouble ?? settings.connectionDetail;
  } else {
    const dayFull = recent.count + sending.tried >= COMMENT_SENDS_PER_DAY && counts.waiting > 0 ? `The limit of ${COMMENT_SENDS_PER_DAY} private messages in 24 hours is reached, and ${counts.waiting} more people wait.` : null;
    detail = sending.trouble ?? readingWords(reading) ?? namelessWords(namelessPlatforms(reading.comments)) ?? sending.lost ?? dayFull;
    found = detail === null ? "ok" : "trouble";
  }
  const paused = sending.pause || readingKind === "busy";
  const connection = await finish(found, detail, { nextSendAt: paused ? pauseUntil() : unproven ? settings.nextSendAt : null, reached: true, read, sent, silence: silenceMessage(settings, read, reading.adPosts) });
  if (sending.broken !== null) throw sending.broken;
  return { connection, ran: true, read: reading.comments.length, ...counts };
}

type Sending = {
  counts: Counts;
  /** Tries that went to Meta. */
  tried: number;
  blocked: boolean;
  /** Meta refuses the connection, in its own words. */
  refused: string | null;
  /** Why the rest wait, or null. */
  trouble: string | null;
  /** Phoenix's own database lost a record. */
  lost: string | null;
  /** Phoenix's own database failed again and again: the run is an error. */
  broken: unknown;
  pause: boolean;
};

async function sendReplies(
  deps: CommentRunDeps,
  settings: CommentSettings,
  input: { plans: readonly CommentPlan[]; pageToken: string; now: Date; busy: boolean; /** What is left of the day. */ room: number },
  block: (detail: string | null) => Promise<void>,
): Promise<Sending> {
  const counts: Counts = { failed: 0, sent: 0, skipped: 0, team: 0, waiting: 0 };
  const out: Sending = { blocked: false, broken: null, counts, lost: null, pause: false, refused: null, tried: 0, trouble: null };

  let claimsLost = 0;
  const claim = async (plan: CommentPlan, status: "claimed" | "skipped" | "team"): Promise<CommentClaim | null> => {
    try {
      const held = await deps.claim(plan.comment, status, plan.reason);
      claimsLost = 0;
      return held;
    } catch (error) {
      // One comment the database will not take must not cost everybody else their answer.
      claimsLost += 1;
      if (claimsLost >= CLAIMS_LOST_IN_A_ROW) out.broken = error;
      out.lost = "Phoenix could not record one of the comments, so it was not answered.";
      logWarning("A Satoslim comment could not be claimed", { error, labels: { event: "satoslim_comment_claim_failed" } });
      return null;
    }
  };
  const record = async (id: string, status: "sent" | "unsure" | "failed" | "waiting", reason: string | null, tries?: number) => {
    const error = await written(() => deps.settle(id, status, reason, deps.now().toISOString(), tries));
    if (error === null) return;
    // The row stays "claimed", which is never sent again and counts as answered: the safe side.
    out.lost = "Phoenix could not record what became of one message; it is listed as stopped in the middle.";
    logWarning("A Satoslim private reply could not be recorded", { error, labels: { event: "satoslim_comment_record_failed" } });
  };

  // The team's list first: it needs nothing from Meta, and a slow or refused send must not hold it back.
  for (const plan of input.plans) {
    if (plan.status === "reply" || out.broken !== null) continue;
    if (await claim(plan, plan.status)) counts[plan.status] += 1;
  }

  // After a pause, one try decides. The newest, so a few people who can never be messaged do not stand in front of everyone.
  const probing = settings.nextSendAt !== null || settings.connection === "refused";
  const queue = input.plans.filter((plan) => plan.status === "reply");
  if (probing) queue.unshift(...queue.splice(-1, 1));
  const limit = (usual: number, afterPause: number) => (probing && counts.sent === 0 ? afterPause : usual);

  let stopped = input.busy || out.broken !== null;
  const stop = (trouble: string | null) => {
    stopped = true;
    out.pause = true;
    out.trouble = trouble;
  };
  let room = Math.min(COMMENT_SENDS_PER_RUN, input.room);
  let unsureInARow = 0;
  let failedInARow = 0;
  let refusedInARow = 0;
  let lastRefusal = "";
  let refusalStopped = false;
  // Refused for a permission in this run: the comments' own fault once another goes through, else the connection's.
  let held: Array<{ id: string; reason: string }> = [];
  const theirOwn = async () => {
    for (const refused of held) {
      await record(refused.id, "failed", refused.reason);
      counts.waiting -= 1;
      counts.failed += 1;
    }
    held = [];
  };

  for (const plan of queue) {
    if (!stopped && deps.now().getTime() - input.now.getTime() > SENDING_MS) stopped = true;
    if (stopped || room <= 0) {
      counts.waiting += 1;
      continue;
    }
    // He may have turned it off, left a channel out or changed the message since this run began.
    const still = await deps.settings().catch(() => null);
    if (!still?.enabled || commentReplyViolations(still.replyBody).length > 0) {
      stopped = true;
      counts.waiting += 1;
      continue;
    }
    if (!(plan.comment.platform === "facebook" ? still.facebookOn : still.instagramOn)) {
      counts.waiting += 1;
      continue;
    }
    const claimed = await claim(plan, "claimed");
    if (out.broken !== null) stopped = true;
    if (!claimed) continue;
    // Every try counts, refused or not: a refusal is a call to Meta too.
    room -= 1;
    out.tried += 1;
    const result = await deps.send(input.pageToken, plan.comment.id, commentReplyText(still.replyBody, plan.comment.platform));
    if (result.ok) {
      unsureInARow = 0;
      failedInARow = 0;
      refusedInARow = 0;
      counts.sent += 1;
      await record(claimed.id, "sent", null);
      await theirOwn();
      continue;
    }
    const kind = refusalKind(result.code, result.subcode);
    if (kind === "blocked") {
      stopped = true;
      out.blocked = true;
      counts.waiting += 1;
      // The row first and then the switch, each on its own: neither can keep the other from being written.
      await record(claimed.id, result.unsure ? "unsure" : "waiting", result.reason, claimed.tries - 1);
      await block(result.reason);
      continue;
    }
    if (result.unsure) {
      unsureInARow += 1;
      counts.failed += 1;
      await record(claimed.id, "unsure", result.reason);
      if (unsureInARow >= limit(UNSURE_IN_A_ROW, 1)) stop(result.reason);
      continue;
    }
    unsureInARow = 0;
    if (kind === "busy") {
      counts.waiting += 1;
      // Meta was busy, which is not this comment's fault: the try is given back.
      await record(claimed.id, "waiting", result.reason, claimed.tries - 1);
      stop(result.reason);
      continue;
    }
    if (kind === "comment") {
      failedInARow += 1;
      counts.failed += 1;
      await record(claimed.id, "failed", result.reason);
      if (failedInARow >= limit(FAILED_IN_A_ROW, 2)) stop(`Meta refused ${failedInARow} replies in a row. ${result.reason}`);
      continue;
    }
    refusedInARow += 1;
    lastRefusal = result.reason;
    const again = claimed.tries < COMMENT_TRIES;
    await record(claimed.id, again ? "waiting" : "failed", result.reason);
    if (again) {
      held.push({ id: claimed.id, reason: result.reason });
      counts.waiting += 1;
    } else counts.failed += 1;
    if (result.code === 190 || refusedInARow >= limit(REFUSED_IN_A_ROW, 1)) {
      refusalStopped = true;
      stop(null);
    }
  }

  // One or two refusals after a message that went are those comments' own, not the connection's.
  if (refusalStopped || (refusedInARow > 0 && counts.sent === 0)) {
    out.refused = lastRefusal;
    out.pause = true;
  } else await theirOwn();
  return out;
}

// ── The switch, and a look before it ──

/** Why the switch cannot go on now, or null. Asked before every "on": Meta must answer first. Sends nothing. */
export async function commentSwitchProblem(settings: CommentSettings, overrides: Partial<CommentRunDeps> = {}): Promise<string | null> {
  const deps: CommentRunDeps = { ...realDeps, ...overrides };
  const token = deps.token();
  if (!token) return "The replies cannot go on yet: Meta has not given Phoenix leave to read and answer comments, so its access token is not on this server.";
  if (!settings.facebookOn && !settings.instagramOn) return "The replies cannot go on: Facebook and Instagram are both left out, so nobody would be answered. Include one first.";
  const problems = commentReplyViolations(settings.replyBody);
  if (problems.length > 0) return `The replies cannot go on with this message. ${problems.join(" ")}`;
  const reading = await deps.read(token, { facebook: settings.facebookOn, instagram: settings.instagramOn }, new Date(deps.now().getTime() - COMMENT_READ_MS));
  if (!reading.ok) return `The replies stay off, because Meta did not let Phoenix read the comments: ${reading.failure.reason}`;
  if (reading.failure && refusalKind(reading.failure.code, reading.failure.subcode) === "blocked") return `The replies stay off, because Meta restricts the page: ${reading.failure.reason}`;
  return null;
}

const PREVIEW_ROWS = 100;

/**
 * What Phoenix would do with the comments of the last 24 hours. Reads Meta, saves nothing and sends nothing, with the
 * switch on or off: his look at real comments before anybody is messaged.
 */
export async function previewSatoslimComments(overrides: Partial<CommentRunDeps> = {}): Promise<CommentPreview> {
  const deps: CommentRunDeps = { ...realDeps, ...overrides };
  const settings = await deps.settings();
  const token = deps.token();
  if (!token) return { ok: false, problem: "Not connected: the access token for the comments is not on this server." };
  if (!settings.facebookOn && !settings.instagramOn) return { ok: false, problem: "Facebook and Instagram are both left out, so there is nothing to read. Include one first." };
  const now = deps.now();
  const since = new Date(now.getTime() - COMMENT_MAX_AGE_MS);
  const reading = await deps.read(token, { facebook: settings.facebookOn, instagram: settings.instagramOn }, since);
  if (!reading.ok) return { ok: false, problem: `Meta did not let Phoenix read the comments: ${reading.failure.reason}` };
  const known = await deps.known(reading.comments);
  const recent = await deps.recent(new Date(now.getTime() - COMMENT_PERSON_EVERY_MS).toISOString(), new Date(now.getTime() - DAY_MS).toISOString());
  const day = since.toISOString();
  const plans = new Map(planComments({ comments: reading.comments, known, now, people: recent.people, since: { facebook: day, instagram: day }, withTeam: recent.withTeam }).map((plan) => [commentKey(plan.comment), plan]));
  const people = reading.comments.filter((comment) => !comment.own && Date.parse(comment.at) >= since.getTime());
  const rows = people
    .sort((a, b) => b.at.localeCompare(a.at))
    .map((comment): CommentPreviewRow => {
      const plan = plans.get(commentKey(comment));
      const base = { at: comment.at, key: commentKey(comment), link: comment.link, platform: comment.platform, text: keptCommentText(comment.text) };
      if (plan) return { ...base, outcome: plan.status, reason: plan.reason };
      if (known.has(commentKey(comment))) return { ...base, outcome: "done", reason: null };
      const early = now.getTime() - Date.parse(comment.at) < COMMENT_MIN_AGE_MS && readComment(comment.text).action !== "none";
      return { ...base, outcome: early ? "early" : "none", reason: null };
    });
  return {
    ok: true,
    postsAsked: reading.postsAsked,
    postsRead: reading.postsRead,
    problem: readingWords(reading) ?? namelessWords(namelessPlatforms(reading.comments)),
    rows: rows.slice(0, PREVIEW_ROWS),
    total: rows.length,
    wouldReply: rows.filter((row) => row.outcome === "reply").length,
  };
}
