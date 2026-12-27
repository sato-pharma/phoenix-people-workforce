// Clinical Trials — what the screen says and which rows it shows. Pure: "today" is handed in.

import { carriesName } from "@/lib/market-watch/names";
import { soundsLike } from "@/lib/market-watch/spelling";
import { writtenNamesOf } from "@/lib/market-watch/written-names";

import type { StoredTrial, TrialMatchKind, TrialWatch } from "./types";
import { carriesTerm, isLiveStatus, namesIngredient, plainText } from "./registry-api";

/** A trial is marked New, or its status marked changed, for this many days. */
export const RECENT_DAYS = 30;
export const TRIALS_PER_PAGE = 25;

const STATUS_LABELS: Record<string, string> = {
  ACTIVE_NOT_RECRUITING: "Running",
  COMPLETED: "Completed",
  ENROLLING_BY_INVITATION: "By invitation",
  NOT_YET_RECRUITING: "Not recruiting yet",
  RECRUITING: "Recruiting",
  SUSPENDED: "On hold",
  TERMINATED: "Stopped early",
  UNKNOWN: "No recent update",
  WITHDRAWN: "Withdrawn",
};

const PHASE_LABELS: Record<string, string> = {
  EARLY_PHASE1: "Early phase 1",
  PHASE1: "Phase 1",
  PHASE2: "Phase 2",
  PHASE3: "Phase 3",
  PHASE4: "Phase 4",
};

export function statusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status.toLowerCase().replaceAll("_", " ");
}

/** Null when the sponsor gives none: the table then says nothing about it. */
export function phaseLabel(trial: Pick<StoredTrial, "phases" | "studyType">): string | null {
  const phases = trial.phases.map((phase) => PHASE_LABELS[phase]).filter(Boolean);
  if (phases.length > 0) return phases.join(" and ").replace(/ and Phase/g, " and phase");
  return trial.studyType === "OBSERVATIONAL" ? "Observational study" : null;
}

export function trialUrl(nctId: string): string {
  return `https://clinicaltrials.gov/study/${nctId}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/** "22 Dec 2026", or "Dec 2026" where the registry gives a month only. */
export function trialDateLabel(value: string | null): string {
  if (!value) return "Not given";
  const [year, month, day] = value.split("-");
  if (!month) return year;
  const name = MONTHS[Number(month) - 1] ?? month;
  return day ? `${Number(day)} ${name} ${year}` : `${name} ${year}`;
}

/** Is this date, which may be a month or a year only, still ahead of today? */
function isAhead(value: string, todayIso: string): boolean {
  return value > todayIso.slice(0, value.length);
}

/** "Started May 2026", but "Starts" and "Ends" only while that is true: sponsors plan, and plans pass. */
export function trialDates(trial: Pick<StoredTrial, "status" | "startDate" | "completionDate">, todayIso: string): { start: string; end: string } {
  const { status, startDate, completionDate } = trial;
  const notBegun = status === "NOT_YET_RECRUITING" || status === "WITHDRAWN";
  const start = startDate === null ? "Start date" : isAhead(startDate, todayIso) ? "Starts" : notBegun ? "Planned to start" : "Started";
  const over = status === "COMPLETED" || status === "TERMINATED";
  const end = completionDate === null ? "End date" : isAhead(completionDate, todayIso) ? "Ends" : over ? "Ended" : "Planned to end";
  return {
    end: `${end} ${completionDate === null ? "not given" : trialDateLabel(completionDate)}`,
    start: `${start} ${startDate === null ? "not given" : trialDateLabel(startDate)}`,
  };
}

/** The one date worth a row's room, by month: when it starts while it has not begun, else when it ends. */
export function trialWhen(trial: Pick<StoredTrial, "status" | "startDate" | "completionDate">, todayIso: string): string | null {
  const { end, start } = trialDates(trial, todayIso);
  const said = trial.status === "NOT_YET_RECRUITING" && trial.startDate ? start : trial.completionDate ? end : trial.startDate ? start : null;
  return said?.replace(/\b\d{1,2} (?=[A-Z][a-z]{2} \d{4}$)/, "") ?? null;
}

export function daysBefore(todayIso: string, days: number): string {
  return new Date(Date.parse(`${todayIso}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);
}

/** New by the registry's own date, so the first load of a product is not one wall of "New". */
export function isNewTrial(trial: Pick<StoredTrial, "firstPosted">, todayIso: string): boolean {
  return trial.firstPosted !== null && trial.firstPosted >= daysBefore(todayIso, RECENT_DAYS);
}

export function hasStatusChanged(trial: Pick<StoredTrial, "statusChangedAt" | "previousStatus">, todayIso: string): boolean {
  return Boolean(trial.previousStatus) && trial.statusChangedAt !== null && trial.statusChangedAt.slice(0, 10) >= daysBefore(todayIso, RECENT_DAYS);
}

export function isInEgypt(trial: Pick<StoredTrial, "countries">): boolean {
  return trial.countries.includes("Egypt");
}

/**
 * The hospitals in Egypt and who leads the trial. A university often sponsors, hosts and employs, so a place that only
 * says the sponsor again is left out, and a person is a name: the registry adds degrees and departments after it.
 */
export function whoRunsItHere(trial: Pick<StoredTrial, "countries" | "sponsor" | "egyptSites" | "leadResearcher">): { sites: string[]; lead: string | null } {
  if (!isInEgypt(trial)) return { lead: null, sites: [] };
  const sponsor = plainText(trial.sponsor ?? "");
  const again = (site: string) => sponsor !== "" && (sponsor.includes(plainText(site)) || plainText(site).includes(sponsor));
  return { lead: trial.leadResearcher?.split(",")[0]!.trim() || null, sites: trial.egyptSites.filter((site) => !again(site)) };
}

export type TrialNews = "new_in_egypt" | "started_in_egypt" | "stopped" | "results";

/**
 * What the Product Manager, the Group Product Manager and the Marketing Manager are told about a trial of our own
 * ingredient (owner, 2026-12-23): it is new in Egypt or has begun there, it stopped, or its results are out.
 * Read from what is stored, for as long as it is recent, so a week that could not tell them tells them the next;
 * the bell's own key makes it once per trial and person.
 */
export function trialNews(trial: StoredTrial, todayIso: string): TrialNews[] {
  const news: TrialNews[] = [];
  const moved = hasStatusChanged(trial, todayIso);
  if (isInEgypt(trial)) {
    // Half of ours in Egypt were registered only once they had finished: the researcher is worth meeting all the same.
    if (isNewTrial(trial, todayIso) && trial.status !== "WITHDRAWN") news.push("new_in_egypt");
    else if (moved && trial.previousStatus === "NOT_YET_RECRUITING" && isLiveStatus(trial.status)) news.push("started_in_egypt");
  }
  if (moved && ["SUSPENDED", "TERMINATED", "WITHDRAWN"].includes(trial.status)) news.push("stopped");
  if (trial.resultsPosted !== null && trial.resultsPosted >= daysBefore(todayIso, RECENT_DAYS)) news.push("results");
  return news;
}

export type TrialFilters = {
  /** A watch id, or "all" the products this person sees. */
  product: string;
  kind: "all" | TrialMatchKind;
  status: "live" | "ended" | "all";
  sponsor: "all" | "company" | "other";
  egypt: boolean;
  recent: "" | "new" | "changed";
  search: string;
  page: number;
};

type Params = Record<string, string | string[] | undefined>;

function one(params: Params, key: string): string {
  const value = params[key];
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
}

function oneOf<T extends string>(value: string, allowed: readonly T[], fallback: T): T {
  return (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

/** The products a marketer answers for: the ones named on the login, else every product of its lines. */
export function ownedWatchIds(
  watches: readonly Pick<TrialWatch, "id" | "line" | "productCodes">[],
  scope: { allowedProductCodes: ReadonlySet<string> | null; allowedLineNames: ReadonlySet<string> | null },
): Set<string> {
  const lines = new Set([...(scope.allowedLineNames ?? [])].map((line) => line.toLowerCase()));
  const owns = (watch: Pick<TrialWatch, "line" | "productCodes">) =>
    scope.allowedProductCodes
      ? watch.productCodes.some((code) => scope.allowedProductCodes!.has(code.toUpperCase()))
      : watch.line !== null && lines.has(watch.line.toLowerCase());
  return new Set(watches.filter(owns).map((watch) => watch.id));
}

/** `watches`: the products this person sees. A link to any other opens on all of theirs. */
export function readFilters(params: Params, watches: readonly Pick<TrialWatch, "id">[]): TrialFilters {
  const asked = one(params, "product");
  const page = Number(one(params, "page"));
  return {
    egypt: one(params, "egypt") === "1",
    kind: oneOf(one(params, "kind"), ["all", "ingredient", "disease"] as const, "all"),
    page: Number.isInteger(page) && page > 0 && page < 1000 ? page : 1,
    product: watches.some((watch) => watch.id === asked) ? asked : "all",
    recent: oneOf(one(params, "recent"), ["", "new", "changed"] as const, ""),
    search: one(params, "q").slice(0, 80),
    sponsor: oneOf(one(params, "sponsor"), ["all", "company", "other"] as const, "all"),
    status: oneOf(one(params, "status"), ["live", "ended", "all"] as const, "live"),
  };
}

/** The query string for a link that changes some filters; a changed filter goes back to page 1. */
export function filterQuery(filters: TrialFilters, change: Partial<TrialFilters>): string {
  const next = { ...filters, page: 1, ...change };
  const query = new URLSearchParams();
  query.set("product", next.product);
  if (next.kind !== "all") query.set("kind", next.kind);
  if (next.status !== "live") query.set("status", next.status);
  if (next.sponsor !== "all") query.set("sponsor", next.sponsor);
  if (next.egypt) query.set("egypt", "1");
  if (next.recent) query.set("recent", next.recent);
  if (next.search) query.set("q", next.search);
  if (next.page > 1) query.set("page", String(next.page));
  return query.toString();
}

/** "vitamin k2" → "Vitamin K2": the words Phoenix looks up are kept in small letters. */
function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1).replace(/\b(?:k2|dha)\b/g, (code) => code.toUpperCase());
}

function listed(names: readonly string[], most = 2): string {
  const shown = names.slice(0, most);
  const rest = names.length - shown.length;
  return `${shown.join(rest > 0 ? ", " : " and ")}${rest > 0 ? ` and ${rest} more` : ""}`;
}

/** "· Lido solution: 2% lidocaine diluted to …" → "Lido solution". What is still long is a paragraph, not a name. */
function treatmentName(name: string): string | null {
  const plain = name.replace(/^[^\p{L}\p{N}]+/u, "").split(/[:;(]|, | - /)[0]!.trim();
  return plain.length > 0 && plain.length <= 70 ? plain : null;
}

/** What the trial is, in one line before its long title: what is tested, and for what. The product of ours stands beside it. */
export function trialBrief(trial: StoredTrial, watches: ReadonlyMap<string, Pick<TrialWatch, "productName" | "ingredientTerms" | "diseaseTerms">>): string {
  const own = trial.matches.filter((match) => match.kind === "ingredient").flatMap((match) => watches.get(match.watchId) ?? []);
  // The first disease only: the trial's own title, under this line, says the rest.
  const illness = trial.conditions.length > 0 ? ` for ${trial.conditions[0]}` : "";
  if (own.length > 0) {
    const ingredient = own[0]!.ingredientTerms.find((term) => carriesTerm([trial.title, ...trial.interventions], [term])) ?? own[0]!.ingredientTerms[0] ?? "our ingredient";
    return `${capital(ingredient)}${illness}`;
  }
  const same = trial.matches.flatMap((match) => watches.get(match.watchId) ?? []);
  const disease = same[0]?.diseaseTerms.find((term) => carriesTerm([trial.title, ...trial.conditions], [term]));
  const treatments = [...new Set(trial.interventions.flatMap((name) => treatmentName(name) ?? []))].filter((name) => !/^(?:placebo|sham|control)\b/i.test(name));
  return `${treatments.length > 0 ? capital(listed(treatments)) : "Another treatment"}${disease ? ` for ${disease}` : illness}`;
}

export type TrialRow = StoredTrial & { brief: string; isNew: boolean; statusChanged: boolean; inEgypt: boolean; ours: boolean; when: string | null; products: { name: string; kind: TrialMatchKind }[] };

export type TrialBoard = {
  rows: TrialRow[];
  total: number;
  page: number;
  pages: number;
  /** For the chosen product, before the other filters: what each figure's link then lists. */
  figures: { live: number; egypt: number; oursInEgypt: number; fresh: number; changed: number };
};

/** In this order, and each said once above its rows instead of on every one of them. */
const GROUPS = ["In Egypt, our ingredient", "In Egypt, other treatments for the same diseases", "Abroad, our ingredient", "Abroad, other treatments for the same diseases"] as const;

function place(row: Pick<TrialRow, "inEgypt" | "ours">): number {
  return (row.inEgypt ? 0 : 2) + (row.ours ? 0 : 1);
}

/** The rows of one page under their headings. A page with one kind of trial still says which. */
export function groupTrials(rows: readonly TrialRow[]): { label: string; rows: TrialRow[] }[] {
  return GROUPS.map((label, at) => ({ label, rows: rows.filter((row) => place(row) === at) })).filter((group) => group.rows.length > 0);
}

/**
 * What was typed may be a medicine's name, in any spelling: كونفيبان finds every trial of Conviban, and Topamax or
 * "Topirmate" the trials of its ingredient, whatever name the sponsor registered.
 */
function searchedProducts(typed: string, watches: readonly TrialWatch[]): Map<string, "product" | "ingredient"> {
  const found = new Map<string, "product" | "ingredient">();
  for (const watch of watches) {
    const names = [...watch.ingredientTerms, ...writtenNamesOf(watch.ingredientTerms).flatMap((written) => [...written.names, ...written.inTrials])];
    if (soundsLike(typed, watch.productName)) found.set(watch.id, "product");
    else if (names.some((name) => soundsLike(typed, name)) || carriesName(typed, names)) found.set(watch.id, "ingredient");
  }
  return found;
}

export function buildBoard(input: {
  trials: readonly StoredTrial[];
  /** The products this person sees: a trial of no other product is counted or listed. */
  watches: readonly TrialWatch[];
  filters: TrialFilters;
  todayIso: string;
}): TrialBoard {
  const { filters, todayIso } = input;
  const watches = new Map(input.watches.filter((watch) => watch.active).map((watch) => [watch.id, watch]));
  const inScope = (watchId: string) => watches.has(watchId) && (filters.product === "all" || filters.product === watchId);

  const scoped: TrialRow[] = [];
  for (const trial of input.trials) {
    const matches = trial.matches.filter((match) => inScope(match.watchId));
    if (matches.length === 0) continue;
    scoped.push({
      ...trial,
      brief: trialBrief({ ...trial, matches }, watches),
      inEgypt: isInEgypt(trial),
      isNew: isNewTrial(trial, todayIso),
      matches,
      ours: matches.some((match) => match.kind === "ingredient"),
      products: matches
        .map((match) => ({ kind: match.kind, name: watches.get(match.watchId)!.productName }))
        .sort((left, right) => left.name.localeCompare(right.name)),
      statusChanged: hasStatusChanged(trial, todayIso),
      when: trialWhen(trial, todayIso),
    });
  }

  const live = scoped.filter((row) => isLiveStatus(row.status));
  const figures = {
    changed: scoped.filter((row) => row.statusChanged).length,
    egypt: live.filter((row) => row.inEgypt).length,
    fresh: scoped.filter((row) => row.isNew).length,
    live: live.length,
    oursInEgypt: scoped.filter((row) => row.inEgypt && row.ours).length,
  };

  const needle = filters.search.toLowerCase();
  const asked = needle ? searchedProducts(filters.search, [...watches.values()]) : new Map<string, "product" | "ingredient">();
  const rows = scoped
    .filter((row) => filters.status === "all" || isLiveStatus(row.status) === (filters.status === "live"))
    .filter((row) => filters.kind === "all" || row.matches.some((match) => match.kind === filters.kind))
    .filter((row) => filters.sponsor === "all" || (row.sponsorClass === "INDUSTRY") === (filters.sponsor === "company"))
    .filter((row) => !filters.egypt || row.inEgypt)
    .filter((row) => (filters.recent === "new" ? row.isNew : filters.recent === "changed" ? row.statusChanged : true))
    .filter(
      (row) =>
        !needle ||
        row.matches.some((match) => asked.get(match.watchId) === "product" || (asked.get(match.watchId) === "ingredient" && match.kind === "ingredient")) ||
        [row.nctId, row.title, row.sponsor ?? "", row.leadResearcher ?? "", ...row.egyptSites, ...row.interventions, ...row.conditions, ...row.countries].some((text) => text.toLowerCase().includes(needle)),
    )
    .sort(
      (left, right) =>
        place(left) - place(right) || (right.lastUpdatePosted ?? "").localeCompare(left.lastUpdatePosted ?? "") || left.nctId.localeCompare(right.nctId),
    );

  const pages = Math.max(1, Math.ceil(rows.length / TRIALS_PER_PAGE));
  const page = Math.min(filters.page, pages);
  return { figures, page, pages, rows: rows.slice((page - 1) * TRIALS_PER_PAGE, page * TRIALS_PER_PAGE), total: rows.length };
}

export type WatchInput = {
  id: string | null;
  productName: string;
  ingredientTerms: string[];
  diseaseTerms: string[];
  leaveOutTerms: string[];
  childrenOnly: boolean;
  active: boolean;
};

const MAX_TERMS = 8;
/** These are never sent to the registry, only checked here, so they may be more and as short as "TB". */
const MAX_LEAVE_OUT_TERMS = 16;

/** "Epilepsy, Parkinson's disease" → ["epilepsy", "parkinson disease"]. Letters, digits, spaces and hyphens only: the search has its own syntax. */
export function readTerms(value: unknown): string[] {
  const parts = Array.isArray(value) ? value : typeof value === "string" ? value.split(/[,;\n]/) : [];
  const terms = parts.map((part) => plainText(String(part)).replace(/[^a-z0-9 -]+/g, " ").replace(/\s+/g, " ").trim()).filter(Boolean);
  return [...new Set(terms)];
}

/** Arabic (or any other alphabet) finds nothing in an English registry, so it is refused, never dropped quietly. */
const OTHER_ALPHABET = /[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u;

/** What a person typed, checked: the cleaned words, or the one sentence that says what to fix. */
export function readWatchInput(body: Record<string, unknown>): { ok: true; input: WatchInput } | { ok: false; message: string } {
  const productName = typeof body.productName === "string" ? body.productName.replace(/\s+/g, " ").trim() : "";
  if (productName.length < 2 || productName.length > 80) return { message: "Write the product's name.", ok: false };
  if (OTHER_ALPHABET.test([body.ingredientTerms, body.diseaseTerms, body.leaveOutTerms].flat().join(" "))) return { message: "Write the names in English letters.", ok: false };
  const ingredientTerms = readTerms(body.ingredientTerms);
  const diseaseTerms = readTerms(body.diseaseTerms);
  const leaveOutTerms = readTerms(body.leaveOutTerms);
  const all = [...ingredientTerms, ...diseaseTerms];
  if (all.length === 0) return { message: "Write at least one active ingredient or one disease, in English.", ok: false };
  if (ingredientTerms.length > MAX_TERMS || diseaseTerms.length > MAX_TERMS) return { message: `Use at most ${MAX_TERMS} names in each box.`, ok: false };
  const bad = all.find((term) => term.length < 4 || term.length > 60);
  if (bad) return { message: `"${bad}" is too ${bad.length < 4 ? "short" : "long"} to search for. Write the full name.`, ok: false };
  if (leaveOutTerms.length > MAX_LEAVE_OUT_TERMS) return { message: `Leave out at most ${MAX_LEAVE_OUT_TERMS} words.`, ok: false };
  const odd = leaveOutTerms.find((term) => term.length < 2 || term.length > 60);
  if (odd) return { message: `"${odd}" is too ${odd.length < 2 ? "short" : "long"} to leave out.`, ok: false };
  const both = leaveOutTerms.find((term) => all.includes(term));
  if (both) return { message: `"${both}" is both looked up and left out. Remove one of them.`, ok: false };
  return {
    input: {
      active: body.active !== false,
      childrenOnly: body.childrenOnly === true,
      diseaseTerms,
      id: typeof body.id === "string" && body.id ? body.id : null,
      ingredientTerms,
      leaveOutTerms,
      productName,
    },
    ok: true,
  };
}
