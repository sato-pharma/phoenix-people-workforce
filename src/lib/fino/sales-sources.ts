/**
 * The questions about sales, stock, seats and coaching: each asks its page's own gate and calls its page's own loader.
 * Every sales and target figure is the published Monthly Closing's. A loader that hides a failed read behind an empty
 * answer is asked together with one that throws, so "nothing" is said only when it was really read.
 */
import { canAccess, type AccessContext } from "@/lib/auth/permissions";
import { canonicalHrIdKey } from "@/lib/hr-id";

import { LINE, MANAGER, probationAnswer, t } from "./answers.ts";
import { isRole, NOT_PUBLISHED, WHEN_PUBLISHED } from "./closing-sources.ts";
import { inPortal, loadPeople, unreadable, type Ask, type Source } from "./people.ts";
import type { FinoSalesQuestionId } from "./questions.ts";
import {
  closingAnswer,
  incentiveAnswer,
  noCoachingAnswer,
  noFigureAnswer,
  productClosingAnswer,
  rankingAnswer,
  satoslimAnswer,
  stockAnswer,
  surveyAnswer,
  targetAnswer,
  trainingNeedsAnswer,
  vacantAnswer,
  type FinoLineClosing,
  type FinoProductClosing,
  type FinoSeat,
} from "./sales-answers.ts";
import { daysBetween, jobText, shiftDay } from "./words.ts";

const both = async (first: boolean, second: () => Promise<boolean>) => first && (await second());

/** Throws when the list of published closings cannot be read: the pages' own loaders answer that with "none published". */
async function closingsAreReadable(today: string): Promise<void> {
  const { loadPublishedPeriodKeys } = await import("@/lib/sales/vs-target");
  await loadPublishedPeriodKeys(shiftDay(today, -365).slice(0, 7), today.slice(0, 7));
}

const score = (sales: number, target: number) => ({ achievement: target > 0 ? sales / target : null, sales, target });

// ── the rankings ────────────────────────────────────────────────────────────────────────────────

type Board = { members: Array<{ hrId: string; managerName: string | null; name: string; totalSales: number; totalTarget: number }>; periods: string[]; sales: number; target: number };

async function readBoard(ask: Ask, kind: "districts" | "reps"): Promise<{ board: Board; period: string } | null> {
  const [service] = await Promise.all([import("@/lib/employee-portal/service"), closingsAreReadable(ask.today)]);
  const load = async (period: string | null): Promise<Board> => {
    if (kind === "districts") {
      const data = await service.getNsmDsmPerformance(ask.access, { period });
      if (!data) throw new Error("The districts' figures could not be read.");
      return { members: data.dsms, periods: data.periods, sales: data.lineTotalSales, target: data.lineTotalTarget };
    }
    const data =
      ask.access.role === "District Manager"
        ? await service.getDsmTeamPerformance(ask.access, { creditRepsByTenure: true, period })
        : await service.getMedRepsPerformance(ask.access, { period });
    if (!data) throw new Error("The reps' figures could not be read.");
    return { members: data.members, periods: data.periods, sales: data.teamTotalSales, target: data.teamTotalTarget };
  };
  // Without a month these pages add every published month up; the question is about the last one.
  const period = (await load(null)).periods[0];
  return period ? { board: await load(period), period } : null;
}

/** The company's own board, for the seats that read every line: the Rankings page, one published month. */
async function companyRanking(ask: Ask, asked: "best" | "district" | "far") {
  const [people, { buildRankingsPage }, { loadPublishedClosingRows }, { totalRows }] = await Promise.all([
    loadPeople(ask.access),
    import("@/lib/sales/rankings-page"),
    import("@/lib/sales/published-closing-rows"),
    import("@/lib/sales/vs-target"),
  ]);
  const { rows } = await loadPublishedClosingRows(ask.access);
  const period = rows.reduce((last, row) => (row.period > last ? row.period : last), "");
  const href = ask.page(asked === "district" ? "dist" : "best");
  if (!period) return noFigureAnswer({ body: WHEN_PUBLISHED, head: NOT_PUBLISHED, href, next: ["smon"], page: "Rankings" });
  const { boards } = await buildRankingsPage({ mode: "month", period });
  const total = totalRows(rows.filter((row) => row.period === period));
  return rankingAnswer({
    ask: asked,
    beside: LINE,
    href,
    page: "Rankings",
    period,
    rows: (asked === "district" ? boards.districtManagers : boards.overall).map((row) => ({
      ...score(row.salesValue, row.targetValue),
      beside: t(row.lineLabel, row.lineLabel),
      hrId: canonicalHrIdKey(row.hrId),
      who: people.who(row.hrId, { name: row.name }),
    })),
    team: { ...score(total.actualValue, total.targetValue), name: t("The company", "الشركة كلها") },
    today: ask.today,
  });
}

const ranking = (kind: "districts" | "reps", asked: "best" | "district" | "far") => async (ask: Ask) => {
  if (!inPortal(ask.access)) return companyRanking(ask, kind === "districts" ? "district" : asked);
  const id = kind === "districts" ? "dist" : asked === "best" ? "best" : "trep";
  const page = kind === "districts" ? "DSMs Performance" : ask.access.role === "District Manager" ? "Team Performance" : "MRs Performance";
  const [people, read] = await Promise.all([loadPeople(ask.access), readBoard(ask, kind)]);
  const href = id === "trep" && page === "MRs Performance" ? ask.page("best") : ask.page(id);
  if (!read) return noFigureAnswer({ body: WHEN_PUBLISHED, head: t("I found no published month for your areas.", "ملقتش شهر منشور لمناطقك."), href, next: ["smon", "tvis"], page });
  return rankingAnswer({
    ask: asked,
    beside: MANAGER,
    href,
    page,
    period: read.period,
    rows: read.board.members.map((row) => ({ ...score(row.totalSales, row.totalTarget), beside: people.named(row.managerName), hrId: canonicalHrIdKey(row.hrId), who: people.who(row.hrId, { name: row.name }) })),
    team: { ...score(read.board.sales, read.board.target), name: t("The whole team", "الفريق كله") },
    today: ask.today,
  });
};

// ── the closing ─────────────────────────────────────────────────────────────────────────────────

type Closing = Awaited<ReturnType<(typeof import("@/lib/sales/monthly-closing-portal"))["loadPortalMonthlyClosing"]>>;

/** The last published closing of every line this person may open, one line after the other. */
async function readClosings(ask: Ask): Promise<Array<{ closing: Closing; code: string; line: string; period: string }>> {
  const [{ loadPortalMonthlyClosing }, { resolveTargetLineCode }] = await Promise.all([import("@/lib/sales/monthly-closing-portal"), import("@/lib/sales/monthly-targets"), closingsAreReadable(ask.today)]);
  const first = await loadPortalMonthlyClosing({ access: ask.access });
  const rest = await Promise.all(first.availableLines.filter((line) => line !== first.line).map((line) => loadPortalMonthlyClosing({ access: ask.access, line })));
  return [first, ...rest].flatMap((closing) => (closing.matrix && closing.line && closing.selectedPeriod ? [{ closing, code: resolveTargetLineCode(closing.line) ?? "", line: closing.line, period: closing.selectedPeriod }] : []));
}

/** The line's own total: national direct orders stand beside the grand total, not inside it. */
const wholeLine = (closing: Closing) => closing.matrix!.companyTotal ?? closing.matrix!.grandTotal;

const lineScore = ({ closing, code, line, period }: Awaited<ReturnType<typeof readClosings>>[number]): FinoLineClosing => {
  const total = wholeLine(closing).rowTotal;
  return { ...score(total.salesValue, total.targetValue ?? 0), code, line, period };
};

const CLOSING_LINES = ["CNS", "Anti Infective", "Pedia"];
const lineKey = (line: string) => line.toLowerCase().replace(/[^a-z]/g, "");

async function mayReadClosing(access: AccessContext): Promise<boolean> {
  const { canAccessPortalClosing } = await import("@/lib/sales/monthly-closing-portal");
  return both(canAccessPortalClosing(access) || isRole(access, ["CEO", "SFE Manager", "Super Admin"]), () => canAccess(access, "sales"));
}

// ── one question, one page ──────────────────────────────────────────────────────────────────────

const mayReadVacancies = (access: AccessContext) => canAccess(access, "vacancies");

const readStock = async (ask: Ask, id: "stock" | "weeks") => {
  const { loadWeeklyStockDashboard } = await import("@/lib/sales/weekly/stock-dashboard-service");
  const { view } = await loadWeeklyStockDashboard({}, ask.access);
  if (!view.asOfWeekStart) {
    return noFigureAnswer({ body: t("I need a stock file from the distributors first.", "لازم ملف مخزون من الموزعين الأول."), head: t("No stock file covers your products yet.", "مفيش ملف مخزون لمنتجاتك لسه."), href: ask.page(id), next: ["tar"], page: "Weekly Stock" });
  }
  return stockAnswer({
    asOf: view.asOfWeekStart,
    href: ask.page(id),
    mine: id === "stock",
    products: view.products.map((row) => ({ name: row.productName, out: row.status === "out_of_stock", units: row.stockUnits, weeks: row.coverWeeks === null ? null : Math.round(row.coverWeeks * 10) / 10 })),
    today: ask.today,
  });
};

const mayOpenRepDevelopment = async (access: AccessContext) => {
  const { canOpenRepDevelopmentTeam } = await import("@/lib/coaching/rep-development/access");
  return both(canOpenRepDevelopmentTeam(access), () => canAccess(access, "rep_development"));
};

/** The lowest first, for whoever may ask «best»: `answerFinoQuestion` asks that question's gate. */
export const weakestReps = ranking("reps", "far");

const readReps = async (access: AccessContext) => (await import("@/lib/coaching/rep-development/service")).getRepDevelopmentWorkspace(access);

export const SALES_SOURCES: Record<FinoSalesQuestionId, Source> = {
  best: {
    answer: ranking("reps", "best"),
    may: (access) => both(inPortal(access) ? isRole(access, ["National Sales Manager", "Regional Manager"]) : isRole(access, ["CEO", "SFE Manager", "Super Admin"]), () => canAccess(access, "sales")),
  },
  close: {
    answer: async (ask) => {
      const closings = (await readClosings(ask)).map(lineScore);
      if (!closings.length) return noFigureAnswer({ body: WHEN_PUBLISHED, head: NOT_PUBLISHED, href: ask.page("close"), next: ["smon"], page: "Monthly Closing" });
      const read = new Set(closings.map((row) => lineKey(row.line)));
      return closingAnswer({ href: ask.page("close"), lines: closings, today: ask.today, unpublished: CLOSING_LINES.filter((line) => !read.has(lineKey(line))) });
    },
    may: mayReadClosing,
  },
  dist: {
    answer: ranking("districts", "district"),
    may: (access) => both(inPortal(access) ? isRole(access, ["National Sales Manager", "Regional Manager"]) : isRole(access, ["CEO", "SFE Manager", "Super Admin"]), () => canAccess(access, "sales")),
  },
  inc: {
    answer: async (ask) => {
      const [{ getEmployeePortalIncentiveData }, { shownIncentiveFigure }] = await Promise.all([import("@/lib/employee-portal/service"), import("@/lib/incentives/shown-figures")]);
      const data = await getEmployeePortalIncentiveData(ask.access);
      if (data.sales.incentiveClosingUnread) throw new Error("The months of the incentive could not be read.");
      const shown = shownIncentiveFigure(data);
      if (!shown) return noFigureAnswer({ body: t("It starts with the first published month of the semester.", "بيبدأ مع أول شهر منشور في السيمستر."), head: t("There is no incentive target for you yet.", "لسه مفيش تارجت إنسنتف ليك."), href: ask.page("inc"), next: ["tar", "kpi"], page: "Incentive" });
      return incentiveAnswer({
        achievement: shown.achievementPercent / 100,
        href: ask.page("inc"),
        months: shown.periods,
        sales: shown.semesterSales,
        sato: shown.pediaSplit && { ...score(shown.pediaSplit.satoSales, shown.pediaSplit.satoTarget), withheld: shown.pediaSplit.satoHalfWithheld },
        semester: shown.semesterLabel,
        target: shown.semesterTarget,
        today: ask.today,
      });
    },
    may: (access) => canAccess(access, "incentive"),
  },
  needs: {
    answer: async (ask) => {
      const [people, workspace, { teamTnaFor }, vocabulary] = await Promise.all([
        loadPeople(ask.access),
        readReps(ask.access),
        import("@/lib/coaching/rep-development/calculations"),
        import("@/lib/coaching/rep-development/vocabulary"),
      ]);
      const teams = new Map<string, Array<(typeof workspace.reps)[number]>>();
      for (const rep of workspace.reps) if (rep.managerName) teams.set(rep.managerName, [...(teams.get(rep.managerName) ?? []), rep]);
      const rated = [...teams].map(([manager, reps]) => ({ manager, ...teamTnaFor(reps.map((rep) => rep.tnaRatings)) }));
      if (!rated.some((team) => team.repsRated > 0)) {
        return noFigureAnswer({ body: t("The needs come from the surveys the district managers hand in.", "الاحتياجات بتيجي من الاستبيانات اللي مديرين المناطق بيسلّموها."), head: t("No competency survey is handed in yet.", "لسه مفيش استبيان كفاءات اتسلّم."), href: ask.page("needs"), next: ["nocoach", "survey"], page: "Rep Development" });
      }
      return trainingNeedsAnswer({
        href: ask.page("needs"),
        surveyed: rated.filter((team) => team.repsRated > 0).length,
        teams: rated.flatMap((team) => {
          const top = [...team.rows].sort((a, b) => b.belowTarget - a.belowTarget || (a.teamAverage ?? 9) - (b.teamAverage ?? 9))[0];
          if (!team.repsRated || !top?.belowTarget) return [];
          return [{ below: top.belowTarget, manager: people.named(team.manager)!, owner: vocabulary.competencyTrainingOwner(top.id), rated: team.repsRated, skill: vocabulary.competencies.find((entry) => entry.id === top.id)?.name ?? top.id }];
        }),
        unrated: rated.filter((team) => !team.repsRated).length,
      });
    },
    may: mayOpenRepDevelopment,
  },
  nocoach: {
    answer: async (ask) => {
      const [people, workspace] = await Promise.all([loadPeople(ask.access), readReps(ask.access)]);
      return noCoachingAnswer({
        all: workspace.reps.length,
        href: `${ask.page("nocoach")}?coaching=without`,
        people: workspace.reps
          .filter((rep) => rep.coaching.count === 0)
          .sort((a, b) => (b.coaching.daysSinceVisit ?? 9999) - (a.coaching.daysSinceVisit ?? 9999) || a.name.localeCompare(b.name))
          .map((rep) => ({ daysSince: rep.coaching.daysSinceVisit, line: rep.lineName, manager: people.named(rep.managerName), who: people.who(rep.hrId, { name: rep.name }) })),
        year: workspace.year,
      });
    },
    may: mayOpenRepDevelopment,
  },
  pclose: {
    answer: async (ask) => {
      const [closings, { isSyntheticDirectArea }] = await Promise.all([readClosings(ask), import("@/lib/sales/closing-direct-area")]);
      if (!closings.length) return noFigureAnswer({ body: WHEN_PUBLISHED, head: NOT_PUBLISHED, href: ask.page("pclose"), next: ["smon"], page: "Monthly Closing" });
      const products = closings.flatMap(({ closing, code, line }): FinoProductClosing[] => {
        const areas = closing.matrix!.regions.flatMap((region) => region.areas).filter((area) => !isSyntheticDirectArea(area));
        return closing.matrix!.columns.flatMap((column, index) => {
          const total = wholeLine(closing).cells[index];
          if (!total || (!total.salesValue && !total.targetValue)) return [];
          const spots = areas
            .flatMap((area) => (area.cells[index]?.achievement == null ? [] : [{ area: area.areaName, share: area.cells[index].achievement! }]))
            .sort((a, b) => b.share - a.share);
          return [{ ...score(total.salesValue, total.targetValue ?? 0), best: spots[0] ?? null, code: column.productCode, line, lineCode: code, name: column.productName, weakest: spots.length > 1 ? spots.at(-1)! : null }];
        });
      });
      return productClosingAnswer({ href: ask.page("pclose"), lines: closings.map(lineScore), products, today: ask.today });
    },
    may: mayReadClosing,
  },
  slim: {
    answer: async (ask) => {
      const [{ readSatoslimSummary }, { rangeDates }, { staleHours }] = await Promise.all([
        import("@/lib/satoslim-orders/summary"),
        import("@/lib/satoslim-orders/summary-shape"),
        import("@/lib/satoslim-orders/daily-report-content"),
      ]);
      const { from, to } = rangeDates("yesterday", ask.today);
      const read = await readSatoslimSummary(from, to);
      if (!read.ok) throw new Error(read.message);
      const { orders, units, value } = read.summary.totals;
      return satoslimAnswer({
        day: from,
        href: ask.page("slim"),
        // A copy that is stuck reads as a quiet day, so its own health is asked with it.
        late: !read.sync?.lastSuccessAt || Boolean(read.sync.lastError) || staleHours(read.sync.lastSuccessAt, new Date()) !== null,
        orders,
        today: ask.today,
        units,
        value,
      });
    },
    may: async (access) => (await import("@/lib/satoslim-orders/access")).canViewSatoslimDashboard(access.role, access.hrId),
  },
  stock: {
    answer: (ask) => readStock(ask, "stock"),
    may: async (access) => both((await import("@/lib/sales/weekly/stock-dashboard-service")).isPortalWeeklyStockRole(access.role), () => canAccess(access, "sales")),
  },
  survey: {
    answer: async (ask) => {
      const [people, { quarter, raters }] = await Promise.all([loadPeople(ask.access), import("@/lib/coaching/skills-survey/outstanding").then((survey) => survey.getSkillsSurveyRaterStanding(ask.access))]);
      const nextQuarter = quarter.quarter === 4 ? `${quarter.year + 1}-01-01` : `${quarter.year}-${String(quarter.quarter * 3 + 1).padStart(2, "0")}-01`;
      return surveyAnswer({
        all: raters.length,
        daysLeft: Math.max(0, daysBetween(ask.today, nextQuarter) - 1),
        href: ask.page("survey"),
        managers: raters.filter((row) => row.left > 0).map((row) => ({ left: row.left, team: row.team, who: people.who(row.raterHrId, { name: row.raterName }) })),
        quarter: `Q${quarter.quarter} ${quarter.year}`,
      });
    },
    may: async (access) => both((await import("@/lib/coaching/skills-survey/access")).canOpenSkillsSurvey(access), () => canAccess(access, "coaching_skills_survey")),
  },
  tar: {
    answer: async (ask) => {
      if (ask.when) return (await import("./closing-sources.ts")).answerOwnTarget(ask);
      const { buildVsTargetDashboard } = await import("@/lib/sales/vs-target-page");
      const data = await buildVsTargetDashboard(ask.access, null);
      if (data.isEmptyScope || !data.salesLoaded) {
        return noFigureAnswer({
          body: WHEN_PUBLISHED,
          head: data.isEmptyScope ? t("I found no sales area in your name.", "ملقتش منطقة مبيعات باسمك.") : NOT_PUBLISHED,
          href: ask.page("tar"),
          next: ["inc", "stock"],
          page: "Sales vs Target",
        });
      }
      return targetAnswer({
        href: ask.page("tar"),
        period: data.period,
        products: data.products.map((row) => ({ achievement: row.current.achievementValue, code: row.key, name: row.name, sales: row.current.actualValue, target: row.current.targetValue })),
        today: ask.today,
        total: { achievement: data.totals.achievementValue, sales: data.totals.actualValue, target: data.totals.targetValue },
      });
    },
    may: (access) => canAccess(access, "sales"),
  },
  tprob: {
    answer: async (ask) => {
      const [people, { getProbationTrackerRows }, { probationDecisionsDue }] = await Promise.all([loadPeople(ask.access), import("@/lib/probation/service"), import("@/lib/needs-you/sources")]);
      const me = ask.hrId.toUpperCase();
      const rows = probationDecisionsDue(await getProbationTrackerRows(ask.access)).filter((row) => String(row.hr_id).toUpperCase() !== me);
      return probationAnswer({
        href: ask.page("tprob"),
        page: "Probation Tracker",
        people: rows.map((row) => ({ daysLeft: row.days_remaining, end: row.probation_end_date, who: people.who(row.hr_id, { job: row.job_title, name: row.full_name }) })),
        today: ask.today,
        until: shiftDay(ask.today, 30),
      });
    },
    may: (access) => both(isRole(access, ["District Manager", "Regional Manager", "National Sales Manager", "Training Manager"]), () => canAccess(access, "probation")),
  },
  trep: {
    answer: ranking("reps", "far"),
    may: (access) => both(isRole(access, ["District Manager", "Regional Manager", "National Sales Manager"]), () => canAccess(access, "sales")),
  },
  vacc: {
    answer: async (ask) => {
      const [people, report] = await Promise.all([loadPeople(ask.access), import("@/lib/reports/organogram").then((organogram) => organogram.getScopedVacancyReport(ask.access))]);
      if (report.diagnostic) unreadable("the scope of the vacancy report", report.diagnostic);
      if (report.diagnostic && !report.rows.length) throw new Error("The vacancy report has no scope for this person.");
      return vacantAnswer({ href: ask.page("vacc"), page: "Vacancies Report", seats: report.rows.filter((row) => row.status === "open").map((row) => seatOf(row, people.named(row.managerName))), today: ask.today, whole: true });
    },
    may: mayReadVacancies,
  },
  vacp: {
    answer: async (ask) => {
      const [people, data] = await Promise.all([loadPeople(ask.access), import("@/lib/employee-portal/service").then((service) => service.getEmployeePortalVacancies(ask.access))]);
      if (!data) throw new Error("The vacancies could not be read.");
      return vacantAnswer({ href: ask.page("vacp"), page: "Vacancies", seats: data.vacancies.map((row) => seatOf(row, people.named(row.managerName))), today: ask.today, whole: false });
    },
    may: mayReadVacancies,
  },
  weeks: { answer: (ask) => readStock(ask, "weeks"), may: (access) => canAccess(access, "weekly_sales") },
};

function seatOf(row: { areaName: string | null; createdAt: string; jobTitle: string | null; lineName: string | null; regionName: string | null }, manager: FinoSeat["manager"]): FinoSeat {
  return { area: row.areaName, job: jobText(row.jobTitle), line: row.lineName, manager, region: row.regionName, since: row.createdAt.slice(0, 10) };
}
