// Clinical Trials — every read and write of the three tables. Service role only: each caller is a page or a
// route that has already asserted `marketing_functions`, or the weekly job behind the cron secret.

import { writeAuditLog } from "@/lib/admin/audit";
import type { AccessContext, PhoenixRole } from "@/lib/auth/permissions";
import { assertTestAccountWriteIsDryRun } from "@/lib/auth/test-dry-run";
import { todayInCairo } from "@/lib/date-only";
import { listPmProductOptions } from "@/lib/employee-360/pm-products";
import { namesByHrId } from "@/lib/employees/names-by-hr-id";
import { describeThrown } from "@/lib/error-monitor/describe-thrown";
import { hrIdForStorage } from "@/lib/hr-id";
import { logError, logStructured } from "@/lib/observability/log";
import { resolveSalesAccessScope } from "@/lib/sales/access-scope";
import { fetchAllRows } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { carriesTerm, findTrialsForWatch, isLeftOut, isLiveStatus, isYardstickStudy, namesIngredient, readTrialsById, trialNamesOf, type FoundTrials, type RegistryReader } from "./registry-api";
import { buildBoard, ownedWatchIds, readFilters, type TrialBoard, type TrialFilters, type WatchInput } from "./rules";
import { ClinicalTrialsError, NOT_ON_THE_LIST, type RegistryTrial, type StoredTrial, type TrialMatchKind, type TrialWatch } from "./types";

const WATCH_COLUMNS =
  "id, product_name, line, product_codes, ingredient_terms, disease_terms, leave_out_terms, children_only, active, sort, last_checked_at, last_error, confirmed_at, confirmed_by_hr_id";
const TRIAL_COLUMNS =
  "nct_id, title, status, previous_status, status_changed_at, study_type, phases, sponsor, sponsor_class, conditions, interventions, countries, start_date, completion_date, enrollment, first_posted, last_update_posted, has_results, results_posted, stop_reason, lead_researcher, lead_affiliation, egypt_sites, clinical_trial_matches(watch_id, kind)";
const WRITE_CHUNK = 200;

type WatchRow = {
  id: string;
  product_name: string;
  line: string | null;
  product_codes: string[] | null;
  ingredient_terms: string[] | null;
  disease_terms: string[] | null;
  leave_out_terms: string[] | null;
  children_only: boolean;
  active: boolean;
  last_checked_at: string | null;
  last_error: string | null;
  confirmed_at: string | null;
  confirmed_by_hr_id: string | null;
};

type TrialRowDb = {
  nct_id: string;
  title: string;
  status: string;
  previous_status: string | null;
  status_changed_at: string | null;
  study_type: string | null;
  phases: string[] | null;
  sponsor: string | null;
  sponsor_class: string | null;
  conditions: string[] | null;
  interventions: string[] | null;
  countries: string[] | null;
  start_date: string | null;
  completion_date: string | null;
  enrollment: number | null;
  first_posted: string | null;
  last_update_posted: string | null;
  has_results: boolean;
  results_posted: string | null;
  stop_reason: string | null;
  lead_researcher: string | null;
  lead_affiliation: string | null;
  egypt_sites: string[] | null;
  clinical_trial_matches: { watch_id: string; kind: TrialMatchKind }[] | null;
};

function toWatch(row: WatchRow): TrialWatch {
  return {
    active: row.active,
    childrenOnly: row.children_only,
    confirmedAt: row.confirmed_at,
    confirmedByHrId: row.confirmed_by_hr_id,
    diseaseTerms: row.disease_terms ?? [],
    id: row.id,
    ingredientTerms: row.ingredient_terms ?? [],
    lastCheckedAt: row.last_checked_at,
    lastError: row.last_error,
    leaveOutTerms: row.leave_out_terms ?? [],
    line: row.line,
    productCodes: row.product_codes ?? [],
    productName: row.product_name,
  };
}

function toTrial(row: TrialRowDb): StoredTrial {
  return {
    completionDate: row.completion_date,
    conditions: row.conditions ?? [],
    countries: row.countries ?? [],
    egyptSites: row.egypt_sites ?? [],
    enrollment: row.enrollment,
    firstPosted: row.first_posted,
    hasResults: row.has_results,
    interventions: row.interventions ?? [],
    lastUpdatePosted: row.last_update_posted,
    leadAffiliation: row.lead_affiliation,
    leadResearcher: row.lead_researcher,
    matches: (row.clinical_trial_matches ?? []).map((match) => ({ kind: match.kind, watchId: match.watch_id })),
    nctId: row.nct_id,
    phases: row.phases ?? [],
    previousStatus: row.previous_status,
    resultsPosted: row.results_posted,
    sponsor: row.sponsor,
    sponsorClass: row.sponsor_class,
    startDate: row.start_date,
    status: row.status,
    statusChangedAt: row.status_changed_at,
    stopReason: row.stop_reason,
    studyType: row.study_type,
    title: row.title,
  };
}

export async function listWatches(): Promise<TrialWatch[]> {
  const { data, error } = await getSupabaseAdmin().from("clinical_trial_watches").select(WATCH_COLUMNS).order("sort").order("product_name");
  if (error) throw error;
  return ((data ?? []) as WatchRow[]).map(toWatch);
}

export async function listStoredTrials(): Promise<StoredTrial[]> {
  return (await fetchAllRows<TrialRowDb>(() => getSupabaseAdmin().from("clinical_trials").select(TRIAL_COLUMNS), "nct_id")).map(toTrial);
}

/** These two answer for some products and see nothing else; the Marketing Manager, the CEO and the Super Admin see all. */
const OWN_PRODUCTS_ONLY: readonly string[] = ["Product Manager", "Group Product Manager"] satisfies PhoenixRole[];

/**
 * The products this person sees on Clinical Trials and Market Watch (owner, 2026-12-27: "each marketer sees the
 * products that are theirs, only"): the ones named on the login (Scope & Visibility), else those of the login's lines.
 * Null: every product. An empty set is a login with no product, which sees none.
 */
export async function ownProductWatchIds(access: AccessContext, watches: readonly TrialWatch[]): Promise<ReadonlySet<string> | null> {
  if (!OWN_PRODUCTS_ONLY.includes(access.role)) return null;
  return ownedWatchIds(watches, await resolveSalesAccessScope(access));
}

/** A product as the page lists it: who confirmed its names is a person's name, never an HR id. */
export type WatchOnPage = Omit<TrialWatch, "confirmedByHrId"> & {
  confirmedBy: string | null;
  liveTrials: number;
  /** The other names Phoenix looks up with the ingredient: codes, foreign brands. */
  alsoWritten: string[];
};

export type ClinicalTrialsPage = {
  board: TrialBoard;
  filters: TrialFilters;
  watches: WatchOnPage[];
  /** True for somebody who sees their own products only. */
  ownOnly: boolean;
  /** The oldest of the products' last checks: "everything here was read since then". */
  lastCheckedAt: string | null;
};

export async function loadClinicalTrialsPage(
  access: AccessContext,
  params: Record<string, string | string[] | undefined>,
): Promise<ClinicalTrialsPage> {
  const [every, trials] = await Promise.all([listWatches(), listStoredTrials()]);
  const own = await ownProductWatchIds(access, every);
  // Narrowed here, before anything is counted: no figure, list or name on the page is another marketer's.
  const watches = own ? every.filter((watch) => own.has(watch.id)) : every;
  const names = await namesByHrId(watches.map((watch) => watch.confirmedByHrId));
  const active = watches.filter((watch) => watch.active);
  const filters = readFilters(params, active);

  const live = new Map<string, number>();
  for (const trial of trials) {
    if (!isLiveStatus(trial.status)) continue;
    for (const match of trial.matches) live.set(match.watchId, (live.get(match.watchId) ?? 0) + 1);
  }
  const checks = active.map((watch) => watch.lastCheckedAt).filter((value): value is string => Boolean(value));
  return {
    board: buildBoard({ filters, todayIso: todayInCairo(), trials, watches }),
    filters,
    ownOnly: own !== null,
    lastCheckedAt: checks.length > 0 ? checks.reduce((left, right) => (left < right ? left : right)) : null,
    watches: watches.map(({ confirmedByHrId, ...watch }) => ({ ...watch, alsoWritten: trialNamesOf(watch.ingredientTerms).filter((name) => !watch.ingredientTerms.includes(name)), confirmedBy: names.get(confirmedByHrId), liveTrials: live.get(watch.id) ?? 0 })),
  };
}

type KnownTrial = { status: string; previous_status: string | null; status_changed_at: string | null };

/** The row to store: when the status moved since Phoenix last read it, the old one is kept beside the new. */
export function trialUpsertRow(trial: RegistryTrial, known: KnownTrial | undefined, nowIso: string) {
  const moved = known !== undefined && known.status !== trial.status;
  return {
    completion_date: trial.completionDate,
    conditions: trial.conditions,
    countries: trial.countries,
    egypt_sites: trial.egyptSites,
    enrollment: trial.enrollment,
    first_posted: trial.firstPosted,
    has_results: trial.hasResults,
    interventions: trial.interventions,
    last_read_at: nowIso,
    last_update_posted: trial.lastUpdatePosted,
    lead_affiliation: trial.leadAffiliation,
    lead_researcher: trial.leadResearcher,
    nct_id: trial.nctId,
    phases: trial.phases,
    previous_status: moved ? known.status : (known?.previous_status ?? null),
    results_posted: trial.resultsPosted,
    sponsor: trial.sponsor,
    sponsor_class: trial.sponsorClass,
    start_date: trial.startDate,
    status: trial.status,
    status_changed_at: moved ? nowIso : (known?.status_changed_at ?? null),
    stop_reason: trial.stopReason,
    study_type: trial.studyType,
    title: trial.title,
  };
}

async function inChunks<T>(rows: readonly T[], write: (chunk: T[]) => PromiseLike<{ error: unknown }>): Promise<void> {
  for (let at = 0; at < rows.length; at += WRITE_CHUNK) {
    const { error } = await write(rows.slice(at, at + WRITE_CHUNK));
    if (error) throw error;
  }
}

export type RefreshResult = { checked: number; failed: { product: string; reason: string }[]; trials: number; changed: number; removed: number };

type StoredForRefresh = KnownTrial & {
  nct_id: string;
  title: string;
  conditions: string[] | null;
  interventions: string[] | null;
  clinical_trial_matches: { watch_id: string; kind: TrialMatchKind }[] | null;
};

type RefreshOptions = RegistryReader & {
  watchIds?: readonly string[];
  dryRun?: boolean;
  /** Trials already read for a product a moment ago, so a save asks the registry once. */
  found?: ReadonlyMap<string, FoundTrials>;
};

/**
 * Reads ClinicalTrials.gov for every active product (or the named ones) and stores what it says.
 * A product whose read fails keeps the trials it had and carries the reason; the others go on.
 */
export async function refreshClinicalTrials(options: RefreshOptions = {}): Promise<RefreshResult> {
  const supabase = getSupabaseAdmin();
  const nowIso = new Date().toISOString();
  const today = todayInCairo();
  const wanted = options.watchIds ? new Set(options.watchIds) : null;
  const watches = (await listWatches()).filter((watch) => watch.active && (!wanted || wanted.has(watch.id)));

  const trials = new Map<string, RegistryTrial>();
  const matches: { watch_id: string; nct_id: string; kind: TrialMatchKind }[] = [];
  const failed: { watch: TrialWatch | null; product: string; reason: string }[] = [];
  const read = new Map<string, TrialWatch>();
  // Two products at a time, at most four requests: a public service, asked gently.
  for (let at = 0; at < watches.length; at += 2) {
    await Promise.all(
      watches.slice(at, at + 2).map(async (watch) => {
        try {
          const found = options.found?.get(watch.id) ?? (await findTrialsForWatch(watch, today, options));
          for (const [nctId, { trial, kind }] of found) {
            trials.set(nctId, trial);
            matches.push({ kind, nct_id: nctId, watch_id: watch.id });
          }
          read.set(watch.id, watch);
        } catch (error) {
          failed.push({ product: watch.productName, reason: describeThrown(error).slice(0, 300), watch });
        }
      }),
    );
  }

  const stored = await fetchAllRows<StoredForRefresh>(
    () =>
      supabase
        .from("clinical_trials")
        .select("nct_id, title, conditions, interventions, status, previous_status, status_changed_at, clinical_trial_matches(watch_id, kind)"),
    "nct_id",
  );
  const known = new Map(stored.map((row) => [row.nct_id, row]));
  // A trial that was running and is no longer in the answer has finished, stopped or gone on hold: ask it by name.
  const gone = stored
    .filter((row) => !trials.has(row.nct_id) && isLiveStatus(row.status) && (row.clinical_trial_matches ?? []).some((match) => read.has(match.watch_id)))
    .map((row) => row.nct_id);
  let takenDown = new Set<string>();
  try {
    const named = await readTrialsById(gone, options);
    for (const trial of named.trials) trials.set(trial.nctId, trial);
    takenDown = new Set(named.missing);
  } catch (error) {
    // Everything that was found is still worth storing; these keep what they had and are asked again next time.
    failed.push({ product: "Trials that left the list", reason: describeThrown(error).slice(0, 300), watch: null });
  }

  // Which of a product's stored trials leave it: one still running that this read no longer finds; one the
  // registry took down; and, on the first read after its words changed, a finished one the new words do not
  // fit. Any other finished trial stays, because how it ended is worth reading.
  const foundNow = new Set(matches.map((match) => `${match.watch_id} ${match.nct_id}`));
  const leaves = (row: StoredForRefresh, match: { watch_id: string; kind: TrialMatchKind }): boolean => {
    const watch = read.get(match.watch_id);
    if (!watch || foundNow.has(`${match.watch_id} ${row.nct_id}`)) return false;
    if (takenDown.has(row.nct_id)) return true;
    const now = trials.get(row.nct_id);
    if (now ? isLiveStatus(now.status) : isLiveStatus(row.status)) return now !== undefined;
    if (watch.lastCheckedAt !== null) return false;
    const conditions = row.conditions ?? [];
    const interventions = row.interventions ?? [];
    if (isLeftOut({ conditions, interventions, title: row.title }, watch.leaveOutTerms)) return true;
    return match.kind === "ingredient"
      ? !namesIngredient([row.title, ...interventions], watch.ingredientTerms) || isYardstickStudy({ conditions, interventions, title: row.title }, watch.ingredientTerms)
      : !carriesTerm([row.title, ...conditions], watch.diseaseTerms);
  };
  const stale = new Map<string, string[]>();
  const held = new Set(matches.map((match) => match.nct_id));
  for (const row of stored) {
    for (const match of row.clinical_trial_matches ?? []) {
      if (leaves(row, match)) stale.set(match.watch_id, [...(stale.get(match.watch_id) ?? []), row.nct_id]);
      else held.add(row.nct_id);
    }
  }

  const rows = [...trials.values()].filter((trial) => held.has(trial.nctId)).map((trial) => trialUpsertRow(trial, known.get(trial.nctId), nowIso));
  const result: RefreshResult = {
    changed: rows.filter((row) => row.status_changed_at === nowIso).length,
    checked: read.size,
    failed: failed.map(({ product, reason }) => ({ product, reason })),
    removed: [...stale.values()].reduce((sum, ids) => sum + ids.length, 0),
    trials: rows.length,
  };
  if (options.dryRun) return result;

  await inChunks(rows, (chunk) => supabase.from("clinical_trials").upsert(chunk, { onConflict: "nct_id" }));
  await inChunks(matches, (chunk) => supabase.from("clinical_trial_matches").upsert(chunk, { onConflict: "watch_id,nct_id" }));
  for (const [watchId, ids] of stale) {
    await inChunks(ids, (chunk) => supabase.from("clinical_trial_matches").delete().eq("watch_id", watchId).in("nct_id", chunk));
  }
  await deleteTrialsOfNoProduct(stored.map((row) => row.nct_id).filter((nctId) => !held.has(nctId)));
  if (read.size > 0) {
    const { error } = await supabase.from("clinical_trial_watches").update({ last_checked_at: nowIso, last_error: null }).in("id", [...read.keys()]);
    if (error) throw error;
  }
  for (const item of failed) {
    if (!item.watch) continue;
    const { error } = await supabase.from("clinical_trial_watches").update({ last_error: item.reason }).eq("id", item.watch.id);
    if (error) throw error;
  }
  return result;
}

/** Asks the matches once more first: a save made while this ran may have just given one of them a product. */
async function deleteTrialsOfNoProduct(nctIds: readonly string[]): Promise<void> {
  const supabase = getSupabaseAdmin();
  await inChunks(nctIds, async (chunk) => {
    const { data, error } = await supabase.from("clinical_trial_matches").select("nct_id").in("nct_id", chunk);
    if (error) return { error };
    const taken = new Set((data as { nct_id: string }[]).map((row) => row.nct_id));
    const free = chunk.filter((nctId) => !taken.has(nctId));
    return free.length > 0 ? supabase.from("clinical_trials").delete().in("nct_id", free) : { error: null };
  });
}

const NOT_READ = "ClinicalTrials.gov could not be read. Phoenix tries again on Sunday.";

/** What the activity log keeps of a product's words, before and after. */
function auditWords(watch: Pick<TrialWatch, "productName" | "ingredientTerms" | "diseaseTerms" | "leaveOutTerms" | "childrenOnly" | "active">) {
  const { active, childrenOnly, diseaseTerms, ingredientTerms, leaveOutTerms, productName } = watch;
  return { active, childrenOnly, diseaseTerms, ingredientTerms, leaveOutTerms, productName };
}

/** Marketing says a product's names are right as they stand. Nothing is read again: the words did not change. */
export async function confirmTrialWatch(access: AccessContext, id: string): Promise<void> {
  await assertTestAccountWriteIsDryRun(access);
  const watches = await listWatches();
  const own = await ownProductWatchIds(access, watches);
  const watch = watches.find((item) => item.id === id && (!own || own.has(id)));
  if (!watch) throw new ClinicalTrialsError(NOT_ON_THE_LIST, 404);
  const { error } = await getSupabaseAdmin()
    .from("clinical_trial_watches")
    .update({ confirmed_at: new Date().toISOString(), confirmed_by_hr_id: hrIdForStorage(access.hrId) })
    .eq("id", id);
  if (error) throw error;
  await writeAuditLog({
    actorLoginId: access.loginId,
    entityId: id,
    entityType: "clinical_trial_watch",
    newValues: { ...auditWords(watch), confirmed: true },
    oldValues: { confirmed: watch.confirmedAt !== null },
    summary: `Confirmed the names Phoenix looks up for ${watch.productName}`,
  });
}

/**
 * Saves one product's words with the trials they find, so the screen answers with real trials. The registry is
 * read FIRST: words that find too much are refused with nothing changed, and when the registry does not answer
 * the words are saved and the product keeps the trials it had until the next read.
 */
export async function saveTrialWatch(access: AccessContext, input: WatchInput, reader: RegistryReader = {}): Promise<{ id: string; trials: number; problem: string | null }> {
  await assertTestAccountWriteIsDryRun(access);
  const supabase = getSupabaseAdmin();
  const watches = await listWatches();
  const own = await ownProductWatchIds(access, watches);
  const existing = input.id ? watches.find((watch) => watch.id === input.id && (!own || own.has(watch.id))) : undefined;
  if (input.id && !existing) throw new ClinicalTrialsError(NOT_ON_THE_LIST, 404);
  // One they add would be on nobody's login yet, so they would not see it themselves.
  if (!input.id && own) throw new ClinicalTrialsError("Ask the Marketing Manager to add a product.", 403);
  if (watches.some((watch) => watch.id !== input.id && watch.productName.toLowerCase() === input.productName.toLowerCase())) {
    throw new ClinicalTrialsError(`${input.productName} is already on the list.`, 409);
  }

  const same = (left: string[], right: string[]) => left.join("|") === right.join("|");
  const wordsChanged =
    !existing ||
    !same(existing.ingredientTerms, input.ingredientTerms) ||
    !same(existing.diseaseTerms, input.diseaseTerms) ||
    !same(existing.leaveOutTerms, input.leaveOutTerms) ||
    existing.childrenOnly !== input.childrenOnly;
  const reads = input.active && (wordsChanged || !existing.active);
  let found: FoundTrials | null = null;
  if (reads) {
    try {
      found = await findTrialsForWatch(input, todayInCairo(), reader);
    } catch (error) {
      if (error instanceof ClinicalTrialsError) throw error;
      // Their service, not ours, and the person is told on the screen: a warning, never an alarm.
      logStructured("WARNING", "Clinical trials read during a save failed", { error, labels: { event: "clinical_trials_save_read_failed" } });
    }
  }

  const nowIso = new Date().toISOString();
  const savedBy = hrIdForStorage(access.hrId);
  const values: Record<string, unknown> = {
    active: input.active,
    children_only: input.childrenOnly,
    disease_terms: input.diseaseTerms,
    ingredient_terms: input.ingredientTerms,
    leave_out_terms: input.leaveOutTerms,
    product_name: input.productName,
    updated_at: nowIso,
    updated_by_hr_id: savedBy,
    // No date means "not read with these words yet": the next read then replaces the old words' trials.
    // Whoever writes the names stands behind them, so they need no second confirmation.
    ...(wordsChanged ? { confirmed_at: nowIso, confirmed_by_hr_id: savedBy, last_checked_at: null } : {}),
    ...(reads && !found ? { last_error: NOT_READ } : {}),
  };
  let id: string;
  if (existing) {
    id = existing.id;
    const { error } = await supabase.from("clinical_trial_watches").update(values).eq("id", id);
    if (error) throw error;
  } else {
    // A new product takes its codes and line from the product list, so its Product Manager opens on it.
    const name = input.productName.toLowerCase();
    const products = (await listPmProductOptions()).filter((product) => `${product.name?.toLowerCase()} `.startsWith(`${name} `));
    const { data, error } = await supabase
      .from("clinical_trial_watches")
      .insert({ ...values, line: products[0]?.line ?? null, product_codes: products.map((product) => product.code), sort: 1000 })
      .select("id")
      .single();
    if (error) throw error;
    id = (data as { id: string }).id;
  }
  await writeAuditLog({
    actorLoginId: access.loginId,
    entityId: id,
    entityType: "clinical_trial_watch",
    newValues: auditWords(input),
    oldValues: existing ? auditWords(existing) : null,
    summary: `${existing ? "Changed" : "Added"} ${input.productName} on the Clinical Trials list`,
  });

  if (!reads) return { id, problem: null, trials: 0 };
  if (!found) return { id, problem: NOT_READ, trials: 0 };
  try {
    const result = await refreshClinicalTrials({ ...reader, found: new Map([[id, found]]), watchIds: [id] });
    return { id, problem: result.failed[0]?.reason ?? null, trials: result.trials };
  } catch (error) {
    // The words are saved by now, so the answer must not read as "not saved".
    logError("Clinical trials could not be stored after a save", { error, labels: { event: "clinical_trials_save_store_failed" } });
    return { id, problem: "Phoenix could not store the trials. It tries again on Sunday.", trials: 0 };
  }
}
