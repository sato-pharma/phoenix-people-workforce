import { strict as assert } from "node:assert";

import { createAccessContext, type PhoenixRole } from "../src/lib/auth/permissions.ts";
import { loadDirectOrderPage } from "../src/lib/direct-orders/service.ts";
import { getEmployeeDirectory, getEmployeeDirectoryRows } from "../src/lib/employees/employee-directory.ts";
import { withPostgrestStandIn, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";

// 25 Dec 2026, "Fix direct order page". One order asked its reads one after another, 14 to 23 waits in a row, and took
// 3 to 8 seconds to open. Each read now starts when the one it really needs has answered. Pinned here: which wait each
// read belongs to, what the page then shows, that nothing of an order out of reach is read, and that a failed read
// fails the page once instead of ending the process.

const ORDER = "11111111-1111-4111-8111-111111111111";
const EARLIER = "22222222-2222-4222-8222-222222222222";
const SHOP = { lat: 31.2158, lon: 29.9555 };
const DAY = "2026-12-10T10:00:00+00:00";

const order = (over: Row = {}): Row => ({
  id: ORDER, requester_hr_id: "T-0002", requester_role: "District Manager", status: "pending_approval", line: "Pedia", product_code: "IV001", product_name: "Ivyronc", family_code: "IV",
  deal_type: "bonus", qty: 100, bonus: 30, sales_value: 5000, pharmacy_id: "venue-1", created_at: DAY, reversal_of_request_id: null, remaining_amount: null, paid_amount: null,
  collection_date: null, decided_at: null, sales_month: null, marketing_request_id: null, invoice_storage_path: "orders/invoice.jpg", invoice_content_type: "image/jpeg", invoice_uploaded_at: DAY, ...over,
});
const line = (over: Row = {}): Row => ({ id: "item-1", request_id: ORDER, line_no: 1, product_code: "IV001", product_name: "Ivyronc", family_code: "IV", deal_type: "bonus", qty: 100, bonus: 30, sales_value: 5000, ...over });
const claim = (over: Row = {}): Row => ({
  id: "claim-1", pharmacy_id: "venue-1", request_id: ORDER, status: "pending", validation_route: "field", requested_by_hr_id: "T-0002", requested_at: DAY, claimed_pharmacy_name: "Test shop",
  storage_path: "venue-1/claim-1.jpg", license_storage_path: "venue-1/licence.jpg", captured_at: DAY, captured_latitude: SHOP.lat, captured_longitude: SHOP.lon, requester_area_code: "AL1", evidence_check: { note: "for the desk" }, ...over,
});
const photo = (id: string, entity: string, type: string): Row => ({ id, entity_id: entity, entity_type: type, evidence_type: "location_photo", storage_path: `${type}/${id}.jpg`, storage_bucket: "marketing-evidence", created_at: DAY, uploaded_by_hr_id: "T-0002" });

const database = (over: Record<string, Row[]> = {}): StandIn => ({
  storage: (seen: Seen) => (seen.target.includes("/object/sign/") ? { body: { signedURL: `${seen.target.replace("/storage/v1", "")}?token=t` }, status: 200 } : null),
  tables: {
    direct_order_requests: [order(), order({ id: EARLIER, status: "approved", sales_value: 900, decided_at: DAY, collection_date: "2026-11-01", invoice_storage_path: null })],
    direct_order_approval_steps: [{ request_id: ORDER, step_order: 1, approver_kind: "role", approver_role: "SFE Manager", status: "pending", label: "SFE" }],
    direct_order_request_items: [line(), line({ id: "item-2", request_id: EARLIER })],
    direct_order_pharmacies: [{ id: "venue-1", phoenix_pharmacy_code: "DOP-000900", pharmacy_name: "Test shop", venue_type: "pharmacy", brick_id: "BR-1", area_code: "AL1", region_code: "AL", active: true, created_by_hr_id: "T-0002", verification_status: "pending_review", entry_source: "manual", record_latitude: SHOP.lat, record_longitude: SHOP.lon, record_location_source: "marketing" }],
    direct_order_pharmacy_distributor_codes: [{ pharmacy_id: "venue-1", distributor_code: "IS", customer_code: "4471", mapped_brick_id: "BR-1", mapped_area_code: "AL1" }],
    direct_order_pharmacy_validations: [claim(), claim({ id: "claim-2", request_id: null, requested_at: "2026-12-20T10:00:00+00:00", storage_path: "venue-1/claim-2.jpg" })],
    marketing_pharmacy_distributor_codes: [{ id: "mc-1", pharmacy_id: "mp-1", active: true, normalized_pharmacy_code: "4471", mapped_distributor_code: "IS", mapped_customer_code: "4471" }],
    marketing_pharmacies: [{ id: "mp-1", display_name: "Marketing shop", active: true, merged_into_pharmacy_id: null, captured_latitude: SHOP.lat, captured_longitude: SHOP.lon }],
    marketing_customer_pharmacies: [{ pharmacy_id: "mp-1", customer_id: "mcust-1", distributor_code_id: "mc-1", active: true }],
    marketing_customers: [{ id: "mcust-1", display_name: "Test doctor", active: true }],
    marketing_customer_contacts: [{ customer_id: "mcust-1", contact_name: "Test contact", active: true }],
    marketing_evidence_files: [photo("shop", "mp-1", "pharmacy"), photo("shop-2", "mp-1", "pharmacy"), photo("doctor", "mcust-1", "customer")],
    marketing_request_pharmacies: [{ request_id: "mr-1", pharmacy_id: "mp-1" }],
    marketing_requests: [{ id: "mr-1", request_code: "MR-0001", requester_hr_id: "T-0002", status: "pending", submitted_at: DAY, customer_id: "mcust-1", request_type_id: 1 }],
    employees: [{ hr_id: "T-0002", full_name: "Manager Two", is_active: true, employment_status: "Active", base_role: "District Manager" }],
    source_of_sales_products: [{ product_code: "IV001", product_name: "Ivyronc", line: "Pedia", public_price: 60, pharmacy_price: 50, active: true }],
    source_of_sales_import_rows: [{ id: 1, client_code: "4471", product_code: "IV001", product_name: "Ivyronc", qty: 7, bonus_qty: 0, value: 70, source_of_sales_import_batches: { distributor_code: "IS", period: "2026-08" } }],
    direct_order_receipt_books: [{ book_no: 1, first_serial: 1, last_serial: 50, printed_holder_hr_id: "T-0002", holder_hr_id: "T-0002", status: "issued" }],
    au_v_org_tree: [{ seat_id: "S1", seat_tier: "REP", line_code: "pedia", line_name: "Pedia", area_code: "AL1", is_other_pseudo_dm: false, occupant_hr_id: "T-0002", is_vacant: false }],
    direct_order_events: [{ request_id: ORDER, event_type: "return", message: "Fix the quantity", actor_hr_id: "T-0002", created_at: DAY }, { request_id: ORDER, event_type: "collection_recorded", actor_hr_id: "T-0002", created_at: DAY, metadata: { paidAmount: 100, previousPaidAmount: 0, paymentDate: "2026-12-09" } }],
    ...over,
  },
});
const as = (hrId: string, role: PhoenixRole) => createAccessContext({ hrId, loginId: hrId, role, source: "session" });
const boss = () => as("T-0001", "Super Admin");

/** Answers a wave only once the code has asked for everything it can: a read's wave is how many answers it had to wait for. */
async function waves<T>(run: () => Promise<T>): Promise<{ value: T; of: (what: string) => number[] }> {
  const inner = globalThis.fetch;
  const asked: Array<{ what: string; wave: number }> = [];
  let wave = 1, waiting: Array<() => void> = [], timer: ReturnType<typeof setTimeout> | undefined;
  const release = () => { const batch = waiting; waiting = []; wave += 1; for (const go of batch) go(); };
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => new Promise<Response>((resolve, reject) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    asked.push({ what: `${url.pathname.replace("/rest/v1/", "")}?${url.searchParams.get("select") ?? ""}`, wave });
    waiting.push(() => void inner(input, init).then(resolve, reject));
    clearTimeout(timer);
    timer = setTimeout(release, 25);
  })) as typeof fetch;
  try {
    const value = await run();
    return { of: (what) => asked.filter((entry) => entry.what.includes(what)).map((entry) => entry.wave).sort((a, b) => a - b), value };
  } finally {
    globalThis.fetch = inner;
  }
}

async function everyReadStartsWhenItCan(): Promise<void> {
  await withPostgrestStandIn(database(), async () => {
    // The staff list is held in memory for every page; here it is loaded first, as it is on the live site.
    await Promise.all([getEmployeeDirectory(), getEmployeeDirectoryRows({ includeInactive: true })]);
    const { of, value } = await waves(() => loadDirectOrderPage(boss(), ORDER));
    const { detail, receiptPanel, paymentNotice } = value;
    const opened = of("direct_order_requests?*")[0];
    const at = (what: string) => { const found = of(what); assert.ok(found.length > 0, `the fixture reaches ${what}`); return found.map((entry) => entry - opened); };

    assert.deepEqual(at("direct_order_approval_steps?"), [0], "RED the order and its steps are asked for together");
    for (const read of ["direct_order_request_items?*", "direct_order_pharmacies?*", "direct_order_pharmacy_distributor_codes?*", "direct_order_caps", "source_of_sales_products?pharmacy_price", "direct_order_pharmacy_validations?pharmacy_id,validation_route", "marketing_pharmacy_direct_order_venues", "direct_order_requests?id,requester_hr_id", "object/sign/direct-order-invoices/orders"]) {
      assert.equal(at(read)[0], read.startsWith("object") ? 2 : 1, `RED ${read} waits only for what it needs`);
    }
    assert.deepEqual(at("direct_order_pharmacy_validations?*"), [1, 1, 1], "RED the order's claim, the shop's claims and its photos are asked for together");
    assert.deepEqual(at("source_of_sales_import_rows?"), [2], "RED the shop's sales wait for its codes alone");
    assert.deepEqual(at("au_v_org_tree?"), [2], "RED the area's rep waits for the shop alone");
    assert.deepEqual(at("direct_order_receipt_books?"), [2], "RED the receipt is read beside the order, never after it");
    assert.deepEqual(at("direct_order_requests?id,product_code,product_name,sales_value"), [2], "RED what the shop owes waits for the order's lines alone");
    assert.deepEqual(at("object/sign/direct-order-evidence/venue-1/claim-1").slice(0, 1), [2], "RED the claim's own photo is signed as soon as the claim is known");
    assert.deepEqual(at("object/sign/pharmacy-licenses"), [2], "RED its licence beside its photo");
    assert.equal(at("marketing_pharmacies?id,active").length, 1, "the shop's own point is looked up once");
    const shops = at("marketing_customer_pharmacies?")[0];
    assert.equal(at("marketing_pharmacies?*")[0], shops, "RED the marketing shop, its customers' links and its photos are asked for together");
    assert.deepEqual(at("marketing_evidence_files?"), [shops, shops + 1], "RED the shop's photos first, the customers' beside the customers");
    assert.deepEqual([at("marketing_customers?*")[0], at("marketing_customer_contacts?")[0]], [shops + 1, shops + 1], "RED customers and contacts together");
    assert.deepEqual(at("object/sign/marketing-evidence"), [shops + 2, shops + 2, shops + 2], "RED every photo is signed at once, not one after another");
    assert.ok(shops <= 4, `RED the marketing shops are known by the fourth answer after the order, not ${shops}`);
    assert.deepEqual(at("marketing_request_pharmacies?"), [3], "RED the same-pharmacy flag uses the shops already found");
    assert.equal(at("marketing_pharmacy_direct_order_venues?").length, 1, "RED the marketing shops are searched once for the whole page");

    assert.equal(detail?.requesterName, "Manager Two");
    assert.equal(detail?.medicalRep?.repName, "Manager Two");
    assert.deepEqual(detail?.pharmacy?.distributorCodes.map((pair) => pair.customerCode), ["4471"], "the shop keeps its codes");
    assert.equal(detail?.pharmacyEvidence?.id, "claim-1", "RED the order's own claim wins over a newer one on the same shop");
    assert.equal(detail?.pharmacyEvidence?.requestedByName, "Manager Two");
    assert.match(detail?.pharmacyEvidence?.licenseUrl ?? "", /pharmacy-licenses\/venue-1\/licence\.jpg/);
    const cards = detail?.venueValidationPhotos ?? [];
    assert.ok(cards.length >= 5, "every photo of the shop, its doctor and its claims is a card");
    assert.deepEqual(cards.map((card) => card.photoUrl?.match(/sign\/(.*)\?/)?.[1]), [
      "marketing-evidence/pharmacy/shop.jpg", "marketing-evidence/pharmacy/shop-2.jpg", "marketing-evidence/customer/doctor.jpg",
      "direct-order-evidence/venue-1/claim-2.jpg", "direct-order-evidence/venue-1/claim-1.jpg", undefined,
    ].slice(0, cards.length), "RED each card carries its own photo");
    assert.equal(detail?.samePharmacyMarketingRequests?.uses.length, 1, "the same-pharmacy flag is raised");
    assert.equal(detail?.pharmacyHistory.length, 1, "the earlier order, never the one being decided");
    assert.equal(detail?.orderInvoice?.requesterSlots?.limit, 5, "the requester's slots are counted for a new shop");
    assert.ok(receiptPanel, "the receipt is read");
    assert.ok(paymentNotice && !paymentNotice.unavailable && paymentNotice.lines[0].requestId === EARLIER, "RED the pharmacy's earlier debt is said while the order is pending");
  });
}

async function onlyWhatTheOrderAndTheViewerCallFor(): Promise<void> {
  await withPostgrestStandIn(database({ direct_order_requests: [order({ status: "returned" })] }), async (seen) => {
    const { detail, paymentNotice } = await loadDirectOrderPage(as("T-0002", "District Manager"), ORDER);
    assert.deepEqual([detail?.returnComment?.message, detail?.returnComment?.byName, detail?.collectionHistory], ["Fix the quantity", "Manager Two", []], "a returned order says why, and holds no payments");
    assert.equal(detail?.pharmacyEvidence?.evidenceCheck, null, "RED the desk's note never reaches the requester");
    assert.equal(paymentNotice, null);
    assert.ok(!seen.some((entry) => entry.table === "direct_order_pharmacy_validations" && String(entry.params.get("select")).startsWith("pharmacy_id,")), "RED the never-photographed line is not even read for the requester");
  });
  await withPostgrestStandIn(database({ direct_order_requests: [order({ status: "approved", paid_amount: 100 })] }), async (seen) => {
    const { detail, paymentNotice } = await loadDirectOrderPage(boss(), ORDER);
    assert.deepEqual([detail?.returnComment, detail?.collectionHistory?.map((entry) => [entry.amount, entry.byName])], [null, [[100, "Manager Two"]]], "an approved order lists its payments by name");
    assert.equal(paymentNotice, null, "RED a decided order carries no debt notice");
    assert.ok(!seen.some((entry) => String(entry.params.get("select")).startsWith("id,product_code,product_name,sales_value,remaining")), "and the debt is not read");
  });
  await withPostgrestStandIn(database(), async (seen) => {
    assert.deepEqual(await loadDirectOrderPage(as("T-0009", "District Manager"), ORDER), { detail: null, paymentNotice: null, receiptPanel: null }, "RED out of reach is no such order");
    const ofTheOrder = seen.map((entry) => entry.table).filter((table) => table?.startsWith("direct_order") || table?.startsWith("marketing"));
    assert.deepEqual(ofTheOrder.sort(), ["direct_order_approval_steps", "direct_order_requests"], "RED nothing past the reach check is read for somebody else's order");
  });
}

async function aFailedReadFailsThePageOnce(): Promise<void> {
  const loose: unknown[] = [];
  const hear = (reason: unknown) => loose.push(reason);
  process.on("unhandledRejection", hear);
  try {
    for (const table of ["direct_order_request_items", "direct_order_pharmacies"]) {
      const standIn = { ...database(), failReads: { [table]: { body: { code: "XX000", message: `${table} is down` }, status: 400 } } };
      await withPostgrestStandIn(standIn, async () => {
        await assert.rejects(loadDirectOrderPage(boss(), ORDER), (error: { message?: string }) => /is down/.test(String(error.message)), `RED ${table}: an order missing a part is never shown as whole`);
      });
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.deepEqual(loose, [], "RED a failed read left on its own would end the server's process");
  } finally {
    process.off("unhandledRejection", hear);
  }
}

export async function runDirectOrderPageReadsTogetherTests(): Promise<void> {
  await everyReadStartsWhenItCan();
  await onlyWhatTheOrderAndTheViewerCallFor();
  await aFailedReadFailsThePageOnce();
}
