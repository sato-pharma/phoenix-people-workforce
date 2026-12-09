// IS A DEDUCTION DISPUTE STILL WAITING ON HR? — the one rule behind the Disputes tab's "Waiting for
// reply" and the Deduction Disputes sidebar badge. Pure and browser-safe: the tab asks it in the
// browser, the badge asks it on the server, and neither keeps a copy of its own.
//
// A dispute is answered by a WORD or by a DECISION (owner, 2026-12-09: "I responded and is still
// appearing the dispute"). Until that day both readers looked at the conversation alone — "the
// newest line came from the employee's side" — and accept, reduce and reject write no line there, so a
// dispute he had rejected stayed under "Waiting for reply", and on the badge, for ever. Measured on
// production that night: the tab listed two disputes, called both waiting, and both had been rejected
// (one 17 days earlier).
//
// A line the employee writes AFTER the decision is a new word nobody has answered, so the dispute
// waits again. `settledAt` comes from `settledAtByEvents` (src/lib/dispute-center/state.ts), which is
// null while the case is reopened or a reopen request is waiting — those wait as well.

function time(iso: string | null | undefined): number {
  return Date.parse(String(iso ?? ""));
}

export function deductionDisputeAwaitsHr(input: {
  /** Did the newest line of the conversation come from the employee's side? */
  newestLineFromEmployee: boolean;
  /** When that newest line was written. */
  newestLineAt: string | null | undefined;
  /** When the reviewer last settled the case, if that still stands (`settledAtByEvents`). */
  settledAt: string | null | undefined;
}): boolean {
  if (!input.newestLineFromEmployee) return false;
  const settled = time(input.settledAt);
  if (!Number.isFinite(settled)) return true;
  const line = time(input.newestLineAt);
  // A line with no readable time is never hidden behind a decision: it reads as waiting.
  if (!Number.isFinite(line)) return true;
  return line > settled;
}
