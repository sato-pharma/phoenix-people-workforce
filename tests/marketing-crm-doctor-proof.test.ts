import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";

import type { AccessContext } from "../src/lib/auth/permissions.ts";
import type { EmployeeDirectoryRow } from "../src/lib/employees/employee-directory.ts";
import {
  chooseCrmDoctorProof,
  crmDoctorProofs,
  crmProofPhotoName,
  crmProofPlaceId,
  customerPhotoLabel,
} from "../src/lib/marketing-requests/crm-doctor-proof.ts";
import { loadCrmProofsForCustomers } from "../src/lib/marketing-requests/crm-doctor-proof-service.ts";
import { loadCrmDoctorValidation } from "../src/lib/marketing-requests/crm-doctor-validation.ts";
import { createMarketingValidationRecord } from "../src/lib/marketing-requests/service.ts";
import type { MarketingValidationInput } from "../src/lib/marketing-requests/types.ts";
import { getSupabaseAdmin } from "../src/lib/supabase/server.ts";
import { registryModuleRow, withPostgrestStandIn, writesTo, writtenRow, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";

/**
 * A doctor a rep already validated in Phoenix CRM, with a location and a photo, is not photographed again
 * in Marketing, and every approver sees that validation (owner, 2026-12-15: "if a dr is already validated
 * by one of the reps of the dm with photo and location then in customer validation in marketing request no
 * need to capture the dr photo but show for the approvers the dr validation from phoenix crm").
 */

const CLINIC = { lat: 31.2156, lon: 29.9553 };

function place(over: Row = {}): Row {
  return {
    id: "place-1", customer_id: "doctor-1", lat: CLINIC.lat, lon: CLINIC.lon, accuracy_meters: 12,
    address: "12 شارع بورسعيد، الإسكندرية", area_name: "Sporting", captured_at: "2026-11-11T18:00:00+00:00",
    created_by_hr_id: "REP-1", photo_path: "places/doctor-1.jpg", photo_lat: 31.21561, photo_lon: 29.95531,
    photo_accuracy_meters: 9, photo_captured_at: "2026-11-11T18:01:00+00:00", status: "active", retired_at: null, is_test: false,
    ...over,
  };
}

const DM = { hrId: "DM-1", loginId: "DM-1", role: "District Manager", scope: "team", source: "session" } as unknown as AccessContext;

function employee(hrId: string, managerHrId: string | null): EmployeeDirectoryRow {
  return { areaId: 5, displayName: `Employee ${hrId}`, fullName: `Employee ${hrId}`, hrId, lineId: 1, managerHrId, employmentStatus: "active", systemRole: hrId === "DM-1" ? "District Manager" : "Medical Rep" } as unknown as EmployeeDirectoryRow;
}
const EMPLOYEES = [employee("DM-1", null), employee("DM-2", null), employee("REP-1", "DM-1"), employee("REP-2", "DM-2")];

function orgSeat(seatId: string, parent: string | null, tier: string, path: string[], occupant: string): Row {
  return {
    seat_id: seatId, parent_seat_id: parent, seat_tier: tier, path, occupant_hr_id: occupant, line_code: "AI", line_name: "Anti Infective",
    area_code: "ALX", area_name: "Alex East", region_code: "A", region_name: "Alexandria", seat_label: seatId, is_other_pseudo_dm: false,
  };
}

function tables(over: Record<string, Row[]> = {}): Record<string, Row[]> {
  return {
    au_v_org_tree: [
      orgSeat("S-DM-1", null, "DM", ["S-DM-1"], "DM-1"),
      orgSeat("S-DM-2", null, "DM", ["S-DM-2"], "DM-2"),
      orgSeat("S-REP-1", "S-DM-1", "REP", ["S-DM-1", "S-REP-1"], "REP-1"),
      orgSeat("S-REP-2", "S-DM-2", "REP", ["S-DM-2", "S-REP-2"], "REP-2"),
    ],
    employees: ["DM-1", "DM-2", "REP-1", "REP-2"].map((hrId) => ({ hr_id: hrId, full_name: `Employee ${hrId}`, nickname: null })),
    marketing_customer_contacts: [],
    marketing_customer_pharmacies: [],
    marketing_customers: [{
      id: "customer-1", customer_code: "MKT-HCP-1", display_name: "عمرو دربيل محمد", customer_type: "clinic", active: true, area_id: 5, line_id: 1,
      owner_hr_id: "DM-1", manager_hr_id: null, evidence_status: "missing", validation_status: "pending", phoenix_crm_customer_id: "doctor-1",
      merged_into_customer_id: null, created_at: "2026-12-14T10:00:00+00:00",
    }],
    marketing_distributors: [{ id: 1, active: true, code: "POS", display_name: "POS" }],
    marketing_evidence_files: [],
    marketing_pharmacies: [{
      id: "pharmacy-1", pharmacy_code: "MKT-PH-1", display_name: "صيدلية شوكت", active: true, area_id: 5, line_id: 1, owner_hr_id: "DM-1", manager_hr_id: null,
      venue_type: "pharmacy", evidence_status: "complete", validation_status: "system_validated", captured_latitude: 31.2158, captured_longitude: 29.9555,
      merged_into_pharmacy_id: null, extracted_governorate_name: "Alexandria",
    }],
    marketing_pharmacy_code_references: [],
    marketing_pharmacy_distributor_codes: [{
      id: "code-1", pharmacy_id: "pharmacy-1", distributor_id: 1, distributor_pharmacy_code: "0001", normalized_pharmacy_code: "0001", active: true,
      reference_id: null, reference_status: "unmatched",
    }],
    phoenix_crm_customers: [
      { id: "doctor-1", seat_id: "S-REP-1", name: "عمرو دربيل محمد", speciality: "Chest", customer_type: "Clinic", list_type: "PM", status: "active", is_test: false },
      { id: "doctor-2", seat_id: "S-REP-2", name: "محمد متولى", speciality: "Chest", customer_type: "Clinic", list_type: "PM", status: "active", is_test: false },
    ],
    phoenix_crm_places: [place(), place({ id: "place-2", customer_id: "doctor-2", created_by_hr_id: "REP-2" })],
    workflow_registry_modules: [
      registryModuleRow("marketing_requests", [{ key: "create_validation_record", from: ["validation_pending"], to: "validation_pending", roles: ["District Manager", "Medical Rep"] }]),
    ],
    ...over,
  };
}

function standIn(over: { photo?: boolean; tables?: Record<string, Row[]> } = {}): StandIn {
  return {
    tables: tables(over.tables),
    storage: (seen: Seen) => {
      if (seen.method === "GET" && over.photo === false) return null;
      if (seen.target.includes("/object/sign/")) return { body: { signedURL: "/object/sign/photo?token=t" }, status: 200 };
      return { body: { Id: "object-1", Key: seen.target }, status: 200 };
    },
  };
}

type CustomerInput = NonNullable<MarketingValidationInput["customers"]>[number];
const submission = (customer: Partial<CustomerInput> & { displayName: string }): MarketingValidationInput =>
  ({ customers: [{ customerType: "clinic", pharmacies: [{ existingPharmacyId: "pharmacy-1" }], ...customer }] }) as unknown as MarketingValidationInput;

const save = (input: MarketingValidationInput, access = DM) => createMarketingValidationRecord(input, access, { employeeRows: EMPLOYEES });
const uploads = (seen: Seen[]) => seen.filter((entry) => entry.kind === "storage" && entry.method !== "GET" && entry.target.includes("/marketing-evidence/"));
const crmWrites = (seen: Seen[]) => seen.filter((entry) => entry.kind === "write" && entry.table?.startsWith("phoenix_crm"));

export async function runMarketingCrmDoctorProofTests() {
  // ---- the rule --------------------------------------------------------------------------------
  const proofOf = (over: Row, status: unknown = "active") => crmDoctorProofs({ places: [place(over)], status });
  assert.equal(proofOf({}).length, 1, "an active doctor with a location and a photo is proof");
  assert.equal(proofOf({}, "pending").length, 0, "a doctor not validated yet is no proof");
  assert.equal(proofOf({ photo_path: null }).length, 0, "a place with no photo is no proof");
  assert.equal(proofOf({ lat: null }).length, 0, "a photo with no location is no proof");
  assert.equal(proofOf({ lat: 0, lon: 0 }).length, 0, "a zero point is no location");
  assert.equal(proofOf({ photo_lat: null })[0]?.photoLat, null, "a photo that took no reading keeps none; the place's point is never lent to it");
  const twoClinics = crmDoctorProofs({
    places: [place(), place({ id: "place-new", lat: 31.3, lon: 30.05, captured_at: "2026-12-01T10:00:00+00:00" })],
    status: "active",
  });
  assert.equal(twoClinics[0].placeId, "place-new", "newest first");
  assert.equal(chooseCrmDoctorProof(twoClinics, [{ latitude: 31.2158, longitude: 29.9555 }])?.placeId, "place-1", "the clinic beside the pharmacy is the one used");
  assert.equal(chooseCrmDoctorProof(twoClinics, [{ latitude: null, longitude: null }])?.placeId, "place-new", "with no pharmacy point, the newest");
  assert.equal(crmProofPlaceId(crmProofPhotoName("place-1")), "place-1");
  assert.equal(crmProofPlaceId("customer-live-2026-12-15.jpg"), null);
  assert.equal(customerPhotoLabel(crmProofPhotoName("place-1")), "Phoenix CRM validation photo");
  assert.equal(customerPhotoLabel("customer-live-2026-12-15.jpg"), "Live capture");

  // ---- the customer already waiting on "Not Usable Yet" ------------------------------------------
  await withPostgrestStandIn(standIn(), async (seen) => {
    const rows = await save(submission({ displayName: "عمرو دربيل محمد", existingCustomerId: "customer-1" }));
    const written = writtenRow(writesTo(seen, "marketing_customers")[0]);
    assert.equal(written.evidence_status, "complete", "the waiting customer is completed from the rep's validation, with no capture sent");
    assert.equal(written.validation_status, "system_validated");
    assert.equal(written.captured_latitude, CLINIC.lat);
    assert.equal(written.captured_at, "2026-11-11T18:00:00+00:00", "the moment is the rep's, never the save's");
    assert.equal(written.evidence_photo_name, "phoenix-crm-place-place-1.jpg");
    assert.equal(written.extracted_governorate_name, "Alexandria", "with no map answer the governorate is read off the clinic's address");
    const photo = writtenRow(writesTo(seen, "marketing_evidence_files")[0]);
    assert.equal(photo.uploaded_by_hr_id, "REP-1", "the photo stays credited to the rep who took it");
    assert.equal(photo.captured_latitude, 31.21561, "the photo keeps its own reading");
    assert.equal(uploads(seen).length, 1, "the image itself is copied, so 'complete' still means the photo is kept");
    assert.deepEqual(rows.map((row) => row.validationStatus), ["system_validated"], "and the link is usable in requests");
    assert.equal(crmWrites(seen).length, 0, "Phoenix CRM is only read");
  });

  // ---- a new customer picked from the rep's list ------------------------------------------------
  await withPostgrestStandIn(standIn(), async (seen) => {
    await save(submission({ crmAreaSeatId: "S-REP-1", crmCustomerId: "doctor-1", displayName: "x" }));
    const written = writtenRow(writesTo(seen, "marketing_customers")[0]);
    assert.equal(written.evidence_status, "complete");
    assert.equal(written.phoenix_crm_customer_id, "doctor-1");
    assert.equal(written.created_by_hr_id, "DM-1", "the manager who saved it is still its author");
  });

  // ---- a pharmacy added with its location on file says which clinic it serves (owner, 24 Dec 2026) ---
  const shopOnFile = {
    marketing_distributors: [{ id: 17, active: true, code: "IBS", display_name: "Ibn Sina" }],
    marketing_pharmacies: [],
    marketing_pharmacy_code_references: [{ compact_pharmacy_code: "4471", distributor_id: 17, id: 7, normalized_pharmacy_code: "4471", raw_pharmacy_address: null, raw_region: null }],
    marketing_pharmacy_distributor_codes: [],
    phoenix_crm_customer_pharmacy_links: [{ captured_at: "2026-12-10T10:00:00+00:00", customer_id: "doctor-1", ibn_sina_code: "4471", id: "l-1", is_test: false, lat: 31.2158, lon: 29.9555, pharma_overseas_code: null, removed_at: null, source_kind: "manual" }],
    phoenix_crm_places: [place(), place({ id: "place-new", lat: 31.3, lon: 30.05, captured_at: "2026-12-01T10:00:00+00:00" })],
  };
  const fromTheList = { displayName: "صيدلية شوكت", vendorCodes: [{ distributorId: 17, distributorPharmacyCode: "4471" }], venueType: "pharmacy" };
  await withPostgrestStandIn(standIn({ tables: shopOnFile }), async (seen) => {
    await save(submission({ crmAreaSeatId: "S-REP-1", crmCustomerId: "doctor-1", displayName: "x", pharmacies: [fromTheList] as never }));
    assert.equal(writtenRow(writesTo(seen, "marketing_customers")[0]).evidence_photo_name, "phoenix-crm-place-place-1.jpg", "🔴 the clinic beside the pharmacy, not the newest one 13 km away");
  });
  await withPostgrestStandIn(standIn({ tables: { ...shopOnFile, phoenix_crm_customer_pharmacy_links: [] } }), async (seen) => {
    await save(submission({ crmAreaSeatId: "S-REP-1", crmCustomerId: "doctor-1", displayName: "x", pharmacies: [fromTheList] as never }));
    assert.equal(writtenRow(writesTo(seen, "marketing_customers")[0]).evidence_photo_name, "phoenix-crm-place-place-new.jpg", "control: with no location on file the newest stands, as before");
  });

  // ---- a capture he makes himself wins ----------------------------------------------------------
  await withPostgrestStandIn(standIn(), async (seen) => {
    await save(submission({
      capturedAt: "2026-12-15T10:00:00.000Z", capturedLatitude: 31.2157, capturedLongitude: 29.9554, displayName: "عمرو دربيل محمد", evidenceHasTimestamp: true,
      evidencePhotoCapturedAt: "2026-12-15T10:00:00.000Z", evidencePhotoDataUrl: "data:image/jpeg;base64,/9j/4AAQ", evidencePhotoName: "customer-live-1.jpg",
      existingCustomerId: "customer-1",
    }));
    assert.equal(writtenRow(writesTo(seen, "marketing_customers")[0]).evidence_photo_name, "customer-live-1.jpg");
    assert.equal(writtenRow(writesTo(seen, "marketing_evidence_files")[0]).uploaded_by_hr_id, "DM-1");
  });

  // ---- a doctor on another manager's rep's list is no proof ---------------------------------------
  const foreign = tables();
  foreign.marketing_customers[0].phoenix_crm_customer_id = "doctor-2";
  await withPostgrestStandIn(standIn({ tables: foreign }), async (seen) => {
    await save(submission({ displayName: "محمد متولى", existingCustomerId: "customer-1" }));
    assert.notEqual(writtenRow(writesTo(seen, "marketing_customers")[0]).evidence_status, "complete", "only his own reps' validations count");
    assert.equal(uploads(seen).length, 0);
  });

  // ---- refusals write nothing ---------------------------------------------------------------------
  await withPostgrestStandIn(standIn({ photo: false }), async (seen) => {
    await assert.rejects(save(submission({ displayName: "عمرو دربيل محمد", existingCustomerId: "customer-1" })), /Capture here instead/, "an unreadable photo is named, never saved as complete");
    assert.equal(seen.filter((entry) => entry.kind === "write").length, 0);
  });
  await withPostgrestStandIn(standIn(), async (seen) => {
    const farPharmacy = {
      capturedAt: "2026-12-15T10:00:00.000Z", capturedLatitude: 30.0444, capturedLongitude: 31.2357, displayName: "صيدلية بعيدة", evidenceHasTimestamp: true,
      evidencePhotoCapturedAt: "2026-12-15T10:00:00.000Z", evidencePhotoDataUrl: "data:image/jpeg;base64,/9j/4AAQ", evidencePhotoName: "pharmacy-live-1.jpg",
      vendorCodes: [{ distributorId: 1, distributorPharmacyCode: "0009" }], venueType: "pharmacy",
    };
    await assert.rejects(
      save(submission({ displayName: "عمرو دربيل محمد", existingCustomerId: "customer-1", pharmacies: [farPharmacy] as never })),
      /away from/,
      "the 4 km rule holds against the clinic's own location",
    );
    assert.equal(seen.filter((entry) => entry.kind === "write").length, 0);
  });

  // ---- what the form is told, and what the approver sees ------------------------------------------
  await withPostgrestStandIn(standIn(), async () => {
    const waiting = [
      { evidence_status: "missing", id: "customer-1", phoenix_crm_customer_id: "doctor-1" },
      { evidence_status: "missing", id: "customer-2", phoenix_crm_customer_id: "doctor-2" },
      { evidence_status: "complete", id: "customer-3", phoenix_crm_customer_id: "doctor-1" },
    ];
    const proofs = await loadCrmProofsForCustomers(DM, waiting);
    assert.deepEqual(Object.keys(proofs), ["customer-1"], "his own rep's doctor, and only while the customer still waits");
    assert.equal(proofs["customer-1"].places[0].repName, "Employee REP-1");
  });
  await withPostgrestStandIn({ ...standIn(), failReads: { phoenix_crm_customers: { body: { message: "down" }, status: 400 } } }, async () => {
    assert.deepEqual(await loadCrmProofsForCustomers(DM, [{ evidence_status: "missing", id: "customer-1", phoenix_crm_customer_id: "doctor-1" }]), {}, "a failed read asks for a capture, never breaks the page");
    assert.equal(await loadCrmDoctorValidation(getSupabaseAdmin(), { phoenix_crm_customer_id: "doctor-1" }, null), null, "and the approval window still opens");
  });
  await withPostgrestStandIn(standIn({ tables: tables({ phoenix_crm_places: [place({ retired_at: "2026-12-20T10:00:00+00:00", status: "retired" })] }) }), async () => {
    const supabase = getSupabaseAdmin();
    const shown = await loadCrmDoctorValidation(supabase, { evidence_photo_name: "phoenix-crm-place-place-1.jpg", phoenix_crm_customer_id: "doctor-1" }, "https://photo");
    assert.equal(shown?.standsAsProof, true);
    assert.equal(shown?.repName, "Employee REP-1");
    assert.equal(shown?.photoUrl, "https://photo", "the copied photo is shown even after Phoenix CRM retired the place");
    assert.equal(await loadCrmDoctorValidation(supabase, { evidence_photo_name: "customer-live-1.jpg", phoenix_crm_customer_id: "doctor-1" }, "https://photo"), null, "a retired place is not offered as today's validation");
  });
  await withPostgrestStandIn(standIn(), async () => {
    const beside = await loadCrmDoctorValidation(getSupabaseAdmin(), { evidence_photo_name: "customer-live-1.jpg", phoenix_crm_customer_id: "doctor-1" }, "https://photo");
    assert.equal(beside?.standsAsProof, false, "a customer with his own photo still shows the rep's validation beside it");
    assert.equal(beside?.areaName, "Sporting");
    assert.equal(await loadCrmDoctorValidation(getSupabaseAdmin(), { evidence_photo_name: null, phoenix_crm_customer_id: null }, null), null);
  });
  const noLongerValidated = tables({}).phoenix_crm_customers.map((row) => ({ ...row, status: "pending" }));
  await withPostgrestStandIn(standIn({ tables: tables({ phoenix_crm_customers: noLongerValidated }) }), async () => {
    assert.equal(await loadCrmDoctorValidation(getSupabaseAdmin(), { evidence_photo_name: "customer-live-1.jpg", phoenix_crm_customer_id: "doctor-1" }, "https://photo"), null, "a doctor who is not validated is never shown as validated");
    const stands = await loadCrmDoctorValidation(getSupabaseAdmin(), { evidence_photo_name: "phoenix-crm-place-place-1.jpg", phoenix_crm_customer_id: "doctor-1" }, "https://photo");
    assert.equal(stands?.standsAsProof, true, "but the proof a customer already stands on is always shown");
  });

  // ---- the screens ------------------------------------------------------------------------------
  const read = (path: string) => readFileSync(path, "utf8").replaceAll("\r\n", "\n");
  const form = read("src/components/employee-portal/marketing-validation-workspace.tsx");
  assert.match(form, /if \(isDeskMode \|\| customer\.customerComplete \|\| customer\.captureDoctorHere \|\| hasCompleteCapture\(customer\.capture\)\) return null;/, "the camera gives way only in field mode, and only while he has not captured the doctor himself");
  assert.match(form, /\.\.\.payloadCapture\(crmProofOf\(customer\) \? emptyCapture\(\) : customer\.capture\),/, "a half-made capture is never sent beside the rep's validation");
  assert.match(form, /<CrmDoctorProofPanel/);
  for (const path of ["src/components/marketing-requests/marketing-request-approver-detail.tsx", "src/components/employee-portal/marketing-request-decision-confirmation.tsx"]) {
    assert.match(read(path), /CrmValidation \? \([\s\S]{0,80}<CrmDoctorValidationCard/, `${path} shows the doctor's Phoenix CRM validation`);
  }
}
