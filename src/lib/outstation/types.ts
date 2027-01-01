import type { HrAmounts } from "@/lib/outstation/hr-amounts";
import type { DoubleVisitExpenseWorkloadEvidence } from "@/lib/double-visit-analytics/types";
import type { DepartureLocationRefusal } from "@/lib/outstation/departure-location-refusals";
import type { ChainedJourneyPricing, OutstationJourneyStop } from "@/lib/outstation/chained-journey";
import type { OutstationTicketScanRecord } from "@/lib/outstation/ticket-scan-rules";
import type { OutstationOdometerRecord } from "@/lib/outstation/odometer-scan-rules";
import type { FrameReading } from "@/lib/outstation/blank-frame";

export type OutstationEligibilityStatus =
  | "eligible"
  | "not_eligible"
  | "needs_review";

export type OutstationExpenseType = "traveling" | "meeting" | "other";

/**
 * How the trip was paid (owner, 2026-11-07): the employee now chooses Fuel, Ticket or No ticket.
 * Fuel is stored as "car" and Ticket as "train", so every rule and every older claim keeps its meaning;
 * "no_ticket" is priced by the fixed train fare (train-fare.ts). "bus" and "other" remain for older claims
 * and the admin's own entry.
 */
export type OutstationTransportationType = "car" | "train" | "bus" | "other" | "no_ticket";

type OutstationCalculationStatus =
  | "blocked"
  | "calculated"
  | "submitted";

export type OutstationApprovalRecommendation =
  | "auto_approve"
  | "manager_review"
  | "hr_review"
  | "reject";

// `upload` was added on 2026-08-05 (owner request) for NON-CAR trips only — see
// validateLiveArrivalEvidence, which still refuses anything but `live_camera` on a car trip.
// The two are NOT equivalent evidence: a live capture is taken in-app, at a known time, at GPS
// the browser reported, whereas an upload is a file of unknown provenance whose GPS is copied
// from the trip's destination capture. Anything weighing this evidence must read this field
// rather than assume every arrival photo was taken live.
//
// `location_only` (owner, 1 Jan 2027) is not a photo at all: a District Manager's No-ticket trip owes
// none, and the record holds his position and its time alone. The server writes it, never a client
// (location-only-evidence.ts).
export type OutstationCarEvidenceSource = "live_camera" | "upload" | "location_only";

export type OutstationCarEvidenceMetadata = {
  capturedAt: string;
  capturedLatitude: number;
  capturedLocationLabel: string | null;
  capturedLongitude: number;
  employeeHrId: string;
  /**
   * An UPLOADED photo's own time, read from the file's EXIF before the canvas re-encode drops it
   * (src/lib/evidence/photo-file-time.ts, owner 2026-11-23). `null` = the file carried none (a
   * screenshot, a forwarded copy, a soft-copy ticket); absent on a live capture and on claims
   * filed before it. Evidence for the approver, never a refusal.
   */
  fileTakenAt?: string | null;
  /** The server's measure of the stored photo (blank-frame.ts, owner 2026-11-23); absent before the rule. */
  frame?: FrameReading;
  /** A car trip's odometer, read by the server from this photo (odometer-scan-rules.ts); absent before the rule. */
  odometer?: OutstationOdometerRecord;
  requestDraftId: string | null;
  requestId: string | null;
  source: OutstationCarEvidenceSource;
};

export type OutstationTicketAttachmentMetadata = {
  contentType: string;
  name: string;
  path: string;
  /** A train ticket's read (ticket-scan-rules.ts, owner 2026-11-07); absent on every other file. */
  scan?: OutstationTicketScanRecord;
  size: number;
  uploadedAt: string;
};

/**
 * Two-photo gate (owner request 2026-08-04). `grandfathered` marks a request that pre-dates the
 * rule: its trip is over and can never now be photographed, so it is EXEMPT rather than blocked.
 * It is a separate state from `complete` on purpose — see expense-gate.ts.
 */
export type OutstationEvidenceGateStatus =
  | "pending_arrival_photo"
  | "pending_departure_photo"
  | "complete"
  | "grandfathered";

/**
 * What is stored alongside the departure photo. `review` is advisory only — the owner chose to
 * FLAG a suspicious pair rather than refuse it, so nothing here blocks a submission.
 */
export type OutstationDepartureEvidenceMetadata = {
  /** How exact the position is, in metres, on a record with no photo (location-only-evidence.ts). Null = the phone did not say. */
  accuracyMeters?: number | null;
  capturedAt: string;
  capturedLatitude: number | null;
  capturedLocationLabel: string | null;
  capturedLongitude: number | null;
  distanceFromArrivalKm: number | null;
  flags: string[];
  /** The server's measure of the stored photo (blank-frame.ts, owner 2026-11-23); absent before the rule. */
  frame?: FrameReading;
  minutesAfterArrival: number | null;
  /** A car trip's odometer, read by the server from this photo (odometer-scan-rules.ts); absent before the rule. */
  odometer?: OutstationOdometerRecord;
  /**
   * Every capture this one replaced, oldest first. Empty on a first capture.
   *
   * Retakes were allowed on 2026-08-08 on one explicit condition: nothing is ever overwritten.
   * That is what keeps the control meaningful — an employee fixing a blurred photo costs nothing,
   * and a photo substituted from somewhere else leaves a permanent trail beside it.
   */
  previousVersions?: OutstationDepartureEvidenceVersion[];
  /** `location_only`: a District Manager's No-ticket trip, which owes his position and no photo. */
  source: "live_camera" | "location_only";
  summary: string;
  /** 1 for a first capture, 2+ after a retake. Absent on rows written before retakes existed. */
  version?: number;
};

/** One superseded departure capture, kept so a retake can never erase what it replaced. */
export type OutstationDepartureEvidenceVersion = {
  capturedAt: string;
  capturedLatitude: number | null;
  capturedLocationLabel: string | null;
  capturedLongitude: number | null;
  distanceFromArrivalKm: number | null;
  flags: string[];
  /** Null when the record replaced held a location and no photo. */
  imagePath: string | null;
  minutesAfterArrival: number | null;
  version: number;
};

/** Workload gate. `manual` = a system admin entered it by hand after the CRM grab failed. */
export type OutstationWorkloadGateStatus =
  | "pending_workload"
  | "complete"
  | "manual"
  | "grandfathered";

/**
 * Readable geography for a captured GPS point — the replacement for showing a raw
 * coordinate pair. Lives here (rather than in captured-location.ts) so the request type can
 * reference it without a circular import back through the resolver.
 */
export type OutstationCapturedLocationSummary = {
  areaLabel: string;
  brickLabel: string;
  /** Nearest-centroid match quality, e.g. "High · 0.4 km". Null when nothing matched. */
  confidence: string | null;
  label: string;
  regionLabel: string;
};

export type OutstationTerritoryValidationStatus =
  | "matched"
  | "outside_expected_territory"
  | "not_available";

export type OutstationRouteAlternative = {
  distanceKm: number | null;
  durationInTrafficMinutes: number | null;
  durationMinutes: number | null;
  encodedPolyline: string | null;
  index: number;
  isSelected: boolean;
  summary: string | null;
};

export type EmployeeResidenceLocation = {
  employeeHrId: string;
  geocodeStatus: string | null;
  residenceAddress: string | null;
  residenceArea: string | null;
  residenceCity: string | null;
  residenceLatitude: number | null;
  residenceLongitude: number | null;
};

export type OutstationPolicyRule = {
  active: boolean;
  createdAt: string;
  fuelRatePerKm: number;
  /** When the rate itself last changed; a save that leaves it alone does not move it (a database trigger). */
  fuelRateSetAt?: string | null;
  gpsAccuracyThresholdMeters: number;
  id: number;
  maxOfflineSyncDelayHours: number;
  minimumDistanceKm: number;
  toleranceMinimumDistanceKm?: number | null;
  overnightAllowance: number;
  requiresTicketAttachment: boolean;
  returnDayAllowance: number;
  roleName: string;
  sameDayAllowance: number;
  updatedAt: string;
};

export type OutstationAllowanceBreakdown = {
  overnightDays: number;
  returnDayApplied: boolean;
  rows: Array<{
    amount: number;
    label: string;
    /** True when this day's allowance was zeroed because another live request already
     * claimed it. See skipReason for which one. Optional: absent on every row written
     * before the duplicate-day guard existed. */
    skipped?: boolean;
    skipReason?: string | null;
    type: "overnight" | "return_day" | "same_day";
  }>;
  sameDayTrip: boolean;
};

export type OutstationCaptureResult = {
  /** GPS accuracy radius in metres; null when the device reported none. */
  capturedAccuracyMeters: number | null;
  capturedAt: string;
  capturedLatitude: number;
  /** `no_travel_expense`: a Meeting/Other claim took no position — see non-travel-expense.ts. */
  capturedLocationSource: "browser_gps" | "no_travel_expense";
  capturedLongitude: number;
  distanceFromResidenceKm: number | null;
  durationMinutes: number | null;
  eligibilityReason: string;
  eligibilityStatus: OutstationEligibilityStatus;
  /**
   * True when the residence-vs-destination governorate rule could NOT be
   * confirmed (either governorate was unresolved). Such a request is not
   * auto-paid — it is held for Super Admin review. Optional so existing
   * result mocks / stored drafts stay valid; the server always sets it.
   */
  governorateReviewRequired?: boolean;
  employeeHrId: string;
  employeeName: string;
  employeeRole: string;
  employeeArea: string | null;
  employeeLine: string | null;
  minimumRequiredDistanceKm: number;
  residenceLatitude: number | null;
  residenceLongitude: number | null;
  routeAlternatives: OutstationRouteAlternative[];
  routePolyline: string | null;
  /** Where the road distance came from: Google, or the free backup when Google gave none (14 Dec 2026). */
  routeProvider: "google_maps" | "openrouteservice";
  routeError: string | null;
  selectedRouteIndex: number | null;
  selectedRouteReason: "fastest_duration" | null;
  submittedAt: string;
  territoryValidationReason: string;
  territoryValidationStatus: OutstationTerritoryValidationStatus;
  toArea: string | null;
  toCity: string | null;
  toLabel: string | null;
};

export type OutstationCalculationInput = {
  amWorkload?: number;
  attachmentCount?: number;
  capturedAccuracyMeters: number | null;
  capturedAt?: string;
  capturedLatitude: number;
  capturedLongitude: number;
  carEvidenceImageDataUrl?: string;
  claimedTotalAmount: number;
  expenseType: OutstationExpenseType;
  goTicketAmount?: number;
  hasTicketAttachments?: boolean;
  kilometerReading?: number;
  /**
   * How many arrival photos of this claim the system already refused for their odometer, as the phone counted
   * (odometer-scan-rules.ts): from 1 the photo is kept and the approver reads it (owner, 2026-11-25).
   */
  odometerRefusedTries?: number;
  medicalTripHrId?: string | null;
  medicalTripName?: string | null;
  meetingAmount?: number;
  notes?: string | null;
  offlineCaptured?: boolean;
  otherAmount?: number;
  pmWorkload?: number;
  returnTicketAmount?: number;
  carEvidenceMetadata?: OutstationCarEvidenceMetadata;
  transportationType: OutstationTransportationType;
  travelCostAmount?: number | null;
  tripType?: string | null;
  tripEndDate: string;
  tripStartDate: string;
};

/**
 * The fixed train fare a "No ticket" trip is paid (train-fare.ts), kept on the claim
 * (outstation_expense_requests.no_ticket_fare) so the approver reads the stations and the fare it used.
 */
export type OutstationNoTicketFare = {
  collectedFor: string;
  fromStation: string;
  fromStationArabic: string;
  fromStationKm: number;
  line: string;
  nearestHadNoTrain: boolean;
  oneWayFare: number;
  toStation: string;
  toStationArabic: string;
  toStationKm: number;
  totalFare: number;
};

export type OutstationCalculationResult = OutstationCaptureResult & {
  allowanceAmount: number;
  allowanceBreakdown: OutstationAllowanceBreakdown;
  attachmentCount: number;
  approvalRecommendation: OutstationApprovalRecommendation;
  approvalReason: string;
  calculationStatus: OutstationCalculationStatus;
  claimedTotalAmount: number;
  expenseType: OutstationExpenseType;
  expectedTotalAmount: number;
  fuelAmount: number;
  kilometerReading: number | null;
  medicalTripHrId: string | null;
  medicalTripName: string | null;
  notes: string | null;
  offlineCaptured: boolean;
  overnightDays: number;
  reportAmWorkload: number;
  reportMeetingAmount: number;
  reportOtherAmount: number;
  reportPmWorkload: number;
  reportTravelCost: number;
  reportTripType: string | null;
  sameDayTrip: boolean;
  ticketAmount: number;
  carEvidenceImagePath?: string | null;
  carEvidenceMetadata?: OutstationCarEvidenceMetadata;
  /** Set on a "No ticket" trip only: the fixed fare the server priced it at. */
  noTicketFare?: OutstationNoTicketFare | null;
  transportationType: OutstationTransportationType;
  tripEndDate: string;
  tripStartDate: string;
};

export type OutstationExpenseRequest = {
  allowanceAmount: number;
  allowanceBreakdown: OutstationAllowanceBreakdown | null;
  /**
   * Brick / area / region for the captured GPS point, DERIVED at read time from
   * captured_latitude/longitude — never stored, so it always reflects today's geography
   * (see captured-location.ts). Null on read paths that do not enrich, which is why every
   * consumer must treat it as optional rather than assume it is present.
   */
  capturedLocation?: OutstationCapturedLocationSummary | null;
  attachmentCount: number;
  approvalRecommendation: OutstationApprovalRecommendation;
  approvalReason: string;
  /**
   * Null when a live capture's device reported no accuracy. 0 is the marker the admin-entered and
   * medical-rep manual paths write (see expense-command.ts), never a live reading.
   */
  capturedAccuracyMeters: number | null;
  capturedAt: string;
  capturedLatitude: number;
  capturedLongitude: number;
  /** The ARRIVAL photo — see the column comment in the 2026-08-04 migration for why it is still
   * named car_*. Required for every transportation type since that date. */
  carEvidenceImagePath: string | null;
  carEvidenceImageUrl: string | null;
  carEvidenceMetadata: OutstationCarEvidenceMetadata | null;
  /** A "No ticket" trip's fixed train fare, as priced when it was submitted. Null on every other trip. */
  noTicketFare?: OutstationNoTicketFare | null;
  departureCapturedAt: string | null;
  departureEvidenceImagePath: string | null;
  /** Signed URL for departureEvidenceImagePath, signed on the same read paths as
   * carEvidenceImageUrl so an approver sees the two photos side by side. */
  departureEvidenceImageUrl?: string | null;
  departureEvidenceMetadata: OutstationDepartureEvidenceMetadata | null;
  /** Departure photos refused for having no GPS location, with time and cause (owner, 2026-09-18).
   * Optional so a hand-built request (a preview, a fixture) need not carry one. */
  departureLocationRefusals?: DepartureLocationRefusal[];
  /** Extra places of a chained journey after the arrival photo, each with its own live photo
   * (owner rule, 2026-10-18 — chained-journey.ts). Optional so a hand-built request need not carry one. */
  journeyStops?: OutstationJourneyStop[];
  /** The last chained-journey pricing, or null for a trip with no stop. */
  journeyPricing?: ChainedJourneyPricing | null;
  evidenceGateStatus: OutstationEvidenceGateStatus;
  /** How many times the CRM workload grab has been tried. Drives the admin repair screen. */
  workloadCaptureAttempts: number;
  workloadLastAttemptAt: string | null;
  workloadLastAttemptError: string | null;
  workloadGateStatus: OutstationWorkloadGateStatus;
  claimedTotalAmount: number;
  createdAt: string;
  distanceFromResidenceKm: number | null;
  durationMinutes: number | null;
  expenseType: OutstationExpenseType;
  eligibilityReason: string;
  eligibilityStatus: OutstationEligibilityStatus;
  employeeArea: string | null;
  employeeHrId: string;
  employeeLine: string | null;
  /** What a screen or email prints. On a request read through a live overlay, the display name. */
  employeeName: string;
  /**
   * The record's full name, for anything stamped from this request — the payroll ledger's
   * `specialist`. Never printed. Optional only so a hand-built request can leave it out.
   */
  employeeRecordName?: string | null;
  employeeRole: string;
  expectedTotalAmount: number;
  fuelAmount: number;
  goTicketAmount: number;
  id: number;
  kilometerReading: number | null;
  medicalTripHrId: string | null;
  medicalTripName: string | null;
  /** The invoice attached to a Meeting-type manual expense. Null when none was uploaded. */
  meetingInvoiceMetadata: OutstationTicketAttachmentMetadata | null;
  meetingInvoicePath: string | null;
  /** Signed URL for meetingInvoicePath, same read-path caveat as carEvidenceImageUrl. */
  meetingInvoiceUrl?: string | null;
  minimumRequiredDistanceKm: number;
  notes: string | null;
  offlineCaptured: boolean;
  overnightDays: number;
  /** DELIBERATELY IGNORED by both payroll mappers — do NOT read it to decide a displayed or
   * pushed workload. Unlike the money overrides below, `report_am_workload`/`report_pm_workload`
   * are `NOT NULL DEFAULT 0`, so they cannot express "no override was recorded", and every live
   * row carries 0 while the resolved `amWorkload`/`pmWorkload` carry the real counts. Resolve a
   * workload with `outstationWorkloadCount` off `amWorkload`/`pmWorkload` instead.
   *
   * Ignored is not unwritten: `/api/outstation/calculate` and the admin manager-expense create
   * path still accept an `amWorkload`/`pmWorkload` and write these columns. Do not drop either
   * column or its write on the strength of "it is always zero". */
  reportAmWorkload: number;
  /** NULL when no override was recorded; an explicit 0 is a real override. Resolve against the raw
   * `meetingAmount`/`otherAmount` with `outstationReportOverride` — never with `||`, which cannot
   * tell an override of 0 from an absent one. Same shape as `reportTravelCost` below. */
  reportMeetingAmount: number | null;
  reportOtherAmount: number | null;
  /** DELIBERATELY IGNORED — see `reportAmWorkload` above. */
  reportPmWorkload: number;
  reportTravelCost: number | null;
  reportTripType: string | null;
  /**
   * The Super Admin's own figures for this trip, part by part (hr-amounts.ts); null or absent when he
   * never edited them. When present the payroll mapping pays THESE, and the claimed figures above stay
   * as the employee sent them.
   */
  hrAmounts?: HrAmounts | null;
  residenceAddress: string | null;
  residenceArea: string | null;
  residenceCity: string | null;
  residenceLatitude: number | null;
  residenceLongitude: number | null;
  routeAlternatives?: OutstationRouteAlternative[];
  routePolyline: string | null;
  routeError: string | null;
  selectedRouteIndex?: number | null;
  selectedRouteReason?: "fastest_duration" | null;
  sameDayTrip: boolean;
  status: string;
  submittedAt: string | null;
  territoryValidationReason: string;
  territoryValidationStatus: OutstationTerritoryValidationStatus;
  returnTicketAmount: number;
  ticketAttachmentMetadata: OutstationTicketAttachmentMetadata[];
  ticketAttachmentPaths: string[];
  /**
   * Signed, time-limited URLs for `ticketAttachmentPaths`, index-aligned with it (and so with
   * `ticketAttachmentMetadata`). Only populated on read paths that ask for signed URLs; an
   * entry is null when that one path could not be signed. Optional for the same reason
   * `carEvidenceImageUrl` is nullable — most read paths never sign.
   */
  ticketAttachmentUrls?: Array<string | null>;
  ticketAmount: number;
  toArea: string | null;
  toCity: string | null;
  toCountry: string | null;
  toLabel: string | null;
  transportationType: OutstationTransportationType;
  tripEndDate: string;
  tripStartDate: string;
  updatedAt: string;
  amWorkload: number;
  meetingAmount: number;
  otherAmount: number;
  /** AM · PM · Pharmacies — the third figure, never inside amWorkload/pmWorkload. NULL = not
   * counted separately (stamped before the 2026-09-21 split, or typed by hand as AM and PM). */
  pharmacyWorkload: number | null;
  pmWorkload: number;
  workloadEvidenceSnapshot: DoubleVisitExpenseWorkloadEvidence | Record<string, unknown>;
  workloadMatchedAt: string | null;
  workloadMatchStatus: string;
  workloadOverrideReason: string | null;
  workloadSource: string;
  workloadSourceImportId: string | null;
};

export type PlacesPrediction = {
  description: string;
  placeId: string;
};

export type ManagerExpenseDestination = {
  area: string | null;
  city: string | null;
  country: string | null;
  label: string;
  latitude: number;
  longitude: number;
  placeId: string;
};

export type ManagerExpenseAdminInput = {
  amWorkload?: number | null;
  claimedTotalAmount: number;
  destination: ManagerExpenseDestination;
  distanceKm: number;
  durationMinutes: number | null;
  employeeHrId: string;
  expenseType: OutstationExpenseType;
  meetingAmount?: number | null;
  /**
   * Base64 data URL (`data:<mime>;base64,<payload>`) of an invoice to attach to the Meeting
   * amount, PDF/JPG/PNG up to 5MB. Omit to leave any existing invoice unchanged; pass `null`
   * explicitly (edit only) to remove it.
   */
  meetingInvoiceDataUrl?: string | null;
  meetingInvoiceFileName?: string | null;
  notes: string | null;
  otherAmount?: number | null;
  pmWorkload?: number | null;
  routePolyline: string | null;
  transportationType: OutstationTransportationType;
  travelCostAmount?: number | null;
  tripType?: string | null;
  tripEndDate: string;
  tripStartDate: string;
};

export type OutstationHeatmapMarker = {
  area: string | null;
  city: string | null;
  employeeName: string;
  id: number;
  latitude: number;
  line: string | null;
  longitude: number;
  recommendation: OutstationApprovalRecommendation;
  status: OutstationEligibilityStatus;
};

export type OutstationHeatmapData = {
  filterOptions: {
    areas: string[];
    lines: string[];
    statuses: OutstationEligibilityStatus[];
  };
  heatmapRows: {
    byArea: Array<{ label: string; totalExpenses: number; trips: number }>;
    byCity: Array<{ label: string; totalExpenses: number; trips: number }>;
    byLine: Array<{ label: string; totalExpenses: number; trips: number }>;
  };
  kpis: {
    totalClaimed: number;
    totalExpected: number;
    totalRequests: number;
  };
  markers: OutstationHeatmapMarker[];
};
