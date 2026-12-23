// The one verdict scripts/after-merge.mjs ends with, from its two steps' exit codes. Apart so a test can
// import it without running a merge check. Account: docs/repeat-audit-2026-12-19.md, "The next five".
//
//   0   shipped, main's CI green, no new error after the window
//   6   shipped and no new error, but main's own CI is red (verify-shipped's 6)
//   1x  NOT shipped: x is verify-shipped's code (12 queued, 13 not live, 14 not merged, 15 cannot tell),
//       and the error check did not run
//   2x  shipped, but the error check said x (21 new errors, 22 too early, 23 not live, 24 not merged,
//       25 cannot tell) — never a pass

/** verify-shipped's codes that mean the merge is serving. */
export const SHIPPED = new Set([0, 6]);

export function afterMergeVerdict(shipped, errors) {
  if (!SHIPPED.has(shipped)) {
    return { code: 10 + (shipped || 5), text: `NOT SHIPPED (verify-shipped exit ${shipped}); the error check did not run` };
  }
  if (errors === undefined || errors === null) return { code: 25, text: "SHIPPED, but the error check did not run, so this is NOT a pass" };
  if (errors !== 0) return { code: 20 + errors, text: `SHIPPED, but the error check exited ${errors}${errors === 1 ? " (NEW ERRORS)" : ""}, so this is NOT a pass` };
  return shipped === 6
    ? { code: 6, text: "SHIPPED and no new error, but main's own CI is RED" }
    : { code: 0, text: "SHIPPED, main green, no new error" };
}
