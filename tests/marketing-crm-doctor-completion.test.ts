import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";

import { parseOwnerOpsArgs } from "../scripts/lib/owner-ops-args.ts";
import { completeCustomersFromCrmProof, planCrmCompletions } from "../src/lib/marketing-requests/crm-doctor-completion.ts";
import { MARKETING_MANUAL_HOLD_MARKER } from "../src/lib/marketing-requests/types.ts";
import { registryModuleRow, withPostgrestStandIn, writesTo, writtenRow, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";

/**
 * A customer waiting on "Not Usable Yet" completes by himself once his doctor is validated in Phoenix CRM
 * and his pharmacy is complete (owner, 2026-12-15: "since they have a validation photo approved in phoenix
 * crm then in customer validation in marketing request he is already validated", and "Finish both + automatic").
 */

const customer = (over: Row = {}): Row => ({
  id: "customer-1", customer_code: "MKT-HCP-20261215-00000001", display_name: "عمرو درويش محمد", customer_type: "clinic", active: true, area_id: 5, line_id: 1,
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
      phoenix_crm_customers: [{ id: "doctor-1", seat_id: "S-REP-1", name: "عمرو درويش محمد", customer_type: "Clinic", list_type: "PM", status: "active", is_test: false }],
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
  assert.deepEqual(ready({ pharmacies: [shop({ evidence_status: "pending" })] }), [], "a pharmacy without its own proof is never enough");
  assert.deepEqual(ready({ pharmacies: [shop({ active: false })] }), [], "nor a pharmacy switched off");
  assert.deepEqual(ready({ links: [link({ validation_notes: `Held ${MARKETING_MANUAL_HOLD_MARKER} wrong code.` })] }), [], "a link the owner holds is his to release");
  assert.deepEqual(ready({ links: [link({ validation_status: "rejected" })] }), [], "a rejected link is not reopened");
  assert.deepEqual(ready({ links: [link({ active: false })] }), [], "a removed link is not put back");
  assert.deepEqual(ready({ links: [link({ distributor_code_id: null })] }), [], "a pharmacy with no distributor code never reaches Marketing");
  assert.deepEqual(ready({ customers: [customer({ validation_status: "sfe_validated" })] }), [], "a customer the desk validated is not waiting");
  assert.deepEqual(ready({ customers: [customer({ validated_by_hr_id: "B-10" })] }), [], "nor one a person answered");
  assert.deepEqual(ready({ customers: [customer({ phoenix_crm_customer_id: null })] }), [], "nor one with no Phoenix CRM doctor");
  const copy = customer({ id: "customer-0", evidence_status: "complete", validation_status: "system_validated" });
  assert.deepEqual(ready({ customers: [customer(), copy] }), [], "a doctor the owner already holds complete is never validated a second time");
  assert.deepEqual(ready({ customers: [customer(), { ...copy, owner_hr_id: "DM-2" }] }), ["customer-1"], "another owner's customer is no copy of his");
  assert.deepEqual(
    ready({ customers: [customer({ id: "later", created_at: "2026-12-15T10:00:00+00:00" }), customer()], links: [link({ customer_id: "later" }), link()] }),
    ["customer-1"],
    "of two waiting copies only the first completes",
  );
  const two = planCrmCompletions({
    customers: [customer()],
    links: [link(), link({ distributor_code_id: "code-9", pharmacy_id: "pharmacy-2" })],
    pharmacies: [shop(), shop({ id: "pharmacy-2", evidence_status: "missing" })],
  });
  assert.deepEqual(two[0].pharmacies.map((row) => row.id), ["pharmacy-1"], "one complete pharmacy is enough, and the short one is never sent");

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
  await stopped("a pharmacy in another city", /4 km/, { marketing_pharmacies: [shop({ captured_latitude: 30.0444, captured_longitude: 31.2357 })] });
  await stopped("an owner whose account is closed", /no active Phoenix account/, { app_auth_users: [{ ...base.app_auth_users[0], is_active: false }] });
  await stopped("an owner who left", /no active Phoenix account/, {
    employees: base.employees.map((row) => (row.hr_id === "DM-1" ? { ...row, employment_status: "resigned", last_working_date: "2026-01-01" } : row)),
  });
  await stopped("a photo that cannot be opened", /could not be opened/, {}, false);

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
  assert.equal(parseOwnerOpsArgs(["finish-crm-proof", "--customers", "عمرو درويش"]).ok, false, "a name is never enough");
}
