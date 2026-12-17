import "server-only";

// DM Assessment — the reads. The arithmetic is compute.ts; this file decides WHICH rows reach it.
//
// 🔴 COMPANY-WIDE VIEWERS ONLY. The page asks `sales:read` and a company-wide sales bound (Super Admin,
// SFE Manager, CEO) before it calls in here: it names every DM and every rep with their figures.
//
// 🔴 THE CLOSING'S OWN ROWS AND MONTHS. Achievement is `loadAchievementRange` with every unpublished
// July-on month's sales withheld (`withholdUnpublishedSales`) and the closing's area merges applied; brick
// sales and customers are `loadMonthlyClosingDetails`, unpaged, exactly as the Customer Count dashboard
// reads them. A month before July 2026 is history and counts; a month from July counts once its line's
// closing is published, and the page names every month it left out. 🔴 An unpublished month is WITHHELD,
// not dropped: no sale of it reaches the payload, but its double visits count (owner, 30 Nov 2026). And the
// double visits always run to TODAY, whatever month the sales stop at ("make it the most update, even if today").

import type { AccessContext } from "@/lib/auth/permissions";
import { countCallRateWorkingDays } from "@/lib/crm/call-rate";
import { loadCallRateHolidays } from "@/lib/crm/call-rate-holidays";
import { loadCallRateReport } from "@/lib/crm/call-rate-service";
import { loadPmOnlyRepKeys } from "@/lib/crm/pm-only-reps";
import { addDaysIso, cairoTodayIso } from "@/lib/crm/dates";
import { resolveKpiBoardAgents } from "@/lib/crm/kpi-board-agents";
import { getDoubleVisitDashboardData, buildManagerMrPairs } from "@/lib/double-visit-analytics/service";
import { tidyAllCapitalsName } from "@/lib/employees/display-name";
import { getEmployeeDirectoryRows } from "@/lib/employees/employee-directory";
import { canonicalHrIdKey, normalizeHrIdForAccess } from "@/lib/hr-id";
import { leaveDayKey } from "@/lib/phoenix-crm/plan-leave";
import { groupPlanByTerritory, type PlanDay } from "@/lib/phoenix-crm/report-rules";
import { callPhoenixCrm } from "@/lib/phoenix-crm/server/db";
import { applyAchievementAreaMerges } from "@/lib/sales/closing-area-merges";
import { loadAreaBrickMaster } from "@/lib/sales/closing-brick-sales";
import { isConfidentialRevealRole, RESTRICTED_PRODUCT_CODES } from "@/lib/sales/confidential-products";
import {
  achievementOver,
  assessRep,
  buildCustomerPivots,
  countedMonths,
  distributeDoubleVisits,
  isPeriod,
  monthFactsOf,
  ownPlanOf,
  ownPlanStart,
  ownVisitsOf,
  ownVisitsStart,
  visitWindowOf,
  monthsBetween,
  NO_DOUBLE_VISITS,
  type AssessmentClosingRow,
  type MonthFacts,
  type RepInput,
} from "@/lib/sales/dm-assessment/compute";
import type { DmAssessmentPage, DmOption, RepOwnPlan, RepOwnVisits } from "@/lib/sales/dm-assessment/types";
import { loadApprovedLeaveDays } from "@/lib/vacation/approved-leave-days";
import { loadMonthlyClosingDetails } from "@/lib/sales/monthly-closing-details";
import { listMonthlyClosingLines } from "@/lib/sales/monthly-distributor-import";
import { loadAreaNameMap, loadProductNameMap, resolveTargetLineCode } from "@/lib/sales/monthly-targets";
import { fetchAllRows } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import {
  loadAchievementRange,
  loadPublishedPeriodKeys,
  SALES_HISTORY_FLOOR,
  SALES_VS_TARGET_FLOOR,
  withholdUnpublishedSales,
} from "@/lib/sales/vs-target";

/** The most months one view may hold — each is a full closing read of the DM's line. */
export const DM_ASSESSMENT_MAX_MONTHS = 12;
const CONCURRENCY = 3;
const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX_ENTRIES = 60;
const factsCache = new Map<string, { at: number; facts: MonthFacts }>();

type Row = Record<string, unknown>;
const text = (value: unknown): string => (typeof value === "string" ? value.trim() : value == null ? "" : String(value).trim());
const up = (value: unknown) => text(value).toUpperCase();

async function inBatches<T, R>(items: readonly T[], size: number, run: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let start = 0; start < items.length; start += size) out.push(...(await Promise.all(items.slice(start, start + size).map(run))));
  return out;
}

function addMonths(period: string, delta: number): string {
  const [year, month] = period.split("-").map(Number);
  const index = year * 12 + (month - 1) + delta;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

/** The DM seats of every line, with the closing's own line label. A seat with no rep under it is left out. */
async function loadDmSeats(): Promise<{ options: DmOption[]; seatRows: Row[] }> {
  const supabase = getSupabaseAdmin();
  const [seatRows, lines, directory] = await Promise.all([
    fetchAllRows<Row>(
      () =>
        supabase
          .from("au_v_org_tree_sales")
          .select("seat_id, parent_seat_id, seat_tier, line_code, region_name, area_code, area_name, occupant_hr_id, is_other_pseudo_dm")
          .in("seat_tier", ["DM", "ACTING_DM", "REP"]),
      "seat_id",
    ),
    listMonthlyClosingLines(),
    getEmployeeDirectoryRows({ includeInactive: true }),
  ]);
  const nameOf = new Map(directory.map((row) => [canonicalHrIdKey(row.hrId) ?? "", tidyAllCapitalsName(row.fullName)]));
  const labelOf = new Map<string, string>();
  for (const label of lines) {
    const code = resolveTargetLineCode(label);
    if (code && !labelOf.has(code)) labelOf.set(code, label);
  }
  const repCount = new Map<string, number>();
  for (const row of seatRows) {
    if (text(row.seat_tier) === "REP") repCount.set(text(row.parent_seat_id), (repCount.get(text(row.parent_seat_id)) ?? 0) + 1);
  }
  const options: DmOption[] = [];
  for (const row of seatRows) {
    const tier = text(row.seat_tier);
    if (tier !== "DM" && tier !== "ACTING_DM") continue;
    if (row.is_other_pseudo_dm === true) continue;
    const seatId = text(row.seat_id);
    const lineCode = text(row.line_code).toLowerCase();
    const lineLabel = labelOf.get(lineCode);
    if (!seatId || !lineLabel || (repCount.get(seatId) ?? 0) === 0) continue;
    const dmHrId = text(row.occupant_hr_id) || null;
    options.push({
      seatId,
      lineCode,
      lineLabel,
      regionName: text(row.region_name) || "District",
      dmHrId,
      dmName: dmHrId ? nameOf.get(canonicalHrIdKey(dmHrId) ?? "") || "Name not on file" : "Vacant",
    });
  }
  options.sort((left, right) => left.lineLabel.localeCompare(right.lineLabel) || left.regionName.localeCompare(right.regionName));
  return { options, seatRows };
}

/** One month of the line's closing → brick facts, cached per viewer role for ten minutes. */
async function monthFacts(access: AccessContext, lineLabel: string, period: string): Promise<MonthFacts | null> {
  const key = `${access.role}|${lineLabel}|${period}`;
  const hit = factsCache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.facts;
  const details = await loadMonthlyClosingDetails({
    access,
    line: lineLabel,
    period,
    availableLines: [lineLabel],
    availablePeriods: [period],
    unpaged: true,
  });
  if (details.outOfScope || details.line !== lineLabel) return null;
  const facts = monthFactsOf(details.rows as unknown as AssessmentClosingRow[]);
  if (factsCache.size >= CACHE_MAX_ENTRIES) factsCache.delete(factsCache.keys().next().value as string);
  factsCache.set(key, { at: Date.now(), facts });
  return facts;
}

export async function buildDmAssessmentPage(input: {
  access: AccessContext;
  from?: string | null;
  to?: string | null;
  dm?: string | null;
}): Promise<DmAssessmentPage> {
  const { access } = input;
  const today = cairoTodayIso();
  const currentMonth = today.slice(0, 7);
  const availableMonths = monthsBetween(SALES_HISTORY_FLOOR, currentMonth);
  const { options, seatRows } = await loadDmSeats();
  if (options.length === 0) {
    return { ok: false, options, availableMonths, message: "No district manager seat with reps was found." };
  }
  const dm = options.find((option) => option.seatId === input.dm) ?? options[0];

  // The window: as asked, inside the history, at most twelve months.
  const publishedAll = currentMonth >= SALES_VS_TARGET_FLOOR ? await loadPublishedPeriodKeys(SALES_VS_TARGET_FLOOR, currentMonth) : new Set<string>();
  const latestPublished = [...publishedAll]
    .filter((key) => key.startsWith(`${dm.lineCode}|`))
    .map((key) => key.split("|")[1])
    .sort()
    .pop();
  let to = isPeriod(input.to) && availableMonths.includes(input.to) ? input.to : latestPublished ?? currentMonth;
  let from = isPeriod(input.from) && availableMonths.includes(input.from) ? input.from : SALES_HISTORY_FLOOR;
  if (from > to) [from, to] = [to, from];
  const skippedForLength: { period: string; reason: string }[] = [];
  const earliest = addMonths(to, -(DM_ASSESSMENT_MAX_MONTHS - 1));
  if (from < earliest) {
    for (const period of monthsBetween(from, addMonths(earliest, -1))) {
      skippedForLength.push({ period, reason: `A view holds at most ${DM_ASSESSMENT_MAX_MONTHS} months` });
    }
    from = earliest;
  }
  const counted = countedMonths({
    months: monthsBetween(from, to),
    floor: SALES_VS_TARGET_FLOOR,
    historyFloor: SALES_HISTORY_FLOOR,
    currentMonth,
    isPublished: (period) => publishedAll.has(`${dm.lineCode}|${period}`),
  });
  const months = counted.months;
  // The visits run from the window's first month to TODAY, whatever "To" says — only SALES wait for the closing.
  const visitWindow = visitWindowOf({ firstMonth: from, today });

  // The roster: every rep seat under this DM, its areas today, its occupant and hire date.
  const supabase = getSupabaseAdmin();
  const repSeats = seatRows.filter((row) => text(row.seat_tier) === "REP" && text(row.parent_seat_id) === dm.seatId);
  const repSeatIds = repSeats.map((row) => text(row.seat_id));
  const [areaMap, directory, areaNames, productNames] = await Promise.all([
    supabase
      .from("au_v_line_area_map")
      .select("rep_seat_id, area_code, area_name, effective_to")
      .in("rep_seat_id", repSeatIds)
      .is("effective_to", null),
    getEmployeeDirectoryRows({ includeInactive: true }),
    loadAreaNameMap(),
    loadProductNameMap(),
  ]);
  if (areaMap.error) throw new Error(areaMap.error.message);
  const person = new Map(directory.map((row) => [canonicalHrIdKey(row.hrId) ?? "", row]));
  const personName = (hrId: string | null) => {
    if (!hrId) return "Vacant";
    const row = person.get(canonicalHrIdKey(hrId) ?? "");
    return row ? tidyAllCapitalsName(row.fullName) : "Name not on file";
  };
  const areaName = (code: string) => areaNames.get(up(code)) || "Unnamed area";
  const productName = (code: string) => productNames.get(up(code)) || "Unnamed product";

  const areasBySeat = new Map<string, { code: string; name: string }[]>();
  for (const row of (areaMap.data ?? []) as Row[]) {
    const seatId = text(row.rep_seat_id);
    const code = up(row.area_code);
    if (!seatId || !code) continue;
    const list = areasBySeat.get(seatId) ?? [];
    if (!list.some((area) => area.code === code)) list.push({ code, name: text(row.area_name) || areaName(code) });
    areasBySeat.set(seatId, list);
  }
  for (const row of repSeats) {
    const seatId = text(row.seat_id);
    if (!areasBySeat.has(seatId) && up(row.area_code)) {
      areasBySeat.set(seatId, [{ code: up(row.area_code), name: text(row.area_name) || areaName(up(row.area_code)) }]);
    }
  }
  const allAreaCodes = [...new Set([...areasBySeat.values()].flat().map((area) => area.code))];
  const bricks = allAreaCodes.length > 0 ? await loadAreaBrickMaster(allAreaCodes, []) : [];

  const reps: RepInput[] = repSeats.map((row) => {
    const seatId = text(row.seat_id);
    const hrId = text(row.occupant_hr_id) || null;
    const areas = areasBySeat.get(seatId) ?? [];
    const codes = new Set(areas.map((area) => area.code));
    return {
      seatId,
      hrId,
      name: personName(hrId),
      hireDate: hrId ? person.get(canonicalHrIdKey(hrId) ?? "")?.hireDate ?? null : null,
      areaCodes: [...codes],
      areaNames: areas.map((area) => area.name),
      bricks: bricks.filter((brick) => codes.has(brick.areaCode)).map(({ brickId, brickName, current }) => ({ brickId, brickName, current })),
    };
  });
  reps.sort((left, right) => (left.hrId ? 0 : 1) - (right.hrId ? 0 : 1) || left.areaNames.join().localeCompare(right.areaNames.join()));

  // Achievement — the closing's rows, unpublished July-on sales withheld, areas folded as the closing folds.
  const reveal = isConfidentialRevealRole(access.role);
  const restricted = new Set<string>(RESTRICTED_PRODUCT_CODES);
  const achievementRows =
    months.length > 0
      ? applyAchievementAreaMerges(withholdUnpublishedSales(await loadAchievementRange(months[0], months[months.length - 1]), publishedAll)).filter(
          (row) => months.includes(row.period) && (reveal || !restricted.has(up(row.productCode))),
        )
      : [];

  // Brick facts — the closing's invoice rows, one month at a time.
  const factsByMonth = new Map<string, MonthFacts>();
  const loaded = await inBatches(months, CONCURRENCY, async (period) => ({ period, facts: await monthFacts(access, dm.lineLabel, period) }));
  for (const { period, facts } of loaded) if (facts) factsByMonth.set(period, facts);

  // Double visits over the whole window asked, unpublished months included — a visit is not a sale.
  let distribution = distributeDoubleVisits({ dmHrId: dm.dmHrId, pairs: [], rosterHrIds: reps.map((rep) => rep.hrId), activeDays: 0 });
  if (dm.dmHrId) {
    try {
      const dv = await getDoubleVisitDashboardData({ access, dateFrom: visitWindow.from, dateTo: visitWindow.to });
      const dmKey = canonicalHrIdKey(dm.dmHrId);
      const summary = dv.managerSummaries.find((entry) => canonicalHrIdKey(entry.managerHrId) === dmKey);
      distribution = distributeDoubleVisits({
        dmHrId: dm.dmHrId,
        pairs: buildManagerMrPairs(dv.visitLog),
        rosterHrIds: reps.map((rep) => rep.hrId),
        activeDays: summary?.activeDvDays ?? 0,
      });
    } catch {
      // The double-visit read failing must not blank the sales figures; the section says it is missing.
    }
  }

  const yesterday = addDaysIso(today, -1);

  // Each rep's plan against actual — Phoenix CRM's own Plan vs actual report (sent plan days only, a
  // dropped or moved customer out of the denominator), over the rep's territory from the day the rep started
  // (window or hire date) through YESTERDAY: a day not over is never a miss. HR's approved leave moves a
  // planned customer from missed to on leave, exactly as the report does.
  const ownPlanByRep = new Map<string, RepOwnPlan>();
  let ownPlanRead = true;
  let ownPlanLeaveRead = true;
  const planReps = reps
    .filter((rep) => rep.hrId)
    .map((rep) => ({ rep, from: ownPlanStart(visitWindow.from, rep.hireDate) }))
    .filter((entry) => entry.from <= yesterday);
  // Started here, awaited after the visits: the two reads are independent and run side by side.
  const planRead = (async () => {
    if (planReps.length > 0) {
      const planFrom = planReps.reduce((earliest, entry) => (entry.from < earliest ? entry.from : earliest), planReps[0].from);
      try {
        const leave = new Set<string>();
        try {
          const seatByHrId = new Map(planReps.map(({ rep }) => [canonicalHrIdKey(rep.hrId) ?? "", rep.seatId]));
          for (const row of await loadApprovedLeaveDays(seatByHrId.keys(), { from: planFrom, to: yesterday })) {
            const seatId = seatByHrId.get(canonicalHrIdKey(row.hrId) ?? "");
            if (seatId) leave.add(leaveDayKey(seatId, row.day));
          }
        } catch {
          ownPlanLeaveRead = false;
        }
        const rows = await callPhoenixCrm<unknown>("phoenix_crm_report_plan_vs_actual", {
          p_seat_ids: planReps.map(({ rep }) => rep.seatId),
          p_from: planFrom,
          p_to: yesterday,
          p_include_test: false,
        });
        const { groups } = groupPlanByTerritory(Array.isArray(rows) ? rows : [], leave);
        const daysBySeat = new Map<string, PlanDay[]>(groups.map((group) => [group.seatId, group.days]));
        for (const { rep, from } of planReps) {
          ownPlanByRep.set(rep.seatId, ownPlanOf({ days: daysBySeat.get(rep.seatId) ?? [], from, to: yesterday }));
        }
      } catch {
        // The plan failing must not blank the sales or the visits; the section says it could not be read.
        ownPlanRead = false;
      }
    }
  })();

  // Each rep's OWN visits — rows carrying his hr id, from the window's first day (or his hire month) to
  // today; the rate through yesterday. The board's own reads, narrowed to this team: a team the narrowing
  // cannot hold (more than eight people) is said to be unread rather than read company-wide for a year.
  const ownVisitsByRep = new Map<string, RepOwnVisits | null>();
  let ownVisitsRead = true;
  let ownVisitsHolidaysComplete = true;
  const teamHrIds = reps.map((rep) => rep.hrId).filter((hrId): hrId is string => Boolean(hrId));
  if (teamHrIds.length > 0) {
    try {
      const agents = await resolveKpiBoardAgents(
        { kind: "agents", basis: "team", agentHrIds: teamHrIds, label: dm.dmName },
        { from: visitWindow.from, to: today },
      );
      if (!agents) throw new Error("team too wide to narrow");
      const holidays = await loadCallRateHolidays(visitWindow.from, today);
      ownVisitsHolidaysComplete = holidays.complete;
      const [pmOnly, countReport, rateReport] = await Promise.all([
        loadPmOnlyRepKeys(),
        loadCallRateReport({ dateFrom: visitWindow.from, dateTo: today, holidays, agents }),
        yesterday >= visitWindow.from ? loadCallRateReport({ dateFrom: visitWindow.from, dateTo: yesterday, holidays, agents }) : null,
      ]);
      for (const rep of reps) {
        if (!rep.hrId) continue;
        const from = ownVisitsStart(visitWindow.from, rep.hireDate);
        ownVisitsByRep.set(
          rep.seatId,
          ownVisitsOf({
            hrId: rep.hrId,
            countRows: countReport.reps,
            rateRows: rateReport?.reps ?? [],
            from,
            to: today,
            rateTo: yesterday,
            workingDays: countCallRateWorkingDays(from, yesterday, holidays.dates),
            amNotAsked: pmOnly.has(normalizeHrIdForAccess(rep.hrId) ?? ""),
          }),
        );
      }
    } catch {
      // The visits failing must not blank the sales; the section says they could not be read.
      ownVisitsRead = false;
    }
  }

  await planRead;

  const assessed = reps.map((rep) =>
    assessRep({
      rep,
      lineCode: dm.lineCode,
      dmRegionName: dm.regionName,
      months,
      achievementRows,
      facts: factsByMonth,
      productName,
      areaName,
      personName,
      doubleVisits: (rep.hrId && distribution.perRep.get(canonicalHrIdKey(rep.hrId) ?? "")) || NO_DOUBLE_VISITS,
      ownVisits: ownVisitsByRep.get(rep.seatId) ?? null,
      ownPlan: ownPlanByRep.get(rep.seatId) ?? null,
    }),
  );

  return {
    ok: true,
    options,
    availableMonths,
    payload: {
      dm,
      from,
      to,
      months,
      skippedMonths: [...skippedForLength, ...counted.skipped],
      withheldMonths: counted.withheld,
      visitWindow,
      team: {
        achievement: achievementOver(achievementRows, dm.lineCode, allAreaCodes, months),
        reps: reps.filter((rep) => rep.hrId).length,
        vacantSeats: reps.filter((rep) => !rep.hrId).length,
      },
      doubleVisits: distribution.summary,
      ownVisitsRead,
      ownVisitsHolidaysComplete,
      ownPlanRead,
      ownPlanLeaveRead,
      reps: assessed,
      customerPivots: buildCustomerPivots(assessed, months.length),
    },
  };
}
