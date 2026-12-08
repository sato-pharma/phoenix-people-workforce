// Phoenix Support — the Report tab of the owner's screen (Phase 3): the last seven days in numbers, the
// outage proposals with their buttons, what the bot sent on its own, and the AI cost meter with its switch.
//
// 🔒 THE SUPER ADMIN'S ALONE. The one route that calls into this file asks `supportDeskForbidden` first
// (by ROLE, never a permission grant). A stand-in does employees' chats while the owner is away and nothing
// here: an outage notice writes to people who did not ask, and the switch turns the bot's reading off for
// everybody, so both stay with the one person who answers for them.
//
// What it hands a browser carries no HR ID and no Telegram number: somebody the bot wrote to is a name.
// 🔴 A part that could not be read is `null`, and the screen says so. It is never shown as a zero.

import { writeAuditLog } from "@/lib/admin/audit";
import { validationError } from "@/lib/http/api-errors";
import { isUuid } from "@/lib/http/uuid";
import { logError } from "@/lib/observability/log";
import { supportCairoClock, supportCairoTime, type SupportDeskActor } from "@/lib/support-bot/admin";
import { SUPPORT_AI_PRICES, loadSupportAiUsage, readSupportAiSwitch, saveSupportAiSwitch, supportAiMeter, supportUsdText } from "@/lib/support-bot/cost";
import { supportLoggable } from "@/lib/support-bot/loggable";
import { pressSupportOutageButton } from "@/lib/support-bot/outage";
import { listOpenSupportOutages, listRecentSupportOutages, listSupportOutreachBetween, type SupportOutage, type SupportOutreach, type SupportOutreachKind } from "@/lib/support-bot/outreach-store";
import { SUPPORT_REFUSAL_BASELINE, loadSupportWeeklyReport, supportRefusalRate, type SupportOutreachCounts, type SupportWeekNumbers } from "@/lib/support-bot/report";
import {
  SUPPORT_OUTAGE_ACTIONS,
  SUPPORT_OUTAGE_ANNOUNCED_HOURS,
  SUPPORT_OUTAGE_MIN_PEOPLE,
  SUPPORT_OUTAGE_PROPOSAL_HOURS,
  SUPPORT_OUTAGE_WINDOW_MINUTES,
  supportSendProblem,
  type SupportOutageAction,
} from "@/lib/support-bot/rules";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** How far back the two lists on the tab go. */
const LISTED_DAYS = 14;
const OUTAGES_LISTED = 20;
const OUTREACH_LISTED = 100;

const auditActor = (actor: SupportDeskActor): string | null => actor.loginId ?? actor.hrId ?? null;

export type SupportOutageView = {
  /** Which of the three buttons this row offers now. */
  actions: SupportOutageAction[];
  errorCount: number;
  id: string;
  peopleCount: number;
  screenLabel: string;
  sinceText: string | null;
  /** Where it stands, in a sentence. */
  statusText: string;
  toldCount: number;
};

export type SupportOutreachView = { atText: string | null; detail: string | null; id: string; kindLabel: string; personName: string | null; statusText: string };

export type SupportAiPeriodView = {
  byPurpose: Array<{ calls: number; label: string }>;
  calls: number;
  /** "$0.42", "less than $0.01", or null when no reading in the period has a price on file. */
  costText: string | null;
  label: string;
  unpricedCalls: number;
};

export type SupportReportView = {
  ai: {
    /** Null when the switch itself could not be read. */
    off: boolean | null;
    /** Null when the readings could not be read. */
    periods: SupportAiPeriodView[] | null;
    /** The models a dollar figure is worked out for, and where each price came from. */
    priced: Array<{ model: string; source: string }>;
  };
  /** Null when the outage list could not be read. */
  outages: SupportOutageView[] | null;
  /** Null when what the bot sent on its own could not be read. */
  outreach: SupportOutreachView[] | null;
  rules: { announcedHours: number; minPeople: number; proposalHours: number; windowMinutes: number };
  /** Null when the tickets could not be read. */
  week: {
    baselineRate: number | null;
    fromText: string;
    numbers: SupportWeekNumbers;
    outreach: SupportOutreachCounts | null;
    refusals: { approved: number; rejected: number } | null;
    refusalRate: number | null;
    toText: string;
  } | null;
};

const people = (count: number): string => `${count} ${count === 1 ? "person" : "people"}`;

function outageStatusText(outage: SupportOutage): string {
  if (outage.status === "proposed") return "Waiting for you. Nothing has been sent.";
  if (outage.status === "announced") return `The notice is on since ${supportCairoTime(outage.announcedAt) ?? "earlier"}. ${people(outage.toldCount)} told so far.`;
  if (outage.status === "dismissed") return "You set it aside. Nothing was sent.";
  if (outage.endedBy === "expired") return "Nobody decided in time, so it ran out. Nothing was sent.";
  if (outage.endedBy === "owner") return `You marked it fixed. ${people(outage.toldCount)} had been told.`;
  return `The notice ended by itself. ${people(outage.toldCount)} had been told.`;
}

function outageView(outage: SupportOutage): SupportOutageView {
  return {
    actions: outage.status === "proposed" ? ["tell", "skip"] : outage.status === "announced" ? ["fixed"] : [],
    errorCount: outage.errorCount,
    id: outage.id,
    peopleCount: outage.peopleCount,
    screenLabel: outage.screenLabel,
    sinceText: supportCairoTime(outage.firstSeenAt),
    statusText: outageStatusText(outage),
    toldCount: outage.toldCount,
  };
}

const KIND_LABELS: Record<SupportOutreachKind, string> = {
  joiner_guide: "New-joiner page",
  outage: "Outage notice",
  outage_over: "It works again",
  returned_reminder: "Reminder — a returned request",
  returned_seen: "Seen",
};

/**
 * One message the bot started, as the Report tab says it. A message Telegram did not take that the watch is
 * still offering again says so and until when (resend-outreach.ts); one that arrived on a later try says that.
 */
export function supportOutreachStatusText(row: Pick<SupportOutreach, "resendUntil" | "resentAt" | "sendError" | "status">, now: Date): string {
  if (row.status === "sent") return row.resentAt ? "Sent on a later try. Telegram did not take it the first time." : "Sent";
  if (row.status !== "failed") return "Started and not finished. It is not sent again.";
  const until = row.resendUntil ? Date.parse(row.resendUntil) : Number.NaN;
  const trying = Number.isFinite(until) && until > now.getTime();
  if (!trying) return `Not delivered. ${supportSendProblem(row.sendError) ?? "Telegram refused it."}`;
  const untilText = supportCairoClock(row.resendUntil);
  const said = supportSendProblem(row.sendError, { untilText }) ?? "Telegram did not take it.";
  // "Do not send it again" is advice for a typed reply: nobody can send one of these by hand.
  const tries = said.includes("keeps trying") ? said.replace(", so do not send it again.", ".") : `${said} Phoenix Support keeps trying${untilText ? ` until ${untilText}` : ""}.`;
  return `Not delivered yet. ${tries}`;
}

function outreachView(row: SupportOutreach, now: Date): SupportOutreachView {
  const statusText = supportOutreachStatusText(row, now);
  return { atText: supportCairoTime(row.sentAt ?? row.createdAt), detail: row.detail, id: row.id, kindLabel: KIND_LABELS[row.kind], personName: row.personName, statusText };
}

async function orNull<T>(what: string, read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch (error) {
    logError(`The Phoenix Support Report tab could not read ${what}; the tab says so instead of showing a zero.`, { error: supportLoggable(error), labels: { event: "support_bot_report_view_part_failed" } });
    return null;
  }
}

async function aiPeriods(now: Date): Promise<SupportAiPeriodView[]> {
  const windows: Array<{ label: string; ms: number }> = [
    { label: "Last 24 hours", ms: DAY_MS },
    { label: "Last 7 days", ms: 7 * DAY_MS },
    { label: "Last 30 days", ms: 30 * DAY_MS },
  ];
  return Promise.all(
    windows.map(async (window) => {
      const meter = supportAiMeter(await loadSupportAiUsage(new Date(now.getTime() - window.ms), now));
      return { byPurpose: meter.byPurpose.map(({ calls, label }) => ({ calls, label })), calls: meter.calls, costText: supportUsdText(meter.estimatedUsd), label: window.label, unpricedCalls: meter.unpricedCalls };
    }),
  );
}

export async function loadSupportReportView(now: Date = new Date()): Promise<SupportReportView> {
  const since = new Date(now.getTime() - LISTED_DAYS * DAY_MS);
  const [report, outages, outreach, off, periods] = await Promise.all([
    orNull("the week's numbers", () => loadSupportWeeklyReport(now)),
    orNull("the outage list", async () => {
      const [open, recent] = await Promise.all([listOpenSupportOutages(), listRecentSupportOutages(since, OUTAGES_LISTED)]);
      const seen = new Set(open.map((outage) => outage.id));
      return [...open, ...recent.filter((outage) => !seen.has(outage.id))].slice(0, OUTAGES_LISTED).map(outageView);
    }),
    orNull("what the bot sent on its own", async () => (await listSupportOutreachBetween(since, new Date(now.getTime() + HOUR_MS), OUTREACH_LISTED)).map((row) => outreachView(row, now))),
    orNull("the AI switch", async () => (await readSupportAiSwitch()).off),
    orNull("the AI readings", () => aiPeriods(now)),
  ]);
  return {
    ai: { off, periods, priced: SUPPORT_AI_PRICES.map((price) => ({ model: price.modelPrefix, source: price.source })) },
    outages,
    outreach,
    rules: { announcedHours: SUPPORT_OUTAGE_ANNOUNCED_HOURS, minPeople: SUPPORT_OUTAGE_MIN_PEOPLE, proposalHours: SUPPORT_OUTAGE_PROPOSAL_HOURS, windowMinutes: SUPPORT_OUTAGE_WINDOW_MINUTES },
    week: report
      ? {
          baselineRate: supportRefusalRate(SUPPORT_REFUSAL_BASELINE),
          fromText: report.fromText,
          numbers: report.numbers,
          outreach: report.outreach,
          refusalRate: report.refusals ? supportRefusalRate(report.refusals) : null,
          refusals: report.refusals,
          toText: report.toText,
        }
      : null,
  };
}

/** One of the three outage buttons, pressed on the screen. The same function his Telegram buttons call. */
export async function pressSupportOutageByOwner(input: { action: unknown; actor: SupportDeskActor; id: unknown }): Promise<{ message: string; view: SupportReportView }> {
  const action = SUPPORT_OUTAGE_ACTIONS.find((candidate) => candidate === input.action);
  const id = typeof input.id === "string" ? input.id.trim().toLowerCase() : "";
  if (!action || !isUuid(id)) throw validationError("That is not an outage notice this screen has.");
  const pressed = await pressSupportOutageButton({ action, actorHrId: input.actor.hrId, outageId: id });
  if (pressed.outage) {
    await writeAuditLog({
      actorLoginId: auditActor(input.actor),
      entityId: id,
      entityType: "support_bot_settings",
      newValues: { action, screen: pressed.outage.screenLabel, status: pressed.outage.status, told: pressed.outage.toldCount },
      summary: `Phoenix Support outage notice for "${pressed.outage.screenLabel}": ${action === "tell" ? "sent" : action === "skip" ? "set aside" : "marked fixed"}.`,
    });
  }
  return { message: pressed.text, view: await loadSupportReportView() };
}

/** The one off-switch: off stops every AI reading; the bot keeps working with its buttons and fixed texts. */
export async function setSupportAiSwitchByOwner(input: { actor: SupportDeskActor; off: unknown }): Promise<{ message: string; view: SupportReportView }> {
  if (typeof input.off !== "boolean") throw validationError("Say whether the AI is to be on or off.");
  const before = await readSupportAiSwitch();
  await saveSupportAiSwitch({ actorHrId: input.actor.hrId, off: input.off });
  await writeAuditLog({
    actorLoginId: auditActor(input.actor),
    entityId: "ai_switch",
    entityType: "support_bot_settings",
    newValues: { off: input.off },
    oldValues: { off: before.off },
    summary: input.off ? "Switched the Phoenix Support AI off." : "Switched the Phoenix Support AI on.",
  });
  return {
    message: input.off
      ? "The AI is off. The bot still answers with its buttons, its fixed texts and the guide pages, and still passes chats to you. It can take up to half a minute to reach every part of the bot."
      : "The AI is on again. It can take up to half a minute to reach every part of the bot.",
    view: await loadSupportReportView(),
  };
}
