// ─────────────────────────────────────────────────────────────────────────────────────────────────
// A SHARED PLACE'S DAILY CAP — the light half of shared-place-rules.ts.
//
// The plan board reaches this through plan-rules.ts on every open, and a plan screen has no use for
// the rest of that file: capturing a venue, seating a customer, its readings and its timetable pull in
// the entry rules and the geometry behind them. So the three kinds, the cap's own sentences and the
// count live here, alone, and shared-place-rules.ts re-exports every one of them — an old import path
// still works and nothing is said twice. Pinned by tests/phoenix-crm-plan-light-open.test.ts.
// ─────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Scope is every shared venue, not the polyclinic alone (his third answer, 2026-10-09) — but THREE
 * kinds, not four: he read the chooser on the rep's own screen the same day and said "remove medical
 * tower option". A tower is captured as whichever of these three the sign on it says.
 */
export const SHARED_PLACE_KINDS = [
  { key: "polyclinic", label: "Polyclinic", one: "One polyclinic" },
  { key: "medical_centre", label: "Medical centre", one: "One medical centre" },
  { key: "hospital_outpatient", label: "Hospital outpatient", one: "One hospital outpatient clinic" },
] as const;

export type SharedPlaceKind = (typeof SHARED_PLACE_KINDS)[number]["key"];

/** The screen's own words for the whole idea. The rep never reads "shared place". */
export const SHARED_PLACE_TITLE = "Polyclinic or centre";

/** "One medical centre" — the subject of the cap sentences below. */
function oneOfThese(kind: SharedPlaceKind): string {
  return SHARED_PLACE_KINDS.find((entry) => entry.key === kind)?.one ?? "One shared place";
}

/**
 * One day of one venue, over the cap. `dayLabel` is passed in — `planDayLabel`'s own words — so this
 * module never imports the plan rules that call it.
 *
 * Golden rule #1: it names the venue, the count and the cap, and nothing about any check on him.
 */
function sharedPlaceCapRefusal(input: {
  name: string;
  kind: SharedPlaceKind;
  dayLabel: string;
  placed: number;
  cap: number;
}): string {
  return `${input.name} has ${input.placed} visits on ${input.dayLabel}. ${oneOfThese(input.kind)} holds ${input.cap} visits a day at most.`;
}

/** The same sentence on the send, where the fix is a different one: take one off and save first. */
function sharedPlaceSendCapRefusal(input: {
  name: string;
  kind: SharedPlaceKind;
  dayLabel: string;
  placed: number;
  cap: number;
}): string {
  return `${sharedPlaceCapRefusal(input)} Take one off that day, save, then send.`;
}

/**
 * A plan day's visits per venue: `day → sharedPlaceId → count`.
 *
 * It counts the ITEMS of the plan, whatever customer each one is for, because the cap is the venue's.
 * An item whose place is not seated in one contributes nothing — a customer with his own clinic is
 * never part of a venue's day.
 */
export function countSharedPlaceDays(
  items: ReadonlyArray<{ planDate: string; sharedPlaceId: string | null }>,
): Map<string, Map<string, number>> {
  const perDay = new Map<string, Map<string, number>>();
  for (const item of items) {
    if (!item.sharedPlaceId) continue;
    const venues = perDay.get(item.planDate) ?? new Map<string, number>();
    venues.set(item.sharedPlaceId, (venues.get(item.sharedPlaceId) ?? 0) + 1);
    perDay.set(item.planDate, venues);
  }
  return perDay;
}

/** What a caller needs to name the venue in the refusal. */
export type SharedPlaceNamed = { sharedPlaceId: string; name: string; kind: SharedPlaceKind };

/**
 * The first day, in date order, where one venue is over the cap — or null.
 *
 * Days are answered sorted, never in Map order, so the earliest offending day is the one named: Map
 * order depends on which rows a read happened to return first, which would make the refusal wobble
 * between two saves of the same plan.
 */
export function sharedPlanCapRefusal(input: {
  items: ReadonlyArray<{ planDate: string; sharedPlaceId: string | null }>;
  venues: ReadonlyMap<string, SharedPlaceNamed>;
  cap: number;
  dayLabel: (isoDay: string) => string;
  onlyDays?: ReadonlyArray<string> | null;
  /** The send's own closing sentence. The save's refusal ends at the cap. */
  forSend?: boolean;
  /**
   * The venues the owner lifted outright for this seat (owner, 2026-10-31 — named hospitals: any count on
   * the plan, planned or not), from `phoenix_crm_venue_cap_lifted`, the door's own rule. Nothing planned
   * there is counted, so the venue is never full.
   */
  liftedVenues?: ReadonlySet<string>;
  /**
   * A venue's own raised daily number (owner, 2026-11-02: "instead of making the cap 3, make it 5, make it 7"),
   * `sharedPlaceId → number`, from `daily_cap`. It can only widen: the door holds the greater of the two, so
   * this does too, and a venue left out of the map holds `cap`.
   */
  venueCaps?: ReadonlyMap<string, number>;
}): string | null {
  const nameable = input.onlyDays ? new Set(input.onlyDays) : null;
  const lifted = input.liftedVenues;
  const perDay = countSharedPlaceDays(
    lifted && lifted.size > 0 ? input.items.filter((item) => !item.sharedPlaceId || !lifted.has(item.sharedPlaceId)) : input.items,
  );
  for (const day of [...perDay.keys()].sort()) {
    if (nameable && !nameable.has(day)) continue;
    const venues = perDay.get(day);
    if (!venues) continue;
    for (const sharedPlaceId of [...venues.keys()].sort()) {
      const placed = venues.get(sharedPlaceId) ?? 0;
      const capHere = Math.max(input.cap, input.venueCaps?.get(sharedPlaceId) ?? 0);
      if (placed <= capHere) continue;
      const venue = input.venues.get(sharedPlaceId);
      const said = {
        name: venue?.name ?? SHARED_PLACE_TITLE,
        kind: venue?.kind ?? "polyclinic",
        dayLabel: input.dayLabel(day),
        placed,
        cap: capHere,
      };
      return input.forSend ? sharedPlaceSendCapRefusal(said) : sharedPlaceCapRefusal(said);
    }
  }
  return null;
}
