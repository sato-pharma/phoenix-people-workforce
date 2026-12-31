/**
 * Phoenix CRM — the Potential summary (the CEO, 27 Dec 2026, through the owner): the Customer potential module "is good,
 * but it is very hard to take the data out of it". One product at a time; the medical reps down the side; the ranges of
 * prescriptions a month across the top; in each cell how many customers the rep put there. Pressing a figure opens those
 * customers, and pressing a customer's visits opens every visit with its date and its comment.
 *
 * FROM THE LARGEST TO THE SMALLEST (owner, 27 Dec 2026: "من الكبير للصغير، لاين ريجن"): each line with its products, a
 * product's regions with their managers, a region's reps, a rep's customers. Nothing is ever added across products: one
 * doctor is filled for several, so a line's own figure would count him more than once.
 *
 * THE FIGURES ARE THE CUSTOMER POTENTIAL DASHBOARD'S OWN: the same customers (its database filters), a territory with
 * nobody on it counted apart, and a saved zero is FILLED. "0" is the rep's own answer; a customer with nothing saved is
 * in no range, and is said beside the rep's name.
 *
 * Pure — no read and no server import — because the screens read it, and the Excel file is written from the same answers.
 */

import { foldedWordsMatch } from "@/lib/phoenix-crm/name-fold";

/** His ranges, "0, then 0 to 3, 3 to 8, 8 to 15, above 15". A potential is a whole number, so each one is in one range alone. */
export const POTENTIAL_RANGES = [
  { value: "0", label: "0", from: 0, to: 0 },
  { value: "1-3", label: "1 to 3", from: 1, to: 3 },
  { value: "4-8", label: "4 to 8", from: 4, to: 8 },
  { value: "9-15", label: "9 to 15", from: 9, to: 15 },
  { value: "above-15", label: "Above 15", from: 16, to: Number.POSITIVE_INFINITY },
] as const;

export type PotentialRange = (typeof POTENTIAL_RANGES)[number]["value"];

export type RangeCounts = Record<PotentialRange, number>;

export function emptyRanges(): RangeCounts {
  return { "0": 0, "1-3": 0, "4-8": 0, "9-15": 0, "above-15": 0 };
}

export function rangeOf(rxPerMonth: number): PotentialRange {
  return POTENTIAL_RANGES.find((range) => rxPerMonth <= range.to)?.value ?? "above-15";
}

export function rangeLabel(range: PotentialRange): string {
  return POTENTIAL_RANGES.find((entry) => entry.value === range)?.label ?? "";
}

/** "0 prescriptions a month", "4 to 8 prescriptions a month". */
export function rangeText(range: PotentialRange): string {
  return `${rangeLabel(range)} prescriptions a month`;
}

/** Over every figure of a table (owner, 27 Dec 2026: "are these Rx or customers?"). */
export const RANGES_NOTE = "The numbers are customers. The ranges are Rx a month.";

export function filledOf(counts: RangeCounts): number {
  return POTENTIAL_RANGES.reduce((sum, range) => sum + counts[range.value], 0);
}

export function addRanges(rows: ReadonlyArray<RangeCounts>): RangeCounts {
  const sum = emptyRanges();
  for (const row of rows) for (const { value } of POTENTIAL_RANGES) sum[value] += row[value];
  return sum;
}

/** One territory: a rep's row, for every product of the line. */
export type RangeRow = {
  seatId: string;
  areaName: string;
  lineName: string;
  teamId: string;
  teamName: string;
  teamManager: string | null;
  /** Null when nobody is on the territory: counted apart, in no row and no total. */
  repName: string | null;
  /** Every validated PM customer of the territory, filled or not. */
  customers: number;
  products: Record<string, RangeCounts>;
};

export type RangeProduct = { family: string; lineName: string };

/**
 * `notVisited` arrives after the table (`loadPotentialRangeNotVisited`): absent while it is read, null when it could not
 * be read, and neither one is a zero.
 */
export type PotentialRangesPage = { products: RangeProduct[]; rows: RangeRow[]; notVisited?: NotVisited | null };

// ── Above 15, and nobody went ──────────────────────────────────────────────────────────────────
// The owner, 27 Dec 2026, of my list of suggestions: "build 1 and 2". The second: the customers above 15 prescriptions a
// month whom nobody visited in the last 30 days.

export const TOP_RANGE: PotentialRange = "above-15";
export const NOT_VISITED_DAYS = 30;
export const NOT_VISITED_TEXT = `Not visited in ${NOT_VISITED_DAYS} days`;

/** The first day a visit still counts as a recent one. */
export function visitedSince(today: string): string {
  return new Date(Date.parse(`${today}T00:00:00Z`) - NOT_VISITED_DAYS * 86_400_000).toISOString().slice(0, 10);
}

/** By the very "Last visit" the list shows: the rep's or a manager's, and never one left out of the KPIs. */
export function isNotVisited(lastVisit: string | null, today: string): boolean {
  return lastVisit === null || lastVisit < visitedSince(today);
}

export type NotVisited = {
  /** By territory, then product: how many of its customers above 15. */
  bySeat: Record<string, Record<string, number>>;
  /** By territory with somebody on it: each customer once, whatever number of products he is above 15 for. A customer is on one territory, so these add up. */
  customersBySeat: Record<string, number>;
};

/** Pure. `unseen` are the customers nobody visited since `visitedSince`; `worked` the territories with somebody on them. */
export function countNotVisited(
  states: Iterable<{ customerId: string; seatId: string; potential: Readonly<Record<string, number>> }>,
  unseen: ReadonlySet<string>,
  worked: ReadonlySet<string>,
): NotVisited {
  const bySeat: NotVisited["bySeat"] = {};
  const customersBySeat: NotVisited["customersBySeat"] = {};
  for (const { customerId, potential, seatId } of states) {
    if (!unseen.has(customerId)) continue;
    const families = Object.keys(potential).filter((family) => rangeOf(potential[family]) === TOP_RANGE);
    if (families.length === 0) continue;
    if (worked.has(seatId)) customersBySeat[seatId] = (customersBySeat[seatId] ?? 0) + 1;
    const seat = (bySeat[seatId] ??= {});
    for (const family of families) seat[family] = (seat[family] ?? 0) + 1;
  }
  return { bySeat, customersBySeat };
}

/** The one figure over the lines: the customers above 15 nobody visited, on the territories shown. Pure. */
export function customersNotVisited(notVisited: NotVisited, rows: ReadonlyArray<Pick<RangeRow, "seatId">>): number {
  return rows.reduce((sum, row) => sum + (notVisited.customersBySeat[row.seatId] ?? 0), 0);
}

/** Each territory's customers by product and range. Pure. */
export function countRanges(
  places: ReadonlyArray<Omit<RangeRow, "customers" | "products">>,
  states: Iterable<{ seatId: string; potential: Readonly<Record<string, number>> }>,
): RangeRow[] {
  const bySeat = new Map(places.map((place): [string, RangeRow] => [place.seatId, { ...place, customers: 0, products: {} }]));
  for (const { potential, seatId } of states) {
    const row = bySeat.get(seatId);
    if (!row) continue;
    row.customers += 1;
    for (const [family, rx] of Object.entries(potential)) (row.products[family] ??= emptyRanges())[rangeOf(rx)] += 1;
  }
  return [...bySeat.values()];
}

/** The products of the reader's lines: every product of the line, and any other a customer already carries. */
export function rangeProducts(rows: ReadonlyArray<RangeRow>, familiesByLine: Readonly<Record<string, ReadonlyArray<string>>>): RangeProduct[] {
  const lines = new Map<string, Set<string>>();
  for (const row of rows) {
    const families = lines.get(row.lineName) ?? new Set(familiesByLine[row.lineName] ?? []);
    for (const family of Object.keys(row.products)) families.add(family);
    lines.set(row.lineName, families);
  }
  return [...lines]
    .sort(([left], [right]) => left.localeCompare(right))
    .flatMap(([lineName, families]) => [...families].sort((left, right) => left.localeCompare(right)).map((family) => ({ family, lineName })));
}

/** Of the customers above 15, how many nobody visited in 30 days; null while that is not known. */
type WithNotVisited = { counts: RangeCounts; notVisited: number | null };
export type RangeRep = WithNotVisited & { seatId: string; repName: string; areaName: string; customers: number; filled: number };
export type VacantAreas = { areas: number; filled: number };
export type RangeTeam = WithNotVisited & { teamId: string; teamName: string; teamManager: string | null; reps: RangeRep[]; vacant: VacantAreas };
export type RangeTable = WithNotVisited & {
  filled: number;
  reps: number;
  teams: RangeTeam[];
  /** The territories with nobody on them, never in a figure above. */
  vacant: VacantAreas;
};

function addNotVisited(rows: ReadonlyArray<{ notVisited: number | null }>): number | null {
  return rows.some((row) => row.notVisited === null) ? null : rows.reduce((sum, row) => sum + (row.notVisited ?? 0), 0);
}

/** One product's table: the reps of its line under their district managers. */
export function rangeTable(page: PotentialRangesPage, product: RangeProduct): RangeTable {
  const rows = page.rows.filter((row) => row.lineName === product.lineName);
  const countsOf = (row: RangeRow) => row.products[product.family] ?? emptyRanges();
  const vacantOf = (areas: ReadonlyArray<RangeRow>): VacantAreas => ({ areas: areas.length, filled: areas.reduce((sum, row) => sum + filledOf(countsOf(row)), 0) });
  const empty = rows.filter((row) => row.repName === null);
  const teams = new Map<string, RangeTeam>();
  for (const row of rows) {
    if (row.repName === null) continue;
    const team = teams.get(row.teamId) ?? { teamId: row.teamId, teamName: row.teamName, teamManager: row.teamManager, counts: emptyRanges(), notVisited: null, reps: [], vacant: vacantOf(empty.filter((area) => area.teamId === row.teamId)) };
    const counts = countsOf(row);
    team.reps.push({ seatId: row.seatId, repName: row.repName, areaName: row.areaName, customers: row.customers, filled: filledOf(counts), counts, notVisited: page.notVisited ? (page.notVisited.bySeat[row.seatId]?.[product.family] ?? 0) : null });
    team.counts = addRanges([team.counts, counts]);
    teams.set(row.teamId, team);
  }
  const list = [...teams.values()].sort((left, right) => left.teamName.localeCompare(right.teamName));
  for (const team of list) {
    team.reps.sort((left, right) => left.repName.localeCompare(right.repName));
    team.notVisited = addNotVisited(team.reps);
  }
  const counts = addRanges(list.map((team) => team.counts));
  return {
    counts,
    filled: filledOf(counts),
    notVisited: addNotVisited(list),
    reps: list.reduce((sum, team) => sum + team.reps.length, 0),
    teams: list,
    vacant: vacantOf(empty),
  };
}

/** The heading a table is put in order by: one of the five ranges, or the customers nobody visited. */
export type RangeOrder = PotentialRange | "not-visited";

/** Rows by the most customers under one heading, then by name. Pure. */
export function byRange<Row extends { counts: RangeCounts; notVisited?: number | null }>(rows: ReadonlyArray<Row>, order: RangeOrder, nameOf: (row: Row) => string): Row[] {
  const figure = (row: Row) => (order === "not-visited" ? (row.notVisited ?? 0) : row.counts[order]);
  return [...rows].sort((left, right) => figure(right) - figure(left) || nameOf(left).localeCompare(nameOf(right)));
}

export type RangeLine = { lineName: string; reps: number; products: Array<WithNotVisited & { product: RangeProduct; filled: number; regions: number }> };

/** Every region of a product in one list of reps. */
export const EVERY_TEAM = "all";

/** The step an address opens: the lines, one product's regions, or the reps of one region (or of all of them). */
export type RangeStep =
  | { step: "lines"; lines: RangeLine[] }
  | { step: "regions"; product: RangeProduct; table: RangeTable }
  | { step: "reps"; product: RangeProduct; table: RangeTable; team: RangeTeam | null };

/** Pure. A reader with one region goes from the product straight to its reps: a step with one row in it says nothing. */
export function rangeStep(page: PotentialRangesPage, asked: { product: string | null; team: string | null }): RangeStep {
  const product = page.products.find((entry) => entry.family === asked.product);
  if (!product) {
    const lines = [...new Set(page.products.map((entry) => entry.lineName))];
    return {
      step: "lines",
      lines: lines.map((lineName) => {
        const tables = page.products.filter((entry) => entry.lineName === lineName).map((entry) => ({ product: entry, table: rangeTable(page, entry) }));
        return { lineName, reps: tables[0].table.reps, products: tables.map(({ product: entry, table }) => ({ product: entry, counts: table.counts, filled: table.filled, notVisited: table.notVisited, regions: table.teams.length })) };
      }),
    };
  }
  const table = rangeTable(page, product);
  if (table.teams.length <= 1) return { step: "reps", product, table, team: table.teams[0] ?? null };
  const team = table.teams.find((entry) => entry.teamId === asked.team);
  if (team || asked.team === EVERY_TEAM) return { step: "reps", product, table, team: team ?? null };
  return { step: "regions", product, table };
}

// ── What the reader filtered by ────────────────────────────────────────────────────────────────
// The owner, 27 Dec 2026: "whatever I am choosing or filtering on, if I export, it exports the full 3 lines ... me, based
// on my filter". A manager or a rep has his own reach; whoever reads the whole company picks a line, a region or a rep.

export type RangePick = { line: string | null; team: string | null; rep: string | null };
export type RangeAsked = RangePick & { product: string | null };

/** What an address shows: the page narrowed to the filters, the step, and the filters that hold. */
export type RangeView = { page: PotentialRangesPage; at: RangeStep; pick: RangePick };

/**
 * 🔴 The screen, its links and the Excel file all read this, so a file can never hold more than the screen it was taken
 * from. With a product open the region is the step itself; before one it narrows every product. A filter that names
 * nothing in the reader's reach is no filter, on the screen and in the file alike. Pure.
 */
export function rangeView(page: PotentialRangesPage, asked: RangeAsked): RangeView {
  const product = page.products.find((entry) => entry.family === asked.product && (asked.line === null || entry.lineName === asked.line));
  const lineName = product?.lineName ?? (page.products.some((entry) => entry.lineName === asked.line) ? asked.line : null);
  const inLine = page.rows.filter((row) => lineName === null || row.lineName === lineName);
  const team = inLine.some((row) => row.teamId === asked.team && row.repName !== null) ? asked.team : null;
  const inTeam = inLine.filter((row) => team === null || row.teamId === team);
  const rep = inTeam.some((row) => row.seatId === asked.rep && row.repName !== null) ? asked.rep : null;
  const rows = rep !== null ? inTeam.filter((row) => row.seatId === rep) : product ? inLine : inTeam;
  const lines = new Set(rows.map((row) => row.lineName));
  const narrowed = { ...page, products: page.products.filter((entry) => lines.has(entry.lineName)), rows };
  return { page: narrowed, at: rangeStep(narrowed, { product: product?.family ?? null, team: team ?? asked.team }), pick: { line: lineName, team, rep } };
}

/** The filters in words, for the file's first sheet and the record that it was taken. */
export function rangeViewText({ at, page, pick }: RangeView): string {
  const lines = [...new Set(page.products.map((entry) => entry.lineName))];
  const rep = page.rows.find((row) => row.seatId === pick.rep);
  const region = (at.step === "reps" ? at.team?.teamName : undefined) ?? page.rows.find((row) => row.teamId === pick.team)?.teamName;
  return [at.step === "lines" ? "Every product" : at.product.family, pick.line ?? (lines.length === 1 ? lines[0] : "Every line"), region, rep ? `${rep.repName} (${rep.areaName})` : null].filter(Boolean).join(" · ");
}

// ── The addresses ──────────────────────────────────────────────────────────────────────────────
// A figure opens a page of its own, so it can be opened beside the table, sent to a colleague or kept.

/** A range with no product is every product: each customer once, with each of his products in that range. */
export type RangeQuery = { product: string | null; range: PotentialRange | null; line: string | null; team: string | null; rep: string | null };
export type RangeVisitsQuery = { customer: string | null; since: "joined" | "all" };

type RawParams = Record<string, string | string[] | undefined>;

function one(params: RawParams, key: string): string | null {
  const value = params[key];
  return (Array.isArray(value) ? value[0] : value)?.trim().slice(0, 120) || null;
}

export function readRangeQuery(params: RawParams): RangeQuery {
  const range = one(params, "range");
  return { product: one(params, "product"), range: POTENTIAL_RANGES.find((entry) => entry.value === range)?.value ?? null, line: one(params, "line"), team: one(params, "team"), rep: one(params, "rep") };
}

/** What is chosen on a list of customers. It lives in the address, so a link, a reload and the Excel file all follow it. */
export type RangeListChoice = { find: string; notVisited: boolean; order: RangeCustomerOrder; turned: boolean };

export function readRangeListChoice(params: RawParams): RangeListChoice {
  const order = one(params, "order");
  return { find: one(params, "find") ?? "", notVisited: one(params, "visited") === "no", order: order !== null && Object.hasOwn(COMPARE, order) ? (order as RangeCustomerOrder) : "potential", turned: one(params, "turned") === "yes" };
}

/** What is chosen on the summary itself: the step, the filters, and the heading its rows are in order by. */
export type RangeSummaryChoice = RangeAsked & { order: RangeOrder | null };

export function readRangeAsked(params: RawParams): RangeAsked {
  return { product: one(params, "product"), line: one(params, "line"), team: one(params, "team"), rep: one(params, "rep") };
}

export function readRangeSummaryChoice(params: RawParams): RangeSummaryChoice {
  const order = one(params, "order");
  return { ...readRangeAsked(params), order: order === "not-visited" ? order : (POTENTIAL_RANGES.find((entry) => entry.value === order)?.value ?? null) };
}

export function readRangeVisitsQuery(params: RawParams): RangeVisitsQuery {
  return { customer: one(params, "customer"), since: one(params, "since") === "all" ? "all" : "joined" };
}

function address(base: string, entries: ReadonlyArray<readonly [string, string | null | undefined]>): string {
  const params = new URLSearchParams();
  for (const [key, value] of entries) if (value) params.set(key, value);
  return params.size > 0 ? `${base}?${params.toString()}` : base;
}

/** The step and the filters. A product is of one line, so its address does not say the line; "every region" is a step of a product alone. */
function summaryEntries({ line, product, rep, team }: Partial<RangeAsked>): Array<readonly [string, string | null | undefined]> {
  return [["product", product], ["line", product ? null : line], ["team", !product && team === EVERY_TEAM ? null : team], ["rep", rep]];
}

/** A step of the summary: the lines with nothing named, a product's regions, or one region's reps, with what it is filtered by. */
export function rangeSummaryHref(base: string, asked: Partial<RangeAsked> = {}): string {
  return address(base, summaryEntries(asked));
}

type RangeListAddress = { product?: string | null; range: PotentialRange; line?: string | null; team?: string | null; rep?: string | null };

function listEntries(query: RangeListAddress, choice: Partial<RangeListChoice>): Array<readonly [string, string | null | undefined]> {
  return [
    ["product", query.product],
    ["range", query.range],
    ["line", query.line],
    ["team", query.team],
    ["rep", query.rep],
    ["visited", choice.notVisited ? "no" : null],
    ["find", choice.find?.trim()],
    ["order", choice.order === "potential" ? null : choice.order],
    ["turned", choice.turned ? "yes" : null],
  ];
}

export function rangeCustomersHref(base: string, query: RangeListAddress, choice: Partial<RangeListChoice> = {}): string {
  return address(`${base}/customers`, listEntries(query, choice));
}

/** One file for both pages: with a range it is the list of customers, without one the summary. */
export const RANGE_FILE_PATH = "/api/phoenix-crm/potential-summary/export";

export function rangeCustomersFileHref(query: RangeListAddress, choice: RangeListChoice): string {
  return address(RANGE_FILE_PATH, listEntries(query, choice));
}

export function rangeSummaryFileHref(choice: RangeSummaryChoice): string {
  return address(RANGE_FILE_PATH, [...summaryEntries(choice), ["order", choice.order]]);
}

export function rangeVisitsHref(base: string, customer: string, since: RangeVisitsQuery["since"]): string {
  return address(`${base}/visits`, [["customer", customer], ["since", since === "all" ? "all" : null]]);
}

// ── The customers behind a figure ──────────────────────────────────────────────────────────────

export type RangeCustomer = {
  customerId: string;
  name: string;
  /** "Pediatrics", "Polyclinic · ENT", "Hospital". */
  speciality: string | null;
  grade: string | null;
  brick: string | null;
  /** The most he is down for among `products`. */
  rx: number;
  /** His products in the range asked, the most first: one where the page is of one product. */
  products: Array<{ family: string; rx: number }>;
  visits: number;
  visitsSinceJoined: number;
  /** Visits a manager made himself: beside the rep's figures, never inside them (owner, 23 Oct 2026: "in a different color, and separate"). */
  managerVisits: number;
  managerVisitsSinceJoined: number;
  /** The latest visit of the rep or of a manager, and whether it was the manager's. */
  lastVisit: string | null;
  lastVisitByManager: boolean;
  /** Visits left out of the KPIs and shown to this reader as fake: beside the figures above, never inside them. */
  fakeVisits: number;
  fakeVisitsSinceJoined: number;
  /** The ones a manager was on, for a reader who is told only that they are not counted (`LeftOutSight`). */
  notCounted: number;
  notCountedSinceJoined: number;
  repName: string;
  areaName: string;
  lineName: string;
  /** The day the rep joined the company. */
  joinedOn: string | null;
};

export type RangeCustomersPage = {
  /** Null is every product. */
  product: string | null;
  range: PotentialRange;
  line: string | null;
  team: string | null;
  rep: string | null;
  /** Whose customers these are: a rep, a district, or a whole line. */
  who: { kind: "rep" | "team" | "line"; name: string; note: string | null; joinedOn: string | null };
  /** The same people's other ranges, so the reader moves between them here. */
  counts: RangeCounts;
  customers: RangeCustomer[];
  today: string;
};

export type RangeCustomerOrder = "potential" | "name" | "brick" | "speciality" | "grade" | "last" | "visits" | "since";

const COMPARE: Record<RangeCustomerOrder, (left: RangeCustomer, right: RangeCustomer) => number> = {
  potential: (left, right) => right.rx - left.rx,
  name: (left, right) => left.name.localeCompare(right.name),
  brick: (left, right) => (left.brick ?? "~").localeCompare(right.brick ?? "~"),
  speciality: (left, right) => (left.speciality ?? "~").localeCompare(right.speciality ?? "~"),
  grade: (left, right) => (left.grade ?? "~").localeCompare(right.grade ?? "~"),
  last: (left, right) => (right.lastVisit ?? "").localeCompare(left.lastVisit ?? ""),
  visits: (left, right) => right.visits - left.visits,
  since: (left, right) => right.visitsSinceJoined - left.visitsSinceJoined,
};

/** The natural end first (the most, the latest, A), or the other end when turned round. */
export function orderCustomers(customers: ReadonlyArray<RangeCustomer>, order: RangeCustomerOrder, turned: boolean): RangeCustomer[] {
  return [...customers].sort((left, right) => (turned ? -COMPARE[order](left, right) : COMPARE[order](left, right)) || right.rx - left.rx || left.name.localeCompare(right.name));
}

/** The customers a list shows for what is chosen on it, in its order. The screen and the Excel file are both this. Pure. */
export function listedCustomers(page: Pick<RangeCustomersPage, "customers" | "today">, choice: RangeListChoice): RangeCustomer[] {
  const kept = page.customers.filter(
    (customer) =>
      (!choice.notVisited || isNotVisited(customer.lastVisit, page.today)) &&
      foldedWordsMatch(choice.find, [customer.name, customer.brick, customer.speciality, customer.repName, customer.areaName, customer.lineName, ...customer.products.map((entry) => entry.family)]),
  );
  return orderCustomers(kept, choice.order, choice.turned);
}

/** Whole days between two calendar days. */
export function daysSince(day: string, today: string): number {
  return Math.max(0, Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / 86_400_000));
}

export function agoText(day: string, today: string): string {
  const days = daysSince(day, today);
  return days === 0 ? "Today" : days === 1 ? "Yesterday" : `${days.toLocaleString("en-US")} days ago`;
}

// ── One customer's visits ──────────────────────────────────────────────────────────────────────

export type RangeVisit = {
  visitId: string;
  day: string;
  /** When it was saved; null on one copied from the old CRM, which kept no clock. */
  at: string | null;
  kind: "single" | "double" | "chain" | "product_manager" | "manager";
  /** The rep, or the manager on a visit he made himself. */
  by: string;
  withPeople: string[];
  products: string[];
  objection: string | null;
  comment: string | null;
  detail: string | null;
  nextStep: string | null;
  nextStepOn: string | null;
  samples: string[];
  offPlan: string | null;
  enteredByAdmin: boolean;
  /** Left out of the KPIs, so in no count on any page: as fake, with how sure that is (`fake-visit-share.ts`), or with no reason said. */
  leftOut: LeftOutMark | null;
};

export type LeftOutMark = { mark: "fake"; percent: number | null } | { mark: "not_counted" };

/**
 * What a reader is told about a visit left out of the KPIs for a fake location, by whether a manager was on it (owner,
 * 27 Dec 2026). "hidden" is neither the visit nor its number.
 */
export type LeftOutSight = { alone: "fake" | "hidden"; withManager: "fake" | "not_counted" | "hidden" };

/** The mark one left-out visit carries for a reader, or "hidden". Pure. */
export function leftOutMark(sight: LeftOutSight, withManager: boolean, percent: number | null): LeftOutMark | "hidden" {
  const told = withManager ? sight.withManager : sight.alone;
  return told === "hidden" ? "hidden" : told === "fake" ? { mark: "fake", percent } : { mark: "not_counted" };
}

/** The two figures beside a count of visits, out of how many were left out and how many of those a manager was on. Pure. */
export function leftOutCounts(sight: LeftOutSight, leftOut: number, withManager: number): { fake: number; notCounted: number } {
  return {
    fake: (sight.alone === "fake" ? leftOut - withManager : 0) + (sight.withManager === "fake" ? withManager : 0),
    notCounted: sight.withManager === "not_counted" ? withManager : 0,
  };
}

export const RANGE_VISIT_KINDS: Record<RangeVisit["kind"], string> = {
  single: "Single visit",
  double: "Double visit",
  chain: "Chain visit",
  product_manager: "With the product manager",
  manager: "A manager's own visit",
};

export type RangeVisitsPage = {
  customer: Omit<RangeCustomer, "rx" | "products">;
  potential: Array<{ family: string; rx: number }>;
  since: RangeVisitsQuery["since"];
  /** Every visit on record, the newest first; the screen keeps the ones since he joined. */
  visits: RangeVisit[];
  /** Off-plan visits nobody has approved yet: said, never counted. */
  waiting: number;
  today: string;
};

/** The visits a view lists: the ones from the day the rep joined, or all of them. */
export function visitsListed(page: Pick<RangeVisitsPage, "visits" | "customer">, since: RangeVisitsQuery["since"]): RangeVisit[] {
  const joinedOn = page.customer.joinedOn;
  return since === "all" || joinedOn === null ? page.visits : page.visits.filter((visit) => visit.day >= joinedOn);
}

/** The rep's visits. One left out of the KPIs is in no count, and one a manager made himself is counted apart. */
export function countedVisits(visits: ReadonlyArray<RangeVisit>): number {
  return visits.filter((visit) => visit.leftOut === null && visit.kind !== "manager").length;
}

export function visitsMarked(visits: ReadonlyArray<RangeVisit>, mark: LeftOutMark["mark"]): number {
  return visits.filter((visit) => visit.leftOut?.mark === mark).length;
}

export function managersVisits(visits: ReadonlyArray<RangeVisit>): number {
  return visits.filter((visit) => visit.kind === "manager").length;
}

/** The visits managers made themselves: how many, and how many since the rep joined, with the latest one's day. Pure. */
export function managerVisitFacts(days: ReadonlyArray<string>, joinedOn: string | null): { all: number; since: number; last: string | null } {
  return { all: days.length, since: joinedOn === null ? days.length : days.filter((day) => day >= joinedOn).length, last: [...days].sort().at(-1) ?? null };
}

/** His words, 27 Dec 2026: "this visit is not counted because with a percentage of 95% it is fake". */
export function leftOutText(percent: number | null): string {
  const reason = percent === null ? "the location is likely fake" : `the location is ${percent}% likely fake`;
  return `This visit is not counted in the KPIs or anywhere, because ${reason}.`;
}

/** Phoenix holds visits from this month; an older rep's count starts here. */
export const VISITS_ON_RECORD_FROM = "2026-01-01";
