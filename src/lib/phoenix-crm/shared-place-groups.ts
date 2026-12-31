/**
 * Phoenix CRM — Place checks, a polyclinic and the customers seated in it, as ONE group (owner,
 * 2026-10-17: "in place checks separate the polyclinics/hospitals checks than normal clinic steps and
 * make sure every polyclinic is grouped with the customers in it, showing the polyclinic's own photo
 * validation and the timetable, and make the option for the admin to reject a customer who is not in
 * the timetable").
 *
 * Pure and screen-free, like `validation-review-filters.ts`, so the board stays a thin shell and the
 * rules here are pinned by a test. A seated customer is an ordinary place row with a `shared_place_id`;
 * the board's four sets (waiting, decided, in use, sent back) already carry him, each under its own
 * section among the single clinics. This file lifts him out of those sets, files him under his
 * building, and answers which of the two tabs every row belongs to.
 *
 * 🔴 A ROW IS TAKEN OUT OF THE CLINICS VIEW ONLY WHEN ITS BUILDING IS ON THE BOARD. The venue read keeps
 * a rejected building for 90 days; a customer whose building has aged out of it, or whose place row
 * names a building that was never read, stays among the clinics where he can still be found. Hiding him
 * because "he is seated" would make him unreachable from either tab.
 */

import {
  EMPTY_VALIDATION_REVIEW_FILTERS,
  decidedByMatches,
  matchesSharedPlaceFilters,
  matchesValidationReviewFilters,
  sharedPlacePassesOutcome,
  withinValidationReviewPeriod,
  type ValidationReviewFilterable,
  type ValidationReviewFilters,
  type ValidationReviewOutcome,
} from "@/lib/phoenix-crm/validation-review-filters";
import type { EarlierDecision } from "@/lib/phoenix-crm/earlier-decision";
import { compareNamesInArabicOrder } from "@/lib/phoenix-crm/name-order";
import type { ScheduleHeldBecause, ScheduleLegibility, ScheduleProblem } from "@/lib/phoenix-crm/schedule-rules";
import type { OtherTimetablePhoto } from "@/lib/phoenix-crm/timetable-other-photos";
import type { ReopenedCustomerRow, SharedPlaceBoardRow, ValidatedPlaceRow, ValidationReviewRow } from "@/lib/phoenix-crm/view-types";
import { compareOldestFirst } from "@/lib/phoenix-crm/waiting-rules";

/**
 * Where a seated customer stands:
 * - `waiting`   — the system held him (the timetable does not name him, or names nobody) and a decision is open;
 * - `in_use`    — his place is active, whether he was approved or the system never questioned him;
 * - `rejected`  — he was refused and the refusal can still be taken back;
 * - `sent_back` — his building was refused, so he is waiting to be captured again.
 */
type SeatedState = "waiting" | "in_use" | "rejected" | "sent_back";

/** What the system read beside this customer's name on the building's timetable. */
export type SeatedTimetable = {
  verdict: "match" | "other_name" | "no_schedule" | "unjudged";
  scheduleText: string | null;
  hoursRead: string | null;
  /** The recommendation's evidence (`place-check-advice.ts`): why, how legible, what was wrong. */
  reason?: string | null;
  legibility?: ScheduleLegibility | null;
  problem?: ScheduleProblem | null;
  /** Set when the scanner held the seating after its tries. */
  heldBecause?: ScheduleHeldBecause | null;
  /** The photo was uploaded on the last try, not taken live. */
  uploaded?: boolean;
  /** Another photo of the same building's timetable that names him: a WAITING customer's alone. */
  otherPhoto?: OtherTimetablePhoto | null;
};

export type SeatedCustomer = ValidationReviewFilterable & {
  /** Unique within the board: the place when there is one, the customer for a sent-back row. */
  key: string;
  /** The customer himself — what Edit name renames (owner, 30 Nov 2026). Null only on an older row that never carried it. */
  customerId?: string | null;
  sharedPlaceId: string;
  state: SeatedState;
  isTest: boolean;
  /** The row's own date: what the sort reads, and the period filter until he is decided. */
  at: string;
  atText: string;
  /** When he was decided. The period filter reads him by this day, as History does (code review, 23 Dec 2026). */
  decidedAt?: string | null;
  /** A WAITING customer only: how long his seating has waited for a decision. */
  waitingText?: string | null;
  waitingLong?: boolean;
  placeId: string | null;
  /** The review row a decision is made on, when there is one. Null is "nobody has ever looked at him". */
  reviewId: string | null;
  reviewStatus: "pending" | "approved" | "rejected" | null;
  /** Whether ANY review row exists for his place. False is "never looked at" — the Never looked at outcome. */
  reviewed: boolean;
  /** An approval that can still be taken back: rejecting it again has a place to retire. */
  refusable: boolean;
  /** A rejection that can still be taken back. */
  restorable: boolean;
  /** A rejection the database will not take back: he was captured again at this door since (`door-captured-again.ts`). */
  capturedAgain?: boolean;
  /** A WAITING customer only: his latest decision before this capture (`earlier-decision.ts`). */
  earlierDecision?: EarlierDecision | null;
  /** 🔴 The Super Admin approved this seat, so nobody else may reject it (owner, 2026-11-16). */
  lockedBySuperAdmin?: boolean;
  /** 🔴 Approved, still under To validate until his building is approved (`ValidatedPlaceRow.waitsForBuilding`). */
  waitsForBuilding?: boolean;
  /** Visits measured against his place, and the places he would keep — only a validated row knows them. */
  visits: number | null;
  otherPlaces: number | null;
  timetable: SeatedTimetable | null;
  /** His own copy of the timetable photo. The building holds one for everybody, so it is usually the same path. */
  photoPath: string | null;
  /** What was wrong with the photo, as chosen — for a rejected or sent-back customer. */
  reasonLabel: string | null;
  decidedByName: string | null;
  decidedAtText: string | null;
  decisionNote: string | null;
  /** Whole hours since he went back to To validate, for a sent-back customer. */
  waitingHours: number | null;
};

export type VenueGroup = {
  venue: SharedPlaceBoardRow;
  /** The customers that pass the filters: the waiting ones first, oldest wait first, then the rest by name. */
  customers: SeatedCustomer[];
  /** Every customer filed under this building, before the filters — the header says "3 of 7" when they differ. */
  total: number;
};

function timetableOfReview(row: ValidationReviewRow): SeatedTimetable | null {
  const evidence = {
    reason: row.evidence.checkReason,
    legibility: row.evidence.legibility,
    problem: row.evidence.problem,
    heldBecause: row.evidence.heldBecause,
    ...(row.evidence.uploaded ? { uploaded: true } : {}),
    ...(row.evidence.otherPhoto ? { otherPhoto: row.evidence.otherPhoto } : {}),
  };
  if (row.reason === "schedule_other_name") return { verdict: "other_name", scheduleText: row.signText, hoursRead: row.hoursRead, ...evidence };
  if (row.reason === "schedule_missing") return { verdict: "no_schedule", scheduleText: row.signText, hoursRead: row.hoursRead, ...evidence };
  // A scanner hold after three unreadable photographs carries no text at all, and is still a timetable verdict.
  return row.photoKind === "schedule" && (row.signText || row.evidence.heldBecause)
    ? { verdict: "unjudged", scheduleText: row.signText, hoursRead: row.hoursRead, ...evidence }
    : null;
}

function filterableOf(row: ValidationReviewFilterable): ValidationReviewFilterable {
  return {
    repName: row.repName,
    line: row.line,
    region: row.region,
    listType: row.listType,
    customerName: row.customerName,
    territory: row.territory,
    speciality: row.speciality,
    placeLabel: row.placeLabel,
    address: row.address,
    brickName: row.brickName,
    areaName: row.areaName,
  };
}

function fromReview(row: ValidationReviewRow, sharedPlaceId: string, state: SeatedState): SeatedCustomer {
  return {
    ...filterableOf(row),
    key: row.placeId,
    customerId: row.customerId ?? null,
    sharedPlaceId,
    state,
    isTest: row.isTest,
    at: row.createdAt,
    atText: row.createdAtText,
    decidedAt: row.decidedAt,
    waitingText: state === "waiting" ? (row.waitingText ?? null) : null,
    waitingLong: state === "waiting" && row.waitingLong === true,
    placeId: row.placeId,
    reviewId: row.reviewId,
    reviewStatus: row.status,
    reviewed: true,
    refusable: row.refusable,
    restorable: row.restorable,
    capturedAgain: row.capturedAgain === true,
    earlierDecision: state === "waiting" ? (row.earlierDecision ?? null) : null,
    lockedBySuperAdmin: row.lockedBySuperAdmin === true,
    visits: null,
    otherPlaces: null,
    timetable: timetableOfReview(row),
    photoPath: row.photoPath,
    reasonLabel: row.refusalLabel,
    decidedByName: row.decidedByName,
    decidedAtText: row.decidedAtText,
    decisionNote: row.decisionNote,
    waitingHours: null,
  };
}

function fromValidated(row: ValidatedPlaceRow, sharedPlaceId: string): SeatedCustomer {
  return {
    ...filterableOf(row),
    key: row.placeId,
    customerId: row.customerId,
    sharedPlaceId,
    state: "in_use",
    isTest: row.isTest,
    at: row.validatedAt,
    atText: row.validatedAtText,
    placeId: row.placeId,
    reviewId: null,
    reviewStatus: null,
    reviewed: row.reviewed,
    refusable: false,
    restorable: false,
    lockedBySuperAdmin: row.lockedBySuperAdmin === true,
    waitsForBuilding: row.waitsForBuilding === true,
    visits: row.visits,
    otherPlaces: row.otherPlaces,
    timetable: row.schedule,
    photoPath: row.photoPath,
    reasonLabel: null,
    decidedByName: row.decidedByName,
    decidedAtText: row.decidedAtText,
    decisionNote: null,
    waitingHours: null,
  };
}

function fromReopened(row: ReopenedCustomerRow, sharedPlaceId: string): SeatedCustomer {
  return {
    repName: row.repName,
    line: row.line,
    region: row.region,
    listType: row.listType,
    customerName: row.customerName,
    territory: row.territory,
    speciality: null,
    placeLabel: null,
    address: null,
    brickName: null,
    areaName: null,
    key: `customer-${row.customerId}`,
    customerId: row.customerId,
    sharedPlaceId,
    state: "sent_back",
    isTest: row.isTest,
    at: row.reopenedAt,
    atText: row.reopenedAtText,
    placeId: null,
    reviewId: null,
    reviewStatus: null,
    reviewed: true,
    refusable: false,
    restorable: false,
    visits: null,
    otherPlaces: null,
    timetable: null,
    photoPath: null,
    reasonLabel: row.reasonLabel,
    decidedByName: row.refusedByName,
    decidedAtText: row.refusedAtText,
    decisionNote: null,
    waitingHours: row.waitingHours,
  };
}

const STATE_ORDER: Record<SeatedState, number> = { waiting: 0, in_use: 1, rejected: 2, sent_back: 3 };

/**
 * 🔴 THE CUSTOMERS WAITING INSIDE ONE BUILDING ARE LISTED OLDEST FIRST TOO (owner, 14 Nov 2026: "order
 * them by wait"). Live that day one held building listed its seven waiting customers by name, their
 * waits reading 5, 3, 5, 3, 5, 5, 3 days. A waiting customer's `at` is the instant his review was
 * opened, the same instant his "Waiting N days" is counted from. Everybody else keeps his name order,
 * which is the same on the server and on every phone (`name-order.ts`; a bare `localeCompare` is not).
 */
function byStateThenWaitThenName(left: SeatedCustomer, right: SeatedCustomer): number {
  const state = STATE_ORDER[left.state] - STATE_ORDER[right.state];
  if (state !== 0) return state;
  if (left.state === "waiting") return compareOldestFirst({ at: left.at, id: left.key }, { at: right.at, id: right.key });
  return compareNamesInArabicOrder(left.customerName, right.customerName);
}

/**
 * Every customer seated in a building on the board, filed under it. `venueIds` is the set of buildings
 * the board holds — a row naming any other building is not returned here and stays among the clinics.
 *
 * An in-use place and the approved review written for it are ONE customer, joined by the place: the
 * review carries the id a decision is made on, the place carries the visits and the timetable read.
 */
export function seatedCustomersByVenue(input: {
  pending: ReadonlyArray<ValidationReviewRow>;
  decided: ReadonlyArray<ValidationReviewRow>;
  validated: ReadonlyArray<ValidatedPlaceRow>;
  reopened: ReadonlyArray<ReopenedCustomerRow>;
  venueIds: ReadonlySet<string>;
}): Map<string, SeatedCustomer[]> {
  const byVenue = new Map<string, SeatedCustomer[]>();
  const file = (customer: SeatedCustomer) => {
    const list = byVenue.get(customer.sharedPlaceId);
    if (list) list.push(customer);
    else byVenue.set(customer.sharedPlaceId, [customer]);
  };
  const known = (id: string | null): id is string => id !== null && input.venueIds.has(id);

  const approved = new Map<string, ValidationReviewRow>();
  for (const row of input.decided) {
    if (known(row.sharedPlaceId) && row.status === "approved") approved.set(row.placeId, row);
  }

  const placed = new Set<string>();
  for (const row of input.validated) {
    if (!known(row.sharedPlaceId)) continue;
    const customer = fromValidated(row, row.sharedPlaceId);
    const review = approved.get(row.placeId);
    if (review) {
      customer.reviewId = review.reviewId;
      customer.reviewStatus = "approved";
      customer.reviewed = true;
      customer.refusable = review.refusable;
      customer.lockedBySuperAdmin = customer.lockedBySuperAdmin === true || review.lockedBySuperAdmin === true;
      customer.decidedByName = review.decidedByName;
      customer.decidedAtText = review.decidedAtText;
      customer.decidedAt = review.decidedAt;
      customer.decisionNote = review.decisionNote;
      customer.timetable ??= timetableOfReview(review);
    }
    placed.add(row.placeId);
    file(customer);
  }
  // An approval the validated read did not return (it stopped at its ceiling) is still a customer who can
  // be rejected after all, so it is filed from the review alone rather than lost.
  for (const [placeId, review] of approved) {
    if (placed.has(placeId) || !review.refusable || !known(review.sharedPlaceId)) continue;
    file(fromReview(review, review.sharedPlaceId, "in_use"));
  }
  for (const row of input.pending) {
    if (known(row.sharedPlaceId)) file(fromReview(row, row.sharedPlaceId, "waiting"));
  }
  for (const row of input.decided) {
    if (row.status === "rejected" && known(row.sharedPlaceId)) file(fromReview(row, row.sharedPlaceId, "rejected"));
  }
  for (const row of input.reopened) {
    if (known(row.sharedPlaceId)) file(fromReopened(row, row.sharedPlaceId));
  }
  for (const list of byVenue.values()) list.sort(byStateThenWaitThenName);
  return byVenue;
}

/**
 * The rows that belong among the single clinics: everything NOT seated in a building the board holds.
 * Generic over the four row types, each of which carries `sharedPlaceId`.
 */
export function withoutSeated<Row extends { sharedPlaceId: string | null }>(rows: ReadonlyArray<Row>, venueIds: ReadonlySet<string>): Row[] {
  return rows.filter((row) => row.sharedPlaceId === null || !venueIds.has(row.sharedPlaceId));
}

/**
 * The buildings whose card the Polyclinics tab draws before anything is ticked: every one but a rejected
 * (retired) building, which waits behind its own switch. History and "Waiting to be captured again" leave
 * out only the customers seated in THESE, so a customer whose building was rejected is listed there too —
 * or he could be reached only by ticking that switch (owner, 23 Nov 2026: محمد سعيد الإيمان, the one doctor
 * of a rejected building, was on no list he looked at). His building's card still files him as well.
 */
export function buildingsDrawnByDefault(venues: ReadonlyArray<{ sharedPlaceId: string; status: string }>): Set<string> {
  return new Set(venues.filter((venue) => venue.status !== "retired").map((venue) => venue.sharedPlaceId));
}

/**
 * The one-by-one review's History: the decided rows and the rejected buildings. A row seated in one of those
 * buildings is its slide already, so it is not a second slide of its own.
 */
export function historyDeckSources<Row extends { sharedPlaceId: string | null }, Group extends { venue: { sharedPlaceId: string; status: string } }>(
  decided: ReadonlyArray<Row>,
  venueGroups: ReadonlyArray<Group>,
): { reviews: Row[]; venues: Group[] } {
  const venues = venueGroups.filter((group) => group.venue.status === "retired");
  return { reviews: withoutSeated(decided, new Set(venues.map((group) => group.venue.sharedPlaceId))), venues };
}

/** Whether a seated customer passes the outcome selector — the same words the single clinics answer to. */
export function seatedPassesOutcome(customer: SeatedCustomer, venueHeld: boolean, outcome: ValidationReviewOutcome): boolean {
  if (outcome === "all") return true;
  // A held building keeps everybody seated in it waiting for the building: nobody behind it counts anywhere yet.
  if (venueHeld && customer.state === "in_use") return outcome === "pending";
  if (outcome === "pending") return customer.state === "waiting";
  if (outcome === "approved") return customer.state === "in_use" && customer.reviewStatus === "approved";
  if (outcome === "rejected") return customer.state === "rejected" || customer.state === "sent_back";
  if (outcome === "validated") return customer.state === "in_use";
  return customer.state === "in_use" && !customer.reviewed;
}

function venueTextHit(venue: SharedPlaceBoardRow, text: string): boolean {
  return matchesSharedPlaceFilters(venue, { ...EMPTY_VALIDATION_REVIEW_FILTERS, text });
}

/** A building has something open if it is held itself or any customer behind it is waiting. */
export function venueNeedsDecision(group: Pick<VenueGroup, "venue" | "customers">): boolean {
  return group.venue.status === "held" || group.customers.some((customer) => customer.state === "waiting");
}

/**
 * How many decisions the central Needs you board says wait on Place checks: what the board's own Needs
 * you tab counts with no filter, so the two never disagree (owner, 17 Nov 2026, the audit's wrong counts).
 * It counted review rows alone, so a polyclinic just captured showed 1 on the tab and nothing on Needs
 * you, and a held building with seven doctors behind it showed 7 there and 1 on the tab.
 *
 * A single clinic is one decision. A building on the board is ONE decision however many customers wait
 * behind it, and it counts when it is held itself or anybody behind it waits (`venueNeedsDecision`). A
 * waiting review whose building is not on the board stays among the clinics, as `withoutSeated` keeps it.
 * The oldest stamp is the oldest thing counted, so the row's age is the age of something the tab shows.
 */
export function needsYouDecisionCount(input: {
  waiting: ReadonlyArray<{ id: string; at: string; sharedPlaceId: string | null }>;
  heldVenues: ReadonlyArray<{ id: string; at: string }>;
  venuesOnBoard: ReadonlySet<string>;
}): { count: number; oldestAt: string | null } {
  const units = new Map<string, { at: string; id: string }>();
  const keep = (key: string, at: string, id: string) => {
    const current = units.get(key);
    if (!current || compareOldestFirst({ at, id }, current) < 0) units.set(key, { at, id });
  };
  for (const row of input.waiting) {
    if (row.sharedPlaceId !== null && input.venuesOnBoard.has(row.sharedPlaceId)) keep(`venue:${row.sharedPlaceId}`, row.at, row.id);
    else keep(`review:${row.id}`, row.at, row.id);
  }
  for (const venue of input.heldVenues) {
    if (input.venuesOnBoard.has(venue.id)) keep(`venue:${venue.id}`, venue.at, venue.id);
  }
  const oldest = [...units.values()].sort(compareOldestFirst)[0];
  return { count: units.size, oldestAt: oldest ? oldest.at : null };
}

/**
 * The same count, split the way the two pages split their rows (22 Nov 2026, the deep audit of Place checks).
 * 🔴 WHAT THE SFE MANAGER RECOMMENDED ON IS NOT ON PLACE CHECKS, SO IT IS NOT COUNTED AS IF IT WERE (owner,
 * 19 Nov 2026: "the recommended by him goes separately in a separate page for admin decision"). Needs you
 * read "N place checks wait for your approval" and opened Place checks, where 25 of them were nowhere: the
 * board hands a waiting place and a HELD building the SFE Manager recommended on to the SFE
 * recommendations page (`withoutSfeRecommended`). `yours` is what Place checks still draws, counted as
 * `needsYouDecisionCount` counts it, with the handed-over buildings off the board; `sfeRecommended` is what
 * that page counts — each recommended place and each recommended held building, once.
 */
export function needsYouDecisionCountWithSfe(input: {
  waiting: ReadonlyArray<{ id: string; at: string; placeId: string; sharedPlaceId: string | null }>;
  heldVenues: ReadonlyArray<{ id: string; at: string }>;
  venuesOnBoard: ReadonlySet<string>;
  sfeRecommendedPlaces: ReadonlySet<string>;
  sfeRecommendedVenues: ReadonlySet<string>;
}): { count: number; oldestAt: string | null; sfeRecommended: { count: number; oldestAt: string | null } } {
  const handedOverVenues = input.heldVenues.filter((venue) => input.sfeRecommendedVenues.has(venue.id));
  const handedOverVenueIds = new Set(handedOverVenues.map((venue) => venue.id));
  const handedOverPlaces = input.waiting.filter((row) => input.sfeRecommendedPlaces.has(row.placeId));
  const yours = needsYouDecisionCount({
    waiting: input.waiting.filter((row) => !input.sfeRecommendedPlaces.has(row.placeId)),
    heldVenues: input.heldVenues.filter((venue) => !handedOverVenueIds.has(venue.id)),
    venuesOnBoard: new Set([...input.venuesOnBoard].filter((id) => !handedOverVenueIds.has(id))),
  });
  const handedOver = [...handedOverPlaces, ...handedOverVenues].sort(compareOldestFirst);
  return { ...yours, sfeRecommended: { count: handedOver.length, oldestAt: handedOver[0]?.at ?? null } };
}

/**
 * The buildings the filters leave, each with the customers that pass them.
 *
 * A building is shown when it passes the filters itself, or when any customer behind it does. The text
 * box is read against the building first: a search for the polyclinic's name must show everybody seated
 * in it, not only the customers whose own name happens to contain it. The LIST filter does not reach a
 * building (it is on nobody's list), so when it is set a building is shown only through its customers.
 * The PERIOD reads the day a building or a customer was decided, and the capture day until then.
 */
export function narrowVenueGroups(input: {
  venues: ReadonlyArray<SharedPlaceBoardRow>;
  seated: ReadonlyMap<string, SeatedCustomer[]>;
  filters: ValidationReviewFilters;
  cutoff: number | null;
}): VenueGroup[] {
  const { filters, cutoff } = input;
  const groups: VenueGroup[] = [];
  for (const venue of input.venues) {
    const all = input.seated.get(venue.sharedPlaceId) ?? [];
    const hit = filters.text.trim() === "" || venueTextHit(venue, filters.text);
    const customerFilters = hit ? { ...filters, text: "" } : filters;
    const held = venue.status === "held";
    const customers = all.filter(
      (customer) =>
        seatedPassesOutcome(customer, held, filters.outcome) &&
        decidedByMatches(customer.decidedByName, filters.decider) &&
        matchesValidationReviewFilters(customer, customerFilters) &&
        withinValidationReviewPeriod(customer.decidedAt ?? customer.at, cutoff),
    );
    const itself =
      filters.list === "" &&
      sharedPlacePassesOutcome(venue, filters.outcome) &&
      decidedByMatches(venue.decidedByName, filters.decider) &&
      matchesSharedPlaceFilters(venue, filters) &&
      withinValidationReviewPeriod(venue.decidedAt ?? venue.capturedAt, cutoff);
    if (!itself && customers.length === 0) continue;
    groups.push({ venue, customers, total: all.length });
  }
  return groups.sort((left, right) => {
    const rank = urgencyOf(left) - urgencyOf(right);
    if (rank !== 0) return rank;
    // 🔴 WHAT IS WAITING FOR A DECISION IS LISTED OLDEST FIRST (owner, 14 Nov 2026): the building, or the
    // customer behind it, that has waited longest is the one read first. Everything else keeps newest first.
    if (venueNeedsDecision(left)) return compareOldestFirst(waitingSinceOf(left), waitingSinceOf(right));
    return String(right.venue.capturedAt).localeCompare(String(left.venue.capturedAt));
  });
}

/**
 * When a building's wait began: a held building's own capture, otherwise the oldest customer still
 * waiting behind it. The building's id breaks a tie.
 */
export function waitingSinceOf(group: Pick<VenueGroup, "venue" | "customers">): { at: string; id: string } {
  const id = group.venue.sharedPlaceId;
  if (group.venue.status === "held") return { at: group.venue.capturedAt, id };
  const waiting = group.customers
    .filter((customer) => customer.state === "waiting")
    .map((customer) => ({ at: customer.at, id: customer.key }))
    .sort(compareOldestFirst);
  return { at: waiting[0]?.at ?? group.venue.capturedAt, id };
}

/**
 * A building worth a look even with nothing open (owner, 2026-10-17: "a fucken chaos no timetables"):
 * customers are seated in it and no timetable is on file, or a customer in use is one its timetable was
 * never seen to name. A rejected building has nothing left to look at, and neither has one the
 * administrator declared has no timetable (owner, 2026-10-18): a missing timetable there is his
 * exception, not a fault, so it is not sorted up as one.
 */
export function venueHasProblem(group: Pick<VenueGroup, "venue" | "customers">): boolean {
  if (group.venue.status === "retired") return false;
  if (group.venue.timetableExempt) return false;
  if (group.venue.seated > 0 && !group.venue.schedulePhotoPath) return true;
  return group.customers.some((customer) => customer.state === "in_use" && customer.timetable?.verdict !== "match");
}

/**
 * A building that is itself held comes first, then one with a customer waiting, then one with a
 * problem nobody has decided on, then everything else.
 */
function urgencyOf(group: Pick<VenueGroup, "venue" | "customers">): number {
  if (group.venue.status === "held") return 0;
  if (venueNeedsDecision(group)) return 1;
  return venueHasProblem(group) ? 2 : 3;
}
