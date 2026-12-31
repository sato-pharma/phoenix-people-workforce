/** Where the marketing seats' answers about visits, double visits, plans and the lists of customers come from: each page's own gate and its own loader. Server only. */
import { canAccess, type AccessContext } from "@/lib/auth/permissions";
import type { CrmMasterRow } from "@/lib/crm/master";
import { entryCountBucket } from "@/lib/double-visit-analytics/count-bucket";
import type { DoubleVisitReportRow } from "@/lib/double-visit-analytics/types";
import type { FieldActivityAccess } from "@/lib/field-activity/access";
import { canonicalHrIdKey, hrIdsMatch } from "@/lib/hr-id";
import type { PhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";

import { t } from "../answers.ts";
import { readViewer } from "../field-sources.ts";
import { cairoDay, inPortal, loadPeople, type Ask, type People, type Source } from "../people.ts";
import type { FinoText } from "../types.ts";
import { shiftDay } from "../words.ts";
import { TEAMS, type Drill } from "./press.ts";
import {
  activityText,
  calendarAnswer,
  classASeenAnswer,
  crmModulesAnswer,
  customerHistoryAnswer,
  moduleNoticesAnswer,
  monthDaysAnswer,
  myVisitsAnswer,
  myWeekAnswer,
  namesText,
  notVisitedAnswer,
  oldPlanAnswer,
  oldPlansAnswer,
  personPlanAnswer,
  planCustomersAnswer,
  planText,
  repClockAnswer,
  repDayVisitsAnswer,
  repDoubleVisitsAnswer,
  repVisitsAnswer,
  repWeekAnswer,
  rideAlongAnswer,
  rideAlongRepAnswer,
  teamWeeksAnswer,
  visitRequestAnswer,
  visitRequestsAnswer,
  whoWentAnswer,
  whoWentRepsAnswer,
  younisAnswer,
  younisRepAnswer,
  type AnswerState,
  type FieldDay,
  type FinoVisits,
  type RepDay,
  type RideRep,
  type VisitDayWith,
  type VisitLine,
  type VisitList,
} from "./visits-answers.ts";
import type { VisitsQuestionId } from "./visits-questions.ts";

/** The latest visits My Visits lists, and how far back a rep's double visits are looked for. */
const LOOK_BACK_DAYS = 90;
/** The month before today, both days in: the longest a Phoenix CRM report covers. */
const REPORT_BACK_DAYS = 30;
/** A Friday, a holiday or an empty day is stepped over, at most this many. */
const LAST_WORKED_DAY = 4;

const text = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.replace(/\s+/g, " ").trim() : null);
const sameKey = (hrId: string | null | undefined) => canonicalHrIdKey(hrId) ?? "";

/** Phoenix CRM's own gate, then the page's. Somebody the module does not know is refused, never shown an empty page. */
const isTeamRole = (access: AccessContext) => (TEAMS as readonly string[]).includes(access.role);

async function mayCrm(access: AccessContext, page: (viewer: PhoenixCrmViewer) => boolean | Promise<boolean>): Promise<boolean> {
  if (!(await canAccess(access, "phoenix_crm"))) return false;
  const viewer = await readViewer(access).catch(() => null);
  return viewer ? page(viewer) : false;
}

const none = (): FinoVisits => ({ am: 0, pharmacies: 0, pm: 0 });
/** A visit with no period on record stays out of the three figures, as on the Double Visit pages. */
function add(visits: FinoVisits, list: VisitList | null, count = 1) {
  if (list === "AM") visits.am += count;
  else if (list === "PM") visits.pm += count;
  else if (list === "Pharmacies") visits.pharmacies += count;
}
/** The three lists as the stored word: a customer of a pharmacy list is a pharmacy whatever the hour. */
const listOf = (value: string | null | undefined): VisitList | null => {
  const word = String(value ?? "").trim().toUpperCase();
  return word.startsWith("PH") ? "Pharmacies" : word.startsWith("A") ? "AM" : word.startsWith("P") ? "PM" : null;
};
/** "18:55" of a stored moment, as minutes of the day it was worked: past midnight goes on from 1,440. The stored clock is Cairo's. */
function minuteOn(day: string, moment: unknown): number | null {
  const found = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})/.exec(String(moment ?? ""));
  return found ? Number(found[2]) * 60 + Number(found[3]) + Math.max(0, Math.round((Date.parse(found[1]) - Date.parse(day)) / 86_400_000)) * 1440 : null;
}

// ── My Visits ───────────────────────────────────────────────────────────────────────────────────

async function readMyVisits(ask: Ask, dateFrom: string, people: People): Promise<VisitLine[]> {
  const { fetchMyDoubleVisits, fetchMyVisits } = await import("@/lib/employee-portal/my-crm-visits");
  const window = { dateFrom, dateTo: ask.today };
  const [own, doubles] = await Promise.all([fetchMyVisits(ask.hrId, window), fetchMyDoubleVisits(ask.hrId, window)]);
  const line = (row: { ampm: string | null; comment: string | null; contactName: string | null; customerName: string | null; visitDate: string | null }, companion: string | null): VisitLine[] =>
    row.visitDate ? [{ customer: text(row.contactName) ?? text(row.customerName), day: row.visitDate, list: listOf(row.ampm), said: text(row.comment), with: people.named(companion) }] : [];
  return [...doubles.flatMap((row) => line(row, row.primaryAgentName)), ...own.filter((row) => row.fieldWork).flatMap((row) => line(row, row.doubleName))].sort((a, b) => b.day.localeCompare(a.day));
}

const myVisits: Source = {
  answer: async (ask) => {
    const month = ask.today.slice(0, 7);
    const [people, { loadManagerVisits }] = await Promise.all([loadPeople(ask.access), import("@/lib/phoenix-crm/server/manager-visits")]);
    const [visits, alone] = await Promise.all([readMyVisits(ask, shiftDay(ask.today, -LOOK_BACK_DAYS), people), loadManagerVisits([ask.hrId], { from: `${month}-01`, to: ask.today }, false)]);
    return myVisitsAnswer({ alone: alone.length, href: ask.page("vmine"), month, today: ask.today, visits });
  },
  may: (access) => canAccess(access, "crm_visits"),
};

// ── the visits the marketer rode ────────────────────────────────────────────────────────────────

async function readRides(ask: Ask) {
  const from = shiftDay(ask.today, -REPORT_BACK_DAYS);
  const [viewer, { loadManagerReport }, people] = await Promise.all([readViewer(ask.access), import("@/lib/phoenix-crm/server/reports"), loadPeople(ask.access)]);
  const report = await loadManagerReport(viewer, { from, to: ask.today });
  // A sales manager's report holds the managers beneath them too: these are the visits of whoever asks.
  const mine = report.own ? report.rows : report.rows.filter((row) => hrIdsMatch(row.hrId, ask.hrId));
  const reps = new Map<string, RideRep>();
  for (const entry of mine.flatMap((row) => row.entries)) {
    const key = sameKey(entry.repHrId) || entry.seatId;
    const rep = reps.get(key) ?? { am: 0, area: entry.territoryName, days: [], hrId: entry.repHrId, name: people.who(entry.repHrId, { name: entry.repName }).name, pm: 0 };
    rep.am += entry.amVisits;
    rep.pm += entry.pmVisits;
    rep.days.push(entry.date);
    reps.set(key, rep);
  }
  return { from: report.period.from, people, reps: [...reps.values()], to: report.period.to };
}

const rides: Source = {
  answer: async (ask) => {
    const { from, reps, to } = await readRides(ask);
    return rideAlongAnswer({ from, href: ask.page("vride"), reps, to, today: ask.today });
  },
  may: (access) => mayCrm(access, async (viewer) => isTeamRole(access) || (await import("@/lib/phoenix-crm/server/access")).readsOwnRideAlongs(viewer)),
};

const rideOf: Drill = async (ask, code) => {
  const { from, people, reps } = await readRides(ask);
  const rep = reps.find((row) => row.hrId && hrIdsMatch(row.hrId, code));
  if (!rep) return null;
  const visits = (await readMyVisits(ask, from, people)).filter((visit) => visit.with?.en === rep.name.en);
  return rideAlongRepAnswer({ am: rep.am, days: rep.days, href: ask.page("vride"), pm: rep.pm, rep: rep.name, today: ask.today, visits });
};

// ── Phoenix CRM's first page ────────────────────────────────────────────────────────────────────

async function readCrmHome(ask: Ask) {
  const [{ loadPhoenixCrmPage }, { allowedPhoenixCrmModules }, { loadPhoenixCrmUnreadByModule }] = await Promise.all([
    import("@/lib/phoenix-crm/server/page"),
    import("@/lib/phoenix-crm/modules"),
    // The read alone: marking a notice read belongs to the page the person opens.
    import("@/lib/phoenix-crm/server/unread-notices"),
  ]);
  const [page, unread] = await Promise.all([loadPhoenixCrmPage(ask.access), loadPhoenixCrmUnreadByModule(ask.access)]);
  if (page.kind === "failed") throw page.error;
  if (page.kind === "refused") throw new Error(page.message);
  return { modules: allowedPhoenixCrmModules(page.overview.tabs), unread };
}

const crmHome: Source = {
  answer: async (ask) => {
    const [{ modules, unread }, viewer, { countVisitAsksWaitingForYou }, { PHOENIX_CRM_PORTAL_BASE, phoenixCrmModulePath }] = await Promise.all([readCrmHome(ask), readViewer(ask.access), import("@/lib/phoenix-crm/server/visit-asks"), import("@/lib/phoenix-crm/modules")]);
    const asks = await countVisitAsksWaitingForYou(viewer, false);
    return crmModulesAnswer({
      asks,
      href: ask.page("vcrm"),
      modules: modules.map(({ blurb, key, label }) => ({ blurb, fresh: unread ? unread[key]?.count ?? 0 : null, href: phoenixCrmModulePath(PHOENIX_CRM_PORTAL_BASE, key), key, label })),
    });
  },
  may: (access) => mayCrm(access, () => true),
};

const crmNotices: Drill = async (ask, code) => {
  const [{ modules, unread }, { PHOENIX_CRM_PORTAL_BASE, phoenixCrmModulePath }] = await Promise.all([readCrmHome(ask), import("@/lib/phoenix-crm/modules")]);
  const open = modules.find((row) => row.key === code);
  const fresh = open && unread?.[open.key];
  if (!open || !fresh) return null;
  return moduleNoticesAnswer({ count: fresh.count, href: phoenixCrmModulePath(PHOENIX_CRM_PORTAL_BASE, open.key), label: open.label, notices: fresh.notices.map((notice) => ({ day: cairoDay(notice.createdAt), title: notice.title })), today: ask.today });
};

// ── the plans of Phoenix CRM ────────────────────────────────────────────────────────────────────

/** "With Mona Adel · 6 customers" without its count, which has its own column. */
const withoutCount = (summary: string) => summary.replace(/ · (?:no|[\d,]+) customers?\b.*$/i, "");

async function readMyWeeks(ask: Ask) {
  const [viewer, { managerPlanWeeks }, { loadManagerPlanBoard }] = await Promise.all([readViewer(ask.access), import("@/lib/phoenix-crm/manager-plan-rules"), import("@/lib/phoenix-crm/server/manager-plans")]);
  return Promise.all(managerPlanWeeks(viewer.cairoToday).map((week) => loadManagerPlanBoard(viewer, { manager: null, test: null, week })));
}

const myWeek: Source = {
  answer: async (ask) =>
    myWeekAnswer({
      href: ask.page("vplan"),
      today: ask.today,
      weeks: (await readMyWeeks(ask)).map((board) => ({
        halves: board.days.flatMap((day) => day.slots.flatMap((slot) => (slot.kind ? [{ customers: slot.customers.length, day: day.date, half: slot.half, key: `${day.date}:${slot.half}`, what: planText(withoutCount(slot.summary ?? slot.kindLabel ?? "")) }] : []))),
        start: board.weekStart,
        status: board.plan?.status ?? null,
      })),
    }),
  may: (access) => mayCrm(access, async (viewer) => (await import("@/lib/phoenix-crm/server/manager-plan-reach")).managerPlanReach(viewer)?.mode === "own"),
};

const planHalf: Drill = async (ask, code) => {
  const [date, half] = code.split(":");
  const slot = (await readMyWeeks(ask)).flatMap((board) => board.days.filter((day) => day.date === date).flatMap((day) => day.slots)).find((row) => row.half === half && row.kind);
  if (!slot) return null;
  return planCustomersAnswer({
    customers: slot.customers.map((row) => ({ grade: text(row.grade), name: row.name, speciality: text(row.speciality) })),
    day: date,
    half,
    href: ask.page("vplan"),
    today: ask.today,
    what: planText(withoutCount(slot.summary ?? slot.kindLabel ?? "")),
  });
};

/** This week and the coming one of everybody whose week this person reads. */
async function readTeamWeeks(ask: Ask, only?: string) {
  const [viewer, { managerPlanReach }, { loadManagerPlanReport, managerReportWeeks }, people] = await Promise.all([
    readViewer(ask.access),
    import("@/lib/phoenix-crm/server/manager-plan-reach"),
    import("@/lib/phoenix-crm/server/manager-plan-report"),
    loadPeople(ask.access),
  ]);
  const managers = (managerPlanReach(viewer)?.managers ?? []).filter((row) => !only || hrIdsMatch(row.hrId, only));
  const starts = managerReportWeeks(viewer.cairoToday).slice(1);
  const rows = await Promise.all(
    managers.map(async ({ hrId }) => ({
      hrId,
      reports: await Promise.all(starts.map(async (week) => ({ report: (await loadManagerPlanReport(viewer, { manager: hrId, test: null, week })).report, start: week }))),
      who: people.who(hrId, { name: null }),
    })),
  );
  return { rows, starts };
}
type TeamWeekRow = Awaited<ReturnType<typeof readTeamWeeks>>["rows"][number];
const weeksOf = (row: TeamWeekRow) => row.reports.map(({ report, start }) => ({ start, status: report?.status ?? null }));

const teamWeeks: Source = {
  answer: async (ask) => {
    const { rows, starts } = await readTeamWeeks(ask);
    return teamWeeksAnswer({ href: ask.page("vteam"), people: rows.map((row) => ({ hrId: row.hrId, job: row.who.job, name: row.who.name, weeks: weeksOf(row) })), starts, today: ask.today });
  },
  may: (access) => mayCrm(access, async (viewer) => Boolean((await import("@/lib/phoenix-crm/server/manager-plan-reach")).managerPlanReach(viewer)?.managers.length)),
};

const teamPlan: Drill = async (ask, code) => {
  const row = (await readTeamWeeks(ask, code)).rows[0];
  if (!row) return null;
  return personPlanAnswer({
    halves: row.reports.flatMap(({ report }) => (report?.days ?? []).flatMap((day) => day.halves.map((half) => ({ customers: half.customers.map((customer) => customer.name), day: day.date, half: half.half, what: planText(half.title) })))),
    href: ask.page("vteam"),
    name: row.who.name,
    next: ["vteam", "vcal", "vride"],
    page: "Phoenix CRM",
    today: ask.today,
    weeks: weeksOf(row),
  });
};

// ── Double visit requests ───────────────────────────────────────────────────────────────────────

const ANSWER_STATE = (status: string): AnswerState => (status === "accepted" || status === "declined" ? status : "waiting");

async function readRequests(ask: Ask) {
  const [viewer, { loadDoubleVisitReport }, people] = await Promise.all([readViewer(ask.access), import("@/lib/phoenix-crm/server/double-visit-requests"), loadPeople(ask.access)]);
  const report = await loadDoubleVisitReport(viewer, { test: null });
  return { people, requests: [...report.toAnswer, ...report.others], toAnswer: new Set(report.toAnswer.map((row) => row.requestId)) };
}

const requests: Source = {
  answer: async (ask) => {
    const { people, requests: rows, toAnswer } = await readRequests(ask);
    return visitRequestsAnswer({
      href: ask.page("vreq"),
      requests: rows.map((row) => ({
        area: text(row.territoryName),
        customer: row.customerName,
        days: row.days,
        id: row.requestId,
        mine: row.you && { on: row.you.visitOn, state: ANSWER_STATE(row.you.status) },
        rep: people.named(row.repName) ?? t(row.repName, row.repName),
        sent: cairoDay(row.raisedAt),
        waitsForMe: toAnswer.has(row.requestId),
      })),
      today: ask.today,
    });
  },
  may: (access) => mayCrm(access, async (viewer) => (await import("@/lib/phoenix-crm/server/access")).doubleVisitReportAudience(viewer) !== null),
};

const requestOf: Drill = async (ask, code) => {
  const { people, requests: rows } = await readRequests(ask);
  const row = rows.find((entry) => entry.requestId === code);
  if (!row) return null;
  return visitRequestAnswer({
    customer: row.customerName,
    days: row.days,
    href: ask.page("vreq"),
    people: row.people.map((entry) => ({ name: people.named(entry.name) ?? t(entry.name, entry.name), on: entry.visitOn, state: ANSWER_STATE(entry.status), title: entry.title ?? (entry.role === "manager" ? null : "Product Manager") })),
    rep: people.named(row.repName) ?? t(row.repName, row.repName),
    sent: cairoDay(row.raisedAt),
    today: ask.today,
  });
};

// ── DV Planner and the Double Visit Report ──────────────────────────────────────────────────────

const mayDoubleVisits = async (access: AccessContext) => {
  const { DV_FOCUS_ROLES } = await import("@/lib/employee-portal/home-snapshot");
  return DV_FOCUS_ROLES.has(access.role) && (await canAccess(access, "double_visit_analytics"));
};

async function readDoubleVisits(ask: Ask, days: number) {
  const { getDoubleVisitReportData } = await import("@/lib/double-visit-analytics/service");
  const [data, people] = await Promise.all([getDoubleVisitReportData({ access: ask.access, dateFrom: shiftDay(ask.today, -days), dateTo: ask.today, includeCadence: true }), loadPeople(ask.access)]);
  if (!data.schemaReady) throw new Error("The double visits could not be read.");
  return { data, people };
}

type Visitor = { hrId: string | null; key: string; name: string | null; role: string | null };
/** Everybody beside the rep on one visit: a chain visit has two. */
const visitorsOf = (row: DoubleVisitReportRow): Visitor[] =>
  [
    { hrId: row.doubleVisitorHrId, name: row.doubleVisitorName, role: row.doubleVisitorRole },
    { hrId: row.doubleVisitor2HrId ?? null, name: row.doubleVisitor2Name ?? null, role: row.doubleVisitor2Role ?? null },
  ].flatMap((one) => (one.hrId || one.name ? [{ ...one, key: sameKey(one.hrId) || String(one.name) }] : []));
const repKey = (row: DoubleVisitReportRow) => sameKey(row.visitedHrId) || String(row.visitedName ?? "");

const gaps: Source = {
  answer: async (ask) => {
    const { data, people } = await readDoubleVisits(ask, LOOK_BACK_DAYS);
    const me = sameKey(ask.hrId);
    const byRep = Map.groupBy(data.rows, repKey);
    return notVisitedAnswer({
      days: LOOK_BACK_DAYS,
      href: ask.page("vgap"),
      reps: data.roster.map((rep) => {
        const rows = [...(byRep.get(sameKey(rep.hrId)) ?? [])].sort((a, b) => b.activityDate.localeCompare(a.activityDate));
        const latest = rows.filter((row) => row.activityDate === rows[0]?.activityDate).flatMap(visitorsOf);
        const last = rows[0]?.activityDate ?? rep.lastVisitDateEver;
        const names = [...new Map(latest.map((one) => [one.key, people.who(one.hrId, { name: one.name }).name])).values()];
        return {
          area: rep.areaName,
          hrId: rep.hrId,
          last,
          lastWith: names.length ? namesText(names) : null,
          line: rep.lineName,
          mine: rows.find((row) => visitorsOf(row).some((one) => one.key === me))?.activityDate ?? null,
          name: people.who(rep.hrId, { name: rep.name }).name,
        };
      }),
      today: ask.today,
    });
  },
  may: mayDoubleVisits,
};

const repDoubles: Drill = async (ask, code) => {
  const { data, people } = await readDoubleVisits(ask, LOOK_BACK_DAYS);
  const rep = data.roster.find((row) => hrIdsMatch(row.hrId, code));
  if (!rep) return null;
  const lines = new Map<string, VisitDayWith>();
  for (const row of data.rows.filter((entry) => repKey(entry) === sameKey(rep.hrId))) {
    const visitors = visitorsOf(row);
    const key = `${row.activityDate}|${visitors.map((one) => one.key).sort().join("|")}`;
    const line = lines.get(key) ?? { ...none(), day: row.activityDate, who: namesText(visitors.map((one) => people.who(one.hrId, { name: one.name }).name)) };
    add(line, entryCountBucket(row), row.visitCount);
    lines.set(key, line);
  }
  return repDoubleVisitsAnswer({ days: LOOK_BACK_DAYS, href: ask.page("vgap"), rep: people.who(rep.hrId, { name: rep.name }).name, rows: [...lines.values()], today: ask.today });
};

/** The visits of the report's month, once for each person who was beside the rep. */
async function readVisitors(ask: Ask) {
  const { data, people } = await readDoubleVisits(ask, REPORT_BACK_DAYS);
  const beside = data.rows.flatMap((row) => visitorsOf(row).map((visitor) => ({ row, visitor })));
  return { data, groups: Map.groupBy(beside, (entry) => entry.visitor.key), people };
}

const whoWent: Source = {
  answer: async (ask) => {
    const { data, groups, people } = await readVisitors(ask);
    return whoWentAnswer({
      from: data.dateFrom,
      href: ask.page("vwho"),
      people: [...groups.values()].map((entries) => {
        const { visitor } = entries[0];
        const visits = none();
        for (const { row } of entries) add(visits, entryCountBucket(row), row.visitCount);
        const who = people.who(visitor.hrId, { job: visitor.role, name: visitor.name });
        return { ...visits, days: new Set(entries.map(({ row }) => row.activityDate)).size, hrId: visitor.hrId, job: who.job, name: who.name, reps: new Set(entries.map(({ row }) => repKey(row))).size };
      }),
      to: data.dateTo,
      today: ask.today,
    });
  },
  may: mayDoubleVisits,
};

const whoWentWith: Drill = async (ask, code) => {
  const { data, groups, people } = await readVisitors(ask);
  const entries = groups.get(sameKey(code));
  if (!entries) return null;
  const { visitor } = entries[0];
  return whoWentRepsAnswer({
    from: data.dateFrom,
    href: ask.page("vwho"),
    reps: [...Map.groupBy(entries, ({ row }) => repKey(row)).values()].map((group) => {
      const visits = none();
      for (const { row } of group) add(visits, entryCountBucket(row), row.visitCount);
      const { row } = group[0];
      const days = group.map((entry) => entry.row.activityDate).sort();
      return { ...visits, area: row.areaName, days: new Set(days).size, last: days[days.length - 1], name: people.who(row.visitedHrId, { name: row.visitedName }).name };
    }),
    to: data.dateTo,
    today: ask.today,
    who: people.who(visitor.hrId, { name: visitor.name }).name,
  });
};

// ── the reps' own days: CRM, Visits Report, Field Activity ──────────────────────────────────────

/** The CRM page's visits of these days, every page of them, a day off or a meeting left out as its counts leave them. */
async function readCrmVisits(ask: Ask, input: { dateFrom: string; dateTo: string; search?: string }): Promise<CrmMasterRow[]> {
  const [{ resolvePortalCrmScope }, { getCrmMasterData }, { phoenixDetailViewer }, { isFieldWorkVisit }] = await Promise.all([
    import("@/lib/crm/portal-crm-scope"),
    import("@/lib/crm/master"),
    import("@/lib/crm/phoenix-visit-detail"),
    import("@/lib/crm/visit-types"),
  ]);
  const scope = await resolvePortalCrmScope(ask.access);
  if (scope.kind === "hr-ids" && scope.hrIds.length === 0) throw new Error("No team was found for this person.");
  const viewer = phoenixDetailViewer(ask.access.role, ask.access.hrId);
  const page = async (number: number) => {
    const read = await getCrmMasterData({ ...input, dataset: "visits", page: number, pageSize: 200 }, scope, viewer);
    if (!read.schemaReady) throw new Error("The CRM visits could not be read.");
    return read;
  };
  const first = await page(1);
  const rest = await Promise.all(Array.from({ length: Math.ceil(first.totalCount / 200) - 1 }, (_, index) => page(index + 2)));
  const rows = [first, ...rest].flatMap((read) => read.rows);
  if (rows.length < first.totalCount) throw new Error("Some of the CRM visits could not be read.");
  return rows.filter((row) => isFieldWorkVisit(row.visit_type as number | null, text(row.comment), text(row.visit_type_description)));
}

/** Yesterday, or the last day before it with a visit. */
async function readLastDay(ask: Ask): Promise<{ day: string; rows: CrmMasterRow[] }> {
  for (let back = 1; back <= LAST_WORKED_DAY; back += 1) {
    const day = shiftDay(ask.today, -back);
    const rows = await readCrmVisits(ask, { dateFrom: day, dateTo: day });
    if (rows.length) return { day, rows };
  }
  return { day: shiftDay(ask.today, -1), rows: [] };
}

const bucketOf = async () => {
  const { visitCountBucket } = await import("@/lib/crm/visit-count-buckets");
  return (row: CrmMasterRow): VisitList =>
    visitCountBucket({ ampm: text(row.ampm), comment: text(row.comment), speciality: text(row.speciality), visit_type: row.visit_type as number | null, visit_type_description: text(row.visit_type_description) });
};
const companionsOn = (row: CrmMasterRow, people: People): FinoText[] =>
  [
    [row.double_hr_id, row.double_name],
    [row.double2_hr_id, row.double2_name],
  ].flatMap(([hrId, name]) => (text(hrId) || text(name) ? [people.who(text(hrId), { name: text(name) }).name] : []));
const distinct = (names: FinoText[]) => [...new Map(names.map((name) => [name.en, name])).values()];

const visitsReport = async (access: AccessContext): Promise<FieldActivityAccess> => {
  const resolved = await (await import("@/lib/field-activity/access")).resolveVisitsReportAccess(access);
  if (!resolved) throw new Error("The Visits Report is not open to this person.");
  return resolved;
};

/** Every medical rep of the Visits Report's own list with what the day holds for them, and whoever else logged a visit. */
async function readRepDays(ask: Ask): Promise<{ day: string; reps: RepDay[] }> {
  const [{ day, rows }, { loadVisitsReportPeople }, access, people, bucket] = await Promise.all([readLastDay(ask), import("@/lib/visits-list/server"), visitsReport(ask.access), loadPeople(ask.access), bucketOf()]);
  const reps = new Map<string, RepDay>();
  for (const rep of await loadVisitsReportPeople(access)) {
    if (rep.left || !/medical rep/i.test(rep.jobTitle ?? "")) continue;
    reps.set(sameKey(rep.hrId), { ...none(), area: rep.areaName, first: null, hrId: rep.hrId, last: null, name: people.who(rep.hrId, { name: rep.name }).name, with: [] });
  }
  for (const row of rows) {
    const hrId = text(row.agent_hr_id);
    const key = sameKey(hrId) || String(row.agent_name ?? "");
    const rep: RepDay = reps.get(key) ?? { ...none(), area: null, first: null, hrId, last: null, name: people.who(hrId, { name: text(row.agent_name) }).name, with: [] };
    add(rep, bucket(row));
    const minute = minuteOn(day, row.visit_time);
    if (minute !== null) {
      rep.first = rep.first === null ? minute : Math.min(rep.first, minute);
      rep.last = rep.last === null ? minute : Math.max(rep.last, minute);
    }
    rep.with = distinct([...rep.with, ...companionsOn(row, people)]);
    reps.set(key, rep);
  }
  return { day, reps: [...reps.values()] };
}

/** The CRM page's own gate: its visits are what the three answers about a day count. */
const mayReadLineVisits = async (access: AccessContext) => {
  const { isPortalCrmRole } = await import("@/lib/crm/portal-crm-scope");
  return isPortalCrmRole(access.role) && (await canAccess(access, "crm_visits"));
};

const repVisits: Source = {
  answer: async (ask) => repVisitsAnswer({ ...(await readRepDays(ask)), href: ask.page("vlist"), today: ask.today }),
  may: async (access) => (await mayReadLineVisits(access)) && Boolean(await (await import("@/lib/field-activity/access")).resolveVisitsReportAccess(access)),
};

const repDayOf: Drill = async (ask, code) => {
  const found = /^(\d{4}-\d{2}-\d{2}):(.+)$/.exec(code);
  if (!found || found[1] > ask.today) return null;
  const [, day, hrId] = found;
  const [access, { loadVisitsReport }, people] = await Promise.all([visitsReport(ask.access), import("@/lib/visits-list/server"), loadPeople(ask.access)]);
  const report = await loadVisitsReport(access, { brick: null, fromIso: day, list: null, personHrId: hrId, toIso: day });
  if (!report) return null;
  return repDayVisitsAnswer({
    day,
    href: ask.page("vlist"),
    rep: people.who(report.person.hrId, { name: report.person.name }).name,
    today: ask.today,
    visits: report.rows.map((row) => ({ brick: text(row.brick), customer: row.customer, list: listOf(row.list), said: text(row.comment), time: text(row.time), uncounted: row.standing, with: text(row.withWhom) })),
  });
};

const repClock: Source = {
  answer: async (ask) => repClockAnswer({ ...(await readRepDays(ask)), href: ask.page("vact"), today: ask.today }),
  may: async (access) => (await mayReadLineVisits(access)) && (await canAccess(access, "double_visit_analytics")) && Boolean(await (await import("@/lib/field-activity/access")).resolveFieldActivityAccess(access)),
};

/** "10:49:04" of a day's own clock, as minutes. A last save before the first one belongs to the night after. */
const minuteOf = (clock: string | null): number | null => {
  const found = /^(\d{2}):(\d{2})/.exec(clock ?? "");
  return found ? Number(found[1]) * 60 + Number(found[2]) : null;
};

const repWeek: Drill = async (ask, code) => {
  const [{ canOpenSubject, resolveFieldActivityAccess }, { loadFieldActivityReport }, { phoenixDetailViewer }, people] = await Promise.all([
    import("@/lib/field-activity/access"),
    import("@/lib/field-activity/report"),
    import("@/lib/crm/phoenix-visit-detail"),
    loadPeople(ask.access),
  ]);
  const access = await resolveFieldActivityAccess(ask.access);
  if (!access || !canOpenSubject(access, code)) return null;
  const report = await loadFieldActivityReport({ fromIso: shiftDay(ask.today, -7), panels: access.panels, subjectHrId: code, toIso: shiftDay(ask.today, -1), viewer: phoenixDetailViewer(access.role, access.viewerHrId) });
  if (!report) return null;
  return repWeekAnswer({
    area: report.days.find((day) => day.territory)?.territory ?? null,
    days: report.days.map((day): FieldDay => {
      const visits: FinoVisits = { am: day.counts.am, pharmacies: day.counts.pharmacies, pm: day.counts.pm };
      const worked = day.countedTotal > 0;
      const first = minuteOf(day.firstCheckin ?? day.firstLog);
      const last = minuteOf(day.lastCheckin ?? day.lastLog);
      return {
        ...visits,
        day: day.dateIso,
        first,
        kind: worked ? "field" : day.kind === "leave" ? "leave" : day.kind === "office" ? "office" : day.kind === "weekend" ? "off" : "empty",
        last: first !== null && last !== null && last < first ? last + 1440 : last,
        with: day.partners.map((partner) => people.who(partner.hrId, { name: partner.name }).name),
      };
    }),
    href: ask.page("vact"),
    rep: people.who(code, { name: report.subject.name }).name,
    today: ask.today,
  });
};

const classASeen: Source = {
  answer: async (ask) => {
    const [{ day, rows }, people, bucket] = await Promise.all([readLastDay(ask), loadPeople(ask.access), bucketOf()]);
    const all = none();
    for (const row of rows) add(all, bucket(row));
    const classA = rows.filter((row) => text(row.crm_contact_grade) === "A" && bucket(row) !== "Pharmacies");
    return classASeenAnswer({
      all,
      customers: [...Map.groupBy(classA, (row) => String(row.contact_crm_id ?? row.contact_name)).values()].map((visits) => ({
        code: visits[0].contact_crm_id ? `${day}:${String(visits[0].contact_crm_id)}` : null,
        list: bucket(visits[0]),
        name: text(visits[0].contact_name) ?? "—",
        reps: distinct(visits.map((row) => people.who(text(row.agent_hr_id), { name: text(row.agent_name) }).name)),
        said: visits.map((row) => text(row.comment)).filter(Boolean).join(" / ") || null,
        speciality: text(visits[0].speciality),
      })),
      day,
      href: ask.page("vcust"),
      today: ask.today,
    });
  },
  may: mayReadLineVisits,
};

const customerHistory: Drill = async (ask, code) => {
  const found = /^(\d{4}-\d{2}-\d{2}):(-?\d+)$/.exec(code);
  if (!found) return null;
  const [, day, contact] = found;
  const isHis = (row: CrmMasterRow) => String(row.contact_crm_id) === contact;
  const seen = (await readCrmVisits(ask, { dateFrom: day, dateTo: day })).filter(isHis);
  const stored = typeof seen[0]?.contact_name === "string" ? seen[0].contact_name.trim() : "";
  if (!stored) return null;
  const [older, people] = await Promise.all([readCrmVisits(ask, { dateFrom: shiftDay(ask.today, -LOOK_BACK_DAYS), dateTo: ask.today, search: stored }), loadPeople(ask.access)]);
  const visits = [...new Map([...seen, ...older.filter(isHis)].map((row) => [String(row.id), row])).values()];
  return customerHistoryAnswer({
    days: LOOK_BACK_DAYS,
    href: ask.page("vcust"),
    more: false,
    name: text(stored) ?? stored,
    today: ask.today,
    visits: visits.map((row) => ({ day: String(row.visit_date).slice(0, 10), rep: people.who(text(row.agent_hr_id), { name: text(row.agent_name) }).name, said: text(row.comment), with: companionsOn(row, people) })),
  });
};

// ── Younis ──────────────────────────────────────────────────────────────────────────────────────

async function readYounis(ask: Ask) {
  const [{ resolveYounisAccess }, server, people] = await Promise.all([import("@/lib/field-activity/access"), import("@/lib/younis/server"), loadPeople(ask.access)]);
  const access = await resolveYounisAccess(ask.access);
  if (!access) throw new Error("Younis is not open to this person.");
  const territories = await server.loadYounisTerritories(access);
  const nameOn = (territory: (typeof territories)[number]) => namesText(territory.repHrIds.length ? territory.repHrIds.map((hrId) => people.who(hrId, { name: territory.repNames }).name) : [t(territory.repNames, territory.repNames)]);
  return { access, nameOn, server, territories };
}

const younis: Source = {
  answer: async (ask) => {
    const { nameOn, territories } = await readYounis(ask);
    return younisAnswer({ href: ask.page("vyou"), reps: territories.map((row) => ({ area: row.areaName, line: row.lineName, name: nameOn(row), region: row.regionName, seat: row.seatId })), today: ask.today });
  },
  may: async (access) => Boolean(await (await import("@/lib/field-activity/access")).resolveYounisAccess(access)),
};

const younisOf: Drill = async (ask, code) => {
  const { access, nameOn, server, territories } = await readYounis(ask);
  const territory = territories.find((row) => row.seatId === code);
  if (!territory) return null;
  const month = ask.today.slice(0, 7);
  const report = await server.loadYounisReport(access, { month, seatId: code }, territories);
  if (!report) throw new Error("The rep's month could not be read.");
  const side = (list: "AM" | "PM") => ({ coverage: report.summaries[list].coveragePct, doctors: report.summaries[list].doctors });
  return younisRepAnswer({
    am: side("AM"),
    doctors: report.rows.map((row) => ({ brick: text(row.brick), days: row.visitDays, grade: text(row.grade), list: row.list, name: row.name, target: row.target, visits: row.visits })),
    href: ask.page("vyou"),
    month,
    pm: side("PM"),
    rep: nameOn(territory),
    territory: territory.territory,
    today: ask.today,
  });
};

// ── the Planning Calendar, the old plans and the Private Calendar ───────────────────────────────

async function readCalendar(ask: Ask) {
  const [{ getSharedPlanningCalendarWorkspace }, { fieldWeekStart }, people] = await Promise.all([import("@/lib/weekly-planning/calendar-service"), import("@/lib/phoenix-crm/calendar"), loadPeople(ask.access)]);
  const start = fieldWeekStart(ask.today);
  const end = shiftDay(start, 13);
  const months = [...new Set([start.slice(0, 7), end.slice(0, 7)])];
  const read = await Promise.all(months.map((month) => getSharedPlanningCalendarWorkspace(ask.access, Number(month.slice(0, 4)), Number(month.slice(5, 7)))));
  if (read.some((workspace) => !workspace.schemaReady)) throw new Error("The Planning Calendar could not be read.");
  const plans = read.flatMap((workspace) => workspace.items).flatMap((item) => (item.source === "plan" && item.startDate >= start && item.startDate <= end && !hrIdsMatch(item.employeeHrId, ask.hrId) ? [item] : []));
  // A week that crosses a month's end is read twice.
  const items = [...new Map(plans.map((item) => [item.id, item])).values()];
  return { items, more: read.some((workspace) => workspace.hasMoreHeaders || workspace.hasMoreItems), people, start };
}

const calendar: Source = {
  answer: async (ask) => {
    const { items, more, people, start } = await readCalendar(ask);
    const next = shiftDay(start, 7);
    return calendarAnswer({
      href: ask.page("vcal"),
      more,
      people: [...Map.groupBy(items, (item) => sameKey(item.employeeHrId)).values()].map((plans) => {
        const who = people.who(plans[0].employeeHrId, { job: plans[0].employeeJobTitle, name: plans[0].employeeDisplayName });
        const days = (from: string, to: string) => new Set(plans.filter((item) => item.startDate >= from && item.startDate < to).map((item) => item.startDate)).size;
        return {
          hrId: plans[0].employeeHrId,
          job: who.job,
          name: who.name,
          next: days(next, shiftDay(next, 7)),
          now: days(start, next),
          with: distinct(plans.flatMap((item) => (item.medicalRepHrId || item.medicalRepDisplayName ? [people.who(item.medicalRepHrId, { name: item.medicalRepDisplayName }).name] : []))),
        };
      }),
      today: ask.today,
      weekEnd: shiftDay(start, 6),
      weekStart: start,
    });
  },
  may: async (access) => inPortal(access) && (await canAccess(access, "weekly_plans")),
};

const calendarOf: Drill = async (ask, code) => {
  const { items, people } = await readCalendar(ask);
  const plans = items.filter((item) => hrIdsMatch(item.employeeHrId, code));
  if (!plans.length) return null;
  return personPlanAnswer({
    halves: plans.map((item) => ({ day: item.startDate, half: item.time, place: item.area ?? item.region, what: planText(item.activityTitle) })),
    href: ask.page("vcal"),
    name: people.who(code, { name: plans[0].employeeDisplayName }).name,
    next: ["vcal", "vride", "vmine"],
    page: "Planning Calendar",
    today: ask.today,
    weeks: [],
  });
};

async function readOldPlans(ask: Ask) {
  const [{ loadOwnPlanHistory }, { planStatusWords }, { splitDraftsReplacedByALaterPlan }] = await Promise.all([import("@/lib/weekly-planning/service"), import("@/lib/weekly-planning/plan-labels"), import("@/lib/weekly-planning/plan-revisions")]);
  const plans = await loadOwnPlanHistory(ask.access);
  if (!plans) throw new Error("The old plans could not be read.");
  return splitDraftsReplacedByALaterPlan(plans).kept.map((plan) => ({
    head: { days: new Set(plan.items.map((item) => item.activityDate)).size, end: plan.periodEndDate, id: plan.id, start: plan.periodStartDate, status: String(plan.status), statusLabel: planStatusWords(plan.status) },
    items: plan.items,
  }));
}

const oldPlans: Source = {
  answer: async (ask) => oldPlansAnswer({ href: ask.page("vold"), plans: (await readOldPlans(ask)).map((plan) => plan.head), today: ask.today }),
  may: async (access) => inPortal(access) && (await canAccess(access, "employee_profile")) && (await canAccess(access, "weekly_plans")),
};

const oldPlanOf: Drill = async (ask, code) => {
  const plan = (await readOldPlans(ask)).find((row) => row.head.id === code);
  if (!plan) return null;
  return oldPlanAnswer({
    href: ask.page("vold"),
    items: plan.items.map((item) => ({ area: text(item.area), day: item.activityDate, note: text(item.notes), what: activityText(item.activityTitle), with: text(item.doubleVisitMedicalRepName) })),
    plan: plan.head,
    today: ask.today,
  });
};

const SOURCE_NAMES: Record<string, FinoText> = {
  attendance: t("the fingerprint", "البصمة"),
  double_visit: t("the double visits", "الزيارات المزدوجة"),
  excuse: t("the excuses", "الأذونات"),
  field_visit: t("the field visits", "زيارات الفيلد"),
  holiday: t("the holidays", "الإجازات الرسمية"),
  outstation: t("the outstation trips", "المأموريات"),
  plan: t("the approved plan", "الخطة المتوافق عليها"),
  vacation: t("the leave", "الإجازات"),
};

const monthDays: Source = {
  answer: async (ask) => {
    // On the first of the month there is no finished day in it yet, so the month before is read.
    const month = shiftDay(ask.today, -1).slice(0, 7);
    const { getPrivateCalendarWorkspace } = await import("@/lib/private-calendar/service");
    const workspace = await getPrivateCalendarWorkspace({ access: ask.access, actualOnly: true, month: Number(month.slice(5, 7)), year: Number(month.slice(0, 4)) });
    if (!workspace.schemaReady) throw new Error("The Private Calendar could not be read.");
    return monthDaysAnswer({
      findings: workspace.exceptions.filter((row) => row.date < ask.today && row.date.startsWith(month) && hrIdsMatch(row.employeeHrId, ask.hrId)).map((row) => ({ day: row.date, title: row.title })),
      href: ask.page("vday"),
      month,
      today: ask.today,
      unread: Object.entries(workspace.sourceReadiness).flatMap(([source, ready]) => (ready ? [] : [SOURCE_NAMES[source] ?? t("a part of the calendar", "جزء من الكالندر")])),
    });
  },
  may: async (access) => inPortal(access) && (await canAccess(access, "employee_profile")) && (await canAccess(access, "attendance")),
};

export const VISITS_SOURCES: Record<VisitsQuestionId, Source> = {
  vact: repClock,
  vcal: calendar,
  vcrm: crmHome,
  vcust: classASeen,
  vday: monthDays,
  vgap: gaps,
  vlist: repVisits,
  vmine: myVisits,
  vold: oldPlans,
  vplan: myWeek,
  vreq: requests,
  vride: rides,
  vteam: teamWeeks,
  vwho: whoWent,
  vyou: younis,
};

/** What a pressed name opens, by the question it stands in. */
export const VISITS_DRILLS: Partial<Record<VisitsQuestionId, Drill>> = {
  vact: repWeek,
  vcal: calendarOf,
  vcrm: crmNotices,
  vcust: customerHistory,
  vgap: repDoubles,
  vlist: repDayOf,
  vold: oldPlanOf,
  vplan: planHalf,
  vreq: requestOf,
  vride: rideOf,
  vteam: teamPlan,
  vwho: whoWentWith,
  vyou: younisOf,
};
