/**
 * Where the HR seats' answers about the people on record: the chart, their files, leavers, probation, devices, requests
 * to HR come from: each page's own gate and its own loader. Server only. Pay stands on some of these records (a
 * resignation, a device, the insurance) and is never handed on. A press looks its code up again in the page's own rows.
 */
import { canAccess, type AccessContext, type PermissionAction, type PermissionResource } from "@/lib/auth/permissions";
import { isPageFencedForRole } from "@/lib/auth/seat-page-fences";
import type { BusinessCardEmployee } from "@/lib/business-cards/service";
import type { RepHeadwindRow } from "@/lib/devices/headwind/fleet";
import { canonicalHrIdKey } from "@/lib/hr-id";
import type { OrganogramReportRow } from "@/lib/reports/vacancies";

import { type FinoWho, t } from "../answers.ts";
import type { Drill } from "../marketing/press.ts";
import { cairoDay, inPortal, loadPeople, type Ask, type People, type Source } from "../people.ts";
import type { FinoText } from "../types.ts";
import { jobText, monthText, shiftDay } from "../words.ts";

import {
  allProbationAnswer,
  areaHomesAnswer,
  badgePeopleAnswer,
  badgesAnswer,
  type CardGap,
  cardGapsAnswer,
  cardRequestsAnswer,
  chartUnderAnswer,
  coverChangesAnswer,
  decisionGapsAnswer,
  deskTodayAnswer,
  devicesAnswer,
  directoryAnswer,
  fieldTeamsAnswer,
  helpRequestsAnswer,
  hiringFilesAnswer,
  leaverMailboxesAnswer,
  lineOfPeopleAnswer,
  managerTeamAnswer,
  newMailboxesAnswer,
  openExitsAnswer,
  type OpenThing,
  outcomesAnswer,
  personPapersAnswer,
  playStoreAnswer,
  printedFormsAnswer,
  type ProbationCase,
  probationCaseAnswer,
  probationNoCaseAnswer,
  probationRulesAnswer,
  recordOfManagerAnswer,
  recordSubjectsAnswer,
  repTabletsAnswer,
  repVisitsAnswer,
  retentionAnswer,
  type Seat,
  SHOWN,
  type TabletGap,
  type TabletRow,
  tabletsSilentAnswer,
  whereToLiveAnswer,
  wholeChartAnswer,
} from "./records-answers.ts";
import type { RecordsQuestionId } from "./records-questions.ts";

/** Every page here is on the admin side; the portal has its own copy of some, for other seats. */
const gate = (resource: PermissionResource, action: PermissionAction = "read") => async (access: AccessContext) => !inPortal(access) && (await canAccess(access, resource, action));

const keyOf = (hrId: string | null | undefined): string => canonicalHrIdKey(hrId) || "";
const nameIn = (people: People, hrId: string | null | undefined, name?: string | null): FinoText | null => {
  const who = people.who(hrId, { name }).name;
  return who.en === "—" ? null : who;
};
const groupBy = <Row,>(rows: readonly Row[], of: (row: Row) => string): Map<string, Row[]> => {
  const groups = new Map<string, Row[]>();
  for (const row of rows) groups.set(of(row), [...(groups.get(of(row)) ?? []), row]);
  return groups;
};

// ── the Talent Acquisition seat's overview ──────────────────────────────────────────────────────

/** The page's own task line ends "code · name"; a request's code is never printed. */
const withoutCodes = (text: string) => text.split(" · ").filter((part) => !/^[A-Z][A-Z0-9]*(-[A-Z0-9]+)+$/.test(part.trim())).join(", ");

async function readDesk(ask: Ask) {
  const overview = await (await import("@/lib/hr/talent-acquisition-overview")).getTalentAcquisitionOverview(ask.access);
  if (!overview) throw new Error("The overview was not built for this seat.");
  const { interviews, nowMinutes } = overview.today;
  return deskTodayAnswer({
    href: ask.page("eover"),
    interviews: [...interviews]
      .sort((a, b) => Number(a.startMinutes + a.durationMinutes <= nowMinutes) - Number(b.startMinutes + b.durationMinutes <= nowMinutes) || a.startMinutes - b.startMinutes)
      .map((row) => ({ candidate: row.candidateName, job: jobText(row.jobTitle), start: row.startMinutes })),
    joiners: overview.joiners.rows.map((row) => ({ day: row.dateKey, job: row.title, name: row.name })),
    tasks: overview.tasks.map((task) => ({
      count: task.count,
      // The page keeps the days a thing waits as its sort key, and leaves the age empty where there is none.
      items: task.items.map((item) => ({ days: item.age === null ? null : item.sortKey, detail: withoutCodes(item.meta), name: item.name })),
      key: task.key,
    })),
    today: ask.today,
    unread: overview.unavailableSources,
  });
}

// ── everybody who works here ────────────────────────────────────────────────────────────────────

async function readDirectory(ask: Ask) {
  const [{ getEmployeeDirectory, isActiveDirectoryEmployee }, { filterEmployeeDirectoryForAccess }, people] = await Promise.all([import("@/lib/employees/employee-directory"), import("@/lib/auth/permissions"), loadPeople(ask.access)]);
  const { employees } = filterEmployeeDirectoryForAccess(await getEmployeeDirectory(), ask.access);
  const here = employees.filter(isActiveDirectoryEmployee).sort((a, b) => (b.hireDate ?? "").localeCompare(a.hireDate ?? ""));
  if (!here.length) throw new Error("The employee directory named nobody.");
  const lines = [...groupBy(here, (row) => String(row.lineId ?? "none"))].sort((a, b) => b[1].length - a[1].length);
  const one = (row: (typeof here)[number]) => ({ area: row.areaName, joined: row.hireDate?.slice(0, 10) ?? null, who: people.who(row.hrId, { job: row.jobTitle, name: row.displayName }) });
  return { lines, one, total: here.length };
}

const linePress: Drill = async (ask, code) => {
  const { lines, one } = await readDirectory(ask);
  const found = lines.find(([line]) => line === code);
  return found ? lineOfPeopleAnswer({ href: ask.page("edir"), line: found[1][0].lineName, people: found[1].map(one), today: ask.today }) : null;
};

// ── the field force ─────────────────────────────────────────────────────────────────────────────

async function readFieldForce(ask: Ask) {
  const [{ getEmployeeDirectoryRows }, { resolveEmployee360VisibleRows }, people] = await Promise.all([import("@/lib/employees/employee-directory"), import("@/lib/employee-360/access"), loadPeople(ask.access)]);
  const active = await getEmployeeDirectoryRows({ includeInactive: false });
  const rows = await resolveEmployee360VisibleRows(active, ask.access);
  return { lines: new Map(active.map((row) => [keyOf(row.hrId), row.lineName])), people, rows };
}
const isRep = (job: string | null) => /medical representative/i.test(job ?? "");
const NO_MANAGER = "none";

const fieldPress: Drill = async (ask, code) => {
  const [level, key] = [code.slice(0, 2), code.slice(2)];
  const { people, rows } = await readFieldForce(ask);
  if (level === "m:") {
    const theirs = rows.filter((row) => (keyOf(row.managerHrId) || NO_MANAGER) === key);
    if (!theirs.length) return null;
    return managerTeamAnswer({
      href: ask.page("eteam"),
      manager: key === NO_MANAGER ? t("No manager written", "من غير مدير مكتوب") : people.who(theirs[0].managerHrId, { name: theirs[0].managerName }).name,
      people: theirs.map((row) => ({ area: row.areaName, code: isRep(row.jobTitle) && keyOf(row.hrId) ? `p:${keyOf(row.hrId)}` : null, line: row.lineName, who: people.who(row.hrId, { job: row.jobTitle, name: row.displayName }) })),
    });
  }
  const row = level === "p:" ? rows.find((entry) => keyOf(entry.hrId) === key) : undefined;
  if (!row || !isRep(row.jobTitle)) return null;
  const [{ getEmployee360Summary }, { resolvePeriod }] = await Promise.all([import("@/lib/employee-360/service"), import("@/lib/employee-360/period")]);
  const month = await getEmployee360Summary(row.hrId, resolvePeriod({ preset: "thisMonth" }).current, ask.access);
  return repVisitsAnswer({
    area: row.areaName,
    figures: month.isMapped ? { activeDays: month.activeDays, am: month.amVisits, customers: month.distinctCustomers, doubles: month.doublesReceived, pharmacies: month.pharmacyVisits, pm: month.pmVisits } : null,
    href: ask.page("eteam"),
    line: row.lineName,
    manager: nameIn(people, row.managerHrId, row.managerName),
    month: monthText(ask.today.slice(0, 7), ask.today),
    who: people.who(row.hrId, { job: row.jobTitle, name: row.displayName }),
  });
};

// ── performance record ──────────────────────────────────────────────────────────────────────────

/** The most rows one read of the visits gives, as Employee 360 asks for them. */
const VISITS_READ = 8000;
/** The most weeks of plans one read gives. */
const PLAN_WEEKS = 13;

/**
 * The visits of the running month and the two before it, or from the day the manager joined, by the functions the
 * record counts them with. The whole record takes over a minute (its sales, and every other manager to compare with).
 */
const recordPress: Drill = async (ask, code) => {
  const [{ listPerformanceRecordSubjects }, people] = await Promise.all([import("@/lib/performance-record/subjects"), loadPeople(ask.access)]);
  const subject = (await listPerformanceRecordSubjects()).find((row) => keyOf(row.hrId) === code);
  if (!subject) return null;
  const [{ CRM_DOUBLE_VISIT_TYPE_CODES, queryVisitsLimited }, { isPhoenixNativeVisitRow }, { conductedDoubleVisitFigures, leaderVisitFigures }, { loadManagerVisitDetails }, { managerPlanAdherence }, { shapeManagerPlanCompliance }, { cairoBusinessDay }] = await Promise.all([
    import("@/lib/crm/reads"),
    import("@/lib/crm/phoenix-team-starts"),
    import("@/lib/employee-360/deep-service"),
    import("@/lib/phoenix-crm/server/manager-visit-details"),
    import("@/lib/phoenix-crm/server/manager-plan-readers"),
    import("@/lib/employee-360/crm-insights"),
    import("@/lib/phoenix-crm/calendar"),
  ]);
  const start = `${shiftDay(`${shiftDay(`${ask.today.slice(0, 7)}-01`, -1).slice(0, 7)}-01`, -1).slice(0, 7)}-01`;
  const first = subject.hireDate && subject.hireDate > start ? subject.hireDate : start;
  type Row = { agent_hr_id: string | null; agent_name: string | null; ampm?: string | null; comment: string | null; crm_visit_id?: number | null; double2_hr_id?: string | null; source?: string | null; speciality?: string | null; visit_date: string | null; visit_type: number | null; visit_type_description: string | null };
  const [visits, older, weeks] = await Promise.all([
    loadManagerVisitDetails({ end: ask.today, managerHrIds: [subject.hrId], productManagerSlot: true, start: first }),
    queryVisitsLimited<Row>({
      collapseDoubleVisits: true,
      columns: "agent_hr_id, agent_name, crm_visit_id, double2_hr_id, visit_date, visit_type, visit_type_description, comment, contact_name, customer_name, ampm, speciality, source, is_unplanned",
      dateFrom: first,
      dateTo: ask.today,
      doubleHrIds: [subject.hrId],
      kpiOnly: true,
      limit: VISITS_READ,
      visitTypes: CRM_DOUBLE_VISIT_TYPE_CODES,
    }),
    managerPlanAdherence(subject.hrId, { cairoToday: ask.today, visitDay: cairoBusinessDay(new Date()) }, PLAN_WEEKS),
  ]);
  if (older.length >= VISITS_READ) throw new Error("There are more double visits than one read gives.");
  const figures = leaderVisitFigures(visits);
  const all = conductedDoubleVisitFigures(older, figures);
  if (!all) throw new Error("The visits could not be counted.");
  const rides = groupBy(visits.filter((visit) => visit.source === "ride_along"), (visit) => keyOf(visit.withPeople[0]?.hrId));
  const rows = groupBy(older.filter((row) => !isPhoenixNativeVisitRow(row)), (row) => keyOf(row.agent_hr_id));
  const partners = [...new Set([...rides.keys(), ...rows.keys()])].flatMap((key) => {
    const [own, old] = [rides.get(key) ?? [], rows.get(key) ?? []];
    const counted = conductedDoubleVisitFigures(old, leaderVisitFigures(own));
    return counted?.total ? [{ name: key ? nameIn(people, key, own[0]?.withPeople[0]?.name ?? old[0]?.agent_name) : null, split: counted.split, total: counted.total }] : [];
  });
  const plan = shapeManagerPlanCompliance({ from: first, shortened: false, to: ask.today, weeks });
  return recordOfManagerAnswer({
    days: all.days,
    doubles: all.split,
    from: first,
    href: ask.page("erec"),
    own: figures.ownSingle.split,
    partners: partners.sort((a, b) => b.total - a.total),
    planKept: plan.state === "data" ? plan.value.totals.keptPct : null,
    to: ask.today,
    today: ask.today,
    waiting: all.awaitingValidation,
    who: people.who(subject.hrId, { job: subject.jobTitle, name: subject.name }),
  });
};

// ── the chart ───────────────────────────────────────────────────────────────────────────────────

async function readChart(ask: Ask) {
  const [{ getOrganogramReport }, people] = await Promise.all([import("@/lib/reports/organogram"), loadPeople(ask.access)]);
  const report = await getOrganogramReport(ask.access, { mode: "company" });
  if (report.diagnostic) throw new Error(`The organogram could not be read: ${report.diagnostic.message}`);
  const rows = report.organogramRows;
  return { people, rows, seats: new Map(rows.map((row) => [keyOf(row.hrId), row])), team: groupBy(rows.filter((row) => keyOf(row.managerHrId)), (row) => keyOf(row.managerHrId)) };
}
/** An empty seat carries the seat's own code where a person has an HR ID; it is a key here, and is never printed. */
const seatOf = (people: People, row: OrganogramReportRow): Seat => ({
  area: row.areaName,
  job: jobText(row.jobTitle ?? row.positionTitle),
  line: row.ownLineName ?? row.lineName,
  offerOut: Boolean(row.pendingOffer),
  who: row.type === "employee" ? people.who(row.hrId, { job: row.jobTitle, name: row.displayName }) : null,
});

const chartPress: Drill = async (ask, code) => {
  const { people, seats, team } = await readChart(ask);
  const [manager, theirs] = [seats.get(code), team.get(code)];
  if (!manager || !theirs) return null;
  const above = seats.get(keyOf(manager.managerHrId));
  return chartUnderAnswer({
    above: above ? seatOf(people, above).who?.name ?? t("an empty seat", "مكان فاضي") : nameIn(people, manager.managerHrId, manager.managerName),
    href: ask.page("echart"),
    manager: seatOf(people, manager),
    team: theirs.map((row) => ({ ...seatOf(people, row), code: team.has(keyOf(row.hrId)) ? keyOf(row.hrId) : null })),
  });
};

// ── territory management ────────────────────────────────────────────────────────────────────────

async function readVacantAreas(ask: Ask) {
  const [{ loadHiringMap }, { loadTerritoryFilters, loadTerritoryMap }] = await Promise.all([import("@/lib/territory-management/hiring-map"), import("@/lib/territory-management/service")]);
  const [hiring, { lines }] = await Promise.all([loadHiringMap(ask.access), loadTerritoryFilters(null, ask.access)]);
  // The area of a district manager's seat is not where they work, so only the reps' seats have a home to find.
  const seats = hiring.areas.flatMap((area) => area.seats.filter((seat) => isRep(seat.title)).map((seat) => ({ area, line: lines.find((line) => line.lineName === seat.lineName), seat })));
  const maps = new Map(
    await Promise.all(
      lines.map(async (line) => {
        const areaCodes = [...new Set(seats.filter((row) => row.line?.lineCode === line.lineCode).map((row) => row.area.areaCode))];
        const map = areaCodes.length ? await loadTerritoryMap({ access: ask.access, areaCodes, lineCode: line.lineCode }) : null;
        // The page's reader answers an empty map when the bricks could not be read.
        if (map && !map.areas.length) throw new Error(`The map of ${line.lineName} came back empty.`);
        return [line.lineCode, map] as const;
      }),
    ),
  );
  const areas = seats.map(({ area, line, seat }) => {
    const map = line ? maps.get(line.lineCode) ?? null : null;
    const cluster = map?.areas.find((row) => row.areaCode === area.areaCode);
    return { area: area.areaName, cluster, code: `${line?.lineCode ?? "none"}:${area.areaCode}:${seat.seatId}`.toLowerCase(), homes: map?.residence.find((row) => row.areaCode === area.areaCode)?.options ?? [], line: seat.lineName, manager: seat.managerName, offerOut: seat.offerOut };
  });
  return { areas, withoutArea: hiring.openSeats - seats.length };
}

const areaPress: Drill = async (ask, code) => {
  const found = (await readVacantAreas(ask)).areas.find((row) => row.code === code);
  if (!found) return null;
  return areaHomesAnswer({
    area: found.area,
    bricks: found.cluster?.totalCount ?? 0,
    href: ask.page("eterr"),
    line: found.line,
    manager: found.manager,
    notOnMap: (found.cluster?.totalCount ?? 0) - (found.cluster?.locatedCount ?? 0),
    offerOut: found.offerOut,
    options: found.homes.map((home) => ({ averageKm: home.averageKm, brick: home.brickName, farthest: home.farthestBrickName, farthestKm: home.farthestKm })),
  });
};

// ── leavers ─────────────────────────────────────────────────────────────────────────────────────

const YEAR = 365;

async function readExits(ask: Ask) {
  const [{ getResignationsDashboardData }, { isDeclinedOfferResignation, selectOpenResignations }, { getDeviceRegisterData }, { getMailboxOffboardingDashboardData }, people] = await Promise.all([
    import("@/lib/resignations/service"),
    import("@/lib/resignations/view-model"),
    import("@/lib/devices/service"),
    import("@/lib/mailbox-offboarding/service"),
    loadPeople(ask.access),
  ]);
  // The page's own device read hides a failure behind "nothing held", so the register itself is asked: it throws.
  const [data, register, mailboxes] = await Promise.all([getResignationsDashboardData(ask.access), getDeviceRegisterData(), getMailboxOffboardingDashboardData()]);
  const holding = new Set(register.devices.filter((device) => device.holderHrId).map((device) => keyOf(device.holderHrId)));
  const mailOpen = new Set([...mailboxes.tasks.filter((task) => task.status === "pending" || task.status === "in_progress"), ...mailboxes.awaiting].map((row) => keyOf(row.employeeHrId)));
  const open = new Set(selectOpenResignations(data.records).map((record) => record.id));
  const here = new Set(data.employees.map((employee) => keyOf(employee.value)));
  // Somebody who turned the offer down never worked here; a cancelled or refused resignation is no exit.
  const exits = data.records.filter((record) => !isDeclinedOfferResignation(record) && (open.has(record.id) || (record.status === "completed" && !here.has(keyOf(record.employeeHrId)))));
  return openExitsAnswer({
    exits: exits.flatMap((record) => {
      const [key, lastDay] = [keyOf(record.employeeHrId), record.effectiveDate.slice(0, 10)];
      const working = lastDay >= ask.today;
      const things: OpenThing[] = [
        ...(record.status === "submitted" || record.status === "under_review" ? ["decide" as const] : []),
        ...(record.status === "approved" ? ["close" as const] : []),
        ...(holding.has(key) ? ["device" as const] : []),
        ...(mailOpen.has(key) ? ["mailbox" as const] : []),
      ];
      return things.length ? [{ lastDay: lastDay || null, open: things, working, who: people.who(record.employeeHrId, { job: record.jobTitle, name: record.employeeName }) }] : [];
    }),
    href: ask.page("eexit"),
    stoppedPay: data.payrollCandidates.length,
    today: ask.today,
  });
}

async function readRetention(ask: Ask) {
  const [{ getRetentionDashboardData }, { peopleWhoWorked }, { getEmployeeDirectoryRows }, people] = await Promise.all([import("@/lib/retention/service"), import("@/lib/retention/leaving"), import("@/lib/employees/employee-directory"), loadPeople(ask.access)]);
  const [data, rows] = await Promise.all([getRetentionDashboardData(ask.access), getEmployeeDirectoryRows({ includeInactive: true })]);
  if (!data.schemaReady) throw new Error("The retention register is not set up.");
  const talked = new Set(data.conversations.filter((row) => row.kind === "exit").map((row) => keyOf(row.employeeHrId)));
  const since = shiftDay(ask.today, -YEAR);
  const newest = new Map(data.conversations.map((row) => [keyOf(row.employeeHrId), row]).reverse() as Array<[string, (typeof data.conversations)[number]]>);
  const left = new Set(rows.filter((row) => row.lastWorkingDate && row.lastWorkingDate.slice(0, 10) < ask.today).map((row) => keyOf(row.hrId)));
  return retentionAnswer({
    followUps: data.conversations.filter((row) => row.followUpAction && !row.followUpDoneAt).map((row) => ({ due: row.followUpDue, late: row.followUpOverdue, who: people.who(row.employeeHrId, { job: row.jobTitle, name: row.employeeName }) })),
    href: ask.page("eretn"),
    // Who really worked here and left, by the rule of the page beside this one (When People Leave).
    noTalk: peopleWhoWorked(rows, ask.today)
      .people.flatMap((row) => (row.leftOn && row.leftOn >= since && row.leftOn < ask.today && !talked.has(keyOf(row.hrId)) ? [{ lastDay: row.leftOn, who: people.who(row.hrId, { job: row.jobTitle, name: row.name }) }] : []))
      .sort((a, b) => b.lastDay.localeCompare(a.lastDay)),
    risks: [...newest.values()].filter((row) => row.retentionRisk === "high" && !left.has(keyOf(row.employeeHrId))).map((row) => ({ by: nameIn(people, row.conductedBy, row.conductedByName), day: row.conductedOn, who: people.who(row.employeeHrId, { job: row.jobTitle, name: row.employeeName }) })),
    talks: data.conversations.length,
    today: ask.today,
  });
}

// ── badges ──────────────────────────────────────────────────────────────────────────────────────

async function readBadges() {
  const { passes, people } = await (await import("@/lib/badges/training-passes")).loadTrainingPassesView();
  const groups = [...groupBy(passes, (row) => `${row.trainingTitle}|${row.passedOn}`).values()];
  const holders = new Set(passes.map((row) => row.personName));
  return { groups, holders, none: people.filter((person) => !holders.has(person.name)), passes };
}

const badgePress: Drill = async (ask, code) => {
  const [{ groups, none }, people] = await Promise.all([readBadges(), loadPeople(ask.access)]);
  const base = { href: ask.page("ebadge"), today: ask.today };
  if (code === "none") return none.length ? badgePeopleAnswer({ ...base, day: null, people: none.map((one) => people.who(one.hrId, { job: one.jobTitle, name: one.name })), title: null }) : null;
  const group = groups.find((rows) => rows.some((row) => row.id === code));
  if (!group) return null;
  return badgePeopleAnswer({ ...base, day: group[0].passedOn || null, people: group.map((row) => ({ job: jobText(row.jobTitle), name: people.named(row.personName) ?? t(row.personName, row.personName) })), title: group[0].trainingTitle });
};

// ── devices ─────────────────────────────────────────────────────────────────────────────────────

const modelOf = (row: { manufacturer: string | null; model: string | null }) => [row.manufacturer, row.model].map((part) => part?.trim()).filter(Boolean).join(" ");

/** The company's tablet server, as both tablet pages read it. Null where it is not connected, as the pages say. */
async function readTablets(ask: Ask) {
  const { isHeadwindConfigured } = await import("@/lib/devices/headwind/auth");
  if (!isHeadwindConfigured()) return null;
  const [{ getHeadwindFleet }, dashboard, { TABLET_NO_FIX_LIMIT_HOURS }, people] = await Promise.all([import("@/lib/devices/headwind/fleet"), import("@/lib/devices/headwind/dashboard"), import("@/lib/devices/headwind/fleet-watch"), loadPeople(ask.access)]);
  const fleet = await getHeadwindFleet();
  const target = dashboard.fleetLauncherTarget(fleet.rows);
  const now = Date.now();
  const holderOf = (row: RepHeadwindRow): FinoWho | null => {
    const name = people.named(row.holderName);
    return name ? { href: null, job: jobText(row.holderJobTitle), name } : null;
  };
  const tablets = fleet.rows.map((row): TabletRow => {
    const set = dashboard.tabletSetupReadiness(row, { launcherTarget: target });
    const gaps: TabletGap[] = [
      ...(set.inCustody === false ? ["custody" as const] : []),
      ...(set.simRecorded === false ? ["sim" as const] : []),
      ...(set.launcherCurrent ? [] : ["app" as const]),
      ...(set.locationReported ? [] : ["location" as const]),
      ...(set.screenIdReported ? [] : ["screen" as const]),
    ];
    const seen = row.lastContactAt ? Date.parse(row.lastContactAt) : Number.NaN;
    return {
      battery: row.batteryLevel,
      charging: row.batteryCharging === true,
      gaps,
      model: modelOf(row),
      reserved: Boolean(row.placeholderName),
      seen: Number.isFinite(seen) ? cairoDay(row.lastContactAt!) : null,
      silent: !Number.isFinite(seen) || now - seen > TABLET_NO_FIX_LIMIT_HOURS * 3_600_000,
      who: holderOf(row),
    };
  });
  return { low: dashboard.DASHBOARD_LOW_BATTERY, online: dashboard.summarizeFleet(fleet.rows, now).online, quietDays: TABLET_NO_FIX_LIMIT_HOURS / 24, registerRead: !fleet.registerError, tablets };
}

// ── papers and cards ────────────────────────────────────────────────────────────────────────────

async function readFiles(ask: Ask) {
  const [service, signal, people] = await Promise.all([import("@/lib/hiring-documents/service"), import("@/lib/hiring-documents/readiness-signal"), loadPeople(ask.access)]);
  const data = service.filterHiringDocumentsForAccess(await service.getHiringDocumentsDashboard(), ask.access);
  if (!data.documents.length) throw new Error("The list of hiring papers came back empty.");
  return { ...data, people, signal };
}

const filePress: Drill = async (ask, code) => {
  const { documents, employees, people, signal } = await readFiles(ask);
  const employee = employees.find((row) => keyOf(row.hrId) === code);
  if (!employee) return null;
  return personPapersAnswer({
    href: ask.page("edocs"),
    papers: signal.hiringDocumentsFor(documents, employee).map((document) => {
      const entry = employee.documents[document.id] ?? { dueDate: null, fileCount: 0, status: "pending" as const };
      return { due: entry.dueDate, name: document.name, state: signal.hiringDocumentSignal(entry) };
    }),
    today: ask.today,
    who: people.who(employee.hrId, { job: employee.jobTitle, name: employee.fullName }),
  });
};

/** Printed for one person and nobody else's business: only that a paper was printed is said. */
const PRIVATE_PAPERS = new Set(["absenceWarning", "deemedResignation", "disciplinaryPenalty", "disciplinaryWarning", "healthInsuranceAuthorization", "hospitalAuthorization", "maternityCompensation", "salaryAdjustment", "sickLeaveSheet"]);
/** The most prints the register gives at once. */
const PRINTS = 200;

async function readPrints(ask: Ask) {
  const [{ listRecentPaperIssues }, { paperIssuesForViewer }, { DOCUMENT_TEMPLATE_VERSIONS }, people] = await Promise.all([
    import("@/lib/hiring-pack/paper-register-store"),
    import("@/lib/hiring-pack/paper-access"),
    import("@/lib/hiring-pack/template-registry"),
    loadPeople(ask.access),
  ]);
  const issues = await listRecentPaperIssues(PRINTS);
  if (!issues) throw new Error("The register of printed forms could not be read.");
  const rows = paperIssuesForViewer(ask.access, issues);
  const weekAgo = shiftDay(ask.today, -6);
  const arabic = new Map(DOCUMENT_TEMPLATE_VERSIONS.filter((version) => version.status === "current").map((version) => [String(version.document), version.labelAr]));
  return printedFormsAnswer({
    atLeast: issues.length === PRINTS && cairoDay(issues[issues.length - 1].issuedAt) >= weekAgo,
    href: ask.page("eforms"),
    papers: rows.slice(0, SHOWN).map((row) => ({
      by: nameIn(people, row.issuedByHrId),
      day: cairoDay(row.issuedAt),
      for: people.who(row.hrId, { name: row.subjectName }).name,
      paper: PRIVATE_PAPERS.has(row.document) ? null : t(row.documentLabel, arabic.get(row.document) ?? row.documentLabel),
    })),
    today: ask.today,
    week: rows.filter((row) => cairoDay(row.issuedAt) >= weekAgo).length,
  });
}

const cardGaps = ({ fields }: BusinessCardEmployee): CardGap[] => [...(fields.title.trim() ? [] : ["title" as const]), ...(fields.mobile.trim() ? [] : ["mobile" as const]), ...(fields.lineArea.trim() ? [] : ["area" as const])];

// ── probation ───────────────────────────────────────────────────────────────────────────────────

async function readCases(ask: Ask): Promise<{ cases: ProbationCase[]; people: People }> {
  const [{ getProbationDashboard }, { getSupabaseAdmin }, people] = await Promise.all([import("@/lib/probation/intelligence/dashboard"), import("@/lib/supabase/server"), loadPeople(ask.access)]);
  const [dashboard, ...probes] = await Promise.all([
    getProbationDashboard(),
    // The page counts an evaluation it could not read as one nobody gave, so its three tables are asked beside it.
    ...["probation_dv_days", "probation_feedback", "probation_assessments"].map((table) => getSupabaseAdmin().from(table).select("case_id").limit(1)),
  ]);
  const failed = probes.find((probe) => probe.error);
  if (failed?.error) throw new Error(`The evaluations could not be read: ${failed.error.message}`);
  const cases = dashboard.rows.map((row): ProbationCase => ({
    code: keyOf(row.employeeHrId),
    done: row.dvFeedbackCompleted,
    hr: row.hrStatus === "submitted",
    joined: row.hireDate?.slice(0, 10) ?? null,
    late: row.feedbackOverdue,
    left: row.daysRemaining,
    line: row.lineName,
    manager: row.managerName ? people.named(row.managerName) : null,
    needed: row.dvRequired,
    ready: row.decisionReady,
    score: row.finalScore ?? row.provisionalScore,
    sfe: row.sfeStatus === "submitted",
    who: people.who(row.employeeHrId, { job: row.jobTitle, name: row.employeeName }),
  }));
  return { cases, people };
}

const readTracker = async (ask: Ask) => (await import("@/lib/probation/service")).getProbationTrackerRows(ask.access);

const casePress = (id: "eprob" | "eready", page: string): Drill => async (ask, code) => {
  const { cases, people } = await readCases(ask);
  const found = cases.find((row) => row.code === code);
  if (found && id === "eready") return probationCaseAnswer({ back: id, found, href: ask.page(id), page, today: ask.today });
  if (id === "eready") return null;
  const row = (await readTracker(ask)).find((entry) => keyOf(entry.hr_id) === code);
  if (!row) return null;
  if (found) return probationCaseAnswer({ back: id, found, href: ask.page(id), page, today: ask.today });
  return probationNoCaseAnswer({ area: row.area_name || null, ends: row.probation_end_date, href: ask.page(id), joined: row.hire_date || null, line: row.line_name || null, manager: nameIn(people, row.manager_hr_id, row.manager_name), overdue: Boolean(row.overdue_decision), today: ask.today, who: people.who(row.hr_id, { job: row.job_title, name: row.full_name }) });
};

// ── one question, one page ──────────────────────────────────────────────────────────────────────

export const RECORDS_SOURCES: Record<RecordsQuestionId, Source> = {
  ebadge: {
    answer: async (ask) => {
      const [{ groups, holders, none, passes }, { canReadCourseRecords, loadCourseRecords }] = await Promise.all([readBadges(), import("@/lib/training-courses/service")]);
      const course = canReadCourseRecords(ask.access) ? (await loadCourseRecords()).filter((row) => row.isActive && row.status !== "passed") : null;
      return badgesAnswer({
        badges: passes.length,
        course: course && { late: course.filter((row) => row.status === "late").length, open: course.length },
        groups: groups.map((rows) => ({ code: rows[0].id, day: rows[0].passedOn, people: new Set(rows.map((row) => row.personName)).size, title: rows[0].trainingTitle })),
        holders: holders.size,
        href: ask.page("ebadge"),
        none: none.length,
        today: ask.today,
      });
    },
    may: gate("employees"),
  },
  ebox: {
    answer: async (ask) => {
      const [{ getMailboxOffboardingDashboardData }, people] = await Promise.all([import("@/lib/mailbox-offboarding/service"), loadPeople(ask.access)]);
      const { awaiting, stats, tasks } = await getMailboxOffboardingDashboardData();
      return leaverMailboxesAnswer({
        boxes: [
          ...tasks
            .filter((task) => task.status === "pending" || task.status === "in_progress")
            .map((task) => ({ appPasswords: task.appPasswordsClearedAt !== null, lastDay: task.lastWorkingDate, password: task.passwordResetAt !== null, settled: task.disposition !== null, who: people.who(task.employeeHrId, { job: task.jobTitle, name: task.employeeName }) })),
          ...awaiting.map((row) => ({ appPasswords: false, lastDay: row.lastWorkingDate, password: false, settled: false, who: people.who(row.employeeHrId, { job: row.jobTitle, name: row.employeeName }) })),
        ],
        closed: stats.revoked,
        href: ask.page("ebox"),
        today: ask.today,
      });
    },
    may: gate("mailbox_offboarding"),
  },
  ecard: {
    answer: async (ask) => {
      const [{ listBusinessCardEmployees }, people] = await Promise.all([import("@/lib/business-cards/service"), loadPeople(ask.access)]);
      const { employees, requestsUnread } = await listBusinessCardEmployees();
      const who = (row: BusinessCardEmployee) => people.who(row.hrId, { job: row.jobTitle, name: row.name });
      return cardGapsAnswer({
        gaps: employees.flatMap((row) => (cardGaps(row).length ? [{ missing: cardGaps(row), who: who(row) }] : [])),
        href: ask.page("ecard"),
        people: employees.length,
        requestsRead: !requestsUnread,
        today: ask.today,
        waiting: employees.flatMap((row) => (!cardGaps(row).length && row.requested && row.requested.status !== "Printed" ? [{ asked: cairoDay(row.requested.createdAt), printing: row.requested.status === "In Progress", who: who(row) }] : [])),
      });
    },
    may: async (access) => !inPortal(access) && (await import("@/lib/business-cards/access")).canPrintBusinessCards(access),
  },
  echart: {
    answer: async (ask) => {
      const { people, rows, seats, team } = await readChart(ask);
      return wholeChartAnswer({
        empty: rows.filter((row) => row.type === "vacancy").length,
        href: ask.page("echart"),
        managers: [...team].flatMap(([code, theirs]) => {
          const row = seats.get(code);
          return row ? [{ code, empty: theirs.filter((one) => one.type === "vacancy").length, people: new Set(theirs.filter((one) => one.type === "employee").map((one) => keyOf(one.hrId))).size, seat: seatOf(people, row) }] : [];
        }),
        people: new Set(rows.filter((row) => row.type === "employee").map((row) => keyOf(row.hrId))).size,
      });
    },
    may: async (access) => (await import("@/lib/reports/organogram")).canAccessCompanyOrganogram(access) && gate("organogram")(access),
  },
  ecreq: {
    answer: async (ask) => {
      const [{ listAllBusinessCardRequests }, people] = await Promise.all([import("@/lib/business-cards/request-service"), loadPeople(ask.access)]);
      const rows = await listAllBusinessCardRequests(ask.access, { status: "all" });
      return cardRequestsAnswer({
        href: ask.page("ecreq"),
        printed: rows.filter((row) => row.status === "Printed").length,
        requests: rows.filter((row) => row.status === "Pending" || row.status === "In Progress").map((row) => ({ asked: cairoDay(row.createdAt), note: Boolean(row.note?.trim()), started: row.status === "In Progress", who: people.who(row.hrId, { job: row.cardTitle, name: row.employeeName }) })),
        today: ask.today,
      });
    },
    may: gate("business_card_requests"),
  },
  edash: {
    answer: async (ask) => tabletsSilentAnswer({ ...((await readTablets(ask)) ?? { low: 0, online: 0, quietDays: 0, registerRead: true, tablets: null }), href: ask.page("edash"), today: ask.today }),
    may: gate("company_devices", "approve"),
  },
  edir: {
    answer: async (ask) => {
      const { lines, one, total } = await readDirectory(ask);
      return directoryAnswer({ href: ask.page("edir"), lines: lines.map(([code, rows]) => ({ code, line: rows[0].lineName, newest: one(rows[0]), people: rows.length })), today: ask.today, total });
    },
    may: gate("employees"),
  },
  edocs: {
    answer: async (ask) => {
      const { documents, employees, people, signal } = await readFiles(ask);
      return hiringFilesAnswer({
        files: employees.flatMap((employee) => {
          const { missing, noScan, overdue, received, total } = signal.employeePapersStanding(documents, employee);
          const code = keyOf(employee.hrId);
          return received < total && code ? [{ code, joined: employee.hireDate?.slice(0, 10) ?? null, late: overdue, missing, noScan, received, total, who: people.who(employee.hrId, { job: employee.jobTitle, name: employee.fullName }) }] : [];
        }),
        href: ask.page("edocs"),
        people: employees.length,
        today: ask.today,
      });
    },
    may: async (access) => !isPageFencedForRole(access.role, "/hiring-documents") && (await import("@/lib/auth/permissions")).isHiringPaperworkRole(access.role) && gate("employee_documents")(access),
  },
  eexit: { answer: readExits, may: gate("resignations") },
  eforms: { answer: readPrints, may: async (access) => !inPortal(access) && (await (await import("@/lib/hiring-pack/paper-access")).hrFormsAccessFor(access)).canRead },
  ehelp: {
    answer: async (ask) => {
      const [{ listAllSupportRequests }, people] = await Promise.all([import("@/lib/support-requests/service"), loadPeople(ask.access)]);
      const limit = 100;
      const rows = await listAllSupportRequests(ask.access, { limit, status: "all" });
      const open = rows.filter((row) => row.status === "Pending" || row.status === "In Progress");
      return helpRequestsAnswer({
        href: ask.page("ehelp"),
        more: rows.length === limit,
        requests: open.map((row) => ({ about: [row.subcategory, row.category], sent: cairoDay(row.createdAt), started: row.status === "In Progress", who: people.who(row.hrId, { name: row.employeeName }) })),
        settled: rows.length - open.length,
        today: ask.today,
      });
    },
    may: gate("support_requests"),
  },
  ehold: {
    answer: async (ask) => {
      const [{ getDeviceRegisterData }, people] = await Promise.all([import("@/lib/devices/service"), loadPeople(ask.access)]);
      const { devices } = await getDeviceRegisterData();
      const inUse = devices.filter((device) => device.status !== "retired" || device.holderHrId);
      return devicesAnswer({
        devices: inUse.map((device) => ({ category: device.category, left: device.isHeldByLeaver, model: modelOf(device), since: device.issuedOn, status: device.status, who: device.holderHrId ? people.who(device.holderHrId, { job: device.holderJobTitle, name: device.holderName }) : null })),
        href: ask.page("ehold"),
        retired: devices.length - inUse.length,
        today: ask.today,
      });
    },
    may: gate("company_devices"),
  },
  emed: {
    answer: async (ask) => {
      const [{ getMedicalInsuranceView }, people] = await Promise.all([import("@/lib/medical-insurance/service"), loadPeople(ask.access)]);
      const view = await getMedicalInsuranceView({ readCards: false });
      if (!view) throw new Error("No medical insurance policy covers today.");
      return coverChangesAnswer({
        changes: view.actions.map((action) => ({
          from: action.effectiveOn,
          kind: action.kind,
          missing: action.missing?.length ?? 0,
          reason: action.reason,
          // A husband, a wife or a child is on the policy under the employee's own HR ID.
          who: people.who(action.memberType === "employee" ? action.hrId : null, { job: action.jobTitle, name: action.name }),
        })),
        employees: view.counts.coveredEmployees,
        family: view.counts.coveredFamily,
        href: ask.page("emed"),
        keptOut: view.counts.exceptions,
        today: ask.today,
      });
    },
    may: gate("medical_insurance"),
  },
  enew: {
    answer: async (ask) => {
      const [{ getNewHireMailboxQueue }, people] = await Promise.all([import("@/lib/new-hire-mailbox/service"), loadPeople(ask.access)]);
      const { pending, schemaMissing } = await getNewHireMailboxQueue();
      if (schemaMissing) throw new Error("The new hire mailbox list is not set up.");
      return newMailboxesAnswer({
        boxes: pending.map((task) => ({ address: Boolean(task.subject.emailAddress), joined: task.subject.hireDate?.slice(0, 10) ?? null, left: task.employeeLeft !== null, login: task.hasLogin, who: people.who(task.subject.hrId, { job: task.subject.jobTitle, name: task.employeeFound ? task.subject.displayName : null }) })),
        href: ask.page("enew"),
        today: ask.today,
      });
    },
    may: gate("mailbox_offboarding"),
  },
  eout: {
    answer: async (ask) => {
      const { getProbationOutcomesAnalytics } = await import("@/lib/probation/intelligence/outcomes-analytics");
      const { byManager, overall } = await getProbationOutcomesAnalytics();
      const people = await loadPeople(ask.access);
      const waiting = overall.total ? [] : [...groupBy((await readCases(ask)).cases, (row) => row.manager?.en ?? "")];
      return outcomesAnswer({
        decided: { passed: overall.passCount, total: overall.total },
        href: ask.page("eout"),
        managers: byManager.map((row) => ({ manager: nameIn(people, row.key, row.label)?.en ?? "—", passed: row.passCount, total: row.total })),
        waiting: waiting.map(([, rows]) => ({ ended: rows.filter((row) => row.left !== null && row.left < 0).length, manager: rows[0].manager ?? t("No manager written", "من غير مدير مكتوب"), open: rows.length })),
      });
    },
    may: async (access) => !inPortal(access) && (await import("@/lib/probation/service")).canViewProbationAnalytics(access) && canAccess(access, "probation"),
  },
  eover: {
    answer: readDesk,
    // The page builds this overview for one seat only; every other HR seat has another one at the same address.
    may: async (access) => {
      const [{ hrBundleForRole }, { TALENT_ACQUISITION_SEAT }] = await Promise.all([import("@/lib/hr/command-center"), import("@/lib/hr/talent-acquisition-logic")]);
      return !inPortal(access) && hrBundleForRole(access.role) === TALENT_ACQUISITION_SEAT;
    },
  },
  eplay: {
    answer: async (ask) => {
      const { isAndroidManagementConfigured } = await import("@/lib/devices/android-web-app");
      if (!isAndroidManagementConfigured()) return playStoreAnswer({ apps: null, href: ask.page("eplay"), tablets: 0 });
      const { getRepTabletsState } = await import("@/lib/devices/rep-tablets-service");
      const { enterprise, policy } = await getRepTabletsState(ask.hrId);
      return playStoreAnswer({ apps: policy.apps.map((app) => ({ forced: app.installType === "FORCE_INSTALLED", title: app.title })), href: ask.page("eplay"), tablets: enterprise.deviceCount });
    },
    may: gate("company_devices", "approve"),
  },
  eprob: {
    answer: async (ask) => {
      const [rows, people] = await Promise.all([readTracker(ask), loadPeople(ask.access)]);
      return allProbationAnswer({
        href: ask.page("eprob"),
        people: rows.map((row) => ({ code: keyOf(row.hr_id), ends: row.probation_end_date, manager: nameIn(people, row.manager_hr_id, row.manager_name), overdue: Boolean(row.overdue_decision), who: people.who(row.hr_id, { job: row.job_title, name: row.full_name }) })),
        today: ask.today,
      });
    },
    may: async (access) => ["CEO", "HR Resourcing", "Super Admin"].includes(access.role) && !isPageFencedForRole(access.role, "/probation") && gate("probation")(access),
  },
  eready: {
    answer: async (ask) => decisionGapsAnswer({ cases: (await readCases(ask)).cases, href: ask.page("eready") }),
    may: async (access) => !inPortal(access) && (await import("@/lib/probation/service")).canReadAllProbation(access) && canAccess(access, "probation"),
  },
  erec: {
    answer: async (ask) => {
      const [{ listPerformanceRecordSubjects }, people] = await Promise.all([import("@/lib/performance-record/subjects"), loadPeople(ask.access)]);
      return recordSubjectsAnswer({ href: ask.page("erec"), managers: (await listPerformanceRecordSubjects()).map((row) => ({ code: keyOf(row.hrId), district: row.districtName, line: row.lineName, national: row.level === "national", who: people.who(row.hrId, { job: row.jobTitle, name: row.name }) })) });
    },
    may: gate("performance_record"),
  },
  eretn: { answer: readRetention, may: gate("retention") },
  eset: {
    answer: async (ask) => {
      const [{ getProbationConfig }, { getSupabaseAdmin }] = await Promise.all([import("@/lib/probation/intelligence/config"), import("@/lib/supabase/server")]);
      // The page's reader gives the standard rules when the saved ones could not be read, so the row itself is asked too.
      const [config, probe] = await Promise.all([getProbationConfig(), getSupabaseAdmin().from("probation_config").select("updated_at").eq("id", true).maybeSingle()]);
      if (probe.error) throw new Error(`The probation rules could not be read: ${probe.error.message}`);
      const { requirements, roleWeights } = config;
      return probationRulesAnswer({
        changed: config.updatedAt ? cairoDay(config.updatedAt) : null,
        dueHours: config.sla.dueHours,
        href: ask.page("eset"),
        lateHours: config.sla.overdueHours,
        scale: config.scoringScale,
        scorers: [...(["dm", "pm_gpm", "nsm", "tm"] as const).map((role) => ({ role, times: requirements[role], weight: roleWeights[role] })), { role: "sfe", times: 1, weight: roleWeights.sfe }, ...(config.hrAssessmentEnabled ? [{ role: "hr" as const, times: 1, weight: roleWeights.hr }] : [])],
        skills: config.scorecardDimensions.length,
        today: ask.today,
      });
    },
    may: async (access) => !inPortal(access) && (await import("@/lib/probation/service")).isProbationAdministrator(access),
  },
  etab: {
    answer: async (ask) => {
      const read = await readTablets(ask);
      return repTabletsAnswer({ href: ask.page("etab"), registerRead: read?.registerRead ?? true, tablets: read?.tablets ?? null });
    },
    may: gate("company_devices", "approve"),
  },
  eteam: {
    answer: async (ask) => {
      const { lines, people, rows } = await readFieldForce(ask);
      return fieldTeamsAnswer({
        href: ask.page("eteam"),
        managers: [...groupBy(rows, (row) => keyOf(row.managerHrId) || NO_MANAGER)]
          .sort((a, b) => b[1].length - a[1].length)
          .map(([code, theirs]) => ({ code: `m:${code}`, line: lines.get(code) ?? null, people: theirs.length, who: code === NO_MANAGER ? { href: null, job: t("—", "—"), name: t("No manager written", "من غير مدير مكتوب") } : people.who(theirs[0].managerHrId, { name: theirs[0].managerName }) })),
        total: rows.length,
      });
    },
    may: async (access) => !isPageFencedForRole(access.role, "/employee-360") && gate("employee_profile")(access),
  },
  eterr: {
    answer: async (ask) => {
      const { areas, withoutArea } = await readVacantAreas(ask);
      return whereToLiveAnswer({
        areas: areas.map((row) => ({ area: row.area, code: row.code, home: row.homes[0] ? { averageKm: row.homes[0].averageKm, brick: row.homes[0].brickName } : null, line: row.line, offerOut: row.offerOut })),
        href: ask.page("eterr"),
        withoutArea,
      });
    },
    // The vacant seats come from the report beside this page, so its key is asked too, as the page's hiring map asks it.
    may: async (access) => (await gate("territory")(access)) && canAccess(access, "vacancies"),
  },
};

/** What a press on a name opens, by the question it stands in. The question's own gate is asked again first. */
export const RECORDS_DRILLS: Partial<Record<RecordsQuestionId, Drill>> = {
  ebadge: badgePress,
  echart: chartPress,
  edir: linePress,
  edocs: filePress,
  eprob: casePress("eprob", "Probation"),
  eready: casePress("eready", "Probation Dashboard"),
  erec: recordPress,
  eteam: fieldPress,
  eterr: areaPress,
};
