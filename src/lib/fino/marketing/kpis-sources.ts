/** Where the marketing seats' answers about the reps' KPIs, ranks and customer potential come from: each page's own gate and its own loader. Server only. */
import { canAccess, type AccessContext } from "@/lib/auth/permissions";
import type { KpiRepRow, KpisBoard } from "@/lib/crm/kpis-board";
import type { RepsListForRep } from "@/lib/crm/reps-list";
import type { EarlyBirdsRepScore } from "@/lib/early-birds/types";
import { canonicalHrIdKey } from "@/lib/hr-id";
import type { RangeCustomer } from "@/lib/phoenix-crm/potential-ranges-rules";
import type { PotentialSalesCustomer } from "@/lib/phoenix-crm/potential-sales-rules";
import type { PhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import type { RankBoardRow } from "@/lib/rep-ranks/server/read";

import { t } from "../answers.ts";
import { FINO_RANK_MEASURES } from "../field-answers.ts";
import { mayReadKpis, readBoard, readViewer } from "../field-sources.ts";
import { loadPeople, type Ask, type People, type Source } from "../people.ts";
import type { FinoText } from "../types.ts";
import {
  birdDistrictAnswer,
  callRateAnswer,
  customerListAnswer,
  customerSalesAnswer,
  earlyBirdsAnswer,
  highNotVisitedAnswer,
  kpiTeamAnswer,
  kpiTeamsAnswer,
  lowSalesAnswer,
  potentialRepAnswer,
  potentialRepsAnswer,
  productCustomersAnswer,
  productReachAnswer,
  prospectRegionAnswer,
  prospectsAnswer,
  rangesAnswer,
  rankOfRepAnswer,
  ranksAnswer,
  repsListAnswer,
  repStartsAnswer,
  repVisitedAnswer,
  startsAnswer,
  vacantListsAnswer,
  type CustomerShop,
  type HighCustomer,
  type KpiFigures,
  type KpiRep,
  type ListCounts,
  type ListedCustomer,
  type LowCustomer,
  type PotentialCustomer,
  type RankRow,
} from "./kpis-answers.ts";
import type { KpisQuestionId } from "./kpis-questions.ts";
import type { Drill } from "./press.ts";

const named = (people: People, name: string | null | undefined): FinoText => people.named(name) ?? t("—", "—");

/** Phoenix CRM's own gate, then the page's. Somebody the module does not know is refused, never shown an empty page. */
async function mayReadCrm(access: AccessContext, page: (viewer: PhoenixCrmViewer) => Promise<boolean>): Promise<boolean> {
  if (!(await canAccess(access, "phoenix_crm"))) return false;
  const viewer = await readViewer(access).catch(() => null);
  return viewer ? page(viewer) : false;
}

/** Whether a line is one of this marketer's. The recognition boards show the whole company, and the answer keeps to theirs. */
async function ownLines(access: AccessContext): Promise<(line: string | null | undefined) => boolean> {
  const [{ resolveSalesAccessScope }, { normalizeLineKey }] = await Promise.all([import("@/lib/sales/access-scope"), import("@/lib/sales/confidential-products")]);
  const { allowedLineNames } = await resolveSalesAccessScope(access);
  if (allowedLineNames === null) return () => true;
  const lines = new Set([...allowedLineNames].map((line) => normalizeLineKey(line)));
  return (line) => lines.has(normalizeLineKey(line));
}

// ── KPIs, and the call rate ─────────────────────────────────────────────────────────────────────

const judgedOf = (row: KpiRepRow) => row.phoenix?.frequency.judged ?? row.onPlanDoctors + row.underDoctors + row.overDoctors;

const kpiRep = (people: People, row: KpiRepRow): KpiRep => ({
  am: row.hasCallRate ? row.amRate : null,
  amNotAsked: Boolean(row.amNotAsked),
  area: row.areaName,
  coverage: row.hasMeasurablePlan ? row.coveragePct : null,
  frequency: row.hasMeasurablePlan && judgedOf(row) > 0 ? row.frequencyPct : null,
  hrId: canonicalHrIdKey(row.agentHrId),
  name: people.who(row.agentHrId, { name: row.repName }).name,
  noVisits: !row.hasCallRate,
  pharmacies: row.hasCallRate ? row.pharmacyRate : null,
  pm: row.hasCallRate ? row.pmRate : null,
  tooNew: Boolean(row.justStarted),
});

/** A team's figures from its own rows, by the board's own arithmetic: the one its tiles are drawn from. */
async function figuresOf(board: KpisBoard, rows: readonly KpiRepRow[]): Promise<KpiFigures> {
  const { kpiTeamFigures, sumKpiTeamTotals } = await import("@/lib/crm/kpis-board");
  const totals = sumKpiTeamTotals(rows);
  const figures = kpiTeamFigures(totals, board.kpiRules ?? "legacy");
  const judged = board.kpiRules === "phoenix" ? totals.gradedDoctors : totals.plannedDoctors;
  return { am: figures.amRate, coverage: totals.plannedDoctors ? figures.coveragePct : null, frequency: judged ? figures.frequencyPct : null, pharmacies: figures.pharmacyRate, pm: figures.pmRate };
}

const targetsOf = (board: KpisBoard) => ({ am: board.amTarget, coverage: board.coverageFloorPct, pm: board.pmTarget });

async function teamsOf(board: KpisBoard) {
  const { groupKpiRepsByTeam } = await import("@/lib/crm/kpi-coverage-teams");
  return groupKpiRepsByTeam(board.reps).map((team) => {
    const rows = team.members.map((member) => member.row);
    const lines = [...new Set(rows.flatMap((row) => row.lineName ?? []))];
    return { code: `${team.regionName}|${team.managerName}`, managerName: team.managerMissing ? null : team.managerName, place: [team.regionName, ...lines].join(" · "), rows };
  });
}

const teamDrill: Drill = async (ask, code) => {
  const [board, people] = await Promise.all([readBoard(ask), loadPeople(ask.access)]);
  const team = (await teamsOf(board)).find((entry) => entry.code === code);
  if (!team) return null;
  return kpiTeamAnswer({
    all: await figuresOf(board, team.rows),
    href: ask.page("ksum"),
    manager: team.managerName ? named(people, team.managerName) : t(team.place, team.place),
    month: board.month,
    reps: team.rows.map((row) => kpiRep(people, row)),
    targets: targetsOf(board),
    today: ask.today,
  });
};

/** The rep's own two lists, as the Coverage page opens them: who was visited, how many times and when. */
const visitedDrill: Drill = async (ask, code) => {
  const key = canonicalHrIdKey(code);
  if (!key) return null;
  const [board, people] = await Promise.all([readBoard(ask, `hr:${key}`), loadPeople(ask.access)]);
  const row = board.reps.find((rep) => canonicalHrIdKey(rep.agentHrId) === key);
  if (!row) return null;
  const list = board.coverageDetail?.repKey === row.coverageRepKey ? board.coverageDetail : null;
  // A rep with nothing planned has no list to open; any other rep without one was not read.
  if (!list && row.plannedDoctors > 0) throw new Error("The rep's customers could not be read.");
  return repVisitedAnswer({
    customers: (list?.covered ?? []).map((doctor) => ({ grade: doctor.grade, lastVisit: doctor.lastVisitDate, name: doctor.name, speciality: doctor.speciality, visits: doctor.visits })),
    href: ask.page("kcall"),
    month: board.month,
    notVisited: list?.notCovered.length ?? 0,
    rep: kpiRep(people, row),
    targets: targetsOf(board),
    today: ask.today,
  });
};

// ── Early Birds ─────────────────────────────────────────────────────────────────────────────────

const mayReadBirds = (access: AccessContext) => canAccess(access, "early_birds");

async function birdScope(access: AccessContext) {
  const scope = await (await import("@/lib/early-birds/permissions")).resolveEarlyBirdsScope(access);
  if (scope.directoryUnavailable) throw new Error("The districts of Early Birds could not be read.");
  return scope;
}

/** One district's board. The loader answers a failure as an empty board, and that is thrown here. */
async function birdBoard(district: { hrId: string; name: string }) {
  const board = await (await import("@/lib/early-birds/service")).getEarlyBirdsBoard({ managerHrId: district.hrId, managerName: district.name });
  if (board.error || board.ranking.scores.length === 0) throw new Error("A district of Early Birds could not be read.");
  return { board, district };
}

/** Every district with a rep on this marketer's lines. */
async function readBirds(ask: Ask) {
  const [scope, mine, { mapWithConcurrency }, { getEmployeeDirectoryRows }] = await Promise.all([
    birdScope(ask.access),
    ownLines(ask.access),
    import("@/lib/reconciliation/concurrency"),
    import("@/lib/employees/employee-directory"),
  ]);
  const managers = new Set((await getEmployeeDirectoryRows()).filter((row) => mine(row.lineName)).map((row) => canonicalHrIdKey(row.managerHrId)));
  const districts = scope.districts.filter((district) => managers.has(canonicalHrIdKey(district.hrId)));
  const boards = await mapWithConcurrency(districts, 6, birdBoard);
  return boards
    .map(({ board, district }) => ({ board, district, scores: board.ranking.scores.filter((score) => mine(board.profiles.get(score.hrIdKey)?.lineName)) }))
    .filter((entry) => entry.scores.length > 0);
}

const pointsOf = (score: EarlyBirdsRepScore) => Math.round(score.totalScore * 1000);
const managerOn = (people: People, district: { hrId: string; name: string }) => people.who(district.hrId, { name: district.name }).name;
const birdCode = (district: { hrId: string }, score: EarlyBirdsRepScore) => `${district.hrId}|${score.hrIdKey}`;

/** The district named in a press, or null when it is not one this person's page offers. */
async function pressedDistrict(ask: Ask, hrId: string) {
  const scope = await birdScope(ask.access);
  const district = scope.districts.find((entry) => entry.hrId === hrId);
  return district ? birdBoard(district) : null;
}

// ── Phoenix Ranks ───────────────────────────────────────────────────────────────────────────────

/** The portal's own copy of the board: the office's carries figures a portal seat never sees. */
const readRanks = async () => (await import("@/lib/rep-ranks/server/read")).loadRankBoard({ audience: "portal", kind: "month", windowKey: null });
const rankRow = (people: People, row: RankBoardRow): RankRow => ({
  area: row.areaName,
  code: row.hrIdKey,
  company: row.ranked ? row.companyPosition : null,
  line: row.lineName,
  name: named(people, row.repName),
  place: row.ranked ? row.linePosition : null,
  score: row.ranked ? row.total : null,
  title: t(row.rank.english, row.rank.arabic),
});

// ── Reps List ───────────────────────────────────────────────────────────────────────────────────

async function mayReadLists(access: AccessContext): Promise<boolean> {
  const { canAccessDoctorList } = await import("@/lib/crm/doctor-list-access");
  return canAccessDoctorList(access) && (await canAccess(access, "crm_visits"));
}

const listScope = async (access: AccessContext) => (await import("@/lib/crm/doctor-list-access")).getDoctorListScope(access);

/** AM, PM and pharmacies apart, by the rep: the board prints AM and PM as one count of contacts. */
async function listCounts(): Promise<(hrId: string) => ListCounts> {
  const { getRepListSummaries } = await import("@/lib/crm/contact-lists");
  const byRep = new Map((await getRepListSummaries()).map((row) => [canonicalHrIdKey(row.hrId), row]));
  return (hrId) => {
    const row = byRep.get(canonicalHrIdKey(hrId));
    return { am: row?.amCount ?? 0, pharmacies: row?.pharmacyCount ?? 0, pm: row?.pmCount ?? 0 };
  };
}

const listed = (list: RepsListForRep | null): ListedCustomer[] =>
  (list?.groups ?? []).flatMap((group) =>
    group.rows.map((row) => ({ brick: group.mapped ? group.heading : null, grade: row.grade, lastVisit: row.activity?.lastVisitDate ?? null, list: row.listType, name: row.name, speciality: row.speciality })),
  );

async function readRepsList(ask: Ask, rep?: string) {
  const { getRepsListBoard } = await import("@/lib/crm/reps-list-board");
  const board = await getRepsListBoard({ params: rep ? { rep } : {}, scope: await listScope(ask.access) });
  if (board.scopeReason) throw new Error(board.scopeReason);
  return board;
}

async function readVacantAreas(ask: Ask, vacancy?: string) {
  const { getVacantAreasBoard } = await import("@/lib/crm/reps-list-vacant-areas");
  const board = await getVacantAreasBoard({ params: vacancy ? { vacancy } : {}, scope: await listScope(ask.access) });
  if (board.scopeReason) throw new Error(board.scopeReason);
  return board;
}

// ── Customer potential, its summary, and the sales beside it ────────────────────────────────────

const mayReadPotential = (access: AccessContext) => mayReadCrm(access, async (viewer) => (await import("@/lib/phoenix-crm/server/customer-potential-board")).canReadPotentialBoard(viewer));
const mayReadRanges = (access: AccessContext) => mayReadCrm(access, async (viewer) => (await import("@/lib/phoenix-crm/server/potential-ranges")).canReadPotentialRanges(viewer));
/** The customers of high potential come from the Potential summary's own reader, so its gate is asked too. */
const mayReadPotentialSales = async (access: AccessContext) => (await mayReadCrm(access, async (viewer) => (await import("@/lib/phoenix-crm/server/potential-sales")).canReadPotentialSales(viewer))) && (await mayReadRanges(access));

const potentialRepDrill: Drill = async (ask, code) => {
  const [viewer, { loadPotentialDashboard }, { readPotentialQuery }, people] = await Promise.all([
    readViewer(ask.access),
    import("@/lib/phoenix-crm/server/potential-dashboard"),
    import("@/lib/phoenix-crm/potential-dashboard-rules"),
    loadPeople(ask.access),
  ]);
  const read = (page: number) => loadPotentialDashboard(viewer, { ...readPotentialQuery({ rep: code, view: "detailed" }), page });
  const first = await read(1);
  const place = first.places.find((entry) => entry.seatId === code && entry.repName !== null);
  // The page drops a rep outside the reader's reach and opens everybody instead: never answered as this one.
  if (!place || first.query.rep !== code || !first.detailed) return null;
  const customers = [...first.detailed.customers];
  for (let page = 2; page <= first.detailed.pages; page += 1) {
    const next = (await read(page)).detailed;
    if (!next) throw new Error("A page of the rep's customers could not be read.");
    customers.push(...next.customers);
  }
  return potentialRepAnswer({
    customers: customers.map((row): PotentialCustomer => ({ name: row.customerName, pharmacies: row.pharmacies.map((pharmacy) => pharmacy.name), potential: row.potential.map((entry) => ({ family: entry.family, rx: entry.rxPerMonth })), stage: row.stage })),
    href: ask.page("kpot"),
    rep: named(people, place.repName),
  });
};

/** The customers above 15 prescriptions a month, of one product or of any. An empty reach is nobody. */
async function readHigh(viewer: PhoenixCrmViewer, product: string | null) {
  const { loadPotentialRangeCustomers } = await import("@/lib/phoenix-crm/server/potential-ranges");
  return (await loadPotentialRangeCustomers(viewer, { line: null, product, range: "above-15", rep: null, team: null }))?.customers ?? [];
}

const highCustomer = (people: People, row: RangeCustomer): HighCustomer => ({ area: row.areaName, brick: row.brick, grade: row.grade, lastVisit: row.lastVisit, name: row.name, products: row.products, rep: named(people, row.repName), rx: row.rx, speciality: row.speciality });

const rangeProductDrill: Drill = async (ask, code) => {
  const viewer = await readViewer(ask.access);
  const { loadPotentialRanges } = await import("@/lib/phoenix-crm/server/potential-ranges");
  const [page, people] = await Promise.all([loadPotentialRanges(viewer), loadPeople(ask.access)]);
  if (!page.products.some((product) => product.family === code)) return null;
  return productCustomersAnswer({ customers: (await readHigh(viewer, code)).map((row) => highCustomer(people, row)), family: code, href: ask.page("krange"), today: ask.today });
};

/**
 * Those customers with what their linked pharmacies bought. The page itself prints 25 customers at a time, so the same
 * engine is asked for exactly the customers this person's own Potential summary gave, and for nobody else.
 */
async function readSalesOf(viewer: PhoenixCrmViewer, customerIds: string[]): Promise<PotentialSalesCustomer[]> {
  if (!customerIds.length) return [];
  const [{ loadPotentialSalesOfCustomers }, { EMPTY_PROBE }] = await Promise.all([import("@/lib/phoenix-crm/server/potential-sales"), import("@/lib/phoenix-crm/approval-potential-rules")]);
  return (await loadPotentialSalesOfCustomers({ cairoToday: viewer.cairoToday, customerIds, probe: EMPTY_PROBE })).customers.flatMap((row) => (row.asked ? [row.customer] : []));
}

const lastClosed = (customer: PotentialSalesCustomer) => customer.months.filter((month) => month.closed).at(-1)?.period ?? null;

async function lowSales(ask: Ask, id: "kpsal" | "kpsum", product: string | null) {
  const viewer = await readViewer(ask.access);
  const [high, people, { rangeOf }] = await Promise.all([readHigh(viewer, product), loadPeople(ask.access), import("@/lib/phoenix-crm/potential-ranges-rules")]);
  const sales = await readSalesOf(viewer, high.map((row) => row.customerId));
  const rows: LowCustomer[] = [];
  let [noCode, notClosed] = [0, 0];
  for (const customer of sales) {
    const month = lastClosed(customer);
    // No code is "not known", and a month not published is "not closed": neither one is a customer who bought nothing.
    if (!customer.pharmacies.some((pharmacy) => pharmacy.hasCode)) noCode += 1;
    else if (!month) notClosed += 1;
    else
      for (const entry of customer.products)
        if (rangeOf(entry.rx) === "above-15" && (product === null || entry.family === product))
          rows.push({ area: customer.areaName, boxes: entry.months[month]?.boxes ?? 0, code: customer.customerId, family: entry.family, month, name: customer.customerName, rep: named(people, customer.repName), rx: entry.rx });
  }
  return lowSalesAnswer({ href: ask.page(id), noCode, notClosed, product, rows, today: ask.today });
}

const customerSalesDrill: Drill = async (ask, code) => {
  const viewer = await readViewer(ask.access);
  if (!(await readHigh(viewer, null)).some((row) => row.customerId === code)) return null;
  const [[customer], people] = await Promise.all([readSalesOf(viewer, [code]), loadPeople(ask.access)]);
  const month = customer && lastClosed(customer);
  if (!customer || !month) throw new Error("The customer's sales could not be read.");
  return customerSalesAnswer({
    area: customer.areaName,
    href: ask.page("kpsal"),
    month,
    name: customer.customerName,
    products: customer.products.map((product) => ({ boxes: product.months[month]?.boxes ?? 0, family: product.family, rx: product.rx })),
    rep: named(people, customer.repName),
    shops: customer.pharmacies.map((pharmacy): CustomerShop => {
      const boxes = Object.entries(pharmacy.months[month]?.split ?? {}).flatMap(([family, units]) => (units > 0 ? [{ family, units }] : []));
      return { boxes, name: pharmacy.name, shared: pharmacy.sharedWith, state: pharmacy.waiting ? "waiting" : !pharmacy.hasCode ? "no-code" : boxes.length ? "bought" : "none" };
    }),
    today: ask.today,
  });
};

// ── Prospection ─────────────────────────────────────────────────────────────────────────────────

/** One region of the map. The loader never throws and says why in `unavailable`: a failed read is thrown here. */
async function readRegion(viewer: PhoenixCrmViewer, id: string | null) {
  const view = await (await import("@/lib/prospection/server")).loadProspection(viewer, id);
  if (view.unavailable === "map") throw new Error("The map of Prospection could not be read.");
  return view;
}

export const KPIS_SOURCES: Record<KpisQuestionId, Source> = {
  kbird: {
    answer: async (ask) => {
      const [boards, people] = await Promise.all([readBirds(ask), loadPeople(ask.access)]);
      const { currentEarlyBirdsPeriod } = await import("@/lib/early-birds/period");
      const period = boards[0]?.board.period ?? currentEarlyBirdsPeriod(ask.today);
      return earlyBirdsAnswer({
        districts: boards.map(({ board, district, scores }) => {
          const ranked = scores.filter((score) => score.eligible);
          const first = ranked[0];
          return {
            code: district.hrId,
            leader: first ? { area: board.profiles.get(first.hrIdKey)?.areaName ?? null, name: people.who(first.hrId, { name: first.name }).name, points: pointsOf(first), start: first.medianStartMinutes } : null,
            manager: managerOn(people, district),
          };
        }),
        from: period.startIso,
        href: ask.page("kbird"),
        to: period.endIso,
        today: ask.today,
      });
    },
    may: mayReadBirds,
  },
  kcall: {
    answer: async (ask) => {
      const [board, people] = await Promise.all([readBoard(ask), loadPeople(ask.access)]);
      return callRateAnswer({ all: await figuresOf(board, board.reps), holidaysRead: board.holidaysComplete, href: ask.page("kcall"), month: board.month, reps: board.reps.map((row) => kpiRep(people, row)), targets: targetsOf(board), today: ask.today });
    },
    may: mayReadKpis,
  },
  khigh: {
    answer: async (ask) => {
      const viewer = await readViewer(ask.access);
      const [high, people, { isNotVisited, NOT_VISITED_DAYS }] = await Promise.all([readHigh(viewer, null), loadPeople(ask.access), import("@/lib/phoenix-crm/potential-ranges-rules")]);
      return highNotVisitedAnswer({ all: high.length, customers: high.filter((row) => isNotVisited(row.lastVisit, viewer.cairoToday)).map((row) => highCustomer(people, row)), days: NOT_VISITED_DAYS, href: ask.page("khigh"), today: ask.today });
    },
    may: mayReadRanges,
  },
  klist: {
    answer: async (ask) => {
      const [board, countsOf, people] = await Promise.all([readRepsList(ask), listCounts(), loadPeople(ask.access)]);
      return repsListAnswer({ href: ask.page("klist"), reps: board.reps.map((rep) => ({ ...countsOf(rep.hrId), area: rep.areaNames.join(" + "), code: rep.repKey, manager: people.named(rep.team.managerName), name: people.who(rep.hrId, { name: rep.name }).name })) });
    },
    may: mayReadLists,
  },
  kpot: {
    answer: async (ask) => {
      const [viewer, { loadPotentialDashboard }, { readPotentialQuery }, people] = await Promise.all([
        readViewer(ask.access),
        import("@/lib/phoenix-crm/server/potential-dashboard"),
        import("@/lib/phoenix-crm/potential-dashboard-rules"),
        loadPeople(ask.access),
      ]);
      const { territories } = await loadPotentialDashboard(viewer, readPotentialQuery({}));
      if (!territories) throw new Error("The potential board answered without its territories.");
      const worked = territories.filter((row) => row.repName !== null);
      return potentialRepsAnswer({
        href: ask.page("kpot"),
        reps: worked.map((row) => ({ area: row.areaName, code: row.seatId, filled: row.filled, line: row.lineName, name: named(people, row.repName), ready: row.ready, started: row.started, untouched: row.untouched })),
        vacant: territories.length - worked.length,
      });
    },
    may: mayReadPotential,
  },
  kpros: {
    answer: async (ask) => {
      const [viewer, people, { mapWithConcurrency }, { isUnstated }] = await Promise.all([readViewer(ask.access), loadPeople(ask.access), import("@/lib/reconciliation/concurrency"), import("@/lib/prospection/rules")]);
      const { choices } = await readRegion(viewer, null);
      const regions = choices.filter((choice) => choice.kind === "region");
      const views = await mapWithConcurrency(regions, 5, (region) => readRegion(viewer, region.id));
      return prospectsAnswer({
        href: ask.page("kpros"),
        regions: regions.map((region, index) => {
          const of = (kind: string) => views[index].places.filter((place) => place.kind === kind && !isUnstated(place)).length;
          return { clinics: of("clinic"), code: region.id, doctors: of("doctor"), hospitals: of("hospital"), manager: region.people === "Vacant" ? null : named(people, region.people), name: region.name };
        }),
      });
    },
    may: (access) => mayReadCrm(access, async (viewer) => (await import("@/lib/prospection/audience")).canReadProspection(viewer)),
  },
  kpsal: { answer: (ask) => lowSales(ask, "kpsal", null), may: mayReadPotentialSales },
  kpsum: {
    answer: async (ask) => {
      const [viewer, { loadPotentialSales }, { readPotentialSalesQuery }] = await Promise.all([readViewer(ask.access), import("@/lib/phoenix-crm/server/potential-sales"), import("@/lib/phoenix-crm/potential-sales-rules")]);
      const { summary } = await loadPotentialSales(viewer, readPotentialSalesQuery({}));
      return productReachAnswer({
        href: ask.page("kpsum"),
        products: summary.products.map((product) => {
          const months = Object.keys(product.months).sort();
          const [previous, month] = [months.at(-2), months.at(-1)];
          return {
            boxes: month ? product.months[month].boxes : 0,
            customers: product.customers,
            family: product.family,
            month: month ?? null,
            percent: month ? product.months[month].percent : null,
            previous: previous ? { boxes: product.months[previous].boxes, month: previous } : null,
            target: product.target,
          };
        }),
        today: ask.today,
      });
    },
    may: mayReadPotentialSales,
  },
  krange: {
    answer: async (ask) => {
      const [viewer, { loadPotentialRanges }, { POTENTIAL_RANGES, rangeTable }] = await Promise.all([readViewer(ask.access), import("@/lib/phoenix-crm/server/potential-ranges"), import("@/lib/phoenix-crm/potential-ranges-rules")]);
      const page = await loadPotentialRanges(viewer);
      return rangesAnswer({
        href: ask.page("krange"),
        products: page.products.map((product) => {
          const { counts } = rangeTable(page, product);
          const [zero, few, some, many, high] = POTENTIAL_RANGES.map((range) => counts[range.value]);
          return { counts: [zero, few, some, many, high] as const, family: product.family, line: product.lineName };
        }),
        vacant: page.rows.filter((row) => row.repName === null).length,
      });
    },
    may: mayReadRanges,
  },
  krank: {
    answer: async (ask) => {
      const [board, mine, people] = await Promise.all([readRanks(), ownLines(ask.access), loadPeople(ask.access)]);
      return ranksAnswer({ href: ask.page("krank"), month: board.window?.from.slice(0, 7) ?? null, rows: board.rows.filter((row) => mine(row.lineName)).map((row) => rankRow(people, row)), today: ask.today });
    },
    may: mayReadBirds,
  },
  kstart: {
    answer: async (ask) => {
      const [boards, people] = await Promise.all([readBirds(ask), loadPeople(ask.access)]);
      const all = boards.flatMap(({ board, district, scores }) => scores.map((score) => ({ area: board.profiles.get(score.hrIdKey)?.areaName ?? null, district, score })));
      // Today, or the last day of the fortnight on which anybody started.
      const day = all.flatMap(({ score }) => score.timeline.flatMap((entry) => (entry.startMinutes !== null && entry.dateIso <= ask.today ? [entry.dateIso] : []))).sort().at(-1) ?? null;
      return startsAnswer({
        day,
        href: ask.page("kstart"),
        reps: all.flatMap(({ area, district, score }) => {
          const entry = score.timeline.find((row) => row.dateIso === day);
          if (!entry || (entry.startMinutes === null && entry.expectedWeight <= 0)) return [];
          return [{ area, code: birdCode(district, score), manager: managerOn(people, district), name: people.who(score.hrId, { name: score.name }).name, start: entry.startMinutes }];
        }),
        today: ask.today,
      });
    },
    may: mayReadBirds,
  },
  ksum: {
    answer: async (ask) => {
      const [board, people] = await Promise.all([readBoard(ask), loadPeople(ask.access)]);
      const teams = await teamsOf(board);
      return kpiTeamsAnswer({
        all: await figuresOf(board, board.reps),
        holidaysRead: board.holidaysComplete,
        href: ask.page("ksum"),
        month: board.month,
        targets: targetsOf(board),
        teams: await Promise.all(teams.map(async (team) => ({ ...(await figuresOf(board, team.rows)), code: team.code, manager: team.managerName ? named(people, team.managerName) : null, place: team.place }))),
        today: ask.today,
      });
    },
    may: mayReadKpis,
  },
  kvac: {
    answer: async (ask) => {
      const [board, countsOf, people] = await Promise.all([readVacantAreas(ask), listCounts(), loadPeople(ask.access)]);
      return vacantListsAnswer({
        areas: board.areas.map((area) => ({
          // Only the list the last rep left behind: one who moved is counted on the area they work today.
          ...(area.status === "list" && area.holder ? countsOf(area.holder.hrId) : { am: 0, pharmacies: 0, pm: 0 }),
          area: area.areaName,
          code: area.seatId,
          last: area.holder ? people.who(area.holder.hrId, { name: area.holder.name }).name : null,
          line: area.lineName,
          region: area.regionName,
          until: area.holder?.heldUntil ?? null,
        })),
        href: ask.page("kvac"),
        today: ask.today,
      });
    },
    may: mayReadLists,
  },
};

/** What a pressed name opens, by the question it stands in. */
export const KPIS_DRILLS: Partial<Record<KpisQuestionId, Drill>> = {
  kbird: async (ask, code) => {
    const [pressed, people] = await Promise.all([pressedDistrict(ask, code), loadPeople(ask.access)]);
    if (!pressed) return null;
    const { board, district } = pressed;
    return birdDistrictAnswer({
      from: board.period.startIso,
      href: ask.page("kbird"),
      manager: managerOn(people, district),
      reps: board.ranking.scores.map((score) => ({ area: board.profiles.get(score.hrIdKey)?.areaName ?? null, code: birdCode(district, score), name: people.who(score.hrId, { name: score.name }).name, points: pointsOf(score), ranked: score.eligible, start: score.medianStartMinutes, wins: score.dailyWins })),
      to: board.period.endIso,
      today: ask.today,
    });
  },
  kcall: visitedDrill,
  klist: async (ask, code) => {
    const [board, people] = await Promise.all([readRepsList(ask, code), loadPeople(ask.access)]);
    if (!board.selected) return null;
    return customerListAnswer({ customers: listed(board.list), href: ask.page("klist"), month: board.activityMonth, next: ["klist", "tcov", "kpot"], owner: people.who(board.selected.hrId, { name: board.selected.name }).name, read: board.activityAvailable, today: ask.today, vacant: false });
  },
  kpot: potentialRepDrill,
  kpros: async (ask, code) => {
    const viewer = await readViewer(ask.access);
    const [view, { isUnstated }] = await Promise.all([readRegion(viewer, code), import("@/lib/prospection/rules")]);
    const region = view.choices.find((choice) => choice.id === code);
    // A choice outside this person's reach opens another one on the page: never answered as the one pressed.
    if (!region || view.shownId !== code) return null;
    const stated = view.places.filter((place) => !isUnstated(place));
    return prospectRegionAnswer({ href: ask.page("kpros"), places: stated, region: region.name, unstated: view.places.length - stated.length });
  },
  kpsal: customerSalesDrill,
  kpsum: async (ask, code) => {
    const { loadPotentialRanges } = await import("@/lib/phoenix-crm/server/potential-ranges");
    const page = await loadPotentialRanges(await readViewer(ask.access));
    return page.products.some((product) => product.family === code) ? lowSales(ask, "kpsum", code) : null;
  },
  krange: rangeProductDrill,
  krank: async (ask, code) => {
    const [board, mine, people, { RANK_PILLARS }] = await Promise.all([readRanks(), ownLines(ask.access), loadPeople(ask.access), import("@/lib/rep-ranks/scoring")]);
    const row = board.rows.find((entry) => entry.hrIdKey === code && mine(entry.lineName));
    if (!row || !board.window) return null;
    return rankOfRepAnswer({
      all: row.companyCount,
      href: ask.page("krank"),
      lineAll: row.lineCount,
      measures: RANK_PILLARS.flatMap(({ key, label }) => {
        const score = row.pillars[key];
        return score !== null && score !== undefined && FINO_RANK_MEASURES.includes(key) ? [{ key, label, score }] : [];
      }),
      month: board.window.from.slice(0, 7),
      row: rankRow(people, row),
      today: ask.today,
    });
  },
  kstart: async (ask, code) => {
    const [hrId, rep] = code.split("|");
    if (!hrId || !rep) return null;
    const [pressed, people] = await Promise.all([pressedDistrict(ask, hrId), loadPeople(ask.access)]);
    const score = pressed?.board.ranking.scores.find((entry) => entry.hrIdKey === rep);
    if (!pressed || !score) return null;
    return repStartsAnswer({
      days: score.timeline.map((day) => ({ day: day.dateIso, expected: day.expectedWeight > 0, start: day.startMinutes, won: day.wonDay })),
      from: pressed.board.period.startIso,
      href: ask.page("kstart"),
      name: people.who(score.hrId, { name: score.name }).name,
      start: score.medianStartMinutes,
      to: pressed.board.period.endIso,
      today: ask.today,
    });
  },
  ksum: teamDrill,
  kvac: async (ask, code) => {
    const board = await readVacantAreas(ask, code);
    const area = board.selected;
    if (!area) return null;
    const place = `${area.areaName}, ${area.lineName}`;
    return customerListAnswer({ customers: listed(board.list), href: ask.page("kvac"), month: board.activityMonth, next: ["kvac", "klist", "kpros"], owner: t(place, `${area.areaName}، ${area.lineName}`), read: board.activityAvailable, today: ask.today, vacant: true });
  },
};
