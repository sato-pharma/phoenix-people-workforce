import { isProductionRuntime } from "@/config/system-settings";
import { resolveAdminTelegramChatIds } from "@/lib/email/admin-telegram-mirror";
import { sendTelegramNotification } from "@/lib/notifications/telegram";
import { logWarning } from "@/lib/observability/log";

import { metaCommentsToken, readSatoslimComments, sendPrivateReply, type CommentReading } from "./meta";
import {
  COMMENT_MAX_AGE_MS,
  COMMENT_PERSON_EVERY_MS,
  COMMENT_SENDS_PER_DAY,
  COMMENT_SENDS_PER_RUN,
  commentReplyText,
  commentReplyViolations,
  planComments,
  refusalKind,
  type CommentConnection,
  type CommentPlatform,
  type CommentSendResult,
  type CommentSettings,
} from "./rules";
import { claimComment, knownComments, loadCommentSettings, recentReplies, releaseComment, saveCommentRun, settleComment } from "./store";

/**
 * One run of the private replies, every five minutes (/api/cron/satoslim-comment-replies).
 *
 * 🔴 OFF UNTIL HE SAYS, BY THREE LOCKS THAT NEED NO MERGE: the switch on /admin/satoslim/comments (default OFF),
 * production only, and META_COMMENTS_ACCESS_TOKEN on Railway. With the switch off nothing is even read.
 *
 * 🔴 CLAIM BEFORE SEND, and an answer that never came back is kept as `unsure`, never sent again.
 * 🔴 META SAYING "TOO MANY" OR "AGAINST A POLICY" SWITCHES THE REPLIES OFF: the main ad account is one warning from
 * restriction, so Phoenix never pushes on. The Super Admin is told by Telegram, never by email.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
/** Meta refusing this many comments in a row for a permission is the connection, not the comments. */
const REFUSED_IN_A_ROW = 3;

export type CommentRunResult =
  | { ran: false; reason: "off" | "production only" | "not connected" | "wording" }
  | { ran: true; connection: CommentConnection; read: number; sent: number; failed: number; team: number; skipped: number; waiting: number };

export type CommentRunDeps = {
  now: () => Date;
  production: () => boolean;
  token: () => string | null;
  settings: () => Promise<CommentSettings>;
  read: (token: string, on: Record<CommentPlatform, boolean>, since: Date) => Promise<CommentReading>;
  known: typeof knownComments;
  recent: typeof recentReplies;
  claim: typeof claimComment;
  settle: typeof settleComment;
  release: typeof releaseComment;
  send: (pageToken: string, commentId: string, text: string) => Promise<CommentSendResult>;
  save: typeof saveCommentRun;
  tell: (message: string) => Promise<void>;
};

async function tellSuperAdmin(message: string): Promise<void> {
  try {
    for (const chatId of await resolveAdminTelegramChatIds()) {
      await sendTelegramNotification({ actionUrl: "/admin/satoslim/comments", chatId, keepParagraphs: true, message, title: "Satoslim comment replies" });
    }
  } catch (error) {
    logWarning("The Satoslim comment alert was not sent", { error, labels: { event: "satoslim_comment_alert_failed" } });
  }
}

const realDeps: CommentRunDeps = {
  claim: claimComment,
  known: knownComments,
  now: () => new Date(),
  production: isProductionRuntime,
  read: (token, on, since) => readSatoslimComments(token, on, since),
  recent: recentReplies,
  release: releaseComment,
  save: saveCommentRun,
  send: (pageToken, commentId, text) => sendPrivateReply(pageToken, commentId, text),
  settings: loadCommentSettings,
  settle: settleComment,
  tell: tellSuperAdmin,
  token: metaCommentsToken,
};

/** The Telegram for a change of connection, or null when nothing worth telling changed. */
export function connectionMessage(before: CommentConnection, after: CommentConnection, detail: string | null): string | null {
  if (before === after) return null;
  const words = detail ? `\nMeta's words: ${detail}` : "";
  if (after === "blocked") return `Meta refused a private reply as too many or against a policy, so Phoenix switched the comment replies OFF.${words}`;
  if (after === "refused") return `Meta stopped letting Phoenix read or answer the comments. Nobody is answered until it is put right.${words}`;
  if (before === "refused" && after === "ok") return "Meta lets Phoenix read and answer the comments again.";
  return null;
}

/** Throws only when Phoenix's own database fails; a Meta failure is kept and shown. */
export async function runSatoslimCommentReplies(overrides: Partial<CommentRunDeps> = {}): Promise<CommentRunResult> {
  const deps: CommentRunDeps = { ...realDeps, ...overrides };
  const settings = await deps.settings();
  if (!settings.enabled) return { ran: false, reason: "off" };
  // A local server points at production's database: only production answers the public.
  if (!deps.production()) return { ran: false, reason: "production only" };
  const token = deps.token();
  if (!token) return { ran: false, reason: "not connected" };
  if (commentReplyViolations(settings.replyBody).length > 0) return { ran: false, reason: "wording" };

  const now = deps.now();
  const at = now.toISOString();
  const finish = async (connection: CommentConnection, detail: string | null, read: boolean) => {
    await deps.save({ at, connection, detail, read, switchOff: connection === "blocked" });
    const message = connectionMessage(settings.connection, connection, detail);
    if (message) await deps.tell(message);
  };

  const reading = await deps.read(token, { facebook: settings.facebookOn, instagram: settings.instagramOn }, new Date(now.getTime() - COMMENT_MAX_AGE_MS));
  if (!reading.ok) {
    const connection = refusalKind(reading.failure.code) === "connection" ? "refused" : "trouble";
    await finish(connection, reading.failure.reason, false);
    return { connection, failed: 0, ran: true, read: 0, sent: 0, skipped: 0, team: 0, waiting: 0 };
  }

  const known = await deps.known(reading.comments);
  const recent = await deps.recent(new Date(now.getTime() - COMMENT_PERSON_EVERY_MS).toISOString(), new Date(now.getTime() - DAY_MS).toISOString());
  const plans = planComments({ comments: reading.comments, known, now, people: recent.people, since: settings.enabledAt });

  const counts = { failed: 0, sent: 0, skipped: 0, team: 0, waiting: 0 };
  let connection: CommentConnection = reading.failure ? "trouble" : "ok";
  let detail = reading.failure?.reason ?? null;
  let room = Math.min(COMMENT_SENDS_PER_RUN, Math.max(0, COMMENT_SENDS_PER_DAY - recent.count));
  let stopped = false;
  // Claims Meta refused for a permission: the comments' own fault once another goes through, else the connection's.
  let held: Array<{ id: string; reason: string }> = [];

  for (const plan of plans) {
    if (plan.status !== "reply") {
      if (await deps.claim(plan.comment, plan.status, plan.reason)) counts[plan.status] += 1;
      continue;
    }
    if (stopped || room <= 0) {
      counts.waiting += 1;
      continue;
    }
    const id = await deps.claim(plan.comment, "claimed", null);
    if (!id) continue;
    const result = await deps.send(reading.pageToken, plan.comment.id, commentReplyText(settings.replyBody, plan.comment.platform));
    if (result.ok) {
      room -= 1;
      counts.sent += 1;
      await deps.settle(id, "sent", null, at);
      for (const earlier of held) {
        await deps.settle(earlier.id, "failed", earlier.reason, at);
        counts.failed += 1;
      }
      held = [];
      continue;
    }
    if (result.unsure) {
      room -= 1;
      counts.failed += 1;
      await deps.settle(id, "unsure", result.reason, at);
      continue;
    }
    const kind = refusalKind(result.code);
    if (kind === "comment") {
      counts.failed += 1;
      await deps.settle(id, "failed", result.reason, at);
    } else if (kind === "connection") {
      held.push({ id, reason: result.reason });
      stopped = result.code === 190 || held.length >= REFUSED_IN_A_ROW;
    } else {
      await deps.release(id);
      counts.waiting += 1;
      stopped = true;
      connection = kind === "blocked" ? "blocked" : "trouble";
      detail = result.reason;
    }
  }

  if (held.length > 0) {
    for (const waiting of held) await deps.release(waiting.id);
    counts.waiting += held.length;
    if (connection !== "blocked") {
      connection = "refused";
      detail = held[0]?.reason ?? null;
    }
  }
  await finish(connection, detail, true);
  return { connection, ran: true, read: reading.comments.length, ...counts };
}
