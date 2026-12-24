import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";

import { parseOwnerOpsArgs } from "../scripts/lib/owner-ops-args.ts";
import { completeCustomersFromCrmProof, planCrmCompletions } from "../src/lib/marketing-requests/crm-doctor-completion.ts";
import { createAccessContext } from "../src/lib/auth/permissions.ts";
import { createMarketingValidationRecord, MARKETING_PAST_LIMIT_NOTE } from "../src/lib/marketing-requests/service.ts";
import { MARKETING_MANUAL_HOLD_MARKER, type MarketingValidationInput } from "../src/lib/marketing-requests/types.ts";
import { registryModuleRow, withPostgrestStandIn, writesTo, writtenRow, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";

/**
 * A customer takes his doctor's Phoenix CRM validation by himself: the location, the signboard photo and
 * the verdict (owner, 2026-12-15: "if a chosen customer is already validated in phx crm then validate him
 * and in marketing request must appear the signboard photo of customer"). No pharmacy has to be ready; each
 * of his links is then decided on its own pharmacy.
 */

const customer = (over: Row = {}): Row => ({
  id: "customer-1", customer_code: "MKT-HCP-20261215-00000001", display_name: "عمرو دربيل محمد", customer_type: "clinic", active: true, area_id: 5, line_id: 1,
  owner_hr_id: "DM-1", manager_hr_id: null, evidence_status: "missing", validation_status: "pending", validated_by_hr_id: null,
  phoenix_crm_customer_id: "doctor-1", merged_into_customer_id: null, created_at: "2026-12-14T10:00:00+00:00", ...over,
});
const link = (over: Row = {}): Row => ({
  id: "link-1", customer_id: "customer-1", pharmacy_id: "pharmacy-1", distributor_code_id: "code-1", active: true, validation_status: "pending",
  validation_notes: "Waiting for a complete live photo and location on both the customer and the pharmacy.", ...over,
});
const shop = (over: Row = {}): Row => ({
  id: "pharmacy-1", pharmacy_code: "MKT-PH-1", display_name: "صيدلية شوكت", active: true, area_id: 5, line_id: 1, owner_hr_id: "DM-1", manager_hr_id: null,
  venue_type: "pharmacy", evidence_status: "complete", validation_status: "system_validated", captured_latitude: 31.2158, captured_longitude: 29.9555,
  merged_into_pharmacy_id: null, extracted_governorate_name: "Alexandria", ...over,
});
const seat = (seatId: string, parent: string | null, tier: string, path: string[], occupant: string): Row => ({
  seat_id: seatId, parent_seat_id: parent, seat_tier: tier, path, occupant_hr_id: occupant, line_code: "AI", line_name: "Anti Infective",
  area_code: "ALX", area_name: "Alex East", region_code: "A", region_name: "Alexandria", seat_label: seatId, is_other_pseudo_dm: false,
});
const person = (hrId: string, manager: string | null, role: string): Row => ({
  hr_id: hrId, full_name: `Employee ${hrId}`, nickname: null, manager_hr_id: manager, area_id: 5, line_id: 1, employment_status: "active", last_working_date: null,
  system_role: role, is_test_persona: false,
});

function standIn(over: Record<string, Row[]> = {}, photo = true): StandIn {
  return {
    rpc: { phoenix_crm_super_admin_hr_ids: () => ["B-10"] },
    storage: (seen: Seen) => (seen.method === "GET" && !photo ? null : { body: { Id: "object-1", Key: seen.target }, status: 200 }),
    tables: {
      app_auth_users: [{ login_id: "DM-1", hr_id: "DM-1", role: "District Manager", is_active: true, is_test_persona: false }],
      au_v_org_tree: [seat("S-DM-1", null, "DM", ["S-DM-1"], "DM-1"), seat("S-REP-1", "S-DM-1", "REP", ["S-DM-1", "S-REP-1"], "REP-1"), seat("S-REP-2", null, "REP", ["S-REP-2"], "REP-2")],
      audit_logs: [],
      employees: [person("DM-1", null, "District Manager"), person("REP-1", "DM-1", "Medical Rep"), person("REP-2", null, "Medical Rep")],
      marketing_customer_contacts: [],
      marketing_customer_pharmacies: [link()],
      marketing_customers: [customer()],
      marketing_distributors: [{ id: 1, active: true, code: "POS", display_name: "POS" }],
      marketing_evidence_files: [],
      marketing_pharmacies: [shop()],
      marketing_pharmacy_code_references: [],
      marketing_pharmacy_distributor_codes: [{
        id: "code-1", pharmacy_id: "pharmacy-1", distributor_id: 1, distributor_pharmacy_code: "0001", normalized_pharmacy_code: "0001", active: true, reference_id: null, reference_status: "unmatched",
      }],
      phoenix_crm_customers: [{ id: "doctor-1", seat_id: "S-REP-1", name: "عمرو دربيل محمد", customer_type: "Clinic", list_type: "PM", status: "active", is_test: false }],
      phoenix_crm_places: [{
        id: "place-1", customer_id: "doctor-1", lat: 31.2156, lon: 29.9553, accuracy_meters: 12, address: "12 شارع بورسعيد، الإسكندرية", area_name: "Sporting",
        captured_at: "2026-11-11T18:00:00+00:00", created_by_hr_id: "REP-1", photo_path: "places/doctor-1.jpg", photo_lat: 31.21561, photo_lon: 29.95531,
        photo_accuracy_meters: 9, photo_captured_at: "2026-11-11T18:01:00+00:00", status: "active", retired_at: null, is_test: false,
      }],
      workflow_registry_modules: [registryModuleRow("marketing_requests", [{ key: "create_validation_record", from: ["validation_pending"], to: "validation_pending", roles: ["District Manager", "Medical Rep"] }])],
      ...over,
    },
  };
}

const dataWrites = (seen: Seen[]) => seen.filter((entry) => entry.kind === "write" && entry.table !== "audit_logs" && entry.table !== "app_error_events");

export async function runMarketingCrmDoctorCompletionTests() {
  // ---- who is ready ------------------------------------------------------------------------------
  const ready = (over: { customers?: Row[]; links?: Row[]; pharmacies?: Row[] } = {}) =>
    planCrmCompletions({ customers: [customer()], links: [link()], pharmacies: [shop()], ...over }).map((row) => row.customerId);
  assert.deepEqual(ready(), ["customer-1"]);
  assert.deepEqual(ready({ pharmacies: [shop({ evidence_status: "pending" })] }), ["customer-1"], "his own validation never waits for a pharmacy");
  assert.deepEqual(ready({ links: [], pharmacies: [] }), ["customer-1"], "nor needs one at all");
  assert.deepEqual(ready({ customers: [customer({ validation_status: "sfe_validated", validated_by_hr_id: "B-10" })] }), ["customer-1"], "a customer the desk validated without a photo gains it");
  assert.deepEqual(ready({ customers: [customer({ evidence_status: "complete" })] }), [], "one with his own photo keeps it");
  assert.deepEqual(ready({ customers: [customer({ validation_status: "rejected" })] }), [], "a rejected customer is never reopened");
  assert.deepEqual(ready({ customers: [customer({ validated_by_hr_id: "B-10" })] }), [], "nor one whose verdict a person took back");
  assert.deepEqual(ready({ customers: [customer({ phoenix_crm_customer_id: null })] }), [], "nor one with no Phoenix CRM doctor");
  const copy = customer({ id: "customer-0", evidence_status: "complete", validation_status: "system_validated" });
  assert.deepEqual(ready({ customers: [customer(), copy] }), [], "a doctor the owner already holds complete is never validated a second time");
  assert.deepEqual(ready({ customers: [customer(), { ...copy, owner_hr_id: "DM-2" }] }), ["customer-1"], "another owner's customer is no copy of his");
  assert.deepEqual(
    ready({ customers: [customer({ id: "later", created_at: "2026-12-15T10:00:00+00:00" }), customer()], links: [link({ customer_id: "later" }), link()] }),
    ["customer-1"],
    "of two waiting copies only the first completes",
  );
  assert.deepEqual(
    ready({ customers: [customer(), customer({ created_at: "2026-12-15T10:00:00+00:00", id: "desk", validation_status: "sfe_validated" })] }),
    ["desk"],
    "and the copy already validated comes before an older one that waits",
  );
  const near = planCrmCompletions({
    customers: [customer()],
    links: [link(), link({ pharmacy_id: "pharmacy-2", validation_status: "rejected" }), link({ active: false, pharmacy_id: "pharmacy-3" })],
    pharmacies: [shop(), shop({ id: "pharmacy-2" }), shop({ id: "pharmacy-3" })],
  });
  assert.deepEqual(near[0].pharmacies.map((row) => row.id), ["pharmacy-1"], "a rejected or removed pharmacy never chooses which of his clinics it is");

  // ---- the whole pass ----------------------------------------------------------------------------
  await withPostgrestStandIn(standIn(), async (seen) => {
    const outcomes = await completeCustomersFromCrmProof();
    assert.deepEqual(outcomes.map((row) => [row.result, row.reason]), [["completed", null]]);
    const written = writtenRow(writesTo(seen, "marketing_customers")[0]);
    assert.equal(written.evidence_status, "complete");
    assert.equal(written.evidence_photo_name, "phoenix-crm-place-place-1.jpg");
    assert.equal(written.updated_by_hr_id, "DM-1", "it is the owner's own save");
    assert.equal(writtenRow(writesTo(seen, "marketing_evidence_files")[0]).uploaded_by_hr_id, "REP-1", "the photo stays the rep's");
    assert.equal(writtenRow(writesTo(seen, "marketing_customer_pharmacies")[0]).validation_status, "system_validated", "and he can be requested");
    assert.equal(writesTo(seen, "marketing_customer_contacts").length, 0, "no second contact is added");
    const audit = writesTo(seen, "audit_logs").map(writtenRow).find((row) => JSON.stringify(row).includes("marketing_validation_completed_from_phoenix_crm"));
    assert.ok(audit, "the audit says Phoenix completed him, because the rows name an owner who pressed nothing");
    assert.equal(seen.filter((entry) => entry.kind === "write" && entry.table?.startsWith("phoenix_crm")).length, 0, "Phoenix CRM is only read");
    assert.deepEqual(await completeCustomersFromCrmProof(), [], "a second pass finds nobody waiting");
  });

  // His own half is settled whatever his pharmacy lacks, and the link keeps waiting on its own gap.
  const passOver = async (over: Record<string, Row[]>, check: (tables: Record<string, Row[]>, seen: Seen[]) => void) => {
    const world = standIn(over);
    await withPostgrestStandIn(world, async (seen) => {
      assert.deepEqual((await completeCustomersFromCrmProof()).map((row) => row.result), ["completed"]);
      check(world.tables, seen);
    });
  };
  await passOver({ marketing_pharmacies: [shop({ captured_latitude: null, captured_longitude: null, evidence_status: "missing", validation_status: "pending" })] }, (tables) => {
    assert.equal(tables.marketing_customers[0].evidence_status, "complete", "a pharmacy with no location never holds the doctor back");
    assert.equal(tables.marketing_customers[0].validation_status, "system_validated");
    assert.equal(tables.marketing_customer_pharmacies[0].validation_status, "pending", "but that pharmacy still cannot be requested");
  });
  await passOver({ marketing_pharmacies: [shop({ captured_latitude: 30.0444, captured_longitude: 31.2357 })] }, (tables) => {
    assert.equal(tables.marketing_customers[0].evidence_status, "complete");
    assert.equal(tables.marketing_customer_pharmacies[0].validation_status, "pending", "a pharmacy in another city is never released with nobody looking");
    assert.equal(tables.marketing_customer_pharmacies[0].validation_notes, MARKETING_PAST_LIMIT_NOTE, "and the link says why");
  });
  await passOver({ marketing_customer_pharmacies: [link({ validation_notes: `Held ${MARKETING_MANUAL_HOLD_MARKER} wrong code.` })] }, (tables) => {
    assert.equal(tables.marketing_customer_pharmacies[0].validation_status, "pending", "a link the owner holds stays his to release");
  });
  // The desk's verdict stands, name and date included: the photo is all that is added.
  const deskVerdict = { validated_at: "2026-09-01T09:00:00+00:00", validated_by_hr_id: "B-10", validation_notes: "Validated at the desk.", validation_status: "sfe_validated" };
  await passOver({ marketing_customers: [customer(deskVerdict)] }, (tables) => {
    const saved = tables.marketing_customers[0];
    assert.equal(saved.evidence_photo_name, "phoenix-crm-place-place-1.jpg", "the signboard photo reaches his requests");
    for (const [column, value] of Object.entries(deskVerdict)) assert.equal(saved[column], value, `${column} is the desk's and is kept`);
  });

  // ---- what stops one ------------------------------------------------------------------------------
  const stopped = async (label: string, reason: RegExp, over: Record<string, Row[]>, photo = true) => {
    await withPostgrestStandIn(standIn(over, photo), async (seen) => {
      const outcomes = await completeCustomersFromCrmProof();
      assert.equal(outcomes.length, 1, label);
      assert.notEqual(outcomes[0].result, "completed", label);
      assert.match(String(outcomes[0].reason), reason, label);
      assert.equal(dataWrites(seen).length, 0, `${label}: nothing is written`);
    });
  };
  const base = standIn().tables;
  await stopped("a doctor not validated", /no Phoenix CRM validation/, { phoenix_crm_customers: [{ ...base.phoenix_crm_customers[0], status: "pending" }] });
  await stopped("a doctor on another team's list", /no Phoenix CRM validation/, { phoenix_crm_customers: [{ ...base.phoenix_crm_customers[0], seat_id: "S-REP-2" }] });
  await stopped("an owner whose account is closed", /no active Phoenix account/, { app_auth_users: [{ ...base.app_auth_users[0], is_active: false }] });
  await stopped("an owner who left", /no active Phoenix account/, {
    employees: base.employees.map((row) => (row.hr_id === "DM-1" ? { ...row, employment_status: "resigned", last_working_date: "2026-01-01" } : row)),
  });
  await stopped("a photo that cannot be opened", /could not be opened/, {}, false);

  // The save itself refuses too: with no photo to copy its capture is empty, and an empty capture written
  // over a customer would wipe the location already on file.
  await withPostgrestStandIn(standIn({ phoenix_crm_customers: [{ ...base.phoenix_crm_customers[0], status: "pending" }] }), async (seen) => {
    const owner = createAccessContext({ hrId: "DM-1", loginId: "DM-1", role: "District Manager", source: "system" });
    const input = { customers: [{ customerType: "clinic", displayName: "عمرو دربيل محمد", existingCustomerId: "customer-1", pharmacies: [] }] } as unknown as MarketingValidationInput;
    await assert.rejects(createMarketingValidationRecord(input, owner, { customerProofOnly: { nearPharmacies: [] } }), /no Phoenix CRM validation/);
    assert.equal(dataWrites(seen).length, 0, "and nothing is written");
    await assert.rejects(createMarketingValidationRecord(input, owner), /At least one pharmacy is required/, "the form itself still needs a pharmacy");
  });

  // One refusal never stops the next customer, and a name list narrows the pass to that list.
  const pair = (): Record<string, Row[]> => ({
    marketing_customer_pharmacies: [link({ customer_id: "customer-a", id: "link-a" }), link()],
    marketing_customers: [customer({ created_at: "2026-12-01T10:00:00+00:00", customer_code: "MKT-HCP-20261201-0000000A", id: "customer-a", owner_hr_id: "GONE-1" }), customer()],
  });
  await withPostgrestStandIn(standIn(pair()), async () => {
    assert.deepEqual((await completeCustomersFromCrmProof()).map((row) => row.result), ["waiting", "completed"]);
  });
  await withPostgrestStandIn(standIn(pair()), async () => {
    assert.deepEqual((await completeCustomersFromCrmProof({ customerCodes: ["MKT-HCP-20261215-00000001"] })).map((row) => row.customerId), ["customer-1"]);
  });
  await withPostgrestStandIn(standIn(), async (seen) => {
    assert.deepEqual(await completeCustomersFromCrmProof({ timeBudgetMs: 0 }), [], "with no time left, everyone waits for the next hour");
    assert.equal(dataWrites(seen).length, 0);
  });

  // ---- where it runs --------------------------------------------------------------------------------
  const cron = readFileSync("app/api/cron/marketing-list-check/route.ts", "utf8");
  assert.ok(
    cron.indexOf('withDeadMansSwitch("phoenix-marketing-list-check"') < cron.indexOf("await completeWaitingCustomers()"),
    "the hourly pass completes customers after the list check, outside its heartbeat",
  );
  assert.match(cron, /completeCustomersFromCrmProof\(\{ timeBudgetMs: COMPLETION_BUDGET_MS \}\)[\s\S]*catch \(error\)[\s\S]*return null;/, "a fault in the completions never fails the list check");
  const parsed = parseOwnerOpsArgs(["finish-crm-proof", "--customers", "mkt-hcp-20261215-6030be51"]);
  assert.deepEqual(parsed, { ok: true, plan: { apply: false, customerCodes: ["MKT-HCP-20261215-6030BE51"], job: "finish-crm-proof" } }, "the owner's job is a dry run unless --apply");
  assert.equal(parseOwnerOpsArgs(["finish-crm-proof", "--customers", "عمرو دربيل"]).ok, false, "a name is never enough");
}
