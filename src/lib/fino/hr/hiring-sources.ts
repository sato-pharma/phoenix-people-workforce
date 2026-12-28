/**
 * Where the HR seats' answers about hiring come from: each page's own gate and its own loader. Server only.
 *
 * An offer, an application and a candidate's record carry money, phone numbers and private answers. None of it is
 * handed on from here. A pressed candidate is read back through the Recruitment page's own reader as this person, so the
 * Talent Acquisition fence (no HR applicant is ever shown to that seat) holds for a code typed by hand too.
 */
import { canAccess, canOpenPersonalCandidateInbox, isHrAuthorityRole, type AccessContext } from "@/lib/auth/permissions";
import { currentCairoMinutesOfDay } from "@/lib/i18n/format";
import type { MrRow } from "@/lib/recruitment/mr-hiring/rows";
import type { WorkspaceFilters } from "@/lib/recruitment/workspace/filters";
import type { WorkspaceTabKey } from "@/lib/recruitment/workspace/role-tabs";
import type { WorkspaceRow } from "@/lib/recruitment/workspace/types";

import { t } from "../answers.ts";
import type { Drill } from "../marketing/press.ts";
import { cairoDay, inPortal, loadPeople, offersFor, unreadable, type Ask, type People, type Source } from "../people.ts";
import type { FinoQuestionId } from "../questions.ts";
import type { FinoText } from "../types.ts";
import { jobText, shiftDay } from "../words.ts";

import {
  botJobAnswer,
  type BotJob,
  botQuestionsAnswer,
  contactGapsAnswer,
  familyText,
  findCvAnswer,
  type HireChannel,
  hiredFromAnswer,
  hireSourcesAnswer,
  hiringCandidateAnswer,
  holdsPrivate,
  type IntakeChannel,
  intakeAnswer,
  intakeChannelAnswer,
  interviewResultsAnswer,
  jobCandidatesAnswer,
  jobVacanciesAnswer,
  joinersAnswer,
  newCvsAnswer,
  pipelineAnswer,
  type PostedJob,
  postsAnswer,
  repBoardAnswer,
  repJourneyAnswer,
  type RepOnBoard,
  returnedAnswer,
  sayableAnswers,
  sentMessagesAnswer,
  sentToMeAnswer,
  sheetLinksAnswer,
  sourceText,
  stuckAnswer,
  type StuckRow,
  templatesAnswer,
  waitingChatsAnswer,
  whatsappApplicantAnswer,
  whatsappApplicantsAnswer,
  type WhatsAppPerson,
} from "./hiring-answers.ts";
import type { HiringQuestionId } from "./hiring-questions.ts";

const names = (name: string): FinoText => t(name, name);
const minuteOf = (moment: string) => currentCairoMinutesOfDay(new Date(moment));
/** The name somebody gave himself on WhatsApp, when it is one. */
const typedName = (typed: string | null | undefined) => (typed && /\p{L}/u.test(typed) && !holdsPrivate(typed) ? typed.trim() : null);
const newestFirst = <Row,>(rows: Row[], of: (row: Row) => string) => [...rows].sort((a, b) => of(b).localeCompare(of(a)));
/** A person by HR ID, or nobody at all when neither the directory nor the page has a name. */
const nameIn = (people: People, hrId: string | null | undefined, name?: string | null): FinoText | null => {
  const found = people.who(hrId, { name }).name;
  return found.en === "—" ? null : found;
};

// ── the Recruitment page: its rows, its counts, and one candidate of it ─────────────────────────

const workspace = async (ask: Ask) => {
  const [filters, tabs, rows] = await Promise.all([import("@/lib/recruitment/workspace/filters"), import("@/lib/recruitment/workspace/role-tabs"), import("@/lib/recruitment/workspace/rows-db")]);
  const viewer = tabs.workspaceViewer(ask.access);
  const clean = (narrow: Partial<WorkspaceFilters>): WorkspaceFilters => ({ ...filters.emptyWorkspaceFilters(), ...narrow });
  return { clean, rows, tabs: tabs.allowedTabsForViewer(viewer) as WorkspaceTabKey[], viewer };
};
type Workspace = Awaited<ReturnType<typeof workspace>>;

const mayWorkspace = async (access: AccessContext) => !inPortal(access) && (await import("@/lib/recruitment/workspace/role-tabs")).workspaceViewer(access).canRead;

/** How many pages of the workspace are read at once. */
const AT_ONCE = 3;

/** Every row of one tab, or only the newest `most`. */
async function rowsOfTab(page: Workspace, tab: WorkspaceTabKey, narrow: Partial<WorkspaceFilters>, most = Number.POSITIVE_INFINITY): Promise<WorkspaceRow[]> {
  const rows: WorkspaceRow[] = [];
  let after: Awaited<ReturnType<Workspace["rows"]["loadWorkspacePage"]>>["nextCursor"] = null;
  do {
    const read = await page.rows.loadWorkspacePage(page.clean({ ...narrow, tab }), page.viewer, { after, limit: Math.min(200, most) });
    rows.push(...read.rows);
    after = read.nextCursor;
  } while (after && rows.length < most);
  return rows;
}

/** The same filter over every tab this person sees. Somebody filed under two jobs is one row. */
async function rowsEverywhere(page: Workspace, narrow: Partial<WorkspaceFilters>, most?: number): Promise<WorkspaceRow[]> {
  const { byTab } = await page.rows.loadWorkspaceCounts(page.clean(narrow), page.viewer);
  const held = page.tabs.filter((tab) => (byTab[tab] ?? 0) > 0);
  const found = new Map<string, WorkspaceRow>();
  for (let start = 0; start < held.length; start += AT_ONCE) {
    const read = await Promise.all(held.slice(start, start + AT_ONCE).map((tab) => rowsOfTab(page, tab, narrow, most)));
    for (const row of read.flat()) found.set(row.id, row);
  }
  return [...found.values()];
}

const jobsOf = (row: WorkspaceRow) => [...new Set(row.placements.map((placement) => placement.tab as string))];
const stuckRow = (people: People) => (row: WorkspaceRow): StuckRow[] =>
  row.overdue ? [{ days: row.overdue.days, id: row.id, jobs: jobsOf(row), kind: row.overdue.kind, name: row.name, with: row.latestSend ? nameIn(people, row.latestSend.managerHrId, row.latestSend.managerName) : null }] : [];

/** The summary behind a pressed candidate, on whichever page the name stood. */
const candidateCard = (next: FinoQuestionId[]): Drill => async (ask, code) => {
  const [{ isUuid }, page] = await Promise.all([import("@/lib/http/uuid"), workspace(ask)]);
  if (!isUuid(code)) return null;
  const [read, people] = await Promise.all([page.rows.loadWorkspacePage(page.clean({}), page.viewer, { ids: [code] }), loadPeople(ask.access)]);
  const row = read.rows.find((entry) => entry.id === code);
  if (!row) return null;
  const place = row.placements[0];
  const sentTo = row.latestSend ? nameIn(people, row.latestSend.managerHrId, row.latestSend.managerName) : null;
  return hiringCandidateAnswer({
    candidate: {
      answers: sayableAnswers(row.answers),
      area: place?.areaName ?? place?.regionName ?? null,
      came: cairoDay(row.receivedAt),
      duplicate: row.duplicate !== null,
      hasCv: row.hasCvFile,
      interview: row.interview ? { at: cairoDay(row.interview.startsAt), outcome: row.interview.outcome } : null,
      jobs: jobsOf(row),
      missing: row.completeness?.missingKeys.length ?? null,
      name: row.name,
      returnedBy: row.returned?.byName ? people.named(row.returned.byName) : null,
      sent: row.latestSend && sentTo ? { at: cairoDay(row.latestSend.sentAt), to: sentTo } : null,
      source: row.source,
      status: row.status,
      statusSince: row.statusChangedAt ? cairoDay(row.statusChangedAt) : null,
      stuckDays: row.overdue?.days ?? null,
    },
    href: `${ask.page("gpipe")}?candidate=${encodeURIComponent(row.id)}`,
    next,
    today: ask.today,
  });
};

async function pipeline(ask: Ask) {
  const page = await workspace(ask);
  const [counts, stuck] = await Promise.all([
    Promise.all(page.tabs.map(async (tab) => ({ counts: await page.rows.loadWorkspaceCounts(page.clean({ tab }), page.viewer), tab }))),
    page.rows.loadWorkspaceCounts(page.clean({ overdue: true }), page.viewer),
  ]);
  return pipelineAnswer({
    href: ask.page("gpipe"),
    jobs: counts.map(({ counts: { byStatus, total }, tab }) => ({ all: total, manager: byStatus.sent_to_manager ?? 0, stuck: stuck.byTab[tab] ?? 0, tab, undecided: byStatus.new ?? 0 })),
  });
}

const pipelinePress: Drill = async (ask, code) => {
  if (code.startsWith("c:")) return candidateCard(["gpipe", "gstuck", "gmr"])(ask, code.slice(2));
  const page = await workspace(ask);
  const tab = page.tabs.find((entry) => `t:${entry}` === code);
  if (!tab) return null;
  const [undecided, late, people] = await Promise.all([rowsOfTab(page, tab, { statuses: ["new"] }), rowsOfTab(page, tab, { overdue: true }), loadPeople(ask.access)]);
  return jobCandidatesAnswer({
    href: `${ask.page("gpipe")}?tab=${encodeURIComponent(tab)}`,
    stuck: late.flatMap(stuckRow(people)),
    tab,
    today: ask.today,
    undecided: undecided.map((row) => ({ came: cairoDay(row.receivedAt), id: row.id, name: row.name })),
  });
};

// ── the CVs sent to this person ─────────────────────────────────────────────────────────────────

async function sentToMe(ask: Ask) {
  const [{ listCandidatesSentToManager }, { listApplications }, { listCandidateViews }, { fenceRowsByCandidate }, { isAwaitingManagerAnswer }] = await Promise.all([
    import("@/lib/recruitment/candidates"),
    import("@/lib/recruitment/applications"),
    import("@/lib/recruitment/candidate-views"),
    import("@/lib/recruitment/workspace/fence"),
    import("@/lib/recruitment/my-candidates-find"),
  ]);
  const [everySent, everyApplication, views] = await Promise.all([listCandidatesSentToManager(ask.hrId), listApplications(ask.access), listCandidateViews(ask.hrId)]);
  const [sent, applications] = await Promise.all([fenceRowsByCandidate(ask.access, everySent, (row) => row.id), fenceRowsByCandidate(ask.access, everyApplication, (row) => row.candidateId)]);
  const ids = new Set(sent.map((row) => row.id));
  return sentToMeAnswer({
    href: ask.page("gmine"),
    rows: [
      ...sent.map((row) => ({
        area: row.sentFor?.areaName ?? row.preferredAreaName ?? null,
        id: row.id,
        job: row.sentFor?.jobTitle ?? row.appliedForJobTitle ?? null,
        name: row.fullName,
        opened: Boolean(views[row.id]),
        sent: row.managerNotified?.sentAt ? cairoDay(row.managerNotified.sentAt) : null,
        waits: isAwaitingManagerAnswer(row.status),
      })),
      ...applications.flatMap((row) => {
        if (!row.candidate || !row.requisition || ids.has(row.candidate.id)) return [];
        return [{ area: null, id: row.candidate.id, job: row.requisition.jobTitle, name: row.candidate.fullName, opened: Boolean(views[row.candidate.id]), sent: null, waits: row.stage === "hiring_manager_interview" && isAwaitingManagerAnswer(row.candidate.status) }];
      }),
    ],
    today: ask.today,
  });
}

// ── Medical Rep Hiring ──────────────────────────────────────────────────────────────────────────

async function repBoard(ask: Ask) {
  const [{ loadMrBoardRecords, mrRowsFor }, { fenceRowsByCandidate }, people] = await Promise.all([import("@/lib/recruitment/mr-hiring/server"), import("@/lib/recruitment/workspace/fence"), loadPeople(ask.access)]);
  const records = await fenceRowsByCandidate(ask.access, await loadMrBoardRecords(ask.access), (record) => record.facts.candidateId);
  return { people, rows: mrRowsFor(ask.access, records) };
}

function onBoard(people: People, row: MrRow): RepOnBoard {
  const base = { area: row.area, came: cairoDay(row.receivedAt), id: row.candidateId, name: row.name };
  const { stage } = row;
  if (!stage.open) return { ...base, closed: stage.closed, stage: null };
  const waits = stage.waitingFor.kind === "interviewer" ? nameIn(people, stage.waitingFor.hrId, stage.waitingFor.name) : null;
  return {
    ...base,
    closed: null,
    stage: {
      at: stage.booking ? cairoDay(stage.booking.startsAt) : null,
      minute: stage.booking ? minuteOf(stage.booking.startsAt) : 0,
      missed: stage.didNotAttend,
      state: stage.state,
      step: stage.step === "final" && stage.jointFinal ? "joint_final" : stage.step,
      who: waits,
    },
  };
}

const repPress: Drill = async (ask, code) => {
  const { people, rows } = await repBoard(ask);
  const row = rows.find((entry) => entry.candidateId === code);
  if (!row) return null;
  const { MR_LINE_LABELS } = await import("@/lib/recruitment/mr-hiring/vocabulary");
  return repJourneyAnswer({
    href: `${ask.page("gmr")}?candidate=${encodeURIComponent(code)}`,
    line: row.line ? MR_LINE_LABELS[row.line] : null,
    row: onBoard(people, row),
    steps: row.stage.checklist
      .filter((item) => item.status !== "skipped")
      .map((item) => {
        const at = item.booking?.startsAt ?? item.result?.createdAt ?? null;
        return {
          at: at ? cairoDay(at) : null,
          by: item.result ? nameIn(people, item.result.byHrId, item.result.byName) : item.booking ? nameIn(people, item.booking.interviewerHrId, item.booking.interviewerName) : null,
          result: item.result?.result ?? null,
          state: item.status,
          step: item.step === "final" && row.stage.jointFinal ? "joint_final" : item.step,
        };
      }),
    today: ask.today,
  });
};

// ── interviews and offers ───────────────────────────────────────────────────────────────────────

async function interviewResults(ask: Ask) {
  const [calendar, { fenceInterviewBookings }, people] = await Promise.all([import("@/lib/recruitment/interview-calendar"), import("@/lib/recruitment/workspace/fence"), loadPeople(ask.access)]);
  const caller = await calendar.interviewCalendarCaller(ask.access);
  // This week and the one before it, as the calendar draws them.
  const weeks = await Promise.all([shiftDay(ask.today, -7), ask.today].map((week) => calendar.listInterviewCalendarWeek(caller, week)));
  const held = (await fenceInterviewBookings(ask.access, weeks.flatMap((week) => week.bookings))).filter((row) => row.ended || row.outcome !== null);
  return interviewResultsAnswer({
    from: weeks[0].weekStart,
    href: ask.page("gres"),
    rows: held.map((row) => ({ at: row.dateKey, candidate: row.candidateName, outcome: row.outcome, who: nameIn(people, row.interviewerHrId, row.interviewerName) })),
    today: ask.today,
  });
}

/** Somebody whose first day passed stays on the list this long while there is still no employee record. */
const LATE_DAYS = 30;

async function joiners(ask: Ask) {
  const [{ isIsoDate, parseLetterDate }, offers] = await Promise.all([import("@/lib/offers/dates"), offersFor(ask.access)]);
  const accepted = offers.filter((offer) => offer.status === "accepted").map((offer) => ({ offer, start: isIsoDate(offer.startDate) ? offer.startDate : parseLetterDate(offer.startDate) }));
  return joinersAnswer({
    href: ask.page("gjoin"),
    people: accepted.flatMap(({ offer, start }) => {
      const recorded = Boolean(offer.employeeHrId);
      if (!start || (start < ask.today && (recorded || start < shiftDay(ask.today, -LATE_DAYS)))) return [];
      return [{ job: jobText(offer.title), name: offer.candidateName, papersUntil: offer.joiningDocumentsDueOn ?? null, recorded, start }];
    }),
    today: ask.today,
    unread: accepted.filter(({ offer, start }) => !start && !offer.employeeHrId).length,
  });
}

// ── where the hired come from ───────────────────────────────────────────────────────────────────

/** The sources the Recruitment page can list by name. */
const NAMED_SOURCES = ["email", "facebook", "interview_calendar", "website", "whatsapp"] as const;

async function hireSources(ask: Ask) {
  const [{ loadHiringAnalytics }, { channelGroupForCoarseSource }] = await Promise.all([import("@/lib/recruitment/hiring-analytics"), import("@/lib/recruitment/source-of-hire")]);
  const report = await loadHiringAnalytics(ask.access);
  const step = (label: string) => report.funnel.find((row) => row.label === label)?.count ?? null;
  const funnel = { hired: step("Hired"), interviewed: step("Interviewed"), offers: step("Offers"), total: step("Candidates") };
  // The page adds up the offers without asking whether they were read, so none at all beside people hired is a failed read.
  if (funnel.hired === null || funnel.interviewed === null || funnel.offers === null || funnel.total === null || (funnel.hired > 0 && funnel.offers === 0)) throw new Error("The hiring steps could not be read.");
  const hires = new Map(report.sourceOfHire.channels.map((row) => [row.channel, row.hires]));
  const channels: HireChannel[] = report.channels.map((row) => {
    const label = channelGroupForCoarseSource(row.channel);
    const count = hires.get(label) ?? 0;
    hires.delete(label);
    const named = NAMED_SOURCES.find((source) => source === row.channel);
    return { code: named && count ? named : null, cvs: row.candidates, decided: row.decidedByAPerson, hires: count, medianHours: row.medianHoursToFirstDecision, name: sourceText(row.channel) };
  });
  // An advert somebody tagged by hand may stand under a source no CV carries.
  for (const [label, count] of hires) channels.push({ code: null, cvs: null, decided: null, hires: count, medianHours: null, name: sourceText(label) });
  return { channels, funnel: { hired: funnel.hired, interviewed: funnel.interviewed, offers: funnel.offers, total: funnel.total }, tagged: report.sourceOfHire.attributedToAdvert };
}

const hirePress: Drill = async (ask, code) => {
  const source = NAMED_SOURCES.find((entry) => entry === code);
  const channel = source ? (await hireSources(ask)).channels.find((row) => row.code === source) : undefined;
  if (!source || !channel) return null;
  const people = await rowsEverywhere(await workspace(ask), { archived: "include", sources: [source], statuses: ["hired"] });
  return hiredFromAnswer({ channel, href: ask.page("ghire"), people: people.map((row) => ({ id: row.id, jobs: jobsOf(row), name: row.name, since: row.statusChangedAt ? cairoDay(row.statusChangedAt) : null })), today: ask.today });
};

// ── the CVs ─────────────────────────────────────────────────────────────────────────────────────

const FIND_DAYS = 7;
const FIND_NEWEST = 10;

/** CV Lookup shows nobody until somebody searches, and each search there is written in the audit log: so none is made here. */
async function findCv(ask: Ask) {
  const page = await workspace(ask);
  const narrow: Partial<WorkspaceFilters> = { archived: "include", datePick: "last_7" };
  const [newest, counts] = await Promise.all([rowsEverywhere(page, narrow, FIND_NEWEST), page.rows.loadWorkspaceCounts(page.clean(narrow), page.viewer)]);
  const filed = Object.values(counts.byTab).reduce((total, count) => total + (count ?? 0), 0);
  const twice = newest.reduce((total, row) => total + Math.max(0, jobsOf(row).length - 1), 0);
  return findCvAnswer({
    days: FIND_DAYS,
    href: ask.page("glook"),
    newest: newestFirst(newest, (row) => row.receivedAt).slice(0, FIND_NEWEST).map((row) => ({ came: cairoDay(row.receivedAt), id: row.id, jobs: jobsOf(row), name: row.name, status: row.status })),
    today: ask.today,
    total: Math.max(0, filed - twice),
  });
}

async function newCvs(ask: Ask) {
  const [{ listCandidates }, { cvLibraryRowsFromCandidates }, { fenceRowsByCandidate }] = await Promise.all([import("@/lib/recruitment/candidates"), import("@/lib/cv/cv-library"), import("@/lib/recruitment/workspace/fence")]);
  const rows = cvLibraryRowsFromCandidates(await fenceRowsByCandidate(ask.access, await listCandidates({ withRepeatingCvBlocks: false }), (row) => row.id));
  const from = shiftDay(ask.today, 1 - FIND_DAYS);
  return newCvsAnswer({
    all: rows.length,
    from,
    href: ask.page("gcv"),
    rows: newestFirst(rows.filter((row) => row.receivedOn >= from), (row) => row.receivedOn).map((row) => ({
      came: row.receivedOn,
      id: row.id,
      job: row.appliedForJobTitle || null,
      name: row.name,
      now: [row.currentJobTitle, row.currentEmployer].filter(Boolean).join(", ") || null,
      region: row.preferredArea || row.regionLabel || null,
    })),
    today: ask.today,
  });
}

async function returnedQueue(ask: Ask) {
  const [{ listReturnedCvQueue }, { fenceReturnedCvQueue }] = await Promise.all([import("@/lib/recruitment/district-returns"), import("@/lib/recruitment/workspace/fence")]);
  const groups = await fenceReturnedCvQueue(ask.access, await listReturnedCvQueue());
  const rows = groups.flatMap((group) => group.reasons.flatMap((reason) => reason.items.map((item) => ({ group, item, reason: reason.reasonCode }))));
  // The page goes on without the names when it could not read them. A queue where nobody has one is that.
  if (rows.length && rows.every(({ item }) => !item.candidateName)) throw new Error("The names on the returned CVs could not be read.");
  return rows;
}

const returned: Source["answer"] = async (ask) => {
  const [rows, people] = await Promise.all([returnedQueue(ask), loadPeople(ask.access)]);
  return returnedAnswer({
    href: ask.page("gret"),
    rows: rows.map(({ group, item, reason }) => ({ area: item.areaName, by: nameIn(people, group.managerHrId, group.managerName) ?? t("A manager who left", "مدير مشي"), id: item.candidateId, name: item.candidateName, on: cairoDay(item.returnedAt), reason })),
    today: ask.today,
  });
};

async function contactGaps(ask: Ask) {
  const [{ listContactReviewQueue }, { fenceRowsByCandidate }] = await Promise.all([import("@/lib/recruitment/contact-review-service"), import("@/lib/recruitment/workspace/fence")]);
  const rows = await fenceRowsByCandidate(ask.access, await listContactReviewQueue(), (row) => row.candidateId);
  return contactGapsAnswer({
    href: ask.page("gcon"),
    rows: rows.map((row) => {
      const [phone, email] = [Boolean(row.currentPhone?.trim()), Boolean(row.currentEmail?.trim())];
      const found = [row.proposal.phone, row.proposal.email].filter((field) => field !== null);
      return { came: row.createdAt ? cairoDay(row.createdAt) : null, id: row.candidateId, missing: phone ? "email" : email ? "phone" : "both", name: row.name, sure: found.every((field) => field.confidence === "high") };
    }),
    today: ask.today,
  });
}

// ── how CVs arrive ──────────────────────────────────────────────────────────────────────────────

const INTAKE_DAYS = 30;

async function intake() {
  const [{ getInboundIntakeAnalytics, listHeldBackIntakeAttachments }, { listDeadLetteredInbound }, { loadFacebookLeadsView }, { intakeChannelKey }] = await Promise.all([
    import("@/lib/recruitment/inbound/intake-analytics"),
    import("@/lib/recruitment/inbound/intake-queue"),
    import("@/lib/recruitment/inbound/facebook-lead-catch-up"),
    import("@/lib/recruitment/inbound/intake-channel-names"),
  ]);
  // The count inside the analytics turns a failed read into a zero; the list beside it throws, so the stuck ones are counted there.
  const [analytics, dead, held, facebook] = await Promise.all([
    getInboundIntakeAnalytics(INTAKE_DAYS),
    listDeadLetteredInbound(50),
    listHeldBackIntakeAttachments(INTAKE_DAYS),
    loadFacebookLeadsView().catch((error: unknown) => {
      unreadable("the Facebook applicants on Inbound Intake Health", error);
      return null;
    }),
  ]);
  const files = [
    ...dead.map((row) => ({ at: String(row.created_at ?? ""), channel: intakeChannelKey(row.channel) as string, inbox: null, stopped: true })),
    ...held.map((row) => ({ at: row.createdAt ?? "", channel: intakeChannelKey(row.channel) as string, inbox: row.channel === "email" ? row.mailboxLabel : null, stopped: false })),
  ].filter((row) => row.at);
  const channels: IntakeChannel[] = [...new Set([...analytics.byChannel.map((row) => row.channel), ...files.map((row) => row.channel)])].map((channel) => {
    const row = analytics.byChannel.find((entry) => entry.channel === channel);
    const own = files.filter((file) => file.channel === channel);
    return { candidates: row?.candidates ?? 0, channel, stopped: own.filter((file) => file.stopped).length, total: row?.total ?? 0, withoutFile: row?.ignoredNoAttachment ?? 0 };
  });
  return { analytics, channels, facebook, files };
}

const intakeHealth: Source["answer"] = async (ask) => {
  const { analytics, channels, facebook } = await intake();
  return intakeAnswer({
    channels,
    days: INTAKE_DAYS,
    errors: analytics.errors,
    facebook: facebook === null ? "unread" : !facebook.connected ? "not_connected" : facebook.status?.error ? "trouble" : "ok",
    href: ask.page("gin"),
    notRead: analytics.ignoredUnsupported,
  });
};

const intakePress: Drill = async (ask, code) => {
  const { channels, files } = await intake();
  const channel = channels.find((row) => row.channel === code);
  if (!channel) return null;
  return intakeChannelAnswer({ channel, files: files.filter((file) => file.channel === code).map((file) => ({ inbox: file.inbox, minute: minuteOf(file.at), on: cairoDay(file.at), stopped: file.stopped })), href: ask.page("gin"), today: ask.today });
};

async function sheetLinks(ask: Ask) {
  const [{ listCvLifecycleShareLinks }, people] = await Promise.all([import("@/lib/recruitment/cv-lifecycle-share-links"), loadPeople(ask.access)]);
  const links = await listCvLifecycleShareLinks(ask.access);
  const now = Date.now();
  return sheetLinksAnswer({
    dead: links.filter((link) => link.revokedAt).length,
    href: ask.page("glink"),
    links: links
      .filter((link) => !link.revokedAt)
      .map((link) => ({ by: people.who(link.createdByHrId).name, expired: Date.parse(link.expiresAt) <= now, expires: cairoDay(link.expiresAt), readMinute: link.lastAccessedAt ? minuteOf(link.lastAccessedAt) : 0, readOn: link.lastAccessedAt ? cairoDay(link.lastAccessedAt) : null, reads: link.accessCount })),
    today: ask.today,
  });
}

// ── WhatsApp ────────────────────────────────────────────────────────────────────────────────────

async function whatsappPeople(ask: Ask): Promise<WhatsAppPerson[]> {
  const { loadWhatsAppApplicantsView } = await import("@/lib/recruitment/whatsapp-applicants-loader");
  return (await loadWhatsAppApplicantsView({ access: ask.access })).rows.map((row) => ({
    answers: sayableAnswers(row.answers.map((answer) => ({ key: answer.key, value: answer.answer }))),
    came: cairoDay(row.appliedAt),
    finished: row.finished,
    id: row.key,
    job: row.typedTitle && !holdsPrivate(row.typedTitle) ? names(row.typedTitle) : familyText(row.titleValue),
    name: row.name,
    region: row.region?.label ?? null,
    status: row.status,
    waitingOn: row.waitingOn?.split("\n")[0].trim() || null,
  }));
}

const whatsappPress: Drill = async (ask, code) => {
  const row = (await whatsappPeople(ask)).find((entry) => entry.id === code);
  return row ? whatsappApplicantAnswer({ href: ask.page("gwa"), row, today: ask.today }) : null;
};

/** The list only: opening a chat is what marks it read, and nothing here opens one. */
async function waitingChats(ask: Ask) {
  const [{ listInboxConversations }, people] = await Promise.all([import("@/lib/whatsapp-inbox/store"), loadPeople(ask.access)]);
  const read = (limit?: number) => listInboxConversations({ access: ask.access, limit, readState: "waiting" });
  const page = await read();
  // The list has no ceiling: it returns as many as it is asked for, so the rest is asked for by its own count.
  const { conversations, totalCount } = page.conversations.length < page.totalCount ? await read(page.totalCount) : page;
  if (conversations.length < totalCount) throw new Error("The list of waiting chats came back short.");
  return waitingChatsAnswer({
    chats: conversations.flatMap((chat) => {
      const since = chat.waitingSince ?? chat.lastInboundAt;
      if (!since) return [];
      const position = chat.positions[0];
      const saved = chat.candidate?.name ?? typedName(chat.contactName);
      const job = position ? familyText(position.family) : null;
      const place = position?.areaName ?? position?.regionLabel ?? null;
      return [{ candidateId: chat.candidate?.id ?? null, job: job && place ? t(`${job.en}, ${place}`, `${job.ar}، ${place}`) : job, line: chat.lineLabel, name: chat.employee ? people.who(chat.employee.hrId, { name: chat.employee.name }).name : saved ? names(saved) : null, open: chat.replyWindowOpen, since: cairoDay(since), sinceMinute: minuteOf(since) }];
    }),
    href: ask.page("gchat"),
    today: ask.today,
  });
}

const SENT_DAYS = 30;
const SENT_LOOKED = 400;
const SENT_SHOWN = 20;

async function sentMessages(ask: Ask) {
  const [{ getWhatsAppOutboundReport }, { listInboxConversations }, { canUseWhatsAppInbox }] = await Promise.all([import("@/lib/recruitment/inbound/whatsapp-outbound-report"), import("@/lib/whatsapp-inbox/store"), import("@/lib/whatsapp-inbox/access")]);
  const [report, inbox] = await Promise.all([getWhatsAppOutboundReport(SENT_DAYS, SENT_LOOKED), canUseWhatsAppInbox(ask.access) ? listInboxConversations({ access: ask.access, limit: 300 }) : null]);
  // The page knows a message by its number alone. The name is the one the WhatsApp Inbox shows this same person.
  const digits = (value: string | null) => String(value ?? "").replace(/\D/g, "");
  const called = new Map((inbox?.conversations ?? []).flatMap((chat) => {
    const name = chat.candidate?.name ?? chat.employee?.name ?? typedName(chat.contactName);
    return name && digits(chat.contactPhone) ? [[digits(chat.contactPhone), names(name)] as const] : [];
  }));
  const hiring = report.rows.filter((row) => !row.event.startsWith("satoslim"));
  return sentMessagesAnswer({
    days: SENT_DAYS,
    failed: report.failed,
    href: ask.page("gsent"),
    looked: report.rows.length,
    orders: report.rows.length - hiring.length,
    rows: [...hiring.filter((row) => !row.ok), ...hiring.filter((row) => row.ok)].slice(0, SENT_SHOWN).map((row) => ({ event: row.event, minute: minuteOf(row.createdAt), ok: row.ok, on: cairoDay(row.createdAt), to: called.get(digits(row.toWaId)) ?? null, why: row.failureReason })),
    today: ask.today,
    total: report.total,
  });
}

async function templates(ask: Ask) {
  const [{ listWhatsAppTemplates }, { manualVariableKeys, templateAllowedForCandidate, variableLabel }] = await Promise.all([import("@/lib/recruitment/whatsapp-templates/store"), import("@/lib/recruitment/whatsapp-templates/variables")]);
  const rows = await listWhatsAppTemplates({ includeInactive: true });
  return templatesAnswer({ href: ask.page("gtmp"), rows: rows.map((row) => ({ blanks: manualVariableKeys(row.body).map(variableLabel), category: row.category, name: row.name, ready: row.isActive, staffOnly: !templateAllowedForCandidate(row) })) });
}

async function botJobs(): Promise<{ extra: number; jobs: BotJob[]; off: number }> {
  const [{ listScreeningQuestions }, { builtInPrompts }, { loadQuestionPromptOverrides }, { recruitmentDb }] = await Promise.all([
    import("@/lib/recruitment/inbound/whatsapp-screening-questions-admin"),
    import("@/lib/recruitment/inbound/whatsapp-question-prompts"),
    import("@/lib/recruitment/inbound/whatsapp-question-prompts-store"),
    import("@/lib/recruitment/db"),
  ]);
  // The saved changes come back empty when they could not be read, so the table is asked too, and that read throws.
  const [extras, saved, stored] = await Promise.all([listScreeningQuestions(), loadQuestionPromptOverrides(), recruitmentDb().from("ats_whatsapp_question_prompts").select("question_key")]);
  if (stored.error) throw stored.error;
  if (!saved.size && stored.data?.length) throw new Error("The saved changes to the fixed questions could not be read.");
  const prompts = builtInPrompts();
  const offered = (prompt: (typeof prompts)[number]) => {
    const own = saved.get(prompt.key);
    return prompt.options.filter((option) => !own?.hiddenOptions.includes(option.value) && (option.offeredByDefault || own?.optionOrder.includes(option.value)));
  };
  const asked = (audience: readonly string[] | null | undefined, family: string) => !audience?.length || audience.includes(family);
  const active = extras.filter((question) => question.isActive);
  const first = prompts.find((prompt) => prompt.key === "job_title");
  if (!first) throw new Error("The question about the job is missing.");
  return {
    extra: active.length,
    jobs: offered(first).map(({ value: family }) => ({
      asks: [
        ...prompts
          .filter((prompt) => asked(saved.get(prompt.key)?.appliesToRoleFamilies ?? prompt.defaultAudience, family))
          .map((prompt) => ({ choices: prompt.key === "area" ? null : offered(prompt).length, own: true, text: prompt.label.replace(/^\d+\s*·\s*/, "") })),
        ...active.filter((question) => asked(question.appliesToRoleFamilies, family)).map((question) => ({ choices: question.options?.length ?? 0, own: false, text: question.bodyText.split("\n")[0].trim() })),
      ],
      family,
    })),
    off: extras.length - active.length,
  };
}

const botPress: Drill = async (ask, code) => {
  const job = (await botJobs()).jobs.find((entry) => entry.family === code);
  return job ? botJobAnswer({ href: ask.page("gask"), job }) : null;
};

// ── the posts ───────────────────────────────────────────────────────────────────────────────────

/** The two states of a vacancy the page's own check counts as hiring now. */
const HIRING_NOW = new Set(["req_open", "req_published"]);

async function posts(ask: Ask) {
  const [{ listJobPostTitles }, { readOpenCareersCards }, { careersRouteForTitle }, { listRequisitions }] = await Promise.all([import("@/lib/recruitment/job-posts/service"), import("@/lib/recruitment/job-posts/website"), import("@/lib/recruitment/job-posts/website-cards"), import("@/lib/recruitment/requisitions")]);
  const [titles, cards, requisitions] = await Promise.all([listJobPostTitles(), readOpenCareersCards(), listRequisitions(ask.access)]);
  // A vacancy and an advert rarely spell a title the same way, so they meet by the website's own list of jobs.
  const keyOf = (title: string) => careersRouteForTitle(title)?.roleKey ?? title.trim().toLowerCase();
  const nameFor = (title: string) => jobText(careersRouteForTitle(title)?.label ?? title);
  const hiring = requisitions.filter((row) => HIRING_NOW.has(row.status));
  const jobs = new Map<string, PostedJob>();
  const jobOf = (title: string) => {
    const code = keyOf(title);
    const job = jobs.get(code) ?? { cards: [], code: encodeURIComponent(code), name: nameFor(title), vacancies: 0 };
    jobs.set(code, job);
    return job;
  };
  for (const row of hiring) jobOf(row.jobTitle).vacancies += 1;
  for (const card of cards) jobOf(card.title).cards.push(card.title.split(" — ")[1]?.trim() || card.location?.trim() || "Egypt");
  return { hiring, jobs: [...jobs.values()], keyOf, ready: titles.length };
}

const postPress: Drill = async (ask, code) => {
  const [{ hiring, jobs, keyOf }, { loadRequisitionPlaces }, people] = await Promise.all([posts(ask), import("@/lib/recruitment/requisition-places-db"), loadPeople(ask.access)]);
  const job = jobs.find((entry) => entry.code === code && entry.vacancies > 0);
  if (!job) return null;
  const rows = hiring.filter((row) => encodeURIComponent(keyOf(row.jobTitle)) === code);
  const places = await loadRequisitionPlaces(rows);
  // The places come back empty when they could not be read.
  if (rows.some((row) => row.areaId !== null) && !Object.keys(places.areas).length) throw new Error("The areas of the vacancies could not be read.");
  return jobVacanciesAnswer({
    href: ask.page("gpost"),
    job,
    rows: rows.map((row) => ({ area: row.areaId === null ? null : places.areas[String(row.areaId)] ?? null, line: row.lineId === null ? null : places.lines[String(row.lineId)] ?? null, manager: nameIn(people, row.hiringManagerHrId, row.hiringManagerName), opened: cairoDay(row.createdAt) })),
    today: ask.today,
  });
};

// ── the gates ───────────────────────────────────────────────────────────────────────────────────

/** The pages of the owner's Recruitment band: an HR seat, and the page's own key. */
const hrPage = (resource: "candidates" | "cv_lookup" | "recruitment") => async (access: AccessContext) => !inPortal(access) && isHrAuthorityRole(access.role) && (await canAccess(access, resource, "read"));
/** The pages whose rule has a name of its own in src/lib/recruitment/access.ts. */
const named = (rule: "canBuildJobPosts" | "canReviewCandidateContacts" | "canSendWhatsAppTemplate" | "canViewInboundIntakeHealth" | "canViewWhatsAppOutboundLog") => async (access: AccessContext) => !inPortal(access) && (await import("@/lib/recruitment/access"))[rule](access);

export const HIRING_SOURCES: Record<HiringQuestionId, Source> = {
  gask: {
    answer: async (ask) => {
      const { extra, jobs, off } = await botJobs();
      return botQuestionsAnswer({ extra, href: ask.page("gask"), jobs, off });
    },
    may: async (access) => !inPortal(access) && ((await canAccess(access, "recruitment", "update")) || (await canAccess(access, "admin", "update"))),
  },
  gchat: { answer: waitingChats, may: async (access) => !inPortal(access) && (await import("@/lib/whatsapp-inbox/access")).canUseWhatsAppInbox(access) },
  gcon: { answer: contactGaps, may: named("canReviewCandidateContacts") },
  gcv: { answer: newCvs, may: hrPage("recruitment") },
  ghire: { answer: async (ask) => hireSourcesAnswer({ ...(await hireSources(ask)), href: ask.page("ghire") }), may: async (access) => !inPortal(access) && (await canAccess(access, "candidates", "read")) },
  gin: { answer: intakeHealth, may: named("canViewInboundIntakeHealth") },
  gjoin: { answer: joiners, may: (access) => canAccess(access, "offers") },
  glink: { answer: sheetLinks, may: async (access) => !inPortal(access) && (await canAccess(access, "recruitment", "export")) },
  // The names under it are the Recruitment page's, so that page's gate is asked as well.
  glook: { answer: findCv, may: async (access) => (await hrPage("cv_lookup")(access)) && (await mayWorkspace(access)) },
  gmine: { answer: sentToMe, may: async (access) => !inPortal(access) && canOpenPersonalCandidateInbox(access) && (await canAccess(access, "hiring_interviews", "read")) },
  gmr: {
    answer: async (ask) => {
      const { people, rows } = await repBoard(ask);
      return repBoardAnswer({ href: ask.page("gmr"), rows: rows.map((row) => onBoard(people, row)), today: ask.today });
    },
    may: async (access) => !inPortal(access) && (await import("@/lib/recruitment/mr-hiring/access")).mrViewer(access).readsAll,
  },
  gpipe: { answer: pipeline, may: mayWorkspace },
  gpost: {
    answer: async (ask) => {
      const { jobs, ready } = await posts(ask);
      return postsAnswer({ href: ask.page("gpost"), jobs, ready });
    },
    may: named("canBuildJobPosts"),
  },
  gres: { answer: interviewResults, may: async (access) => Boolean(await (await import("@/lib/recruitment/interview-calendar")).resolveInterviewCalendarRole(access).catch(() => null)) },
  gret: { answer: returned, may: hrPage("recruitment") },
  gsent: { answer: sentMessages, may: named("canViewWhatsAppOutboundLog") },
  gstuck: {
    answer: async (ask) => {
      const [rows, people] = await Promise.all([workspace(ask).then((page) => rowsEverywhere(page, { overdue: true })), loadPeople(ask.access)]);
      return stuckAnswer({ href: `${ask.page("gstuck")}?overdue=1`, rows: rows.flatMap(stuckRow(people)) });
    },
    may: mayWorkspace,
  },
  gtmp: { answer: templates, may: named("canSendWhatsAppTemplate") },
  gwa: { answer: async (ask) => whatsappApplicantsAnswer({ href: ask.page("gwa"), rows: await whatsappPeople(ask), today: ask.today }), may: async (access) => (await hrPage("recruitment")(access)) && (await canAccess(access, "candidates", "read")) },
};

export const HIRING_DRILLS: Partial<Record<HiringQuestionId, Drill>> = {
  gask: botPress,
  gchat: candidateCard(["gchat", "gwa", "gpipe"]),
  gcon: candidateCard(["gcon", "gcv", "gpipe"]),
  gcv: candidateCard(["gcv", "gpipe", "scr"]),
  ghire: hirePress,
  gin: intakePress,
  glook: candidateCard(["glook", "gpipe", "scr"]),
  gmine: candidateCard(["gmine", "iv", "gpipe"]),
  gmr: repPress,
  gpipe: pipelinePress,
  gpost: postPress,
  gret: candidateCard(["gret", "gstuck", "gpipe"]),
  gstuck: candidateCard(["gstuck", "gpipe", "mcv"]),
  gwa: whatsappPress,
};
