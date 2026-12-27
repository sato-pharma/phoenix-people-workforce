/**
 * Phoenix CRM — a territory's customer list: the iReports360 reference, the validated customers with
 * their places and timings, and the grade and drop requests.
 *
 * Owner, 2026-09-16:
 *   - the rep's iReports360 list is a REFERENCE only; a customer is real once validated with a live
 *     photo, the location captured on the spot and at least one timing;
 *   - a new customer's grade, a grade change and a drop go to the district manager (the territory's
 *     reviewer) — never approved by the system;
 *   - the list stays with the territory when the rep changes.
 *
 * Owner, 2026-09-29 — the rep's flow rebuilt (src/lib/phoenix-crm/list-request-rules.ts holds the
 * customer's whole life on the list):
 *   - a place is validated ONCE, with two readings — the Capture-location pin and the photo's own
 *     shutter reading. The photo's reading is the fixed point; the pin is the fallback. Only the Super
 *     Admin and the SFE Manager move a place, with a written reason (place-move.ts);
 *   - a customer met outside the list is validated at the door and WAITS outside it; adding him, dropping
 *     a listed one and bringing one back from the Archive go to the district manager, then SFE. The
 *     manager confirms the A/B/C grade of an add and sets its potential (AA..BC, shown only);
 *   - a customer's earlier visits are measured against his place once he has one (visit-locations.ts).
 *
 * Every write goes through one database function that re-checks the rule under a per-territory lock
 * (supabase/migrations/20260916150000_phoenix_crm.sql); this file checks who may ask, shapes the entry
 * and tells the people who must act.
 */

import { loadBrickNames } from "@/lib/crm/brick-geo";
// The iReports360 mirror, reached from inside this walled module exactly as brick-from-coordinates
// is: the sharing question can only be answered against the WHOLE company's contact roster, which
// Phoenix CRM's own tables do not hold.
import type { SharedWith } from "@/lib/crm/location-confidence";
import { normalizeContactName } from "@/lib/crm/campaign-contact-match";
import { isMissingCrmRpcError } from "@/lib/crm/reads";
import { loadObservedPointsFor, loadPlanDatesFor, loadSharedCustomersFor, loadVisitHistoryFor, type VisitHistory } from "@/lib/crm/shared-customers";
import { logError } from "@/lib/observability/log";
import { conflictError, forbiddenError, notFoundError, validationError } from "@/lib/http/api-errors";
import { monthStartOf, nextRamadan } from "@/lib/phoenix-crm/calendar";
import { coverageTier, gradeTarget, summarizeReadiness, type CoverageTier, type ReadinessSummary, type ReferenceState } from "@/lib/phoenix-crm/coverage";
import {
  approvalNeedsFullName,
  boardNamesOf,
  doctorNeedsFullName,
  fullNameMatchPercent,
  fullNameRuling,
  parseDoctorFullName,
  VALIDATION_FULL_NAME_CODE,
  VALIDATION_FULL_NAME_MISSING,
  validationNeedsFullName,
} from "@/lib/phoenix-crm/pm-name-rules";
import {
  cleanText,
  CUSTOMER_NAME_MAX,
  DEVICE_CLOCK_TOLERANCE_MINUTES,
  deviceClockSkewMinutes,
  dropReasonLabel,
  isSavedCustomerPhone,
  parseCustomerPhone,
  parseDropDraft,
  parseGrade,
  parseNewCustomer,
  parsePharmacyPin,
  parsePlaceDraft,
  parsePotentialGrade,
  parseProductAvailability,
  PHARMACY_NAME_MAX,
  PLACE_TEXT_MAX,
  placePoint,
  PRODUCT_AVAILABILITY_MAX,
  type PharmacyPinDraft,
  type PlaceDraft,
  type PotentialGrade,
  type ProductAvailability,
} from "@/lib/phoenix-crm/entry-rules";
import {
  archiveReasonLabel,
  canReturnForComment,
  firstRequestStage,
  isRequestStage,
  isWithRep,
  listSectionOf,
  RETURN_NOTE_MAX,
  RETURN_NOTE_REQUIRED,
  RETURN_REPLY_REQUIRED,
  requestKindLabel,
  requestStageLabel,
  setsAdmissionGrades,
  stageAfterReturn,
  WITH_REP_LABEL,
  type ListSection,
} from "@/lib/phoenix-crm/list-request-rules";
import { type PlaceHold, type PlaceHoldReader, placeHoldSentence } from "@/lib/phoenix-crm/place-hold-words";
import { planWeekdays, type PlanWeekday } from "@/lib/phoenix-crm/plan-pattern";
import { isUuid } from "@/lib/phoenix-crm/plan-rules";
import { PHOENIX_CRM_ADMINISTRATOR_HR_ID } from "@/lib/phoenix-crm/plan-edit-rules";
import { personKey, territoryName, territoryReviewer, type OrgSeat } from "@/lib/phoenix-crm/scope";
import {
  assertListCurator,
  assertListRequestApprover,
  canCurateList,
  canDecideListRequest,
  canDecideValidationReviews,
  canMovePlaces,
  canOverrideDecision,
  canReviewTerritory,
  canValidateReference,
  canWriteAsRep,
  readsLocationDetail,
  readTestFlag,
  territoryForRead,
  territoryForRepWrite,
  territoryForValidation,
  territoryForView,
  type PhoenixCrmViewer,
} from "@/lib/phoenix-crm/server/access";
import { blindTerritoryList } from "@/lib/phoenix-crm/server/blind-payloads";
import { loadListPotentialStages } from "@/lib/phoenix-crm/server/customer-potential";
import type { PotentialStage } from "@/lib/phoenix-crm/potential-dashboard-rules";
import { customerNameKey } from "@/lib/phoenix-crm/name-fold";
import { callPhoenixCrm, chunk, numberOrNull, phoenixCrmRefusal, throwIfError } from "@/lib/phoenix-crm/server/db";
import { filePharmacyDetails, loadPharmaciesOnFile, pharmacyDetailsSent } from "@/lib/phoenix-crm/server/pharmacy-details";
import { addedPharmacyDetailsProblem, parsePharmacyCodes } from "@/lib/phoenix-crm/pharmacy-details-rules";
import { assertListStandingIsNotSuperAdmins, assertSuperAdminDecisionStands } from "@/lib/phoenix-crm/server/super-admin-approval";
import { googleMismatchMessage, mismatchIsHeld, type LocationCheckState } from "@/lib/phoenix-crm/google-place-rules";
import { checkPlaceOnGoogle, googleCheckRecord, type GooglePlaceCheck } from "@/lib/phoenix-crm/server/google-place-check";
import { distanceMeters, isUsableFix } from "@/lib/phoenix-crm/geo";
import { filePlaceCaptureTrust, filePlaceSignboardFlag, judgeCapture } from "@/lib/phoenix-crm/server/location-integrity";
import {
  boardReadAlreadyAtTheDoor,
  loadBoardReadingsNear,
  readPlaceSignboard,
  readStoredPlaceSignboard,
  recordPlaceSignboard,
} from "@/lib/phoenix-crm/server/signboard-check";
import { approveHeldSignboardBySystem, settleHeldSignboard } from "@/lib/phoenix-crm/server/signboard-holds";
import { fixDaysFromSign } from "@/lib/phoenix-crm/server/sign-timings";
import { signWinsAfterGoogleHold } from "@/lib/phoenix-crm/server/sign-wins";
import {
  SIGNBOARD_DOOR_MAX_TRIES,
  SIGNBOARD_RETAKE_AWAY_FROM_PLACE,
  SIGNBOARD_RETAKE_CODE,
  jsonbSafe,
  signboardAfterSecondReading,
  signboardApplies,
  signboardAsksForAPhoto,
  signboardDoorAction,
  signboardHoldRecord,
  signboardNameIsUsable,
  signboardRefusalKey,
  signboardRetakeCheckToKeep,
  signboardRetakeIsAtThePlace,
  signboardRetakeWaiting,
  signboardUnjudged,
  type PhoenixCrmSignboardCheck,
  type SignboardRetakeReason,
} from "@/lib/phoenix-crm/signboard-rules";
import {
  loadLocationChecks,
  notifyValidationReviewWaiting,
  pendingLocationReview,
  pendingLocationReviewCustomers,
  withdrawValidationNotConfirmed,
} from "@/lib/phoenix-crm/server/validation-reviews";
import { notifyPhoenixCrm } from "@/lib/phoenix-crm/server/notifications";
import { loadRepVisibleBuildingNotes, loadRepVisiblePlaceNotes, type RepPlaceNote } from "@/lib/phoenix-crm/server/place-notes";
import { loadPeopleNames, nameOf, type PeopleNames } from "@/lib/phoenix-crm/server/people";
import { resolvePinGeography, resolvePlaceLocation, territoryOfSeat } from "@/lib/phoenix-crm/server/place-location";
import { photoSlotIssuedAt } from "@/lib/phoenix-crm/server/photos";
import { judgeTimetableBoards, readTimetableBoards, recordPlaceSchedule, type ScheduleBoardReading } from "@/lib/phoenix-crm/server/schedule-check";
import { addTimetablePages } from "@/lib/phoenix-crm/server/timetable-pages";
import { extraPageRefusal } from "@/lib/phoenix-crm/timetable-pages-rules";
import {
  boardOnFileDoorAction,
  SCHEDULE_RETAKE_CODE,
  SCHEDULE_UPLOAD_TOO_EARLY,
  scheduleUploadAllowed,
  scheduleDoorAction,
  scheduleHoldRecord,
  venueTimetableRefusal,
  type PhoenixCrmScheduleCheck,
  type ScheduleHeldBecause,
} from "@/lib/phoenix-crm/schedule-rules";
import {
  canDecideSharedPlaces,
  effectiveSeatedPhoto,
  ownBuildingCheck,
  ownBuildingPlacePayload,
  kindOf,
  seatedDraftOf,
  seatedPlacePayload,
  sharedPlaceForSeating,
  type SeatingVenue,
} from "@/lib/phoenix-crm/server/shared-places";
import {
  countOffListingRefusals,
  countSignboardRefusals,
  countTimetableRefusals,
  recordOffListingRefusal,
  recordRefusedReading,
  recordSeatingAwayRefusal,
  recordSignboardRefusal,
  recordTimetableRefusal,
} from "@/lib/phoenix-crm/server/refused-readings";
import { describeTerritory, territoryPeople, type TerritorySummary } from "@/lib/phoenix-crm/server/territory";
import { shareAcrossLinesQuietly } from "@/lib/phoenix-crm/server/line-twins";
import { restampVisitLocationsQuietly } from "@/lib/phoenix-crm/server/visit-locations";
import {
  APPROVED_BUILDING_BASIS,
  SEATING_AWAY_CODE,
  SEATING_AWAY_FROM_BUILDING,
  type SeatedPlaceDraft,
  seatingAwayFromBuilding,
  type SharedPlaceNamed,
} from "@/lib/phoenix-crm/shared-place-rules";
import type { PlannerReference } from "@/lib/phoenix-crm/suggestions";
import {
  addedPharmacyNameProblem,
  collapsePharmacyName,
  doctorListType,
  isPharmacyListType,
  matchAddedPharmacy,
  parseListType,
  PHARMACY_LIST_TYPE,
  type ListedPharmacy,
} from "@/lib/phoenix-crm/pharmacy-call-rules";
import { customerKindMissing, customerKindProblem, normalizeSpeciality, splitCustomerKind } from "@/lib/phoenix-crm/speciality-list";
import { fixedDaysOf, type FixedDays } from "@/lib/phoenix-crm/sign-timings-rules";
import { parseTimings, sortTimings } from "@/lib/phoenix-crm/timings";
import { isCertainWholesalerVenue } from "@/lib/venues/wholesaler-venue-guard";
import type {
  PhoenixCrmCustomerStatus,
  PhoenixCrmGrade,
  PhoenixCrmListType,
  PhoenixCrmRequestKind,
  PhoenixCrmRequestStage,
  PhoenixCrmRequestStatus,
  PhoenixCrmTiming,
} from "@/lib/phoenix-crm/types";
import { mapWithConcurrency } from "@/lib/reconciliation/concurrency";
import { fetchAllRowsKeyset } from "@/lib/supabase/paginated";
import { photoReadingOf, refuseFakeLocation } from "@/lib/phoenix-crm/server/fake-location";
import { guardPlaceReadings, refuseReadingsApart } from "@/lib/phoenix-crm/server/far-visit-safeguards";
import { entryChecksWaived } from "@/lib/phoenix-crm/test-persona-rules";
import { getSupabaseAdmin, rpcAll, toQueryError } from "@/lib/supabase/server";
import { afterResponse } from "@/lib/http/after-response";
import { createRecentOnce } from "@/lib/phoenix-crm/server/recent-once";
import { READINESS_SHARED_COPY, READINESS_SHARED_LIMITS } from "@/lib/phoenix-crm/server/readiness-reuse";
import { getOrLoadShared } from "@/lib/cache/shared-read";
import { invalidateMyMapSnapshotCache } from "@/lib/dashboard/invalidation";

/** Decided requests stay on the rep's screen this long, so the answer is seen. */
const DECIDED_REQUESTS_DAYS = 45;

type Row = Record<string, unknown>;

function record(raw: unknown): Row {
  return (raw && typeof raw === "object" ? raw : {}) as Row;
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function customerStatusOf(value: unknown): PhoenixCrmCustomerStatus {
  return value === "pending" || value === "outside" || value === "dropped" ? value : "active";
}

// ── Reading ─────────────────────────────────────────────────────────────────────────────────────

/**
 * A place as it was captured. Everything below the label is the location, resolved on the server from
 * the coordinates the camera reported and never editable afterwards (owner, 2026-09-23): the clean
 * address, the part of town, the Phoenix brick with the distance that justifies it, that brick's area
 * and region, and the raw fix itself.
 */
export type ListPlace = {
  placeId: string;
  label: string | null;
  address: string | null;
  brickId: string | null;
  brickName: string | null;
  /**
   * How far the point was from that brick's centre — the only place a wrong brick is visible.
   *
   * 🔴 THIS AND EVERY OTHER OPTIONAL FIELD BELOW IS A MEASUREMENT, AND ONLY THE SUPER ADMIN AND THE SFE
   * MANAGER RECEIVE ONE (owner, 2026-10-02): `placeWithoutMeasurements` (server/blind-payloads.ts)
   * rebuilds the place from an allow-list for every other reader — the rep, and his managers too —
   * before the List leaves the server. Optional because they are ABSENT, never zero or false.
   */
  brickDistanceKm?: number | null;
  /**
   * 🔴 WHETHER ANYBODY ACTUALLY LOOKED FOR THIS PLACE'S BRICK — a distinction the row could only ever
   * make by accident until 2026-10-08. A null brick has meant both "we looked and nothing is within
   * BRICK_TRUST_KM" and "the brick master could not be read, so nobody looked", separated only
   * incidentally by whether `brickDistanceKm` happened to be set. The outstation watermark makes the
   * same distinction in words, because an approver must be able to tell "the pin is nowhere near a
   * Phoenix brick" from "we could not look".
   *
   * Measured the day it landed: all 18 brick-less active places are `none_nearby` at 3.2–7.5 km and
   * ZERO are `could_not_look` — so those 18 record a brick-master coverage gap, not a lookup failure.
   *
   * A MEASUREMENT, so withheld from every reader but the Super Admin and the SFE Manager, beside the
   * `brickDistanceKm` it explains.
   */
  brickLookup?: "matched" | "none_nearby" | "could_not_look";
  areaCode: string | null;
  areaName: string | null;
  regionCode: string | null;
  regionName: string | null;
  zone: string | null;
  /** The FIXED point every later visit is measured against: the photo's reading, else the pin. */
  lat: number;
  lon: number;
  accuracyMeters?: number | null;
  timings: PhoenixCrmTiming[];
  /**
   * The days (and the hours, when it gives them) came from the clinic's own sign, so nobody's form changes
   * them (owner, 25 Dec 2026; sign-timings-rules.ts). Null or absent: they are the rep's own. Not a
   * measurement, so the rep keeps it — it is why his form shows them and does not let him edit them.
   */
  fixedDays?: FixedDays | null;
  /**
   * The signboard photo's storage path. 🔴 NULL ON A TRUSTED POINT (`pointSource: "trusted"`, owner,
   * 2026-11-10): the Super Admin validated the customer on the point the reps' own readings agree on,
   * so no photograph exists. Never stringify it — `String(null)` is the path "null", which the photo
   * signer refuses for the whole batch.
   */
  photoPath: string | null;
  capturedAt: string;
  /** The phone's clock was more than 15 minutes off the server's when the photo was taken. */
  clockOff?: boolean;
  /**
   * Where the fixed point came from (owner, 2026-09-29): the photo's own shutter reading, the
   * Capture-location pin when the photo had none, or a move by the Super Admin or the SFE Manager.
   */
  pointSource?: "photo" | "pin" | "moved" | "shared_place" | "trusted" | "line_twin";
  /**
   * The polyclinic, medical centre, medical tower or hospital outpatient suite this customer is SEATED
   * in — set only on a seated place, whose point is the venue's own (owner, 2026-10-09).
   *
   * 🔴 NOT A MEASUREMENT, so it is in `placeWithoutMeasurements`' allow-list and the rep keeps it: he
   * chose the venue himself at the door, and his own screen and his plan both have to say which
   * building a call is in — the cap is three visits a DAY inside one of them.
   */
  sharedPlaceId?: string | null;
  /**
   * AM or PM — the session a SEATED customer receives in at that building (owner, 2026-10-10). Null on a
   * clinic of his own, which follows the customer's list. Not a measurement, so the rep keeps it.
   */
  session?: "AM" | "PM" | null;
  /**
   * Whether the building this place is seated in has its timetable on file — not a measurement, so the
   * rep keeps it, for the same reason `sharedPlaceId` is kept: a customer the Super Admin moved in is
   * counted on his visits and held out of the KPIs until the board names him, and the rep has to be
   * told WHICH of the two he is waiting for. Undefined on a place that stands alone.
   */
  venueTimetableOnFile?: boolean;
  /**
   * Whether the building this place is seated in is still waiting for the Super Admin (owner, 2026-10-14).
   * Not a measurement and not a verdict on the rep: a customer seated there is saved, planned and visited
   * like any other, and joins the KPIs when the building is approved. The rep keeps it so his customer page
   * can say which of the two things the customer is waiting for. Undefined on a place that stands alone.
   */
  venueHeld?: boolean;
  /**
   * The building this customer IS (a hospital, `own-building-rules.ts`) has not been confirmed yet, so the customer
   * waits for the building and for nothing the rep could do. A place of its own, never a seat, so it carries no
   * `sharedPlaceId`. Not a measurement, so the rep keeps it. Undefined everywhere else.
   */
  ownBuildingHeld?: boolean;
  /** The two raw readings, kept beside the fixed point for good. Null where one was not measured. */
  pinReading?: PlaceReading | null;
  photoReading?: PlaceReading | null;
  /** Set once the place was moved: when, and the written reason. */
  moved?: { at: string; reason: string | null } | null;
  /**
   * "New signboard photo needed" (2026-10-18): the sentence telling the rep what to photograph, set while
   * the place waits on a new photo of its door (`signboardRetakeWaiting`). NOT a measurement — it is the
   * thing he must read to fix it, as `validateAgainReason` is — so the rep keeps it.
   */
  signboardRetake?: string | null;
};

export type PlaceReading = { lat: number; lon: number; accuracyMeters: number | null };

/** What iReports360 said about a carried-over customer, so the rep can find him before he has a place. */
export type ListCustomerReference = {
  address: string | null;
  city: string | null;
  zone: string | null;
  lastVisitedOn: string | null;
  /**
   * The brick this customer already sits in, carried over from iReports360 — the "known brick" a
   * pending customer belongs to BEFORE he is captured. Owner, 2026-09-26: a pending customer is
   * grouped under this brick rather than an amber "locality not yet mapped" heading, because he does
   * have a territory — it just has not been confirmed on the spot yet. Null only when iReports360
   * has no brick for him (in production every carried-over customer has one). The RPC gives the brick
   * id only; `brickName` and `areaName` are resolved from the Source-of-Sales master through
   * `loadBrickNames` in `@/lib/crm/brick-geo` — that reach lives outside this walled module, exactly
   * as brick-from-coordinates does. The owner's rule is that a screen shows names, never the code, so
   * `brickName` is what the heading uses.
   */
  brickId: string | null;
  brickName: string | null;
  areaName: string | null;
};

/**
 * A pharmacy the rep took feedback from for this doctor, built from the visits that named it
 * (phoenix_crm_visits.pharmacy_name). The doctor↔pharmacy link is derived, not maintained: pharmacies
 * are free text, so they are grouped case-insensitively and the display name is the most recent
 * spelling. The rep pins one as primary (phoenix_crm_customers.primary_pharmacy_name).
 */
export type CustomerPharmacy = {
  /** The pharmacy as most recently spelled by the rep. */
  name: string;
  /** Matches the doctor's pinned primary (compared on the normalized name). */
  isPrimary: boolean;
  /** When feedback last named this pharmacy for this doctor (ISO). */
  lastFeedbackAt: string;
  /** How many of this doctor's visits took feedback here. */
  visits: number;
  /** The latest Has / Doesn't-have answer per product — the most recent visit wins. */
  products: { product: string; answer: ProductAvailability }[];
};

export type ListCustomer = {
  customerId: string;
  listType: PhoenixCrmListType;
  name: string;
  /** Where you call on him — a clinic, a hospital, a contract — kept apart from the speciality (owner, 2026-11-19). */
  customerType: string | null;
  speciality: string | null;
  /** Still owed a type, or a clinic its speciality: the list shows "Speciality missing" and a visit asks first. */
  kindMissing: boolean;
  grade: PhoenixCrmGrade | null;
  origin: "reference" | "new";
  referenceContactCrmId: number | null;
  /**
   * 🔴 THE ID THE REPS LIST CARRIES FOR HIM — `coalesce(reference_contact_crm_id, own_contact_crm_id)`
   * (17 Dec 2026). A doctor the rep added himself has no reference id, only his own, and the brick view
   * matched on the reference id alone, so every one of them (5,183 on 97 seats) read "Not on the CRM
   * list yet" while sitting validated on the list. `referenceContactCrmId` keeps its meaning (carried
   * over from iReports360); this one is only for finding the customer behind a Reps List row.
   */
  contactCrmId?: number | null;
  /**
   * 🔴 A CLINIC DOCTOR HE ADDED WITH ONE OR TWO NAMES (owner, 2026-11-07, pm-name-rules.ts): never
   * planned and never visited until he writes the first, middle and last name in Change the details.
   */
  needsFullName?: boolean;
  /**
   * "pending": carried over from iReports360 and not validated yet. It counts in no report.
   * "outside": met outside the list and validated at the door, waiting to be added (2026-09-29).
   * "dropped": in the Archive.
   */
  status: PhoenixCrmCustomerStatus;
  /** Which section of the List he sits in — the one place that decision is made (list-request-rules.ts). */
  section: ListSection;
  /**
   * The district manager's read of his potential, set when he approved adding him. Shown only: every
   * frequency, target and KPI reads the A/B/C grade.
   */
  potentialGrade: PotentialGrade | null;
  /**
   * How far the rep has come with this doctor's Customer potential (owner, 17 Dec 2026, "Potential not filled"):
   * the dashboard's own stage, read by `loadListPotentialStages`. Null or absent when the potential does not apply
   * (not a validated PM doctor), or when it could not be read — the List then offers no potential filter at all.
   */
  potentialStage?: PotentialStage | null;
  /** Set once validated AND on the list; an outside customer keeps it empty until he is admitted. */
  validatedAt: string | null;
  validatedByName: string | null;
  /** What iReports360 holds on him; null for a customer the rep added himself. */
  reference: ListCustomerReference | null;
  /**
   * What the SFE wrote for the rep when he loaded this list from a sheet: where to find the customer,
   * and anything else worth saying. Null for every customer who arrived any other way.
   *
   * 🔴 `where` IS A NOTE, NEVER A LOCATION THE SYSTEM READS. The place is captured at the door and its
   * address, brick, area and region resolved from that point; a typed address is the one thing that rule
   * forbids. This is how the rep knows which door to stand at, and nothing measures it.
   *
   * `timings` is the same kind of thing for the clinic's days and hours: a DRAFT the SFE typed in the
   * sheet, which the rep's validate screen offers him pre-ticked and which he confirms or corrects at the
   * door. The place still stores only what he confirmed — this never becomes the place's own hours.
   */
  intake: { where: string | null; note: string | null; timings: PhoenixCrmTiming[] | null } | null;
  droppedReason: string | null;
  droppedNote: string | null;
  statusChangedAt: string;
  places: ListPlace[];
  visitsThisMonth: number;
  target: number | null;
  tier: CoverageTier;
  /**
   * 🔴 ANOTHER REP CARRIES THIS CUSTOMER TOO (owner, 2026-09-30: "if a doctor is shared between this
   * rep and another rep, it was highlighted"). Null for the overwhelming majority.
   *
   * An INFERENCE, not a record: iReports360 gives every rep their own row for one doctor, so the
   * match is worked out from the name and the pin, or from a shared phone. The basis is printed
   * beside the highlight so a reader who disagrees can overrule it, and nothing is ever merged — a
   * two-line customer is a treasure, never a duplicate to tidy away.
   */
  sharedWith: SharedWith[] | null;
  /**
   * 🔴 WHERE THE REPS HAVE ACTUALLY STOOD in front of this doctor, averaged from iReports360's
   * check-ins on him (owner, 2026-09-30: "you will get the location of the doctor from the
   * check-ins ... and make an average"). Null when nobody has ever checked in.
   *
   * It beats the vendor's TYPED address, which on this data is a region — "Monofia III · Delta
   * West" — that cannot be driven to. It never beats a place the rep captured and confirmed at the
   * door: that is a deliberate act, this is an observation. `averageCheckinPoint` explains why the
   * average is taken over the fixes that agree with one another rather than over all of them.
   */
  observed: { lat: number; lon: number; address: string | null; at: string | null; agreed: number; total: number } | null;
  /**
   * 🔴 WHEN HE IS USUALLY PLANNED, from the iReports360 reference plans (owner, 2026-09-30). Null
   * when the mirror holds no plan for him. It is what the plans ALREADY SAY — not a target, not a
   * frequency, and never a count of whether the rep went.
   */
  planPattern: PlanWeekday[] | null;
  /**
   * 🔴 WHAT THE REP ALREADY DID WITH HIM, in iReports360 (owner, 2026-09-30). A carried-over row
   * has NO Phoenix visits by definition — its Phoenix history starts at validation — so reporting
   * the Phoenix count there could only ever say "never", under a line naming last week's visit.
   */
  referenceHistory: VisitHistory | null;
  pendingGradeRequestId: string | null;
  pendingGrade: PhoenixCrmGrade | null;
  pendingDropRequestId: string | null;
  /** Every request waiting on him, whatever its kind, with the step it is on. */
  waiting: Array<{ requestId: string; kind: PhoenixCrmRequestKind; stage: PhoenixCrmRequestStage | null; stageLabel: string | null }>;
  /**
   * The Google Maps check on his place (owner, 2026-10-03): `checking` while a held validation waits,
   * `not_confirmed` when the last one was turned down and he is back under To validate. Read by the rep
   * as the SYSTEM's doing — the screens name no person (google-place-rules.ts).
   */
  locationCheck: LocationCheckState;
  /**
   * 🔴 WHEN HE WENT BACK TO "TO VALIDATE" BECAUSE HIS PLACE WAS REFUSED (2026-10-08). Null for every
   * other customer, and nulled here once he is validated again — the stamp itself survives on the row
   * for the owner's board, which needs the AGE and not only the fact.
   *
   * It exists because `locationCheck === "not_confirmed"` proves the fact but cannot carry an age, and
   * the age is what was wrong: measured the day this shipped, 0 of the 22 reopened customers had been
   * validated again, average wait 40.8 hours, oldest 76.7.
   */
  reopenedAt: string | null;
  /**
   * What is wrong with the PHOTO he took, from the closed list in
   * `@/lib/phoenix-crm/validation-feedback` — the one thing he is ever told about a refusal. Null for
   * the 27 refusals that predate the column, and the screen falls back to the impersonal sentence.
   *
   * 🔴 NEVER THE FREE-TEXT NOTE BESIDE IT, and never that a person decided: his app stays easy and
   * blind (owner, 2026-10-03), so this is about his picture and nothing else.
   */
  validateAgainReason: string | null;
  /**
   * The comments written about this customer's place that the writer chose to SHOW HIM — the Super
   * Admin's or his own district manager's (owner, 2026-10-13). Each carries the writer's ROLE and
   * never a name, and never a recommendation.
   *
   * 🔴 THE ONE DOOR IN GOLDEN RULE #1, AND IT IS SILENT. Until this, nothing a rep received named any
   * person at all (owner, 2026-10-03: "do not show the rep that a person is accepting or rejecting").
   * A note he may NOT read never reaches this array: `loadRepVisiblePlaceNotes` filters `rep_visible`
   * in the query, because a field a browser receives counts as shown. Nothing is notified either — no
   * bell, no Telegram, no email, no badge — so a check being looked at never pings his phone.
   */
  notes: RepPlaceNote[];
  /** The pharmacy pinned as this doctor's primary, or null. */
  primaryPharmacyName: string | null;
  /**
   * His phone as the REP typed it — at validation, or corrected since in "Change the details" (owner,
   * 2026-09-30). Optional, so null for most. Never iReports360's: the owner chose "only what the rep
   * types", so the old list's phones are neither copied in nor shown.
   */
  phone: string | null;
  /**
   * 🔴 WHERE THIS PHARMACY IS, on the days a rep chose to pin it (owner, 2026-10-09: "visiting
   * pharmacy or adding a new pharmacy, make it optional to add its location by a pin button …
   * optional, if you want to save its location do this, if you want also don't do this … and of
   * course, when he captured the location, the location is then cleaned and separated into area,
   * brick, government"). Null on every doctor, and on every pharmacy nobody has pinned.
   *
   * A RECORD, never a check: no pharmacy visit is measured against it, nothing is refused, held,
   * approved or scored because of it, and a pharmacy is never "validated" at its door the way a
   * doctor is. The area, the brick and the governorate are resolved on the SERVER from the
   * coordinate alone (`resolvePharmacyPinLocation`) — the phone sends a position and nothing else.
   */
  pharmacyPin: PharmacyPin | null;
  /** The pharmacies feedback was taken from for this doctor, primary first, then most recent. */
  pharmacies: CustomerPharmacy[];
};

/**
 * A pinned pharmacy's own location, as the list and the visit picker read it.
 *
 * `brickLookup` keeps the two kinds of nothing apart, exactly as a place's does: `none_nearby` is a
 * pin that really is far from every Phoenix brick, `could_not_look` is a brick master that could not
 * be read — a reader deciding whether to trust a blank brick needs to know which.
 */
export type PharmacyPin = {
  lat: number;
  lon: number;
  accuracyMeters: number | null;
  capturedAt: string | null;
  capturedByName: string | null;
  /** The clean address Google read for the point; null when the lookup was refused or quota-spent. */
  address: string | null;
  governorate: string | null;
  areaCode: string | null;
  areaName: string | null;
  brickId: string | null;
  brickName: string | null;
  brickDistanceKm: number | null;
  brickLookup: "matched" | "none_nearby" | "could_not_look" | null;
};

export type ListReferenceEntry = {
  contactCrmId: number;
  listType: PhoenixCrmListType;
  grade: PhoenixCrmGrade | null;
  name: string;
  speciality: string | null;
  address: string | null;
  city: string | null;
  zone: string | null;
  lastVisitedOn: string | null;
  state: ReferenceState;
  customerId: string | null;
  pendingDropRequestId: string | null;
};

export type ListRequest = {
  requestId: string;
  kind: PhoenixCrmRequestKind;
  status: PhoenixCrmRequestStatus;
  customerId: string | null;
  referenceContactCrmId: number | null;
  customerName: string;
  listType: PhoenixCrmListType;
  currentGrade: PhoenixCrmGrade | null;
  proposedGrade: PhoenixCrmGrade | null;
  dropReason: string | null;
  dropReasonLabel: string | null;
  note: string | null;
  requestedByName: string;
  requestedAt: string;
  decidedByName: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  /** "Add to the list", "Drop from the list"… */
  kindLabel: string;
  /** The step a waiting drop, add or bring-back is on; null for a grade change and once decided. */
  stage: PhoenixCrmRequestStage | null;
  stageLabel: string | null;
  /** An add, once the district manager approved it: the A/B/C he confirmed and the potential he set. */
  approvedGrade: PhoenixCrmGrade | null;
  potentialGrade: PotentialGrade | null;
  /** The district manager's step of a two-step request, once taken. */
  managerDecision: { byName: string; at: string; note: string | null } | null;
  /** The viewer decides the step this request is on (the caller sets it; the mapper cannot know). */
  canDecide: boolean;
  /**
   * Which customer it is about — the same for two requests on one customer, so the bulk drop can tell a
   * repeat ask (the database closes it itself once the first is approved). Never printed.
   */
  customerKey: string | null;
  /**
   * SFE sent it back to the rep to explain (owner, 2026-10-12). It is still pending, nobody can decide it
   * as an approval until the rep answers, and `stage` then reads the step it returns to.
   */
  withRep: boolean;
  /** What SFE asked, who asked it and when; kept after the rep answers. */
  returnNote: string | null;
  returnedByName: string | null;
  returnedAt: string | null;
  /** The rep's answer to the return, once given. */
  repReply: string | null;
  repliedAt: string | null;
  /** The viewer may return it for a comment (the caller sets it, like `canDecide`). */
  canReturn: boolean;
  /**
   * SFE's step of an add or a bring-back whose customer's place is still with Place checks: the sentence
   * the card shows in place of Approve, which the server would refuse (`withPlaceCheckHolds`). It names
   * what held the place (`place-hold-words.ts`). Null for everyone who does not decide that step — never
   * the rep (Golden Rule #1).
   */
  placeCheckHold: string | null;
  /**
   * The same hold, worded for the Administrator, who approves through it: read by the card that draws his
   * buttons (`canOverride`) beside its Approve. Null for everyone else, and on a request that is not held.
   */
  placeCheckHoldAsAdministrator: string | null;
  /**
   * A waiting add the viewer decides, whose name key (`customerNameKey` = `phoenix_crm_fold_name`) matches another
   * customer of the same kind on the territory: those customers' names, for the card (`withSameNameMatches`).
   * Null for everyone else, the rep included.
   */
  sameNameOnSeat: string[] | null;
};

/**
 * One rep seat a curated customer can be handed to. Named, never coded: `seatId` is the picker's
 * value and is never printed, and a seat nobody holds today still reads by its territory — a list
 * belongs to the SEAT, not to the person on it (owner's pick, 2026-10-02).
 */
export type ListMoveTarget = {
  seatId: string;
  lineCode: string;
  lineName: string | null;
  territoryName: string;
  /** Null for a vacant seat. */
  repName: string | null;
};

export type TerritoryListView = {
  territory: TerritorySummary;
  isTest: boolean;
  /** The viewer is the territory's rep (or the Super Admin in test mode): the list can be changed. */
  canEdit: boolean;
  /**
   * The viewer may VALIDATE a carried-over customer here: the rep, and since 2026-10-02 a MANAGER of
   * the territory too (the owner's pick). It is deliberately narrower than `canEdit` — a manager
   * validates, and does not drop, grade, add or change the hours, which are the rep's own work.
   */
  canValidateReference: boolean;
  /** The viewer decides this territory's requests. */
  canReview: boolean;
  /** The viewer may move a validated place: the Super Admin and the SFE Manager, nobody else. */
  canMovePlaces: boolean;
  /** The Super Admin alone moves standalone customers INTO a validated polyclinic (owner, 2026-10-10). */
  canSeatInVenue: boolean;
  /**
   * The Super Admin alone validates a customer on the trusted point his reps' readings agree on (owner,
   * 2026-11-10, server/trusted-point.ts) — the same set of people as `canSeatInVenue`.
   */
  canPlaceOnTrustedPoint: boolean;
  /**
   * The viewer reads a place's measurements — its accuracy, the phone-clock warning, the raw readings
   * and where the fixed point came from: the Super Admin and the SFE Manager alone (owner, 2026-10-02,
   * `readsLocationDetail`). For everyone else the server sends none of them (`blindTerritoryList`).
   */
  seesMeasurements: boolean;
  /**
   * The viewer decides the SFE step, so he may bring an archived customer back himself (the SFE manages
   * the Archive, owner 2026-09-29): the SFE Manager in scope, the Super Admin in test mode.
   */
  canBringBack: boolean;
  /**
   * The viewer may curate this rep's list from outside it — drop a customer himself, or hand him to
   * another rep (owner, 2026-10-06; `canCurateList`): the SFE Manager and the Super Admin. A rep's own
   * ask to drop still takes its two steps.
   */
  canCurateList: boolean;
  /**
   * Where a curated customer may be moved: every OTHER rep seat the viewer reaches, by the rep's own
   * name. Empty for everybody else, so an ordinary viewer's List payload is exactly what it was and
   * costs no extra read.
   */
  moveTargets: ListMoveTarget[];
  /**
   * The comments written about a polyclinic or centre with nobody seated in it, so on no customer's card:
   * drawn inside To validate, and only for 30 days (`loadRepVisibleBuildingNotes`).
   */
  emptyBuildingNotes: RepPlaceNote[];
  readiness: ReadinessSummary & { readyAt: string | null };
  /** Whose iReports360 list the reference is; the name is null when that person is not on record. */
  referenceSource: { name: string | null; isCurrent: boolean } | null;
  reference: ListReferenceEntry[];
  customers: ListCustomer[];
  requests: ListRequest[];
  monthStart: string;
  /**
   * The places a customer can hold, and the weak-signal threshold — which is how a reading is judged,
   * so only the Super Admin and the SFE Manager receive it (`blindTerritoryList`).
   */
  rules: { weakGpsMeters?: number; placesMax: number };
  /** The Ramadan in force or coming next (with the Super Admin's moved days), for the Ramadan hours note. */
  ramadan: { startsOn: string; endsOn: string } | null;
};

/** The database refuses a sixth active place (phoenix_crm_add_place, too_many_places). */
const PHOENIX_CRM_PLACES_MAX = 5;

/**
 * The written reason moving a customer to another rep needs — the same bounds a place move has
 * (place-move.ts), because it is the same kind of act: rewriting a validated record somebody else
 * captured. `phoenix_crm_move_customer` repeats both bounds, so a phone cannot get round them.
 */
export const CUSTOMER_MOVE_REASON_MIN = 10;
const CUSTOMER_MOVE_REASON_MAX = 500;

export function mapTimings(raw: unknown): PhoenixCrmTiming[] {
  if (!Array.isArray(raw)) return [];
  const timings: PhoenixCrmTiming[] = [];
  for (const entry of raw) {
    const body = record(entry);
    const weekday = Number(body.weekday);
    const startMinute = Number(body.startMinute);
    const endMinute = body.endMinute === null || body.endMinute === undefined ? null : Number(body.endMinute);
    if (!Number.isInteger(weekday) || !Number.isInteger(startMinute) || (endMinute !== null && !Number.isInteger(endMinute))) continue;
    timings.push({ weekday, startMinute, endMinute, season: body.season === "ramadan" ? "ramadan" : "normal" });
  }
  return sortTimings(timings);
}

export function mapPlaceRow(row: Row): ListPlace {
  const skew = numberOrNull(row.device_skew_minutes);
  return {
    placeId: String(row.id),
    label: text(row.label),
    address: text(row.address),
    brickId: text(row.brick_id),
    brickName: text(row.brick_name),
    brickDistanceKm: numberOrNull(row.brick_distance_km),
    // Unknown reads as `could_not_look`, never as a confident match: the column's own default says
    // the same thing, so a row written by code that does not set it can never pass for `matched`.
    brickLookup:
      row.brick_lookup === "matched" || row.brick_lookup === "none_nearby" ? row.brick_lookup : "could_not_look",
    areaCode: text(row.area_code),
    areaName: text(row.area_name),
    regionCode: text(row.region_code),
    regionName: text(row.region_name),
    zone: text(row.zone),
    lat: Number(row.lat),
    lon: Number(row.lon),
    accuracyMeters: numberOrNull(row.accuracy_meters),
    timings: mapTimings(row.timings),
    fixedDays: fixedDaysOf(row.sign_timings),
    photoPath: text(row.photo_path),
    capturedAt: String(row.captured_at),
    clockOff: skew !== null && Math.abs(skew) > DEVICE_CLOCK_TOLERANCE_MINUTES,
    pointSource:
      row.point_source === "photo" || row.point_source === "moved" || row.point_source === "shared_place" || row.point_source === "trusted" ||
      row.point_source === "line_twin"
        ? row.point_source
        : "pin",
    sharedPlaceId: text(row.shared_place_id),
    session: row.session === "AM" || row.session === "PM" ? row.session : null,
    pinReading: readingOf(row.pin_lat, row.pin_lon, row.pin_accuracy_meters),
    photoReading: readingOf(row.photo_lat, row.photo_lon, row.photo_accuracy_meters),
    moved: text(row.moved_at) ? { at: String(row.moved_at), reason: text(row.move_reason) } : null,
    signboardRetake: signboardRetakeWaiting({ retake: row.signboard_retake })?.advice ?? null,
    ...(ownBuildingNotApproved(row.trusted_basis) ? { ownBuildingHeld: true } : {}),
  };
}

/** Its own building's place, written before anybody approved that building: the approval fills `approved_at`. */
function ownBuildingNotApproved(basis: unknown): boolean {
  const stored = basis !== null && typeof basis === "object" ? (basis as Row) : null;
  return stored?.kind === APPROVED_BUILDING_BASIS && !text(stored.approved_at);
}

function readingOf(lat: unknown, lon: unknown, accuracy: unknown): PlaceReading | null {
  const latitude = numberOrNull(lat);
  const longitude = numberOrNull(lon);
  return latitude === null || longitude === null ? null : { lat: latitude, lon: longitude, accuracyMeters: numberOrNull(accuracy) };
}

/**
 * A pharmacy's pin, or null — which is what the overwhelming majority of rows carry, because pinning
 * one is optional by the owner's own instruction and a doctor never has one at all.
 *
 * BOTH coordinates must be present for a pin to exist: a half-written pair is no location, exactly as
 * `readingOf` treats a place's two readings, and the migration's own check constraint refuses the
 * half anyway.
 */
function mapPharmacyPin(row: Row, names: PeopleNames): PharmacyPin | null {
  const lat = numberOrNull(row.pharmacy_pin_lat);
  const lon = numberOrNull(row.pharmacy_pin_lon);
  if (lat === null || lon === null) return null;
  const by = text(row.pharmacy_pin_captured_by_hr_id);
  return {
    lat,
    lon,
    accuracyMeters: numberOrNull(row.pharmacy_pin_accuracy_meters),
    capturedAt: text(row.pharmacy_pin_captured_at),
    capturedByName: by ? nameOf(names, by) : null,
    address: text(row.pharmacy_pin_address),
    governorate: text(row.pharmacy_pin_governorate),
    areaCode: text(row.pharmacy_pin_area_code),
    areaName: text(row.pharmacy_pin_area_name),
    brickId: text(row.pharmacy_pin_brick_id),
    brickName: text(row.pharmacy_pin_brick_name),
    brickDistanceKm: numberOrNull(row.pharmacy_pin_brick_distance_km),
    // Unknown stays null here rather than becoming `could_not_look`: a place ALWAYS resolved its
    // brick at validation, so a blank there means the lookup failed; a pharmacy pinned by a build
    // that predates a later column simply never said.
    brickLookup:
      row.pharmacy_pin_brick_lookup === "matched" || row.pharmacy_pin_brick_lookup === "none_nearby" || row.pharmacy_pin_brick_lookup === "could_not_look"
        ? row.pharmacy_pin_brick_lookup
        : null,
  };
}

// 🔴 A POSTGREST SELECT IS ONE STRING, AND A COLUMN THAT DOES NOT EXIST FAILS THE WHOLE READ WITH
// 42703 — which here is the rep's list, the planner and the visit form at once. So a column named
// here must already exist on the database the branch deploys against: `brick_lookup` arrived in
// migration 20261008023051, `reopened_at` in 20261008023801 and `shared_place_id` in
// 20261010013001 and `session` in 20261010180118, each applied to staging and production before this line shipped.
// `signboard_retake` is a JSON PATH into `signboard_check` (20261008023051), never the whole check: the
// check carries every sign's transcription, and the List needs only the one sentence the rep reads.
const PLACE_COLUMNS =
  "id, customer_id, label, address, brick_id, brick_name, brick_distance_km, brick_lookup, area_code, area_name, region_code, region_name, zone, lat, lon, accuracy_meters, timings, photo_path, captured_at, device_skew_minutes, " +
  "pin_lat, pin_lon, pin_accuracy_meters, photo_lat, photo_lon, photo_accuracy_meters, point_source, moved_at, move_reason, shared_place_id, session, trusted_basis, sign_timings, signboard_retake:signboard_check->retake";
const CUSTOMER_COLUMNS =
  "id, list_type, name, customer_type, speciality, grade, potential_grade, origin, reference_contact_crm_id, own_contact_crm_id, status, validated_at, validated_by_hr_id, dropped_reason, dropped_note, status_changed_at, reopened_at, primary_pharmacy_name, phone, intake_where, intake_note, intake_timings, full_name_held, " +
  // A pinned pharmacy's own location (2026-10-09). Every one is nullable and null on every doctor.
  "pharmacy_pin_lat, pharmacy_pin_lon, pharmacy_pin_accuracy_meters, pharmacy_pin_captured_at, pharmacy_pin_captured_by_hr_id, pharmacy_pin_address, " +
  "pharmacy_pin_governorate, pharmacy_pin_area_code, pharmacy_pin_area_name, pharmacy_pin_brick_id, pharmacy_pin_brick_name, pharmacy_pin_brick_distance_km, pharmacy_pin_brick_lookup";

/** The most customer ids `loadTerritoryCustomers` puts in one `in(...)` filter — a day's plan is far fewer. */
const CUSTOMER_IDS_READ_MAX = 150;

/**
 * Every customer carried over from the territory's iReports360 list has a row here, pending until the
 * rep validates it at the clinic. Minting them is idempotent, so every read of the list, the planner
 * or the visit form calls this and the list keeps itself in step with iReports360 — a customer added
 * there appears, one taken off simply stops being minted.
 */
export async function ensureReferenceCustomers(seat: OrgSeat, isTest: boolean): Promise<void> {
  if (!seat.lineCode) return;
  const startedAt = referenceMints.generation();
  await mintReferenceCustomers(seat, isTest);
  referenceMints.stamp(referenceMintKey(seat.seatId, seat.lineCode, isTest), startedAt);
}

async function mintReferenceCustomers(seat: OrgSeat, isTest: boolean): Promise<void> {
  const { error } = await getSupabaseAdmin().rpc("phoenix_crm_ensure_reference_customers", {
    p_seat_id: seat.seatId,
    p_line_code: seat.lineCode,
    p_is_test: isTest,
  });
  throwIfError(error);
}

/**
 * How long a seat's successful mint lets the PLANNERS skip the next one (2026-10-23, every page change
 * under 1 second). The mint finds something new only after an iReports360 change, yet the monthly
 * planner and the week's plan used to run it — and wait on it before reading a single customer — on
 * every open. Since 1 Nov 2026 the List and the visit form go through it too (the speed root cause: the
 * mint's RPC gated every read of the two screens a rep opens most); only missed records still mints on
 * every read, and that mint restarts this window, so a new iReports360 customer reaches every screen
 * within five minutes at the outside, at once after an app move (`forgetReferenceMints`).
 */
export const REFERENCE_MINT_FRESH_MS = 5 * 60_000;
/** The most seats whose last mint is remembered; past it the oldest goes, which costs one extra mint. */
const REFERENCE_MINT_STAMPS_MAX = 2_000;

const referenceMints = createRecentOnce({ freshMs: REFERENCE_MINT_FRESH_MS, maxKeys: REFERENCE_MINT_STAMPS_MAX });

function referenceMintKey(seatId: string, lineCode: string, isTest: boolean): string {
  return `${seatId}|${lineCode}|${isTest ? "test" : "live"}`;
}

/**
 * `ensureReferenceCustomers` for the two planners, the List and the visit form: a seat minted successfully in the last
 * `REFERENCE_MINT_FRESH_MS` answers with an already-settled promise, so `ensured.then(...)` starts the
 * customer read at once instead of one hop later. The first open (no stamp, or an expired one) still
 * mints BEFORE the customer read, a mint already running is joined rather than repeated, and a failed
 * mint is never remembered — the next open mints again (src/lib/phoenix-crm/server/recent-once.ts).
 */
export function ensureReferenceCustomersRecently(seat: OrgSeat, isTest: boolean): Promise<void> {
  const lineCode = seat.lineCode;
  if (!lineCode) return Promise.resolve();
  return referenceMints.run(referenceMintKey(seat.seatId, lineCode, isTest), () => mintReferenceCustomers(seat, isTest));
}

/**
 * The mint a SCREEN's read runs before it reads the customers. A test account reads the real field
 * force (`territoryForView`, owner 2026-11-09) but writes nothing real, so its read of a real
 * territory mints nothing and reads the customers already there; the territory's own people mint them
 * on their next open, exactly as before.
 */
export function ensureReferenceCustomersForView(viewer: Pick<PhoenixCrmViewer, "isTestPersona">, seat: OrgSeat, isTest: boolean): Promise<void> {
  if (viewer.isTestPersona && !isTest) return Promise.resolve();
  return ensureReferenceCustomersRecently(seat, isTest);
}

/**
 * Drop the seats' mint stamps after an app write that changes what their next mint finds — a customer
 * moved off a seat can be minted back onto it as pending — so the planner mints on its next open
 * exactly as it did before the throttle.
 */
export function forgetReferenceMints(seatIds: ReadonlyArray<string>): void {
  const prefixes = seatIds.map((seatId) => `${seatId}|`);
  referenceMints.forget((key) => prefixes.some((prefix) => key.startsWith(prefix)));
}

/**
 * The keys a PostgREST select string names — `a, b, alias:expr->path` reads `["a", "b", "alias"]` — so a
 * row the bundle function hands over whole (`to_jsonb(row.*)`, every column of the table) is cut down to
 * exactly the columns the select reads, and nothing the screens never saw reaches them. A comma inside
 * parentheses belongs to an embedded resource and never splits.
 */
export function columnKeys(select: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of select) {
    if (char === "(") depth += 1;
    else if (char === ")") depth -= 1;
    if (char === "," && depth === 0) {
      parts.push(current);
      current = "";
      continue;
    }
    current += char;
  }
  parts.push(current);
  return parts
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => part.split(":")[0].trim());
}

const CUSTOMER_KEYS = columnKeys(CUSTOMER_COLUMNS);
const PLACE_KEYS = columnKeys(PLACE_COLUMNS);

/** A row cut to `keys`; a key the row did not carry reads null, as a select of it would. */
function pickColumns(row: Row, keys: ReadonlyArray<string>): Row {
  const out: Row = {};
  for (const key of keys) out[key] = row[key] ?? null;
  return out;
}

/** What `phoenix_crm_territory_customers` answers, and what the three-read fallback folds the same way. */
export type TerritoryBundle = { customers: Row[]; places: Row[]; venues: Row[] };

export function territoryBundleOf(data: unknown): TerritoryBundle {
  const bag = record(data);
  const rows = (value: unknown): Row[] => (Array.isArray(value) ? value.map((item) => record(item)) : []);
  return { customers: rows(bag.customers), places: rows(bag.places), venues: rows(bag.venues) };
}

export type TerritoryCustomers = {
  customers: Row[];
  placesByCustomer: Map<string, ListPlace[]>;
  /**
   * The buildings these places are seated in, by venue id — the same names `loadSharedPlaceNames` reads,
   * already in hand, so the week planner, the month board and the plan save (plans.ts `venueNamesOf`)
   * need no second read of the same rows.
   */
  venueNames: Map<string, SharedPlaceNamed>;
};

export function emptyTerritoryCustomers(): TerritoryCustomers {
  return { customers: [], placesByCustomer: new Map<string, ListPlace[]>(), venueNames: new Map<string, SharedPlaceNamed>() };
}

/**
 * The one fold both doors share — the bundle function's rows and the three-read fallback's — so the two
 * cannot drift: each row cut to its select's own columns, the places grouped per customer in capture
 * order with the two venue facts the rep keeps, and the venues named.
 */
export function foldTerritoryCustomers(bundle: TerritoryBundle): TerritoryCustomers {
  const customers = bundle.customers.map((row) => pickColumns(row, CUSTOMER_KEYS));
  // Which of the buildings these places are seated in already have their timetable on file, which are
  // still waiting for the Super Admin, and what each is called.
  const boardOnFile = new Map<string, boolean>();
  const venueHeld = new Map<string, boolean>();
  const venueNames = new Map<string, SharedPlaceNamed>();
  for (const venue of bundle.venues) {
    const venueId = String(venue.id);
    boardOnFile.set(venueId, text(venue.schedule_photo_path) !== null);
    venueHeld.set(venueId, venue.status === "held");
    venueNames.set(venueId, { sharedPlaceId: venueId, name: String(venue.name), kind: kindOf(venue.kind) });
  }
  const placesByCustomer = new Map<string, ListPlace[]>();
  for (const raw of bundle.places) {
    const row = pickColumns(raw, PLACE_KEYS);
    const customerId = String(row.customer_id);
    const list = placesByCustomer.get(customerId) ?? [];
    const mapped = mapPlaceRow(row);
    const venueId = text(row.shared_place_id);
    if (venueId) {
      mapped.venueTimetableOnFile = boardOnFile.get(venueId) === true;
      mapped.venueHeld = venueHeld.get(venueId) === true;
    }
    list.push(mapped);
    placesByCustomer.set(customerId, list);
  }
  for (const list of placesByCustomer.values()) list.sort((left, right) => left.capturedAt.localeCompare(right.capturedAt));
  return { customers, placesByCustomer, venueNames };
}

/**
 * Every customer of a territory (on the list, outside it and in the Archive), with its active places.
 *
 * `onListOnly` keeps the list itself: validated, or carried over and waiting to be. `includeOutside`
 * adds the customers met outside the list and waiting to be added — the visit form offers them (a
 * second out-of-list visit to the same person), the planner deliberately does not.
 *
 * `customerIds` reads only those customers and their places, for a caller that already knows which it
 * needs — Today, whose stops are the day's planned customers and nobody else. Every other filter still
 * stands, so a planned customer who has left the list is still not on it. A list longer than
 * `CUSTOMER_IDS_READ_MAX` reads the whole territory as before: a superset, never a shorter answer.
 *
 * ONE REQUEST (2 Nov 2026, the speed root cause, Stage 2): `phoenix_crm_territory_customers`
 * (20261102040000) answers the customers, their active places and the buildings they sit in from one
 * statement with these same filters, where the reads below paid ~450 ms each at Supabase's edge — two
 * side by side and the venues in a wave of their own. Until the function is applied (PGRST202) the
 * reads stand as they were, folded by the same `foldTerritoryCustomers`.
 */
export async function loadTerritoryCustomers(
  seatId: string,
  isTest: boolean,
  options: { onListOnly?: boolean; includeOutside?: boolean; customerIds?: readonly string[] } = {},
): Promise<TerritoryCustomers> {
  const supabase = getSupabaseAdmin();
  const wanted = options.customerIds ? [...new Set(options.customerIds)] : null;
  const only = wanted && wanted.length <= CUSTOMER_IDS_READ_MAX ? wanted : null;
  if (only && only.length === 0) return emptyTerritoryCustomers();
  // On the list: validated, or carried over and waiting to be. A dropped customer is left out, and one
  // waiting outside the list only when the caller asks for him.
  const statuses = options.onListOnly ? (options.includeOutside ? ["active", "pending", "outside"] : ["active", "pending"]) : null;
  const bundle = await supabase.rpc("phoenix_crm_territory_customers", {
    p_seat_id: seatId,
    p_is_test: isTest,
    p_statuses: statuses,
    p_customer_ids: only,
  });
  if (!bundle.error) return foldTerritoryCustomers(territoryBundleOf(bundle.data));
  if (!isMissingCrmRpcError(bundle.error)) throwIfError(bundle.error);
  const [customers, places] = await Promise.all([
    fetchAllRowsKeyset<Row>(
      () => {
        let query = supabase.from("phoenix_crm_customers").select(CUSTOMER_COLUMNS).eq("seat_id", seatId).eq("is_test", isTest);
        // A "Campaign visit N" holder only files the old system's campaign visits (20261029212200): it is no
        // customer, so it is on neither the list nor the Archive.
        query = query.eq("campaign_visit_holder", false);
        if (statuses) query = query.in("status", statuses);
        if (only) query = query.in("id", only);
        return query;
      },
      { cursorColumn: "id", cursorOf: (row) => String(row.id) },
    ),
    fetchAllRowsKeyset<Row>(
      () => {
        const query = supabase.from("phoenix_crm_places").select(PLACE_COLUMNS).eq("seat_id", seatId).eq("is_test", isTest).eq("status", "active");
        return only ? query.in("customer_id", only) : query;
      },
      { cursorColumn: "id", cursorOf: (row) => String(row.id) },
    ),
  ]);
  const venueIds = [...new Set(places.map((row) => text(row.shared_place_id)).filter((id): id is string => id !== null))];
  let venues: Row[] = [];
  if (venueIds.length > 0) {
    const read = await supabase.from("phoenix_crm_shared_places").select("id, name, kind, schedule_photo_path, status").in("id", venueIds);
    throwIfError(read.error);
    venues = (read.data ?? []) as Row[];
  }
  return foldTerritoryCustomers({ customers, places, venues });
}

/**
 * Visits a customer this month, by customer id.
 *
 * `phoenix_crm_countable_visits`, never the base table. This read feeds `visitsThisMonth` — the rep's
 * own standing against his grade norm on FOUR screens (the visit form, the weekly planner, the monthly
 * planner and the List board) and, through `coverageTier`, the day's suggestions. It is a PostgREST
 * read and not one of the phoenix_crm_report_* functions, so "I moved every report to the view" does
 * not reach it; leave it on the raw table and an off-plan visit nobody has approved quietly satisfies
 * a frequency norm everywhere a rep plans.
 *
 * 🔴 IT DOES NOT ASK FOR `customer_validated`, AND MUST NOT — THIS IS THE ONE COUNT THAT IS NOT A KPI.
 * The owner's rule of 2026-10-01 is that a visit to a customer who is not validated yet counts in no
 * KPI, and the tallies and rates all filter on it now. This number is a different sentence: beside an
 * unvalidated customer every screen prints it as `pendingVisitsText` — "3 visits saved here, not
 * counting yet" — which exists precisely to tell the rep his work was SAVED while saying plainly that
 * it is not counting. Filter here and that line becomes "No visits saved here yet" about three visits
 * he really made, which is the lie the sentence was written to avoid. For a customer on the list the
 * question does not arise: `phoenix_crm_customers_active_is_validated` makes `active` and validated
 * one statement, so his standing against his grade norm is unaffected either way.
 */
export async function loadMonthVisitCounts(seatId: string, isTest: boolean, monthStart: string, through: string): Promise<Map<string, number>> {
  const rows = await fetchAllRowsKeyset<Row>(
    () =>
      getSupabaseAdmin()
        .from("phoenix_crm_countable_visits_with_history")
        .select("id, customer_id")
        .eq("seat_id", seatId)
        .eq("is_test", isTest)
        .gte("visit_date", monthStart)
        .lte("visit_date", through),
    { cursorColumn: "id", cursorOf: (row) => String(row.id) },
  );
  const counts = new Map<string, number>();
  for (const row of rows) {
    const customerId = String(row.customer_id);
    counts.set(customerId, (counts.get(customerId) ?? 0) + 1);
  }
  return counts;
}

/** The key a free-typed pharmacy name is grouped by — the same normalization the visit form suggests with. */
export function normalizePharmacyName(name: string): string {
  return collapsePharmacyName(name).toLowerCase();
}

/**
 * Every pharmacy on the seat's list, the Archive included — a match needs to know what he dropped. The
 * doctor's box (`linkNamedPharmacies`) and Add a pharmacy (`matchAddedPharmacy`) both read it.
 */
export async function loadListedPharmacies(seatId: string, isTest: boolean): Promise<ListedPharmacy[]> {
  const rows = await fetchAllRowsKeyset<Row>(
    () =>
      getSupabaseAdmin()
        .from("phoenix_crm_customers")
        .select("id, name, status")
        .eq("seat_id", seatId)
        .eq("is_test", isTest)
        .eq("list_type", PHARMACY_LIST_TYPE)
        // A pharmacy the history import put in the Archive is not one he dropped: it must not refuse his
        // Add a pharmacy, or leave a named pharmacy unfiled. Restored, it loses the mark and is listed.
        .is("imported_from_ireports360_at", null),
    { cursorColumn: "id", cursorOf: (row) => String(row.id) },
  );
  return rows.map((row) => ({ customerId: String(row.id), name: String(row.name ?? ""), status: String(row.status ?? "") }));
}

/** At most this many pharmacies are shown per doctor, most-recent first. */
const CUSTOMER_PHARMACIES_MAX = 50;

/** One visit's pharmacy feedback, as the grouping reads it. */
export type PharmacyFeedback = {
  customerId: string;
  pharmacyName: string;
  productAvailability: Record<string, ProductAvailability>;
  capturedAt: string;
  /**
   * How many visits this row stands for — 1 when absent. The List reads only the rows that can change a
   * card (phoenix_crm_customer_pharmacy_feedback) and the database carries each stored name's whole
   * count on its newest row, 0 on the others, so the count is the same as reading every visit.
   */
  visits?: number;
};

type PharmacyAggregate = {
  name: string;
  lastFeedbackAt: string;
  visits: number;
  /** product → { answer, at } so a newer visit's answer wins per product. */
  products: Map<string, { answer: ProductAvailability; at: string }>;
};

/**
 * Group a doctor's visit feedback into his pharmacies, case-insensitively: the display name is the most
 * recent spelling, each product keeps its latest Has/Doesn't-have answer, and the list is most-recent
 * first. `isPrimary` is left false here and set by the caller, which knows the pinned primary. Pure, so
 * the grouping is tested without a database.
 *
 * `max` is how many pharmacies each key keeps — a customer's card shows his 50 most recent. The
 * missing-stock board (server/insight-reports.ts) groups a whole territory's answers through this SAME
 * function, one product at a time, and passes no limit: a board that dropped the 51st pharmacy short
 * of a product would be a board quietly telling a manager it was in stock.
 */
export function groupCustomerPharmacies(feedback: PharmacyFeedback[], max: number = CUSTOMER_PHARMACIES_MAX): Map<string, CustomerPharmacy[]> {
  // Oldest first, so a more recent visit's spelling and answers overwrite earlier ones.
  const rows = [...feedback].sort((left, right) => left.capturedAt.localeCompare(right.capturedAt));

  const byCustomer = new Map<string, Map<string, PharmacyAggregate>>();
  for (const row of rows) {
    const name = row.pharmacyName.trim();
    if (!name) continue;
    const key = normalizePharmacyName(name);
    let pharmacies = byCustomer.get(row.customerId);
    if (!pharmacies) {
      pharmacies = new Map();
      byCustomer.set(row.customerId, pharmacies);
    }
    const aggregate = pharmacies.get(key) ?? { name, lastFeedbackAt: row.capturedAt, visits: 0, products: new Map() };
    aggregate.name = name;
    aggregate.lastFeedbackAt = row.capturedAt;
    aggregate.visits += row.visits ?? 1;
    for (const [product, answer] of Object.entries(row.productAvailability)) {
      aggregate.products.set(product, { answer, at: row.capturedAt });
    }
    pharmacies.set(key, aggregate);
  }

  const result = new Map<string, CustomerPharmacy[]>();
  for (const [customerId, pharmacies] of byCustomer) {
    const list: CustomerPharmacy[] = [...pharmacies.values()]
      .map((aggregate) => ({
        name: aggregate.name,
        isPrimary: false,
        lastFeedbackAt: aggregate.lastFeedbackAt,
        visits: aggregate.visits,
        products: [...aggregate.products.entries()]
          .map(([product, latest]) => ({ product, answer: latest.answer }))
          .sort((left, right) => left.product.localeCompare(right.product)),
      }))
      .sort((left, right) => right.lastFeedbackAt.localeCompare(left.lastFeedbackAt))
      .slice(0, max);
    result.set(customerId, list);
  }
  return result;
}

/** True when the database has no such function yet — a migration not applied here (PostgREST PGRST202). */
function isMissingFunction(error: unknown): boolean {
  const code = String((error as { code?: unknown } | null)?.code ?? "");
  return code === "PGRST202" || code === "42883";
}

/**
 * The pharmacies each doctor's feedback came from, from this territory's visits.
 *
 * 🔴 ONLY THE VISITS THAT CAN CHANGE A CARD (2026-10-16 Phoenix CRM performance audit). This read every
 * visit the territory ever saved that named a pharmacy — its whole history, on every open of the List.
 * phoenix_crm_customer_pharmacy_feedback returns, in the same id order, only each stored name's and each
 * answered product's earliest and latest second (and any row over the answer cap), with each name's
 * whole count on its newest row; the grouping below adds those counts. Every card — its name, last
 * feedback, count, answers and order — is the one the whole history gave; the rule is argued in the
 * migration (20261016180201) and replayed against the full grouping in
 * tests/phoenix-crm-doctor-pharmacies.test.ts. NOT bounded by date: a pharmacy named seven months ago
 * still shows, with its true count. Until the function is applied, the whole-history read answers.
 */
export async function loadCustomerPharmacies(seatId: string, isTest: boolean): Promise<Map<string, CustomerPharmacy[]>> {
  let rows: Row[];
  try {
    rows = await fetchAllRowsKeyset<Row>(
      () =>
        getSupabaseAdmin().rpc("phoenix_crm_customer_pharmacy_feedback", {
          p_seat_id: seatId,
          p_is_test: isTest,
          p_product_max: PRODUCT_AVAILABILITY_MAX,
        }),
      { cursorColumn: "id", cursorOf: (row) => String(row.id) },
    );
  } catch (error) {
    if (!isMissingFunction(error)) throw error;
    rows = await fetchAllRowsKeyset<Row>(
      () =>
        getSupabaseAdmin()
          .from("phoenix_crm_visits")
          .select("id, customer_id, pharmacy_name, product_availability, captured_at")
          .eq("seat_id", seatId)
          .eq("is_test", isTest)
          .is("archived_at", null)
          .not("pharmacy_name", "is", null),
      { cursorColumn: "id", cursorOf: (row) => String(row.id) },
    );
  }
  const feedback: PharmacyFeedback[] = [];
  for (const row of rows) {
    const name = text(row.pharmacy_name);
    if (!name) continue;
    feedback.push({
      customerId: String(row.customer_id),
      pharmacyName: name,
      productAvailability: parseProductAvailability(row.product_availability),
      capturedAt: String(row.captured_at),
      // The whole-history read carries no weight: each of its rows is one visit.
      visits: row.visits === undefined || row.visits === null ? 1 : Number(row.visits),
    });
  }
  return groupCustomerPharmacies(feedback);
}

type ReferenceRow = {
  seat_id: string;
  source_hr_id: string;
  source_is_current: boolean;
  contact_crm_id: number;
  list_type: PhoenixCrmListType;
  grade: PhoenixCrmGrade | null;
  name: string;
  speciality: string | null;
  address: string | null;
  city: string | null;
  zone: string | null;
  brick_id: string | null;
  last_visited_on: string | null;
  customer_id: string | null;
  state: ReferenceState;
};

/**
 * The seat's live iReports360 list — AM, PM and, since 2026-10-02, the rep's PHARMACIES
 * (`supabase/migrations/20261002150353_phoenix_crm_pharmacy_reference.sql`).
 *
 * 🔴 A WHOLESALER IS FILTERED HERE, AND IT HAS TO BE HERE RATHER THAN IN THE SQL. A makhzan is never
 * shown as a candidate nor validated as a venue (`AGENTS.md` §4.1, owner 2026-09-22, "never never
 * never"), and the test for one is `wholesaler-venue-guard`, which reuses the monthly closing's own
 * name primitives so the two can never disagree and every owner pharmacy-override applies
 * automatically. Re-stating those rules in SQL would be a second answer that drifts, so the
 * reference function deliberately does not try, and this read is the one door they all come through.
 *
 * Only PHARMACY rows are tested. The rule is about a warehouse posing as a shop; running a
 * warehouse-name test over doctors would drop a clinic whose name merely reads like one, and no
 * owner ruling asks for that. Measured on production the day it shipped: of 1,930 vendor pharmacies,
 * **0 are hard-blocked** and 6 carry the ambiguous فارما word — the guard FLAGS those for a human
 * rather than refusing them, which is why only the certain half is filtered and the suspected half
 * travels on.
 */
export async function loadReference(seatId: string, isTest: boolean): Promise<ReferenceRow[]> {
  const rows = await rpcAll<ReferenceRow>(getSupabaseAdmin(), "phoenix_crm_seat_reference", { p_seat_ids: [seatId], p_is_test: isTest }, [
    "list_type",
    "contact_crm_id",
  ]);
  return withoutCertainWholesalers(rows);
}

/** The wholesaler rule above, in the one place both reads of the seat's reference go through. */
function withoutCertainWholesalers(rows: ReferenceRow[]): ReferenceRow[] {
  return rows.filter((row) => !(isPharmacyListType(row.list_type) && isCertainWholesalerVenue(row.name)));
}

/**
 * ONE contact's entry on the seat's reference — the first `loadReference` would hold for him, in its
 * own order, after the same wholesaler rule — without carrying the whole territory's list to the app
 * (2026-10-16 Phoenix CRM performance audit). The function still answers for the seat; only his rows
 * travel.
 */
async function loadReferenceEntry(seatId: string, isTest: boolean, contactCrmId: number): Promise<ReferenceRow | null> {
  const { data, error } = await getSupabaseAdmin()
    .rpc("phoenix_crm_seat_reference", { p_seat_ids: [seatId], p_is_test: isTest })
    .eq("contact_crm_id", contactCrmId)
    .order("list_type", { ascending: true });
  if (error) throw toQueryError(error);
  return withoutCertainWholesalers((data ?? []) as ReferenceRow[])[0] ?? null;
}

/**
 * Where each customer NOT VALIDATED YET among `customers` sits, keyed by customer id — what the plan
 * board shows in the place a validated customer's clinic would fill (owner, 2026-09-30).
 *
 * The brick and its area come from `loadBrickNames`, i.e. the sales master, which agrees with the
 * organogram on every area name. iReports360's own `zone` and `city` are NOT read: they are a different
 * vocabulary that disagrees with the organogram on 37 of 39 areas (see `PlannerReference`). Only its
 * `address` — the town — is carried over.
 */
export async function loadPlannerReferences(seatId: string, isTest: boolean, customers: ReadonlyArray<Row>): Promise<Map<string, PlannerReference>> {
  const pending = customers.filter((row) => row.status === "pending" && numberOrNull(row.reference_contact_crm_id) !== null);
  const references = new Map<string, PlannerReference>();
  if (pending.length === 0) return references;
  const reference = await loadReference(seatId, isTest);
  const byContact = new Map(reference.map((row) => [Number(row.contact_crm_id), row]));
  // Only the bricks of the entries asked about (2026-10-16 performance audit): the loop below reads no
  // other, and a whole territory's reference holds hundreds where Today asks about a handful.
  const matched = pending.map((row) => byContact.get(Number(row.reference_contact_crm_id))).filter((entry): entry is ReferenceRow => Boolean(entry));
  const brickMeta = await loadBrickNames(matched.map((entry) => entry.brick_id).filter((brickId): brickId is string => Boolean(brickId)));
  for (const row of pending) {
    const entry = byContact.get(Number(row.reference_contact_crm_id));
    if (!entry) continue;
    const meta = entry.brick_id ? brickMeta.get(entry.brick_id) : undefined;
    references.set(String(row.id), { brick: meta?.brickName ?? null, area: meta?.areaName ?? null, address: entry.address });
  }
  return references;
}

export type SeatReadiness = ReadinessSummary & { seatId: string; readyAt: string | null };

/**
 * Real readiness for many territories in one call. With markReady, a complete territory is stamped ready once.
 * The answer holds every territory asked about, or the call throws: a territory the database did not
 * answer for is never read as ready (or as anything else).
 */
export async function loadReadiness(seatIds: string[], markReady = false): Promise<Map<string, SeatReadiness>> {
  const readiness = new Map<string, SeatReadiness>();
  const asked = [...new Set(seatIds)];
  // FOUR CHUNKS AT A TIME (2026-10-16 Phoenix CRM performance audit). Each chunk is a whole reference
  // computation for 150 territories, and the company-wide boards asked them one after another. The
  // answers are folded in chunk order, exactly as the loop did, so the map reads the same.
  const answers = await mapWithConcurrency(chunk(asked, 150), 4, async (part) => {
    const { data, error } = await getSupabaseAdmin().rpc("phoenix_crm_seat_readiness", { p_seat_ids: part, p_mark_ready: markReady });
    throwIfError(error);
    return (data ?? []) as Row[];
  });
  for (const rows of answers) {
    for (const row of rows) {
      const total = Number(row.reference_total ?? 0);
      const validated = Number(row.validated_count ?? 0);
      const dropped = Number(row.dropped_count ?? 0);
      const dropPending = Number(row.drop_pending_count ?? 0);
      const open = Number(row.open_count ?? 0);
      readiness.set(String(row.seat_id), {
        seatId: String(row.seat_id),
        total,
        validated,
        dropped,
        dropPending,
        open,
        // Measured once: a territory stamped ready stays ready when new reference customers appear later.
        // A territory with no reference list is ready but never stamped, so a list that reaches it later
        // (a new rep's first iReports360 list) is finished before planning.
        ready: Boolean(text(row.ready_at)) || (open === 0 && dropPending === 0),
        readyAt: text(row.ready_at),
      });
    }
  }
  const unanswered = asked.filter((seatId) => !readiness.has(seatId));
  if (unanswered.length > 0) {
    throw new Error(`phoenix_crm_seat_readiness answered no row for ${unanswered.length} of ${asked.length} territories`);
  }
  return readiness;
}

/**
 * `loadReadiness` for a DISPLAY board — the Team tab, the Needs you board, the exceptions screen and the
 * adoption report — served from a copy up to a minute old, keyed by the exact territory set
 * (src/lib/phoenix-crm/server/readiness-reuse.ts). Same contract: every territory asked about, or it
 * throws, and a failed read is never kept. A write that changes what a list counts drops the copy at the
 * write door. Never for the save stamp, the digest, or anything that decides.
 */
export async function loadReadinessShared(seatIds: string[]): Promise<Map<string, SeatReadiness>> {
  const asked = [...new Set(seatIds)].sort();
  if (asked.length === 0) return new Map();
  const { rows } = await getOrLoadShared<SeatReadiness>(
    READINESS_SHARED_COPY,
    asked.join(","),
    async () => [...(await loadReadiness(asked)).values()],
    READINESS_SHARED_LIMITS,
  );
  const readiness = new Map((rows ?? []).map((row) => [row.seatId, row]));
  if (asked.some((seatId) => !readiness.has(seatId))) {
    throw new Error("The shared readiness copy did not hold every territory asked about");
  }
  return readiness;
}

/**
 * The day ONE territory was stamped ready, or null — the only figure the List takes from readiness.
 *
 * WHY NOT `loadReadiness` (2026-10-16 Phoenix CRM performance audit). The List counts its reference
 * states itself, off the reference it has already read, and used the readiness call for nothing but
 * `ready_at`. Without `p_mark_ready` that call returns `coalesce(t.ready_at, m.ready_at)` where `m`
 * (the rows it stamps) is empty, so its `ready_at` IS this table's — yet it computed the whole seat
 * reference a second time to get there. Same row, same value, one primary-key read.
 */
async function loadStoredReadyAt(seatId: string): Promise<string | null> {
  const { data, error } = await getSupabaseAdmin().from("phoenix_crm_territory_readiness").select("ready_at").eq("seat_id", seatId).maybeSingle();
  throwIfError(error);
  return text((data as Row | null)?.ready_at);
}

function requestKindOf(value: unknown): PhoenixCrmRequestKind {
  return value === "drop" || value === "add" || value === "restore" ? value : "grade";
}

/** The people a request row names, for one names read. */
export function requestPeople(rows: ReadonlyArray<Row>): Array<string | null> {
  return rows.flatMap((row) => [
    text(row.requested_by_hr_id),
    text(row.decided_by_hr_id),
    text(row.manager_decided_by_hr_id),
    text(row.returned_by_hr_id),
  ]);
}

export function mapRequestRow(row: Row, names: ReadonlyMap<string, string>): ListRequest {
  const dropReason = text(row.drop_reason);
  const kind = requestKindOf(row.kind);
  const status = String(row.status) as PhoenixCrmRequestStatus;
  // With the rep, the stored stage is 'rep'; the request's `stage` then reads the step it returns to, so
  // the screens that group by step keep working, and `withRep` is what stops anyone approving it.
  const withRep = status === "pending" && isWithRep(row.stage);
  const stage = withRep ? stageAfterReturn(kind, row.returned_from_stage) : status === "pending" && isRequestStage(row.stage) ? row.stage : null;
  const managerBy = text(row.manager_decided_by_hr_id);
  const returnedBy = text(row.returned_by_hr_id);
  return {
    requestId: String(row.id),
    kind,
    status,
    customerId: text(row.customer_id),
    referenceContactCrmId: numberOrNull(row.reference_contact_crm_id),
    customerName: String(row.customer_name),
    listType: parseListType(row.list_type),
    currentGrade: parseGrade(row.current_grade),
    proposedGrade: parseGrade(row.proposed_grade),
    dropReason,
    dropReasonLabel: dropReasonLabel(dropReason),
    note: text(row.note),
    requestedByName: nameOf(names, text(row.requested_by_hr_id)),
    requestedAt: String(row.requested_at),
    // The Administrator is named by his title, never by name and never as HR (owner, 2026-10-08).
    decidedByName: text(row.decided_by_hr_id)
      ? personKey(text(row.decided_by_hr_id)) === personKey(PHOENIX_CRM_ADMINISTRATOR_HR_ID)
        ? "The Administrator"
        : nameOf(names, text(row.decided_by_hr_id))
      : null,
    decidedAt: text(row.decided_at),
    decisionNote: text(row.decision_note),
    kindLabel: requestKindLabel(kind),
    stage,
    stageLabel: withRep ? WITH_REP_LABEL : requestStageLabel(stage),
    approvedGrade: parseGrade(row.approved_grade),
    potentialGrade: parsePotentialGrade(row.potential_grade),
    managerDecision:
      managerBy && text(row.manager_decided_at)
        ? { byName: nameOf(names, managerBy), at: String(row.manager_decided_at), note: text(row.manager_note) }
        : null,
    canDecide: false,
    customerKey: text(row.customer_id) ?? (text(row.reference_contact_crm_id) ? `reference:${text(row.seat_id)}:${text(row.reference_contact_crm_id)}` : null),
    withRep,
    returnNote: text(row.return_note),
    returnedByName: returnedBy
      ? personKey(returnedBy) === personKey(PHOENIX_CRM_ADMINISTRATOR_HR_ID)
        ? "The Administrator"
        : nameOf(names, returnedBy)
      : null,
    returnedAt: text(row.returned_at),
    repReply: text(row.rep_reply),
    repliedAt: text(row.replied_at),
    canReturn: false,
    placeCheckHold: null,
    placeCheckHoldAsAdministrator: null,
    sameNameOnSeat: null,
  };
}

/**
 * What the viewer may do with a request on this seat: decide it, or return it for a comment. One place,
 * so the List and the Team tab can never disagree. A request with the rep reads `canDecide: false`, so
 * no Approve or Refuse is drawn on it and the bulk drop cannot pick it; the database refuses an approval
 * of it too (`request_with_rep`). The Administrator's decline does not depend on this and still works.
 */
export function requestRights(
  viewer: PhoenixCrmViewer,
  seat: OrgSeat,
  isTest: boolean,
  request: Pick<ListRequest, "kind" | "status" | "stage" | "withRep">,
): { canDecide: boolean; canReturn: boolean } {
  const pending = request.status === "pending";
  const canDecide = pending && !request.withRep && canDecideListRequest(viewer, seat, isTest, request.stage);
  const canReturn = canReturnForComment({
    kind: request.kind,
    status: request.status,
    stage: request.stage,
    withRep: request.withRep,
    canDecide,
    hasReviewer: territoryReviewer(viewer.org, seat.seatId) !== null,
    asAdministrator: canOverrideDecision(viewer, isTest),
  });
  return { canDecide, canReturn };
}

/** SFE's step of an add or a bring-back admits the customer, so it waits while his place is on Place checks. */
export function awaitsPlaceCheck(request: { kind: PhoenixCrmRequestKind; stage: PhoenixCrmRequestStage | null; customerId: string | null }): boolean {
  return request.stage === "sfe" && (request.kind === "add" || request.kind === "restore") && Boolean(request.customerId);
}

/**
 * Sets `placeCheckHold` on every waiting request the viewer would approve at SFE's step while its
 * customer's place is still with Place checks — the same test `decideListRequest` refuses on, asked
 * before the press. The SFE Manager pressed Approve on seventeen held adds between 25 and 29 Oct and was
 * refused each time (System Audit, 2026-10-31). Only whoever decides the step reads it, never the rep
 * (Golden Rule #1). A failed read leaves every card as it was: the server still refuses.
 *
 * The sentence names what held the place, read from the review itself (owner, 9 Dec 2026: every card said
 * "Google Maps could not confirm" on a night Google had held none of them). The Administrator's card reads
 * its own wording of the same hold, `placeCheckHoldAsAdministrator`, because it keeps its Approve.
 */
export async function withPlaceCheckHolds<T extends ListRequest>(viewer: PhoenixCrmViewer, isTest: boolean, requests: T[]): Promise<T[]> {
  const override = canOverrideDecision(viewer, isTest);
  const asked = requests.filter((request) => request.status === "pending" && !request.withRep && (request.canDecide || override) && awaitsPlaceCheck(request));
  if (asked.length === 0) return requests;
  let held: Map<string, PlaceHold>;
  try {
    held = await pendingLocationReviewCustomers(asked.map((request) => request.customerId as string));
  } catch (error) {
    logError("Phoenix CRM list: the Place checks holds could not be read", { error, labels: { event: "phoenix_crm_place_check_holds_failed" } });
    return requests;
  }
  if (held.size === 0) return requests;
  const reader = placeHoldReader(viewer);
  const askedSet = new Set<T>(asked);
  return requests.map((request) => {
    const hold = askedSet.has(request) ? held.get(request.customerId as string) : undefined;
    if (!hold) return request;
    return {
      ...request,
      placeCheckHold: placeHoldSentence(hold, reader),
      placeCheckHoldAsAdministrator: override ? placeHoldSentence(hold, "administrator") : null,
    };
  });
}

/**
 * Who the hold is worded for at the step itself: whoever may decide the place is sent to the Place checks
 * page by name; anyone else is told the request waits for that decision.
 */
function placeHoldReader(viewer: PhoenixCrmViewer): PlaceHoldReader {
  return canDecideValidationReviews(viewer) ? "decides_place" : "waits";
}

/**
 * Sets `sameNameOnSeat` on every waiting add the viewer decides (or overrides) whose name key matches another
 * customer of the same kind on that territory, on the list, waiting outside it or waiting to be validated — the
 * set the door's own same-name check reads. The rep's "a different person" press was never saved, so the
 * deciders now read the match from the list itself (sweep of 11 Nov 2026). A failed read leaves every card as it
 * was: it is a warning, never a gate.
 */
export async function withSameNameMatches<T extends ListRequest & { seatId?: string }>(
  viewer: PhoenixCrmViewer,
  isTest: boolean,
  seatOf: (request: T) => string | null,
  requests: T[],
): Promise<T[]> {
  const override = canOverrideDecision(viewer, isTest);
  const asked = requests.filter(
    (request) => request.kind === "add" && request.status === "pending" && !request.withRep && (request.canDecide || override) && seatOf(request),
  );
  if (asked.length === 0) return requests;
  const seats = [...new Set(asked.map((request) => seatOf(request) as string))];
  let byKey: Map<string, Array<{ id: string; name: string }>>;
  try {
    byKey = new Map();
    for (const part of chunk(seats, 50)) {
      const { data, error } = await getSupabaseAdmin()
        .from("phoenix_crm_customers")
        .select("id, seat_id, list_type, name")
        .in("seat_id", part)
        .eq("is_test", isTest)
        .in("status", ["active", "pending", "outside"]);
      throwIfError(error);
      for (const row of (data ?? []) as Row[]) {
        const key = customerNameKey(text(row.name));
        if (!key) continue;
        const slot = `${String(row.seat_id)}|${String(row.list_type)}|${key}`;
        byKey.set(slot, [...(byKey.get(slot) ?? []), { id: String(row.id), name: String(row.name) }]);
      }
    }
  } catch (error) {
    logError("Phoenix CRM list: the same-name matches could not be read", { error, labels: { event: "phoenix_crm_same_name_matches_failed" } });
    return requests;
  }
  const askedSet = new Set<T>(asked);
  return requests.map((request) => {
    if (!askedSet.has(request)) return request;
    const key = customerNameKey(request.customerName);
    const others = (byKey.get(`${seatOf(request)}|${request.listType}|${key}`) ?? []).filter((match) => match.id !== request.customerId);
    return others.length > 0 ? { ...request, sameNameOnSeat: others.map((match) => match.name) } : request;
  });
}

export const REQUEST_COLUMNS =
  "id, seat_id, kind, status, stage, customer_id, reference_contact_crm_id, customer_name, list_type, current_grade, proposed_grade, " +
  "approved_grade, potential_grade, drop_reason, note, requested_by_hr_id, requested_at, manager_decided_by_hr_id, manager_decided_at, " +
  "manager_note, decided_by_hr_id, decided_at, decision_note, is_test, return_note, returned_by_hr_id, returned_at, returned_from_stage, rep_reply, replied_at";

/** Waiting requests, and the ones decided lately, for some territories. */
export async function loadRequestRows(
  seatIds: string[],
  isTest: boolean,
  options: { pendingOnly?: boolean; rows?: ReadonlyArray<Row> } = {},
): Promise<Row[]> {
  // The Team tab's one call (team-board-rows.ts) already holds the waiting rows, in this read's chunk order.
  if (options.rows && options.pendingOnly) {
    return [...options.rows].sort((left, right) => String(right.requested_at).localeCompare(String(left.requested_at)));
  }
  const since = new Date(Date.now() - DECIDED_REQUESTS_DAYS * 86400000).toISOString();
  // Four chunks at a time, folded in chunk order (2026-10-16 performance audit): the rows, and so the
  // stable sort below, are exactly what the one-at-a-time loop produced.
  const pages = await mapWithConcurrency(chunk([...new Set(seatIds)], 100), 4, (part) =>
    fetchAllRowsKeyset<Row>(
      () => {
        let query = getSupabaseAdmin().from("phoenix_crm_list_requests").select(REQUEST_COLUMNS).in("seat_id", part).eq("is_test", isTest);
        query = options.pendingOnly ? query.eq("status", "pending") : query.or(`status.eq.pending,decided_at.gte.${since}`);
        return query;
      },
      { cursorColumn: "id", cursorOf: (row) => String(row.id) },
    ),
  );
  const rows: Row[] = pages.flat();
  return rows.sort((left, right) => String(right.requested_at).localeCompare(String(left.requested_at)));
}

/**
 * How far back the reference plans are read for the "usually planned" column. Four months: long
 * enough that a doctor planned in week 4 only has had several chances to appear, short enough that a
 * pattern the rep abandoned in the spring is not read back to him as current.
 */
const PLAN_PATTERN_MONTHS = 4;

/** "2026-09-30" minus N whole months, as the first of that month. Arithmetic on the parts, so no
 * timezone can shift it: these are calendar months, not instants. */
function monthsBack(isoDay: string, months: number): string {
  const [year, month] = isoDay.split("-").map(Number);
  const shifted = year * 12 + (month - 1) - months;
  return `${String(Math.floor(shifted / 12)).padStart(4, "0")}-${String((shifted % 12) + 1).padStart(2, "0")}-01`;
}

export async function loadTerritoryList(viewer: PhoenixCrmViewer, seatId: unknown, test: unknown): Promise<TerritoryListView> {
  const { seat, isTest } = territoryForView(viewer, seatId, readTestFlag(test));
  const monthStart = monthStartOf(viewer.cairoToday);

  // 🔴 ONE WAVE, BESIDE THE MINT (2026-10-16 Phoenix CRM performance audit — the visit form's own
  // pattern, loadVisitForm). The List waited for the reference mint before it read anything at all.
  // Only two reads depend on the mint: the reference (whose `customer_id` it fills in) and the customer
  // list (which it adds to). Nothing else here can name a customer minted a moment ago — he has no
  // request, no visit, no pharmacy feedback, no validation check and no comment yet, and the mint
  // writes nothing but customers and their list events. So every other read starts BESIDE the mint,
  // and the mint's own failure is still the one that surfaces, first, exactly as when it ran alone.
  // Since 1 Nov 2026 it is the planners' throttled mint: a seat minted in the last five minutes skips it.
  const ensured = ensureReferenceCustomersForView(viewer, seat, isTest);
  const referenceRead = ensured.then(() => loadReference(seat.seatId, isTest));
  const customersRead = ensured.then(() => loadTerritoryCustomers(seat.seatId, isTest));
  const requestRowsRead = loadRequestRows([seat.seatId], isTest);

  // 🔴 WHO ELSE CARRIES THESE CUSTOMERS (owner, 2026-09-30: "if a doctor is shared between this rep
  // and another rep, it was highlighted"). Answered against the iReports360 roster, because only a
  // company-wide read can see the other rep's row — Phoenix CRM's own tables hold one territory.
  //
  // It NEVER takes the List down with it. A vacant territory has no rep to compare against, a test
  // world has no iReports360 rows at all, and the mirror can be missing entirely on a fresh
  // environment; every one of those is an ordinary answer of "nobody", not a failure to report. A
  // highlight is a nicety; the list itself is the page.
  //
  // 🔴 STARTED HERE, BESIDE THE NAMES AND THE BRICK NAMES, NOT AFTER THEM (2026-10-01, "slow to
  // transfer between page and page", Phoenix CRM first). All three need only what the wave answers —
  // the mirror reads the reference contact behind each customer and the seat's occupant — so awaiting
  // them in turn made the List as slow as the three added together. Since 2026-10-16 they start the
  // moment the CUSTOMER LIST lands, not after the whole wave (the pharmacy and request reads among
  // it). The keys are the same set as before; the order they are read in changes nothing, since every
  // answer is per contact.
  // `occupantHrId`, not `repHrId` — OrgSeat has no such field, and reading one that does not exist
  // made this whole block silently unreachable: no sharing, no check-in point, and no error to see.
  // NOT gated on `isTest`. Both reads key on the REAL iReports360 contact behind a customer
  // (`referenceContactCrmId`) and on the seat's real occupant, so they answer the same in a test
  // world as in the real one — and gating them out made the whole feature invisible to the one
  // account it would be tried on, since a TEST- login always reads as the test world.
  //
  // 🔴 AND WHERE EACH DOCTOR ACTUALLY IS, averaged from the check-ins the reps have already taken on
  // him (owner, 2026-09-30). Both questions are answered against the same mirror, so they are asked
  // together rather than one page load apart.
  // 🔴 AND WHEN HE IS USUALLY PLANNED, off the same mirror (owner, 2026-09-30: "based on the
  // reference weekly plans from iReports360, tell him you are visiting this doctor Sunday and Tuesday
  // in the first and the fourth week"). Four months of plan dates: long enough that a week-4-only
  // doctor has had chances to appear, short enough that a pattern abandoned in the spring is not read
  // back to him as current.
  const occupantHrId = seat.occupantHrId;
  const mirrorReads = customersRead.then(({ customers }) => {
    const sharedKeys = customers
      .map((row) => numberOrNull(row.reference_contact_crm_id))
      .filter((id): id is number => typeof id === "number");
    return occupantHrId && sharedKeys.length > 0
      ? Promise.all([
          loadSharedCustomersFor(sharedKeys, occupantHrId),
          loadObservedPointsFor(sharedKeys),
          loadPlanDatesFor(sharedKeys, monthsBack(viewer.cairoToday, PLAN_PATTERN_MONTHS)),
          loadVisitHistoryFor(sharedKeys),
        ])
      : null;
  });
  // Handled the moment it starts, because it is awaited only once the names are in: a failure landing
  // while they load would otherwise be an UNHANDLED rejection. The `await` below still receives it,
  // and logs it exactly as before. (A failure of the customer list itself fails the wave below first.)
  mirrorReads.catch(() => undefined);

  // 🔴 WHERE A CURATED CUSTOMER COULD GO (owner, 2026-10-06). Resolved only for the SFE Manager and
  // the Super Admin, and the occupants' names ride in the SAME batched read as this seat's own people:
  // one query for ~74 names rather than a second round trip, and nothing at all for every other
  // viewer, whose payload stays byte-for-byte what it was.
  const canCurate = canCurateList(viewer, seat, isTest);
  const targetSeats = canCurate
    ? viewer.scopeTerritories.filter((entry) => entry.seatId !== seat.seatId && Boolean(entry.lineCode))
    : [];

  const wave = Promise.all([
    referenceRead,
    customersRead,
    requestRowsRead,
    loadMonthVisitCounts(seat.seatId, isTest, monthStart, viewer.cairoToday),
    loadCustomerPharmacies(seat.seatId, isTest),
    // The stamped day only — the List counts the reference states itself (loadStoredReadyAt).
    isTest ? Promise.resolve(null) : loadStoredReadyAt(seat.seatId),
    loadLocationChecks(seat.seatId, isTest),
    // The comments somebody chose to show this territory's rep. Rep-visible only, in the query.
    loadRepVisiblePlaceNotes(seat.seatId, isTest),
    loadRepVisibleBuildingNotes(seat.seatId, isTest),
    // The people named on the page, the moment the three reads that name them land.
    Promise.all([requestRowsRead, customersRead, referenceRead]).then(([requestRows, { customers }, reference]) =>
      loadPeopleNames([
        ...territoryPeople(viewer.org, [seat]),
        ...requestPeople(requestRows),
        ...customers.map((row) => text(row.validated_by_hr_id)),
        // The rep who pinned a pharmacy — shown by NAME beside the pin, never his HR id (AGENTS.md §4).
        ...customers.map((row) => text(row.pharmacy_pin_captured_by_hr_id)),
        ...targetSeats.map((entry) => entry.occupantHrId),
        reference[0]?.source_hr_id ?? null,
      ]),
    ),
    // The name and area of every brick iReports360 carries a reference customer in — so a pending
    // customer groups under his known brick rather than an amber "not yet mapped" heading. It needs the
    // reference alone, so it starts the moment the reference lands.
    referenceRead.then((reference) => loadBrickNames(reference.map((row) => row.brick_id).filter((brickId): brickId is string => Boolean(brickId)))),
    // 🔴 WHICH DOCTORS STILL NEED A POTENTIAL (owner, 17 Dec 2026, "Potential not filled"): the dashboard's own stage,
    // for the validated PM doctors only. A failure leaves the List whole and the potential filter away — never a
    // list in which every doctor reads "not filled".
    customersRead.then(({ customers }) =>
      loadListPotentialStages(
        seat.seatId,
        isTest,
        customers.filter((row) => row.list_type === "PM" && row.status === "active").map((row) => String(row.id)),
      ).catch((error: unknown) => {
        logError("Phoenix CRM list: the customer potential stages could not be read", { error, labels: { event: "phoenix_crm_list_potential_failed" }, context: { seatId: seat.seatId } });
        return new Map<string, PotentialStage>();
      }),
    ),
  ]);
  // Handled at once: if the mint fails, `await ensured` below throws its error and the wave is dropped.
  wave.catch(() => undefined);
  await ensured;
  const [
    reference,
    { customers, placesByCustomer },
    requestRows,
    visitCounts,
    pharmaciesByCustomer,
    storedReadyAt,
    locationChecks,
    repNotes,
    buildingNotes,
    names,
    referenceBrickMeta,
    potentialStages,
  ] = await wave;
  // A comment on a building sits on the card of every customer seated there, beside his own.
  for (const [customerId, notes] of buildingNotes.byCustomer) repNotes.set(customerId, [...(repNotes.get(customerId) ?? []), ...notes]);
  const heldRequests = await withPlaceCheckHolds(
    viewer,
    isTest,
    requestRows.map((row) => {
      const request = mapRequestRow(row, names);
      return { ...request, ...requestRights(viewer, seat, isTest, request) };
    }),
  );
  // An add whose name is on the territory already says so to whoever decides it (`withSameNameMatches`).
  const requests = await withSameNameMatches(viewer, isTest, () => seat.seatId, heldRequests);
  const pendingByCustomer = new Map<string, Partial<Record<PhoenixCrmRequestKind, ListRequest>>>();
  const pendingDropByContact = new Map<number, ListRequest>();
  for (const request of requests) {
    if (request.status !== "pending") continue;
    if (request.customerId) {
      const entry = pendingByCustomer.get(request.customerId) ?? {};
      entry[request.kind] = request;
      pendingByCustomer.set(request.customerId, entry);
    } else if (request.kind === "drop" && request.referenceContactCrmId !== null) {
      pendingDropByContact.set(request.referenceContactCrmId, request);
    }
  }

  const referenceByContact = new Map(reference.map((row) => [Number(row.contact_crm_id), row]));

  const listCustomers: ListCustomer[] = customers.map((row) => {
    const customerId = String(row.id);
    const listType: PhoenixCrmListType = parseListType(row.list_type);
    const grade = parseGrade(row.grade);
    const visits = visitCounts.get(customerId) ?? 0;
    // A pharmacy carries no grade target, so there is nothing to ask for and nothing to show.
    const doctorType = doctorListType(row.list_type);
    const target = doctorType === null ? null : gradeTarget(viewer.config.settings, doctorType, grade);
    const pending = pendingByCustomer.get(customerId);
    // His validation check and, where the last one was turned down, the one sentence about his photo.
    const check = locationChecks.get(customerId) ?? null;
    const droppedReason = text(row.dropped_reason);
    const validatedBy = text(row.validated_by_hr_id);
    const contactCrmId = numberOrNull(row.reference_contact_crm_id);
    const referenceRow = contactCrmId === null ? undefined : referenceByContact.get(contactCrmId);
    const primaryPharmacyName = text(row.primary_pharmacy_name);
    const primaryKey = primaryPharmacyName ? normalizePharmacyName(primaryPharmacyName) : null;
    const pharmacies = (pharmaciesByCustomer.get(customerId) ?? [])
      .map((pharmacy) => ({ ...pharmacy, isPrimary: primaryKey !== null && normalizePharmacyName(pharmacy.name) === primaryKey }))
      .sort((left, right) => Number(right.isPrimary) - Number(left.isPrimary) || right.lastFeedbackAt.localeCompare(left.lastFeedbackAt));
    const status = customerStatusOf(row.status);
    const origin = row.origin === "new" ? "new" : "reference";
    const validatedAt = text(row.validated_at);
    const intakeTimings = mapTimings(row.intake_timings);
    return {
      customerId,
      listType,
      name: String(row.name),
      customerType: text(row.customer_type),
      speciality: text(row.speciality),
      kindMissing: customerKindMissing({ customerType: text(row.customer_type), speciality: text(row.speciality), listType }),
      grade,
      origin,
      referenceContactCrmId: contactCrmId,
      contactCrmId: contactCrmId ?? numberOrNull(row.own_contact_crm_id),
      needsFullName: doctorNeedsFullName({
        listType: row.list_type,
        origin: row.origin,
        status: row.status,
        name: row.name,
        fullNameHeld: row.full_name_held,
      }),
      status,
      section: listSectionOf({ status, origin, validatedAt, listType: row.list_type }),
      potentialGrade: parsePotentialGrade(row.potential_grade),
      potentialStage: potentialStages.get(customerId) ?? null,
      validatedAt,
      validatedByName: validatedBy ? nameOf(names, validatedBy) : null,
      reference: referenceRow
        ? {
            address: referenceRow.address,
            city: referenceRow.city,
            zone: referenceRow.zone,
            lastVisitedOn: referenceRow.last_visited_on,
            brickId: referenceRow.brick_id,
            brickName: referenceRow.brick_id ? (referenceBrickMeta.get(referenceRow.brick_id)?.brickName ?? null) : null,
            areaName: referenceRow.brick_id ? (referenceBrickMeta.get(referenceRow.brick_id)?.areaName ?? null) : null,
          }
        : null,
      // What the SFE wrote for the rep when he loaded this list from a sheet. Null for every customer
      // who did not arrive that way, which is nearly all of them.
      intake:
        text(row.intake_where) || text(row.intake_note) || intakeTimings.length
          ? { note: text(row.intake_note), where: text(row.intake_where), timings: intakeTimings.length ? intakeTimings : null }
          : null,
      droppedReason: archiveReasonLabel(droppedReason) ?? dropReasonLabel(droppedReason) ?? droppedReason,
      droppedNote: text(row.dropped_note),
      statusChangedAt: String(row.status_changed_at),
      places: placesByCustomer.get(customerId) ?? [],
      visitsThisMonth: visits,
      target,
      tier: coverageTier(visits, target),
      pendingGradeRequestId: pending?.grade?.requestId ?? null,
      pendingGrade: pending?.grade?.proposedGrade ?? null,
      pendingDropRequestId: pending?.drop?.requestId ?? null,
      waiting: Object.values(pending ?? {}).map((request) => ({
        requestId: request.requestId,
        kind: request.kind,
        stage: request.stage,
        stageLabel: request.stageLabel,
      })),
      // A turned-down check matters only while he still waits to be validated; once validated it is history.
      locationCheck: ((state) => (state === "not_confirmed" && status !== "pending" ? null : state))(check?.state ?? null),
      // 🔴 THE SAME ONE-LINER, DELIBERATELY: both of these are "while he still waits". Since the
      // validation audit of 14 Nov 2026 the door, the review's approval, the trusted point, the take-back
      // and the building's settle clear `reopened_at` when they validate him; four other writers still do
      // not (docs/phoenix-crm-shared-places.md, "Left as it is"), so the LIST keeps not carrying the stamp
      // once the customer is validated again, whatever the row holds.
      reopenedAt: status === "pending" ? text(row.reopened_at) : null,
      validateAgainReason: status === "pending" ? (check?.reason ?? null) : null,
      // Unlike the two lines above, a comment is NOT "while he still waits": it was written to him
      // about this customer and it stays readable after the place is validated. Nothing clears it.
      notes: repNotes.get(customerId) ?? [],
      primaryPharmacyName,
      phone: text(row.phone),
      pharmacyPin: mapPharmacyPin(row, names),
      pharmacies,
      sharedWith: null,
      observed: null,
      planPattern: null,
      referenceHistory: null,
    };
  });
  listCustomers.sort((left, right) => left.listType.localeCompare(right.listType) || left.name.localeCompare(right.name));

  // The mirror reads started beside the names above; a highlight they cannot give leaves the list whole.
  // Null when there is nobody to compare against (no occupant, or no reference customer on the list).
  try {
    const mirror = await mirrorReads;
    if (mirror) {
      const [sharedByContact, observedByContact, planDatesByContact, historyByContact] = mirror;
      for (const customer of listCustomers) {
        if (customer.referenceContactCrmId === null) continue;
        const shared = sharedByContact.get(customer.referenceContactCrmId) ?? null;
        customer.sharedWith = shared && shared.length > 0 ? shared : null;
        const point = observedByContact.get(customer.referenceContactCrmId) ?? null;
        customer.observed = point ? { address: point.address, at: point.at, agreed: point.agreed, lat: point.lat, lon: point.lon, total: point.total } : null;
        const pattern = planWeekdays(planDatesByContact.get(customer.referenceContactCrmId) ?? []);
        customer.planPattern = pattern.length > 0 ? pattern : null;
        customer.referenceHistory = historyByContact.get(customer.referenceContactCrmId) ?? null;
      }
    }
  } catch (error) {
    logError("Phoenix CRM list: the shared-customer and check-in reads could not run", {
      error,
      labels: { event: "phoenix_crm_shared_customers_failed" },
    });
  }

  const referenceEntries: ListReferenceEntry[] = reference.map((row) => ({
    contactCrmId: Number(row.contact_crm_id),
    listType: row.list_type,
    grade: parseGrade(row.grade),
    name: row.name,
    speciality: row.speciality,
    address: row.address,
    city: row.city,
    zone: row.zone,
    lastVisitedOn: row.last_visited_on,
    state: row.state,
    customerId: row.customer_id,
    pendingDropRequestId: pendingDropByContact.get(Number(row.contact_crm_id))?.requestId ?? null,
  }));

  const summary = summarizeReadiness(referenceEntries.map((entry) => entry.state));
  const source = reference[0] ?? null;
  const ramadan = nextRamadan(viewer.cairoToday, viewer.config.ramadanOverrides);

  // 🔴 THROUGH THE BLIND SHAPER, LAST. The screen hid these measurements, and a field a browser receives
  // counts as shown even when React draws nothing from it: the rep receives none of them (Golden Rule #1)
  // and neither does any reader below the Super Admin and SFE (owner, 2026-10-02 — the distance only).
  return blindTerritoryList(viewer, {
    territory: describeTerritory(viewer.org, seat, names),
    isTest,
    canEdit: canWriteAsRep(viewer, seat, isTest),
    canValidateReference: canValidateReference(viewer, seat, isTest),
    canReview: canReviewTerritory(viewer, seat, isTest),
    canMovePlaces: canMovePlaces(viewer, seat, isTest),
    canSeatInVenue: canDecideSharedPlaces(viewer),
    canPlaceOnTrustedPoint: canDecideSharedPlaces(viewer),
    seesMeasurements: readsLocationDetail(viewer),
    canBringBack: canDecideListRequest(viewer, seat, isTest, "sfe"),
    canCurateList: canCurate,
    moveTargets: targetSeats
      .map((entry) => ({
        seatId: entry.seatId,
        lineCode: entry.lineCode as string,
        lineName: entry.lineName,
        territoryName: territoryName(entry),
        repName: entry.occupantHrId ? nameOf(names, entry.occupantHrId) || null : null,
      }))
      // The line first, then the rep: the picker is read down a line, and a vacant seat sorts by its
      // own territory rather than to the top of the list.
      .sort(
        (left, right) =>
          (left.lineName ?? "").localeCompare(right.lineName ?? "") ||
          (left.repName ?? left.territoryName).localeCompare(right.repName ?? right.territoryName),
      ),
    emptyBuildingNotes: buildingNotes.withNoCustomer,
    readiness: { ...summary, ready: summary.ready || Boolean(storedReadyAt), readyAt: storedReadyAt },
    referenceSource: source ? { name: nameOf(names, source.source_hr_id, "") || null, isCurrent: source.source_is_current } : null,
    reference: referenceEntries,
    customers: listCustomers,
    requests,
    monthStart,
    rules: { weakGpsMeters: viewer.config.settings.weakGpsMeters, placesMax: PHOENIX_CRM_PLACES_MAX },
    ramadan: ramadan ? { startsOn: ramadan.startsOn, endsOn: ramadan.endsOn } : null,
  });
}

// ── Writing ─────────────────────────────────────────────────────────────────────────────────────

function lineCodeOf(seat: OrgSeat): string {
  if (!seat.lineCode) throw validationError("This territory has no line in the organogram, so its list cannot be changed.");
  return seat.lineCode;
}

/**
 * The place as the database function reads it — the whole location resolved HERE, from the captured
 * coordinates, and never taken from the phone.
 *
 * Owner, 2026-09-23: "the capture location is never editable and its separated when captured to brick
 * area region clean addresss and raw location". Five things, and each is written once:
 *
 *   - **raw location** — `lat`, `lon`, `accuracy_meters`, and the phone's clock compared with ours;
 *     the coordinates the camera reported, untouched;
 *   - **clean address** — Google's own formatted address for that point, read here through the same
 *     `resolveEvidenceLocation` the photo's watermark uses, so the address ON the picture and the
 *     address in the row are one lookup and cannot disagree;
 *   - **brick**, **area**, **region** — the Phoenix territory the point physically fell in, from the
 *     nearest brick centroid, with the distance that justifies it kept beside them. Past
 *     `BRICK_TRUST_KM` only the capturing seat's own area reaches, up to `OWN_AREA_REACH_KM`
 *     (owner, 2026-10-29); beyond that no brick is named rather than a fabricated neighbouring one,
 *     and the distance is stored either way: a wrong brick is only ever visible in that number.
 *
 * Before this the phone sent `address`, `zone` and `brick` and the row took them as given, so the
 * evidence of where a customer is could be typed over on the way. It cannot now: `PlaceDraft` no
 * longer carries them, and nothing on this path reads the body for a location.
 *
 * Owner, 2026-09-29: the place is captured with TWO readings — the Capture-location pin and the
 * photo's own shutter reading — and "the photo + the location of photo is the more trustable". So
 * the location above is resolved from `placePoint` (the photo's reading, else the pin), `lat`/`lon`
 * hold that fixed point, and both raw readings are stored beside it for good.
 */
async function placePayload(place: PlaceDraft, seat: OrgSeat): Promise<Row> {
  const point = placePoint(place);
  const [issuedAt, located] = await Promise.all([photoSlotIssuedAt(place.photoPath), resolvePlaceLocation(point, territoryOfSeat(seat))]);
  return {
    photo_path: place.photoPath,
    lat: point.lat,
    lon: point.lon,
    accuracy_meters: point.accuracyMeters,
    point_source: point.source,
    pin_lat: place.lat,
    pin_lon: place.lon,
    pin_accuracy_meters: place.accuracyMeters,
    photo_lat: place.photoLat,
    photo_lon: place.photoLon,
    photo_accuracy_meters: place.photoAccuracyMeters,
    photo_captured_at: place.photoCapturedAt,
    device_skew_minutes: issuedAt ? deviceClockSkewMinutes(place.deviceCapturedAt, new Date(issuedAt)) : null,
    label: place.label,
    ...located,
    timings: place.timings,
  };
}

/**
 * The pin as the database takes it: the rep's one reading, plus the geography resolved from it.
 *
 * The owner asked for a pinned pharmacy to arrive "cleaned and separated into area, brick,
 * government" (2026-10-09), so the geography is resolved HERE, on the server, from the coordinate
 * alone — the phone sends a position and nothing else, and no client can name a brick, an area or a
 * governorate of its own. A pharmacy's pin is a RECORD, not a check: nothing is refused, flagged,
 * approved or scored against it (a pharmacy needs no validation), and a reading that resolves to no
 * brick is still saved, with `brick_lookup` saying which kind of nothing it was.
 */
export async function resolvePharmacyPinPayload(pin: PharmacyPinDraft, seat: OrgSeat): Promise<Row> {
  const geo = await resolvePinGeography(pin, territoryOfSeat(seat));
  return {
    lat: pin.lat,
    lon: pin.lon,
    accuracy_meters: pin.accuracyMeters,
    captured_at: pin.capturedAt,
    address: geo.address,
    governorate: geo.governorate,
    area_code: geo.areaCode,
    area_name: geo.areaName,
    brick_id: geo.brickId,
    brick_name: geo.brickName,
    brick_distance_km: geo.brickDistanceKm,
    brick_lookup: geo.brickLookup,
  };
}

/**
 * Judge the position a place was captured at, once the place is safely on file.
 *
 * Separate from `placePayload` on purpose: that function builds what gets SAVED, and nothing about
 * this check may ever influence that. This runs afterwards, writes only to the private integrity
 * table, returns nothing and throws nothing — a rep validating a customer sees no difference at all.
 *
 * TWO detectors run here, under two different `source` values so neither can replace the other's
 * verdict: `judgeCapture` on the fixed point against the rep's history, and (since 2026-10-08)
 * `filePlaceCaptureTrust` on the place's own TWO readings against EACH OTHER — the one comparison
 * nothing in this module had ever made.
 */
async function judgeCaptureForPlace(
  viewer: PhoenixCrmViewer,
  seatId: string,
  isTest: boolean,
  placeId: string,
  customerId: string,
  capturedAtText: string,
  place: PlaceDraft,
): Promise<void> {
  const capturedAt = new Date(capturedAtText);
  if (Number.isNaN(capturedAt.getTime())) return;
  // 🔴 THE FIXED POINT, not the pin (owner, 2026-09-29 — "the photo + the location of photo is the
  // more trustable"). `placePayload` stores `placePoint` as the place's own lat/lon and every later
  // visit is measured against it; until 2026-10-02 this judged `place.lat`/`place.lon` instead, so a
  // place whose PHOTO reading was spoofed was judged on its honest pin, and a coordinate replayed
  // into the stored point was never compared against because the detectors never saw that point.
  const point = placePoint(place);
  await judgeCapture({
    subjectKind: "place",
    subjectId: placeId,
    seatId,
    repHrId: viewer.hrId,
    customerId,
    isTest,
    fix: { lat: point.lat, lon: point.lon, accuracyMeters: point.accuracyMeters, capturedAt },
    deviceMocked: place.deviceMocked,
    readerReplaced: place.readerReplaced ?? null,
    readerFindings: place.readerFindings ?? [],
  });
  // The photo's reading against the pin's. 🔴 EACH READING WAS ONLY EVER CHECKED AGAINST ITS OWN
  // CEILING, so three live active places sit with their two readings 687 m, 869 m and 1,553 m apart,
  // both individually "precise" and the gap unmeasured. A flag, never a refusal and never a hold: a
  // rep does not choose which of his two readings drifted, and the shutter's fix is taken once with
  // no retry. It has its OWN catch inside, so it can never turn a saved place into a 500.
  await filePlaceCaptureTrust({
    customerId,
    fixed: { lat: point.lat, lon: point.lon, accuracyMeters: point.accuracyMeters, capturedAt },
    isTest,
    photoFix: {
      accuracyMeters: place.photoAccuracyMeters,
      capturedAt: place.photoCapturedAt,
      latitude: place.photoLat,
      longitude: place.photoLon,
    },
    pinFix: {
      accuracyMeters: place.accuracyMeters,
      capturedAt: place.pinCapturedAt,
      latitude: place.lat,
      longitude: place.lon,
    },
    placeId,
    repHrId: viewer.hrId,
    seatId,
  });
}

type SeatedSchedule = {
  /** What the board said about this customer, kept on his row after the save. */
  check: PhoenixCrmScheduleCheck | null;
  /** The review row's evidence when the scanner holds the seating; null when it saves. */
  hold: Record<string, unknown> | null;
  heldBecause: ScheduleHeldBecause | null;
  /**
   * Pages to keep once the save succeeds, with what the reader saw on each: pages 2 to 5 of a FRESH
   * timetable, or the photos ADDED to the board on file (owner, 25 Nov 2026) — `append` says which.
   */
  pages: Array<{ path: string; board: ScheduleBoardReading | null }>;
  append: boolean;
};

/**
 * 🔴 THE TIMETABLE SCANNER AT THE DOOR (owner, 2026-10-17) — ONE HELPER FOR BOTH SEATING PATHS, so
 * Validate and Add another clinic can never disagree about a photograph. The board is read, the rep's
 * refused photographs of this building today are counted, and `scheduleDoorAction` decides:
 *   · save   — the board names him, or no answer was obtained at all (the key, a lost call);
 *   · retake — not a timetable, or not readable: the refusal is FILED, and the save is refused with the
 *              words that say what to fix and which try this is. Nothing is written.
 *   · hold   — the board is read and he is not on it, or the third photograph still fails: saved,
 *              held for the administrator, and the rep is told why (`heldBecause`).
 * The rule is pure in `schedule-rules.ts`; this only does the I/O around it.
 */
async function scanSeatedTimetable(input: {
  subject: ValidationSubject | null;
  venue: SeatingVenue;
  seatedPhoto: { path: string; reused: boolean; extraPaths: string[]; addedPaths: string[] };
  /** The phone says this photo was uploaded on the last try. Refused unless two were refused today. */
  uploaded: boolean;
  seatId: string;
  repHrId: string;
  isTest: boolean;
  /** A TEST account's seating (`entryChecksWaived`, test-persona-rules.ts): nothing is read, refused or held. */
  checksWaived?: boolean;
}): Promise<SeatedSchedule> {
  const { subject, venue, seatedPhoto } = input;
  if (input.checksWaived) {
    // Saved as photographed: the board's pages are kept with no reading, exactly as for a lost call.
    const append = seatedPhoto.reused;
    const newPaths = append ? seatedPhoto.addedPaths : seatedPhoto.extraPaths;
    return { check: null, hold: null, heldBecause: null, pages: newPaths.map((path) => ({ path, board: null })), append };
  }
  // A reused board was never sent by this phone, so nothing about this seating was uploaded.
  const uploaded = input.uploaded && !seatedPhoto.reused;
  if (uploaded) {
    const refused = await countTimetableRefusals({ sharedPlaceId: venue.sharedPlaceId, repHrId: input.repHrId, isTest: input.isTest });
    if (!scheduleUploadAllowed(refused)) throw validationError(SCHEDULE_UPLOAD_TOO_EARLY, SCHEDULE_RETAKE_CODE);
  }
  // `signboardNameIsUsable` is the SAME guard the signboard read is given, deliberately: a name too
  // short or too generic to match ("Dr", a single initial) judged against a wall of forty names could
  // only produce noise — and a refusal the rep could never pass.
  //
  // 🔴 EVERY PHOTO OF THE TIMETABLE IS READ, AND A CUSTOMER NAMED ON ANY ONE OF THEM IS NAMED ON IT (owner,
  // 25 Nov 2026: "he can validate 1, 2, 3 doctors in one timetable if it has their name"). The pages are read
  // side by side, each judged on its own, and the page that says the most for him is his verdict.
  //
  // 🔴 PHOTOS ADDED TO THE BOARD ON FILE ARE READ AFTER ITS OWN (owner, 25 Nov 2026: "replace the current
  // timetable or ... add to what exists"), so the boards are [first, its pages..., the added ones...] and the
  // customer is judged against all of them. A board on file is never replaced by an add.
  const boards =
    subject && signboardNameIsUsable(subject.name)
      ? await readTimetableBoards({
          addedPhotoPaths: seatedPhoto.addedPaths,
          extraPhotoPaths: seatedPhoto.extraPaths,
          isTest: input.isTest,
          photoPath: seatedPhoto.path,
          repHrId: input.repHrId,
          reusedTimetable: seatedPhoto.reused,
          seatId: input.seatId,
        })
      : null;
  // A FRESH board's pages are kept, and the photos ADDED to a reused one; a reused board's own pages are
  // already on file. The first photo the rep takes in this save sits at `firstNew` in `boards`.
  const append = seatedPhoto.reused;
  const newPaths = append ? seatedPhoto.addedPaths : seatedPhoto.extraPaths;
  const firstNew = append ? 1 + seatedPhoto.extraPaths.length : 1;
  const pages = newPaths.map((path, index) => ({ path, board: boards?.[firstNew + index] ?? null }));
  if (!boards || !subject) return { check: null, hold: null, heldBecause: null, pages, append };
  const wholeTimetable = judgeTimetableBoards(boards, subject.name);
  // 🔴 A PHOTO HE ADDS TO THE BOARD ON FILE IS HIS OWN PHOTOGRAPH, SO IT SPENDS A TRY (26 Dec 2026). It was
  // refused without one, so the third try never came: a rep at a clinic with no timetable photographed the
  // same paper seven times in six minutes and was refused seven times, with nothing recorded anywhere.
  const addsPhotos = append && newPaths.length > 0;
  const tookPhoto = !seatedPhoto.reused || addsPhotos;
  // A photo the rep just took, beside the first, that the reader is SURE shows no timetable is refused,
  // naming which photo, before anything is written. Beside a FRESH first photo, or where another photo
  // already names the customer, no try is spent: he leaves that photo out and saves. A reused board's own
  // pages were judged when they were taken.
  let refusedPhoto: number | null = null;
  for (let index = firstNew; index < boards.length && refusedPhoto === null; index += 1) {
    const board = boards[index];
    const refusal = board.kind === "read" ? venueTimetableRefusal(board) : null;
    if (!refusal) continue;
    if (!addsPhotos || wholeTimetable.verdict === "match") throw validationError(extraPageRefusal(index + 1, refusal), SCHEDULE_RETAKE_CODE);
    refusedPhoto = index;
  }
  // The refused photo is judged on its own: a clear board on file beside it must not answer for it.
  const reading =
    refusedPhoto === null
      ? wholeTimetable
      : { ...judgeTimetableBoards([boards[refusedPhoto]], subject.name), page: refusedPhoto + 1, pages: boards.length };
  const check = uploaded ? { ...reading, uploaded: true } : reading;
  // Counted only when the reading could ask for a retake — a match or a lost call never pays a read.
  const asksForAPhoto = check.verdict === "no_schedule" || (check.verdict === "unjudged" && check.reason === "unreadable");
  const earlierTries = asksForAPhoto || uploaded
    ? await countTimetableRefusals({ sharedPlaceId: venue.sharedPlaceId, repHrId: input.repHrId, isTest: input.isTest })
    : 0;
  // The building's board on file is never one of his tries, and never his third (`boardOnFileDoorAction`).
  const action = tookPhoto ? scheduleDoorAction(check, earlierTries) : boardOnFileDoorAction(check, earlierTries);
  if (action.kind === "retake") {
    // Phoenix CRM validation audit, 14 Nov 2026: a board reused from file is still refused with the
    // retake code and words, so the camera opens — but it is not filed and spends no try. The rep did
    // not take that photograph; counting it cost him one of his three before he had taken any.
    if (!tookPhoto) throw validationError(action.message, SCHEDULE_RETAKE_CODE);
    await recordTimetableRefusal({
      reason: action.reason,
      sharedPlaceId: venue.sharedPlaceId,
      // The photograph he took, never the board on file: one photo filed twice is one try.
      photoPath: addsPhotos ? newPaths[refusedPhoto === null ? 0 : refusedPhoto - firstNew] : seatedPhoto.path,
      seatId: input.seatId,
      repHrId: input.repHrId,
      customerId: subject?.customerId ?? null,
      isTest: input.isTest,
    });
    throw validationError(refusedPhoto === null ? action.message : extraPageRefusal(refusedPhoto + 1, action.message), SCHEDULE_RETAKE_CODE);
  }
  if (action.kind === "hold") {
    const held = { ...check, tries: action.tries };
    return {
      check: held,
      hold: scheduleHoldRecord(held, { lat: venue.lat, lon: venue.lon, name: venue.name, sharedPlaceId: venue.sharedPlaceId }, action),
      heldBecause: action.heldBecause,
      pages,
      append,
    };
  }
  return { check, hold: null, heldBecause: null, pages, append };
}

export type ValidateResult = {
  customerId: string;
  customerName: string;
  listType: PhoenixCrmListType;
  placeId: string;
  capturedAt: string;
  restored: boolean;
  /** Kept for a caller one release behind: the request a new customer raised. Same as `requestId`. */
  gradeRequestId: string | null;
  /** Where the customer stands now: on the list, or waiting outside it. */
  status: PhoenixCrmCustomerStatus;
  /** The request this validation raised — an add for "Add new customer", a bring-back — if any. */
  requestId: string | null;
  requestKind: PhoenixCrmRequestKind | null;
  /**
   * Saved but NOT validated: Google has no listing the system is sure is this account, so the place
   * waits for the Super Admin (owner, 2026-10-03). The rep reads it as the system checking.
   */
  held: boolean;
  /**
   * Set only when the TIMETABLE scanner held a seating (owner, 2026-10-17): the rep is told the reason
   * in the scanner's own words, by his ruling for this one photograph. Null for every other hold.
   */
  heldBecause: ScheduleHeldBecause | null;
};

/**
 * The customer a validation names, as the Google check needs him: the name ON THE LIST (never the
 * place label the rep typed — google-place-rules.ts), AM / PM / pharmacy, and his own row id where he
 * has one — `null` for "Add new customer" and for someone met outside the list, who has no row yet and
 * so nothing a refusal can be counted against.
 */
type ValidationSubject = { name: string; listType: PhoenixCrmListType; customerId: string | null };

/** Resolves that subject for the mode the rep is saving in. */
async function validationSubject(seatId: string, isTest: boolean, mode: string, body: Row): Promise<ValidationSubject | null> {
  if (mode === "reference") {
    const contact = Number(body.referenceContactCrmId);
    // 🔴 The customer's OWN row id, which the carried-over list does not carry: a refusal is counted
    // against it (`countOffListingRefusals`), and without it a rep refused on an account whose pin has
    // moved would be refused again for ever. A carried-over customer HAS a row — status `pending`
    // until he is validated — so this finds one for every entry the seat is still to validate.
    //
    // Both read at once, and the reference for this one contact only (2026-10-16 performance audit):
    // the entry is the one the whole list would have given, and the row id never fails the read.
    const [entry, own] = await Promise.all([loadReferenceEntry(seatId, isTest, contact), customerRowForReference(seatId, isTest, contact)]);
    if (!entry) return null;
    // His name as HIS ROW carries it: iReports360's for a row never renamed, and the full name he wrote
    // on "Change the details" for one that was — the reference list keeps the contact's own name for
    // ever (owner, 2026-11-07: a doctor already at a full name is never asked for it again).
    return { name: own?.name || String(entry.name), listType: parseListType(entry.list_type), customerId: own?.id ?? null };
  }
  if (mode === "listed") {
    const { data, error } = await getSupabaseAdmin()
      .from("phoenix_crm_customers")
      .select("id, name, list_type")
      .eq("id", String(body.customerId))
      .eq("seat_id", seatId)
      .eq("is_test", isTest)
      .maybeSingle();
    throwIfError(error);
    const row = data as Row | null;
    return row ? { name: String(row.name), listType: parseListType(row.list_type), customerId: String(row.id) } : null;
  }
  return null;
}

/** The seat's own row for a carried-over contact, if it has one yet. Null is never an error here. */
async function customerRowForReference(seatId: string, isTest: boolean, contactCrmId: number): Promise<{ id: string; name: string } | null> {
  if (!Number.isFinite(contactCrmId)) return null;
  const { data, error } = await getSupabaseAdmin()
    .from("phoenix_crm_customers")
    .select("id, name")
    .eq("seat_id", seatId)
    .eq("is_test", isTest)
    .eq("reference_contact_crm_id", contactCrmId)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) {
    console.error("[phoenix-crm] reference customer id not read", { seatId, message: error.message });
    return null;
  }
  const row = (data ?? null) as Row | null;
  return row ? { id: String(row.id), name: String(row.name ?? "").trim() } : null;
}

/**
 * 🔴 THE THREE NAMES AT THE DOOR (owner, 2026-11-07, pm-name-rules.ts — "Don't accept from the beginning
 * the two names"). A clinic doctor already on the list (`reference` or `listed`, seated or not) whose
 * name is one or two words is validated only with his first, middle and last name, and that full name is
 * what every check below judges against his board — so a match validates him with it in ONE save. Asked
 * before any check runs and before anything is written; null when nothing is asked (AM, a pharmacy, a
 * doctor already at a full name, `new` and `outside`, which ask for the name boxes themselves).
 */
function fullNameAtValidation(subject: ValidationSubject | null, body: Row, checksWaived = false): string | null {
  if (!subject || !validationNeedsFullName(subject)) return null;
  // A TEST account (test-persona-rules.ts) is never refused for the name: a name it wrote is kept, none is asked.
  if (!body.nameParts || typeof body.nameParts !== "object") {
    if (checksWaived) return null;
    throw validationError(VALIDATION_FULL_NAME_MISSING, VALIDATION_FULL_NAME_CODE);
  }
  const full = parseDoctorFullName(body.nameParts, null);
  if (!full.ok && checksWaived) return null;
  if (!full.ok) throw validationError(full.error, VALIDATION_FULL_NAME_CODE);
  return cleanText(full.value, CUSTOMER_NAME_MAX) ?? full.value;
}

/**
 * The Google Maps check, before anything is written (owner, 2026-10-03). A mismatch is REFUSED here, at
 * the door; a match or a hold is handed to the database with its evidence. Null for a customer the check
 * does not cover (a doctor's clinic, a pharmacy) or one this read could not name.
 *
 * 🔴 THE FIRST MISMATCH IS REFUSED AND RECORDED; THE SECOND ON THE SAME ACCOUNT IS HELD, NOT REFUSED
 * AGAIN (`mismatchIsHeld`). A rep at the wrong door walks to the right one and passes on his next
 * capture, so he never reaches the Super Admin's board; a rep standing at an account that MOVED cannot
 * pass by standing anywhere, and before this his only ways out were a duplicate add request — refused
 * by this same gate — or an out-of-list visit that scores in nothing. A hold is not a pass: the place
 * is saved and NOT validated until the Super Admin decides it himself.
 */
async function googleCheckForSave(
  subject: ValidationSubject | null,
  place: PlaceDraft,
  who: { seatId: string; repHrId: string; isTest: boolean },
): Promise<{ check: GooglePlaceCheck; record: Row } | null> {
  if (!subject) return null;
  const point = placePoint(place);
  const check = await checkPlaceOnGoogle({ customerName: subject.name, listType: subject.listType, point });
  if (!check) return null;
  if (check.verdict.kind === "mismatch") {
    // A new customer has no row, so his earlier refusals are found where they were RECORDED — the
    // capture's own pin, the same pair `recordOffListingRefusal` writes (google-place-rules.ts).
    const priorRefusals = await countOffListingRefusals({ ...who, customerId: subject.customerId, point: { lat: place.lat, lon: place.lon } });
    if (!mismatchIsHeld(priorRefusals)) {
      // Recorded BEFORE the refusal is thrown, and awaited: an unawaited insert can die with the
      // serverless invocation, and this row is what lets his next attempt through.
      await recordOffListingRefusal({ ...who, customerId: subject.customerId, place });
      throw validationError(googleMismatchMessage(subject.name));
    }
  }
  return { check, record: googleCheckRecord(check, point) };
}

/**
 * Read the signboard in the photo the rep is saving, and say whether it names this customer.
 *
 * 🔴 AWAITED IN THE REQUEST, NOT AFTER THE SAVE, and there is no alternative. `held` is set at the
 * INSERT; the only route back from a validated customer retires the place and re-measures every visit
 * on it; and `phoenix_crm_validation_reviews_place_idx` is UNIQUE on `place_id`, so an automatic
 * post-save hold would consume the Super Admin's one review slot for that place. The rep would read
 * "validated" and, seconds later, "Validate again".
 *
 * 🔴 AFTER THE GOOGLE GATE, ALSO ON PURPOSE. A Google mismatch THROWS above, so a validation refused
 * at the door never pays for a model call; and a place Google already holds returns
 * `held_elsewhere` without making one, because a second reason to hold the same place buys nothing —
 * there is one review row and one decision.
 *
 * Returns null when the question does not apply at all: a pharmacy is not validated against a person
 * or a practice (`signboardApplies`), and a one-token name is not evidence of anything
 * (`signboardNameIsUsable`). Nothing is recorded in that case, and the nightly sweep's own read
 * excludes pharmacies for the same reason rather than picking them up for ever.
 */
/** The brick the photo's own GPS put the place row in — the reader may take an AM name's TOWN from it. */
async function photoBrickOf(placeRow: Promise<Row> | null): Promise<string | null> {
  return placeRow ? placeRow.then((row) => text(row.brick_name)).catch(() => null) : null;
}

async function signboardCheckForSave(
  subject: ValidationSubject | null,
  place: PlaceDraft,
  who: { seatId: string; repHrId: string; isTest: boolean },
  heldElsewhere: boolean,
  /** The place row being built (already started by the caller) — its `brick_name` is the photo's brick. */
  placeRow: Promise<Row> | null,
): Promise<{ check: PhoenixCrmSignboardCheck; record: Row; holds: boolean } | null> {
  if (!subject || !signboardApplies(subject.listType) || !signboardNameIsUsable(subject.name)) return null;
  const point = placePoint(place);
  // 🔴 ONE BOARD, READ ONCE (owner, 20 Dec 2026, "Reuse board readings"): a doctor photographed in front
  // of a board another photo already read is confirmed from that reading, and his own photo is never
  // sent to the reader. Only the photo's own position stands in front of a board, never the pin; asked
  // while the place row's geography resolves, so it adds no wait.
  const photo = point.source === "photo" ? { lat: point.lat, lon: point.lon } : null;
  const readings =
    !heldElsewhere && !who.isTest && photo && subject.listType === "PM"
      ? loadBoardReadingsNear({ ...photo, takenAt: new Date() })
      : [];
  // A failed geography read is the caller's to throw (it awaits the same row to save it); here it only
  // means no brick to lend the town word.
  const photoBrick = await photoBrickOf(placeRow);
  const borrowed = heldElsewhere
    ? null
    : await boardReadAlreadyAtTheDoor({ customerName: subject.name, listType: subject.listType, photo, readings });
  const check = heldElsewhere
    ? signboardUnjudged("held_elsewhere")
    : (borrowed ??
      (await readPlaceSignboard({
        customerName: subject.name,
        isTest: who.isTest,
        listType: subject.listType,
        photoBrick,
        photoPath: place.photoPath,
        repHrId: who.repHrId,
        seatId: who.seatId,
      })));
  // 🔴 THE SIGNBOARD SCANNER (2026-10-18): a photo with no readable name is refused HERE, before anything
  // is written, with what to fix and which try this is; the third is saved and held. Tries are counted
  // only when the reading could ask for a photo — a match or a lost call never pays a count.
  // With nothing to count tries against, the photo holds at once — a refusal that can never reach its
  // third try would turn the rep away for ever.
  const key = signboardRefusalKey({ customerId: subject.customerId, customerName: subject.name });
  const earlierTries = !signboardAsksForAPhoto(check, subject.listType)
    ? 0
    : key
      ? await countSignboardRefusals({ key, repHrId: who.repHrId, isTest: who.isTest })
      : SIGNBOARD_DOOR_MAX_TRIES;
  const action = signboardDoorAction(check, earlierTries, subject.listType);
  // Recorded BEFORE the refusal is thrown, and awaited: the row is what makes the next photo the next
  // try. 🔴 A refusal that could not be recorded is never thrown — uncounted, it would be "try 2 of 3"
  // for ever — so that photo is saved and held instead.
  const refused =
    action.kind === "retake" &&
    (await signboardRefusalRecorded(key, action.reason, { ...who, customerId: subject.customerId, photoPath: place.photoPath }));
  if (refused) throw validationError(action.message, SIGNBOARD_RETAKE_CODE);
  return { check, holds: action.kind !== "save", record: signboardHoldRecord(check, point) };
}

/** Record one refused signboard photo; true only when the row landed, so the next try is counted. */
async function signboardRefusalRecorded(
  key: string | null,
  reason: SignboardRetakeReason,
  input: { seatId: string; repHrId: string; isTest: boolean; customerId: string | null; photoPath: string | null },
): Promise<boolean> {
  if (!key) return false;
  const id = await recordSignboardRefusal({
    customerId: input.customerId,
    isTest: input.isTest,
    key,
    photoPath: input.photoPath,
    reason,
    repHrId: input.repHrId,
    seatId: input.seatId,
  });
  return id !== null;
}

/**
 * 🔴 A REP SEATS A CUSTOMER ONLY WHILE STANDING IN THAT BUILDING (owner, 3 Nov 2026). Asked right after the
 * venue is read and before the timetable scan, so a refusal spends no try, replaces no board and writes
 * nothing but its own row for the SFE. No reading seats as before (`parseSeatingReading`).
 */
async function refuseSeatingAwayFromBuilding(input: {
  viewer: PhoenixCrmViewer;
  seatId: string;
  isTest: boolean;
  venue: SeatingVenue;
  seated: SeatedPlaceDraft;
  customerId: string | null;
}): Promise<void> {
  const reading = input.seated.standingAt;
  const away = seatingAwayFromBuilding({ building: input.venue.readings, standingAt: reading, farMeters: input.viewer.config.settings.visitFarMeters });
  if (!reading || !away?.refused) return;
  await recordSeatingAwayRefusal({
    reading,
    sharedPlaceId: input.venue.sharedPlaceId,
    customerId: input.customerId,
    photoPath: input.seated.photoPath,
    seatId: input.seatId,
    repHrId: input.viewer.hrId,
    metres: away.metres,
    farMeters: away.farMeters,
    isTest: input.isTest,
  });
  throw validationError(SEATING_AWAY_FROM_BUILDING, SEATING_AWAY_CODE);
}

/**
 * Validate a customer at the door: a live signboard photo, the two location readings and his days and
 * hours, once and for good. Three modes:
 *
 *   reference — a customer carried over from iReports360 goes on the list (refused for one in the Archive);
 *   new       — "Add new customer": he waits outside the list, and the add request (district manager
 *               with the A/B/C grade and the potential, then SFE) is filed at once;
 *   outside   — met on an out-of-list visit: he waits outside the list, and the add request carrying the grade
 *               he proposes is filed at once, exactly as for `new` (sweep of 11 Nov 2026). "Request to add"
 *               stays for a customer met before that day, and "Drop" for one he no longer wants.
 *
 * 🔴 THERE WAS A FOURTH, `restore`, AND IT IS RETIRED — IT WAS A HOLE THROUGH THE FROZEN ARCHIVE. It
 * was "kept for a caller that still sends a fresh place with Bring back", and no caller sends it: the
 * web, the out-of-list entry and the phone all send `reference`, `new` or `outside`, and bringing a
 * customer back is a REQUEST (the district manager, then SFE) that goes nowhere near this function. What
 * it did do, for anybody who posted the shape by hand, was insert an ACTIVE place onto a customer sitting
 * in the Archive — no status check, and outside the five-clinic cap `addPlace` enforces. The Archive is
 * frozen, so a mode that writes into it is refused here and in `phoenix_crm_validate_customer`.
 */
export async function validateCustomer(viewer: PhoenixCrmViewer, raw: unknown): Promise<ValidateResult> {
  const body = record(raw);
  // A manager of the territory validates a CARRIED-OVER customer beside its rep (owner, 2026-10-02),
  // and nothing else here: the three other modes file a request whose first step is the territory's
  // reviewer, and that is him (`territoryForValidation`).
  const { seat, isTest, validatedAs } = territoryForValidation(viewer, body.seatId, readTestFlag(body.test));
  // 🔴 A TEST ACCOUNT IS NEVER REFUSED A VALIDATION (owner, 13 Dec 2026 — test-persona-rules.ts): no reading,
  // distance, name, Google, signboard or timetable check below is asked of it, and none holds it.
  const checksWaived = entryChecksWaived(viewer);
  const lineCode = lineCodeOf(seat);
  // 🔴 A SEATING IN A POLYCLINIC IS THE SAME ACT WITH A DIFFERENT DOOR (owner, 2026-10-09): the venue
  // was captured once at its own door, so this customer brings a TIMETABLE photo and his hours and no
  // point of its own — `body.seated` instead of `body.place`. Everything below is shared: the mode, the
  // phone, the request a `new` or `outside` customer files, the notice, the restamp.
  const seated = seatedDraftOf(body);
  const mode = String(body.mode ?? "");
  // A customer ALREADY ON THE LIST is read first, beside the venue: his name decides whether the three
  // names are asked (`fullNameAtValidation`), and that is answered before any check or write below. An
  // id that could never name him is left to the mode's own refusal further down.
  const contactId = Number(body.referenceContactCrmId);
  const onListRead =
    (mode === "reference" && Number.isSafeInteger(contactId) && contactId > 0) || (mode === "listed" && isUuid(body.customerId))
      ? validationSubject(seat.seatId, isTest, mode, body)
      : Promise.resolve(null);
  onListRead.catch(() => undefined);
  const venue = seated ? await sharedPlaceForSeating({ seatId: seat.seatId, isTest, sharedPlaceId: seated.sharedPlaceId }) : null;
  const onListSubject = await onListRead;
  const fullName = fullNameAtValidation(onListSubject, body, checksWaived);
  // The rep's own seating only: a manager validating beside the rep keeps today's door, as his own visit does.
  if (seated && venue && validatedAs === "rep" && !checksWaived) {
    await refuseSeatingAwayFromBuilding({ viewer, seatId: seat.seatId, isTest, venue, seated, customerId: isUuid(body.customerId) ? String(body.customerId).toLowerCase() : null });
  }
  let place: PlaceDraft | null = null;
  if (!seated) {
    const parsed = parsePlaceDraft(body.place, { anyAccuracy: checksWaived });
    if (!parsed.ok) {
      // The reading survives the refusal (owner, 2026-10-03). Silent, void, and never throwing: the
      // rep reads exactly the refusal below, whether or not this lands.
      await recordRefusedReading({
        subjectKind: "place",
        raw: body.place,
        seatId: seat.seatId,
        repHrId: viewer.hrId,
        // Absent on `new` and `outside`, where no customer has been chosen yet. That is legitimate and
        // must not cost the row — the reading is about the phone, not about the customer.
        customerId: isUuid(body.customerId) ? String(body.customerId).toLowerCase() : null,
        isTest,
      });
      throw validationError(parsed.error);
    }
    // 🔴 A READING THE REP COULD NOT HAVE REACHED IS NEVER A CUSTOMER'S PLACE (owner, 2026-11-10,
    // far-visit-safeguards.ts — PD-0005's Dr. Dalia Shaker was saved 8.3 km off from an indoor Wi-Fi
    // guess, five minutes after his own visit in El Raml). The rep's own validation only; a manager
    // validating beside him keeps today's door, as his seating does above.
    const captured = {
      place: parsed.value,
      seatId: seat.seatId,
      repHrId: viewer.hrId,
      customerId: isUuid(body.customerId) ? String(body.customerId).toLowerCase() : null,
      isTest,
    };
    // 🔴 TWO READINGS THAT CANNOT BOTH BE THE DOOR ARE NOBODY'S PLACE (owner, 2026-11-11): a manager's
    // capture is asked that too — it is about the phone. Only the travel check stays the rep's alone.
    // 🔴 A FAKE LOCATION IS NEVER A CUSTOMER'S PLACE EITHER (owner, 25 Dec 2026, fake-location-rules.ts): every
    // later visit is measured against this point, so one fake here would make a year of visits read as right.
    if (!checksWaived) {
      await refuseFakeLocation({
        subjectKind: "place",
        raw: record(body.place),
        fix: parsed.value,
        photoReading: photoReadingOf(parsed.value),
        isTest,
        org: viewer.org,
        seat,
        senderHrId: viewer.hrId,
        customerId: captured.customerId,
        customerName: typeof body.name === "string" ? body.name : null,
        photoPath: parsed.value.photoPath,
        deviceCapturedAt: parsed.value.deviceCapturedAt,
      });
    }
    if (checksWaived) place = parsed.value;
    else if (validatedAs === "rep") place = await guardPlaceReadings(captured);
    else {
      await refuseReadingsApart(captured);
      place = parsed.value;
    }
  }
  // Optional, and written in the same save as the validation (owner, 2026-09-30) — never a second
  // step that could fail after the first one landed.
  const phone = parseCustomerPhone(body.phone);
  if (!phone.ok) throw validationError(phone.error);

  const payload: Row = {
    seat_id: seat.seatId,
    line_code: lineCode,
    actor_hr_id: viewer.hrId,
    is_test: isTest,
    phone: phone.value,
    // Where a two-step request starts is read from the organogram, never from the phone: a territory
    // with no manager seat above it begins at SFE, as an off-plan visit's approval does.
    first_stage: firstRequestStage(territoryReviewer(viewer.org, seat.seatId) !== null),
  };
  let proposedGrade: PhoenixCrmGrade | null = null;
  let newKind: CustomerKind | null = null;
  // A manager validates a customer who is ALREADY ON THE LIST, and nothing else: carried over from
  // iReports360 (`reference`) or loaded from the SFE's sheet (`listed`, added on the owner's answer of
  // 2026-10-03, asked directly). Both are the same act — somebody else admitted him and graded him, and
  // what is left is the door. `new` and `outside` are excluded for the reason they always were: they
  // FILE A REQUEST whose first step is the territory's reviewer, and that is him, so he would propose
  // and approve in one act. Without `listed` here, a VACANT seat's loaded list could be worked through
  // by nobody at all, which is the hole this screen exists to close.
  if (validatedAs === "manager" && mode !== "reference" && mode !== "listed") {
    throw forbiddenError(
      "A manager validates a customer already on the list. Adding a customer, or one met outside the list, is the rep's — the request it files is yours to decide.",
    );
  }
  if (mode === "reference") {
    const contact = Number(body.referenceContactCrmId);
    if (!Number.isSafeInteger(contact) || contact <= 0) throw validationError("Choose the customer from your reference list.");
    payload.mode = "reference";
    payload.reference_contact_crm_id = contact;
  } else if (mode === "listed") {
    // A customer the SFE loaded from a sheet: already on the list, already graded by him, and carrying
    // no iReports360 contact at all — so `reference` above can never reach him, and he is validated at
    // the door exactly like a carried-over one.
    //
    // 🔴 WITHOUT THIS ARM THE WHOLE LIST TEMPLATE IS DEAD. The screen sends `listed`, the SQL has had
    // its `listed` branch since 20261003000753, and this service fell through to "Reload the page and
    // try again." — so every loaded customer sat in To validate for ever and could never have his
    // photo and location captured. Nothing was red: the screen and the SQL were each pinned on their
    // own, and no test walked the chain between them. Found in review, 2026-10-03.
    if (!isUuid(body.customerId)) throw validationError("Choose the customer from your list.");
    payload.mode = "listed";
    payload.customer_id = body.customerId;
  } else if (mode === "new") {
    const draft = parseNewCustomer(body.customer);
    if (!draft.ok) throw validationError(draft.error);
    proposedGrade = draft.value.proposedGrade;
    newKind = { customerType: draft.value.customerType, speciality: draft.value.speciality };
    Object.assign(payload, {
      mode: "new",
      name: draft.value.name,
      list_type: draft.value.listType,
      speciality: draft.value.speciality,
      proposed_grade: draft.value.proposedGrade,
      allow_same_name: body.allowSameName === true,
    });
  } else if (mode === "outside") {
    // 🔴 An out-of-list customer carries the grade the rep proposes, and the add request is filed in the same
    // transaction (sweep of 11 Nov 2026): it used to wait on a "Request to add" press nothing prompted, and 159
    // of 205 customers met outside a list had none, their visits counting nowhere for good.
    const draft = parseNewCustomer(body.customer);
    if (!draft.ok) throw validationError(draft.error);
    proposedGrade = draft.value.proposedGrade;
    newKind = { customerType: draft.value.customerType, speciality: draft.value.speciality };
    Object.assign(payload, {
      mode: "outside",
      name: draft.value.name,
      list_type: draft.value.listType,
      speciality: draft.value.speciality,
      proposed_grade: draft.value.proposedGrade,
      allow_same_name: body.allowSameName === true,
    });
  } else {
    throw validationError("Reload the page and try again.");
  }
  // The full name he wrote is saved with the validation, in the same transaction — a refused save writes
  // neither, and a held one keeps it so the decider reads the name the board was held against.
  if (fullName) payload.full_name = fullName;
  // 🔴 THE PLACE ROW IS BUILT WHILE THE CHECKS RUN (2026-10-16 Phoenix CRM performance audit).
  // `placePayload` reads the photo's slot and resolves the point's brick and address, and nothing the
  // checks below decide reads or changes any of it — so it starts now and is awaited exactly where it
  // was used. A check that refuses still throws first, and the row it built is never saved.
  const placeRowRead = place ? placePayload(place, seat) : null;
  placeRowRead?.catch(() => undefined);
  // The owner's two steps (2026-10-03), before anything is written: is the Google listing this account,
  // and did he stand at it. A mismatch throws here; a hold is saved but not validated.
  // A doctor validated with his full name is judged by it: the Google check, the signboard and the
  // timetable all read the FULL name against the board (owner, 2026-11-07 — one step, not two).
  const subject: ValidationSubject | null =
    mode === "new" || mode === "outside"
      ? { name: String(payload.name), listType: parseListType(payload.list_type), customerId: null }
      : onListSubject && fullName
        ? { ...onListSubject, name: fullName }
        : onListSubject;
  let signboard: { check: PhoenixCrmSignboardCheck; record: Record<string, unknown>; holds: boolean } | null = null;
  let schedule: PhoenixCrmScheduleCheck | null = null;
  let heldBecause: ScheduleHeldBecause | null = null;
  let timetablePages: { append: boolean; firstPhotoPath: string; sharedPlaceId: string; pages: SeatedSchedule["pages"] } | null = null;
  // Held by the signboard ALONE — then the system re-reads it before the Super Admin is asked.
  let heldBySignboard = false;
  // 🔴 A CUSTOMER WHO IS THE BUILDING IS NOT SEATED IN IT (owner, 25 Dec 2026): a hospital is named by the sign over
  // its door, never on a timetable of the people inside it. He takes a place of his own from the building's photo,
  // and no board is asked, read or held against him.
  const ownBuilding = seated && venue ? await ownBuildingCheck(venue, subject) : null;
  if (seated && venue && ownBuilding) {
    payload.place = ownBuildingPlacePayload(venue, seated, ownBuilding);
  } else if (seated && venue) {
    // Which photograph this seating is saved against: the one he just took, or the BUILDING's own
    // board, already on file (owner, 2026-10-10 — "ask him for only one timetable, not for every
    // doctor"). It is read from the VENUE, never from the body, and it is the same value
    // `seatedPlacePayload` writes to the row.
    const seatedPhoto = effectiveSeatedPhoto(venue, seated);
    // 🔴 NEITHER GOOGLE NOR THE SIGNBOARD RUNS ON A SEATING, and that is the design rather than a gap.
    // Both are judged against the customer's own name at HIS door: the Google check asks whether the
    // listing at this point is him, and the signboard asks whether the sign names him. Inside a
    // polyclinic the listing and the sign are the BUILDING's, so both would refuse every customer for
    // the exact reason this feature exists. His evidence is the TIMETABLE — the one thing at that door
    // that does name him — and the administrator's review is the human gate behind it (owner,
    // 2026-10-09: "even if no Google check, he must validate by a live photo and location", the
    // location being the venue's, taken once).
    //
    // `signboardApplies` is NOT applied — that one answers the owner's AM/PM rule about whose name a
    // SIGN carries, and a timetable names people whatever list the customer is on.
    //
    // 🔴 THE VERDICT STILL RUNS PER CUSTOMER, on the one shared reading: the question is "does this
    // board name HIM", so three doctors behind one door are three different questions about the same
    // photograph — and each one's verdict is kept on his own row.
    //
    // The scanner (owner, 2026-10-17) refuses a photograph that is not a readable timetable BEFORE
    // anything is written, and holds what it must hold on the SAME atomic `hold_review` a Google or
    // signboard hold rides: the customer stays under To validate and one review row is raised.
    const scanned = await scanSeatedTimetable({ subject, venue, seatedPhoto, uploaded: seated.photoUploaded, seatId: seat.seatId, repHrId: viewer.hrId, isTest, checksWaived });
    schedule = scanned.check;
    heldBecause = scanned.heldBecause;
    if (scanned.pages.length > 0) timetablePages = { append: scanned.append, firstPhotoPath: seatedPhoto.path, sharedPlaceId: venue.sharedPlaceId, pages: scanned.pages };
    if (scanned.hold) payload.hold_review = scanned.hold;
    payload.place = await seatedPlacePayload(venue, seated);
  } else if (place) {
    const google = checksWaived ? null : await googleCheckForSave(subject, place, { seatId: seat.seatId, repHrId: viewer.hrId, isTest });
    if (google?.check.verdict.kind === "match") payload.google = google.record;
    else if (google) payload.hold_review = google.record;
    // The owner's third step, 2026-10-08: and does the signboard in the photo name this customer. A
    // confident negative rides the SAME `hold_review` the Google hold rides, so the already-atomic hold
    // path does all of it — the customer stays under To validate, one review row is raised, and the rep
    // reads only that the system is checking. 🔴 Since 2026-10-17 EVERYTHING BUT A MATCH holds here, and
    // since 2026-10-18 a photo with no readable name is first refused up to twice with what to fix
    // (`signboardDoorAction`); `settleHeldSignboard` below re-reads a held one once and approves it
    // itself if the name is read; the Super Admin is asked only when it cannot be.
    signboard = checksWaived
      ? null
      : await signboardCheckForSave(subject, place, { seatId: seat.seatId, repHrId: viewer.hrId, isTest }, payload.hold_review !== undefined, placeRowRead);
    if (signboard && payload.hold_review === undefined && signboard.holds) {
      payload.hold_review = signboard.record;
      heldBySignboard = true;
    }
    payload.place = await (placeRowRead ?? placePayload(place, seat));
  }

  const result = await callPhoenixCrm<Row>("phoenix_crm_validate_customer", { p: payload });
  // The pages of a fresh timetable, once the save made its first photo the building's board, or the
  // photos ADDED to the board on file (owner, 25 Nov 2026), after its own pages.
  if (timetablePages) await addTimetablePages({ seatId: seat.seatId, actorHrId: viewer.hrId, isTest, ...timetablePages });
  // The RPC knows only the speciality; the type the rep picked is written beside it straight after.
  if (newKind) await saveCustomerKind(String(result.customer_id), newKind);
  const requestKind = text(result.request_kind);
  const validated: ValidateResult = {
    customerId: String(result.customer_id),
    customerName: String(result.customer_name),
    listType: parseListType(result.list_type),
    placeId: String(result.place_id),
    capturedAt: String(result.captured_at),
    restored: result.restored === true,
    gradeRequestId: text(result.grade_request_id),
    status: customerStatusOf(result.status),
    requestId: text(result.request_id),
    requestKind: requestKind ? requestKindOf(requestKind) : null,
    held: result.held === true,
    // Only when the RPC really held it: a scanner hold always rides `hold_review`, so this is belt and
    // braces against telling him "held" about a save that was not.
    heldBecause: result.held === true ? heldBecause : null,
  };
  // A signboard hold is NOT his yet: the system re-reads it first (after the reply, below) and tells him
  // only when every read is spent (`settleHeldSignboard`). Every other hold is his at once, as before.
  const heldReviewId = text(result.review_id);
  const signboardHold = validated.held && heldBySignboard && heldReviewId !== null;
  // 🔴 THE SIGN WINS (owner, 23 Nov 2026; sign-wins-rules.ts). A place only Google held may be approved
  // by the system after the reply, when its sign names the customer. The door did NOT read that sign
  // (`held_elsewhere`, `signboardCheckForSave`), so the read is made after the reply too. He is told
  // about the hold only if the rule left it (below), never about one that is gone a few seconds later.
  // A seating reads no sign at the door, so it is never one of these.
  const signMayWin = validated.held && !heldBySignboard && heldReviewId !== null && signboard?.check.reason === "held_elsewhere";
  if (validated.held && !isTest && !signboardHold && !signMayWin) {
    await notifyValidationReviewWaiting({ customerName: validated.customerName, seat, repHrId: viewer.hrId, reviewId: text(result.review_id) });
  }
  // 🔴 THE RECORDS BELOW GO AFTER THE REPLY (2026-10-16 Phoenix CRM performance audit). Each one is
  // kept AFTER the save and swallows its own failure — `judgeCapture` and `filePlaceCaptureTrust`,
  // `recordPlaceSchedule`, `recordPlaceSignboard`, `withdrawValidationNotConfirmed` and
  // `restampVisitLocationsQuietly` all say "never throws" — so none of them could ever change what the
  // rep is told, and he no longer waits for them. They still run, in this order, once the reply has gone.
  const judgedPlace = place;
  const keptSchedule = schedule;
  const keptSignboard = signboard;
  await afterResponse("phoenix-crm validate: post-save records", async () => {
    // A validated place is the reference point every later visit to this customer is measured against,
    // so a spoof here is worth more to a cheat than a spoofed visit — one fake pin makes a year of
    // visits read "ok". Judged after the save, silently, exactly as a visit is.
    //
    // 🔴 A SEATING IS NOT JUDGED HERE, AND SKIPPING IT IS CORRECT RATHER THAN A HOLE. Both detectors
    // compare READINGS: `judgeCapture` the fixed point against this rep's own history, and
    // `filePlaceCaptureTrust` the pin against the photo's reading. A seated row has neither — its point
    // was copied from the venue, which WAS judged when the rep captured it at the door. Judging it again
    // would file one venue's single capture once per customer seated in it and read as a cluster.
    if (judgedPlace) {
      await judgeCaptureForPlace(viewer, seat.seatId, isTest, validated.placeId, validated.customerId, validated.capturedAt, judgedPlace);
    }
    // What the timetable said, kept on the seated row for every seating and not only the held ones — the
    // same reason the signboard verdict is kept below.
    if (keptSchedule) await recordPlaceSchedule(validated.placeId, keptSchedule);
    // The verdict is kept on the place row for EVERY place and not only the held ones, so "how many
    // validated places has the system actually read the sign of" is a query rather than 643 photographs
    // eyeballed by hand. A plain update, deliberately outside the RPC's transaction: the verdict is a
    // RECORD and the gate is `hold_review`, which the RPC already writes atomically with the row.
    if (keptSignboard) await recordPlaceSignboard(validated.placeId, keptSignboard.check);
    // He validated again, so the "could not be confirmed" notice about his last photo is withdrawn —
    // never left in his bell after the thing it asked for is done.
    if (!validated.held && !isTest) await withdrawValidationNotConfirmed(validated.customerId);
    // His visits from before he had a place get their distance now (owner, 2026-09-29). Never the rep's
    // to see; the managers' place-vs-actual report reads it.
    await restampVisitLocationsQuietly({
      seatId: seat.seatId,
      isTest,
      customerId: validated.customerId,
      actorHrId: viewer.hrId,
      settings: viewer.config.settings,
      scope: "unplaced",
    });
    // 🔴 ONE DOCTOR, THREE LINES (owner, 2026-11-12; line-twins.ts): validated here, so his rows on the other
    // two lines of this area follow — a waiting one takes this place, a validated one whose point agrees
    // moves onto one point. A held validation is not his yet: it is shared when it is approved.
    if (!validated.held) await shareAcrossLinesQuietly(validated.customerId);
    // The held signboard's first re-read, straight after the door's own (owner, 2026-10-17: "Hold;
    // re-read; else you decide"). LAST, because it can take most of a minute, and AFTER the door's
    // verdict is recorded above, so the count it writes is 2.
    if (signboardHold && heldReviewId && judgedPlace) {
      const settled = await settleHeldSignboard(
        {
          customerId: validated.customerId,
          customerName: subject?.name ?? validated.customerName,
          isTest,
          listType: subject?.listType ?? validated.listType,
          photoBrick: await photoBrickOf(placeRowRead),
          photoPath: judgedPlace.photoPath,
          placeId: validated.placeId,
          readsSoFar: 1,
          repHrId: viewer.hrId,
          reviewId: heldReviewId,
          seatId: seat.seatId,
          storedCheck: keptSignboard?.check,
        },
        { seat },
      );
      if (settled === "approved" && !isTest) await withdrawValidationNotConfirmed(validated.customerId);
    }
    // The sign wins: AFTER the door's own record is on the place above, because the read made here
    // replaces it and the rule reads the place's stored sign. A place it left is his, and he is told
    // now, as every other hold is told at the door.
    if (signMayWin && heldReviewId) {
      const won = await signWinsAfterGoogleHold(heldReviewId, validated.placeId);
      if (!won.approved && !isTest) {
        await notifyValidationReviewWaiting({ customerName: validated.customerName, seat, repHrId: viewer.hrId, reviewId: heldReviewId });
      }
    }
  });
  if (validated.requestId && validated.requestKind) {
    await notifyRequestRaised(viewer, seat, isTest, {
      requestId: validated.requestId,
      requestKind: validated.requestKind,
      stage: payload.first_stage as PhoenixCrmRequestStage,
      customerName: validated.customerName,
      listType: validated.listType,
      proposedGrade,
      dropReason: null,
    });
  }
  // A new pin on My map: its landing cards read again rather than waiting out their minute.
  invalidateMyMapSnapshotCache("phoenix-crm-validate-customer");
  return validated;
}

/**
 * Tell the district manager a request is waiting for him. The SFE step has no push of its own — the
 * SFE Manager holds no seat to address — and shows through the Team tab's counter instead.
 */
async function notifyRequestRaised(
  viewer: PhoenixCrmViewer,
  seat: OrgSeat,
  isTest: boolean,
  request: {
    requestId: string;
    requestKind: PhoenixCrmRequestKind;
    stage: PhoenixCrmRequestStage | null;
    customerName: string;
    listType: PhoenixCrmListType;
    proposedGrade: PhoenixCrmGrade | null;
    dropReason: string | null;
  },
): Promise<void> {
  if (request.stage === "sfe") return;
  await notifyPhoenixCrm(
    {
      kind: "request_created",
      org: viewer.org,
      seat,
      requestId: request.requestId,
      requestKind: request.requestKind,
      requesterHrId: viewer.hrId,
      customerName: request.customerName,
      listType: request.listType,
      proposedGrade: request.proposedGrade,
      dropReason: request.dropReason,
    },
    isTest,
  );
}

/**
 * The customer's name, speciality and phone, changed later.
 *
 * Owner, 2026-09-22: validating is the three captures and nothing else — "later can change his name,
 * can change his grade". The grade keeps its proposal flow (the district manager decides it, because it
 * sets the rep's own target); the name and speciality are the rep's own to correct. The territory's rep
 * only, and never on a customer that has left the list.
 *
 * Owner, 2026-09-30: the phone is corrected here too ("Yes, in Change the details"). It moves only when
 * the body carries the key — sent empty it clears the phone — so a caller one release behind, which
 * never sends it, leaves the phone exactly as it was.
 */
export async function renameCustomer(
  viewer: PhoenixCrmViewer,
  raw: unknown,
): Promise<{ customerId: string; customerName: string; speciality: string | null; phone: string | null }> {
  const body = record(raw);
  const { seat, isTest } = territoryForRepWrite(viewer, body.seatId, readTestFlag(body.test));
  if (!isUuid(body.customerId)) throw validationError("Choose the customer to change.");
  const customerId = String(body.customerId).toLowerCase();
  // The visit form's "Speciality missing" step sends the type and speciality alone (owner, 2026-11-19: the
  // rep is asked for it before his next visit): the name, the phone and the board check are not touched.
  if (body.kindOnly === true) return saveKindOnly(seat.seatId, isTest, customerId, body);
  const phone = Object.prototype.hasOwnProperty.call(body, "phone")
    ? await phoneOnFileOrTyped(seat.seatId, isTest, customerId, body.phone)
    : null;
  // The type and the speciality, kept apart (owner, 2026-11-19). A form that offers the Type sends its key;
  // a page loaded before it existed leaves the type as it was and moves only the speciality, as before.
  const kind = Object.prototype.hasOwnProperty.call(body, "customerType") ? await renameKindOf(customerId, body) : null;
  // A clinic doctor's new name is a full name (first and last since 2026-11-26), held against his board (owner, 2026-11-07).
  const named = await fullNameForRename(seat.seatId, isTest, customerId, body);
  const result = await callPhoenixCrm<Row>("phoenix_crm_rename_customer", {
    p: {
      seat_id: seat.seatId,
      actor_hr_id: viewer.hrId,
      is_test: isTest,
      customer_id: customerId,
      name: named.name,
      // Picked from the one list, or an "Other" text — folded into the list name it spells.
      speciality: kind ? kind.speciality : normalizeSpeciality(body.speciality),
      allow_same_name: body.allowSameName === true,
      ...(phone ? { phone: phone.value } : {}),
    },
  });
  if (kind) await saveCustomerKind(customerId, kind);
  if (named.hold) {
    await callPhoenixCrm<Row>("phoenix_crm_hold_full_name", {
      p: {
        seat_id: seat.seatId,
        actor_hr_id: viewer.hrId,
        is_test: isTest,
        customer_id: customerId,
        name: named.hold.name,
        score: named.hold.percent,
        board_names: named.hold.boardNames,
      },
    });
  }
  // The name is what makes a twin, so a completed one is looked at again (line-twins.ts).
  await afterResponse("phoenix-crm: share a renamed customer across the lines", () => shareAcrossLinesQuietly(customerId));
  return {
    customerId: String(result.customer_id),
    customerName: String(result.customer_name),
    speciality: text(result.speciality),
    phone: text(result.phone),
  };
}

type CustomerKind = { customerType: string | null; speciality: string | null };

/** The type and speciality a correction saves, refused when a clinic is left without its speciality. */
async function renameKindOf(customerId: string, body: Record<string, unknown>): Promise<CustomerKind> {
  const { data, error } = await getSupabaseAdmin().from("phoenix_crm_customers").select("list_type").eq("id", customerId).maybeSingle();
  if (error) throw toQueryError(error);
  const listType = text((data as Row | null)?.list_type);
  const kind = splitCustomerKind({ customerType: body.customerType, speciality: body.speciality, listType });
  const problem = customerKindProblem({ ...kind, listType });
  if (problem) throw validationError(problem);
  return kind;
}

/**
 * Only the type and speciality, on a customer of this seat: the visit form asks for them first when a
 * customer still owes one. Unlike the correction screen this save IS the whole request, so a failure throws.
 */
/**
 * The phone a "change the details" screen sends. A number the rule refuses is still accepted when it is
 * the one already on file: the box opens with it, so a rep correcting the speciality of a customer whose
 * old number is wrong is not held up by a phone he never touched. The read happens only then.
 */
async function phoneOnFileOrTyped(
  seatId: string,
  isTest: boolean,
  customerId: string,
  typed: unknown,
): Promise<{ value: string | null }> {
  const phone = parseCustomerPhone(typed);
  if (phone.ok) return { value: phone.value };
  const { data, error } = await getSupabaseAdmin()
    .from("phoenix_crm_customers")
    .select("phone")
    .eq("id", customerId)
    .eq("seat_id", seatId)
    .eq("is_test", isTest)
    .maybeSingle();
  if (error) throw toQueryError(error);
  const saved = text((data as Row | null)?.phone);
  if (isSavedCustomerPhone(typed, saved)) return { value: saved };
  throw validationError(phone.error);
}

async function saveKindOnly(
  seatId: string,
  isTest: boolean,
  customerId: string,
  body: Record<string, unknown>,
): Promise<{ customerId: string; customerName: string; speciality: string | null; phone: string | null }> {
  const supabase = getSupabaseAdmin();
  const read = await supabase
    .from("phoenix_crm_customers")
    .select("id, name, list_type, phone")
    .eq("id", customerId)
    .eq("seat_id", seatId)
    .eq("is_test", isTest)
    .maybeSingle();
  if (read.error) throw toQueryError(read.error);
  const row = read.data as Row | null;
  if (!row) throw validationError("Choose the customer to change.");
  const listType = text(row.list_type);
  const kind = splitCustomerKind({ customerType: body.customerType, speciality: body.speciality, listType });
  const problem = customerKindProblem({ ...kind, listType });
  if (problem) throw validationError(problem);
  const saved = await supabase
    .from("phoenix_crm_customers")
    .update({ customer_type: kind.customerType, speciality: kind.speciality })
    .eq("id", customerId)
    .eq("seat_id", seatId)
    .eq("is_test", isTest);
  if (saved.error) throw toQueryError(saved.error);
  return { customerId, customerName: String(row.name), speciality: kind.speciality, phone: text(row.phone) };
}

/**
 * The type beside the speciality. The save RPCs carry only the speciality, so the type is written straight
 * after them; the table's own trigger (`phoenix_crm_customers_kind_apart`) keeps the pair apart whatever
 * arrives. A failure is logged and never undoes the save — the customer then shows "Speciality missing" and
 * is asked again on the rep's next Edit or visit.
 */
async function saveCustomerKind(customerId: string, kind: CustomerKind): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from("phoenix_crm_customers")
    .update({ customer_type: kind.customerType, speciality: kind.speciality })
    .eq("id", customerId);
  if (error) logError("Phoenix CRM list: the customer's type could not be saved", { error, labels: { event: "phoenix_crm_customer_kind_save_failed", customerId } });
}

/**
 * The name `renameCustomer` saves, and the full name it holds for the Super Admin (owner, 2026-11-07,
 * pm-name-rules.ts). A clinic doctor's NEW name must be three names and is held against what was
 * read off his signboard or timetable: 60%+ is saved; anything less is never refused — the old name
 * stays and the new one waits for the Super Admin or the SFE Manager (owner, 2026-11-07: "let a refused
 * full name wait for my decision instead of blocking the rep"), because a misread signboard must never
 * strand the rep. The doctor is no longer blocked meanwhile, and the rep is never told it waits: his
 * save simply succeeds. An AM account, a pharmacy and a name left as it was keep the old rule.
 */
async function fullNameForRename(
  seatId: string,
  isTest: boolean,
  customerId: string,
  body: Record<string, unknown>,
): Promise<{ name: string; hold: { name: string; percent: number | null; boardNames: string[] } | null }> {
  const supabase = getSupabaseAdmin();
  const read = await supabase
    .from("phoenix_crm_customers")
    .select("name, list_type, status, validated_at")
    .eq("id", customerId)
    .eq("seat_id", seatId)
    .eq("is_test", isTest)
    .maybeSingle();
  throwIfError(read.error);
  const current = read.data as Row | null;
  const typed = cleanText(body.name, CUSTOMER_NAME_MAX);
  const unchanged =
    current !== null && typed !== null && normalizeContactName(typed) === normalizeContactName(String(current.name ?? ""));
  if (!current || String(current.list_type).toUpperCase() !== "PM" || (unchanged && !body.nameParts)) {
    if (!typed || typed.length < 3) throw validationError("Write the customer's full name.");
    return { name: typed, hold: null };
  }
  const full = parseDoctorFullName(body.nameParts, body.name);
  if (!full.ok) throw validationError(full.error);
  const name = cleanText(full.value, CUSTOMER_NAME_MAX) ?? full.value;
  if (normalizeContactName(name) === normalizeContactName(String(current.name ?? ""))) return { name, hold: null };

  const places = await supabase
    .from("phoenix_crm_places")
    .select("signboard_check, schedule_check")
    .eq("customer_id", customerId)
    .eq("seat_id", seatId)
    .eq("is_test", isTest)
    .eq("status", "active");
  throwIfError(places.error);
  const boardNames = ((places.data ?? []) as Row[]).flatMap((place) => [
    ...boardNamesOf(place.signboard_check),
    ...boardNamesOf(place.schedule_check),
  ]);
  const percent = fullNameMatchPercent(name, boardNames);
  const validated = current.validated_at !== null && current.validated_at !== undefined;
  const ruling = fullNameRuling(percent, validated);
  if (ruling === "hold") return { name: String(current.name), hold: { name, percent, boardNames: boardNames.slice(0, 12) } };
  return { name, hold: null };
}

/**
 * Pin one pharmacy as this doctor's primary, or clear it (an empty name clears). The name is a
 * free-text pharmacy the rep chose from the ones his feedback already named; the territory's rep only,
 * and never on a customer that has left the list.
 */
export async function setPrimaryPharmacy(
  viewer: PhoenixCrmViewer,
  raw: unknown,
): Promise<{ customerId: string; primaryPharmacyName: string | null }> {
  const body = record(raw);
  const { seat, isTest } = territoryForRepWrite(viewer, body.seatId, readTestFlag(body.test));
  if (!isUuid(body.customerId)) throw validationError("Choose the customer to change.");
  const result = await callPhoenixCrm<Row>("phoenix_crm_set_primary_pharmacy", {
    p: {
      seat_id: seat.seatId,
      actor_hr_id: viewer.hrId,
      is_test: isTest,
      customer_id: String(body.customerId).toLowerCase(),
      pharmacy_name: cleanText(body.pharmacyName, PHARMACY_NAME_MAX),
    },
  });
  return { customerId: String(result.customer_id), primaryPharmacyName: text(result.primary_pharmacy_name) };
}

/**
 * Add a pharmacy to his own list (owner, 2026-10-03 — pharmacy-call-rules.ts rule 3d): no photo, no
 * hours, no request and no approval. The territory's rep only (the Super Admin in test mode), from the
 * List or from Add visit → Pharmacy visit (`from`).
 *
 * 🔴 ITS NAME, ITS CODE AND ITS LOCATION ARE ALL NEEDED (owner, 6 Dec 2026: "if will enter its data must
 * enter all what I said" — amending "by its name alone", 2026-10-03, and "optional to add its location",
 * 2026-10-09). The code is Pharma Overseas or Ibn Sina, either one, taken as typed
 * (pharmacy-details-rules.ts). One already on his list is asked only for what it does not hold yet. The
 * rule is asked of a screen that shows the boxes (`pharmacyDetailsSent`); the responsible person's
 * phone stays optional.
 *
 * The pin is saved in the SAME call as the name — never a second write that could fail after the first
 * landed and leave a pharmacy whose pin went nowhere — and its geography is resolved here, on the
 * server, through the same resolver a doctor's place uses. The code is filed right after, by its own
 * function; if that fails he reads a refusal and presses again, and the second press files it on the
 * pharmacy the first one added.
 *
 * The name is matched against his list FIRST, by its key and exactly (`matchAddedPharmacy`): one already
 * on it is handed back rather than added twice, and one in his Archive is refused with the way back. The
 * database repeats the exact-name check under a per-territory lock, so a double tap adds one pharmacy.
 */
export async function addPharmacy(
  viewer: PhoenixCrmViewer,
  raw: unknown,
): Promise<{ customerId: string; customerName: string; created: boolean }> {
  const body = record(raw);
  const { seat, isTest } = territoryForRepWrite(viewer, body.seatId, readTestFlag(body.test));
  const lineCode = lineCodeOf(seat);
  const problem = addedPharmacyNameProblem(typeof body.name === "string" ? body.name : null);
  if (problem) throw validationError(problem);
  const name = collapsePharmacyName(String(body.name));
  const phone = parseCustomerPhone(body.phone);
  if (!phone.ok) throw validationError(phone.error);
  const details = pharmacyDetailsSent(body);
  const pin = parsePharmacyPin(body.pin, { required: details !== null });
  if (!pin.ok) throw validationError(pin.error);
  const codes = parsePharmacyCodes(details?.codes);
  if (!codes.ok) throw validationError(codes.error);
  const match = matchAddedPharmacy(name, await loadListedPharmacies(seat.seatId, isTest));
  if (match.kind === "archived") {
    throw validationError(`${match.name} is in your Archive. Open it there to ask to bring it back to your list.`);
  }
  if (details) {
    // One already on his list is asked only for what it does not hold yet; a new one holds nothing.
    const onFile =
      match.kind === "existing"
        ? ((await loadPharmaciesOnFile(seat.seatId, isTest)).find((pharmacy) => pharmacy.customerId === match.customerId) ?? null)
        : null;
    const problem = addedPharmacyDetailsProblem({ codes: details.codes, pinCaptured: pin.value !== null }, onFile);
    if (problem) throw validationError(problem);
  }
  // Already his, and he captured nothing to go with it: hand it back without a write, exactly as before.
  // 🔴 WITH A PHONE, A PIN OR A CODE IN HAND IT STILL GOES THROUGH, because dropping what the rep just
  // gave is the defect — the function fills ONLY the fields that are empty on it and overwrites neither.
  if (match.kind === "existing" && phone.value === null && pin.value === null && codes.value.length === 0) {
    return { customerId: match.customerId, customerName: match.name, created: false };
  }
  const result = await callPhoenixCrm<Row>("phoenix_crm_add_pharmacy", {
    p: {
      seat_id: seat.seatId,
      line_code: lineCode,
      actor_hr_id: viewer.hrId,
      is_test: isTest,
      name,
      from: body.from === "visit" ? "visit" : "list",
      // The row THIS match already found, Arabic-aware — so the database trusts it instead of
      // re-deriving "already on his list" from a weaker, case-only compare that reads "طاهر رمضان"
      // and "صيدلية طاهر رمضان" as two different pharmacies and would otherwise add one twice the
      // moment he also captures a pin or phone (the only path that still calls this function on an
      // "existing" match). Omitted when match.kind is "new", so the function's own name search runs.
      ...(match.kind === "existing" ? { existing_customer_id: match.customerId } : {}),
      // Omitted entirely when he captured nothing, so the function's own "a body with no phone and no
      // pin key does exactly what it did" path is the one that runs.
      ...(phone.value === null ? {} : { phone: phone.value }),
      ...(pin.value === null ? {} : { pin: await resolvePharmacyPinPayload(pin.value, seat) }),
    },
  });
  await filePharmacyDetails({
    seatId: seat.seatId,
    actorHrId: viewer.hrId,
    isTest,
    customerId: String(result.customer_id),
    source: "add_pharmacy",
    codes: codes.value,
    // The pin went in with the name, above.
    pin: null,
  });
  return { customerId: String(result.customer_id), customerName: String(result.customer_name), created: result.created === true };
}

/**
 * Set or correct a pharmacy's location and its responsible person's phone, on one already on his list
 * (owner, 2026-10-09). The pharmacy's own screen and the Pharmacy visit picker both call this.
 *
 * ABSENT MEANS LEAVE IT, NULL MEANS CLEAR IT — the same contract the phone on "Change the details"
 * already has, so a screen that sends only the phone can never blank a pin the rep captured yesterday.
 * The geography is resolved here from the coordinate, never read from the body.
 */
export async function setPharmacyDetails(
  viewer: PhoenixCrmViewer,
  raw: unknown,
): Promise<{ customerId: string; customerName: string; phone: string | null; pinned: boolean }> {
  const body = record(raw);
  const { seat, isTest } = territoryForRepWrite(viewer, body.seatId, readTestFlag(body.test));
  if (!isUuid(body.customerId)) throw validationError("Choose the pharmacy this belongs to.");
  const setsPhone = "phone" in body;
  const setsPin = "pin" in body;
  if (!setsPhone && !setsPin) throw validationError("Capture the pharmacy's location, or write the phone, then save.");
  const phone = await phoneOnFileOrTyped(seat.seatId, isTest, String(body.customerId).toLowerCase(), body.phone);
  const pin = parsePharmacyPin(body.pin);
  if (!pin.ok) throw validationError(pin.error);
  const result = await callPhoenixCrm<Row>("phoenix_crm_set_pharmacy_details", {
    p: {
      seat_id: seat.seatId,
      actor_hr_id: viewer.hrId,
      is_test: isTest,
      customer_id: String(body.customerId).toLowerCase(),
      // `null` is sent deliberately — it is how he clears one. The KEY is what says "set it".
      ...(setsPhone ? { phone: phone.value } : {}),
      ...(setsPin ? { pin: pin.value === null ? null : await resolvePharmacyPinPayload(pin.value, seat) } : {}),
    },
  });
  return {
    customerId: String(result.customer_id),
    customerName: String(result.customer_name),
    phone: text(result.phone),
    pinned: result.pinned === true,
  };
}

export async function addPlace(
  viewer: PhoenixCrmViewer,
  raw: unknown,
): Promise<{ placeId: string; customerId: string; customerName: string; held: boolean; heldBecause: ScheduleHeldBecause | null }> {
  const body = record(raw);
  const { seat, isTest } = territoryForRepWrite(viewer, body.seatId, readTestFlag(body.test));
  // A test account is never refused a second clinic either (test-persona-rules.ts).
  const checksWaived = entryChecksWaived(viewer);
  if (!isUuid(body.customerId)) throw validationError("Choose the customer this place belongs to.");
  const customerId = String(body.customerId).toLowerCase();
  // Who the place is for, read beside the venue and the draft rather than after them (2026-10-16
  // performance audit) — one row by id, which nothing below changes. Handled the moment it starts: a
  // refusal below throws first, and a failure of its own still surfaces where it is awaited.
  const subjectRead = validationSubject(seat.seatId, isTest, "listed", { customerId });
  subjectRead.catch(() => undefined);
  // A customer already validated at his own clinic who ALSO receives in a polyclinic is seated in it
  // here, by the same route a first place takes. He legitimately ends with two places, which is what
  // the five-active cap in `phoenix_crm_add_place` has always allowed for.
  const seated = seatedDraftOf(body);
  const venue = seated ? await sharedPlaceForSeating({ seatId: seat.seatId, isTest, sharedPlaceId: seated.sharedPlaceId }) : null;
  if (seated && venue && !checksWaived) await refuseSeatingAwayFromBuilding({ viewer, seatId: seat.seatId, isTest, venue, seated, customerId });
  let place: PlaceDraft | null = null;
  if (!seated) {
    const parsed = parsePlaceDraft(body.place, { anyAccuracy: checksWaived });
    if (!parsed.ok) {
      // A second clinic's refused reading is filed exactly as the first one's is.
      await recordRefusedReading({
        subjectKind: "place",
        raw: body.place,
        seatId: seat.seatId,
        repHrId: viewer.hrId,
        customerId,
        isTest,
      });
      throw validationError(parsed.error);
    }
    // A second clinic is judged exactly as the first one is (`guardPlaceReadings`, owner, 2026-11-10).
    if (!checksWaived) {
      await refuseFakeLocation({
        subjectKind: "place",
        raw: record(body.place),
        fix: parsed.value,
        photoReading: photoReadingOf(parsed.value),
        isTest,
        org: viewer.org,
        seat,
        senderHrId: viewer.hrId,
        customerId,
        photoPath: parsed.value.photoPath,
        deviceCapturedAt: parsed.value.deviceCapturedAt,
      });
    }
    place = checksWaived ? parsed.value : await guardPlaceReadings({ place: parsed.value, seatId: seat.seatId, repHrId: viewer.hrId, customerId, isTest });
  }
  // The place row is built while the checks run, as `validateCustomer` builds it — see the note there.
  const placeRowRead = place ? placePayload(place, seat) : null;
  placeRowRead?.catch(() => undefined);
  const subject = await subjectRead;
  let signboard: { check: PhoenixCrmSignboardCheck; record: Row; holds: boolean } | null = null;
  let schedule: PhoenixCrmScheduleCheck | null = null;
  let heldBecause: ScheduleHeldBecause | null = null;
  let timetablePages: { append: boolean; firstPhotoPath: string; sharedPlaceId: string; pages: SeatedSchedule["pages"] } | null = null;
  let matched: Row | null = null;
  let holdRecord: Row | null = null;
  let heldBySignboard = false;
  // The customer who is the building takes a place of his own here too, with no timetable (`validateCustomer`).
  const ownBuilding = seated && venue ? await ownBuildingCheck(venue, subject) : null;
  if (seated && venue && !ownBuilding) {
    // Neither Google nor the signboard, for the reason `validateCustomer`'s seated branch records in
    // full: both are judged on the customer's name at HIS door, and this door is the building's.
    //
    // The timetable is the BUILDING's and is read from the venue, not from the body — the same rule,
    // and the same scanner at the door (owner, 2026-10-17).
    const seatedPhoto = effectiveSeatedPhoto(venue, seated);
    const scanned = await scanSeatedTimetable({ subject, venue, seatedPhoto, uploaded: seated.photoUploaded, seatId: seat.seatId, repHrId: viewer.hrId, isTest, checksWaived });
    schedule = scanned.check;
    heldBecause = scanned.heldBecause;
    if (scanned.pages.length > 0) timetablePages = { append: scanned.append, firstPhotoPath: seatedPhoto.path, sharedPlaceId: venue.sharedPlaceId, pages: scanned.pages };
    holdRecord = scanned.hold;
  } else if (place) {
    // Another clinic is checked against Google exactly as the first one is (owner, 2026-10-03). Held, it
    // is saved and waits for the Super Admin; the customer, already validated, is not touched.
    const google = checksWaived ? null : await googleCheckForSave(subject, place, { seatId: seat.seatId, repHrId: viewer.hrId, isTest });
    // And its signboard is read exactly as the first one's is (2026-10-08) — a second doorway is a
    // second identification, not a free pass on the strength of the first.
    const googleHolds = google !== null && google.check.verdict.kind !== "match";
    signboard = checksWaived ? null : await signboardCheckForSave(subject, place, { seatId: seat.seatId, repHrId: viewer.hrId, isTest }, googleHolds, placeRowRead);
    // Everything but a match holds at the door since 2026-10-17, and is re-read below (`validateCustomer`).
    heldBySignboard = !googleHolds && signboard !== null && signboard.holds;
    holdRecord = googleHolds ? (google as { record: Row }).record : heldBySignboard && signboard ? signboard.record : null;
    if (google?.check.verdict.kind === "match") matched = google.record;
  }
  const result = await callPhoenixCrm<Row>("phoenix_crm_add_place", {
    p: {
      seat_id: seat.seatId,
      actor_hr_id: viewer.hrId,
      is_test: isTest,
      customer_id: customerId,
      place:
        seated && venue
          ? ownBuilding
            ? ownBuildingPlacePayload(venue, seated, ownBuilding)
            : await seatedPlacePayload(venue, seated)
          : await (placeRowRead ?? placePayload(place as PlaceDraft, seat)),
      ...(matched ? { google: matched } : {}),
      ...(holdRecord ? { hold_review: holdRecord } : {}),
    },
  });
  // The pages of a fresh timetable, once the save made its first photo the building's board, or the
  // photos ADDED to the board on file (owner, 25 Nov 2026), after its own pages.
  if (timetablePages) await addTimetablePages({ seatId: seat.seatId, actorHrId: viewer.hrId, isTest, ...timetablePages });
  const added = {
    placeId: String(result.place_id),
    customerId: String(result.customer_id),
    customerName: String(result.customer_name),
    held: result.held === true,
    heldBecause: result.held === true ? heldBecause : null,
  };
  // A signboard hold is re-read before he is asked, exactly as in `validateCustomer`.
  const heldReviewId = text(result.review_id);
  const signboardHold = added.held && heldBySignboard && heldReviewId !== null;
  // The sign wins, exactly as in `validateCustomer`: told only if the rule left it.
  const signMayWin = added.held && !heldBySignboard && heldReviewId !== null && signboard?.check.reason === "held_elsewhere";
  if (added.held && !isTest && !signboardHold && !signMayWin) {
    await notifyValidationReviewWaiting({ customerName: added.customerName, seat, repHrId: viewer.hrId, reviewId: text(result.review_id) });
  }
  // After the reply, for the reason `validateCustomer` gives: each of these is a record kept after the
  // save that swallows its own failure, so the rep never waited on anything they could tell him.
  const judgedPlace = place;
  const keptSignboard = signboard;
  const keptSchedule = schedule;
  await afterResponse("phoenix-crm add place: post-save records", async () => {
    // A second place is a second reference point, judged exactly as the first one is — unless it is a
    // seating, which carries no reading of its own to judge (`validateCustomer` records why in full).
    if (judgedPlace) {
      const issuedAt = await photoSlotIssuedAt(judgedPlace.photoPath).catch(() => null);
      if (issuedAt) await judgeCaptureForPlace(viewer, seat.seatId, isTest, added.placeId, added.customerId, issuedAt, judgedPlace);
    }
    if (keptSignboard) await recordPlaceSignboard(added.placeId, keptSignboard.check);
    if (keptSchedule) await recordPlaceSchedule(added.placeId, keptSchedule);
    if (signboardHold && heldReviewId && judgedPlace && subject) {
      await settleHeldSignboard(
        {
          customerId: added.customerId,
          customerName: subject.name,
          isTest,
          listType: subject.listType,
          photoBrick: await photoBrickOf(placeRowRead),
          photoPath: judgedPlace.photoPath,
          placeId: added.placeId,
          readsSoFar: 1,
          repHrId: viewer.hrId,
          reviewId: heldReviewId,
          seatId: seat.seatId,
          storedCheck: keptSignboard?.check,
        },
        { seat },
      );
    }
    if (signMayWin && heldReviewId) {
      const won = await signWinsAfterGoogleHold(heldReviewId, added.placeId);
      if (!won.approved && !isTest) {
        await notifyValidationReviewWaiting({ customerName: added.customerName, seat, repHrId: viewer.hrId, reviewId: heldReviewId });
      }
    }
    // The clinic is his on the other two lines as well (owner, 2026-12-24). A held one follows when it is approved.
    if (!added.held) await shareAcrossLinesQuietly(added.customerId);
  });
  return added;
}

/** What the rep is told once a new signboard photo is saved. Never names a check or a model. */
const SIGNBOARD_RETAKE_SAVED_TEXT: Record<"confirmed" | "checking", string> = {
  confirmed: "The customer's name was read on the new photo. This place is confirmed.",
  checking: "The new photo is saved. The system is checking this place.",
};

/**
 * "Retake the signboard photo" — a rep replaces the photo of a place the system sent back to him
 * (2026-10-18: the old places filed "Not readable" whose photo shows no readable name). The new photo is
 * read at once by the SAME door scanner a new place meets: refused up to twice with what to fix, then
 * saved. A confirmed name confirms the place, and approves it by the system when it was held.
 *
 * 🔴 ONLY A PLACE WAITING ON A NEW PHOTO TAKES ONE (`signboardRetakeWaiting`). A place's photo is its
 * evidence; a door that swapped it on request would let any validated place be re-dressed after the
 * fact. The location never moves (20260923020000): only the photo and what was read in it change, and
 * the replaced photo is kept in the place's own event.
 */
export async function retakePlaceSignboard(
  viewer: PhoenixCrmViewer,
  raw: unknown,
): Promise<{ placeId: string; customerId: string; confirmed: boolean; message: string }> {
  const body = record(raw);
  if (!isUuid(body.placeId)) throw validationError("Choose the place to photograph again.");
  const placeId = String(body.placeId).toLowerCase();
  const { seat, isTest } = territoryForRepWrite(viewer, body.seatId, readTestFlag(body.test));
  const photoPath = text(body.photoPath);
  if (!photoPath) throw validationError("Take a live photo of the customer's nameplate.");

  const { data, error } = await getSupabaseAdmin()
    .from("phoenix_crm_places")
    .select("id, customer_id, seat_id, status, shared_place_id, lat, lon, brick_name, signboard_check, customer:phoenix_crm_customers!inner(name, list_type)")
    .eq("id", placeId)
    .eq("seat_id", seat.seatId)
    .eq("is_test", isTest)
    .maybeSingle();
  throwIfError(error);
  const row = (data ?? null) as Row | null;
  if (!row || row.status !== "active" || row.shared_place_id) throw notFoundError("This place is no longer on the list. Reload the list.");
  if (!signboardRetakeWaiting(row.signboard_check)) throw validationError("This place's signboard photo is not waiting for a new one.");
  const customer = (Array.isArray(row.customer) ? row.customer[0] : row.customer) as Row | null;
  const customerName = String(customer?.name ?? "");
  const listType = parseListType(customer?.list_type);
  const customerId = String(row.customer_id);

  // Taken at the place: the photo's own reading must put it within a visit's line of the frozen point.
  const fix = { lat: Number(body.shutterLat), lon: Number(body.shutterLon) };
  if (!isUsableFix(body.shutterLat, body.shutterLon)) throw validationError("Turn on location for this site, then take the photo again.");
  const accuracy = Number(body.shutterAccuracyMeters);
  const away = distanceMeters(fix, { lat: Number(row.lat), lon: Number(row.lon) });
  if (!signboardRetakeIsAtThePlace(away, Number.isFinite(accuracy) ? accuracy : null)) {
    // Phoenix CRM validation audit, 14 Nov 2026: this sentence printed the rep's own distance in metres.
    // Golden Rule #1 — he is never shown the line or his metres — so it is one fixed sentence now.
    throw validationError(SIGNBOARD_RETAKE_AWAY_FROM_PLACE);
  }

  const check = await readPlaceSignboard({ customerName, isTest, listType, photoBrick: text(row.brick_name), photoPath, repHrId: viewer.hrId, seatId: seat.seatId });
  const key = signboardRefusalKey({ customerId, customerName, placeId });
  const earlierTries = signboardAsksForAPhoto(check, listType) && key ? await countSignboardRefusals({ key, repHrId: viewer.hrId, isTest }) : 0;
  const action = signboardDoorAction(check, earlierTries, listType);
  if (action.kind === "retake") {
    if (await signboardRefusalRecorded(key, action.reason, { customerId, isTest, photoPath, repHrId: viewer.hrId, seatId: seat.seatId })) {
      throw validationError(action.message, SIGNBOARD_RETAKE_CODE);
    }
  }

  // Saved: the request is answered whatever was read. A photo still not read after the tries is final
  // for the reader and the Super Admin's on the board — never sent back to the rep a second time.
  // Phoenix CRM validation audit, 14 Nov 2026: the new photo used to inherit the OLD photo's read count,
  // so a held place whose reads were spent was never read again. A new photo starts its own count at the
  // door's read (`signboardRetakeCheckToKeep`), which the hourly re-read of held places then picks up.
  const kept = signboardRetakeCheckToKeep(check);
  await callPhoenixCrm<Row>("phoenix_crm_retake_place_signboard", {
    p: {
      seat_id: seat.seatId,
      actor_hr_id: viewer.hrId,
      is_test: isTest,
      place_id: placeId,
      photo_path: photoPath,
      signboard_check: jsonbSafe(kept),
    },
  });

  const confirmed = check.verdict === "match";
  await afterResponse("phoenix-crm signboard retake: settle", async () => {
    // This door keeps its reading itself, so the days on the new sign are set here (`recordPlaceSignboard`).
    await fixDaysFromSign(placeId, kept);
    const { data: reviews } = await getSupabaseAdmin()
      .from("phoenix_crm_validation_reviews")
      .select("id")
      .eq("place_id", placeId)
      .eq("status", "pending")
      .eq("google->>verdict", "signboard")
      .limit(1);
    const reviewId = text(((reviews ?? []) as Row[])[0]?.id);
    if (confirmed && reviewId) {
      if (await approveHeldSignboardBySystem(reviewId)) {
        if (!isTest) await withdrawValidationNotConfirmed(customerId);
        return;
      }
      // 🔴 A CONFIRMED SIGN ON A SHORT-NAMED CLINIC CUSTOMER IS HANDED OVER NOW (owner, 14 Nov 2026, the
      // items the audit left). The system never approves one or two names (`approveHeldSignboardBySystem`),
      // so the review stays waiting, and nobody was told until the hourly re-read met it. The Super Admin is
      // told here, with the notice the hold itself raises; one key per review, so the re-read adds no second.
      if (!isTest && approvalNeedsFullName({ listType, customerName })) {
        await notifyValidationReviewWaiting({ customerName, seat, repHrId: viewer.hrId, reviewId });
      }
      return;
    }
    // Another clear name on a place nobody is holding goes to the Super Admin's board, as the night files it.
    if (!reviewId && check.verdict === "other_name") {
      // Phoenix CRM validation audit, 14 Nov 2026: this flag was filed on ONE reading. Nothing reaches
      // the integrity board unless two readings agree, so the stored photo is read once more — here,
      // after the reply, so the rep waits for none of it — and filed only if the second reading says
      // the same. On disagreement the place is kept `unconfirmed` with the first reading's text, the
      // night pass reads it again, and nothing is filed.
      const second = await readStoredPlaceSignboard({ customerName, listType, photoBrick: text(row.brick_name), photoPath });
      const settled = signboardAfterSecondReading(kept, second);
      if (settled.verdict !== "other_name") {
        await recordPlaceSignboard(placeId, settled);
        return;
      }
      await filePlaceSignboardFlag({
        placeId,
        seatId: seat.seatId,
        repHrId: viewer.hrId,
        customerId,
        isTest,
        flag: "sign_other_name",
        signals: { signText: check.signText, personNames: check.personNames, placeNames: check.placeNames, note: check.note },
        fixed: { lat: Number(row.lat), lon: Number(row.lon), accuracyMeters: null, capturedAt: new Date() },
      });
    }
  });
  return { confirmed, customerId, message: SIGNBOARD_RETAKE_SAVED_TEXT[confirmed ? "confirmed" : "checking"], placeId };
}

/**
 * Editing a place's timings and details (no new photo: the change is kept in the events).
 *
 * The rep edits his customer's days and hours and the place's name.
 *
 * 🔴 REMOVING A PLACE IS NOT HERE ANY MORE — it is `retirePlace` (server/place-move.ts), and this door
 * refuses it. Both doors reached the same `phoenix_crm_update_place` and `assertPlaceMover` guarded both,
 * so it was never a privilege hole; what it was is a SECOND implementation, and since 2026-10-02 a
 * removal carries a written reason and re-measures every visit to the customer. A removal through this
 * path would have done neither, silently, and nothing on screen would say so.
 */
export async function updatePlace(viewer: PhoenixCrmViewer, raw: unknown): Promise<{ placeId: string; customerId: string }> {
  const body = record(raw);
  if (!isUuid(body.placeId)) throw validationError("Choose the place to change.");
  const placeId = String(body.placeId).toLowerCase();
  if (body.action === "retire") {
    throw validationError("Removing a clinic is done from the clinic itself, with the reason for removing it.");
  }
  if (body.action !== "edit") throw validationError("Reload the page and try again.");
  const { seat, isTest } = territoryForRepWrite(viewer, body.seatId, readTestFlag(body.test));

  const timings = parseTimings(body.timings);
  if (!timings.ok) throw validationError(timings.error);
  // An edit changes what the rep WROTE — the place's name and its days and hours. It never reaches
  // the location: the clean address, the part of town, the brick, the area and the region were
  // resolved from the captured coordinates and are the customer's record now (owner, 2026-09-23).
  // They are not read from the body and not passed back through, so `phoenix_crm_update_place` has
  // nothing to write them from even if an older phone still sends them.
  const payload: Row = {
    seat_id: seat.seatId,
    actor_hr_id: viewer.hrId,
    is_test: isTest,
    place_id: placeId,
    action: "edit",
    timings: timings.timings,
    label: cleanText(body.label, PLACE_TEXT_MAX),
  };
  const result = await callPhoenixCrm<Row>("phoenix_crm_update_place", { p: payload });
  return { placeId: String(result.place_id), customerId: String(result.customer_id) };
}

/**
 * The rep asks: a grade change (the district manager alone), or — the district manager, then SFE —
 * to drop a listed customer, to add one waiting outside the list, or to bring one back from the Archive.
 */
export async function createListRequest(
  viewer: PhoenixCrmViewer,
  raw: unknown,
): Promise<{ requestId: string; kind: PhoenixCrmRequestKind; stage: PhoenixCrmRequestStage | null }> {
  const body = record(raw);
  const { seat, isTest } = territoryForRepWrite(viewer, body.seatId, readTestFlag(body.test));
  const lineCode = lineCodeOf(seat);
  const kind: PhoenixCrmRequestKind | null =
    body.kind === "grade" || body.kind === "drop" || body.kind === "add" || body.kind === "restore" ? (body.kind as PhoenixCrmRequestKind) : null;
  if (!kind) throw validationError("Reload the page and try again.");
  const customerId = isUuid(body.customerId) ? String(body.customerId).toLowerCase() : null;
  const contact = Number(body.referenceContactCrmId);
  const referenceContactCrmId = !customerId && kind === "drop" && Number.isSafeInteger(contact) && contact > 0 ? contact : null;
  if (!customerId && referenceContactCrmId === null) throw validationError("Choose the customer this request is for.");

  const payload: Row = {
    seat_id: seat.seatId,
    line_code: lineCode,
    actor_hr_id: viewer.hrId,
    is_test: isTest,
    kind,
    customer_id: customerId,
    reference_contact_crm_id: referenceContactCrmId,
    first_stage: firstRequestStage(territoryReviewer(viewer.org, seat.seatId) !== null),
  };
  let proposedGrade: PhoenixCrmGrade | null = null;
  let dropReason: string | null = null;
  if (kind === "grade" || kind === "add") {
    proposedGrade = parseGrade(body.proposedGrade);
    if (!proposedGrade) throw validationError("Choose the grade you propose (A, B or C).");
    payload.proposed_grade = proposedGrade;
  } else if (kind === "drop") {
    const drop = parseDropDraft(body, { requireNote: true });
    if (!drop.ok) throw validationError(drop.error);
    dropReason = drop.value.reason;
    payload.drop_reason = drop.value.reason;
    payload.note = drop.value.note;
  } else {
    payload.note = cleanText(body.note, 500);
  }
  if (kind === "restore" && customerId) await refuseAMergedDuplicate(customerId);

  const result = await callPhoenixCrm<Row>("phoenix_crm_create_request", { p: payload });
  const requestId = String(result.request_id);
  const stage = isRequestStage(result.stage) ? result.stage : null;
  await notifyRequestRaised(viewer, seat, isTest, {
    requestId,
    requestKind: kind,
    stage,
    customerName: String(result.customer_name),
    listType: parseListType(result.list_type),
    proposedGrade,
    dropReason,
  });
  return { requestId, kind, stage };
}

/**
 * A row merged away as the same doctor as another on the list is never brought back by a request (sweep, 11 Nov
 * 2026: three came back on 13 Oct and one list held each doctor twice). Asked here, at the filing, so nobody
 * approves a request only for the last step to refuse it; the database trigger
 * (public.phoenix_crm_customers_no_merged_return) refuses it again whatever the door. The owner's own reversal,
 * two different doctors sharing one name, is recorded as `merge_reversed` and passes.
 */
async function refuseAMergedDuplicate(customerId: string): Promise<void> {
  const { data, error } = await getSupabaseAdmin().rpc("phoenix_crm_customer_merged_away", { p_customer_id: customerId });
  throwIfError(error);
  if (data === true) throw phoenixCrmRefusal({ message: "phoenix_crm:merged_duplicate" }) ?? new Error("phoenix_crm:merged_duplicate");
}

/**
 * The rep drops a customer he met outside his list instead of asking to add him — no approval: the
 * customer was never on the list, so nothing leaves it. He goes to the Archive, and the visits made to
 * him never count.
 */
export async function archiveOutsideCustomer(viewer: PhoenixCrmViewer, raw: unknown): Promise<{ customerId: string; customerName: string }> {
  const body = record(raw);
  const { seat, isTest } = territoryForRepWrite(viewer, body.seatId, readTestFlag(body.test));
  if (!isUuid(body.customerId)) throw validationError("Choose the customer to drop.");
  const result = await callPhoenixCrm<Row>("phoenix_crm_archive_outside", {
    p: {
      seat_id: seat.seatId,
      actor_hr_id: viewer.hrId,
      is_test: isTest,
      customer_id: String(body.customerId).toLowerCase(),
      note: cleanText(body.note, 500),
    },
  });
  return { customerId: String(result.customer_id), customerName: String(result.customer_name) };
}

/**
 * The SFE Manager manages the Archive (owner, 2026-09-29): he can bring a customer back to the list
 * himself. It is filed as a bring-back request at the SFE step and decided in the same breath, so the
 * Archive's history reads the same whoever moved the customer — a request, who decided it, and when.
 */
export async function sfeBringBack(viewer: PhoenixCrmViewer, raw: unknown): Promise<{ requestId: string; customerId: string }> {
  const body = record(raw);
  const { seat, isTest } = territoryForRead(viewer, body.seatId, readTestFlag(body.test));
  assertListRequestApprover(viewer, seat, isTest, "sfe");
  if (!isUuid(body.customerId)) throw validationError("Choose the customer to bring back.");
  const customerId = String(body.customerId).toLowerCase();
  const note = cleanText(body.note, 500);
  await refuseAMergedDuplicate(customerId);
  // Where the Super Admin left this customer, only the Super Admin changes (owner, 2026-11-20).
  await assertListStandingIsNotSuperAdmins(viewer, customerId, isTest);
  // 🔴 FILED AND DECIDED IN ONE DATABASE CALL, here and in `sfeDropFromList`: both happen or neither does. As two
  // calls, a failure in between left a request waiting at the SFE step that nobody had filed for review.
  const created = await callPhoenixCrm<Row>("phoenix_crm_file_and_decide_request", {
    p: {
      seat_id: seat.seatId,
      line_code: lineCodeOf(seat),
      actor_hr_id: viewer.hrId,
      is_test: isTest,
      kind: "restore",
      customer_id: customerId,
      first_stage: "sfe",
      note,
      decision: "approve",
      stage: "sfe",
    },
  });
  await afterResponse("phoenix-crm: share a customer brought back across the lines", () => shareAcrossLinesQuietly(customerId));
  return { requestId: String(created.request_id), customerId };
}

/**
 * The SFE Manager drops an irrelevant customer off a rep's list himself (owner, 2026-10-06: "make the
 * sfe able to enter on any med rep list and delete or drop from it any irrelevant customer").
 *
 * Filed as a `drop` request at the SFE step and decided in the same breath — exactly as `sfeBringBack`
 * does, and for the same reason: the Archive then reads the same whoever took the customer off the
 * list, with a reason, a decider and a time, rather than a customer who silently disappeared. Both halves
 * are ONE call, `phoenix_crm_file_and_decide_request`: as two calls, a second that failed left the request waiting at
 * the SFE step, and his next press was refused as already pending.
 *
 * 🔴 IT DOES NOT SHORTEN THE REP'S OWN PATH. A rep asking to drop a customer still goes to his
 * district manager and then to SFE (`createListRequest`): that ask is about the rep's own work, and the
 * two steps are the owner's rule of 2026-09-29. This is the SFE reaching into the list from outside it.
 *
 * The rep is not notified. A decided request notifies whoever ASKED, which here is the SFE himself, and
 * the rep asked for nothing; a notice invented for him would be the module telling him his list was
 * inspected (Golden Rule #1). What protects his figures instead is the plan report, which takes the
 * days after a customer leaves out of his denominator.
 */
export async function sfeDropFromList(
  viewer: PhoenixCrmViewer,
  raw: unknown,
): Promise<{ requestId: string; customerId: string; customerName: string }> {
  const body = record(raw);
  const { seat, isTest } = territoryForRead(viewer, body.seatId, readTestFlag(body.test));
  assertListCurator(viewer, seat, isTest);
  if (!isUuid(body.customerId)) throw validationError("Choose the customer to drop.");
  const customerId = String(body.customerId).toLowerCase();
  // Where the Super Admin left this customer, only the Super Admin changes (owner, 2026-11-20).
  await assertListStandingIsNotSuperAdmins(viewer, customerId, isTest);
  const drop = parseDropDraft(body);
  if (!drop.ok) throw validationError(drop.error);

  const created = await callPhoenixCrm<Row>("phoenix_crm_file_and_decide_request", {
    p: {
      seat_id: seat.seatId,
      line_code: lineCodeOf(seat),
      actor_hr_id: viewer.hrId,
      is_test: isTest,
      kind: "drop",
      customer_id: customerId,
      first_stage: "sfe",
      drop_reason: drop.value.reason,
      note: drop.value.note,
      decision: "approve",
      stage: "sfe",
    },
  });
  return { requestId: String(created.request_id), customerId, customerName: String(created.customer_name) };
}

/**
 * The SFE Manager hands a customer from one rep's list to another's, choosing where (owner,
 * 2026-10-06: "or move this customer to and choose where").
 *
 * The customer TRAVELS — same row, same grade and potential, same validation, same clinics, a new seat
 * and that seat's line (`phoenix_crm_move_customer`). He is not dropped here and re-added there: a
 * validated place is fixed forever and is keyed on the customer, so re-adding would make the new rep
 * capture a second place for one doorway — the duplicate the duplicates board exists to catch.
 *
 * The destination is a rep SEAT the viewer reaches, which is also how a list is owned (owner's pick,
 * 2026-10-02: a seat's list belongs to the seat, not to the person), so a seat nobody holds today is a
 * legitimate destination and its line is read from the organogram rather than from the phone.
 */
export async function moveCustomerToSeat(
  viewer: PhoenixCrmViewer,
  raw: unknown,
): Promise<{ customerId: string; customerName: string; toSeatId: string; places: number }> {
  const body = record(raw);
  const { seat, isTest } = territoryForRead(viewer, body.seatId, readTestFlag(body.test));
  assertListCurator(viewer, seat, isTest);
  if (!isUuid(body.customerId)) throw validationError("Choose the customer to move.");
  const toSeatId = String(body.toSeatId ?? "").trim();
  if (!toSeatId) throw validationError("Choose the rep to move this customer to.");
  if (toSeatId === seat.seatId) throw validationError("That is the rep this customer is with already. Choose a different rep.");
  // The destination is resolved in the organogram and checked against the viewer's own reach — a seat
  // id arriving from a phone is never trusted, and a picker is never wider than its viewer.
  const target = viewer.scopeTerritories.find((entry) => entry.seatId === toSeatId);
  if (!target) throw forbiddenError("That rep is not one you can move a customer to.");
  const toLineCode = lineCodeOf(target);
  // The destination must be one he could curate too: moving a customer onto a list is a change to that
  // list, and the same people may make it.
  assertListCurator(viewer, target, isTest);
  const reason = cleanText(body.reason, CUSTOMER_MOVE_REASON_MAX);
  if (!reason || reason.length < CUSTOMER_MOVE_REASON_MIN) {
    throw validationError(`Write why the customer is moving (at least ${CUSTOMER_MOVE_REASON_MIN} characters).`);
  }
  // Where the Super Admin left this customer, only the Super Admin changes (owner, 2026-11-20).
  await assertListStandingIsNotSuperAdmins(viewer, String(body.customerId).toLowerCase(), isTest);

  const result = await callPhoenixCrm<Row>("phoenix_crm_move_customer", {
    p: {
      actor_hr_id: viewer.hrId,
      is_test: isTest,
      customer_id: String(body.customerId).toLowerCase(),
      from_seat_id: seat.seatId,
      to_seat_id: toSeatId,
      to_line_code: toLineCode,
      reason,
    },
  });
  // The seat he left can mint him back as pending on its next read; the planners must not skip that
  // mint on a stamp taken before the move (2026-10-23, every page change under 1 second).
  forgetReferenceMints([seat.seatId, toSeatId]);
  // He may have twins in the area he moved to (line-twins.ts).
  await afterResponse("phoenix-crm: share a moved customer across the lines", () => shareAcrossLinesQuietly(String(result.customer_id)));
  return {
    customerId: String(result.customer_id),
    customerName: String(result.customer_name),
    toSeatId: String(result.to_seat_id),
    places: Number(result.places ?? 0),
  };
}

export async function withdrawListRequest(viewer: PhoenixCrmViewer, raw: unknown): Promise<{ requestId: string }> {
  const body = record(raw);
  const { seat, isTest } = territoryForRepWrite(viewer, body.seatId, readTestFlag(body.test));
  if (!isUuid(body.requestId)) throw validationError("Choose the request to withdraw.");
  const result = await callPhoenixCrm<Row>("phoenix_crm_withdraw_request", {
    p: { seat_id: seat.seatId, actor_hr_id: viewer.hrId, is_test: isTest, request_id: String(body.requestId).toLowerCase() },
  });
  // A drop that waited kept him out of the line sharing; withdrawn, he is offered again (line-twins.ts). The
  // function answers with no customer, so he is read from the request.
  if (result.kind === "drop") {
    await afterResponse("phoenix-crm: share after a withdrawn drop", async () => {
      const { data, error } = await getSupabaseAdmin().from("phoenix_crm_list_requests").select("customer_id").eq("id", String(result.request_id)).maybeSingle();
      throwIfError(error);
      await shareAcrossLinesQuietly(text((data as Row | null)?.customer_id));
    });
  }
  return { requestId: String(result.request_id) };
}

/**
 * SFE sends the request SFE holds back to the rep for a comment (owner, 2026-10-12). It is not a
 * decision: the request stays pending, with the rep, and returns to the step it left the moment he
 * answers. The note is required, and only the step SFE holds can be returned — the district manager's own
 * step never is, except by the Administrator, who returns a request at any step in its holder's place
 * (owner, 2026-11-27: "approve reject or return for edit any approval type … any step any status").
 */
export async function returnListRequestForComment(
  viewer: PhoenixCrmViewer,
  raw: unknown,
): Promise<{ requestId: string; stage: "rep" }> {
  const body = record(raw);
  if (!isUuid(body.requestId)) throw validationError("Choose the request to return.");
  const note = cleanText(body.note, RETURN_NOTE_MAX);
  if (!note) throw validationError(RETURN_NOTE_REQUIRED);

  const requestId = String(body.requestId).toLowerCase();
  const { data, error } = await getSupabaseAdmin()
    .from("phoenix_crm_list_requests")
    .select("id, seat_id, is_test, kind, status, stage, customer_id")
    .eq("id", requestId)
    .maybeSingle();
  throwIfError(error);
  const request = data as Row | null;
  if (!request) throw notFoundError("This request is no longer there. Reload the page.");
  const seat = viewer.org.seats.get(String(request.seat_id));
  if (!seat) throw notFoundError("This territory is no longer in the organogram. Reload the page.");
  const isTest = request.is_test === true;
  const kind = requestKindOf(request.kind);
  if (request.status !== "pending") throw validationError("This request has already been decided. Reload the page.");
  if (isWithRep(request.stage)) throw validationError("This request has already been returned to the rep.");
  const stage = isRequestStage(request.stage) ? request.stage : null;
  // The Administrator returns at any step, in its holder's place, and is no step himself (owner,
  // 2026-11-27); everyone else returns only the step SFE holds and decides.
  const asAdministrator = canOverrideDecision(viewer, isTest);
  if (!asAdministrator) assertListRequestApprover(viewer, seat, isTest, stage);
  const allowed = canReturnForComment({
    kind,
    status: "pending",
    stage,
    withRep: false,
    canDecide: true,
    hasReviewer: territoryReviewer(viewer.org, seat.seatId) !== null,
    asAdministrator,
  });
  if (!allowed) throw validationError("Only the step SFE holds can be returned for a comment.");

  const result = await callPhoenixCrm<Row>("phoenix_crm_return_request", {
    p: { request_id: requestId, actor_hr_id: viewer.hrId, is_test: isTest, note, stage, as_administrator: asAdministrator },
  });
  const requesterHrId = text(result.requested_by_hr_id);
  if (requesterHrId) {
    await notifyPhoenixCrm(
      {
        kind: "request_returned",
        seat,
        requestId,
        requestKind: kind,
        returnerHrId: viewer.hrId,
        requesterHrId,
        customerName: String(result.customer_name),
        note,
        returnedAt: text(result.returned_at) ?? new Date().toISOString(),
        backTo: result.returned_from_stage === "manager" ? "manager" : result.returned_from_stage === "sfe" ? "sfe" : null,
      },
      isTest,
    );
  }
  return { requestId, stage: "rep" };
}

/** The rep's comment on a returned request. It goes straight back to the step it left (`stageAfterReturn`). */
export async function answerReturnedRequest(
  viewer: PhoenixCrmViewer,
  raw: unknown,
): Promise<{ requestId: string; stage: PhoenixCrmRequestStage | null }> {
  const body = record(raw);
  const { seat, isTest } = territoryForRepWrite(viewer, body.seatId, readTestFlag(body.test));
  if (!isUuid(body.requestId)) throw validationError("Choose the request to answer.");
  const reply = cleanText(body.reply, RETURN_NOTE_MAX);
  if (!reply) throw validationError(RETURN_REPLY_REQUIRED);
  const result = await callPhoenixCrm<Row>("phoenix_crm_answer_request", {
    p: { seat_id: seat.seatId, actor_hr_id: viewer.hrId, is_test: isTest, request_id: String(body.requestId).toLowerCase(), reply },
  });
  const returnerHrId = text(result.returned_by_hr_id);
  if (returnerHrId) {
    await notifyPhoenixCrm(
      {
        kind: "request_answered",
        seat,
        requestId: String(result.request_id),
        requestKind: requestKindOf(result.kind),
        requesterHrId: text(result.requested_by_hr_id) ?? viewer.hrId,
        returnerHrId,
        customerName: String(result.customer_name),
        reply,
        answeredAt: text(result.replied_at) ?? new Date().toISOString(),
      },
      isTest,
    );
  }
  return { requestId: String(result.request_id), stage: isRequestStage(result.stage) ? result.stage : null };
}

/**
 * A decision on a list request. Refusing needs a note for the rep.
 *
 * A grade change is the district manager's alone. A drop, an add or a bring-back takes two steps — the
 * district manager, then SFE — and the step being decided is read from the ROW, never from the phone;
 * a phone that names a step only makes the database refuse if the request has already moved on (two
 * people deciding at once). At the district manager's step of an add he confirms or changes the A/B/C
 * grade and must set the customer's potential (AA..BC).
 */
export async function decideListRequest(
  viewer: PhoenixCrmViewer,
  raw: unknown,
): Promise<{ requestId: string; status: "approved" | "refused" | "pending"; stage: PhoenixCrmRequestStage | null; final: boolean }> {
  const body = record(raw);
  if (!isUuid(body.requestId)) throw validationError("Choose the request to decide.");
  const decision = body.decision === "approve" ? "approve" : body.decision === "refuse" ? "refuse" : null;
  if (!decision) throw validationError("Choose approve or refuse.");
  const note = cleanText(body.note, 500);
  if (decision === "refuse" && !note) throw validationError("Write a note for the rep explaining why.");

  const requestId = String(body.requestId).toLowerCase();
  const { data, error } = await getSupabaseAdmin()
    .from("phoenix_crm_list_requests")
    .select("id, seat_id, is_test, kind, status, stage, manager_decided_at, manager_note, customer_id, returned_from_stage, approved_grade, potential_grade, decided_by_hr_id, manager_decided_by_hr_id, admin_decided_by_hr_id")
    .eq("id", requestId)
    .maybeSingle();
  throwIfError(error);
  const request = data as Row | null;
  if (!request) throw notFoundError("This request is no longer there. Reload the page.");
  // 🔴 A DECIDED REQUEST IS ANSWERED BEFORE ANY STEP IS READ FROM IT. Its stage is cleared once it is
  // final, and a null stage is how a GRADE change reads — so a second press of Approve (or a retry whose
  // first answer was lost) reached the grade gate and told the SFE Manager "Only the territory's
  // reviewing manager decides this." about a request he had just approved himself (production,
  // 2026-10-24: three presses for two decisions). The same person's same decision again is the answer
  // he already has; anything else is decided and says so, as the database would.
  const settled = text(request.status);
  if (settled !== "pending") {
    const decidedBy = personKey(text(request.decided_by_hr_id));
    const sameDecision = settled === (decision === "approve" ? "approved" : "refused");
    if (sameDecision && decidedBy !== null && decidedBy === personKey(viewer.hrId)) {
      return { requestId, status: decision === "approve" ? "approved" : "refused", stage: null, final: true };
    }
    throw conflictError("This request was already decided. Reload the page.");
  }
  // 🔴 THE FIRST STEP, ANSWERED AGAIN BY WHOEVER TOOK IT. His approval moved the request on to SFE, so it is
  // still pending and the settled check above never sees it: a second press, or a Try again whose first answer
  // was lost, read "waiting for SFE" about a step that had saved. The phone still names his step and the row
  // holds his name, so he gets the answer he already has. SFE's own press names the SFE step and is not this.
  // A tap in Telegram names no step, and is his first step again unless he holds the SFE step or may take it.
  const tookFirstStep = personKey(text(request.manager_decided_by_hr_id));
  const pressesFirstStep = body.stage === "manager" || (body.stage === undefined && !viewer.isSfeManager && !viewer.isSuperAdmin);
  if (decision === "approve" && pressesFirstStep && request.stage === "sfe" && tookFirstStep !== null && tookFirstStep === personKey(viewer.hrId)) {
    // 🔴 THE SAME ANSWER ONLY FOR THE SAME GRADES. An add he graded again after a lost answer is not saved: SFE
    // admits the customer with the first grades, so he is told which those are, never "approved" about the new ones.
    const grades = requestKindOf(request.kind) === "add" ? [parseGrade(body.approvedGrade), parsePotentialGrade(body.potentialGrade)] : [];
    const saved = [text(request.approved_grade), text(request.potential_grade)];
    if (grades.some((grade, index) => grade !== null && grade !== saved[index])) {
      throw conflictError(`Your approval was already saved with grade ${saved[0] ?? "none"} and potential ${saved[1] ?? "none"}, and the request is waiting for SFE. Reload the page.`);
    }
    // And only for the same note: SFE reads the first one. A press with no note, a Telegram tap, changes nothing.
    if (note !== null && note !== text(request.manager_note)) {
      throw conflictError("Your approval was already saved with your first note, and the request is waiting for SFE. The new note was not saved. Reload the page.");
    }
    return { requestId, status: "pending", stage: "sfe", final: false };
  }
  const seat = viewer.org.seats.get(String(request.seat_id));
  if (!seat) throw notFoundError("This territory is no longer in the organogram. Reload the page.");
  const isTest = request.is_test === true;
  const kind = requestKindOf(request.kind);
  // A request returned for a comment is still pending but is NOT at a step anybody approves. Who may
  // refuse it is the holder of the step it returns to (`stageAfterReturn`), and it cannot be approved at
  // all until the rep has answered (owner, 2026-10-12) — except by the Administrator, who answers any
  // request at any status in its holder's place (owner, 2026-11-27); `phoenix_crm_decide_request` takes
  // his decision at the step it returns to.
  const asAdministrator = canOverrideDecision(viewer, isTest);
  const withRep = isWithRep(request.stage);
  if (withRep && decision === "approve" && !asAdministrator) {
    throw validationError("This request is waiting for the rep's comment. It can be approved once the rep has answered.");
  }
  const rowStage = isRequestStage(request.stage) ? request.stage : withRep ? stageAfterReturn(kind, request.returned_from_stage) : null;
  // The Administrator approves or declines at whichever step it waits at, in place of its holder, and is
  // no step himself (owner, 2026-10-14; before that he could only decline, 2026-10-08).
  if (!asAdministrator) assertListRequestApprover(viewer, seat, isTest, rowStage);
  // 🔴 A step the Super Admin approved is never refused at a later step (owner, 2026-11-20: "the opposite of
  // the system administrator opinion"). Refusing it would overturn his approval; agreeing with it is fine.
  if (decision === "refuse") {
    await assertSuperAdminDecisionStands(viewer.isSuperAdmin, [request.manager_decided_by_hr_id, request.admin_decided_by_hr_id]);
  }

  const approvedGrade = kind === "add" ? parseGrade(body.approvedGrade) : null;
  const potentialGrade = kind === "add" ? parsePotentialGrade(body.potentialGrade) : null;
  // Whoever takes the GRADING step of an add must set the potential — the district manager, or SFE on a
  // territory with no manager at all (owner's pick, 2026-10-02). One rule, shared with the card, so a
  // screen can never offer an approval this refuses or hide a field this demands.
  const grading = setsAdmissionGrades({ kind, stage: rowStage, managerDecidedAt: text(request.manager_decided_at) || null });
  if (decision === "approve" && grading && !potentialGrade) {
    throw validationError("Choose the customer's potential (AA to BC) before approving.");
  }
  // The step the phone saw, when it names one; otherwise the row's own — both guard the same race. A
  // request with the rep is at the stored stage 'rep', whatever step the card named.
  const stage = withRep ? "rep" : isRequestStage(body.stage) ? body.stage : rowStage;
  // SFE's step admits him to the list. While his place is still with the Super Admin it waits: only the
  // Super Admin approves or rejects a place the system could not confirm (owner, 2026-10-03), and
  // the SFE Manager since 2026-10-19. The check itself is long FINISHED by now — it runs at the
  // save — so the refusal says what it is waiting on and, to someone who can decide it, where: the
  // old "still being checked … once the check is finished" read as a lookup still running and sent
  // A-2 back to wait on a decision that was his own (production, 2026-10-24).
  const customerId = text(request.customer_id);
  // One rule with the card's `withPlaceCheckHolds`, so a card never offers the Approve this refuses. The
  // Administrator, who decides Place checks himself, approves through the hold (owner, 2026-11-27).
  if (decision === "approve" && !asAdministrator && customerId && awaitsPlaceCheck({ kind, stage: rowStage, customerId })) {
    // The card's own sentence: what held the place, worded for whether he decides it (owner, 9 Dec 2026).
    const hold = await pendingLocationReview(customerId);
    if (hold) throw validationError(placeHoldSentence(hold, placeHoldReader(viewer)));
  }

  const result = await callPhoenixCrm<Row>("phoenix_crm_decide_request", {
    p: {
      request_id: requestId,
      actor_hr_id: viewer.hrId,
      is_test: isTest,
      decision,
      note,
      stage,
      approved_grade: approvedGrade,
      potential_grade: potentialGrade,
      as_administrator: asAdministrator,
    },
  });
  const final = result.final !== false;
  // 🔴 AN ADD APPROVED HERE IS A VALIDATION (17 Dec 2026; line-twins.ts): `phoenix_crm_decide_request` sets
  // `validated_at` itself, and this was the one validating door that never told the other two lines. Seven
  // doctors were missed. A bring-back, and a refused drop, leave a customer waiting who may have a twin.
  if (final && kind !== "grade") {
    await afterResponse("phoenix-crm: share a decided list request across the lines", () => shareAcrossLinesQuietly(text(result.customer_id)));
  }
  const status = !final ? "pending" : result.status === "approved" ? "approved" : "refused";
  const requesterHrId = text(result.requested_by_hr_id);
  // The rep hears the ANSWER: a refusal at either step, or the final approval. The district manager's
  // approval of the first step is not an answer yet — the request just moves on to SFE.
  if (requesterHrId && status !== "pending") {
    await notifyPhoenixCrm(
      {
        kind: "request_decided",
        seat,
        requestId,
        requestKind: kind,
        status,
        deciderHrId: viewer.hrId,
        requesterHrId,
        customerName: String(result.customer_name),
        proposedGrade: text(result.proposed_grade),
        note,
      },
      isTest,
    );
  }
  return { requestId, status, stage: isRequestStage(result.stage) ? result.stage : null, final };
}
