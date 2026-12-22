// Clinical Trials — every read and write of the three tables. Service role only: each caller is a page or a
// route that has already asserted `marketing_functions`, or the weekly job behind the cron secret.

import type { AccessContext } from "@/lib/auth/permissions";
import { assertTestAccountWriteIsDryRun } from "@/lib/auth/test-dry-run";
import { todayInCairo } from "@/lib/date-only";
import { listPmProductOptions } from "@/lib/employee-360/pm-products";
import { describeThrown } from "@/lib/error-monitor/describe-thrown";
import { hrIdForStorage } from "@/lib/hr-id";
import { logError } from "@/lib/observability/log";
import { resolveSalesAccessScope } from "@/lib/sales/access-scope";
import { fetchAllRows } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { findTrialsForWatch, isLiveStatus, readTrialsById } from "./registry-api";
import { buildBoard, ownedWatchIds, readFilters, type TrialBoard, type TrialFilters, type WatchInput } from "./rules";
import { ClinicalTrialsError, type RegistryTrial, type StoredTrial, type TrialMatchKind, type TrialWatch } from "./types";

const WATCH_COLUMNS =
  "id, product_name, line, product_codes, ingredient_terms, disease_terms, children_only, active, sort, last_checked_at, last_error";
const TRIAL_COLUMNS =
  "nct_id, title, status, previous_status, status_changed_at, study_type, phases, sponsor, sponsor_class, conditions, interventions, countries, start_date, completion_date, enrollment, first_posted, last_update_posted, has_results, stop_reason, clinical_trial_matches(watch_id, kind)";
const WRITE_CHUNK = 200;

type WatchRow = {
  id: string;
  product_name: string;
  line: string | null;
  product_codes: string[] | null;
  ingredient_terms: string[] | null;
  disease_terms: string[] | null;
  children_only: boolean;
  active: boolean;
  last_checked_at: string | null;
  last_error: string | null;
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
  stop_reason: string | null;
  clinical_trial_matches: { watch_id: string; kind: TrialMatchKind }[] | null;
};

function toWatch(row: WatchRow): TrialWatch {
  return {
    active: row.active,
    childrenOnly: row.children_only,
    diseaseTerms: row.disease_terms ?? [],
    id: row.id,
    ingredientTerms: row.ingredient_terms ?? [],
    lastCheckedAt: row.last_checked_at,
    lastError: row.last_error,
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
    enrollment: row.enrollment,
    firstPosted: row.first_posted,
    hasResults: row.has_results,
    interventions: row.interventions ?? [],
    lastUpdatePosted: row.last_update_posted,
    matches: (row.clinical_trial_matches ?? []).map((match) => ({ kind: match.kind, watchId: match.watch_id })),
    nctId: row.nct_id,
    phases: row.phases ?? [],
    previousStatus: row.previous_status,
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

async function listWatches(): Promise<TrialWatch[]> {
  const { data, error } = await getSupabaseAdmin().from("clinical_trial_watches").select(WATCH_COLUMNS).order("sort").order("product_name");
  if (error) throw error;
  return ((data ?? []) as WatchRow[]).map(toWatch);
}

export type ClinicalTrialsPage = {
  board: TrialBoard;
  filters: TrialFilters;
  watches: (TrialWatch & { liveTrials: number })[];
  hasOwnProducts: boolean;
  /** The oldest of the products' last checks: "everything here was read since then". */
  lastCheckedAt: string | null;
};

export async function loadClinicalTrialsPage(
  access: AccessContext,
  params: Record<string, string | string[] | undefined>,
): Promise<ClinicalTrialsPage> {
  const [watches, rows, scope] = await Promise.all([
    listWatches(),
    fetchAllRows<TrialRowDb>(() => getSupabaseAdmin().from("clinical_trials").select(TRIAL_COLUMNS), "nct_id"),
    // The products on his login (Scope & Visibility), the same list Sales Analytics and Source of Sales read.
    access.role === "Product Manager" ? resolveSalesAccessScope(access) : Promise.resolve(null),
  ]);
  const trials = rows.map(toTrial);
  const active = watches.filter((watch) => watch.active);
  const ownWatchIds = scope ? ownedWatchIds(active, scope) : new Set<string>();
  const filters = readFilters(params, active, ownWatchIds.size > 0);

  const live = new Map<string, number>();
  for (const trial of trials) {
    if (!isLiveStatus(trial.status)) continue;
    for (const match of trial.matches) live.set(match.watchId, (live.get(match.watchId) ?? 0) + 1);
  }
  const checks = active.map((watch) => watch.lastCheckedAt).filter((value): value is string => Boolean(value));
  return {
    board: buildBoard({ filters, ownWatchIds, todayIso: todayInCairo(), trials, watches }),
    filters,
    hasOwnProducts: ownWatchIds.size > 0,
    lastCheckedAt: checks.length > 0 ? checks.reduce((left, right) => (left < right ? left : right)) : null,
    watches: watches.map((watch) => ({ ...watch, liveTrials: live.get(watch.id) ?? 0 })),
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
    enrollment: trial.enrollment,
    first_posted: trial.firstPosted,
    has_results: trial.hasResults,
    interventions: trial.interventions,
    last_read_at: nowIso,
    last_update_posted: trial.lastUpdatePosted,
    nct_id: trial.nctId,
    phases: trial.phases,
    previous_status: moved ? known.status : (known?.previous_status ?? null),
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

/**
 * Reads ClinicalTrials.gov for every active product (or the named ones) and stores what it says.
 * A product whose read fails keeps the trials it had and carries the reason; the others go on.
 */
export async function refreshClinicalTrials(options: { watchIds?: readonly string[]; dryRun?: boolean; fetchImpl?: typeof fetch } = {}): Promise<RefreshResult> {
  const supabase = getSupabaseAdmin();
  const nowIso = new Date().toISOString();
  const today = todayInCairo();
  const wanted = options.watchIds ? new Set(options.watchIds) : null;
  const watches = (await listWatches()).filter((watch) => watch.active && (!wanted || wanted.has(watch.id)));

  const trials = new Map<string, RegistryTrial>();
  const matches: { watch_id: string; nct_id: string; kind: TrialMatchKind }[] = [];
  const failed: { watch: TrialWatch; reason: string }[] = [];
  const read: TrialWatch[] = [];
  // Two products at a time, at most four requests: a public service, asked gently.
  for (let at = 0; at < watches.length; at += 2) {
    await Promise.all(
      watches.slice(at, at + 2).map(async (watch) => {
        try {
          const found = await findTrialsForWatch(watch, today, options.fetchImpl);
          for (const [nctId, { trial, kind }] of found) {
            trials.set(nctId, trial);
            matches.push({ kind, nct_id: nctId, watch_id: watch.id });
          }
          read.push(watch);
        } catch (error) {
          failed.push({ reason: describeThrown(error).slice(0, 300), watch });
        }
      }),
    );
  }

  const stored = await fetchAllRows<KnownTrial & { nct_id: string; clinical_trial_matches: { watch_id: string }[] | null }>(
    () => supabase.from("clinical_trials").select("nct_id, status, previous_status, status_changed_at, clinical_trial_matches(watch_id)"),
    "nct_id",
  );
  const known = new Map(stored.map((row) => [row.nct_id, row]));
  // A trial that was running and is no longer in the answer has finished, stopped or gone on hold: ask it by name.
  const readIds = new Set(read.map((watch) => watch.id));
  const gone = stored
    .filter((row) => !trials.has(row.nct_id) && isLiveStatus(row.status) && (row.clinical_trial_matches ?? []).some((match) => readIds.has(match.watch_id)))
    .map((row) => row.nct_id);
  for (const trial of await readTrialsById(gone, options.fetchImpl)) trials.set(trial.nctId, trial);

  // A trial still running that this read no longer finds for a product does not belong to it any more. One that
  // has finished stays: the search asks for running trials only, and how it ended is worth reading.
  const foundNow = new Set(matches.map((match) => `${match.watch_id} ${match.nct_id}`));
  const stale = new Map<string, string[]>();
  for (const row of stored) {
    const now = trials.get(row.nct_id);
    if (!now || !isLiveStatus(now.status)) continue;
    for (const match of row.clinical_trial_matches ?? []) {
      if (!readIds.has(match.watch_id) || foundNow.has(`${match.watch_id} ${row.nct_id}`)) continue;
      stale.set(match.watch_id, [...(stale.get(match.watch_id) ?? []), row.nct_id]);
    }
  }

  const rows = [...trials.values()].map((trial) => trialUpsertRow(trial, known.get(trial.nctId), nowIso));
  const result: RefreshResult = {
    changed: rows.filter((row) => row.status_changed_at === nowIso).length,
    checked: read.length,
    failed: failed.map((item) => ({ product: item.watch.productName, reason: item.reason })),
    removed: [...stale.values()].reduce((sum, ids) => sum + ids.length, 0),
    trials: trials.size,
  };
  if (options.dryRun) return result;

  await inChunks(rows, (chunk) => supabase.from("clinical_trials").upsert(chunk, { onConflict: "nct_id" }));
  await inChunks(matches, (chunk) => supabase.from("clinical_trial_matches").upsert(chunk, { onConflict: "watch_id,nct_id" }));
  for (const [watchId, ids] of stale) {
    await inChunks(ids, (chunk) => supabase.from("clinical_trial_matches").delete().eq("watch_id", watchId).in("nct_id", chunk));
  }
  if (read.length > 0) {
    const { error } = await supabase
      .from("clinical_trial_watches")
      .update({ last_checked_at: nowIso, last_error: null })
      .in("id", read.map((watch) => watch.id));
    if (error) throw error;
  }
  for (const item of failed) {
    const { error } = await supabase.from("clinical_trial_watches").update({ last_error: item.reason }).eq("id", item.watch.id);
    if (error) throw error;
  }
  return result;
}

/** Saves one product's words, then reads the registry for it at once, so the screen answers with real trials. */
export async function saveTrialWatch(access: AccessContext, input: WatchInput): Promise<{ id: string; trials: number; problem: string | null }> {
  await assertTestAccountWriteIsDryRun(access);
  const supabase = getSupabaseAdmin();
  const watches = await listWatches();
  const existing = input.id ? watches.find((watch) => watch.id === input.id) : undefined;
  if (input.id && !existing) throw new ClinicalTrialsError("That product is no longer on the list. Refresh the page.", 404);
  if (watches.some((watch) => watch.id !== input.id && watch.productName.toLowerCase() === input.productName.toLowerCase())) {
    throw new ClinicalTrialsError(`${input.productName} is already on the list.`, 409);
  }

  const values: Record<string, unknown> = {
    active: input.active,
    children_only: input.childrenOnly,
    disease_terms: input.diseaseTerms,
    ingredient_terms: input.ingredientTerms,
    product_name: input.productName,
    updated_at: new Date().toISOString(),
    updated_by_hr_id: hrIdForStorage(access.hrId),
  };
  let id = input.id;
  if (existing) {
    const { error } = await supabase.from("clinical_trial_watches").update(values).eq("id", existing.id);
    if (error) throw error;
  } else {
    // A new product takes its codes and line from the product list, so its Product Manager opens on it.
    const name = input.productName.toLowerCase();
    const products = (await listPmProductOptions()).filter((product) => product.name?.toLowerCase().startsWith(name));
    const { data, error } = await supabase
      .from("clinical_trial_watches")
      .insert({ ...values, line: products[0]?.line ?? null, product_codes: products.map((product) => product.code), sort: 1000 })
      .select("id")
      .single();
    if (error) throw error;
    id = (data as { id: string }).id;
  }

  const same = (left: string[], right: string[]) => left.join("|") === right.join("|");
  const wordsChanged =
    !existing ||
    !same(existing.ingredientTerms, input.ingredientTerms) ||
    !same(existing.diseaseTerms, input.diseaseTerms) ||
    existing.childrenOnly !== input.childrenOnly;
  if (existing && wordsChanged) {
    // The old words' trials leave this product; the trials themselves stay for any other product they match.
    const { error } = await supabase.from("clinical_trial_matches").delete().eq("watch_id", existing.id);
    if (error) throw error;
  }
  if (!input.active || (!wordsChanged && existing.active)) return { id: id!, problem: null, trials: 0 };
  try {
    const result = await refreshClinicalTrials({ watchIds: [id!] });
    return { id: id!, problem: result.failed[0]?.reason ?? null, trials: result.trials };
  } catch (error) {
    // The words are saved by now, so the answer must not read as "not saved".
    logError("Clinical trials read after a save failed", { error, labels: { event: "clinical_trials_save_read_failed" } });
    return { id: id!, problem: "ClinicalTrials.gov could not be read. Phoenix tries again on Sunday.", trials: 0 };
  }
}
