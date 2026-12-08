// Phoenix Support — the outage notice: "it is not you" when a screen fails for several people at once
// (Phase 3, plan: "an outage notice when a screen fails for everyone, sent on his one tap").
//
// 🔒 NOTHING IS SENT TO AN EMPLOYEE WITHOUT THE OWNER'S OWN TAP. The job only NOTICES: when several
// different people met an error on one screen inside a short window, it writes a proposal and tells the
// owner, in his own chat with the bot, with two buttons. "Tell them" sends the notice; "It is nothing"
// sends nothing and leaves that screen alone for a while. A proposal nobody answers runs out by itself.
//
// WHAT COUNTS AS FAILING. The app's own error table (`app_error_events`), read with the same filters the
// System Audit uses (`classifyAppErrorNoise`): a development row, the browser's own network wording, an
// injected script and a test account are not a failure. A screen is proposed when
// `SUPPORT_OUTAGE_MIN_PEOPLE` DIFFERENT people met an error on it inside `SUPPORT_OUTAGE_WINDOW_MINUTES`.
// One person failing ten times is one person. Measured on production before this was written (30 days to
// 6 Dec 2026): 312 screen-and-half-hour windows had an error, 275 of them for one person only, and four
// reached three people or more — so three is rare enough to be worth one glance and never a daily noise.
//
// WHO IS TOLD. The people who met the failure AND have a chat with the bot — nobody else is written to
// first. After that, anybody who writes to the bot while the notice is on is told once, before their own
// message is answered. When he presses "It is fixed", exactly the people who were told hear that it works.
// Every one of those messages is claimed by its key first (outreach-store.ts), so nobody hears it twice.
// 🔴 A notice, or "it works again", that Telegram did not take in a way that can clear by itself is KEPT as
// it was offered and sent again by the watch for one hour (owner, 8 Dec 2026: "make Phoenix Support send its
// own lost messages again too"; resend-outreach.ts) — a notice only while it is still on.
//
// WHAT THEY READ is a fixed text from wording.ts (`outage_notice`), naming the screen as the app names it.
// A screen whose name is a catch-all, or is not fit to send to a rep, gets the general text instead.
//
// THE OWNER ALONE DECIDES. By his answer of 6 Dec 2026 the stand-in does employees' chats and nothing else,
// so the proposal goes to the Super Admin, and only his tap or his click is obeyed.

import { claudeCodeRoutineConfig } from "@/lib/ai/claude-code-routine";
import { cairoHourMinute } from "@/lib/crm/dates";
import { canonicalHrIdKey } from "@/lib/hr-id";
import { createSystemNotification } from "@/lib/notifications/system";
import { logError } from "@/lib/observability/log";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { classifyAppErrorNoise } from "@/lib/system-audit/noise";
import type { AppErrorEventRow } from "@/lib/system-audit/signature";
import { SUPPORT_BOT_NOTIFICATION_MODULE, loadSupportAlertRecipients, supportAlertChannels } from "@/lib/support-bot/handover";
import { supportLoggable } from "@/lib/support-bot/loggable";
import {
  claimSupportOutreach,
  createSupportOutage,
  finishSupportOutreach,
  getSupportOutage,
  listOpenSupportOutages,
  listRecentSupportOutages,
  listSupportConnectedPeople,
  listSupportOutageTold,
  moveSupportOutage,
  noteSupportOutageSighting,
  refreshSupportOutageToldCount,
  type SupportConnectedPerson,
  type SupportOutage,
  type SupportOutageMove,
  type SupportOutageStatus,
  type SupportOutreach,
  type SupportOutreachClaim,
  type SupportOutreachFinish,
} from "@/lib/support-bot/outreach-store";
import { loadSupportOwnerDesk } from "@/lib/support-bot/owner-store";
import {
  SUPPORT_BOT_ADMIN_PATH,
  SUPPORT_OUTAGE_ANNOUNCED_HOURS,
  SUPPORT_OUTAGE_MIN_PEOPLE,
  SUPPORT_OUTAGE_PROPOSAL_HOURS,
  SUPPORT_OUTAGE_QUIET_HOURS,
  SUPPORT_OUTAGE_WINDOW_MINUTES,
  encodeSupportClaudeTap,
  encodeSupportOutageTap,
  supportIsNight,
  supportOwnResendPlan,
  type SupportBotLanguage,
  type SupportOutageAction,
} from "@/lib/support-bot/rules";
import { findSupportChatOfPerson, loadSupportPerson, loadSupportWordingOverrides, type SupportPerson } from "@/lib/support-bot/store";
import { sendSupportBotMessage, supportBotPhoenixUrl, type SupportBotButton, type SupportBotSendInput, type SupportBotSendResult } from "@/lib/support-bot/telegram-api";
import { renderSupportWording, renderSupportWordingBilingual, supportCheckedWord, type SupportWordingKey, type SupportWordingOverrides } from "@/lib/support-bot/wording";

export const SUPPORT_BOT_OUTAGE_EVENT = "support_bot_outage";

const HOUR_MS = 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

// ── Which screens are failing (pure) ──

export type SupportFailingScreen = {
  errorCount: number;
  firstSeenAt: string;
  lastSeenAt: string;
  /** The people who met it, each once, by comparison key. Never stored on the outage. */
  people: string[];
  screenKey: string;
  screenLabel: string;
};

const screenKeyOf = (row: Pick<AppErrorEventRow, "module_key">): string => String(row.module_key ?? "").trim().toLowerCase() || "other";

/**
 * Every screen with errors inside the window, with who met them. Pure. A row is counted only when it is a
 * real failure for a real, known person: noise and test accounts are out by the audit's own classifier,
 * and a row with nobody behind it (a guest, a cron) cannot be "several people".
 */
export function supportScreensWithErrors(rows: readonly AppErrorEventRow[], now: Date, windowMinutes: number = SUPPORT_OUTAGE_WINDOW_MINUTES): SupportFailingScreen[] {
  const from = now.getTime() - windowMinutes * MINUTE_MS;
  const screens = new Map<string, SupportFailingScreen & { seen: Set<string> }>();
  for (const row of rows) {
    const at = Date.parse(row.created_at);
    if (!Number.isFinite(at) || at < from || at > now.getTime() + MINUTE_MS) continue;
    const person = canonicalHrIdKey(row.hr_id);
    if (!person || classifyAppErrorNoise(row) !== null) continue;
    const key = screenKeyOf(row);
    const screen = screens.get(key) ?? { errorCount: 0, firstSeenAt: row.created_at, lastSeenAt: row.created_at, people: [], screenKey: key, screenLabel: String(row.module_label ?? "").trim() || "Other", seen: new Set<string>() };
    screen.errorCount += 1;
    if (Date.parse(screen.firstSeenAt) > at) screen.firstSeenAt = row.created_at;
    if (Date.parse(screen.lastSeenAt) < at) screen.lastSeenAt = row.created_at;
    if (!screen.seen.has(person)) {
      screen.seen.add(person);
      screen.people.push(person);
    }
    screens.set(key, screen);
  }
  return [...screens.values()].map(({ seen: _seen, ...screen }) => screen).sort((left, right) => right.people.length - left.people.length || left.screenKey.localeCompare(right.screenKey));
}

/** The screens that failed for enough different people to be put to the owner. Pure — the whole rule. */
export function supportFailingScreens(rows: readonly AppErrorEventRow[], now: Date): SupportFailingScreen[] {
  return supportScreensWithErrors(rows, now).filter((screen) => screen.people.length >= SUPPORT_OUTAGE_MIN_PEOPLE);
}

/** Keys the error table gives a failure that belongs to no one screen. */
const CATCH_ALL_SCREENS = new Set(["", "api", "other", "unknown"]);

/**
 * The screen's name as an employee may read it, or null for the general text. Null when the name is a
 * catch-all ("Api", "Other"), is too long to be a name, or carries a word no rep may read — an admin
 * screen called "Tracking" or "Deductions" fails like any other and must not be named to a rep.
 */
export function supportOutageScreenName(outage: Pick<SupportOutage, "screenKey" | "screenLabel">): string | null {
  const label = outage.screenLabel.trim();
  if (!label || label.length > 60 || CATCH_ALL_SCREENS.has(outage.screenKey.trim().toLowerCase()) || CATCH_ALL_SCREENS.has(label.toLowerCase())) return null;
  if (supportCheckedWord(label) || /[{}\n]/.test(label)) return null;
  return label;
}

/** The fixed text one person reads, in their language; both languages for somebody whose language is not known. */
export function supportOutageText(kind: "notice" | "over", outage: Pick<SupportOutage, "screenKey" | "screenLabel">, language: SupportBotLanguage | null, wording: SupportWordingOverrides): { key: SupportWordingKey; text: string } {
  const screen = supportOutageScreenName(outage);
  const key: SupportWordingKey = kind === "notice" ? (screen ? "outage_notice" : "outage_notice_general") : screen ? "outage_over" : "outage_over_general";
  const tokens: Readonly<Record<string, string>> = screen ? { screen } : {};
  return { key, text: language ? renderSupportWording(key, language, wording, tokens) : renderSupportWordingBilingual(key, wording, tokens) };
}

// ── What the owner reads (pure) ──

const CAIRO_CLOCK = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hour12: false, minute: "2-digit", timeZone: "Africa/Cairo" });
const clock = (iso: string): string => (Number.isFinite(Date.parse(iso)) ? CAIRO_CLOCK.format(new Date(iso)) : "");
const people = (n: number): string => `${n} ${n === 1 ? "person" : "people"}`;

export function supportOutageButtons(outage: Pick<SupportOutage, "id" | "status">): SupportBotButton[][] {
  if (outage.status === "proposed") {
    return [
      [{ data: encodeSupportOutageTap({ action: "tell", outageId: outage.id }), kind: "tap", label: "Tell them" }],
      [{ data: encodeSupportOutageTap({ action: "skip", outageId: outage.id }), kind: "tap", label: "It is nothing" }],
    ];
  }
  if (outage.status === "announced") return [[{ data: encodeSupportOutageTap({ action: "fixed", outageId: outage.id }), kind: "tap", label: "It is fixed" }]];
  return [];
}

/** The proposal, as he reads it in his own chat and on the bell. It names the screen as the error table does, and nobody. */
export function supportOutageProposalText(outage: Pick<SupportOutage, "errorCount" | "firstSeenAt" | "peopleCount" | "screenLabel">): { message: string; title: string } {
  const since = clock(outage.firstSeenAt);
  return {
    message: [
      `“${outage.screenLabel}” gave an error to ${people(outage.peopleCount)} in the last ${SUPPORT_OUTAGE_WINDOW_MINUTES} minutes (${outage.errorCount} ${outage.errorCount === 1 ? "error" : "errors"}${since ? `, the first at ${since} Cairo time` : ""}).`,
      "Tell them it is not their fault? Only the people who met the error and have a chat with Phoenix Support are written to, and anybody who writes to the bot while it lasts.",
      "Nothing is sent unless you press “Tell them”.",
    ].join("\n\n"),
    title: `Phoenix Support — “${outage.screenLabel}” may be failing for several people`,
  };
}

const STATUS_WORDS: Record<SupportOutageStatus, string> = {
  announced: "the notice was already sent",
  dismissed: "it was set aside as nothing",
  ended: "it has already ended",
  proposed: "it is still waiting for you",
};

// ── The ports ──

export type SupportOutagePorts = {
  claim(claim: SupportOutreachClaim): Promise<string | null>;
  connected(): Promise<SupportConnectedPerson[]>;
  create(input: { errorCount: number; firstSeenAt: string; lastSeenAt: string; peopleCount: number; screenKey: string; screenLabel: string }): Promise<SupportOutage | null>;
  finish(id: string, result: SupportOutreachFinish): Promise<void>;
  get(id: string): Promise<SupportOutage | null>;
  listOpen(): Promise<SupportOutage[]>;
  listRecent(since: Date): Promise<SupportOutage[]>;
  listTold(outageId: string): Promise<SupportOutreach[]>;
  loadErrors(since: Date): Promise<AppErrorEventRow[]>;
  loadPerson(hrId: string): Promise<SupportPerson | null>;
  move(id: string, from: readonly SupportOutageStatus[], move: SupportOutageMove): Promise<SupportOutage | null>;
  noteSighting(outage: SupportOutage, seen: { errorCount: number; lastSeenAt: string; peopleCount: number }): Promise<void>;
  /** Tells the owner about a new proposal. Never throws. */
  propose(outage: SupportOutage, now: Date): Promise<void>;
  refreshTold(outageId: string): Promise<number>;
  send(input: SupportBotSendInput): Promise<SupportBotSendResult>;
  wording(): Promise<SupportWordingOverrides>;
};

// ── The job's pass ──

export type SupportOutageWatchResult = { ended: number; expired: number; failing: number; proposed: number; stillFailing: number };

/**
 * One look at the error table. Runs out what is overdue, notes a screen that is still failing, and
 * proposes a screen that newly is. It never sends anything to an employee.
 */
export async function runSupportOutageWatch(options: { dryRun?: boolean; now: Date }, ports: SupportOutagePorts): Promise<SupportOutageWatchResult> {
  const { now } = options;
  const result: SupportOutageWatchResult = { ended: 0, expired: 0, failing: 0, proposed: 0, stillFailing: 0 };
  const open = await ports.listOpen();
  const stillOpen: SupportOutage[] = [];
  for (const outage of open) {
    const proposalOver = outage.status === "proposed" && now.getTime() - Date.parse(outage.createdAt) >= SUPPORT_OUTAGE_PROPOSAL_HOURS * HOUR_MS;
    const noticeOver = outage.status === "announced" && now.getTime() - Date.parse(outage.announcedAt ?? outage.createdAt) >= SUPPORT_OUTAGE_ANNOUNCED_HOURS * HOUR_MS;
    if (!proposalOver && !noticeOver) {
      stillOpen.push(outage);
      continue;
    }
    if (options.dryRun) continue;
    const moved = await ports.move(outage.id, [outage.status], { endedAt: now.toISOString(), endedBy: proposalOver ? "expired" : "quiet", status: "ended" });
    if (moved && proposalOver) result.expired += 1;
    if (moved && noticeOver) result.ended += 1;
  }

  const failing = supportFailingScreens(await ports.loadErrors(new Date(now.getTime() - SUPPORT_OUTAGE_WINDOW_MINUTES * MINUTE_MS)), now);
  result.failing = failing.length;
  if (failing.length === 0) return result;

  // A screen he set aside, or one that ended, is left alone for a while: the same failure is not put to him again and again.
  const quietFrom = now.getTime() - SUPPORT_OUTAGE_QUIET_HOURS * HOUR_MS;
  const recent = await ports.listRecent(new Date(quietFrom - SUPPORT_OUTAGE_ANNOUNCED_HOURS * HOUR_MS));
  const quiet = new Set(
    recent
      .filter((outage) => (outage.status === "dismissed" || outage.status === "ended") && Date.parse(outage.endedAt ?? outage.decidedAt ?? outage.createdAt) >= quietFrom)
      .map((outage) => outage.screenKey),
  );
  for (const screen of failing) {
    const seen = { errorCount: screen.errorCount, lastSeenAt: screen.lastSeenAt, peopleCount: screen.people.length };
    const current = stillOpen.find((outage) => outage.screenKey === screen.screenKey);
    if (current) {
      result.stillFailing += 1;
      if (!options.dryRun) await ports.noteSighting(current, seen);
      continue;
    }
    if (quiet.has(screen.screenKey)) continue;
    if (options.dryRun) {
      result.proposed += 1;
      continue;
    }
    const created = await ports.create({ ...seen, firstSeenAt: screen.firstSeenAt, screenKey: screen.screenKey, screenLabel: screen.screenLabel });
    // Null: another fire of the job made the proposal a moment ago. It tells him; this one stays silent.
    if (!created) continue;
    result.proposed += 1;
    await ports.propose(created, now);
  }
  return result;
}

// ── Telling people ──

type Told = { failed: number; told: number };

/** One fixed text to one person, claimed first. True when it was sent now; false when they already had it or it failed. */
async function tellOne(
  ports: SupportOutagePorts,
  input: { kind: "outage" | "outage_over"; language: SupportBotLanguage | null; outage: SupportOutage; person: SupportPerson; chatId: string; wording: SupportWordingOverrides },
): Promise<"already" | "failed" | "sent"> {
  const personKey = canonicalHrIdKey(input.person.hrId);
  if (!personKey) return "failed";
  const claimed = await ports.claim({
    chatId: input.chatId,
    dedupeKey: `${input.kind}:${input.outage.id}:${personKey}`,
    detail: input.outage.screenLabel,
    hrId: input.person.hrId,
    kind: input.kind,
    outageId: input.outage.id,
    personName: input.person.fullName,
  });
  if (!claimed) return "already";
  const { text } = supportOutageText(input.kind === "outage" ? "notice" : "over", input.outage, input.language, input.wording);
  let sent: SupportBotSendResult;
  try {
    sent = await ports.send({ chatId: input.chatId, text });
  } catch (error) {
    sent = { error: error instanceof Error ? error.message : "The message could not be sent.", ok: false };
  }
  // Not taken in a way that can clear by itself: kept as it was offered, and the watch sends it again.
  const owed = supportOwnResendPlan(sent, { text }, new Date());
  await ports.finish(claimed, sent.ok ? { ok: true } : { error: sent.error, ok: false, ...(owed ? { owed } : {}) }).catch((error) => {
    logError("A Phoenix Support outage message was sent but its record could not be finished; it stays marked as claimed and is not sent again.", { error: supportLoggable(error), labels: { event: "support_bot_outreach_finish_failed" } });
  });
  return sent.ok ? "sent" : "failed";
}

/** The notice to everybody who met the failure and has a chat with the bot. */
async function tellThoseWhoMetIt(outage: SupportOutage, now: Date, ports: SupportOutagePorts): Promise<Told> {
  const from = new Date(Math.min(Date.parse(outage.firstSeenAt) || now.getTime(), now.getTime()) - SUPPORT_OUTAGE_WINDOW_MINUTES * MINUTE_MS);
  const rows = (await ports.loadErrors(from)).filter((row) => screenKeyOf(row) === outage.screenKey);
  const met = new Set(supportScreensWithErrors(rows, now, (now.getTime() - from.getTime()) / MINUTE_MS + 1).flatMap((screen) => screen.people));
  const connected = (await ports.connected()).filter((person) => met.has(canonicalHrIdKey(person.hrId) ?? ""));
  const wording = await ports.wording();
  const result: Told = { failed: 0, told: 0 };
  for (const chat of connected) {
    try {
      // Asked now, per person: somebody who left this week still holds the chat that was connected.
      const person = await ports.loadPerson(chat.hrId);
      if (!person) continue;
      const outcome = await tellOne(ports, { chatId: chat.chatId, kind: "outage", language: chat.language, outage, person, wording });
      if (outcome === "sent") result.told += 1;
      if (outcome === "failed") result.failed += 1;
    } catch (error) {
      result.failed += 1;
      logError("Phoenix Support could not tell one person about an outage.", { error: supportLoggable(error), labels: { event: "support_bot_outage_tell_failed" } });
    }
  }
  return result;
}

async function tellItWorksAgain(outage: SupportOutage, ports: SupportOutagePorts): Promise<Told> {
  const told = await ports.listTold(outage.id);
  const chats = new Map((await ports.connected()).map((person) => [canonicalHrIdKey(person.hrId) ?? "", person]));
  const wording = await ports.wording();
  const result: Told = { failed: 0, told: 0 };
  for (const earlier of told) {
    try {
      const chat = chats.get(canonicalHrIdKey(earlier.hrId) ?? "");
      const person = chat ? await ports.loadPerson(chat.hrId) : null;
      if (!chat || !person) continue;
      const outcome = await tellOne(ports, { chatId: chat.chatId, kind: "outage_over", language: chat.language, outage, person, wording });
      if (outcome === "sent") result.told += 1;
      if (outcome === "failed") result.failed += 1;
    } catch (error) {
      result.failed += 1;
      logError("Phoenix Support could not tell one person that a screen works again.", { error: supportLoggable(error), labels: { event: "support_bot_outage_over_failed" } });
    }
  }
  return result;
}

const failedNote = (failed: number): string => (failed > 0 ? ` ${people(failed)} could not be reached.` : "");

export type SupportOutagePress = { buttons: SupportBotButton[][]; outage: SupportOutage | null; text: string };

/**
 * One of the owner's three buttons, from his Telegram or from the screen — the same function for both, so
 * the two can never disagree. It answers the sentence he reads. The CALLER has already checked that this
 * is the Super Admin (console.ts by the account's role, the route by `supportDeskForbidden`).
 */
export async function pressSupportOutageButton(input: { action: SupportOutageAction; actorHrId: string | null; now?: Date; outageId: string }, ports: SupportOutagePorts = liveSupportOutagePorts()): Promise<SupportOutagePress> {
  const now = input.now ?? new Date();
  const decided = { decidedAt: now.toISOString(), decidedByHrId: input.actorHrId };
  const already = async (): Promise<SupportOutagePress> => {
    const outage = await ports.get(input.outageId);
    if (!outage) return { buttons: [], outage: null, text: "That notice could not be found." };
    return { buttons: supportOutageButtons(outage), outage, text: `Nothing was done: for “${outage.screenLabel}”, ${STATUS_WORDS[outage.status]}.` };
  };

  if (input.action === "tell") {
    // 🔒 Moved FIRST, by the database: of two taps only one sends.
    const outage = await ports.move(input.outageId, ["proposed"], { ...decided, announcedAt: now.toISOString(), status: "announced" });
    if (!outage) return already();
    const told = await tellThoseWhoMetIt(outage, now, ports);
    await ports.refreshTold(outage.id).catch(() => undefined);
    const reached = told.told === 0 ? "None of the people who met the error has a chat with Phoenix Support, so nobody was written to yet." : `${people(told.told)} ${told.told === 1 ? "was" : "were"} told.`;
    return {
      buttons: supportOutageButtons(outage),
      outage,
      text: `The notice for “${outage.screenLabel}” is on. ${reached}${failedNote(told.failed)} Anybody who writes to the bot while it lasts is told once. Press “It is fixed” when it works again; it ends by itself after ${SUPPORT_OUTAGE_ANNOUNCED_HOURS} hours.`,
    };
  }
  if (input.action === "skip") {
    const outage = await ports.move(input.outageId, ["proposed"], { ...decided, endedAt: now.toISOString(), status: "dismissed" });
    if (!outage) return already();
    return { buttons: [], outage, text: `Nothing was sent. “${outage.screenLabel}” will not be raised again for ${SUPPORT_OUTAGE_QUIET_HOURS} hours.` };
  }
  const outage = await ports.move(input.outageId, ["announced"], { endedAt: now.toISOString(), endedBy: "owner", status: "ended" });
  if (!outage) return already();
  const told = await tellItWorksAgain(outage, ports);
  return { buttons: [], outage, text: `“${outage.screenLabel}” is marked as fixed. ${told.told === 0 ? "Nobody had been told, so nobody was written to." : `${people(told.told)} ${told.told === 1 ? "was" : "were"} told it works again.`}${failedNote(told.failed)}` };
}

// ── Somebody who writes in while a notice is on ──

const ANNOUNCED_CACHE_MS = 30_000;
let announcedCache: { at: number; outages: SupportOutage[] } | null = null;

export function invalidateSupportOutageCache(): void {
  announcedCache = null;
}

async function announcedNow(ports: SupportOutagePorts): Promise<SupportOutage[]> {
  if (announcedCache && Date.now() - announcedCache.at < ANNOUNCED_CACHE_MS) return announcedCache.outages;
  const outages = (await ports.listOpen()).filter((outage) => outage.status === "announced");
  announcedCache = { at: Date.now(), outages };
  return outages;
}

/**
 * Tells a person who has just written to the bot about every notice that is on, once each. NEVER THROWS
 * and never holds their own answer back: the desk calls it and then answers them as it always does.
 */
export async function tellSupportWriterOfOutages(input: { chatId: string; language: SupportBotLanguage | null; person: SupportPerson }, ports: SupportOutagePorts = liveSupportOutagePorts()): Promise<number> {
  let told = 0;
  try {
    const outages = await announcedNow(ports);
    if (outages.length === 0) return 0;
    const wording = await ports.wording();
    for (const outage of outages) {
      if ((await tellOne(ports, { chatId: input.chatId, kind: "outage", language: input.language, outage, person: input.person, wording })) === "sent") {
        told += 1;
        await ports.refreshTold(outage.id).catch(() => undefined);
      }
    }
  } catch (error) {
    logError("Phoenix Support could not tell a person who wrote in about an outage; they are answered as usual.", { error: supportLoggable(error), labels: { event: "support_bot_outage_writer_failed" } });
  }
  return told;
}

// ── On the real services ──

const ERROR_COLUMNS = "id,created_at,source,hr_id,login_id,role,module_key,module_label,route,message,stack,environment";
const ERROR_ROWS_MAX = 2000;

/** The error table since a moment, for people only. Read-only. A storm past the ceiling is still a storm: the newest rows are enough to see it. */
async function loadErrorRows(since: Date): Promise<AppErrorEventRow[]> {
  const { data, error } = await getSupabaseAdmin().from("app_error_events").select(ERROR_COLUMNS).gte("created_at", since.toISOString()).not("hr_id", "is", null).order("created_at", { ascending: false }).limit(ERROR_ROWS_MAX);
  if (error) throw error;
  return (data ?? []) as AppErrorEventRow[];
}

/**
 * The proposal to the owner: his own chat with the bot, with the two buttons; the bell and the phone beside
 * it; the notification bot only for a Super Admin with no such chat; at night the bell alone. NEVER EMAIL.
 * The same channel rule as a hand-over (`supportAlertChannels`). Never throws.
 */
async function proposeToOwner(outage: SupportOutage, now: Date): Promise<void> {
  try {
    const desk = await loadSupportOwnerDesk({ fresh: true });
    const night = supportIsNight(desk, cairoHourMinute(now).hour);
    // The Super Admin alone: the stand-in does employees' chats and nothing else.
    const recipients = await loadSupportAlertRecipients({ ...desk, away: false, standInHrId: null });
    const { message, title } = supportOutageProposalText(outage);
    const screen = supportBotPhoenixUrl(SUPPORT_BOT_ADMIN_PATH);
    for (const recipientHrId of recipients) {
      try {
        const chatId = night ? null : await findSupportChatOfPerson(recipientHrId);
        // "Ask Claude to look into it" only when the task is set up; the Super Admin is the only recipient here.
        const claude: SupportBotButton[][] = claudeCodeRoutineConfig() ? [[{ data: encodeSupportClaudeTap({ id: outage.id, source: "outage" }), kind: "tap", label: "Ask Claude to look into it" }]] : [];
        const buttons: SupportBotButton[][] = [...supportOutageButtons(outage), ...claude, ...(screen ? [[{ kind: "link" as const, label: "Open Phoenix Support", url: screen }]] : [])];
        const sent = chatId ? await sendSupportBotMessage({ buttons, chatId, text: `${title}\n\n${message}` }) : null;
        await createSystemNotification({
          actionUrl: SUPPORT_BOT_ADMIN_PATH,
          category: "general",
          channels: supportAlertChannels({ inOwnChat: sent?.ok === true, night }),
          eventType: SUPPORT_BOT_OUTAGE_EVENT,
          message,
          metadata: { idempotencyKey: `support_bot:outage:${outage.id}:${recipientHrId}` },
          module: SUPPORT_BOT_NOTIFICATION_MODULE,
          priority: "high",
          recipientHrId,
          title,
        });
      } catch (error) {
        logError("A Phoenix Support outage proposal could not reach one recipient.", { error: supportLoggable(error), labels: { event: "support_bot_outage_propose_failed" } });
      }
    }
  } catch (error) {
    logError("A Phoenix Support outage proposal could not be sent; it is still on the Phoenix Support screen.", { error: supportLoggable(error), labels: { event: "support_bot_outage_propose_failed" } });
  }
}

export function liveSupportOutagePorts(): SupportOutagePorts {
  return {
    claim: claimSupportOutreach,
    connected: listSupportConnectedPeople,
    create: createSupportOutage,
    finish: finishSupportOutreach,
    get: getSupportOutage,
    listOpen: listOpenSupportOutages,
    listRecent: (since) => listRecentSupportOutages(since, 200),
    listTold: listSupportOutageTold,
    loadErrors: loadErrorRows,
    loadPerson: loadSupportPerson,
    move: async (id, from, move) => {
      const moved = await moveSupportOutage(id, from, move);
      // Whatever moved, the half-minute copy of "what is announced" is stale now.
      if (moved) invalidateSupportOutageCache();
      return moved;
    },
    noteSighting: noteSupportOutageSighting,
    propose: proposeToOwner,
    refreshTold: refreshSupportOutageToldCount,
    send: (input) => sendSupportBotMessage(input),
    wording: loadSupportWordingOverrides,
  };
}
