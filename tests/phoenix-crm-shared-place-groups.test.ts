import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { stripComments } from "./support/comment-strip.ts";

import { decisionStamp } from "../src/lib/phoenix-crm/decision-stamp.ts";
import {
  buildingsDrawnByDefault,
  historyDeckSources,
  narrowVenueGroups,
  waitingSinceOf,
  seatedCustomersByVenue,
  seatedPassesOutcome,
  venueHasProblem,
  venueNeedsDecision,
  withoutSeated,
  type SeatedCustomer,
} from "../src/lib/phoenix-crm/shared-place-groups.ts";
import {
  EMPTY_VALIDATION_REVIEW_FILTERS,
  sharedPlacePassesOutcome,
  type ValidationReviewFilters,
} from "../src/lib/phoenix-crm/validation-review-filters.ts";
import type {
  ReopenedCustomerRow,
  SharedPlaceBoardRow,
  ValidatedPlaceRow,
  ValidationReviewRow,
} from "../src/lib/phoenix-crm/view-types.ts";
import { placeCheckBoardSource } from "./support/place-check-board-source.ts";
import { placeCheckListSource } from "./support/place-check-list-source.ts";
import { placeCheckSplitSource } from "./support/place-check-split-source.ts";

/**
 * Phoenix CRM — Place checks, a polyclinic grouped with the customers seated in it (owner, 2026-10-17:
 * "in place checks separate the polyclinics/hospitals checks than normal clinic steps and make sure
 * every polyclinic is grouped with the customers in it, showing the polyclinic itself photo validation
 * and the customers' timetable, and make the option for the admin to reject a customer not in the
 * timetable").
 *
 * The grouping is a pure module, exercised here directly. The board and the lists are client components
 * the harness does not render, so the last section pins by source what they wire.
 */

const ROOT = new URL("../", import.meta.url);

function read(path: string): string {
  return stripComments(readFileSync(new URL(path, ROOT), "utf8").replace(/\r\n/g, "\n"));
}

function filtersFor(overrides: Partial<ValidationReviewFilters>): ValidationReviewFilters {
  return { ...EMPTY_VALIDATION_REVIEW_FILTERS, ...overrides };
}

function venue(overrides: Partial<SharedPlaceBoardRow>): SharedPlaceBoardRow {
  return {
    sharedPlaceId: "venue-nile",
    name: "Nile Polyclinic",
    kind: "polyclinic",
    kindLabel: "Polyclinic",
    status: "active",
    address: null,
    brickName: null,
    areaName: "Qalubeya",
    point: { lat: 30, lon: 31 },
    seated: 0,
    timetableRefusedToday: 0,
    capturedAt: "2026-10-10T08:00:00.000Z",
    capturedAtText: "10 Oct 2026, 11:00",
    photoPath: "cairo/sign.jpg",
    schedulePhotoPath: "cairo/timetable.jpg",
    schedulePhotoCapturedAtText: "10 Oct 2026, 11:05",
    repName: "Hassan Adel",
    territory: "Cairo 1",
    line: "CNS",
    region: "Cairo",
    isTest: false,
    mapsLink: "https://example.test/maps",
    photo: null,
    pin: null,
    signboard: null,
    decidedAtText: null,
    decidedByName: null,
    decisionNote: null,
    timetableExempt: null,
    timetableTakenBack: null,
    restorable: false,
    ...overrides,
  };
}

function review(overrides: Partial<ValidationReviewRow>): ValidationReviewRow {
  return {
    reviewId: "review-1",
    placeId: "place-1",
    status: "pending",
    kind: "validation",
    isTest: false,
    createdAt: "2026-10-12T08:00:00.000Z",
    createdAtText: "12 Oct 2026, 11:00",
    repName: "Hassan Adel",
    territory: "Cairo 1",
    line: "CNS",
    region: "Cairo",
    customerName: "Mona Said",
    listType: "AM",
    speciality: null,
    placeLabel: null,
    address: null,
    brickName: null,
    areaName: "Qalubeya",
    point: { lat: 30, lon: 31 },
    mapsLink: "https://example.test/maps",
    pin: null,
    photo: null,
    photoPath: "cairo/timetable.jpg",
    reason: "schedule_other_name",
    photoKind: "schedule",
    sharedPlaceName: "Nile Polyclinic",
    sharedPlaceId: "venue-nile",
    hoursRead: "Sat 10-2",
    evidence: { checkReason: null, heldBecause: null, legibility: "clear", problem: null, signboard: null },
    signText: "Dr Karim, Dr Salma",
    signNames: [],
    otherSigns: [],
    refusalLabel: null,
    query: null,
    listings: [],
    decidedByName: null,
    decidedAtText: null,
    decidedAt: null,
    decisionNote: null,
    restorable: false,
    refusable: false,
    systemStillReading: false,
    recent: true,
    ...overrides,
  };
}

function validated(overrides: Partial<ValidatedPlaceRow>): ValidatedPlaceRow {
  return {
    placeId: "place-v1",
    customerId: "customer-v1",
    customerName: "Amr Fathy",
    listType: "AM",
    speciality: "Pedia",
    isTest: false,
    repName: "Hassan Adel",
    territory: "Cairo 1",
    line: "CNS",
    region: "Cairo",
    validatedAt: "2026-10-11T08:00:00.000Z",
    validatedAtText: "11 Oct 2026, 11:00",
    placeLabel: null,
    address: null,
    brickName: null,
    areaName: "Qalubeya",
    point: { lat: 30, lon: 31 },
    mapsLink: "https://example.test/maps",
    pin: null,
    photo: null,
    photoPath: "cairo/timetable.jpg",
    visits: 0,
    otherPlaces: 0,
    reviewed: false,
    decidedByName: null,
    decidedAtText: null,
    signboard: null,
    photoKind: "schedule",
    sharedPlaceName: "Nile Polyclinic",
    sharedPlaceId: "venue-nile",
    schedule: { verdict: "match", scheduleText: "Dr Amr Fathy", hoursRead: "Sun 4-8" },
    ...overrides,
  };
}

function reopened(overrides: Partial<ReopenedCustomerRow>): ReopenedCustomerRow {
  return {
    customerId: "customer-z",
    customerName: "Zeinab Ali",
    listType: "PM",
    isTest: false,
    repName: "Hassan Adel",
    territory: "Cairo 1",
    line: "CNS",
    region: "Cairo",
    reopenedAt: "2026-10-14T08:00:00.000Z",
    reopenedAtText: "14 Oct 2026, 11:00",
    waitingHours: 52,
    reasonLabel: "The sign does not name the building",
    refusedByName: null,
    refusedAtText: null,
    sharedPlaceName: "Delta Medical Centre",
    sharedPlaceId: "venue-delta",
    ...overrides,
  };
}

function names(customers: ReadonlyArray<SeatedCustomer> | undefined): string[] {
  return (customers ?? []).map((customer) => customer.customerName);
}

export function runPhoenixCrmSharedPlaceGroupsTests(): void {
  const nile = venue({});
  const delta = venue({
    sharedPlaceId: "venue-delta",
    name: "Delta Medical Centre",
    status: "retired",
    restorable: true,
    capturedAt: "2026-10-08T08:00:00.000Z",
    schedulePhotoPath: null,
    schedulePhotoCapturedAtText: null,
    repName: "Hassan Adel",
  });
  const venueIds = new Set([nile.sharedPlaceId, delta.sharedPlaceId]);

  // ── Every seated customer is filed under his building, whichever of the four sets carried him ──
  const waiting = review({ reviewId: "review-w", placeId: "place-w", customerName: "Mona Said" });
  const approved = review({
    reviewId: "review-a",
    placeId: "place-a",
    status: "approved",
    customerName: "Bassem Nabil",
    refusable: true,
    decidedByName: "Omar Gawish",
    decidedAtText: "13 Oct 2026, 10:00",
  });
  const rejected = review({
    reviewId: "review-r",
    placeId: "place-r",
    status: "rejected",
    customerName: "Rania Hosny",
    sharedPlaceId: "venue-delta",
    restorable: true,
    reason: "refused_by_admin",
    refusalLabel: "The timetable does not name this customer",
  });
  const noVenue = review({ reviewId: "review-n", placeId: "place-n", customerName: "Single Clinic", sharedPlaceId: null, photoKind: "signboard", reason: "listing_far" });
  const elsewhere = review({ reviewId: "review-e", placeId: "place-e", customerName: "Other Building", sharedPlaceId: "venue-gone" });
  const inUse = validated({});
  const inUseApproved = validated({
    placeId: "place-a",
    customerId: "customer-a",
    customerName: "Bassem Nabil",
    reviewed: true,
    schedule: { verdict: "other_name", scheduleText: "Dr Karim", hoursRead: null },
    visits: 3,
    otherPlaces: 1,
  });
  const single = validated({ placeId: "place-single", customerName: "A Clinic", sharedPlaceId: null, sharedPlaceName: null, photoKind: "signboard", schedule: null });
  const sentBack = reopened({});

  const seated = seatedCustomersByVenue({
    pending: [waiting, noVenue, elsewhere],
    decided: [approved, rejected],
    validated: [inUse, inUseApproved, single],
    reopened: [sentBack],
    venueIds,
  });

  assert.deepEqual(names(seated.get("venue-nile")), ["Mona Said", "Amr Fathy", "Bassem Nabil"], "waiting first, then the ones in use by name");
  assert.deepEqual(names(seated.get("venue-delta")), ["Rania Hosny", "Zeinab Ali"], "a rejection that can be taken back, then the customer sent back");
  assert.equal(seated.has("venue-gone"), false, "a building the board does not hold files nobody — the customer stays among the clinics");
  assert.ok(![...seated.values()].flat().some((customer) => customer.customerName === "Single Clinic" || customer.customerName === "A Clinic"), "a single clinic is never filed under a building");

  // ── Inside one building the WAITING customers are listed oldest first (owner, 14 Nov 2026) ──────
  // Live that day one held building listed seven waiting customers by name, waits 5, 3, 5, 3, 5, 5, 3 days.
  const queue = seatedCustomersByVenue({
    pending: [
      review({ reviewId: "review-q1", placeId: "place-q1", customerName: "Adel Zaki", createdAt: "2026-11-11T08:00:00.000Z" }),
      review({ reviewId: "review-q2", placeId: "place-q2", customerName: "Zaki Adel", createdAt: "2026-11-09T08:00:00.000Z" }),
      review({ reviewId: "review-q3", placeId: "place-q3", customerName: "Maged Nour", createdAt: "2026-11-09T09:30:00+02:00" }),
      review({ reviewId: "review-q4", placeId: "place-q4", customerName: "Aya Broken", createdAt: "" }),
      review({ reviewId: "review-q6", placeId: "place-q6", customerName: "Tied Second", createdAt: "2026-11-10T08:00:00.000Z" }),
      review({ reviewId: "review-q5", placeId: "place-q5", customerName: "Tied First", createdAt: "2026-11-10T08:00:00.000Z" }),
    ],
    decided: [],
    validated: [validated({ placeId: "place-u2", customerName: "Wael Samir" }), validated({ placeId: "place-u1", customerName: "Bassem Nabil" })],
    reopened: [],
    venueIds,
  });
  assert.deepEqual(
    names(queue.get("venue-nile")).slice(0, 6),
    ["Maged Nour", "Zaki Adel", "Tied First", "Tied Second", "Adel Zaki", "Aya Broken"],
    "🔴 the customers waiting in one building are read oldest first — compared as instants, the place breaking a tie, a broken stamp last",
  );
  assert.deepEqual(names(queue.get("venue-nile")).slice(6), ["Bassem Nabil", "Wael Samir"], "and the customers already in use keep their name order, after everybody waiting");

  const nileRows = seated.get("venue-nile") ?? [];
  const mona = nileRows.find((customer) => customer.customerName === "Mona Said");
  assert.equal(mona?.state, "waiting");
  assert.equal(mona?.reviewId, "review-w", "a waiting customer is decided on his review");
  assert.deepEqual(
    mona?.timetable,
    { verdict: "other_name", scheduleText: "Dr Karim, Dr Salma", hoursRead: "Sat 10-2", reason: null, legibility: "clear", problem: null, heldBecause: null },
    "the hold's reason says what the timetable read, and carries the reader's own evidence for the recommendation",
  );
  const amr = nileRows.find((customer) => customer.customerName === "Amr Fathy");
  assert.equal(amr?.state, "in_use");
  assert.equal(amr?.reviewId, null, "a customer the system never questioned has no review to decide on");
  assert.equal(amr?.reviewed, false, "and counts as never looked at");
  assert.equal(amr?.timetable?.verdict, "match");
  const bassem = nileRows.find((customer) => customer.customerName === "Bassem Nabil");
  assert.equal(nileRows.filter((customer) => customer.customerName === "Bassem Nabil").length, 1, "an approved review and its place are ONE customer");
  assert.equal(bassem?.reviewId, "review-a", "the approval carries the id a reject-after-all is made on");
  assert.equal(bassem?.refusable, true);
  assert.equal(bassem?.visits, 3, "and the place carries the visits the reject would un-place");
  assert.equal(bassem?.timetable?.verdict, "other_name", "the place's own timetable read wins over the review's reason");
  const rania = (seated.get("venue-delta") ?? [])[0];
  assert.equal(rania?.state, "rejected");
  assert.equal(rania?.restorable, true);
  const zeinab = (seated.get("venue-delta") ?? [])[1];
  assert.equal(zeinab?.state, "sent_back");
  assert.equal(zeinab?.placeId, null);
  assert.equal(zeinab?.waitingHours, 52);

  // An approval the validated read did not return is still a customer who can be rejected after all.
  const lone = seatedCustomersByVenue({ pending: [], decided: [approved], validated: [], reopened: [], venueIds });
  assert.deepEqual(names(lone.get("venue-nile")), ["Bassem Nabil"], "filed from the review alone rather than lost");
  const notRefusable = seatedCustomersByVenue({ pending: [], decided: [{ ...approved, refusable: false }], validated: [], reopened: [], venueIds });
  assert.equal(notRefusable.has("venue-nile"), false, "an approval with nothing left to retire is not offered a reject");

  // ── The clinics view keeps everything that is not seated in a building on the board ───────────
  assert.deepEqual(withoutSeated([waiting, noVenue, elsewhere], venueIds).map((row) => row.customerName), ["Single Clinic", "Other Building"]);
  assert.deepEqual(withoutSeated([inUse, single], venueIds).map((row) => row.customerName), ["A Clinic"]);
  assert.deepEqual(withoutSeated([sentBack, reopened({ sharedPlaceId: null })], venueIds).length, 1, "a customer sent back for his own place stays in Waiting to be captured again");

  // ── A rejected building's customers stay in History and "Waiting to be captured again" ─────────
  // (owner, 23 Nov 2026: "I want to reach him in the place checks, but I can't find him" — محمد سعيد الإيمان,
  // the one doctor of a building he rejected, was on no list until the rejected buildings' switch was ticked.)
  const drawn = buildingsDrawnByDefault([nile, delta]);
  assert.deepEqual([...drawn], ["venue-nile"], "a rejected building's card waits behind its switch");
  assert.deepEqual(
    withoutSeated([rejected, approved, noVenue], drawn).map((row) => row.customerName),
    ["Rania Hosny", "Single Clinic"],
    "🔴 a decision seated in a rejected building is listed in History; one seated in a building on the list is not",
  );
  assert.deepEqual(
    withoutSeated([sentBack], drawn).map((row) => row.customerName),
    ["Zeinab Ali"],
    "🔴 and a customer that building's rejection sent back is in Waiting to be captured again",
  );
  const deck = historyDeckSources([rejected, noVenue], [{ venue: nile }, { venue: delta }]);
  assert.deepEqual(deck.venues.map((group) => group.venue.sharedPlaceId), ["venue-delta"], "the review's History holds the rejected building");
  assert.deepEqual(deck.reviews.map((row) => row.customerName), ["Single Clinic"], "and never a second slide for a customer the building's slide already holds");

  // ── The outcome selector means the same thing on a seated customer as on a single clinic ──────
  const byName = (name: string): SeatedCustomer => {
    const found = [...seated.values()].flat().find((customer) => customer.customerName === name);
    assert.ok(found, name);
    return found;
  };
  const mona2 = byName("Mona Said");
  const amr2 = byName("Amr Fathy");
  const bassem2 = byName("Bassem Nabil");
  const rania2 = byName("Rania Hosny");
  const zeinab2 = byName("Zeinab Ali");
  assert.equal(seatedPassesOutcome(mona2, false, "pending"), true);
  assert.equal(seatedPassesOutcome(amr2, false, "pending"), false);
  assert.equal(seatedPassesOutcome(amr2, false, "validated"), true);
  assert.equal(seatedPassesOutcome(amr2, false, "unseen"), true, "never looked at");
  assert.equal(seatedPassesOutcome(bassem2, false, "unseen"), false, "somebody has decided him");
  assert.equal(seatedPassesOutcome(bassem2, false, "approved"), true);
  assert.equal(seatedPassesOutcome(rania2, false, "rejected"), true);
  assert.equal(seatedPassesOutcome(zeinab2, false, "rejected"), true, "sent back is part of Rejected, like Waiting to be captured again");
  assert.equal(seatedPassesOutcome(zeinab2, false, "validated"), false);
  assert.equal(seatedPassesOutcome(amr2, true, "pending"), true, "🔴 nobody behind a HELD building counts anywhere yet — they wait with it");
  assert.equal(seatedPassesOutcome(amr2, true, "validated"), false);
  for (const customer of [mona2, amr2, rania2, zeinab2]) assert.equal(seatedPassesOutcome(customer, false, "all"), true);

  // ── Narrowing: a building is shown through itself or through any customer behind it ───────────
  const heldPoly = venue({ sharedPlaceId: "venue-held", name: "Maadi Hospital", status: "held", capturedAt: "2026-10-01T08:00:00.000Z", repName: "Salma Tarek", areaName: "Cairo" });
  const quiet = venue({ sharedPlaceId: "venue-quiet", name: "Quiet Centre", capturedAt: "2026-10-16T08:00:00.000Z" });
  const heldCustomer = seatedCustomersByVenue({
    pending: [],
    decided: [],
    validated: [validated({ placeId: "place-h", customerName: "Held Customer", sharedPlaceId: "venue-held", listType: "PM" })],
    reopened: [],
    venueIds: new Set(["venue-held"]),
  });
  const all = new Map([...seated, ...heldCustomer]);
  const venues = [quiet, delta, heldPoly, nile];

  const everything = narrowVenueGroups({ venues, seated: all, filters: EMPTY_VALIDATION_REVIEW_FILTERS, cutoff: null });
  assert.equal(everything.length, 4, "no filter shows every building, including the one nobody is seated in");
  assert.deepEqual(
    everything.map((group) => group.venue.name),
    ["Maadi Hospital", "Nile Polyclinic", "Quiet Centre", "Delta Medical Centre"],
    "🔴 a building with something open comes first (held, then a waiting customer), then the newest",
  );
  assert.equal(venueNeedsDecision(everything[0]), true);

  // What is waiting for a decision is listed OLDEST first (owner, 14 Nov 2026).
  const heldNewer = venue({ sharedPlaceId: "venue-held-new", name: "Zamalek Centre", status: "held", capturedAt: "2026-10-09T08:00:00.000Z" });
  const heldOlder = venue({ sharedPlaceId: "venue-held-old", name: "Abbassia Centre", status: "held", capturedAt: "2026-09-20T08:00:00.000Z" });
  assert.deepEqual(
    narrowVenueGroups({ venues: [heldNewer, heldPoly, heldOlder, quiet], seated: new Map(), filters: EMPTY_VALIDATION_REVIEW_FILTERS, cutoff: null }).map((group) => group.venue.name),
    ["Abbassia Centre", "Maadi Hospital", "Zamalek Centre", "Quiet Centre"],
    "🔴 held buildings: the one that has waited longest is read first",
  );
  // A building with a customer waiting is ordered by that CUSTOMER's wait, not by when the building was captured.
  const lateBuilding = venue({ sharedPlaceId: "venue-late", name: "Late Building", capturedAt: "2026-10-20T08:00:00.000Z" });
  const earlyBuilding = venue({ sharedPlaceId: "venue-early", name: "Early Building", capturedAt: "2026-09-01T08:00:00.000Z" });
  const waitingBehind = seatedCustomersByVenue({
    pending: [
      review({ reviewId: "r-late-old", placeId: "p-late-old", customerName: "Waited Longest", sharedPlaceId: "venue-late", createdAt: "2026-10-21T08:00:00.000Z", waitingText: "Waiting 24 days", waitingLong: true }),
      review({ reviewId: "r-early-new", placeId: "p-early-new", customerName: "Waited Least", sharedPlaceId: "venue-early", createdAt: "2026-11-13T08:00:00.000Z", waitingText: "Waiting 22 hours", waitingLong: false }),
    ],
    decided: [],
    validated: [],
    reopened: [],
    venueIds: new Set(["venue-late", "venue-early"]),
  });
  const byWait = narrowVenueGroups({ venues: [earlyBuilding, lateBuilding, quiet], seated: waitingBehind, filters: EMPTY_VALIDATION_REVIEW_FILTERS, cutoff: null });
  assert.deepEqual(
    byWait.map((group) => group.venue.name),
    ["Late Building", "Early Building", "Quiet Centre"],
    "🔴 the building whose customer has waited longest is first, whenever the building itself was captured",
  );
  assert.deepEqual(waitingSinceOf(byWait[0]), { at: "2026-10-21T08:00:00.000Z", id: "venue-late" });
  assert.equal(byWait[0].customers[0].waitingText, "Waiting 24 days", "the waiting customer carries his review's wait onto the building's card");
  assert.equal(byWait[0].customers[0].waitingLong, true);
  assert.deepEqual(waitingSinceOf({ venue: heldOlder, customers: [] }), { at: "2026-09-20T08:00:00.000Z", id: "venue-held-old" }, "a held building's wait is its own capture");
  assert.equal(venueNeedsDecision(everything[3]), false, "a rejected building with the customers sent back has nothing to decide");
  const quietGroup = everything.find((group) => group.venue.name === "Quiet Centre");
  assert.equal(quietGroup?.total, 0);
  assert.equal(quietGroup?.customers.length, 0);

  const byName2 = (groups: ReturnType<typeof narrowVenueGroups>) => groups.map((group) => group.venue.name);
  // The building's own name shows EVERYBODY seated in it, not only customers whose names match the text.
  const searchedBuilding = narrowVenueGroups({ venues, seated: all, filters: filtersFor({ text: "nile" }), cutoff: null });
  assert.deepEqual(byName2(searchedBuilding), ["Nile Polyclinic"]);
  assert.equal(searchedBuilding[0].customers.length, 3, "searching a polyclinic by name keeps all its customers");
  // A customer's name shows his building with only him.
  const searchedCustomer = narrowVenueGroups({ venues, seated: all, filters: filtersFor({ text: "bassem" }), cutoff: null });
  assert.deepEqual(byName2(searchedCustomer), ["Nile Polyclinic"]);
  assert.deepEqual(names(searchedCustomer[0].customers), ["Bassem Nabil"]);
  assert.equal(searchedCustomer[0].total, 3, "and the header can still say 1 of 3");
  // The LIST filter reaches the customers, never a building: a building is then shown only through them.
  const pmOnly = narrowVenueGroups({ venues, seated: all, filters: filtersFor({ list: "PM" }), cutoff: null });
  assert.deepEqual(byName2(pmOnly).sort(), ["Delta Medical Centre", "Maadi Hospital"], "only the buildings with a PM customer behind them");
  // Outcome Waiting: the held building with everybody behind it, plus the building with a waiting customer.
  const pending = narrowVenueGroups({ venues, seated: all, filters: filtersFor({ outcome: "pending" }), cutoff: null });
  assert.deepEqual(byName2(pending), ["Maadi Hospital", "Nile Polyclinic"]);
  assert.deepEqual(names(pending[0].customers), ["Held Customer"], "a held building keeps its customers waiting with it");
  assert.deepEqual(names(pending[1].customers), ["Mona Said"], "the other building shows only the customer who is waiting");
  // Outcome Rejected reaches a rejected building again — before this it hid the whole section.
  const rejectedOnly = narrowVenueGroups({ venues, seated: all, filters: filtersFor({ outcome: "rejected" }), cutoff: null });
  assert.deepEqual(byName2(rejectedOnly), ["Delta Medical Centre"]);
  assert.equal(rejectedOnly[0].customers.length, 2);
  // Rep reaches the building by the rep who captured it.
  assert.deepEqual(byName2(narrowVenueGroups({ venues, seated: all, filters: filtersFor({ rep: "Salma Tarek" }), cutoff: null })), ["Maadi Hospital"]);
  // Period uses the building's own capture date and each customer's own date.
  const recent = narrowVenueGroups({ venues, seated: all, filters: EMPTY_VALIDATION_REVIEW_FILTERS, cutoff: Date.parse("2026-10-15T00:00:00.000Z") });
  assert.ok(byName2(recent).includes("Quiet Centre"), "a building captured inside the period stays");
  assert.ok(!byName2(recent).includes("Maadi Hospital"), "one captured before it, with nobody inside it newer, goes");
  // 🔴 A DECIDED BUILDING AND A DECIDED CUSTOMER ARE READ BY THE DAY OF THE DECISION, as History reads a clinic
  // (code review, 23 Dec 2026): a building rejected today and captured last week was missing under Today.
  {
    const since = Date.parse("2026-10-20T00:00:00.000Z");
    const today = "2026-10-20T09:00:00.000Z";
    const inPeriod = (list: SharedPlaceBoardRow[], seated: Map<string, SeatedCustomer[]>) => narrowVenueGroups({ venues: list, seated, filters: EMPTY_VALIDATION_REVIEW_FILTERS, cutoff: since });
    assert.deepEqual(byName2(inPeriod([{ ...delta, decidedAt: today }], new Map())), ["Delta Medical Centre"], "🔴 a building captured before the period and rejected inside it is there");
    assert.deepEqual(inPeriod([{ ...delta, decidedAt: "2026-10-09T09:00:00.000Z" }], new Map()), [], "and one decided before it is not");
    const seatedOnDay = (decidedAt: string | null) =>
      seatedCustomersByVenue({
        pending: [waiting],
        decided: [{ ...approved, decidedAt }, { ...rejected, decidedAt }],
        validated: [inUseApproved],
        reopened: [],
        venueIds,
      });
    const decidedToday = inPeriod([nile, delta], seatedOnDay(today));
    assert.deepEqual(
      decidedToday.flatMap((group) => names(group.customers)).sort(),
      ["Bassem Nabil", "Rania Hosny"],
      "🔴 the customer approved and the customer rejected inside the period are there, and the one still waiting since before it is not",
    );
    assert.deepEqual(inPeriod([nile, delta], seatedOnDay("2026-10-13T07:00:00.000Z")), [], "decided before it, neither is");
    assert.equal(seatedOnDay(today).get("venue-nile")?.find((customer) => customer.state === "waiting")?.decidedAt, null, "a waiting customer has no decision day");
  }

  // ── sharedPlacePassesOutcome: a rejected building is on the board again ───────────────────────
  const retired = { status: "retired" as const, decidedAtText: "9 Oct 2026, 14:00" };
  assert.equal(sharedPlacePassesOutcome(retired, "rejected"), true, "🔴 Rejected shows the retired buildings that can be taken back");
  assert.equal(sharedPlacePassesOutcome(retired, "all"), true);
  for (const outcome of ["pending", "approved", "validated", "unseen"] as const) {
    assert.equal(sharedPlacePassesOutcome(retired, outcome), false, `a retired building is not ${outcome}`);
  }
  assert.equal(sharedPlacePassesOutcome({ status: "active", decidedAtText: null }, "rejected"), false, "and a live one is never rejected");

  // ── The server hands the board the building each row is seated in ─────────────────────────────
  const reviews = placeCheckSplitSource("validation-reviews", read);
  // Since 16 Nov 2026 the review read joins its place in (`REVIEW_SUBJECTS_SELECT`), and the signboard comes
  // by the keys the board reads (`SIGNBOARD_CHECK_KEYS_SELECT`) — `tests/phoenix-crm-place-checks-speed.test.ts`.
  const subjects = read("src/lib/phoenix-crm/place-checks-slim-read.ts");
  const subjectsSelect = subjects.slice(subjects.indexOf("export const REVIEW_SUBJECTS_SELECT"));
  assert.ok(
    /photo_path, status, shared_place_id, created_by_hr_id, " \+\s*`\$\{SIGNBOARD_CHECK_KEYS_SELECT\}\)`/.test(subjectsSelect),
    "the review read selects the place's shared_place_id, and its signboard reading for the recommendation",
  );
  assert.ok(reviews.includes("${REVIEW_SUBJECTS_SELECT}"), "and the review read is the one that joins it in");
  assert.ok(reviews.includes("sharedPlaceId: text(place.shared_place_id)"), "and a review row carries it whatever the hold was about");
  assert.ok(reviews.includes("sharedPlaceId: text(row.shared_place_id)"), "as does a validated place");
  assert.ok(reviews.includes("sharedPlaceId: venue?.sharedPlaceId ?? null"), "and a customer sent back by his building's refusal");
  assert.ok(read("src/lib/phoenix-crm/server/shared-places.ts").includes("sharedPlaceId: String(venue.id)"), "the venue refusal read names the building");

  // ── The board: five tabs, the clinics without the seated, the polyclinics grouped ─────────────
  // (owner, 2026-10-17: "is this a report that really shows me data? or it's a bunch of chaos")
  const board = placeCheckBoardSource(read);
  assert.ok(board.includes('role="tablist"') && board.includes('role="tab"') && board.includes('role="tabpanel"'), "the checks are a real tab switch");
  // The rebuild of 23 Nov 2026: what waits is "Your call" (and "Ready") on the Super Admin's board, the
  // lanes' own labels; "Waiting" on the SFE Manager's, which has no lanes; "Being checked" on a manager's.
  for (const label of ['"Waiting"', '"Being checked"', '"Not confirmed"', '"Polyclinics and hospitals"', '"History"', '"Approved by the system"']) {
    assert.ok(board.includes(label), `a tab named for what it holds: ${label}`);
  }
  assert.ok(
    board.includes('label: team ? "Being checked" : lanes ? PLACE_CHECK_LANE_LABEL.your_call : "Waiting"'),
    "🔴 the waiting tab is named by who reads it: a manager's board never says whose call it is",
  );
  assert.ok(
    board.includes('const view: PlaceCheckView = picked ?? (lanes && (desk?.ready ?? 0) > 0 ? "ready" : "needs");'),
    "the board opens on what is waiting for a decision: Ready when it holds anything, else what is his call",
  );
  assert.ok(board.includes("const [picked, setPicked] = useState<PlaceCheckView | null>(null);"), "and stands there until he chooses a tab himself");
  for (const set of ["pending", "validated"]) {
    assert.ok(board.includes(`withoutSeated(${set}, venueIds)`), `the clinics view drops ${set} rows seated in a building on the board`);
  }
  for (const set of ["decided", "reopened"]) {
    assert.ok(
      board.includes(`withoutSeated(${set}, drawnVenueIds)`),
      `🔴 History drops ${set} rows only when their building is drawn by default — a rejected building's customers stay listed`,
    );
  }
  assert.ok(board.includes("buildingsDrawnByDefault(sharedPlaces)"), "and the board takes that set from the pure module");
  assert.ok(board.includes("historyDeckSources(showDecided ? filteredDecided : [], filteredVenueGroups)"), "the review's History shows each such customer once");
  assert.ok(board.includes("narrowVenueGroups({ venues: sharedPlaces, seated, filters, cutoff })"), "the polyclinics are grouped by the pure module");
  assert.ok(board.includes("{(groups) => <SharedPlaceList groups={groups}"), "and drawn as groups, a page at a time");
  assert.ok(board.includes("filteredVenueGroups.length"), "the heading count is the FILTERED count, like every other section");
  assert.ok(!board.includes("showSharedPlaces"), "🔴 Rejected no longer hides the polyclinics");
  assert.ok(board.includes("<ReopenedCustomerList"), "and History still lists who waits to be captured again");
  // 🔴 NO TAB DRAWS ITS WHOLE SET: the decided list alone was 197 rows and 88,288 px tall.
  assert.equal((board.match(/<Paged key=/g) ?? []).length, 6, "the six long lists are each drawn a page at a time (the system's approvals are the sixth)");
  assert.ok(board.includes("const PAGE_ROWS = 20;") && board.includes("const PAGE_BUILDINGS = 10;"), "at a page size a person can read");
  assert.ok(board.includes("const PAGE_LANE = 10;") && board.includes("const rowsPage = lanes ? PAGE_LANE : PAGE_ROWS;"), "🔴 and a lane by ten: twenty waiting rows were a phone page 51,062 px long");
  // 🔴 A TEST ENTRY IS NEVER DRAWN — four test buildings sat among the live ones on production.
  for (const set of ["pendingRows", "decidedRows", "validatedRows", "reopenedRows", "venueRows"]) {
    assert.ok(board.includes(`${set}.filter(isReal)`), `${set} loses its test entries before anything else reads it`);
  }
  assert.ok(board.includes('group.venue.status !== "retired"'), "a rejected building waits behind its own switch");
  // The one-line recommendation summary became the two lanes (the rebuild): sorted for the decider alone.
  assert.ok(board.includes("const lanes = decides && !team;"), "🔴 the lanes are the Super Admin's alone: never the SFE Manager's board, never a manager's");
  assert.ok(!board.includes("AdviceSummary"), "and no second summary of the advice is drawn beside them");
  assert.ok(board.includes("<PlaceCheckScorecard"), "the scorecard is still each rep's captures");
  assert.ok(board.includes("{team ? <PlaceChecksScorecardPanel board={board} /> : null}"), "🔴 and a district manager's board still opens with it; on the company board it is a tab");

  // ── The group: the building's sign and timetable, then the customers behind it ────────────────
  const list = placeCheckListSource("shared-place-list", read);
  assert.ok(list.includes("row.schedulePhotoPath") && list.includes("Timetable photo for"), "the building's own timetable photograph is on the board");
  const rows = placeCheckListSource("shared-place-customers", read);
  assert.ok(rows.includes("const own = customer.photoPath;") && !/photoPath !== venueTimetablePath/.test(rows), "🔴 a customer's OWN photograph is always on their row — the checker's 'unreadable' and 'no timetable' are judged by eye, never hidden because it matches the building's");
  assert.ok(list.includes("Sign photo for"), "beside the sign on its door");
  assert.ok((list.match(/<SeatedCustomers/g) ?? []).length === 2, "the customers are drawn under their building on the phone and on the desktop");
  assert.ok(list.includes('layout="cards"') && list.includes('layout="table"'), "once per screen size, so a label points at the control the reader can see");
  assert.ok(list.includes("{signboardText(row.signboard, row.kind)}"), "the building's sign verdict is still drawn in words, naming its own kind");

  // ── The reject control: the existing refusal, on the timetable's own pick-list ────────────────
  const customersSource = placeCheckListSource("shared-place-customers", read);
  assert.ok(customersSource.includes("Reject — not on the timetable"), "the option the request names");
  assert.ok(/kind="schedule"/.test(customersSource), "it offers the timetable's reasons, never 'a photo of paper'");
  assert.ok(customersSource.includes('"schedule_other_name"'), "starting on the one that says he is not named on it");
  assert.ok(customersSource.includes('"schedule_missing"'), "or the one that says there is no timetable when that is what was read");
  assert.ok(
    customersSource.includes('"/api/phoenix-crm/validation-reviews", { reviewId: customer.reviewId, decision: "reject", note, refusalReason: reason }'),
    "a customer with a review is rejected on it, which keeps the evidence",
  );
  assert.ok(
    customersSource.includes('"/api/phoenix-crm/validation-reviews/refuse", { placeId: customer.placeId, note, refusalReason: reason }'),
    "one the system never questioned goes through the refuse route, body for body",
  );
  assert.ok(customersSource.includes("<RestoreAfterRejection"), "a rejection can be taken back");
  assert.ok(
    readFileSync("src/components/phoenix-crm/place-check-restore.tsx", "utf8").includes("/api/phoenix-crm/validation-reviews/restore"),
    "through the review restore route",
  );
  assert.match(customersSource, /armed \?/, "a rejection is confirmed before it is sent");
  assert.match(customersSource, /disabled=\{reason === "" \|\| saving\}/, "and cannot be armed before a reason is chosen");
  assert.doesNotMatch(customersSource, /note\.trim\(\)\.length === 0/, "never gated on the free-text note — it is optional");
  assert.match(customersSource, /mode === "team" \|\| !decides \? null : <Decision customer=\{customer\} noTimetable=\{noTimetable\} scope=\{scope\} \/>/, "🔴 a manager's board renders no decision control, nor the SFE Manager's (owner, 2026-11-19)");
  // 🔴 ON A DESKTOP EACH CUSTOMER IS A ROW OF THE BUILDING'S OWN TABLE (owner, 23 Nov 2026: "Fix them"). Stacked
  // in the building's first cell (34% of the table) a customer stood 693 px tall and a building of seven was
  // 8,410 px on a 1440 page. Still never a table nested in a table: the rows stand in the building's own body.
  assert.ok(customersSource.includes("<CrmCardsOnPhone") && !customersSource.includes("<CrmTable") && !/<table\b|<tbody\b/.test(customersSource), "phone cards, then rows — never a table nested in a table");
  assert.ok(customersSource.includes("export const SEATED_TABLE_COLUMNS = 5;") && list.includes('<CrmTable columns={["34%", "17%", "17%", "15%", "17%"]}>'), "the customers' rows span the building table's own five columns");
  assert.match(
    customersSource,
    /<tr key=\{customer\.key\} className="bg-slate-50\/60" data-seated-row>\s*<td className=\{crmTdClassName\}>\s*<Who [^>]*\/>\s*<\/td>\s*<td className=\{crmTdClassName\} colSpan=\{2\}>\s*<Timetable [^>]*\/>\s*<\/td>\s*<td className=\{crmTdClassName\} colSpan=\{2\}>\s*<LastColumn [^>]*scope="table" \/>/,
    "🔴 who, the timetable and the decision stand side by side in one row, 1 · 2 · 2 of the five columns",
  );
  assert.ok(customersSource.includes('<tr className="bg-slate-50" data-seated-heading>') && customersSource.includes("colSpan={SEATED_TABLE_COLUMNS}"), "one line across the table says who is seated");
  // It heads the customers' rows, so it is a header cell. A <td colSpan> opening a row is a hand-written
  // panel row, which tests/table-row-detail-joined.test.ts counts (it read this one as the 73rd).
  assert.match(customersSource, /data-seated-heading>[\s\S]{0,200}?<th [^>]*colSpan=\{SEATED_TABLE_COLUMNS\} scope="rowgroup">/, "🔴 the line over a building's customers is a header cell of that group of rows");
  assert.doesNotMatch(customersSource, /<tr\b[^>]*>\s*<td\b[^>]*\bcolSpan\b/, "and no row of the building's customers opens on a spanning data cell");
  assert.ok(!/layout = "both"|layout\?: /.test(customersSource) && customersSource.includes('layout: "cards" | "table";'), "the caller says which of the two it draws; the customers are never drawn twice by default");
  assert.ok((list.match(/<tbody/g) ?? []).length === 1, "one table, one body");
  assert.match(
    list,
    /<tr className="border-t-2 border-slate-200" data-building-row>[\s\S]*?<\/tr>\s*<SeatedCustomers customers=\{customers\} layout="table" [^>]*\/>\s*<\/Fragment>/,
    "🔴 the building's row, then its customers' rows, in the same body — nothing seated inside the building's first cell",
  );
  assert.ok(!/<td className=\{crmTdClassName\}>[^]*?<SeatedCustomers[^]*?<\/td>/.test(list.slice(list.indexOf("data-building-row"), list.indexOf("</Fragment>"))), "no cell of the building's row holds the customers");
  assert.doesNotMatch(customersSource, /\brounded-(?!none\b)|\boverflow-x-auto\b|\btruncate\b|\bmin-w-\[|line-clamp|text-ellipsis/, "square, no sideways scroll, no ellipsis");
  assert.doesNotMatch(customersSource.toLowerCase(), /\b(doctor|doctors|account|accounts)\b/, "AM and PM customers — never the old words");
  for (const forbidden of ["waiting for approval", "pending approval", "awaiting a decision", "sent to the administrator"]) {
    assert.ok(!customersSource.toLowerCase().includes(forbidden), `never renders "${forbidden}"`);
  }
  // ── A building the administrator declared has NO timetable is his exception, not a fault ──────
  // (owner, 2026-10-18, City clinic: "make the place validated, and make those doctors validated by the
  // admin as an exception for this polyclinic and show this")
  const city = venue({ sharedPlaceId: "venue-city", name: "City clinic", seated: 2, schedulePhotoPath: null, capturedAt: "2026-10-05T08:00:00.000Z" });
  const cityExempt = venue({
    sharedPlaceId: "venue-city",
    name: "City clinic",
    seated: 2,
    schedulePhotoPath: null,
    capturedAt: "2026-10-05T08:00:00.000Z",
    timetableExempt: { atText: "18 Oct 2026, 20:44", byName: "Omar Gawish" },
  });
  assert.equal(venueHasProblem({ venue: city, customers: [] }), true, "customers seated and no timetable on file is the fault the owner named first");
  assert.equal(venueHasProblem({ venue: cityExempt, customers: [] }), false, "🔴 the same building with his exception on it is not a problem");
  const inOrder = (list: SharedPlaceBoardRow[]) =>
    narrowVenueGroups({ venues: list, seated: new Map(), filters: EMPTY_VALIDATION_REVIEW_FILTERS, cutoff: null }).map((group) => group.venue.name);
  assert.deepEqual(inOrder([quiet, city]), ["City clinic", "Quiet Centre"], "a building with a problem is sorted above an ordinary one");
  assert.deepEqual(inOrder([quiet, cityExempt]), ["Quiet Centre", "City clinic"], "🔴 and the exception is sorted as an ordinary building, newest first");

  const serverPlaces = read("src/lib/phoenix-crm/server/shared-places.ts");
  assert.ok(serverPlaces.includes("timetable_exempt_at, timetable_exempt_by_hr_id"), "the board read selects the exception marker");
  assert.ok(serverPlaces.includes("timetableExempt: text(row.timetable_exempt_at)"), "and puts it on the row");
  assert.match(customersSource, /!noTimetable\) return <RejectNotOnTimetable/, "🔴 no 'Reject — not on the timetable' where the administrator says there is none");
  assert.match(customersSource, /noTimetable && customer\.state !== "sent_back"/, "a customer in that building is drawn without a timetable verdict");
  assert.match(customersSource, /mode === "team" \? null : customer\.state === "in_use" && customer\.reviewStatus === "approved"/, "🔴 and only the Super Admin's board says WHO validated him");
  assert.match(
    customersSource,
    /noTimetable && customer\.state !== "waiting"\) \? null : <SystemAdvice advice=\{adviseOnTimetable\(customer\.timetable, noTimetable\)\}/,
    "the system's advice is silent there except on a customer still waiting",
  );
  assert.match(list, /if \(row\.timetableExempt\) \{/, "the building's timetable frame is replaced by the exception");
  assert.match(list, /\{mode === "team" \? null : \(\s*<>/, "🔴 a manager's board is told the building has no timetable and not who decided it");
  assert.ok(
    read("src/lib/phoenix-crm/place-check-lanes.ts").includes("adviseOnTimetable(customer.timetable, group.venue.timetableExempt !== null)"),
    "the lanes read the same exception",
  );

  // Owner, 2026-10-20: every approval or refusal by Khaled Bedair appears to him, by name and timestamp.
  assert.equal(decisionStamp("Approved", "Khaled Bedair", "19 Oct 2026, 14:43"), "Approved by Khaled Bedair · 19 Oct 2026, 14:43");
  assert.equal(decisionStamp("Rejected", "Khaled Bedair", "19 Oct 2026, 14:44"), "Rejected by Khaled Bedair · 19 Oct 2026, 14:44");
  assert.equal(decisionStamp("Approved", "The system", "19 Oct 2026, 23:32"), "Approved by the system · 19 Oct 2026, 23:32", "the system's own word reads as a word");
  assert.equal(decisionStamp("Approved", null, null), null, "a decision that predates the record draws nothing");
  assert.equal(decisionStamp("Rejected", null, "19 Oct 2026, 14:44"), "Rejected · 19 Oct 2026, 14:44", "a time with no name is still said");
  const byKhaled = seatedCustomersByVenue({
    pending: [],
    decided: [],
    validated: [validated({ decidedByName: "Khaled Bedair", decidedAtText: "19 Oct 2026, 14:43" })],
    reopened: [reopened({ refusedByName: "Khaled Bedair", refusedAtText: "19 Oct 2026, 14:44" })],
    venueIds: new Set(["venue-nile", "venue-delta"]),
  });
  assert.equal(byKhaled.get("venue-nile")?.[0]?.decidedByName, "Khaled Bedair", "🔴 a place that stays in use carries the name of whoever approved it");
  assert.equal(byKhaled.get("venue-nile")?.[0]?.decidedAtText, "19 Oct 2026, 14:43", "and the time");
  assert.equal(byKhaled.get("venue-delta")?.[0]?.decidedByName, "Khaled Bedair", "🔴 a customer sent back carries the name of whoever refused it");
  assert.equal(byKhaled.get("venue-delta")?.[0]?.decidedAtText, "19 Oct 2026, 14:44", "and the time");

  const reviewsSource = placeCheckSplitSource("validation-reviews", read);
  // Since 2026-11-08 the in-use read's review rows come from phoenix_crm_validated_place_facts in one call.
  assert.ok(reviewsSource.includes('rpc("phoenix_crm_validated_place_facts"'), "the in-use read takes its reviews from the one function");
  assert.ok(
    read("supabase/migrations/20261108200549_phoenix_crm_validated_place_facts.sql").includes("'status', r.status, 'decided_by_hr_id', r.decided_by_hr_id, 'decided_at', r.decided_at"),
    "🔴 the in-use read asks each place's review who decided it and when",
  );
  assert.ok(reviewsSource.includes("refusedByName: decides ? deciderLabel("), "🔴 the reopened read names who refused, to the deciders");
  assert.ok(serverPlaces.includes("refusal_reason, decided_by_hr_id, decided_at"), "and a rejected building's own decider, for the customers it reopened");
  assert.match(placeCheckListSource("validated-place-list", read), /mode === "team" \? null : decisionStamp\("Approved"/, "🔴 only the company board says who approved a place in use");
  assert.match(read("src/components/phoenix-crm/reopened-customer-list.tsx"), /mode === "team" \? null : decisionStamp\("Rejected"/, "🔴 only the company board says who rejected a waiting customer");
  assert.match(customersSource, /mode === "team" \|\| \(customer\.state === "rejected" && customer\.restorable\)/, "🔴 a manager's board names nobody above him on a seated customer either");
  console.log("phoenix-crm shared place groups: OK");
}
