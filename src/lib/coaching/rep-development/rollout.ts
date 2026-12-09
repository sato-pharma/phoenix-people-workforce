// MANAGERS FIRST, MEDICAL REPS LATER (owner, 9 Dec 2026). He was asked who sees Rep Development when
// it goes live and chose "Managers first, reps later": the District Managers and the chain above
// them, the Training Manager, the SFE Manager, the CEO and the Super Admin open and fill it; a
// Medical Rep has no row, no page and no API until the owner says to open it.
//
// This ONE constant is that switch. The permission matrix (src/lib/auth/permissions.ts), the page
// and service gate (access.ts) and the portal row (src/lib/employee-portal/navigation.ts) all read
// it, so they can never disagree. Opening Rep Development to the reps is setting it to `true` on
// the owner's own word — nothing else changes, because the rep's side is already built and pinned.
//
// It imports NOTHING, on purpose: permissions.ts reads it, and access.ts imports permissions.ts.
// Pinned by tests/rep-development-access.test.ts.

export const REP_DEVELOPMENT_OPEN_TO_REPS: boolean = false;

/** What a District Manager is told while the reps cannot open what is shared with them. */
export const repDevelopmentClosedToRepsNotice =
  "Medical Representatives cannot open Rep Development yet. What you share or hand in here reaches them once it is opened to them.";

/** What the portal page says to someone it does not open for. */
export const repDevelopmentUnavailableMessage = REP_DEVELOPMENT_OPEN_TO_REPS
  ? "These forms are for Medical Representatives, their managers and the Training Manager."
  : "These forms are for the managers of Medical Representatives and the Training Manager.";
