/**
 * Phoenix CRM — the Customer potential dashboard (owner, 17 Dec 2026): *"i want to make a dashboard for everydm
 * and above and track their teams cusromer potentials and get summarizef view and detailed one also sfe marketing
 * and training"*.
 *
 * Two views of the same customers: the SUMMARY counts them by line, by district and by rep; the DETAILED one lists
 * every customer of the choice, the ones nobody touched included. Who reads which territories is
 * `potentialBoardAudience` and `boardSeats` (server/customer-potential-board.ts), never this file.
 *
 * THE FIGURES ARE THE DAILY SHEETS' OWN. Omar sends each line its picture every morning, so a manager who opens the
 * dashboard beside it must read the same numbers: a territory with nobody on it is counted APART, "with pharmacies"
 * is a customer with at least one LINKED pharmacy, and "filled" is a customer with a figure saved, zero included.
 *
 * Pure — no read and no server import — because the screen's own component reads it.
 */

import { PHARMACY_LINKS_MIN, PHARMACY_SOURCES, pharmacyLinksMinFor, type PharmacySource, type PotentialBoardAudience, type PotentialBoardPharmacy, type PotentialBoardPharmacyRow, type PotentialEntry } from "@/lib/phoenix-crm/customer-potential-rules";
import { addDays, everyDay, readPeriodChoice, type PotentialDays, type PotentialPeriod, type PotentialPeriodChoice } from "@/lib/phoenix-crm/potential-progress-rules";

/** How far a customer has come. One stage each, so the four counts always add up to the customers. */
export type PotentialStage = "filled" | "ready" | "started" | "untouched";

export const POTENTIAL_STAGES: ReadonlyArray<{ value: PotentialStage; label: string; note: string }> = [
  { value: "filled", label: "Filled", note: "a potential is saved" },
  { value: "ready", label: "Ready to fill", note: `${PHARMACY_LINKS_MIN} or more pharmacies linked, no potential yet` },
  { value: "started", label: "Needs pharmacies", note: `fewer than ${PHARMACY_LINKS_MIN} pharmacies linked` },
  { value: "untouched", label: "Nothing yet", note: "no pharmacy and no potential" },
];

export function potentialStage(customer: { filled: boolean; linked: number; pharmacies: number; customerId?: string }): PotentialStage {
  if (customer.filled) return "filled";
  if (customer.linked >= pharmacyLinksMinFor(customer.customerId)) return "ready";
  return customer.pharmacies > 0 ? "started" : "untouched";
}

/** The counts a territory, a district, a line or the whole view carries. */
export type PotentialCounts = {
  customers: number;
  /** At least one LINKED pharmacy, whatever else is filled. */
  withPharmacies: number;
  filled: number;
  ready: number;
  started: number;
  untouched: number;
  /** Prescriptions a month, added up per product family. */
  potential: Record<string, number>;
  totalRx: number;
  /** What was added on each Cairo day (`potential-progress-rules.ts`); the days add up to the figures above. */
  days: PotentialDays;
};

/** One territory: a rep's row on the summary. */
export type PotentialTerritory = PotentialCounts & {
  seatId: string;
  areaName: string;
  lineName: string;
  /** The district the territory reports to, by seat. */
  teamId: string;
  teamName: string;
  teamManager: string | null;
  /** Null when nobody is on the territory. Two names on a handover. */
  repName: string | null;
};

export type PotentialTeam = { teamId: string; teamName: string; lineName: string; teamManager: string | null };

export type PotentialGroup = PotentialCounts & { reps: number; repsStarted: number };

export function emptyCounts(): PotentialCounts {
  return { customers: 0, withPharmacies: 0, filled: 0, ready: 0, started: 0, untouched: 0, potential: {}, totalRx: 0, days: {} };
}

function addInto(into: Record<string, number>, source: Readonly<Record<string, number>>): void {
  for (const [key, value] of Object.entries(source)) into[key] = (into[key] ?? 0) + value;
}

/** A rep has started once any of the customers holds a pharmacy or a potential. */
export function hasStarted(counts: Pick<PotentialCounts, "customers" | "untouched">): boolean {
  return counts.customers > counts.untouched;
}

export function sumPotential(territories: ReadonlyArray<PotentialTerritory>): PotentialGroup {
  const group: PotentialGroup = { ...emptyCounts(), reps: 0, repsStarted: 0 };
  for (const row of territories) {
    group.reps += row.repName === null ? 0 : 1;
    group.repsStarted += row.repName !== null && hasStarted(row) ? 1 : 0;
    group.customers += row.customers;
    group.withPharmacies += row.withPharmacies;
    group.filled += row.filled;
    group.ready += row.ready;
    group.started += row.started;
    group.untouched += row.untouched;
    group.totalRx += row.totalRx;
    addInto(group.potential, row.potential);
    addDays(group.days, row.days);
  }
  return group;
}

/** The territories with a rep on them — what every headline and every total counts. */
export function workingTerritories(territories: ReadonlyArray<PotentialTerritory>): PotentialTerritory[] {
  return territories.filter((row) => row.repName !== null);
}

export function vacantTerritories(territories: ReadonlyArray<PotentialTerritory>): PotentialTerritory[] {
  return territories.filter((row) => row.repName === null);
}

/** Share of the customers with a potential filled; null with no customer, never a 0% nobody earned. */
export function filledShare(counts: Pick<PotentialCounts, "customers" | "filled">): number | null {
  return counts.customers > 0 ? (counts.filled / counts.customers) * 100 : null;
}

export type PotentialChoice = { line: string | null; team: string | null; rep: string | null };

/** The territories a choice leaves. An answer is only ever NARROWER than what the reader was given. */
export function chosenTerritories<T extends Pick<PotentialTerritory, "lineName" | "teamId" | "seatId">>(territories: ReadonlyArray<T>, choice: PotentialChoice): T[] {
  return territories.filter(
    (row) =>
      (choice.line === null || row.lineName === choice.line) &&
      (choice.team === null || row.teamId === choice.team) &&
      (choice.rep === null || row.seatId === choice.rep),
  );
}

/** Every district among the territories, by line then name. */
export function teamsOf(territories: ReadonlyArray<PotentialTeam>): PotentialTeam[] {
  const teams = new Map<string, PotentialTeam>();
  for (const { lineName, teamId, teamManager, teamName } of territories) if (!teams.has(teamId)) teams.set(teamId, { lineName, teamId, teamManager, teamName });
  return [...teams.values()].sort((left, right) => left.lineName.localeCompare(right.lineName) || left.teamName.localeCompare(right.teamName));
}

export type PotentialOrder = "filled" | "behind" | "ready" | "hand" | "rx";

export const POTENTIAL_ORDERS: ReadonlyArray<{ value: PotentialOrder; label: string }> = [
  { value: "filled", label: "Most filled first" },
  { value: "behind", label: "Least filled first" },
  { value: "ready", label: "Most ready to fill first" },
  { value: "hand", label: "Most added by hand first" },
  { value: "rx", label: "Most prescriptions first" },
];

/** By the SHARE filled, not the count: a rep with 40 customers is not behind one with 110 for having fewer. */
export function orderPotential<T extends PotentialCounts>(rows: ReadonlyArray<T>, order: PotentialOrder, nameOf: (row: T) => string): T[] {
  const share = (row: T) => filledShare(row) ?? 0;
  const pharmacyShare = (row: T) => (row.customers > 0 ? row.withPharmacies / row.customers : 0);
  const by: Record<PotentialOrder, (left: T, right: T) => number> = {
    filled: (left, right) => share(right) - share(left) || pharmacyShare(right) - pharmacyShare(left),
    behind: (left, right) => share(left) - share(right) || pharmacyShare(left) - pharmacyShare(right),
    ready: (left, right) => right.ready - left.ready || share(left) - share(right),
    hand: (left, right) => everyDay(right.days).byHand - everyDay(left.days).byHand || pharmacyShare(right) - pharmacyShare(left),
    rx: (left, right) => right.totalRx - left.totalRx || share(right) - share(left),
  };
  return [...rows].sort((left, right) => by[order](left, right) || nameOf(left).localeCompare(nameOf(right)));
}

// ── The page's address ─────────────────────────────────────────────────────────────────────────
// The detailed list is read a page at a time on the server (the company holds about 8,000 customers), so its choice
// lives in the address: Back works, and a manager can send the exact list to a colleague.

export type PotentialView = "summary" | "detailed";
export type PotentialListBy = "customer" | "pharmacy";

export type PotentialQuery = PotentialChoice &
  PotentialPeriodChoice & {
    view: PotentialView;
    by: PotentialListBy;
    stage: PotentialStage | null;
    /** Only what was chosen from the system's list, or only what was added by hand. */
    source: PharmacySource | null;
    find: string;
    page: number;
  };

export const POTENTIAL_PAGE_ROWS = 50;
const FIND_MAX = 80;

type RawParams = Record<string, string | string[] | undefined>;

export function readPotentialQuery(params: RawParams): PotentialQuery {
  const raw = (key: string): string | null => {
    const value = params[key];
    return (Array.isArray(value) ? value[0] : value)?.trim() || null;
  };
  const one = (key: string): string | null => raw(key)?.slice(0, 120) ?? null;
  const stage = one("stage");
  const page = Number(one("page") ?? "1");
  return {
    view: one("view") === "detailed" ? "detailed" : "summary",
    by: one("by") === "pharmacy" ? "pharmacy" : "customer",
    line: one("line"),
    team: one("team"),
    rep: one("rep"),
    ...readPeriodChoice({ period: one("period"), from: one("from"), to: one("to"), days: raw("days") }),
    stage: POTENTIAL_STAGES.some((entry) => entry.value === stage) ? (stage as PotentialStage) : null,
    source: PHARMACY_SOURCES.find((entry) => entry.value === one("source"))?.value ?? null,
    find: (one("find") ?? "").slice(0, FIND_MAX),
    page: Number.isInteger(page) && page > 0 ? page : 1,
  };
}

/** The address of a choice; whatever is at its default is left out. */
export function potentialQueryString(query: Partial<PotentialQuery>): string {
  const params = new URLSearchParams();
  if (query.view === "detailed") params.set("view", "detailed");
  for (const key of ["line", "team", "rep"] as const) if (query[key]) params.set(key, query[key] as string);
  if (query.period && query.period !== "all") params.set("period", query.period);
  if (query.period === "range") for (const key of ["from", "to"] as const) if (query[key]) params.set(key, query[key] as string);
  if (query.period === "days" && query.days) params.set("days", query.days.join(","));
  if (query.view === "detailed") {
    if (query.by === "pharmacy") params.set("by", "pharmacy");
    if (query.stage && query.by !== "pharmacy") params.set("stage", query.stage);
    if (query.source) params.set("source", query.source);
    if (query.find) params.set("find", query.find);
    if (query.page && query.page > 1) params.set("page", String(query.page));
  }
  const text = params.toString();
  return text ? `?${text}` : "";
}

/** One page of a list, and where it sits in the whole. A page past the end answers the last one. */
export function pageOf<T>(rows: ReadonlyArray<T>, page: number, size = POTENTIAL_PAGE_ROWS): { rows: T[]; page: number; pages: number; total: number } {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const at = Math.min(Math.max(1, page), pages);
  return { rows: rows.slice((at - 1) * size, at * size), page: at, pages, total: rows.length };
}

/** One customer on the detailed list. */
export type PotentialCustomerRow = {
  customerId: string;
  customerName: string;
  areaName: string;
  lineName: string;
  repName: string | null;
  stage: PotentialStage;
  potential: PotentialEntry[];
  totalRx: number;
  pharmacies: PotentialBoardPharmacy[];
  /** The Cairo day of the first figure, and the days pharmacies were put on, the latest first. */
  filledOn: string | null;
  pharmacyDays: Array<{ day: string; count: number }>;
};

export type PotentialDetailed = {
  /** The days listed; null since the start. With days, only the customers (or pharmacies) with progress in them. */
  period: PotentialPeriod | null;
  /** What the choice added on each day, whatever the period: the day picker draws it. */
  days: PotentialDays;
  /** How many customers of the choice stand at each stage, before the stage and the name typed narrow the list. */
  stages: Record<PotentialStage, number>;
  customers: PotentialCustomerRow[];
  pharmacies: PotentialBoardPharmacyRow[];
  page: number;
  pages: number;
  total: number;
};

/** A territory as the pickers name it; the detailed view carries no counts. */
export type PotentialPlace = PotentialTeam & { seatId: string; areaName: string; repName: string | null };

/** A choice that names nothing in the reader's reach is dropped, so an old link opens the whole view and never an empty page. */
export function choiceInReach(places: ReadonlyArray<PotentialPlace>, query: PotentialQuery): PotentialQuery {
  return chosenTerritories(places, query).length > 0 ? query : { ...query, line: null, team: null, rep: null };
}

/** The territories a choice reads: the ones with a rep, or the vacant one when it was picked by name. */
export function placesToList(places: ReadonlyArray<PotentialPlace>, query: PotentialQuery): PotentialPlace[] {
  const chosen = chosenTerritories(places, query);
  return query.rep !== null ? chosen : chosen.filter((place) => place.repName !== null);
}

/** Whether the detailed list on screen holds less than its territories do; the summary view has no list to narrow. */
export function listIsNarrowed(query: PotentialQuery, period: PotentialPeriod | null): boolean {
  if (query.view !== "detailed") return false;
  return period !== null || query.source !== null || query.find !== "" || (query.by === "customer" && query.stage !== null);
}

/** The choice in words, for the Excel file's cover: what was picked on the screen when it was taken. */
export function choiceText(places: ReadonlyArray<PotentialPlace>, query: PotentialQuery): string {
  const team = query.team === null ? undefined : places.find((place) => place.teamId === query.team);
  const rep = query.rep === null ? undefined : places.find((place) => place.seatId === query.rep);
  const listed = query.view === "detailed";
  const parts = [
    query.line,
    team ? `${team.teamName} (${team.teamManager ?? "Seat vacant"})` : null,
    rep ? `${rep.repName ?? "Vacant territory"} (${rep.areaName})` : null,
    listed && query.by === "customer" ? POTENTIAL_STAGES.find((entry) => entry.value === query.stage)?.label : null,
    listed ? PHARMACY_SOURCES.find((entry) => entry.value === query.source)?.label : null,
    listed && query.find ? `Search: ${query.find}` : null,
  ].filter(Boolean);
  return parts.join(" · ") || "Everything";
}

export type PotentialDashboard = {
  audience: PotentialBoardAudience;
  scopeText: string;
  today: string;
  query: PotentialQuery;
  places: PotentialPlace[];
  /** Filled on the summary view; null on the detailed one, which never reads them. */
  territories: PotentialTerritory[] | null;
  detailed: PotentialDetailed | null;
};

// ── The rep's own List ─────────────────────────────────────────────────────────────────────────

/**
 * The rep's own List shows him which of his doctors still need a potential (owner, 17 Dec 2026: *"how can a rep know
 * whose remaining cutomers to add potential ?"*, then *"Potential not filled ok go ahead"*). The stage is THIS file's
 * `potentialStage`, read from the same rows, so the count he sees is the count his manager's dashboard shows.
 *
 * 🔴 GOLDEN RULE #1: it shows him his own work and nothing about being checked — no share, no rank, no comparison,
 * no date, no manager's word. "Needs pharmacies" joins the dashboard's "started" and "untouched": to him both mean
 * the same next step, linking pharmacies.
 */
export type ListPotentialFilter = "" | "to_fill" | "ready" | "needs_pharmacies" | "filled";

export const LIST_POTENTIAL_FILTERS: ReadonlyArray<{ value: ListPotentialFilter; label: string }> = [
  { value: "", label: "All customers" },
  { value: "to_fill", label: "Potential not filled" },
  { value: "ready", label: "Ready to fill" },
  { value: "needs_pharmacies", label: `Needs ${PHARMACY_LINKS_MIN} pharmacies first` },
  { value: "filled", label: "Potential filled" },
];

export function readListPotentialFilter(raw: string): ListPotentialFilter {
  return LIST_POTENTIAL_FILTERS.some((option) => option.value === raw) ? (raw as ListPotentialFilter) : "";
}

/** Whether a customer of the List passes the filter. One the potential does not apply to (no stage) passes "All" only. */
export function matchesListPotential(stage: PotentialStage | null | undefined, filter: ListPotentialFilter): boolean {
  if (filter === "") return true;
  if (!stage) return false;
  if (filter === "to_fill") return stage !== "filled";
  if (filter === "needs_pharmacies") return stage === "started" || stage === "untouched";
  return stage === filter;
}

export type ListPotentialCounts = { customers: number; filled: number; ready: number; needsPharmacies: number };

/** The whole List's counts, never the filtered rows: it is how far he has come, whatever he is looking at. */
export function listPotentialCounts(stages: ReadonlyArray<PotentialStage | null | undefined>): ListPotentialCounts {
  const counts: ListPotentialCounts = { customers: 0, filled: 0, ready: 0, needsPharmacies: 0 };
  for (const stage of stages) {
    if (!stage) continue;
    counts.customers += 1;
    if (stage === "filled") counts.filled += 1;
    else if (stage === "ready") counts.ready += 1;
    else counts.needsPharmacies += 1;
  }
  return counts;
}

/** The one line over his List. Null when no doctor of his takes a potential. */
export function listPotentialLine(counts: ListPotentialCounts): string | null {
  if (counts.customers === 0) return null;
  const toFill = counts.customers - counts.filled;
  const customers = (count: number) => `${count} PM ${count === 1 ? "customer" : "customers"}`;
  if (toFill === 0) return `Potential filled for all ${customers(counts.customers)}.`;
  const ready = counts.ready > 0 ? ` ${counts.ready} of them ${counts.ready === 1 ? "is" : "are"} ready to fill now.` : "";
  return `Potential still to fill: ${toFill} of ${customers(counts.customers)}.${ready}`;
}
