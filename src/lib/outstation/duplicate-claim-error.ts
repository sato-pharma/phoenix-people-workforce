/**
 * A claim refused because it repeats one the same employee already has — the same trip on the same day
 * (duplicate-trip-guard.ts) or the same ticket, parking cost or receipt (duplicate-ticket-guard.ts).
 *
 * WHY A CLASS (10 Dec 2026). Both guards threw a plain Error, so the submit route's status mapping found
 * none of its words in the sentence and answered 500 — a rule doing its job read as a server crash on the
 * System Audit board (8 Dec, 19:15 and 19:16: "This trip is already claimed on OUTSTATION-460"). It is a
 * conflict with an existing claim, so the route answers 409 and the employee still reads the same words.
 */
export class OutstationDuplicateClaimError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OutstationDuplicateClaimError";
  }
}
