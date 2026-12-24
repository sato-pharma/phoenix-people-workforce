/**
 * Younis — the reads (the pure half and its reasons are in `rules.ts`).
 *
 * WHO MAY READ WHICH TERRITORY IS BORROWED, NEVER REWRITTEN. The audience and the scope are Field Activity's
 * (`resolveFieldActivityAccess` + `canOpenSubject`) — the National Sales, Regional, District, Product and Group
 * Product Managers, the SFE Manager, the CEO and the Super Admin, over the people their org tree gives them. A
 * territory is offered when one of the people on it is in the viewer's scope — and never when the only person on it is
 * the viewer himself: an acting District Manager's own rep seat is HIS month, and the notes judge it (Phoenix CRM
 * golden rule #1). A MEDICAL REP is the mirror of that (owner, 24 Dec 2026: "show Younis to reps"): the seats he sits
 * on and no other, in his own name, and a report without the notes (`repView`).
 *
 * WHAT IT COUNTS. `listedCustomers` and `visitDaysByCustomer` are the Frequency / Tracking sheet reports' own
 * reads (`phoenix-crm/server/reports.ts`), imported rather than copied, so a doctor's number here is the number
 * on those tabs. The brick is the doctor's validated Phoenix place (`phoenix_crm_places`, active), the order the
 * Reps List reads a brick in. A doctor DROPPED by the month's end is taken off here (`droppedByMonthEnd`): those tabs
 * keep him for the month he was worked in, and the owner wants no dropped doctor on this sheet (24 Dec 2026).
 */

import type { AccessContext } from "@/lib/auth/permissions";
import { loadCallRateHolidays } from "@/lib/crm/call-rate-holidays";
import { cairoTodayIso } from "@/lib/crm/dates";
import { getKpisBoard } from "@/lib/crm/kpis-board";
import { cairoMonthDayTime12h } from "@/lib/format/cairo-datetime";
import { canOpenSubject, type FieldActivityAccess } from "@/lib/field-activity/access";
import { canonicalHrIdKey } from "@/lib/hr-id";
import { gradeTarget } from "@/lib/phoenix-crm/coverage";
import { cairoDayOfInstant } from "@/lib/phoenix-crm/daily-plan-report";
import { resolveReportMonth, type ReportMonth } from "@/lib/phoenix-crm/report-rules";
import { seatOccupants, territoryName, type OrgSeat } from "@/lib/phoenix-crm/scope";
import { loadPhoenixCrmOrg } from "@/lib/phoenix-crm/server/org";
import { loadPeopleNames, nameOf } from "@/lib/phoenix-crm/server/people";
import { listedCustomers, visitDaysByCustomer } from "@/lib/phoenix-crm/server/reports";
import type { ReportVisitDetail } from "@/lib/phoenix-crm/server/reports";
import { loadVisitCompanionIds } from "@/lib/phoenix-crm/server/visit-companions";
import { isVisitNextStep, isVisitObjection, visitNextStepLabel, visitObjectionLabel } from "@/lib/phoenix-crm/visit-outcome";
import { loadPhoenixCrmConfig } from "@/lib/phoenix-crm/server/settings";
import type { PhoenixCrmGrade } from "@/lib/phoenix-crm/types";
import { fetchAllRowsKeyset } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import {
  droppedByMonthEnd,
  shapeYounisRow,
  sortYounisRows,
  summarizeYounis,
  YOUNIS_LISTS,
  younisDays,
  type YounisCallRate,
  type YounisCallRateSide,
  type YounisDay,
  type YounisDoctorRow,
  type YounisDropped,
  type YounisList,
  type YounisQuery,
  type YounisSummary,
  younisRowForRep,
  younisVisitKind,
  type YounisVisitDetail,
} from "@/lib/younis/rules";

export type YounisTerritory = {
  seatId: string;
  /** "PD-0029" — every person on the seat, a handover seat's two joined by "&". */
  repNames: string;
  /** The same people's HR ids, in the same order — the call rate is read per person, never per seat. */
  repHrIds: string[];
  /** "Giza 4 · Pedia". */
  territory: string;
  lineName: string | null;
  areaName: string | null;
  regionName: string | null;
};

type Row = Record<string, unknown>;

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/** A Medical Rep reading his own month — never a manager, whose own rep seat is not offered to him at all. */
export function readsOwnYounis(access: Pick<FieldActivityAccess, "role">): boolean {
  return access.role === "Medical Rep";
}

/** The territories this viewer may open — the picker IS the scope. */
export async function loadYounisTerritories(access: FieldActivityAccess): Promise<YounisTerritory[]> {
  const index = await loadPhoenixCrmOrg();
  const viewerKey = canonicalHrIdKey(access.viewerHrId ?? null);
  const ownOnly = readsOwnYounis(access);
  if (ownOnly && !viewerKey) return [];
  const open: Array<{ seat: OrgSeat; people: string[] }> = [];
  for (const seat of index.territories) {
    if (seat.isOtherPseudoDm) continue;
    const people = seatOccupants(seat);
    if (ownOnly) {
      // The seats he sits on and no other — named with him alone, even while a handover has two people on one.
      const self = people.filter((hrId) => canonicalHrIdKey(hrId) === viewerKey && canOpenSubject(access, hrId));
      if (self.length > 0) open.push({ people: self, seat });
      continue;
    }
    // Never the viewer's own rep seat — and a seat whose people are all outside his scope is not his to read.
    const others = people.filter((hrId) => canonicalHrIdKey(hrId) !== viewerKey);
    if (others.length === 0 || !others.some((hrId) => canOpenSubject(access, hrId))) continue;
    open.push({ people: others, seat });
  }
  const names = await loadPeopleNames(open.flatMap((entry) => entry.people));
  return open
    .map(({ people, seat }) => ({
      areaName: seat.areaName,
      lineName: seat.lineName,
      regionName: seat.regionName,
      repHrIds: people,
      repNames: people.map((hrId) => nameOf(names, hrId, "Name not on record")).join(" & "),
      seatId: seat.seatId,
      territory: territoryName(seat),
    }))
    .sort((left, right) => left.repNames.localeCompare(right.repNames) || left.territory.localeCompare(right.territory));
}

export type YounisReport = {
  territory: YounisTerritory;
  query: YounisQuery;
  month: ReportMonth;
  cairoToday: string;
  days: YounisDay[];
  /** PM doctors then AM accounts, each brick by brick. */
  rows: YounisDoctorRow[];
  summaries: Record<YounisList, YounisSummary>;
  /** Doctors on the territory still waiting for validation — not on the sheet, counted in nothing yet. */
  waitingForValidation: Record<YounisList, number>;
  /** Doctors dropped by the month's end — on no row and in no figure, said once as a number under the table. */
  dropped: Record<YounisList, YounisDropped>;
  /** The rep is reading his own month: no notes, no repeat marks, no red 0 (Phoenix CRM golden rule #1). */
  repView: boolean;
  /** The holiday calendar could not be read: a holiday may be shaded as a working day. */
  holidaysUnread: boolean;
  /** The rep's call rate, AM and PM apart — the KPIs board's own row for him. */
  callRate: YounisCallRate;
};

/**
 * THE CALL RATE IS THE KPIs BOARD'S, NEVER A SECOND SUM (owner, 18 Dec 2026: the call rate in a key card beside
 * coverage and frequency). The board already holds every rule a rate obeys — Phoenix's counted visits, the national
 * holidays and a joiner's or leaver's own days out of the denominator, "Just started", "Not asked" for an
 * afternoons-only contract, the day that is not over left out — so the card reads the rep's own row of it, asked
 * from HIS seat: the board narrows a Medical Rep's scope to his own panel (the cheap read the rep's landing tile
 * makes), and that row is the same row every manager's board holds for him. It runs only after
 * loadYounisTerritories has proved the viewer may open this territory, and nothing of it widens what the viewer
 * reads. An unreadable board says so — never a zero.
 */
async function loadYounisCallRate(territory: YounisTerritory, month: string, cairoToday: string): Promise<YounisCallRate> {
  const people = territory.repHrIds.slice(0, 2);
  if (people.length === 0) return { readable: false, reason: "No rep holds this territory." };
  try {
    const [names, reads] = await Promise.all([
      loadPeopleNames(people),
      Promise.all(
        people.map(async (hrId) => {
          const repSeat: AccessContext = { hrId, role: "Medical Rep", scope: "self", source: "system" };
          const board = await getKpisBoard({ access: repSeat, includeReports: false, month, todayIso: cairoToday });
          const key = canonicalHrIdKey(hrId);
          const row = board.reps.find((rep) => rep.agentHrId !== null && canonicalHrIdKey(rep.agentHrId) === key) ?? null;
          return { board, hrId, row };
        }),
      ),
    ]);
    // A handover seat: the person who logged the most is the one whose month this is.
    const best = reads
      .flatMap((read) => (read.row ? [{ ...read, row: read.row }] : []))
      .sort((left, right) => right.row.totalCalls - left.row.totalCalls)[0];
    if (!best) return { readable: false, reason: "The rep has no row on the KPIs board this month." };
    const { board, row } = best;
    const side = (perDay: number | null, target: number, attainmentPct: number | null, notAsked: boolean): YounisCallRateSide => ({
      attainmentPct: notAsked ? null : attainmentPct,
      notAsked,
      perDay: notAsked ? null : perDay,
      target,
    });
    return {
      am: side(row.amRate, board.amTarget, row.amAttainmentPct, row.amNotAsked === true),
      justStarted: Boolean(row.justStarted),
      pm: side(row.pmRate, board.pmTarget, row.pmAttainmentPct, false),
      readable: true,
      repName: nameOf(names, best.hrId, "Name not on record"),
      through: board.range.dateTo,
      workingDays: row.workingDays,
    };
  } catch {
    return { readable: false, reason: "The KPIs board could not be read just now." };
  }
}

async function activeBricksByCustomer(seatId: string): Promise<Map<string, string[]>> {
  const rows = await fetchAllRowsKeyset<Row>(
    () =>
      getSupabaseAdmin()
        .from("phoenix_crm_places")
        .select("id, customer_id, brick_name")
        .eq("seat_id", seatId)
        .eq("is_test", false)
        .eq("status", "active"),
    { cursorColumn: "id", cursorOf: (row) => String(row.id) },
  );
  const out = new Map<string, string[]>();
  for (const row of rows) {
    const customerId = text(row.customer_id);
    const brick = text(row.brick_name);
    if (!customerId || !brick) continue;
    out.set(customerId, [...(out.get(customerId) ?? []), brick]);
  }
  return out;
}

async function waitingDoctors(seatId: string): Promise<Record<YounisList, number>> {
  const rows = await fetchAllRowsKeyset<Row>(
    () =>
      getSupabaseAdmin()
        .from("phoenix_crm_customers")
        .select("id, list_type")
        .eq("seat_id", seatId)
        .eq("is_test", false)
        .eq("status", "pending")
        .eq("campaign_visit_holder", false)
        .in("list_type", [...YOUNIS_LISTS]),
    { cursorColumn: "id", cursorOf: (row) => String(row.id) },
  );
  const out: Record<YounisList, number> = { AM: 0, PM: 0 };
  for (const row of rows) if (row.list_type === "AM" || row.list_type === "PM") out[row.list_type] += 1;
  return out;
}

/**
 * One territory's month. The caller has resolved the viewer's Field Activity access; the territory is looked up
 * in the viewer's own list again here, so no route can hand this a seat outside his scope.
 */
export async function loadYounisReport(
  access: FieldActivityAccess,
  query: YounisQuery,
  /** The viewer's own territory list when the caller already read it — it is the same list, never a wider one. */
  preloaded?: readonly YounisTerritory[],
): Promise<YounisReport | null> {
  const territories = preloaded ?? (await loadYounisTerritories(access));
  const territory = territories.find((entry) => entry.seatId === query.seatId);
  if (!territory) return null;

  const cairoToday = cairoTodayIso();
  const resolved = resolveReportMonth({ cairoToday, month: query.month });
  if (!resolved.ok) return null;
  const month = resolved.value;

  const [listed, visits, config, bricks, waiting, holidays, callRate] = await Promise.all([
    listedCustomers(query.seatId, false, month),
    visitDaysByCustomer(query.seatId, false, month, { details: true }),
    loadPhoenixCrmConfig(),
    activeBricksByCustomer(query.seatId),
    waitingDoctors(query.seatId),
    loadCallRateHolidays(month.monthStart, month.monthEnd).catch(() => ({ complete: false, dates: new Set<string>() })),
    loadYounisCallRate(territory, month.month, cairoToday),
  ]);

  const details = await describeVisits(visits.visits);

  // Where the month has got to: today on a running month, so no note judges a day nobody has lived.
  const through = month.monthEnd > cairoToday ? cairoToday : month.monthEnd;
  const repView = readsOwnYounis(access);
  const dropped: Record<YounisList, YounisDropped> = { AM: { doctors: 0, visitDays: [] }, PM: { doctors: 0, visitDays: [] } };
  const rows = sortYounisRows(
    listed.flatMap((row) => {
      const list = row.list_type === "AM" || row.list_type === "PM" ? (row.list_type as YounisList) : null;
      if (!list) return [];
      const customerId = String(row.id);
      const changedAt = text(row.status_changed_at);
      if (droppedByMonthEnd(text(row.status), changedAt ? cairoDayOfInstant(changedAt) : null, month.monthEnd)) {
        dropped[list].doctors += 1;
        dropped[list].visitDays.push(...(visits.days.get(customerId) ?? []));
        return [];
      }
      const gradeText = text(row.grade)?.toUpperCase() ?? null;
      const grade: PhoenixCrmGrade | null = gradeText === "A" || gradeText === "B" || gradeText === "C" ? gradeText : null;
      const shaped = shapeYounisRow(
        {
          bricks: bricks.get(customerId) ?? [],
          customerId,
          grade,
          list,
          name: text(row.name) ?? "Unnamed doctor",
          speciality: text(row.speciality),
          target: gradeTarget(config.settings, list, grade),
          visitDays: visits.days.get(customerId) ?? [],
          visitDetails: details.get(customerId) ?? [],
        },
        { inProgress: month.inProgress, through },
      );
      // Stripped here, before anything is counted, so neither the screen nor the file is trusted to hide it.
      return [repView ? younisRowForRep(shaped) : shaped];
    }),
  );
  // PM doctors first, then AM accounts — two sections, each brick by brick.
  const ordered = YOUNIS_LISTS.flatMap((list) => rows.filter((row) => row.list === list));

  return {
    cairoToday,
    callRate,
    days: younisDays(month.month, cairoToday, holidays.dates),
    dropped,
    holidaysUnread: !holidays.complete,
    month,
    query: { month: month.month, seatId: query.seatId },
    repView,
    rows: ordered,
    summaries: { AM: summarizeYounis(ordered, "AM"), PM: summarizeYounis(ordered, "PM") },
    territory,
    waitingForValidation: waiting,
  };
}

/** How many reps' months are read at once for a team file — each one is several reads of its own. */
const TEAM_READS_AT_ONCE = 3;

/**
 * Several reps' months for one team file, in the order asked. The viewer's territory list is read ONCE and every
 * seat is looked up in it, as `loadYounisReport` does for one: a seat outside his scope refuses the whole file (null),
 * never a file quietly missing a rep.
 */
export async function loadYounisReports(access: FieldActivityAccess, seatIds: readonly string[], month: string): Promise<YounisReport[] | null> {
  const territories = await loadYounisTerritories(access);
  const open = new Set(territories.map((entry) => entry.seatId));
  if (seatIds.some((seatId) => !open.has(seatId))) return null;
  const out: Array<YounisReport | null> = new Array(seatIds.length).fill(null);
  let next = 0;
  const worker = async () => {
    while (next < seatIds.length) {
      const index = next;
      next += 1;
      out[index] = await loadYounisReport(access, { month, seatId: seatIds[index] as string }, territories);
    }
  };
  await Promise.all(Array.from({ length: Math.min(TEAM_READS_AT_ONCE, seatIds.length) }, worker));
  return out.every((report): report is YounisReport => report !== null) ? out : null;
}

/**
 * The tick's pop-up, per customer: each counted visit with WHO WENT by name — the people the row names and the
 * companions table adds (`phoenix_crm_visit_companions` is the truth about who went), the rep himself left out.
 * Best-effort: a companion or name read that fails leaves the visit described without names, never unshown.
 */
async function describeVisits(byCustomer: Map<string, ReportVisitDetail[]> | undefined): Promise<Map<string, YounisVisitDetail[]>> {
  const out = new Map<string, YounisVisitDetail[]>();
  if (!byCustomer || byCustomer.size === 0) return out;
  const all = [...byCustomer.values()].flat();
  const companions = await loadVisitCompanionIds(all.filter((visit) => visit.kind !== "single").map((visit) => visit.id)).catch(() => new Map<string, string[]>());
  const people = (visit: ReportVisitDetail) => {
    const rep = canonicalHrIdKey(visit.repHrId ?? "");
    const seen = new Set<string>();
    return [...visit.namedHrIds, ...(companions.get(visit.id) ?? [])].filter((hrId) => {
      const key = canonicalHrIdKey(hrId);
      if (!key || key === rep || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  };
  const names = await loadPeopleNames(all.flatMap(people)).catch(() => null);
  for (const [customerId, visits] of byCustomer) {
    out.set(
      customerId,
      visits.map((visit) => ({
        comment: visit.comment,
        copied: visit.copied,
        day: visit.day,
        kind: younisVisitKind(visit.kind),
        nextStep: isVisitNextStep(visit.nextStep) && visit.nextStep !== "none" ? visitNextStepLabel(visit.nextStep) : null,
        objection: isVisitObjection(visit.objection) && visit.objection !== "none" ? visitObjectionLabel(visit.objection) : null,
        objectionNote: visit.objectionNote,
        products: visit.products,
        time: visit.capturedAt ? (cairoMonthDayTime12h(visit.capturedAt).split(", ").pop() ?? null) : null,
        voiceSeconds: visit.voiceSeconds,
        withNames: names ? people(visit).map((hrId) => nameOf(names, hrId)) : [],
      })),
    );
  }
  return out;
}
