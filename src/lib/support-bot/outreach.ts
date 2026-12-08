// Phoenix Support — the two things the bot writes first to an employee, unasked (Phase 3: "a reminder when
// a request returned for changes sits untouched; three short guides for a new joiner").
//
// WHO. Only somebody who has confirmed who they are with the bot — it never writes to a stranger — and who
// may still be served at that moment (`loadSupportPerson`: an active login, an employment that has not ended).
//
// WHEN. Each person is looked at ONCE A DAY, in one fixed Cairo hour of their own between 09:00 and 17:00
// (`supportOutreachHourOf`), never on a Friday, never at night. So the day's work is spread over the working
// hours, and nobody is written to twice in a day by this file.
//
// THE REMINDER. A request of the person's own that stands "returned" — read exactly as their own
// "My requests" tab reads it — is noted the first time it is seen, and reminded ONCE when it has been seen
// waiting for a full day. The app keeps no "returned at" time, so the day is counted from first sight: a
// reminder arrives between one and two days after the request came back. When the request moves on, its
// note is forgotten, so the same request returned again later is reminded again. The text is fixed
// (`returned_reminder`); it never says who returned the request or why, and never an amount.
//
// THE NEW JOINER'S PAGES. Somebody whose hire date is within `SUPPORT_JOINER_DAYS` is sent the three pages of
// guides-joiner.ts, one a day, each once. 🔒 A page the owner has not approved is sent to nobody: the pass
// sends the next page he did approve, and comes back for that one once it is approved.
//
// 🔒 EVERY MESSAGE IS CLAIMED BY ITS KEY BEFORE IT IS SENT (outreach-store.ts), so a job that fires twice
// tells nobody twice. A send Telegram refused for good stays on record as failed and is not tried again.
// 🔴 One Telegram did not take in a way that can clear by itself (asked to slow down, no answer, a fault of
// its own) is KEPT as it was offered and sent again by the watch for one hour (owner, 8 Dec 2026: "make
// Phoenix Support send its own lost messages again too"; resend-outreach.ts). The rules above still hold for
// a later try: the working hours, the person still served, the page still approved, the request still returned.

import { cairoDayOfWeek, cairoHourMinute } from "@/lib/crm/dates";
import { canonicalHrIdKey, hrIdLookupKeys } from "@/lib/hr-id";
import { currentCairoDateOnlyIso } from "@/lib/i18n/format";
import { logError } from "@/lib/observability/log";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { SUPPORT_GUIDES, liveSupportGuides, renderSupportGuide, type SupportGuide, type SupportGuideApprovals } from "@/lib/support-bot/guides";
import { SUPPORT_JOINER_GUIDE_KEYS } from "@/lib/support-bot/guides-joiner";
import { supportLoggable } from "@/lib/support-bot/loggable";
import {
  claimSupportOutreach,
  finishSupportOutreach,
  forgetSupportReturnedSeen,
  type SupportOutreachFinish,
  listSupportConnectedPeople,
  listSupportOutreachOfPerson,
  type SupportConnectedPerson,
  type SupportOutreach,
  type SupportOutreachClaim,
  type SupportOutreachKind,
} from "@/lib/support-bot/outreach-store";
import { loadSupportGuideApprovals } from "@/lib/support-bot/owner-store";
import { SUPPORT_JOINER_DAYS, SUPPORT_RETURNED_REMINDER_HOURS, supportOutreachAllowedAt, supportOutreachHourOf, supportOwnResendPlan, type SupportBotLanguage } from "@/lib/support-bot/rules";
import { SUPPORT_SELF_SERVICE_PATHS, supportRequestLines } from "@/lib/support-bot/self-service";
import { loadSupportReturnedRequests, supportCairoDay, type SupportReturnedRequest } from "@/lib/support-bot/self-service-live";
import { loadSupportPerson, loadSupportWordingOverrides, type SupportPerson } from "@/lib/support-bot/store";
import { sendSupportBotMessage, supportBotPhoenixUrl, type SupportBotSendInput, type SupportBotSendResult } from "@/lib/support-bot/telegram-api";
import { renderSupportWording, renderSupportWordingBilingual, type SupportWordingOverrides } from "@/lib/support-bot/wording";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** The job fires inside the hour at a minute of its own, so "a full day" is counted with an hour of slack. */
const REMINDER_AFTER_MS = (SUPPORT_RETURNED_REMINDER_HOURS - 1) * HOUR_MS;
/** One pass stops starting new people after this long, well inside the route's own limit. */
const PASS_BUDGET_MS = 200_000;

// ── The returned request (pure) ──

export const supportReturnedSeenKey = (personKey: string, requestKey: string): string => `returned_seen:${personKey}:${requestKey}`;
export const supportReturnedReminderKey = (personKey: string, requestKey: string, seenDay: string): string => `returned_reminder:${personKey}:${requestKey}:${seenDay}`;

export type SupportReturnedPlan = {
  /** Seen waiting for a full day and not reminded for this return: these go into ONE message. */
  due: Array<{ reminderKey: string; request: SupportReturnedRequest }>;
  /** Notes of requests that are no longer returned: forgotten, so a later return starts afresh. */
  forget: string[];
  /** Returned requests met for the first time: noted now, reminded tomorrow if still there. */
  note: SupportReturnedRequest[];
};

/**
 * What to do about one person's returned requests. Pure — the whole rule.
 * `seen` are this person's first-sight notes, `reminded` the reminders already on record for them.
 */
export function supportReturnedPlan(input: { now: Date; personKey: string; reminded: readonly Pick<SupportOutreach, "dedupeKey">[]; returned: readonly SupportReturnedRequest[]; seen: readonly Pick<SupportOutreach, "createdAt" | "dedupeKey" | "id">[] }): SupportReturnedPlan {
  const plan: SupportReturnedPlan = { due: [], forget: [], note: [] };
  const seenByKey = new Map(input.seen.map((row) => [row.dedupeKey, row]));
  const remindedKeys = new Set(input.reminded.map((row) => row.dedupeKey));
  const stillReturned = new Set<string>();
  for (const request of input.returned) {
    const seenKey = supportReturnedSeenKey(input.personKey, request.key);
    stillReturned.add(seenKey);
    const seen = seenByKey.get(seenKey);
    if (!seen) {
      plan.note.push(request);
      continue;
    }
    const seenAt = Date.parse(seen.createdAt);
    if (!Number.isFinite(seenAt) || input.now.getTime() - seenAt < REMINDER_AFTER_MS) continue;
    const reminderKey = supportReturnedReminderKey(input.personKey, request.key, supportCairoDay(seen.createdAt) ?? "unknown");
    if (!remindedKeys.has(reminderKey)) plan.due.push({ reminderKey, request });
  }
  for (const row of input.seen) if (!stillReturned.has(row.dedupeKey)) plan.forget.push(row.id);
  return plan;
}

// ── The new joiner (pure) ──

/** Whole days since a hire date (YYYY-MM-DD) on Cairo's calendar; null when the date is not one. */
export function supportDaysSinceHire(hireDate: string | null | undefined, todayCairo: string): number | null {
  if (!hireDate || !/^\d{4}-\d{2}-\d{2}/.test(hireDate)) return null;
  const hired = Date.parse(`${hireDate.slice(0, 10)}T00:00:00Z`);
  const today = Date.parse(`${todayCairo}T00:00:00Z`);
  return Number.isFinite(hired) && Number.isFinite(today) ? Math.round((today - hired) / DAY_MS) : null;
}

/** True from the hire date itself to `SUPPORT_JOINER_DAYS` days after it. A date in the future is not yet a joiner. */
export function supportIsNewJoiner(hireDate: string | null | undefined, todayCairo: string): boolean {
  const days = supportDaysSinceHire(hireDate, todayCairo);
  return days !== null && days >= 0 && days <= SUPPORT_JOINER_DAYS;
}

export const supportJoinerGuideKey = (guideKey: string, personKey: string): string => `joiner_guide:${guideKey}:${personKey}`;

/**
 * The page to send a new joiner today, or null. Pure: none when one was already sent today (one a day);
 * else the first page, in order, that this person has not been sent AND that the owner approved as it stands.
 */
export function supportNextJoinerGuide(input: { approvals: SupportGuideApprovals; sent: readonly Pick<SupportOutreach, "createdAt" | "dedupeKey">[]; todayCairo: string }): SupportGuide | null {
  if (input.sent.some((row) => supportCairoDay(row.createdAt) === input.todayCairo)) return null;
  const had = new Set(input.sent.map((row) => row.dedupeKey.split(":")[1] ?? ""));
  const live = new Set(liveSupportGuides(input.approvals).map((guide) => guide.key));
  const next = SUPPORT_JOINER_GUIDE_KEYS.find((key) => !had.has(key) && live.has(key));
  return next ? (SUPPORT_GUIDES.find((guide) => guide.key === next) ?? null) : null;
}

// ── The ports ──

export type SupportOutreachPorts = {
  approvals(): Promise<SupportGuideApprovals>;
  claim(claim: SupportOutreachClaim): Promise<string | null>;
  connected(): Promise<SupportConnectedPerson[]>;
  finish(id: string, result: SupportOutreachFinish): Promise<void>;
  forgetSeen(ids: readonly string[]): Promise<void>;
  /** The person's hire date as the employee record holds it (YYYY-MM-DD), or null. */
  hireDate(hrId: string): Promise<string | null>;
  loadPerson(hrId: string): Promise<SupportPerson | null>;
  ofPerson(hrId: string, kind: SupportOutreachKind): Promise<SupportOutreach[]>;
  phoenixUrl(path: string): string | null;
  /** Null when the list could not be read: nobody is reminded on a guess. */
  returnedRequests(hrId: string): Promise<SupportReturnedRequest[] | null>;
  send(input: SupportBotSendInput): Promise<SupportBotSendResult>;
  wording(): Promise<SupportWordingOverrides>;
};

export type SupportOutreachResult = {
  dryRun: boolean;
  failed: number;
  guidesSent: number;
  /** People whose hour this is and who may be served. */
  looked: number;
  /** Why nothing was done, when nothing was. */
  note: string | null;
  remindersSent: number;
  /** People whose hour this is that the pass ran out of time for. They are looked at tomorrow. */
  skippedForTime: number;
};

/**
 * Sends one claimed message and writes what became of it on every row it stands for. `about` is what the
 * message was about: kept with the text when Telegram did not take it in a way that can clear by itself, so
 * the watch offers it again (resend-outreach.ts). The FIRST row holds what was kept and names the others.
 */
async function deliver(ports: SupportOutreachPorts, claimIds: readonly string[], input: SupportBotSendInput, about: { guide?: string | null; requests?: readonly string[] }): Promise<boolean> {
  let sent: SupportBotSendResult;
  try {
    sent = await ports.send(input);
  } catch (error) {
    sent = { error: error instanceof Error ? error.message : "The message could not be sent.", ok: false };
  }
  const owed = supportOwnResendPlan(sent, { also: claimIds.slice(1), guide: about.guide, requests: about.requests, text: input.text }, new Date());
  for (const [index, id] of claimIds.entries()) {
    await ports.finish(id, sent.ok ? { ok: true } : { error: sent.error, ok: false, ...(index === 0 && owed ? { owed } : {}) }).catch((error) => {
      logError("A Phoenix Support message was sent but its record could not be finished; it stays marked as claimed and is not sent again.", { error: supportLoggable(error), labels: { event: "support_bot_outreach_finish_failed" } });
    });
  }
  return sent.ok;
}

type Reached = { chat: SupportConnectedPerson; dryRun: boolean; now: Date; person: SupportPerson; personKey: string; ports: SupportOutreachPorts; result: SupportOutreachResult };

async function remindOfReturned(turn: Reached): Promise<void> {
  const { chat, now, person, personKey, ports, result } = turn;
  const returned = await ports.returnedRequests(person.hrId);
  if (returned === null) return;
  const seen = await ports.ofPerson(person.hrId, "returned_seen");
  // Nothing returned and nothing remembered: the common case, and it reads no further.
  if (returned.length === 0 && seen.length === 0) return;
  const plan = supportReturnedPlan({ now, personKey, reminded: returned.length > 0 ? await ports.ofPerson(person.hrId, "returned_reminder") : [], returned, seen });
  if (turn.dryRun) {
    if (plan.due.length > 0) result.remindersSent += 1;
    return;
  }
  await ports.forgetSeen(plan.forget);
  for (const request of plan.note) {
    await ports.claim({ dedupeKey: supportReturnedSeenKey(personKey, request.key), detail: request.line.title, hrId: person.hrId, kind: "returned_seen", noted: true, personName: person.fullName });
  }
  if (plan.due.length === 0) return;
  // Each request is claimed on its own; the ones this pass won go into ONE message.
  const won: Array<{ id: string; request: SupportReturnedRequest }> = [];
  for (const due of plan.due) {
    const id = await ports.claim({ chatId: chat.chatId, dedupeKey: due.reminderKey, detail: due.request.line.title, hrId: person.hrId, kind: "returned_reminder", personName: person.fullName });
    if (id) won.push({ id, request: due.request });
  }
  if (won.length === 0) return;
  const tokens = { link: ports.phoenixUrl(SUPPORT_SELF_SERVICE_PATHS.requests) ?? "", requests: supportRequestLines(won.map((entry) => entry.request.line)) };
  const wording = await ports.wording();
  const text = chat.language ? renderSupportWording("returned_reminder", chat.language, wording, tokens) : renderSupportWordingBilingual("returned_reminder", wording, tokens);
  if (await deliver(ports, won.map((entry) => entry.id), { chatId: chat.chatId, text }, { requests: won.map((entry) => entry.request.key) })) result.remindersSent += 1;
  else result.failed += 1;
}

async function sendJoinerPage(turn: Reached): Promise<void> {
  const { chat, now, person, personKey, ports, result } = turn;
  const today = currentCairoDateOnlyIso(now);
  if (!supportIsNewJoiner(await ports.hireDate(person.hrId), today)) return;
  const guide = supportNextJoinerGuide({ approvals: await ports.approvals(), sent: await ports.ofPerson(person.hrId, "joiner_guide"), todayCairo: today });
  if (!guide) return;
  if (turn.dryRun) {
    result.guidesSent += 1;
    return;
  }
  const id = await ports.claim({ chatId: chat.chatId, dedupeKey: supportJoinerGuideKey(guide.key, personKey), detail: guide.title.en, hrId: person.hrId, kind: "joiner_guide", personName: person.fullName });
  if (!id) return;
  // The desk's own fallback: a page is one message, so somebody whose language is not known yet reads it in English.
  const language: SupportBotLanguage = chat.language ?? "en";
  const text = renderSupportGuide(guide, language, await ports.approvals(), guide.path ? ports.phoenixUrl(guide.path) : null);
  if (await deliver(ports, [id], { chatId: chat.chatId, text }, { guide: guide.key })) result.guidesSent += 1;
  else result.failed += 1;
}

/** The hour's pass: everybody connected whose own hour this is. Never throws for one person's failure. */
export async function runSupportOutreach(options: { dryRun?: boolean; now: Date }, ports: SupportOutreachPorts = liveSupportOutreachPorts()): Promise<SupportOutreachResult> {
  const dryRun = options.dryRun === true;
  const { now } = options;
  const result: SupportOutreachResult = { dryRun, failed: 0, guidesSent: 0, looked: 0, note: null, remindersSent: 0, skippedForTime: 0 };
  const hour = cairoHourMinute(now).hour;
  if (!supportOutreachAllowedAt(hour, cairoDayOfWeek(now))) return { ...result, note: "The bot does not write first at this hour." };
  const started = Date.now();
  const mine = (await ports.connected()).filter((person) => supportOutreachHourOf(person.hrId) === hour);
  for (const [index, chat] of mine.entries()) {
    if (Date.now() - started > PASS_BUDGET_MS) {
      result.skippedForTime = mine.length - index;
      logError("The Phoenix Support outreach pass ran out of time; the people it did not reach are looked at tomorrow.", { labels: { event: "support_bot_outreach_out_of_time", left: String(result.skippedForTime) } });
      break;
    }
    try {
      const person = await ports.loadPerson(chat.hrId);
      const personKey = person ? canonicalHrIdKey(person.hrId) : null;
      if (!person || !personKey) continue;
      result.looked += 1;
      const turn: Reached = { chat, dryRun, now, person, personKey, ports, result };
      await remindOfReturned(turn);
      await sendJoinerPage(turn);
    } catch (error) {
      result.failed += 1;
      logError("Phoenix Support could not look at one person for a reminder or a guide.", { error: supportLoggable(error), labels: { event: "support_bot_outreach_person_failed" } });
    }
  }
  return result;
}

// ── On the real services ──

async function loadHireDate(hrId: string): Promise<string | null> {
  const keys = hrIdLookupKeys(hrId);
  if (keys.length === 0) return null;
  const { data, error } = await getSupabaseAdmin().from("employees").select("hire_date").in("hr_id", keys).limit(1);
  if (error) throw error;
  const value = ((data ?? []) as Array<Record<string, unknown>>)[0]?.hire_date;
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function liveSupportOutreachPorts(): SupportOutreachPorts {
  return {
    approvals: loadSupportGuideApprovals,
    claim: claimSupportOutreach,
    connected: listSupportConnectedPeople,
    finish: finishSupportOutreach,
    forgetSeen: forgetSupportReturnedSeen,
    hireDate: loadHireDate,
    loadPerson: loadSupportPerson,
    ofPerson: listSupportOutreachOfPerson,
    phoenixUrl: (path) => supportBotPhoenixUrl(path),
    returnedRequests: loadSupportReturnedRequests,
    send: (input) => sendSupportBotMessage(input),
    wording: loadSupportWordingOverrides,
  };
}
