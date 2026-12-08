// Phoenix Support — Phase 4, a real fault handed to Claude: "Ask Claude to look into it" on a ticket that
// reached the owner, or on a screen the watch proposed as failing.
//
// WHAT IT DOES. Starts ONE Claude Code session on the owner's own Claude account, through the scheduled task he
// made for it (src/lib/ai/claude-code-routine.ts). That task's own instructions are the brief's frame: read the
// rules of this repository, find the cause, write the fix and a test, and open a DRAFT pull request. 🔒 Merging
// stays his word — the session merges nothing, applies no migration and deploys nothing.
//
// WHAT CLAUDE IS TOLD names nobody (`supportClaudeBrief`): a ticket is its number, why it reached him and the
// employee's words with every address, HR ID, long number and link removed; a screen is its name and its counts.
// The repository is public, and a session's words can end up in a pull request.
//
// WHO. The Super Admin alone (the caller checks: console.ts by role, the route by `supportDeskForbidden`).
// A ticket or a screen starts one session; a second press gives the first one's link. Each session draws on
// his own usage, so any 24 hours start at most `SUPPORT_CLAUDE_SESSIONS_PER_DAY`. The start is CLAIMED in the
// database before it is made, so two presses at the same second start one.

import { claudeCodeRoutineConfig, fireClaudeCodeRoutine, type ClaudeCodeRoutineFire } from "@/lib/ai/claude-code-routine";
import { supportCairoTime } from "@/lib/support-bot/admin";
import { supportClaudeBrief, type SupportClaudeBriefInput } from "@/lib/support-bot/fix-rules";
import {
  claimSupportFixSession,
  countSupportFixSessionsSince,
  findOpenSupportFixSession,
  finishSupportFixSession,
  releaseStaleSupportFixClaims,
  type SupportFixSession,
  type SupportFixSessionSource,
} from "@/lib/support-bot/fix-store";
import { getSupportOutage } from "@/lib/support-bot/outreach-store";
import { SUPPORT_CLAUDE_SESSIONS_PER_DAY, encodeSupportClaudeTap, formatSupportTicket, supportHandoverLabel, type SupportClaudeTap } from "@/lib/support-bot/rules";
import { getSupportConversation } from "@/lib/support-bot/store";
import type { SupportBotButton } from "@/lib/support-bot/telegram-api";

/** The button under a ticket card or an outage proposal. Offered only when the task is set up, and only to the Super Admin. */
export function supportClaudeButton(tap: SupportClaudeTap): SupportBotButton {
  return { data: encodeSupportClaudeTap(tap), kind: "tap", label: "Ask Claude to look into it" };
}

/** Whether "Ask Claude" can be offered at all: both settings are present and the address is a task's own. */
export function supportClaudeConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return claudeCodeRoutineConfig(env) !== null;
}

export type SupportClaudeBrief = { input: SupportClaudeBriefInput; label: string };

export type SupportClaudePorts = {
  brief(tap: SupportClaudeTap): Promise<SupportClaudeBrief | null>;
  claim(input: SupportFixSessionSource & { startedByHrId: string | null }): Promise<SupportFixSession | null>;
  configured(): boolean;
  countSince(since: Date): Promise<number>;
  findOpen(source: SupportFixSessionSource): Promise<SupportFixSession | null>;
  finish(id: string, result: { ok: true; sessionId: string; sessionUrl: string; startedAt: string } | { failCode: string; ok: false }): Promise<SupportFixSession | null>;
  fire(text: string): Promise<ClaudeCodeRoutineFire>;
  now(): Date;
  /** Writes every claim that never finished as failed, so its ticket or screen can be started again. */
  releaseStale(now: Date): Promise<number>;
};

export type SupportClaudePress = { buttons: SupportBotButton[][]; session: SupportFixSession | null; text: string };

const sourceOf = (tap: SupportClaudeTap): SupportFixSessionSource => (tap.source === "ticket" ? { conversationId: tap.id } : { outageId: tap.id });
const linkTo = (session: SupportFixSession | null): SupportBotButton[][] => (session?.sessionUrl ? [[{ kind: "link", label: "Open the Claude session", url: session.sessionUrl }]] : []);

function alreadyText(session: SupportFixSession, label: string): string {
  return session.status === "started" ? `Claude is already looking into ${label}. Its session is under this message.` : `Claude is being started for ${label} already. Look again in a minute.`;
}

/** Plain words for a start that failed. The code is shown too, so it can be looked up. */
export function supportClaudeFailText(code: string): string {
  if (code === "not_configured") return "The Claude task is not set up in Phoenix yet, so nothing was started.";
  if (code === "timeout" || code === "network") return `Claude did not answer in time (${code}), so nothing was started. Try again in a moment.`;
  if (code === "http_401" || code === "http_403") return `Claude refused the task's token (${code}), so nothing was started. The token may have been replaced: generate a new one for the task and put it in Railway.`;
  if (code === "never_finished") return "Phoenix stopped while Claude was being started (never_finished), so nothing was started. It can be asked again.";
  if (code === "http_429") return "Claude has started as many runs of the task as it allows for now (http_429), so nothing was started. Try again later.";
  return `Claude could not be started (${code}), so nothing was started. Try again in a moment.`;
}

/**
 * "Ask Claude to look into it", from his Telegram or from the screen. Answers the sentence he reads, with the
 * session's link under it when there is one. NEVER THROWS for a refusal Claude gives; a database failure throws
 * and the caller says it did not finish.
 */
export async function startSupportClaudeSession(input: { actorHrId: string | null; tap: SupportClaudeTap }, ports: SupportClaudePorts = liveSupportClaudePorts()): Promise<SupportClaudePress> {
  if (!ports.configured()) return { buttons: [], session: null, text: supportClaudeFailText("not_configured") };
  const brief = await ports.brief(input.tap);
  if (!brief) return { buttons: [], session: null, text: input.tap.source === "ticket" ? "That ticket could not be found." : "That screen's notice could not be found." };
  const source = sourceOf(input.tap);

  // 🔴 A claim whose press never finished (the server stopped between the claim and the start) is released first:
  // left alone it answers "being started" on this ticket for ever and counts against the day.
  const now = ports.now();
  await ports.releaseStale(now);

  const open = await ports.findOpen(source);
  if (open) return { buttons: linkTo(open), session: open, text: alreadyText(open, brief.label) };

  const used = await ports.countSince(new Date(now.getTime() - 24 * 60 * 60 * 1000));
  if (used >= SUPPORT_CLAUDE_SESSIONS_PER_DAY) {
    return { buttons: [], session: null, text: `Claude was started ${used} times in the last 24 hours, the most Phoenix allows, so nothing was started. Try again later, or open Claude yourself.` };
  }

  // 🔒 Claimed BEFORE it is started: of two presses at the same second, one starts a session.
  const claimed = await ports.claim({ ...source, startedByHrId: input.actorHrId });
  if (!claimed) {
    const other = await ports.findOpen(source);
    return other ? { buttons: linkTo(other), session: other, text: alreadyText(other, brief.label) } : { buttons: [], session: null, text: "Claude could not be started just now. Try again in a moment." };
  }

  const fired = await ports.fire(supportClaudeBrief(brief.input));
  if (!fired.ok) {
    const failed = await ports.finish(claimed.id, { failCode: fired.code, ok: false });
    return { buttons: [], session: failed ?? claimed, text: supportClaudeFailText(fired.code) };
  }
  const started = (await ports.finish(claimed.id, { ok: true, sessionId: fired.sessionId, sessionUrl: fired.sessionUrl, startedAt: now.toISOString() })) ?? {
    ...claimed,
    sessionId: fired.sessionId,
    sessionUrl: fired.sessionUrl,
    status: "started" as const,
  };
  return {
    buttons: linkTo(started),
    session: started,
    text: `Claude is looking into ${brief.label}. It works in its own session and, if it finds a real fault, opens a draft pull request. Nothing is merged without your word.`,
  };
}

// ── On the real services ──

async function liveBrief(tap: SupportClaudeTap): Promise<SupportClaudeBrief | null> {
  if (tap.source === "ticket") {
    const conversation = await getSupportConversation(tap.id);
    if (!conversation) return null;
    const ticket = formatSupportTicket(conversation.ticketNumber);
    return {
      input: { handoverLabel: supportHandoverLabel(conversation.handoverReason), kind: "ticket", lastGuide: null, said: conversation.lastSaid, ticket, topic: conversation.topic },
      label: `ticket ${ticket}`,
    };
  }
  const outage = await getSupportOutage(tap.id);
  if (!outage) return null;
  return {
    input: {
      errorCount: outage.errorCount,
      firstSeenCairo: supportCairoTime(outage.firstSeenAt) ?? outage.firstSeenAt,
      kind: "outage",
      lastSeenCairo: supportCairoTime(outage.lastSeenAt) ?? outage.lastSeenAt,
      peopleCount: outage.peopleCount,
      screenKey: outage.screenKey,
      screenLabel: outage.screenLabel,
    },
    label: `“${outage.screenLabel}”`,
  };
}

export function liveSupportClaudePorts(): SupportClaudePorts {
  return {
    brief: liveBrief,
    claim: claimSupportFixSession,
    configured: () => supportClaudeConfigured(),
    countSince: countSupportFixSessionsSince,
    findOpen: findOpenSupportFixSession,
    finish: finishSupportFixSession,
    fire: (text) => fireClaudeCodeRoutine(text),
    now: () => new Date(),
    releaseStale: releaseStaleSupportFixClaims,
  };
}
