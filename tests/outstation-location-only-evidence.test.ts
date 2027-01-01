/**
 * A DISTRICT MANAGER'S NO-TICKET TRIP OWES HIS LOCATION TWICE AND NO PHOTO (owner, 1 Jan 2027).
 *
 * B-119 said the form made him take photos even when he chose No ticket, where there is no car and no ticket
 * to photograph. It was true: 11 of his 15 claims whose photos showed only cloth were No-ticket trips. The
 * owner picked "Location twice, no photo". Pinned here, by calling the code:
 *
 *   1. WHOSE trip: District Manager + No ticket, and nobody else's. Fuel and Ticket keep both photos.
 *   2. WHAT counts as on file: a photo, or a location-only record that really holds a place and a time. A
 *      claim proven by locations reaches payroll like any other; one with no second location does not.
 *   3. THE REAL SAVE, against the in-memory database: the second press is stored with no picture, at least 3
 *      hours after the first, and every other refusal still stands (too soon, trip over, no position, a
 *      Ticket trip with no photo, somebody else's claim).
 *   4. THE REAL SUBMIT, the same way: the Destination step's own capture is the arrival record.
 *   5. THE WORDS: no screen of such a trip names a photo, and the car is named on a car trip only.
 *   6. THE DESK judges the two locations, and a rough second one is his call, never a refusal.
 */
import assert from "node:assert/strict";

import { POST as postDeparture } from "../app/api/outstation/[id]/departure-photo/route.ts";
import { createAccessContext } from "../src/lib/auth/permissions.ts";
import { judgeClaim, runClaimChecks, type ClaimCheckFacts } from "../src/lib/outstation/approvals/checks.ts";
import { claimFactsFromRow, DESK_CLAIM_COLUMNS, holdReasonOfRow } from "../src/lib/outstation/approvals/claim-row.ts";
import { validateLiveArrivalEvidence } from "../src/lib/outstation/car-evidence.ts";
import { resolveOutstationGateState } from "../src/lib/outstation/expense-gate.ts";
import {
  LOCATION_ONLY_ROUGH_METERS,
  LOCATION_ONLY_SOURCE,
  arrivalLocationRecord,
  isLocationOnlyRecord,
  isLocationOnlyTrip,
  tripEvidenceOnFile,
} from "../src/lib/outstation/location-only-evidence.ts";
import { submitOutstationRequest } from "../src/lib/outstation/service.ts";
import { selectStrandedAcceptedClaims } from "../src/lib/outstation/stranded-release.ts";
import {
  afterSubmitGuidance,
  submitExpenseStepInstruction,
  submitExpenseStepProblem,
  submitExpenseSteps,
  type SubmitExpenseFacts,
} from "../src/lib/outstation/submit-expense-steps.ts";
import { approverTripPhotos } from "../src/lib/outstation/trip-evidence-photos.ts";
import { VISIT_MAX_ACCURACY_METERS } from "../src/lib/phoenix-crm/entry-rules.ts";
import {
  DEV_AUTH_ENV,
  RATE_LIMIT_ALLOWS,
  devAuthRequest,
  registryModuleRow,
  withPostgrestStandIn,
  writesTo,
  writtenRow,
  type Row,
  type StandIn,
} from "./support/postgrest-stand-in.ts";

const DM = "District Manager";
const HOUR = 3_600_000;
const ago = (hours: number) => new Date(Date.now() - hours * HOUR).toISOString();
const cairoDay = (offsetDays = 0) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date(Date.now() + offsetDays * 24 * HOUR));

const first = arrivalLocationRecord({
  capturedAt: "2026-12-20T07:00:00.000Z",
  capturedLatitude: 31.04,
  capturedLongitude: 30.47,
  employeeHrId: "b00",
  locationLabel: "Damanhour, Beheira",
});
const second = { ...first, accuracyMeters: 20, capturedAt: "2026-12-20T11:00:00.000Z", flags: [], source: LOCATION_ONLY_SOURCE };

// ── 1. Whose trip ────────────────────────────────────────────────────────────────────────────────

function testWhoseTrip() {
  assert.equal(isLocationOnlyTrip({ employeeRole: DM, transportationType: "no_ticket" }), true);
  assert.equal(isLocationOnlyTrip({ employeeRole: " district manager ", transportationType: "NO_TICKET" }), true);
  for (const transportationType of ["car", "train", "bus", "other", "", null]) {
    assert.equal(isLocationOnlyTrip({ employeeRole: DM, transportationType }), false, `a ${transportationType} trip keeps its photos`);
  }
  for (const employeeRole of ["Medical Rep", "Regional Sales Manager", "Senior District Manager", "", null]) {
    assert.equal(isLocationOnlyTrip({ employeeRole, transportationType: "no_ticket" }), false, `${employeeRole} is not in the rule`);
  }

  // The submit check: nothing owed on his No-ticket trip, a live photo still owed on his Ticket trip, in words
  // that never offer an upload he is not allowed.
  const arrival = (employeeRole: string, transportationType: "car" | "no_ticket" | "train") =>
    validateLiveArrivalEvidence({ carEvidenceMetadata: null, employeeRole, transportationType });
  assert.equal(arrival(DM, "no_ticket").isValid, true);
  assert.equal(arrival(DM, "train").isValid, false);
  assert.match(arrival(DM, "train").message, /take it live/);
  assert.doesNotMatch(arrival(DM, "train").message, /upload/);
  assert.equal(arrival(DM, "car").isValid, false);
  assert.equal(arrival("Medical Rep", "no_ticket").isValid, false, "the rule is the District Manager's alone");
}

// ── 2. What counts as on file ────────────────────────────────────────────────────────────────────

function testWhatIsOnFile() {
  assert.equal(isLocationOnlyRecord(first), true);
  assert.equal(isLocationOnlyRecord({ ...first, capturedLatitude: 0, capturedLongitude: 0 }), false, "0,0 is a phone with no fix");
  assert.equal(isLocationOnlyRecord({ ...first, capturedAt: "" }), false, "no time, no record");
  for (const source of ["live_camera", "upload", undefined]) {
    assert.equal(isLocationOnlyRecord({ ...first, source }), false, "a photo's metadata with its picture gone is not a location record");
  }
  for (const nothing of [null, undefined, "", "location_only", []]) assert.equal(isLocationOnlyRecord(nothing), false);

  const trip = { employeeRole: DM, transportationType: "no_ticket" };
  assert.deepEqual(tripEvidenceOnFile(trip), { hasArrivalPhoto: false, hasDeparturePhoto: false, locationOnly: true });
  assert.deepEqual(tripEvidenceOnFile({ ...trip, carEvidenceMetadata: first }), {
    hasArrivalPhoto: true,
    hasDeparturePhoto: false,
    locationOnly: true,
  });
  // A claim filed before the rule carries photos: they count, whatever they show.
  assert.equal(tripEvidenceOnFile({ ...trip, carEvidenceImagePath: "a.jpg", departureEvidenceImagePath: "d.jpg" }).hasDeparturePhoto, true);

  const gate = (evidence: object, evidenceGateStatus: "complete" | "pending_departure_photo") =>
    resolveOutstationGateState({
      employeeRole: DM,
      evidenceGateStatus,
      ...tripEvidenceOnFile({ ...trip, ...evidence }),
      workloadGateStatus: "complete",
    });
  const waiting = gate({ carEvidenceMetadata: first }, "pending_departure_photo");
  assert.equal(waiting.blocker, "departure_photo");
  assert.equal(waiting.isPayrollEligible, false, "one location alone never reaches payroll");
  assert.match(waiting.message, /second location/);
  assert.doesNotMatch(waiting.message, /departure photo/);
  const whole = gate({ carEvidenceMetadata: first, departureEvidenceMetadata: second }, "complete");
  assert.equal(whole.isPayrollEligible, true, "two locations clear the gate a photo used to");
  assert.match(whole.message, /both locations/);

  // The morning retry must find an accepted, proven claim with no payroll row, or its money is stranded.
  const claim = {
    carEvidenceImagePath: null,
    carEvidenceMetadata: first,
    departureEvidenceImagePath: null,
    departureEvidenceMetadata: second,
    employeeRole: DM,
    evidenceGateStatus: "complete" as const,
    id: 7,
    status: "accepted_by_admin",
    transportationType: "no_ticket",
    workloadGateStatus: "complete" as const,
  };
  assert.deepEqual(selectStrandedAcceptedClaims([claim], new Set()).map((row) => row.id), [7]);
  assert.deepEqual(selectStrandedAcceptedClaims([{ ...claim, departureEvidenceMetadata: null }], new Set()), []);
}

// ── 3. The real second press ─────────────────────────────────────────────────────────────────────

const OWNER = "B-900";

function storedClaim(over: Row = {}): Row {
  return {
    car_evidence_image_path: null,
    car_evidence_metadata: { ...first, capturedAt: ago(4) },
    captured_at: ago(4),
    captured_latitude: 31.04,
    captured_longitude: 30.47,
    departure_evidence_image_path: null,
    departure_evidence_metadata: null,
    departure_location_refusals: [],
    employee_hr_id: OWNER,
    employee_name: "Test Manager",
    employee_role: DM,
    evidence_gate_status: "pending_departure_photo",
    expense_type: "traveling",
    id: 41,
    offline_captured: false,
    status: "submitted",
    submitted_at: ago(4),
    transportation_type: "no_ticket",
    trip_end_date: cairoDay(1),
    trip_start_date: cairoDay(0),
    updated_at: ago(4),
    workload_gate_status: "pending_workload",
    ...over,
  };
}

/** One press through the real route, and what it wrote on the claim. */
async function press(claim: Row, body: Row, who = { hrId: OWNER, role: DM }) {
  const standIn: StandIn = { rpc: RATE_LIMIT_ALLOWS, tables: { outstation_expense_requests: [claim] } };
  let status = 0;
  let answer: Row = {};
  let saved: Row | undefined;
  await withPostgrestStandIn(
    standIn,
    async (seen) => {
      const response = await postDeparture(devAuthRequest("POST", "/api/outstation/41/departure-photo", who, body), {
        params: Promise.resolve({ id: "41" }),
      });
      status = response.status;
      answer = (await response.json()) as Row;
      saved = writesTo(seen, "outstation_expense_requests")
        .map(writtenRow)
        .find((row) => "evidence_gate_status" in row);
    },
    { env: DEV_AUTH_ENV },
  );
  return { answer, saved, status };
}

const HERE = { accuracyMeters: 18, latitude: 31.05, locationLabel: "Damanhour", longitude: 30.48 };

async function testTheSecondPress() {
  const done = await press(storedClaim(), HERE);
  assert.equal(done.status, 200, JSON.stringify(done.answer));
  assert.ok(done.saved, "the second location is written on the claim");
  assert.equal(done.saved.evidence_gate_status, "complete");
  assert.equal(done.saved.departure_evidence_image_path, null, "no picture is asked for and none is stored");
  const record = done.saved.departure_evidence_metadata as Row;
  assert.equal(record.source, LOCATION_ONLY_SOURCE);
  assert.equal(record.accuracyMeters, 18);
  assert.equal(record.capturedLatitude, 31.05);
  assert.ok(Number(record.minutesAfterArrival) >= 239, "how long he stayed is kept");
  assert.ok(isLocationOnlyRecord(record), "what is stored reads back as evidence on file");
  assert.match(String(record.summary), /^Second location recorded/);
  assert.doesNotMatch(String(record.summary), /photo/);

  const refused = async (label: string, claim: Row, body: Row, status: number, words: RegExp, who?: { hrId: string; role: string }) => {
    const result = await press(claim, body, who);
    assert.equal(result.status, status, `${label}: ${JSON.stringify(result.answer)}`);
    assert.match(String(result.answer.message), words, label);
    assert.equal(result.saved, undefined, `${label}: nothing is stored`);
  };
  const soon = { car_evidence_metadata: { ...first, capturedAt: ago(1) }, captured_at: ago(1), submitted_at: ago(1) };
  await refused("under 3 hours", storedClaim(soon), HERE, 400, /at least 3 hours after the first/);
  await refused(
    "after the trip's last day",
    storedClaim({ trip_end_date: cairoDay(-2), trip_start_date: cairoDay(-2) }),
    HERE,
    400,
    /must be recorded while the trip is open/,
  );
  await refused("no position", storedClaim(), { accuracyMeters: null, latitude: null, longitude: null }, 400, /location is required/);
  // Every other trip still owes its photo: the position alone is refused.
  const photographed = { car_evidence_image_path: "arrival.jpg", car_evidence_metadata: { ...first, capturedAt: ago(4), source: "live_camera" } };
  await refused("his Ticket trip", storedClaim({ ...photographed, transportation_type: "train" }), HERE, 400, /departure photo is required/);
  await refused("his Fuel trip", storedClaim({ ...photographed, transportation_type: "car" }), HERE, 400, /departure photo is required/);
  await refused(
    "another role's No-ticket trip",
    storedClaim({ ...photographed, employee_role: "Regional Sales Manager" }),
    HERE,
    400,
    /departure photo is required/,
  );
  const stranger = await press(storedClaim(), HERE, { hrId: "B-901", role: DM });
  assert.equal(stranger.status, 403, "another manager never records on his claim");
  assert.equal(stranger.saved, undefined);

  // A second press keeps the first one, as a retake keeps the earlier photo.
  const again = await press(storedClaim({ departure_evidence_metadata: { ...second, capturedAt: ago(1), version: 1 }, evidence_gate_status: "complete" }), HERE);
  const kept = (again.saved?.departure_evidence_metadata as Row).previousVersions as Row[];
  assert.equal(kept.length, 1);
  assert.equal(kept[0].imagePath, null);
  assert.equal(kept[0].capturedLatitude, second.capturedLatitude);

  // A claim filed with an arrival PHOTO before the rule closes with a location alone.
  const older = await press(storedClaim(photographed), HERE);
  assert.equal(older.status, 200, JSON.stringify(older.answer));
  assert.equal(older.saved?.evidence_gate_status, "complete");
}

// ── 4. The real submit ───────────────────────────────────────────────────────────────────────────

/** Home in Alexandria, a trip to Damanhour: both have a station, so the No-ticket fare prices. */
function submitDatabase(): StandIn {
  return {
    rpc: RATE_LIMIT_ALLOWS,
    tables: {
      employee_locations: [
        {
          employee_hr_id: OWNER,
          geocode_status: "ok",
          residence_address: "Alexandria, Egypt",
          residence_area: "Smouha",
          residence_city: "Alexandria",
          residence_latitude: 31.2156,
          residence_longitude: 29.9553,
        },
      ],
      employees: [
        {
          employment_status: "active",
          full_name: "Test Manager",
          hr_id: OWNER,
          id: "00000000-0000-4000-8000-000000000900",
          job_title: "District Sales Manager",
          nickname: null,
        },
      ],
      outstation_expense_requests: [],
      outstation_policy_rules: [
        {
          active: true,
          fuel_rate_per_km: 1.8,
          gps_accuracy_threshold_meters: 100,
          id: 1,
          max_offline_sync_delay_hours: 8,
          minimum_distance_km: 40,
          overnight_allowance: 300,
          requires_ticket_attachment: true,
          return_day_allowance: 150,
          role_name: DM,
          same_day_allowance: 150,
        },
      ],
      workflow_registry_modules: [
        registryModuleRow("outstation_expenses", [{ from: ["draft"], key: "submit", roles: [DM], to: "pending" }]),
      ],
    },
  };
}

async function testTheSubmit() {
  const access = createAccessContext({ hrId: OWNER, loginId: "test.manager", role: DM, source: "session" });
  const capturedAt = ago(0.1);
  const trip = {
    attachmentCount: 0,
    capturedAccuracyMeters: 15,
    capturedAt,
    capturedLatitude: 31.0341,
    capturedLongitude: 30.4682,
    claimedTotalAmount: 0,
    expenseType: "traveling" as const,
    hasTicketAttachments: false,
    tripEndDate: cairoDay(0),
    tripStartDate: cairoDay(0),
  };
  const inserted = async (transportationType: "no_ticket" | "train") => {
    let row: Row | undefined;
    let refusal = "";
    await withPostgrestStandIn(submitDatabase(), async (seen) => {
      await submitOutstationRequest(access, { ...trip, transportationType } as never).catch((error: unknown) => {
        refusal = error instanceof Error ? error.message : String(error);
      });
      row = writesTo(seen, "outstation_expense_requests")
        .filter((entry) => entry.method === "POST")
        .map(writtenRow)[0];
    });
    return { refusal, row };
  };

  const filed = await inserted("no_ticket");
  assert.ok(filed.row, `a No-ticket claim with no photo is filed: ${filed.refusal}`);
  assert.equal(filed.row.employee_role, DM);
  assert.equal(filed.row.car_evidence_image_path, null);
  assert.equal(filed.row.evidence_gate_status, "pending_departure_photo", "the arrival is in, the second location is owed");
  const record = filed.row.car_evidence_metadata as Row;
  assert.ok(isLocationOnlyRecord(record), "the Destination step's capture is stored as the arrival");
  assert.equal(record.capturedLatitude, trip.capturedLatitude);
  assert.equal(record.capturedAt, capturedAt);
  assert.doesNotMatch(String(filed.row.notes ?? ""), /photo evidence/i, "no line about a photo nobody took");

  const ticket = await inserted("train");
  assert.equal(ticket.row, undefined, "his Ticket trip with no photo is still refused");
  assert.match(ticket.refusal, /arrival photo/);
}

// ── 5. The words ─────────────────────────────────────────────────────────────────────────────────

function testTheWords() {
  const facts = (over: Partial<SubmitExpenseFacts> = {}): SubmitExpenseFacts => ({
    arrivalPhotoOwed: false,
    canUploadArrivalPhoto: false,
    captured: true,
    hasArrivalPhoto: false,
    isNonTravel: false,
    isOffline: false,
    isTicketBased: false,
    isTicketRequired: false,
    locationOnly: true,
    meetingAmount: "",
    otherAmount: "",
    ticketCount: 0,
    transportationType: "no_ticket",
    tripEndDate: "2027-01-02",
    tripStartDate: "2027-01-02",
    ...over,
  });
  assert.equal(submitExpenseStepProblem("evidence", facts()), null, "no photo stands in the way of Next");
  assert.match(submitExpenseStepInstruction("evidence", facts()), /No photo is needed/);
  assert.match(submitExpenseStepInstruction("evidence", facts()), /at least 3 hours/);
  const step = submitExpenseSteps(false, true).find((entry) => entry.key === "evidence");
  assert.match(String(step?.title), /No photo/);
  assert.equal(submitExpenseSteps(false).find((entry) => entry.key === "evidence")?.title, "Arrival photo and ticket");

  const ticketTrip = facts({ arrivalPhotoOwed: true, isTicketBased: true, isTicketRequired: true, locationOnly: false, transportationType: "train" });
  assert.equal(submitExpenseStepProblem("evidence", ticketTrip), "Take the arrival photo live.", "never told to upload what is refused");
  assert.doesNotMatch(submitExpenseStepInstruction("evidence", ticketTrip), /\bcar\b/);

  const owed = afterSubmitGuidance({
    arrivalPhotoOwed: false,
    destination: "Damanhour",
    isCarTrip: false,
    isNonTravel: false,
    isTicketBased: false,
    locationOnly: true,
    ticketsAttached: 0,
  });
  const departure = owed.find((item) => item.key === "departure");
  assert.equal(departure?.state, "now", "the second location leads what he still owes");
  assert.match(String(departure?.title), /location again before you leave Damanhour/);
  assert.doesNotMatch(owed.map((item) => `${item.title} ${item.detail}`).join(" "), /departure photo|arrival photo/i);
}

// ── 6. What the approver reads ───────────────────────────────────────────────────────────────────

function testTheDesk() {
  const row: Row = {
    attachment_count: 0,
    car_evidence_image_path: null,
    car_evidence_metadata: first,
    departure_evidence_image_path: null,
    departure_evidence_metadata: { ...second, distanceFromArrivalKm: 1.4, minutesAfterArrival: 240 },
    employee_role: DM,
    evidence_gate_status: "complete",
    expense_type: "traveling",
    transportation_type: "no_ticket",
    trip_end_date: "2026-12-20",
    trip_start_date: "2026-12-20",
    workload_gate_status: "complete",
  };
  const facts = (over: Row = {}): ClaimCheckFacts => claimFactsFromRow({ ...row, ...over }, { today: "2026-12-23" });
  const answer = (key: string, over: Row = {}) => runClaimChecks(facts(over)).find((entry) => entry.key === key);

  assert.equal(holdReasonOfRow(row), null, "two locations: approving it reaches payroll");
  assert.match(String(holdReasonOfRow({ ...row, departure_evidence_metadata: null, evidence_gate_status: "pending_departure_photo" })), /second location/);

  const arrival = answer("arrival_photo");
  assert.equal(arrival?.answer, "pass");
  assert.equal(arrival?.label, "Arrival location");
  const leaving = answer("departure_photo");
  assert.equal(leaving?.answer, "pass");
  assert.equal(leaving?.label, "Second location");
  assert.match(String(leaving?.sentence), /1\.4 km from the first location, 4 h later/);

  const departure = (over: Row) => answer("departure_photo", { departure_evidence_metadata: { ...second, distanceFromArrivalKm: 1.4, minutesAfterArrival: 240, ...over } });
  assert.equal(LOCATION_ONLY_ROUGH_METERS, VISIT_MAX_ACCURACY_METERS, "one line for every location press he makes");
  assert.equal(departure({ accuracyMeters: 2000 })?.answer, "unknown", "a rough place is his call");
  assert.equal(departure({ accuracyMeters: null })?.answer, "unknown", "how exact it is was never said: his call, never a pass");
  assert.equal(departure({ distanceFromArrivalKm: 90 })?.answer, "fail");
  assert.equal(answer("departure_photo", { departure_evidence_metadata: null })?.answer, "fail", "the trip is over and it was never recorded");
  assert.equal(judgeClaim(facts({ departure_evidence_metadata: null })).lane, "your_call");

  // A claim from before the rule holds photos, and the approver still reads what they show: the owner changed
  // what such a trip asks for, never how a photo already on file is judged.
  const covered = { blank: true, edge: 0, mean: 20, sd: 1 };
  const photo = (meta: object, over: Row = {}) => ({ ...meta, source: "live_camera", ...over });
  const old = {
    car_evidence_image_path: "a.jpg",
    car_evidence_metadata: photo(first, { frame: covered }),
    departure_evidence_image_path: "d.jpg",
    departure_evidence_metadata: photo(second, { distanceFromArrivalKm: 1.4, frame: covered, minutesAfterArrival: 240 }),
  };
  for (const transportation_type of ["no_ticket", "car"]) {
    for (const key of ["arrival_photo", "departure_photo"]) {
      assert.equal(answer(key, { ...old, transportation_type })?.answer, "fail", `a covered ${key} on ${transportation_type}`);
    }
  }
  const clear = { ...old, car_evidence_metadata: photo(first), departure_evidence_metadata: photo(second, { distanceFromArrivalKm: 1.4, minutesAfterArrival: 240 }) };
  assert.equal(answer("arrival_photo", clear)?.answer, "pass");
  assert.equal(answer("arrival_photo", clear)?.label, "Arrival photo", "a photo is called a photo");
  assert.equal(answer("departure_photo", clear)?.answer, "pass");

  // HR re-types a No-ticket claim to Fuel or Ticket: no sentence may say a photo was taken, and nobody is paid
  // on that in a batch.
  for (const transportation_type of ["car", "train"]) {
    for (const key of ["arrival_photo", "departure_photo"]) {
      const retyped = answer(key, { transportation_type });
      assert.equal(retyped?.answer, "unknown", `${key} on a claim re-typed to ${transportation_type}`);
      assert.match(String(retyped?.sentence), /no photo/);
    }
    assert.equal(judgeClaim(facts({ transportation_type })).lane, "your_call");
  }
  const [retypedPicture] = approverTripPhotos({ carEvidenceMetadata: first, employeeRole: DM, evidenceGateStatus: "complete", transportationType: "car" });
  assert.match(String(retypedPicture.missingNote), /filed as No ticket/);

  // Filed offline, the first time is the phone's own: a second location soon after the claim arrived is his call.
  for (const column of ["offline_captured", "submitted_at"]) {
    assert.ok(DESK_CLAIM_COLUMNS.split(", ").includes(column), `the desk reads ${column}, or this check can never fire`);
  }
  const offline = (submitted_at: string) => answer("departure_photo", { offline_captured: true, submitted_at });
  assert.equal(offline("2026-12-20T10:50:00.000Z")?.answer, "unknown");
  assert.match(String(offline("2026-12-20T10:50:00.000Z")?.sentence), /filed offline.*10 minutes after the claim reached Phoenix/);
  assert.equal(offline("2026-12-20T07:30:00.000Z")?.answer, "pass", "three hours on the server's own clock");
  assert.equal(answer("departure_photo", { offline_captured: false, submitted_at: "2026-12-20T10:50:00.000Z" })?.answer, "pass", "an online claim's first time is already held to the server's clock");

  // The pair he opens: two places on the map, no broken picture, no photo named.
  const [photoA, photoD] = approverTripPhotos({
    carEvidenceMetadata: first,
    departureEvidenceMetadata: { ...second, distanceFromArrivalKm: 1.4, minutesAfterArrival: 240, summary: "Second location recorded 1.4 km from the first, 240 minutes after it." },
    employeeRole: DM,
    evidenceGateStatus: "complete",
    transportationType: "no_ticket",
  });
  for (const [record, label] of [[photoA, "Arrival location"], [photoD, "Second location"]] as const) {
    assert.equal(record.label, label);
    assert.equal(record.locationOnly, true);
    assert.equal(record.latitude, 31.04, "its place is on the day's map");
    assert.match(String(record.missingNote), /owes no photo/);
  }
  const [, pending] = approverTripPhotos({ carEvidenceMetadata: first, employeeRole: DM, evidenceGateStatus: "pending_departure_photo", transportationType: "no_ticket" });
  assert.match(String(pending.missingNote), /Not recorded yet/);
  const [fuel] = approverTripPhotos({ employeeRole: DM, evidenceGateStatus: "pending_arrival_photo", transportationType: "car" });
  assert.equal(fuel.label, "Arrival photo");
  assert.match(String(fuel.missingNote), /No arrival photo/);
}

export async function runOutstationLocationOnlyEvidenceTests(): Promise<void> {
  testWhoseTrip();
  testWhatIsOnFile();
  testTheWords();
  testTheDesk();
  await testTheSecondPress();
  await testTheSubmit();
}
