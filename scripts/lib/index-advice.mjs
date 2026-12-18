// The judgement scripts/index-advice.mjs prints by, kept apart so a test can call it without the script's
// production read running on import.

/** A suggestion worth a person's time cuts the planned cost by at least this share. */
export const WORTHWHILE_DROP = 0.2;

/** The share of the planned cost an index suggestion removes, 0 when the costs are missing or nonsense. */
export function costDrop(row) {
  const before = Number(row.total_cost_before);
  const after = Number(row.total_cost_after);
  if (!Number.isFinite(before) || !Number.isFinite(after) || before <= 0) return 0;
  return Math.max(0, (before - after) / before);
}

/** Splits one capture's rows into the suggestions worth building, the minor ones and the reads that errored. */
export function sortAdvice(rows) {
  const withAdvice = rows.filter((r) => (r.index_statements ?? []).length > 0);
  const byDrop = (a, b) => costDrop(b) - costDrop(a);
  return {
    withAdvice,
    worthwhile: withAdvice.filter((r) => costDrop(r) >= WORTHWHILE_DROP).sort(byDrop),
    minor: withAdvice.filter((r) => costDrop(r) < WORTHWHILE_DROP).sort(byDrop),
    errored: rows.filter((r) => (r.errors ?? []).length > 0),
  };
}
