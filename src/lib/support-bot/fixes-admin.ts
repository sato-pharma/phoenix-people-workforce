// Phoenix Support — the Fixes tab (Phase 4): the corrections people asked for on their own record, and the
// Claude sessions started from a ticket or a failing screen. The Super Admin's alone (the route asks
// `supportDeskForbidden` first); the stand-in does employees' chats and nothing else.
//
// What reaches the browser: a name, which detail, where it stands, and the two values ONLY while the change can
// still be decided or undone — after that the values are wiped on the server and the row says so in words. No
// HR ID and no Telegram number.

import { validationError } from "@/lib/http/api-errors";
import { isUuid } from "@/lib/http/uuid";
import { supportCairoTime, type SupportDeskActor } from "@/lib/support-bot/admin";
import { supportFixCanUndo, supportFixFieldLabel, supportFixValueLine, type SupportFixStatus } from "@/lib/support-bot/fix-rules";
import { supportClaudeConfigured, supportClaudeFailText, startSupportClaudeSession } from "@/lib/support-bot/fix-session";
import { listSupportFixSessions, listSupportFixes, type SupportFix, type SupportFixSession } from "@/lib/support-bot/fix-store";
import { pressSupportFixButton } from "@/lib/support-bot/fixes";
import { getSupportOutage } from "@/lib/support-bot/outreach-store";
import { SUPPORT_CLAUDE_SESSIONS_PER_DAY, SUPPORT_CLAUDE_SOURCES, SUPPORT_FIX_ACTIONS, SUPPORT_FIX_UNDO_HOURS, formatSupportTicket, type SupportFixAction } from "@/lib/support-bot/rules";
import { getSupportConversation } from "@/lib/support-bot/store";

/** The tab shows this many of each, newest first. Older ones are in the audit log and the tables. */
export const SUPPORT_FIXES_SHOWN = 50;
export const SUPPORT_FIX_SESSIONS_SHOWN = 20;

export type SupportFixView = {
  actions: SupportFixAction[];
  askedAtText: string | null;
  /** "Mobile number" or "Home address". */
  detail: string;
  id: string;
  /** What the person sent. Null once the value is no longer kept. */
  newLine: string | null;
  /** What the record held. Null once the value is no longer kept. */
  oldLine: string | null;
  personName: string;
  status: SupportFixStatus;
  statusText: string;
};

export type SupportFixSessionView = { atText: string | null; fromText: string; id: string; statusText: string; url: string | null };

export type SupportFixesView = {
  claudeReady: boolean;
  /** Null when the list could not be read — said in words on the screen, never drawn as empty. */
  fixes: SupportFixView[] | null;
  rules: { sessionsPerDay: number; undoHours: number };
  sessions: SupportFixSessionView[] | null;
};

const capital = (value: string): string => value.charAt(0).toUpperCase() + value.slice(1);

/** One request as the tab shows it at `now`. Pure. */
export function supportFixView(fix: SupportFix, now: Date): SupportFixView {
  const canUndo = supportFixCanUndo(fix, now);
  const kept = fix.status === "proposed" || canUndo;
  const decided = supportCairoTime(fix.decidedAt);
  const statusText =
    fix.status === "proposed"
      ? "Waiting for you. Nothing has changed on the record."
      : fix.status === "approved"
        ? canUndo
          ? `Approved${decided ? ` ${decided}` : ""}. Can be undone until ${supportCairoTime(fix.undoUntil) ?? "the end of its day"}, Cairo time.`
          : `Approved${decided ? ` ${decided}` : ""}.`
        : fix.status === "rejected"
          ? `Not approved${decided ? ` ${decided}` : ""}. Nothing changed.`
          : `Approved, then undone${fix.undoneAt ? ` ${supportCairoTime(fix.undoneAt) ?? ""}` : ""}. The record is back as it was.`;
  return {
    actions: fix.status === "proposed" ? ["approve", "reject"] : canUndo ? ["undo"] : [],
    askedAtText: supportCairoTime(fix.createdAt),
    detail: capital(supportFixFieldLabel(fix.field)),
    id: fix.id,
    newLine: kept && fix.newValue ? supportFixValueLine(fix.field, fix.newValue) : null,
    oldLine: kept && fix.oldValue ? supportFixValueLine(fix.field, fix.oldValue) : null,
    personName: fix.personName?.trim() || "Name not on file",
    status: fix.status,
    statusText,
  };
}

async function sessionView(session: SupportFixSession): Promise<SupportFixSessionView> {
  let fromText = "A ticket or a screen that is no longer on file";
  if (session.conversationId) {
    const conversation = await getSupportConversation(session.conversationId).catch(() => null);
    if (conversation) fromText = `Ticket ${formatSupportTicket(conversation.ticketNumber)}${conversation.personName ? `, ${conversation.personName}` : ""}`;
  } else if (session.outageId) {
    const outage = await getSupportOutage(session.outageId).catch(() => null);
    if (outage) fromText = `The screen “${outage.screenLabel}”`;
  }
  const statusText = session.status === "started" ? "Started. Claude works in its own session and opens a draft pull request if it finds a real fault." : session.status === "claimed" ? "Being started." : supportClaudeFailText(session.failCode ?? "unknown");
  return { atText: supportCairoTime(session.createdAt), fromText, id: session.id, statusText, url: session.sessionUrl };
}

export async function loadSupportFixesView(now: Date = new Date()): Promise<SupportFixesView> {
  const [fixes, sessions] = await Promise.all([listSupportFixes(SUPPORT_FIXES_SHOWN).catch(() => null), listSupportFixSessions(SUPPORT_FIX_SESSIONS_SHOWN).catch(() => null)]);
  return {
    claudeReady: supportClaudeConfigured(),
    fixes: fixes ? fixes.map((fix) => supportFixView(fix, now)) : null,
    rules: { sessionsPerDay: SUPPORT_CLAUDE_SESSIONS_PER_DAY, undoHours: SUPPORT_FIX_UNDO_HOURS },
    sessions: sessions ? await Promise.all(sessions.map(sessionView)) : null,
  };
}

/** Approve, Do not approve or Undo, pressed on the screen. The same function his Telegram buttons call. */
export async function pressSupportFixByOwner(input: { action: unknown; actor: SupportDeskActor; id: unknown }): Promise<{ message: string; view: SupportFixesView }> {
  const action = SUPPORT_FIX_ACTIONS.find((candidate) => candidate === input.action);
  const id = typeof input.id === "string" ? input.id.trim().toLowerCase() : "";
  if (!action || !isUuid(id)) throw validationError("That is not a request this screen has.");
  const pressed = await pressSupportFixButton({ action, actorHrId: input.actor.hrId, fixId: id });
  return { message: pressed.text, view: await loadSupportFixesView() };
}

/** "Ask Claude to look into it", pressed on the screen, for a ticket or a failing screen. */
export async function startSupportClaudeByOwner(input: { actor: SupportDeskActor; id: unknown; source: unknown }): Promise<{ message: string; url: string | null; view: SupportFixesView }> {
  const source = SUPPORT_CLAUDE_SOURCES.find((candidate) => candidate === input.source);
  const id = typeof input.id === "string" ? input.id.trim().toLowerCase() : "";
  if (!source || !isUuid(id)) throw validationError("That is not a ticket or a screen this screen has.");
  const started = await startSupportClaudeSession({ actorHrId: input.actor.hrId, tap: { id, source } });
  return { message: started.text, url: started.session?.sessionUrl ?? null, view: await loadSupportFixesView() };
}
