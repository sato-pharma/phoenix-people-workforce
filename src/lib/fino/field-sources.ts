/**
 * The questions about field work: each asks its page's own gate and calls its page's own loader, as the signed-in
 * person. Phoenix CRM's viewer decides whose territories are read; nothing here widens it, and nothing here writes.
 */
import { canAccess, type AccessContext, type PhoenixRole } from "@/lib/auth/permissions";
import type { KpiCoverageDetail, KpisBoard } from "@/lib/crm/kpis-board";
import { canonicalHrIdKey, hrIdsMatch } from "@/lib/hr-id";
import type { OrgSeat } from "@/lib/phoenix-crm/scope";
import type { PhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import type { PhoenixCrmTiming } from "@/lib/phoenix-crm/types";

import { DASH, t, type FinoQueue } from "./answers.ts";
import {
  classAAnswer,
  clinicsTodayAnswer,
  customerAnswer,
  farVisitsAnswer,
  FINO_RANK_MEASURES,
  frequencyAnswer,
  heardAnswer,
  listChangesAnswer,
  lockedAnswer,
  lowestLineAnswer,
  myCustomersAnswer,
  myKpisAnswer,
  notValidatedAnswer,
  placeChecksAnswer,
  planAnswer,
  rankAnswer,
  recordedAnswer,
  stillToVisitAnswer,
  teamLeaveAnswer,
  teamVisitsAnswer,
  withoutPotentialAnswer,
  zeroPotentialAnswer,
  type FinoCustomer,
  type FinoNextPlan,
  type FinoWindow,
} from "./field-answers.ts";
import { customerKey, readCustomerKey } from "./customers.ts";
import { cairoDay, loadPeople, unreadable, type Ask, type People, type Source } from "./people.ts";
import type { FinoFieldQuestionId } from "./questions.ts";
import { noFigureAnswer } from "./sales-answers.ts";
import type { FinoAnswer, FinoPerson, FinoText } from "./types.ts";
import { findCustomers, foundCustomersAnswer } from "./whose-list.ts";
import { monthText, shiftDay } from "./words.ts";

const isRole = (access: AccessContext, roles: readonly PhoenixRole[]) => (roles as readonly string[]).includes(access.role);

const crmAccess = () => import("@/lib/phoenix-crm/server/access");

/** Phoenix CRM's own gate, then the page's. Somebody the module does not know is refused, never shown an empty page. */
async function mayReadCrm(access: AccessContext, page: (viewer: PhoenixCrmViewer) => boolean | Promise<boolean>): Promise<boolean> {
  if (!(await canAccess(access, "phoenix_crm"))) return false;
  const viewer = await readViewer(access).catch(() => null);
  return viewer ? page(viewer) : false;
}

/**
 * Who this is to Phoenix CRM, read once for one request: React's own copy is not kept in a route, and every CRM question
 * on the list asks. `access` is made anew for each request, so nobody is ever judged by an earlier one.
 */
const viewers = new WeakMap<AccessContext, Promise<PhoenixCrmViewer>>();
export function readViewer(access: AccessContext): Promise<PhoenixCrmViewer> {
  const known = viewers.get(access) ?? crmAccess().then(({ resolvePhoenixCrmViewer }) => resolvePhoenixCrmViewer(access));
  viewers.set(access, known);
  return known;
}

const holdsTerritory = (viewer: PhoenixCrmViewer) => viewer.ownTerritories.length > 0;

/**
 * Phoenix CRM's pages hide behind the phone's fingerprint, so Fino does too, by the pages' own check. It asks whoever
 * holds a territory, an acting manager included. `answerFinoQuestion` asks it before every question whose page is there.
 */
export async function crmClosedOnThisPhone(access: AccessContext): Promise<boolean> {
  const { crmLockForPage } = await import("@/lib/phoenix-crm/server/crm-lock");
  return (await crmLockForPage(access))?.openUntil === null;
}

/** The Directory, for whoever reads more than one list of their own: never a medical rep. */
export const mayFindCustomers = async (access: AccessContext): Promise<boolean> => access.role !== "Medical Rep" && mayReadCrm(access, async (viewer) => (await import("@/lib/phoenix-crm/server/doctors")).isDirectoryCompanyRole(viewer.role) || viewer.scopeTerritories.length > 0);

/** The customers of the viewer's own territories whom the words fit, each with the rep whose list holds them. */
export async function answerFind(ask: Ask, typed: string, href: string): Promise<FinoAnswer> {
  const [viewer, { loadDoctorDirectory }, people] = await Promise.all([readViewer(ask.access), import("@/lib/phoenix-crm/server/doctors"), loadPeople(ask.access)]);
  const { rows } = await loadDoctorDirectory(viewer, viewer.isTestPersona);
  const directory = rows.map((row) => ({ area: row.areaName, grade: row.grade, list: row.listType, name: row.name, region: row.regionName, rep: people.named(row.repName), speciality: row.speciality, territory: row.territoryName }));
  return foundCustomersAnswer({ found: findCustomers(typed, directory), href });
}

// ── the rep's own customers ─────────────────────────────────────────────────────────────────────

const word = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null);

type Place = { brickName: string | null; label: string | null; timings: PhoenixCrmTiming[] };
type OwnCustomer = { grade: string | null; id: string; list: string; name: string; places: Place[]; seatId: string; waiting: boolean };

/** Every customer on the rep's list, validated or waiting to be. One read a territory, and nothing is written. */
async function readOwnCustomers(viewer: PhoenixCrmViewer): Promise<OwnCustomer[]> {
  const { loadTerritoryCustomers } = await import("@/lib/phoenix-crm/server/list");
  const seats = await Promise.all(viewer.ownTerritories.map((seat) => loadTerritoryCustomers(seat.seatId, viewer.isTestPersona, { onListOnly: true })));
  return seats.flatMap(({ customers, placesByCustomer }, index) =>
    customers.map((row) => ({ grade: word(row.grade), id: String(row.id), list: word(row.list_type) ?? "", name: word(row.name) ?? "—", places: placesByCustomer.get(String(row.id)) ?? [], seatId: viewer.ownTerritories[index].seatId, waiting: row.status === "pending" })),
  );
}

/** The visits the screens count. The page draws nothing when this cannot be read; Fino says so. */
async function readTallies(viewer: PhoenixCrmViewer, seats: readonly OrgSeat[]) {
  const { loadVisitTallies } = await import("@/lib/phoenix-crm/server/visit-tally");
  const tallies = await loadVisitTallies(seats.map((seat) => seat.seatId), viewer.isTestPersona, viewer.cairoToday);
  if (!tallies.read) throw new Error("The visits could not be read.");
  return tallies.byCustomer;
}

const brickOf = (places: Place[]) => places.find((place) => place.brickName)?.brickName ?? null;

async function clinicHours(viewer: PhoenixCrmViewer, day: string) {
  const [{ windowsForWeekday }, { isRamadanDay, weekdayOfIsoDay }] = await Promise.all([import("@/lib/phoenix-crm/timings"), import("@/lib/phoenix-crm/calendar")]);
  const ramadan = isRamadanDay(day, viewer.config.ramadanOverrides);
  const on = (timings: PhoenixCrmTiming[], weekday: number): FinoWindow[] => windowsForWeekday(timings, weekday, ramadan).windows.map(({ endMinute, startMinute }) => ({ end: endMinute, start: startMinute }));
  return { on, weekday: weekdayOfIsoDay(day) };
}

/** The rep's customers by name, for the box: typing a name offers the customer, and only their own. */
export async function customersToAsk(access: AccessContext, href: string): Promise<FinoPerson[]> {
  const viewer = await readViewer(access);
  if (!holdsTerritory(viewer) || (await crmClosedOnThisPhone(access))) return [];
  return (await readOwnCustomers(viewer)).map((row) => ({
    group: "customers",
    href,
    id: customerKey(row.id),
    name: row.name,
    nameAr: "",
    note: [row.list, row.grade && `class ${row.grade}`, brickOf(row.places)].filter(Boolean).join(" · "),
    page: "Phoenix CRM",
  }));
}

/** The next day this customer is planned, in the week we are in and the one after it. Null when the plan did not answer. */
async function nextPlanned(viewer: PhoenixCrmViewer, { id, seatId }: OwnCustomer, today: string): Promise<FinoNextPlan | null> {
  const [{ loadWeekPlanRow }, { loadPlanItemRows }, { loadPlanDayFacts }, { planDayStatus }, { fieldWeekStart }] = await Promise.all([
    import("@/lib/phoenix-crm/server/visits"),
    import("@/lib/phoenix-crm/server/plans"),
    import("@/lib/phoenix-crm/server/plan-day-status"),
    import("@/lib/phoenix-crm/plan-rules"),
    import("@/lib/phoenix-crm/calendar"),
  ]);
  try {
    const weeks = [today, shiftDay(today, 7)];
    const plans = (await Promise.all(weeks.map((day) => loadWeekPlanRow(seatId, viewer.isTestPersona, day)))).flatMap((row, index) => (row ? [{ row, start: fieldWeekStart(weeks[index]) }] : []));
    if (!plans.length) return { day: null, status: null, through: null };
    const [items, facts] = await Promise.all([loadPlanItemRows(plans.map(({ row }) => String(row.id)), "id, plan_id, plan_date, customer_id"), loadPlanDayFacts(plans.map(({ row }) => row), viewer.isTestPersona)]);
    const [first] = items.filter((item) => String(item.customer_id) === id && String(item.plan_date) >= today).sort((a, b) => String(a.plan_date).localeCompare(String(b.plan_date)));
    const day = first ? String(first.plan_date) : null;
    const fact = first && facts.get(String(first.plan_id));
    // The field's week ends on Thursday.
    return { day, status: day && fact ? planDayStatus({ ...fact, date: day }) : null, through: shiftDay(plans[plans.length - 1].start, 5) };
  } catch (error) {
    unreadable("the next planned day of a customer", error);
    return null;
  }
}

/** One of the rep's own customers. A customer of another territory is not found, whatever the browser asks for. */
export async function answerCustomer(ask: Ask, key: string): Promise<FinoAnswer | null> {
  const href = ask.page("doc");
  const asked = readCustomerKey(key);
  if (!asked) return null;
  if (await crmClosedOnThisPhone(ask.access)) return lockedAnswer(href);
  const viewer = await readViewer(ask.access);
  const row = (await readOwnCustomers(viewer)).find((entry) => entry.id === asked.id);
  if (!row) return null;
  const [{ loadCustomerTimeline }, { gradeTarget }] = await Promise.all([import("@/lib/phoenix-crm/server/customer-timeline"), import("@/lib/phoenix-crm/coverage")]);
  const [timeline, tallies, hours, next] = await Promise.all([
    loadCustomerTimeline(viewer, { customerId: row.id, seatId: row.seatId, test: viewer.isTestPersona ? "1" : null }),
    readTallies(viewer, viewer.ownTerritories),
    clinicHours(viewer, shiftDay(ask.today, 1)),
    nextPlanned(viewer, row, ask.today),
  ]);
  const grade = (["A", "B", "C"] as const).find((entry) => entry === row.grade) ?? null;
  // The field's week begins on Saturday.
  const week = [6, 0, 1, 2, 3, 4, 5];
  return customerAnswer({
    aspect: asked.aspect,
    asks: row.list === "AM" || row.list === "PM" ? gradeTarget(viewer.config.settings, row.list, grade) : null,
    customer: customerOf(row, timeline.entries[0]?.visitDate ?? null),
    href,
    next,
    places: row.places.map((place) => ({ brick: place.brickName, label: place.label, week: week.map((weekday) => ({ weekday, windows: hours.on(place.timings, weekday) })) })),
    thisMonth: tallies.get(row.id)?.thisMonth ?? 0,
    today: ask.today,
    tomorrow: hours.weekday,
    visits: timeline.entries.map((entry) => ({ day: entry.visitDate, products: entry.products })),
    waiting: row.waiting && row.list !== "Pharmacy",
  });
}

const customerOf = (row: Omit<OwnCustomer, "seatId" | "waiting">, lastVisit: string | null): FinoCustomer => ({ brick: brickOf(row.places), grade: row.grade, id: row.id, lastVisit, list: row.list, name: row.name });

/** A question of the rep's own Phoenix CRM. */
const ownCrm = (answer: (ask: Ask, viewer: PhoenixCrmViewer) => Promise<FinoAnswer>): Source => ({
  answer: async (ask) => answer(ask, await readViewer(ask.access)),
  may: (access) => mayReadCrm(access, holdsTerritory),
});

// ── a manager's team ────────────────────────────────────────────────────────────────────────────

/** The territories beneath this person with somebody on them, and how many stand vacant. */
export function workedSeats(viewer: PhoenixCrmViewer): { seats: OrgSeat[]; vacant: number } {
  const reps = viewer.scopeTerritories.filter((seat) => seat.tier === "REP" && !seat.isOtherPseudoDm);
  const seats = reps.filter((seat) => seat.occupantHrId);
  return { seats, vacant: reps.length - seats.length };
}

/** Whoever holds the seat: two names on a handover. */
async function namesOnSeat(people: People) {
  const { seatOccupants } = await import("@/lib/phoenix-crm/scope");
  return (seat: OrgSeat): FinoText => {
    const names = seatOccupants(seat).map((hrId) => people.who(hrId, { name: hrId }).name);
    return t(names.map((name) => name.en).join(", ") || "—", names.map((name) => name.ar).join("، ") || "—");
  };
}

/**
 * The validated AM and PM customers of these territories that nobody visited this month. A manager's own visit is a
 * visit: "nobody" means neither the rep nor a manager. A customer who is not validated yet counts nowhere.
 */
export async function unvisitedOn(ask: Ask, viewer: PhoenixCrmViewer, seats: readonly OrgSeat[]) {
  const [{ loadTerritoryCustomers }, { loadManagerVisitDaysOn }, { mapWithConcurrency }] = await Promise.all([
    import("@/lib/phoenix-crm/server/list"),
    import("@/lib/phoenix-crm/server/manager-visit-details"),
    import("@/lib/reconciliation/concurrency"),
  ]);
  const [lists, tallies, managersOwn] = await Promise.all([
    mapWithConcurrency([...seats], 8, (seat) => loadTerritoryCustomers(seat.seatId, viewer.isTestPersona, { onListOnly: true })),
    readTallies(viewer, seats),
    loadManagerVisitDaysOn(seats.map((seat) => seat.seatId)),
  ]);
  const month = ask.today.slice(0, 7);
  const byManager = new Set(managersOwn.filter((row) => String(row.visit_date ?? "").startsWith(month)).map((row) => String(row.customer_id)));
  return lists.map(({ customers, placesByCustomer }) => {
    const mine = customers.filter((row) => row.status === "active" && (row.list_type === "AM" || row.list_type === "PM"));
    const classA = (list: string) => mine.filter((row) => row.list_type === list && word(row.grade) === "A").length;
    return {
      classA: { am: classA("AM"), pm: classA("PM") },
      missed: mine
        .filter((row) => !tallies.get(String(row.id))?.thisMonth && !byManager.has(String(row.id)))
        .map((row) => ({ ...customerOf({ grade: word(row.grade), id: String(row.id), list: word(row.list_type) ?? "", name: word(row.name) ?? "—", places: placesByCustomer.get(String(row.id)) ?? [] }, tallies.get(String(row.id))?.lastVisitOn ?? null), id: undefined })),
      total: mine.length,
    };
  });
}

async function readClassA(ask: Ask): Promise<FinoAnswer> {
  const viewer = await readViewer(ask.access);
  const { seats, vacant } = workedSeats(viewer);
  const [read, people, { seatOccupants }] = await Promise.all([unvisitedOn(ask, viewer, seats), loadPeople(ask.access), import("@/lib/phoenix-crm/scope")]);
  const nameOn = await namesOnSeat(people);
  return classAAnswer({
    href: ask.page("clsa"),
    reps: seats.map((seat, index) => {
      const missed = read[index].missed.filter((row) => row.grade === "A");
      const of = (list: string) => missed.filter((row) => row.list === list).length;
      return { am: of("AM"), area: seat.areaName, classA: read[index].classA, hrId: seatOccupants(seat)[0] ?? null, name: nameOn(seat), pm: of("PM") };
    }),
    today: ask.today,
    vacant,
  });
}

/** Leave is said as leave: the page behind it names the type, and Fino does not. */
const AWAY_AR: Record<string, string> = { "Admin work": "شغل إداري", Conference: "مؤتمر", "Group meeting": "اجتماع مجموعة", "Health day": "يوم صحي", Interviews: "مقابلات", Meeting: "اجتماع", RTD: "RTD", "Sales day": "يوم مبيعات", Training: "تدريب", Travelling: "سفر" };
const awayText = (label: string): FinoText => {
  if (/^on leave/i.test(label)) return t("On leave", "إجازة");
  const [name, half] = label.split(" · ");
  const ar = AWAY_AR[name] ?? name;
  return half ? t(`${name}, half a day`, `${ar}، نص يوم`) : t(name, ar);
};

async function readTeamYesterday(ask: Ask): Promise<FinoAnswer> {
  const [viewer, { loadTeamVisitsReport }, people] = await Promise.all([readViewer(ask.access), import("@/lib/phoenix-crm/server/team-visits"), loadPeople(ask.access)]);
  const report = await loadTeamVisitsReport(viewer);
  return teamVisitsAnswer({
    day: report.yesterday,
    href: ask.page("tvis"),
    page: "Visits, Yesterday and Today",
    reps: report.districts
      .flatMap((district) => district.reps)
      .filter((rep) => !rep.vacant)
      .map(({ person, territory, yesterday }) => ({ am: yesterday.am, area: territory, name: people.named(person) ?? t(person, person), note: yesterday.away?.length ? awayText(yesterday.away[0]) : null, pharmacies: yesterday.pharmacies, pm: yesterday.pm, waiting: yesterday.waiting })),
    today: ask.today,
    unread: unreadParts(Boolean(report.leaveUnread), Boolean(report.activitiesUnread)),
  });
}

const unreadParts = (leave: boolean, activities: boolean): FinoText[] => [...(leave ? [t("the leave", "الإجازات")] : []), ...(activities ? [t("the other activities of the day", "الأنشطة التانية بتاعة اليوم")] : [])];

/** The national manager's page for the same day is the Calendar tab, which counts a visit not validated yet apart. */
async function readNationalYesterday(ask: Ask): Promise<FinoAnswer> {
  const day = shiftDay(ask.today, -1);
  const [viewer, { loadTeamCalendar }, { dayActivityLabel }, people] = await Promise.all([
    readViewer(ask.access),
    import("@/lib/phoenix-crm/server/team-calendar"),
    import("@/lib/phoenix-crm/day-activities"),
    loadPeople(ask.access),
  ]);
  const view = await loadTeamCalendar(viewer, { month: day.slice(0, 7) });
  return teamVisitsAnswer({
    day,
    href: ask.page("nvis"),
    page: "Phoenix CRM",
    reps: view.rows
      .filter((row) => row.kind !== "manager")
      .map((row) => {
        const on = row.days.find((entry) => entry.day === day);
        const label = on?.onLeave ? "On leave" : on?.activity ? dayActivityLabel(on.activity) : null;
        return { am: on?.counts.am ?? 0, area: row.territory, name: people.named(row.person) ?? t(row.person, row.person), note: label ? awayText(label) : null, pharmacies: on?.counts.pharmacies ?? 0, pm: on?.counts.pm ?? 0, waiting: on?.awaitingValidation ?? 0 };
      }),
    today: ask.today,
    unread: unreadParts(view.leaveUnread, Boolean(view.privateCalendarUnread?.length)),
  });
}

/**
 * Customers saved at zero. A customer is counted once, whatever number of products he is at zero for, so the figure
 * comes from the page's list of customers and never from adding its products.
 */
async function readZeroPotential(ask: Ask, id: "zline" | "zreg" | "zrep", by: "line" | "region" | "rep"): Promise<FinoAnswer> {
  const [viewer, { loadPotentialRangeCustomers, loadPotentialRanges }, people] = await Promise.all([readViewer(ask.access), import("@/lib/phoenix-crm/server/potential-ranges"), loadPeople(ask.access)]);
  const [page, zero] = await Promise.all([loadPotentialRanges(viewer), loadPotentialRangeCustomers(viewer, { line: null, product: null, range: "0", rep: null, team: null })]);
  const place = (row: { areaName: string; lineName: string }) => `${row.lineName}|${row.areaName}`;
  type Group = { customers: number; name: FinoText; note: FinoText | null; zero: number };
  const groups = new Map<string, Group>();
  const groupOf = new Map<string, Group>();
  for (const row of page.rows) {
    if (row.repName === null) continue;
    const key = by === "line" ? row.lineName : by === "region" ? row.teamId : row.seatId;
    const group: Group = groups.get(key) ?? {
      customers: 0,
      name: by === "rep" ? people.named(row.repName) ?? t(row.repName, row.repName) : by === "line" ? t(row.lineName, row.lineName) : t(`${row.teamName}, ${row.lineName}`, `${row.teamName}، ${row.lineName}`),
      note: by === "rep" ? t(`${row.areaName} · ${row.lineName}`, `${row.areaName} · ${row.lineName}`) : by === "region" ? people.named(row.teamManager) ?? DASH : null,
      zero: 0,
    };
    group.customers += row.customers;
    groups.set(key, group);
    groupOf.set(place(row), group);
  }
  for (const customer of zero?.customers ?? []) {
    const group = groupOf.get(place(customer));
    if (!group) throw new Error("A customer at zero belongs to no territory of the page.");
    group.zero += 1;
  }
  return zeroPotentialAnswer({ by, groups: [...groups.values()], href: ask.page(id), page: by === "line" ? "Potential Summary" : "Potential summary" });
}

const zeroPotential = (id: "zline" | "zreg" | "zrep", by: "line" | "region" | "rep"): Source => ({
  answer: (ask) => readZeroPotential(ask, id, by),
  may: (access) => mayReadCrm(access, async (viewer) => (await import("@/lib/phoenix-crm/server/potential-ranges")).canReadPotentialRanges(viewer)),
});

// ── the KPIs ────────────────────────────────────────────────────────────────────────────────────

export async function mayReadKpis(access: AccessContext): Promise<boolean> {
  const { canSeeDoctorCoverage } = await import("@/lib/crm/doctor-coverage-roles");
  return canSeeDoctorCoverage(access.role) && (await canAccess(access, "crm_visits"));
}

/** No figure at all in the month that was asked about. */
const noneIn = (ask: Ask, month: string, en: string, ar: string): FinoText => {
  const name = monthText(month, ask.today);
  return month === ask.today.slice(0, 7) ? t(`You have no ${en} this month yet.`, `لسه مفيش ${ar} ليك الشهر ده.`) : t(`You have no ${en} in ${name.en}.`, `مفيش ${ar} ليك في ${name.ar}.`);
};

/** `rep`: with the customers behind one rep, as the Frequency page reads them. "" is the only rep on the asker's own board. */
export const readBoard = async (ask: Ask, rep?: string) => {
  const { getKpisBoard } = await import("@/lib/crm/kpis-board");
  const board = await getKpisBoard({ access: ask.access, coverageDoctors: rep === undefined ? null : { rep: rep || null }, includeReports: false, month: ask.when ?? ask.today.slice(0, 7), todayIso: ask.today });
  if (board.scopeReason) throw new Error(board.scopeReason);
  return board;
};

/** One rep's frequency from the Frequency page's own list: to the rep, or to a manager when `rep` names whose it is. */
export async function frequencyFrom(input: { ask: Ask; board: KpisBoard; href: string; hrId?: string; list: KpiCoverageDetail | null; rep?: FinoText; tooNew: boolean }): Promise<FinoAnswer> {
  const { ask, board, href, list, rep } = input;
  const detail = await import("@/lib/crm/kpi-frequency-rep-detail");
  const summary = list && detail.kpiRepFrequencySummary(list);
  if (!list || !summary || summary.pct === null) {
    return rep
      ? noFigureAnswer({ body: t("It comes once customers with a class are on the list and in the plan.", "بتظهر لما يبقى فيه عملاء ليهم كلاس على اللستة وفي الخطة."), head: t(`${rep.en}: no frequency in ${monthText(board.month, ask.today).en}.`, `${rep.ar}: مفيش فريكونسي في ${monthText(board.month, ask.today).ar}.`), href, next: ["tfreq", "tcov"], page: "Frequency" })
      : noFigureAnswer({ body: t("It comes once customers with a class are on your list and in your plan.", "بتظهر لما يبقى فيه عملاء ليهم كلاس على لستتك وفي خطتك."), head: noneIn(ask, board.month, "frequency", "فريكونسي"), href, next: ["plan", "vis"], page: "Frequency" });
  }
  return frequencyAnswer({
    customers: detail.kpiFrequencyFirstSteps(list, ask.today, Number.POSITIVE_INFINITY).map(({ doctor, frequency, owed }) => ({
      asked: frequency.dueSoFar ?? frequency.required ?? 0,
      grade: doctor.grade,
      lastVisit: doctor.lastVisitDate,
      made: frequency.actual,
      name: doctor.name,
      owed,
    })),
    href,
    lift: detail.kpiOneMoreVisitLift(summary, detail.kpiShortDepths(list)),
    month: board.month,
    rep: rep && input.hrId ? { hrId: input.hrId, name: rep } : null,
    summary: { ...summary, pct: summary.pct },
    today: ask.today,
    tooNew: input.tooNew,
  });
}

// ── what waits in Phoenix CRM for a manager's decision ──────────────────────────────────────────

/** The Team tab's own four counts, each behind its own rule. A failed one says so and is never a zero. */
export async function readCrmQueues(access: AccessContext, href: string): Promise<FinoQueue[]> {
  if (!(await mayReadCrm(access, async (viewer) => (await crmAccess()).readsTeamReports(viewer)))) return [];
  // Not read is not empty: the page is named, and opening it asks for the fingerprint.
  if (await crmClosedOnThisPhone(access)) return [{ count: null, href, name: t("Phoenix CRM", "Phoenix CRM"), page: "Phoenix CRM" }];
  const [viewer, queues, asks] = await Promise.all([readViewer(access), import("@/lib/phoenix-crm/server/decision-queues"), import("@/lib/phoenix-crm/server/visit-asks")]);
  const seats = queues.phoenixCrmDecisionSeats(viewer);
  const reads: Array<{ count: () => Promise<number>; name: FinoText }> = [
    { count: () => queues.countPhoenixCrmWeeklyPlansWaitingForYou(seats, viewer.cairoToday), name: t("Reps' weekly plans", "خطط المندوبين") },
    { count: () => queues.countPhoenixCrmListRequestsWaitingForYou(seats), name: t("List requests", "طلبات اللستة") },
    { count: () => queues.countPhoenixCrmOffPlanVisitsWaitingForYou(seats), name: t("Visits outside the plan", "زيارات برا الخطة") },
    { count: () => asks.countVisitAsksWaitingForYou(viewer, viewer.isTestPersona), name: t("Questions about a visit", "أسئلة عن زيارة") },
  ];
  return Promise.all(
    reads.map(async ({ count, name }): Promise<FinoQueue> => {
      const queue = { href, name, page: "Phoenix CRM" };
      try {
        return { ...queue, count: await count() };
      } catch (error) {
        unreadable(`the Phoenix CRM queue "${name.en}"`, error);
        return { ...queue, count: null };
      }
    }),
  );
}

// ── one question, one page ──────────────────────────────────────────────────────────────────────

const RECORDED: Record<string, FinoText> = {
  attendance: t("Fingerprint", "بصمة"),
  correction: t("Correction by HR", "تصحيح من الـ HR"),
  day_record: t("Day record", "تسجيل يوم"),
  double_visit: t("Double visit", "زيارة مزدوجة"),
  excuse: t("Excuse", "إذن"),
  field_visit: t("Field work", "شغل فيلد"),
  holiday: t("Official holiday", "إجازة رسمية"),
  interview: t("Interview", "مقابلة"),
  outstation: t("Outstation trip", "مأمورية"),
  vacation: t("Leave", "إجازة"),
};

export const FIELD_SOURCES: Record<FinoFieldQuestionId, Source> = {
  clsa: { answer: readClassA, may: (access) => mayReadCrm(access, async (viewer) => (await crmAccess()).readsTeamReports(viewer) && viewer.scopeTerritories.length > 0) },
  dlc: {
    answer: async (ask) => {
      const [viewer, { getContactListView }, { countPhoenixCrmWaiting }, people] = await Promise.all([
        readViewer(ask.access),
        import("@/lib/crm/contact-lists/service"),
        import("@/lib/phoenix-crm/server/decision-queues"),
        loadPeople(ask.access),
      ]);
      const [view, crmWaiting] = await Promise.all([
        getContactListView(ask.access, {}),
        countPhoenixCrmWaiting("phoenix_crm_list_requests", "pending", false, viewer.scopeTerritories.map((seat) => seat.seatId), null, "reviewer"),
      ]);
      return listChangesAnswer({
        changes: view.waitingCompany.map((row) => ({ action: row.action, customer: row.doctorName, list: row.listType, manager: people.named(row.managerName), rep: people.named(row.repName) ?? t(row.repName, row.repName), since: cairoDay(row.createdAt) })),
        crmWaiting,
        href: ask.page("dlc"),
        today: ask.today,
      });
    },
    may: async (access) => isRole(access, ["SFE Manager", "Super Admin"]) && (await canAccess(access, "crm_contact_lists")) && (await canAccess(access, "phoenix_crm")),
  },
  doc: ownCrm(async (ask, viewer) => {
    const [customers, tallies, hours] = await Promise.all([readOwnCustomers(viewer), readTallies(viewer, viewer.ownTerritories), clinicHours(viewer, ask.today)]);
    return clinicsTodayAnswer({
      customers: customers.flatMap((row) => {
        const windows = row.places.flatMap((place) => hours.on(place.timings, hours.weekday));
        return windows.length ? [{ ...customerOf(row, tallies.get(row.id)?.lastVisitOn ?? null), windows }] : [];
      }),
      href: ask.page("doc"),
      today: ask.today,
    });
  }),
  far: {
    answer: async (ask) => {
      const [viewer, { FAR_VISIT_HOLDS_DECIDED_DAYS, loadFarVisitHolds }, people] = await Promise.all([readViewer(ask.access), import("@/lib/phoenix-crm/server/far-visit-safeguards"), loadPeople(ask.access)]);
      const holds = await loadFarVisitHolds(viewer);
      return farVisitsAnswer({
        days: FAR_VISIT_HOLDS_DECIDED_DAYS,
        href: ask.page("far"),
        today: ask.today,
        visits: holds.filter((hold) => hold.status !== "approved" && !hold.isTest).map((hold) => ({ customer: hold.customerName, day: hold.visitDate, rep: people.named(hold.repName) ?? DASH, territory: hold.territory })),
      });
    },
    may: (access) => mayReadCrm(access, async (viewer) => (await import("@/lib/phoenix-crm/server/far-visit-safeguards")).canDecideFarVisitHolds(viewer)),
  },
  freq: {
    answer: async (ask) => {
      const board = await readBoard(ask, "");
      const me = board.reps.find((row) => canonicalHrIdKey(row.agentHrId) === canonicalHrIdKey(ask.hrId));
      const list = me && board.coverageDetail?.repKey === me.coverageRepKey ? board.coverageDetail : null;
      return frequencyFrom({ ask, board, href: ask.page("freq"), list: list ?? null, tooNew: Boolean(me?.justStarted) });
    },
    may: mayReadKpis,
  },
  kpi: {
    answer: async (ask) => {
      const [board, { AM_CALL_RATE_TARGET, PM_CALL_RATE_TARGET }] = await Promise.all([readBoard(ask), import("@/lib/crm/call-rate")]);
      const me = board.reps.find((row) => canonicalHrIdKey(row.agentHrId) === canonicalHrIdKey(ask.hrId));
      if (!me) {
        return noFigureAnswer({ body: t("They come with your first visits in the field.", "بتظهر مع أول زيارات ليك في الفيلد."), head: noneIn(ask, board.month, "KPIs", "KPIs"), href: ask.page("kpi"), next: ["plan", "vis"], page: "KPIs" });
      }
      return myKpisAnswer({
        amNotAsked: Boolean(me.amNotAsked),
        amShare: me.amAttainmentPct,
        holidaysRead: board.holidaysComplete,
        href: ask.page("kpi"),
        month: board.month,
        pmShare: me.pmAttainmentPct,
        rates: { am: me.amRate, coverage: me.hasMeasurablePlan ? me.coveragePct : null, frequency: me.hasMeasurablePlan ? me.frequencyPct : null, pharmacies: me.pharmacyRate, pm: me.pmRate },
        targets: { am: AM_CALL_RATE_TARGET, coverage: board.coverageFloorPct, pm: PM_CALL_RATE_TARGET },
        today: ask.today,
        tooNew: Boolean(me.justStarted),
      });
    },
    may: mayReadKpis,
  },
  low: {
    answer: async (ask) => {
      const [board, { kpiTeamFigures, sumKpiTeamTotals }] = await Promise.all([readBoard(ask), import("@/lib/crm/kpis-board")]);
      const lines = new Map<string, typeof board.reps>();
      for (const row of board.reps) if (row.lineName) lines.set(row.lineName, [...(lines.get(row.lineName) ?? []), row]);
      return lowestLineAnswer({
        holidaysRead: board.holidaysComplete,
        href: ask.page("low"),
        lines: [...lines].sort(([a], [b]) => a.localeCompare(b)).map(([name, rows]) => {
          const totals = sumKpiTeamTotals(rows);
          const figures = kpiTeamFigures(totals, board.kpiRules ?? "legacy");
          const judged = board.kpiRules === "phoenix" ? totals.gradedDoctors : totals.plannedDoctors;
          return { am: figures.amRate, coverage: totals.plannedDoctors ? figures.coveragePct : null, frequency: judged ? figures.frequencyPct : null, name, pharmacies: figures.pharmacyRate, pm: figures.pmRate };
        }),
        month: board.month,
        today: ask.today,
      });
    },
    may: async (access) => isRole(access, ["SFE Manager", "Super Admin"]) && (await mayReadKpis(access)),
  },
  mycu: ownCrm(async (ask, viewer) => {
    const [customers, tallies] = await Promise.all([readOwnCustomers(viewer), readTallies(viewer, viewer.ownTerritories)]);
    return myCustomersAnswer({
      customers: customers.map((row) => ({ ...customerOf(row, tallies.get(row.id)?.lastVisitOn ?? null), thisMonth: tallies.get(row.id)?.thisMonth ?? 0 })),
      href: ask.page("mycu"),
      today: ask.today,
    });
  }),
  nval: {
    answer: async (ask) => {
      const [viewer, { loadValidationProgress }, people] = await Promise.all([readViewer(ask.access), import("@/lib/phoenix-crm/server/validation-progress"), loadPeople(ask.access)]);
      const report = await loadValidationProgress(viewer);
      return notValidatedAnswer({
        href: ask.page("nval"),
        reps: report.reps.filter((row) => !row.vacant).map((row) => ({ area: row.areaName, left: row.notValidated, line: row.lineName, manager: people.named(row.managerName), name: people.named(row.repName) ?? t(row.repName, row.repName), newStarter: row.newStarter, total: row.total })),
        vacantSeats: report.totals.vacantSeats,
      });
    },
    may: (access) => mayReadCrm(access, async (viewer) => (await import("@/lib/phoenix-crm/server/validation-progress")).canReadValidationProgress(viewer)),
  },
  nvis: { answer: readNationalYesterday, may: (access) => mayReadCrm(access, async (viewer) => (await crmAccess()).readsCalendar(viewer)) },
  place: {
    answer: async (ask) => {
      const [viewer, { loadValidationReviews }, people] = await Promise.all([readViewer(ask.access), import("@/lib/phoenix-crm/server/validation-reviews/queue"), loadPeople(ask.access)]);
      const { capped, rows } = await loadValidationReviews(viewer);
      return placeChecksAnswer({
        capped,
        href: ask.page("place"),
        places: rows.filter((row) => row.status === "pending" && !row.isTest).map((row) => ({ brick: row.brickName, customer: row.customerName, rep: people.named(row.repName) ?? DASH, since: cairoDay(row.createdAt) })),
        today: ask.today,
      });
    },
    may: (access) => mayReadCrm(access, async (viewer) => (await crmAccess()).readsTeamPlaceChecks(viewer)),
  },
  plan: ownCrm(async (ask, viewer) => {
    const day = ask.when ?? shiftDay(ask.today, 1);
    const [{ loadPlannedDay }, { loadPlannedActivitiesOn }, hours] = await Promise.all([import("@/lib/phoenix-crm/server/visits"), import("@/lib/phoenix-crm/server/plan-activities"), clinicHours(viewer, day)]);
    const [days, activities] = await Promise.all([
      Promise.all(viewer.ownTerritories.map((seat) => loadPlannedDay(seat.seatId, viewer.isTestPersona, day))),
      Promise.all(viewer.ownTerritories.map((seat) => loadPlannedActivitiesOn(seat.seatId, viewer.isTestPersona, day))),
    ]);
    return planAnswer({
      activities: activities.flat().map((row) => ({ halfDay: row.halfDay, name: t(row.activityLabel, AWAY_AR[row.activityLabel] ?? row.activityLabel) })),
      count: days.reduce((sum, { planned }) => sum + planned.customerIds.length, 0),
      day,
      href: ask.page("plan"),
      // Two territories are one person's day: a day that is not sent on either is said first.
      status: (["returned", "draft", "submitted", "approved"] as const).find((status) => days.some(({ planned }) => planned.status === status)) ?? null,
      stops: days.flatMap(({ stops }) =>
        stops.customers.map((row) => {
          const places = stops.placesByCustomer.get(String(row.id)) ?? [];
          return { brick: brickOf(places), id: String(row.id), list: word(row.list_type) ?? "", name: word(row.name) ?? "—", windows: places.flatMap((place) => hours.on(place.timings, hours.weekday)) };
        }),
      ),
      today: ask.today,
    });
  }),
  rank: {
    answer: async (ask) => {
      const [{ loadRankBoard }, { RANK_PILLARS }] = await Promise.all([import("@/lib/rep-ranks/server/read"), import("@/lib/rep-ranks/scoring")]);
      // The portal's own copy of the board: the office's carries figures a rep must never see.
      const board = await loadRankBoard({ audience: "portal", kind: "month", windowKey: ask.when ?? null });
      // The ranks keep an HR ID without its dash.
      const me = board.rows.find((row) => hrIdsMatch(row.hrIdKey, ask.hrId));
      if (!board.window || !me) {
        const month = ask.when && monthText(ask.when, ask.today);
        return noFigureAnswer({ body: t("It comes after your first days in the field.", "بييجي بعد أول أيام ليك في الفيلد."), head: month ? t(`You are not in the ranks of ${month.en}.`, `{إنت|إنتي} مش في ترتيب ${month.ar}.`) : t("You are not in the ranks yet.", "{إنت|إنتي} لسه مش في الترتيب."), href: ask.page("rank"), next: ["kpi", "plan"], page: "Phoenix Ranks" });
      }
      return rankAnswer({
        all: me.companyCount,
        href: ask.page("rank"),
        line: me.linePosition !== null && me.lineName ? { all: me.lineCount, name: me.lineName, position: me.linePosition } : null,
        month: board.window.from.slice(0, 7),
        measures: RANK_PILLARS.flatMap(({ key, label }) => {
          const score = me.pillars[key];
          return score !== null && FINO_RANK_MEASURES.includes(key) ? [{ key, label, score }] : [];
        }),
        position: me.companyPosition,
        reason: me.unrankedReason,
        today: ask.today,
      });
    },
    may: (access) => canAccess(access, "early_birds"),
  },
  rec: {
    answer: async (ask) => {
      const [{ getPrivateCalendarDayEvidence }, { summarizePrivateCalendarVisits }] = await Promise.all([import("@/lib/private-calendar/service"), import("@/lib/private-calendar/activity-kinds")]);
      const dates = ask.when ? [ask.when] : [ask.today, shiftDay(ask.today, -1)];
      const read = [...(await getPrivateCalendarDayEvidence(dates.map((date) => ({ date, employeeHrId: ask.hrId })))).values()];
      return recordedAnswer({
        days: dates.map((date) => {
          const day = read.find((entry) => entry.date === date);
          // A day with no entry was not read; it is never "nothing recorded".
          if (!day) throw new Error(`The private calendar did not answer for ${date}.`);
          // A plan is what was meant to happen, not a record of it.
          const items = day.items.filter((item) => item.source !== "plan");
          return {
            date,
            entries: items.filter((item) => !item.visitCounts).map((item) => ({ text: item.source === "vacation" ? "" : item.title, what: RECORDED[item.source] ?? t(item.sourceLabel, item.sourceLabel) })),
            unread: day.unreadableSources.map((source) => RECORDED[source]?.en ?? source),
            visits: summarizePrivateCalendarVisits(items).all,
          };
        }),
        href: ask.page("rec"),
        today: ask.today,
      });
    },
    may: async (access) => (await canAccess(access, "employee_profile")) && (await canAccess(access, "attendance")),
  },
  said: {
    answer: async (ask) => {
      const [viewer, { loadFieldHeardReport }] = await Promise.all([readViewer(ask.access), import("@/lib/phoenix-crm/server/insight-reports")]);
      const view = await loadFieldHeardReport(viewer, {});
      return heardAnswer({
        from: view.period.from,
        href: ask.page("said"),
        objections: view.totals.objections,
        products: view.byProduct.map((row) => ({ name: row.label, top: row.byObjection[0] ?? null, visits: row.visits })),
        to: view.period.to,
        today: ask.today,
      });
    },
    may: (access) => mayReadCrm(access, async (viewer) => (await crmAccess()).readsFieldHeardByProduct(viewer)),
  },
  tleave: {
    answer: async (ask) => {
      const [{ listOnVacationToday }, { canViewEmployeeLeaveRecord }, people] = await Promise.all([import("@/lib/vacation/on-vacation-today"), import("@/lib/vacation/service"), loadPeople(ask.access)]);
      const me = canonicalHrIdKey(ask.hrId);
      const rows = (await listOnVacationToday(ask.today)).filter((row) => canonicalHrIdKey(row.hrId) !== me);
      const mine = await Promise.all(rows.map((row) => canViewEmployeeLeaveRecord(ask.access, row.hrId)));
      return teamLeaveAnswer({
        href: ask.page("tleave"),
        people: rows.filter((_, index) => mine[index]).map((row) => ({ lastDay: row.endDate, part: row.dayPartLabel, who: people.who(row.hrId, { name: row.name }) })),
        today: ask.today,
      });
    },
    may: async (access) => isRole(access, ["District Manager", "National Sales Manager", "Regional Manager"]) && (await canAccess(access, "leave")),
  },
  tpot: {
    answer: async (ask) => {
      const [viewer, { loadPotentialDashboard }, { readPotentialQuery }, people] = await Promise.all([
        readViewer(ask.access),
        import("@/lib/phoenix-crm/server/potential-dashboard"),
        import("@/lib/phoenix-crm/potential-dashboard-rules"),
        loadPeople(ask.access),
      ]);
      const { territories } = await loadPotentialDashboard(viewer, readPotentialQuery({}));
      if (!territories) throw new Error("The potential board answered without its territories.");
      return withoutPotentialAnswer({
        href: ask.page("tpot"),
        reps: territories.flatMap((row) => (row.repName === null ? [] : [{ area: row.areaName, customers: row.customers, line: row.lineName, manager: people.named(row.teamManager), name: people.named(row.repName) ?? t(row.repName, row.repName), without: row.customers - row.filled }])),
        vacant: territories.filter((row) => row.repName === null).length,
      });
    },
    may: (access) => mayReadCrm(access, async (viewer) => (await import("@/lib/phoenix-crm/server/customer-potential-board")).canReadPotentialBoard(viewer)),
  },
  tvis: { answer: readTeamYesterday, may: (access) => mayReadCrm(access, async (viewer) => (await crmAccess()).readsRegionOrDistrictReports(viewer)) },
  vis: ownCrm(async (ask, viewer) => {
    const [customers, tallies] = await Promise.all([readOwnCustomers(viewer), readTallies(viewer, viewer.ownTerritories)]);
    // Pharmacies have no monthly number to reach, so they are left out, and said to be.
    const doctors = customers.filter((row) => row.list === "AM" || row.list === "PM");
    return stillToVisitAnswer({
      customers: doctors.filter((row) => !tallies.get(row.id)?.thisMonth).map((row) => customerOf(row, tallies.get(row.id)?.lastVisitOn ?? null)),
      href: ask.page("vis"),
      today: ask.today,
      total: doctors.length,
    });
  }),
  zline: zeroPotential("zline", "line"),
  zreg: zeroPotential("zreg", "region"),
  zrep: zeroPotential("zrep", "rep"),
};
