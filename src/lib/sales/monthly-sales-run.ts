import { writeAuditLog } from "@/lib/admin/audit";
import { logError } from "@/lib/observability/log";
import { SalesWorkflowError } from "@/lib/sales/contracts";
import {
  listMonthlyClosingPeriods,
  listSalesImportDistributors,
  type SalesDistributorOption,
} from "@/lib/sales/monthly-distributor-import";
import { normalizeCodeKey } from "@/lib/sales/normalizer/resolvers";
import { getSupabaseAdmin, rpcAll } from "@/lib/supabase/server";
import { plural } from "@/lib/format/plural";

// ─────────────────────────────────────────────────────────────────────────────
// Monthly Sales guided workflow — resumable run state. A run walks one period distributor-by-
// distributor (pending → uploaded → validated → confirmed, or skipped), with Direct then Office
// pinned to the tail (Office is computed last). A skip holds only while its distributor has no
// validated file for the period: it cannot be written over one, and one that lands later turns the
// step confirmed on the next load. Completion % is weighted by each distributor's trailing sales
// share, worked out afresh on every load. Locking a period freezes its uploads (enforced in the
// import service).
// ─────────────────────────────────────────────────────────────────────────────

const PERIOD_RE = /^\d{4}-\d{2}$/;
const TAIL_CODES = ["DIRECT", "OFFICE"]; // normalized; always last, in this order
const TRAILING_PERIODS = 3;
const WEIGHT_FLOOR = 0.001;

export type StepStatus = "pending" | "uploaded" | "validated" | "confirmed" | "skipped";

export type MonthlySalesStep = {
  distributorCode: string;
  distributorName: string;
  stepStatus: StepStatus;
  skipReason: string | null;
  batchId: string | null;
  weight: number;
  ordering: number;
  batch: { fileName: string; period: string | null; status: string; totalQty: number; totalValue: number } | null;
};

export type MonthlySalesRun = {
  id: string;
  period: string;
  status: "in_progress" | "locked" | "reopened";
  locked: boolean;
  lockedBy: string | null;
  lockedAt: string | null;
  /** Share of sales value confirmed or skipped; null when the shares could not be read. */
  completionPct: number | null;
  steps: MonthlySalesStep[];
};

function assertPeriod(period: string): void {
  if (!PERIOD_RE.test(period)) {
    throw new SalesWorkflowError("invalid_request", "A valid period (YYYY-MM) is required.", 400);
  }
}

// Brick-carrying distributors first (by name), then Direct, then Office.
export function orderDistributors(distributors: SalesDistributorOption[]): SalesDistributorOption[] {
  const head = distributors
    .filter((d) => !TAIL_CODES.includes(normalizeCodeKey(d.code)))
    .sort((a, b) => a.name.localeCompare(b.name));
  const tail: SalesDistributorOption[] = [];
  for (const code of TAIL_CODES) {
    const match = distributors.find((d) => normalizeCodeKey(d.code) === code);
    if (match) tail.push(match);
  }
  return [...head, ...tail];
}

// Trailing share weights normalized to sum 1 across the run's distributors. Falls back to equal
// weights when there is no prior validated history (first close ever).
async function computeDistributorWeights(period: string, orderedCodes: string[]): Promise<Map<string, number>> {
  const supabase = getSupabaseAdmin();
  const allPeriods = await listMonthlyClosingPeriods();
  const prior = allPeriods.filter((p) => p < period).slice(0, TRAILING_PERIODS);

  const periodValues: Map<string, number>[] = [];
  for (const p of prior) {
    const rows = await rpcAll<{ distributor_code: string; value: number | string }>(
      supabase,
      "phx_exec_distributor_product",
      { p_period: p },
      ["distributor_code", "product_code"],
    );
    const valueByKey = new Map<string, number>();
    for (const r of rows) {
      const v = Number(r.value ?? 0);
      if (!(v > 0)) continue;
      const key = normalizeCodeKey(r.distributor_code);
      valueByKey.set(key, (valueByKey.get(key) ?? 0) + v);
    }
    periodValues.push(valueByKey);
  }
  return weightsFromTrailingValues(orderedCodes, periodValues);
}

/**
 * Each distributor's average share of the sales value over the trailing months, normalized to sum 1
 * across `orderedCodes`, with a small floor so no step weighs nothing. `periodValues` holds one map
 * per month, of sales value by normalized distributor code; a month with no value is skipped.
 */
export function weightsFromTrailingValues(orderedCodes: string[], periodValues: Map<string, number>[]): Map<string, number> {
  const shareSumByKey = new Map<string, number>();
  let periodsUsed = 0;
  for (const valueByKey of periodValues) {
    let total = 0;
    for (const v of valueByKey.values()) {
      if (v > 0) total += v;
    }
    if (!(total > 0)) continue;
    periodsUsed += 1;
    for (const [key, v] of valueByKey) {
      if (!(v > 0)) continue;
      shareSumByKey.set(key, (shareSumByKey.get(key) ?? 0) + v / total);
    }
  }

  const weights = new Map<string, number>();
  if (periodsUsed === 0) {
    const equal = orderedCodes.length > 0 ? 1 / orderedCodes.length : 0;
    for (const code of orderedCodes) weights.set(code, equal);
    return weights;
  }

  const raw = new Map<string, number>();
  let sum = 0;
  for (const code of orderedCodes) {
    const avg = (shareSumByKey.get(normalizeCodeKey(code)) ?? 0) / periodsUsed;
    const w = Math.max(avg, WEIGHT_FLOOR);
    raw.set(code, w);
    sum += w;
  }
  for (const code of orderedCodes) weights.set(code, sum > 0 ? (raw.get(code) ?? 0) / sum : 0);
  return weights;
}

/**
 * "Monthly closing complete": the confirmed and skipped steps' share of the weight, where the weight
 * is each distributor's CURRENT trailing share of sales (`liveWeights`), never the `weight` stored on
 * the step row. That column is frozen when the run opens and goes stale as months are re-imported:
 * on production the 2026-05 run, opened on 2026-06-17, weighted EGD at 33% and Office at 0.66% while
 * the closing puts them at 1% and 37%, so 5 confirmed steps out of 17 read "95% complete". The stored
 * weights also summed to 98%, so that month could never reach 100%.
 *
 * Owner, 2026-09-18: the figure stays a share of money, kept current. It reads 100% exactly when
 * every step is confirmed or skipped (which is when the month can be locked), and at most 99%
 * before that, so a pending feed too small to move the rounding still shows the month as open.
 */
export function withLiveWeights(
  steps: MonthlySalesStep[],
  liveWeights: Map<string, number>,
): { steps: MonthlySalesStep[]; completionPct: number } {
  const weightByKey = new Map<string, number>();
  for (const [code, weight] of liveWeights) weightByKey.set(normalizeCodeKey(code), weight);

  const weighted = steps.map((s) => ({ ...s, weight: weightByKey.get(normalizeCodeKey(s.distributorCode)) ?? 0 }));
  const isDone = (s: MonthlySalesStep) => s.stepStatus === "confirmed" || s.stepStatus === "skipped";
  if (weighted.length > 0 && weighted.every(isDone)) return { steps: weighted, completionPct: 100 };

  const total = weighted.reduce((acc, s) => acc + s.weight, 0);
  const done = weighted.filter(isDone).reduce((acc, s) => acc + s.weight, 0);
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  return { steps: weighted, completionPct: Math.min(99, pct) };
}

/**
 * The validated batches for a period, keyed by distributor code.
 *
 * `ok: false` when the query FAILED, which is not the same thing as "this period has no validated
 * batches" — and the difference is destructive. The reconcile loop resets a confirmed step whenever
 * its distributor has no batch, so an empty map on error told the loop that every batch in the month
 * had vanished: one transient error un-confirmed the operator entire month and nulled every batch
 * link, silently, on the next wizard open.
 */
type ValidatedBatches =
  | { ok: true; byCode: Map<string, { id: string }> }
  | { ok: false };

async function loadValidatedBatchesByCode(period: string): Promise<ValidatedBatches> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("source_of_sales_import_batches")
    .select("id,distributor_code")
    .eq("period", period)
    .eq("status", "validated");
  if (error) {
    logError("Monthly Sales run could not read the period validated batches", {
      labels: { event: "monthly_sales_run_batch_read_failed", period },
      error,
    });
    return { ok: false };
  }
  const byCode = new Map<string, { id: string }>();
  for (const row of data ?? []) {
    byCode.set(normalizeCodeKey(String(row.distributor_code ?? "")), { id: String(row.id) });
  }
  return { ok: true, byCode };
}

/**
 * What re-opening the wizard changes on one step, given its distributor's validated batch for the
 * period, or null when the step already agrees with the batches.
 *
 * A SKIPPED step is brought up to date like any other. It used to be passed over for good: skip a
 * distributor because its file was not ready, upload and validate that file the next day, and its
 * rows were in the closing while the run still said "skipped" with no batch, forever. The run log
 * then disagreed with the database, and nothing in the wizard could show it.
 */
export function reconcileStepPatch(
  status: string,
  batchId: string | null,
  batch: { id: string } | undefined,
): { step_status: StepStatus; batch_id: string | null; skip_reason?: null } | null {
  if (batch && batchId !== batch.id) {
    return { step_status: "confirmed", batch_id: batch.id, skip_reason: null };
  } else if (!batch && status === "confirmed") {
    // NOT gated on `batchId` any more. The FK is ON DELETE SET NULL, so deleting a batch has ALREADY
    // nulled this column — requiring it to be truthy made this branch unreachable for the one case
    // it exists to handle, leaving the step "confirmed" against a batch that no longer exists. The
    // only time it fired was the failed-query path, where it was actively wrong.
    return { step_status: "pending", batch_id: null };
  }
  return null;
}

/**
 * Skipped steps whose distributor HAS a validated batch for the period. A skip says the month has
 * nothing from that distributor, so it holds only while that is true: once a file is validated,
 * its rows are in the closing and the skip is a false record.
 */
export function skipsContradictedByBatches(
  steps: MonthlySalesStep[],
  validatedByCode: Map<string, { id: string }>,
): MonthlySalesStep[] {
  return steps.filter(
    (s) => s.stepStatus === "skipped" && validatedByCode.has(normalizeCodeKey(s.distributorCode)),
  );
}

async function readValidatedBatchesOrThrow(period: string, action: string): Promise<Map<string, { id: string }>> {
  const validatedBatches = await loadValidatedBatchesByCode(period);
  if (!validatedBatches.ok) {
    throw new SalesWorkflowError(
      "batches_unavailable",
      `Cannot ${action}: the ${period} uploads could not be read. Try again.`,
      503,
    );
  }
  return validatedBatches.byCode;
}

export async function startOrGetRun(period: string, actorId: string): Promise<MonthlySalesRun> {
  assertPeriod(period);
  const supabase = getSupabaseAdmin();

  const existing = await supabase.from("monthly_sales_run").select("id").eq("period", period).maybeSingle();
  let runId = existing.data ? String(existing.data.id) : "";

  const distributors = await listSalesImportDistributors();
  const ordered = orderDistributors(distributors);

  if (!runId) {
    const inserted = await supabase
      .from("monthly_sales_run")
      .insert({ period, status: "in_progress", created_by: actorId })
      .select("id")
      .single();
    if (inserted.error) throw inserted.error;
    runId = String(inserted.data.id);

    const [weights, validatedBatches] = await Promise.all([
      computeDistributorWeights(period, ordered.map((d) => d.code)),
      loadValidatedBatchesByCode(period),
    ]);

    const stepRows = ordered.map((d, index) => {
      const batch = validatedBatches.ok ? validatedBatches.byCode.get(normalizeCodeKey(d.code)) : undefined;
      return {
        run_id: runId,
        distributor_code: d.code,
        step_status: batch ? "confirmed" : "pending",
        batch_id: batch?.id ?? null,
        weight: weights.get(d.code) ?? 0,
        ordering: index,
      };
    });
    const { error: stepError } = await supabase.from("monthly_sales_run_step").insert(stepRows);
    if (stepError) throw stepError;
  } else {
    // Re-entry: add steps for any distributors registered since, and reconcile each step against the
    // live validated batches (confirm when a batch now exists, a skipped step included; reset when its
    // batch was deleted). See reconcileStepPatch.
    const stepsResult = await supabase
      .from("monthly_sales_run_step")
      .select("distributor_code,step_status,batch_id,weight,ordering")
      .eq("run_id", runId);
    const steps = stepsResult.data ?? [];
    const haveCodes = new Set(steps.map((s) => normalizeCodeKey(String(s.distributor_code ?? ""))));
    const validatedBatches = await loadValidatedBatchesByCode(period);

    const missing = ordered.filter((d) => !haveCodes.has(normalizeCodeKey(d.code)));
    if (missing.length > 0) {
      const weights = await computeDistributorWeights(period, ordered.map((d) => d.code));
      const startIndex = steps.length;
      const newRows = missing.map((d, i) => {
        const batch = validatedBatches.ok ? validatedBatches.byCode.get(normalizeCodeKey(d.code)) : undefined;
        return {
          run_id: runId,
          distributor_code: d.code,
          step_status: batch ? "confirmed" : "pending",
          batch_id: batch?.id ?? null,
          weight: weights.get(d.code) ?? 0,
          ordering: startIndex + i,
        };
      });
      await supabase.from("monthly_sales_run_step").insert(newRows);
    }

    // Reconcile ONLY against a batch list we actually read. When the query failed we know nothing
    // about this period batches, and "nothing" must not be read as "every batch was deleted" — that
    // is what used to un-confirm the whole month on one transient error.
    if (validatedBatches.ok) {
      for (const step of steps) {
        const code = normalizeCodeKey(String(step.distributor_code ?? ""));
        const patch = reconcileStepPatch(
          String(step.step_status ?? "pending"),
          step.batch_id ? String(step.batch_id) : null,
          validatedBatches.byCode.get(code),
        );
        if (!patch) continue;
        await supabase
          .from("monthly_sales_run_step")
          .update({ ...patch, updated_at: new Date().toISOString() })
          .eq("run_id", runId)
          .eq("distributor_code", String(step.distributor_code));
      }
    }
  }

  return loadRun(period);
}

export async function loadRun(period: string): Promise<MonthlySalesRun> {
  assertPeriod(period);
  const supabase = getSupabaseAdmin();

  const runResult = await supabase
    .from("monthly_sales_run")
    .select("id,period,status,locked_by,locked_at")
    .eq("period", period)
    .maybeSingle();
  if (runResult.error) throw runResult.error;
  if (!runResult.data) {
    throw new SalesWorkflowError("not_found", `No Monthly Sales run exists for ${period}.`, 404);
  }
  const runId = String(runResult.data.id);

  const [stepsResult, lockResult, distributors] = await Promise.all([
    supabase
      .from("monthly_sales_run_step")
      .select("distributor_code,step_status,skip_reason,batch_id,weight,ordering")
      .eq("run_id", runId)
      .order("ordering", { ascending: true }),
    supabase.from("monthly_sales_period_lock").select("locked").eq("period", period).maybeSingle(),
    listSalesImportDistributors(),
  ]);
  if (stepsResult.error) throw stepsResult.error;

  const nameByCode = new Map(distributors.map((d) => [normalizeCodeKey(d.code), d.name]));
  const stepRows = stepsResult.data ?? [];
  const batchIds = stepRows.map((s) => s.batch_id).filter(Boolean) as string[];
  const batchById = new Map<string, { fileName: string; period: string | null; status: string; totalQty: number; totalValue: number }>();
  if (batchIds.length > 0) {
    const batchResult = await supabase
      .from("source_of_sales_import_batches")
      .select("id,file_name,period,status,total_qty,total_value")
      .in("id", batchIds);
    for (const row of batchResult.data ?? []) {
      batchById.set(String(row.id), {
        fileName: String(row.file_name ?? ""),
        period: row.period ? String(row.period) : null,
        status: String(row.status ?? ""),
        totalQty: Number(row.total_qty ?? 0),
        totalValue: Number(row.total_value ?? 0),
      });
    }
  }

  const steps: MonthlySalesStep[] = stepRows.map((s) => {
    const code = String(s.distributor_code ?? "");
    const batchId = s.batch_id ? String(s.batch_id) : null;
    return {
      distributorCode: code,
      distributorName: nameByCode.get(normalizeCodeKey(code)) ?? code,
      stepStatus: String(s.step_status ?? "pending") as StepStatus,
      skipReason: s.skip_reason ? String(s.skip_reason) : null,
      batchId,
      weight: Number(s.weight ?? 0),
      ordering: Number(s.ordering ?? 0),
      batch: batchId ? batchById.get(batchId) ?? null : null,
    };
  });

  // Weigh the steps by today's trailing shares, never the frozen `weight` column (see withLiveWeights).
  // When the shares cannot be read the figure is withheld, not guessed: the wizard shows it as unavailable.
  let weightedSteps = steps;
  let completionPct: number | null = null;
  try {
    const liveWeights = await computeDistributorWeights(period, steps.map((s) => s.distributorCode));
    ({ steps: weightedSteps, completionPct } = withLiveWeights(steps, liveWeights));
  } catch (error) {
    logError("Monthly Sales run could not work out the distributors' sales shares", {
      labels: { event: "monthly_sales_run_weights_failed", period },
      error,
    });
  }

  const locked = Boolean(lockResult.data?.locked);
  return {
    id: runId,
    period,
    status: String(runResult.data.status ?? "in_progress") as MonthlySalesRun["status"],
    locked,
    lockedBy: runResult.data.locked_by ? String(runResult.data.locked_by) : null,
    lockedAt: runResult.data.locked_at ? String(runResult.data.locked_at) : null,
    completionPct,
    steps: weightedSteps,
  };
}

async function updateStep(period: string, distributorCode: string, patch: Record<string, unknown>): Promise<MonthlySalesRun> {
  assertPeriod(period);
  const supabase = getSupabaseAdmin();
  const runResult = await supabase.from("monthly_sales_run").select("id").eq("period", period).maybeSingle();
  if (runResult.error) throw runResult.error;
  if (!runResult.data) throw new SalesWorkflowError("not_found", `No Monthly Sales run exists for ${period}.`, 404);
  const runId = String(runResult.data.id);

  // Resolve the step code as STORED. `.eq("distributor_code", …)` is case-sensitive while every
  // other comparison in this module goes through normalizeCodeKey — so a caller passing a
  // differently-cased code matched no row, updated nothing, and still returned the run with HTTP
  // 200. The operator saw their confirm or skip simply not take, with no error to explain it.
  const existingSteps = await supabase
    .from("monthly_sales_run_step")
    .select("distributor_code")
    .eq("run_id", runId);
  if (existingSteps.error) throw existingSteps.error;
  const wanted = normalizeCodeKey(distributorCode);
  const storedCode = (existingSteps.data ?? [])
    .map((row) => String(row.distributor_code ?? ""))
    .find((code) => normalizeCodeKey(code) === wanted);
  if (!storedCode) {
    throw new SalesWorkflowError("not_found", `${distributorCode} is not a step in the ${period} Monthly Sales run.`, 404);
  }

  const { error, count } = await supabase
    .from("monthly_sales_run_step")
    .update({ ...patch, updated_at: new Date().toISOString() }, { count: "exact" })
    .eq("run_id", runId)
    .eq("distributor_code", storedCode);
  if (error) throw error;
  // A zero-row update is a silent no-op wearing a success. Never report one as done.
  if (count === 0) {
    throw new SalesWorkflowError("not_found", `${distributorCode} could not be updated in the ${period} Monthly Sales run.`, 404);
  }
  return loadRun(period);
}

export async function confirmStep(period: string, distributorCode: string, batchId: string | null): Promise<MonthlySalesRun> {
  return updateStep(period, distributorCode, { step_status: "confirmed", batch_id: batchId, skip_reason: null });
}

export async function skipStep(period: string, distributorCode: string, reason: string): Promise<MonthlySalesRun> {
  const trimmed = String(reason ?? "").trim();
  if (!trimmed) throw new SalesWorkflowError("invalid_request", "A reason is required to skip a distributor.", 400);
  assertPeriod(period);
  // A skip written over a validated file is false the moment it is written: the step drops its batch
  // while the batch's rows stay in the closing.
  const validatedByCode = await readValidatedBatchesOrThrow(period, "skip this distributor");
  if (validatedByCode.has(normalizeCodeKey(distributorCode))) {
    const distributors = await listSalesImportDistributors();
    const name =
      distributors.find((d) => normalizeCodeKey(d.code) === normalizeCodeKey(distributorCode))?.name ?? distributorCode;
    throw new SalesWorkflowError(
      "skip_contradicted",
      `${name} cannot be skipped for ${period}: its validated file is already in the closing. Delete that upload first if it should not count.`,
      409,
    );
  }
  return updateStep(period, distributorCode, { step_status: "skipped", skip_reason: trimmed, batch_id: null });
}

export async function reopenStep(period: string, distributorCode: string): Promise<MonthlySalesRun> {
  return updateStep(period, distributorCode, { step_status: "pending", skip_reason: null, batch_id: null });
}

export async function lockPeriod(period: string, actorId: string): Promise<MonthlySalesRun> {
  assertPeriod(period);
  const run = await loadRun(period);
  const pending = run.steps.filter((s) => s.stepStatus !== "confirmed" && s.stepStatus !== "skipped");
  if (pending.length > 0) {
    throw new SalesWorkflowError(
      "incomplete_close",
      `Cannot lock ${period}: ${pending.length} ${plural(pending.length, "distributor")} ${pending.length === 1 ? "is" : "are"} not yet confirmed or skipped (${pending.map((s) => s.distributorName).join(", ")}).`,
      409,
    );
  }

  // A skip counts as done only while it is true. When a skipped distributor's file has been
  // validated since the wizard last loaded, the step is out of date, and the lock would freeze a run
  // that names a distributor as missing while its rows are in the closing.
  const validatedByCode = await readValidatedBatchesOrThrow(period, `lock ${period}`);
  const contradicted = skipsContradictedByBatches(run.steps, validatedByCode);
  if (contradicted.length > 0) {
    throw new SalesWorkflowError(
      "incomplete_close",
      `Cannot lock ${period}: ${contradicted.map((s) => s.distributorName).join(", ")} ${contradicted.length === 1 ? "is" : "are"} marked skipped, but a validated file for ${period} is now in the closing. Press "Reload run" to bring the steps up to date, then lock.`,
      409,
    );
  }

  const supabase = getSupabaseAdmin();
  const nowIso = new Date().toISOString();
  const lockUpsert = await supabase
    .from("monthly_sales_period_lock")
    .upsert({ period, locked: true, locked_by: actorId, locked_at: nowIso, reopened_by: null, reopened_at: null }, { onConflict: "period" });
  if (lockUpsert.error) throw lockUpsert.error;

  const runUpdate = await supabase
    .from("monthly_sales_run")
    .update({ status: "locked", locked_by: actorId, locked_at: nowIso, updated_at: nowIso })
    .eq("period", period);
  if (runUpdate.error) throw runUpdate.error;

  await writeAuditLog({
    actorLoginId: actorId,
    entityId: period,
    entityType: "sales_import_batch",
    newValues: { period, source: "monthly_sales_lock" },
    summary: `Monthly Sales period ${period} locked.`,
  });
  return loadRun(period);
}

export async function reopenPeriod(period: string, actorId: string): Promise<MonthlySalesRun> {
  assertPeriod(period);
  const supabase = getSupabaseAdmin();
  const nowIso = new Date().toISOString();
  const lockUpdate = await supabase
    .from("monthly_sales_period_lock")
    .upsert({ period, locked: false, reopened_by: actorId, reopened_at: nowIso }, { onConflict: "period" });
  if (lockUpdate.error) throw lockUpdate.error;

  const runUpdate = await supabase
    .from("monthly_sales_run")
    .update({ status: "reopened", locked_by: null, locked_at: null, updated_at: nowIso })
    .eq("period", period);
  if (runUpdate.error) throw runUpdate.error;

  await writeAuditLog({
    actorLoginId: actorId,
    entityId: period,
    entityType: "sales_import_batch",
    oldValues: { period, source: "monthly_sales_lock" },
    summary: `Monthly Sales period ${period} re-opened.`,
  });
  return loadRun(period);
}
