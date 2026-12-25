import { invalidateSalesDashboardCache } from "@/lib/dashboard/invalidation";
import { logWarning } from "@/lib/observability/log";
import { refreshBatchRollups } from "@/lib/sales/normalizer/customer-map";
import { getSupabaseAdmin } from "@/lib/supabase/server";

// A brick move (sos_relocate_brick) moves the sales rows of unlocked months inside the database, and record each file they re-stamped in
// source_of_sales_brick_move_files. The totals those files feed are rebuilt here, one file per claim:
// rebuilding them all is too slow for the request that made the move.

// How many entries still wait. A file has one entry for every brick that touched it.
export async function countBrickMoveFilesPending(): Promise<number> {
  const { count, error } = await getSupabaseAdmin()
    .from("source_of_sales_brick_move_files")
    .select("batch_id", { count: "exact", head: true })
    .is("refreshed_at", null);
  if (error) throw error;
  return count ?? 0;
}

export type BrickMoveRefreshResult = {
  /** Files whose totals this call rebuilt. */
  refreshed: number;
  /** Entries still waiting, including any that failed here: a file has one for every brick that touched it. */
  remaining: number;
  /** Why a file could not be rebuilt, in words fit for the screen (the log keeps the database's). */
  failure: string | null;
  /**
   * The batches whose totals this call rebuilt, de-duplicated. The screen ignores them; the cron
   * clock settles their periods' split net afterwards — see brick-move-net-settle.ts.
   */
  rebuiltBatchIds: string[];
};

type FileClaim = { oldBrickId: string; batchId: string; movedAt: string };

function parseClaim(data: unknown): FileClaim | null {
  if (!data || typeof data !== "object") return null;
  const row = data as Record<string, unknown>;
  const oldBrickId = String(row.oldBrickId ?? "").trim();
  const batchId = String(row.batchId ?? "").trim();
  const movedAt = String(row.movedAt ?? "").trim();
  return oldBrickId && batchId && movedAt ? { batchId, movedAt, oldBrickId } : null;
}

// How long a claim keeps an entry from everyone else: sos_claim_brick_move_file's own five minutes.
const CLAIM_MS = 5 * 60_000;

// The other entries waiting on the same file. The totals are rebuilt from ALL of the file's rows, so one
// rebuild answers for every brick that touched it: on 25 Dec 2026 the queue held 208 entries for 34 files
// and each was rebuilt again, about 25 seconds a time. Read BEFORE the rebuild, so every entry listed is a
// move the rebuild sees; one re-stamped meanwhile keeps waiting, because the finish compares its stamp.
// An entry somebody holds is left alone: a live import sets its claim ahead of now (import-tail-repair.ts).
async function otherEntriesOfFile(supabase: ReturnType<typeof getSupabaseAdmin>, claim: FileClaim): Promise<FileClaim[]> {
  const { data, error } = await supabase
    .from("source_of_sales_brick_move_files")
    .select("old_brick_id,moved_at,refresh_started_at")
    .eq("batch_id", claim.batchId)
    .is("refreshed_at", null)
    .neq("old_brick_id", claim.oldBrickId);
  if (error) {
    logWarning("Could not list the other moves waiting on a sales file; it will be rebuilt once for each.", {
      context: { batchId: claim.batchId },
      error,
    });
    return [];
  }
  const claimable = Date.now() - CLAIM_MS;
  return (data ?? [])
    .filter((row) => !row.refresh_started_at || new Date(String(row.refresh_started_at)).getTime() < claimable)
    .map((row) => ({ batchId: claim.batchId, movedAt: String(row.moved_at), oldBrickId: String(row.old_brick_id) }));
}

// Rebuilds moved files' totals until `budgetMs` has passed or none is left. Each file is claimed first
// (a five-minute claim, so two open tabs never rebuild one file at once) and counts as rebuilt only
// when every total rebuilt and no later move re-stamped the file meanwhile. A file that fails keeps its
// claim, so the files behind it still get their turn, and it is tried again once the claim runs out.
// Each file is rebuilt once however many bricks touched it (otherEntriesOfFile).
//
// `onFileRebuilt` fires the moment a file's totals COMMIT, before the next one is claimed. The screen
// does not need it; the cron clock does — a four-minute budget is long enough for a routine deploy to
// replace the container mid-drain, and liveness reported at the END of the run would then be lost for a
// run that was doing its job. See app/api/cron/brick-move-drain/route.ts.
export async function refreshMovedBrickFiles(options: {
  budgetMs: number;
  onFileRebuilt?: () => Promise<void> | void;
}): Promise<BrickMoveRefreshResult> {
  const supabase = getSupabaseAdmin();
  const deadline = Date.now() + Math.max(0, options.budgetMs);
  const rebuiltBatchIds = new Set<string>();
  let refreshed = 0;
  let failure: string | null = null;

  while (Date.now() < deadline) {
    const claimed = await supabase.rpc("sos_claim_brick_move_file", { p_old_brick: null });
    if (claimed.error) {
      failure = "The next moved file could not be picked up.";
      logWarning("Could not claim a moved brick's sales file to rebuild.", { error: claimed.error });
      break;
    }
    const claim = parseClaim(claimed.data);
    if (!claim) break;

    const others = await otherEntriesOfFile(supabase, claim);
    try {
      await refreshBatchRollups(supabase, claim.batchId, (step, message) => new Error(`${step}: ${message}`));
    } catch (error) {
      failure = "A moved file's totals could not be rebuilt.";
      logWarning("A moved brick's sales file could not have its totals rebuilt; it is retried once its claim runs out.", {
        context: { batchId: claim.batchId, oldBrickId: claim.oldBrickId },
        error,
      });
      continue;
    }

    const finished = await supabase.rpc("sos_finish_brick_move_file", {
      p_batch_id: claim.batchId,
      p_moved_at: claim.movedAt,
      p_old_brick: claim.oldBrickId,
      p_refreshed: true,
    });
    if (finished.error) {
      failure = "A rebuilt file could not be marked as done.";
      logWarning("Could not mark a moved brick's sales file as rebuilt.", {
        context: { batchId: claim.batchId, oldBrickId: claim.oldBrickId },
        error: finished.error,
      });
      break;
    }
    refreshed += 1;
    rebuiltBatchIds.add(claim.batchId);
    for (const other of others) {
      const alsoFinished = await supabase.rpc("sos_finish_brick_move_file", {
        p_batch_id: other.batchId,
        p_moved_at: other.movedAt,
        p_old_brick: other.oldBrickId,
        p_refreshed: true,
      });
      // It only stays in the queue, so the file is rebuilt once more. The rebuild that landed stands.
      if (alsoFinished.error) {
        logWarning("A rebuilt sales file could not be marked done for another brick that touched it.", {
          context: { batchId: other.batchId, oldBrickId: other.oldBrickId },
          error: alsoFinished.error,
        });
      }
    }
    // Wrapped: a broken reporter must never turn a rebuild that has landed into a failed drain.
    try {
      await options.onFileRebuilt?.();
    } catch (error) {
      logWarning("A moved brick's sales file was rebuilt but the run could not be reported.", { error });
    }
  }

  if (refreshed > 0) invalidateSalesDashboardCache(`brick move: ${refreshed} sales file(s) rebuilt`);
  return {
    failure,
    rebuiltBatchIds: [...rebuiltBatchIds],
    refreshed,
    remaining: await countBrickMoveFilesPending(),
  };
}
