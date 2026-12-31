import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  approvalPotentialEmptyText,
  approvalPotentialOverseer,
  approvalPotentialVisible,
  approvalPotentialWhy,
  linkTouchesProbe,
  orderApprovalCustomers,
  shopProbe,
  shopsOnProbe,
} from "../src/lib/phoenix-crm/approval-potential-rules.ts";
import { pairKey, salesPair, type PotentialSalesCustomer, type SalesPair } from "../src/lib/phoenix-crm/potential-sales-rules.ts";

// The customer potential on the approval windows (owner, 18 Dec 2026): "In marketing requests and direct orders, the
// customer potential must appear in the approvers window … the full customer potential for this customer, his
// pharmacies, his achievement in every pharmacy." His picks: a direct order shows every customer who linked its
// pharmacy; the months are Potential vs sales' own.

function pair(distributor: string, code: string, brick: string | null = null): SalesPair {
  return salesPair(distributor, code, brick) as SalesPair;
}

function theProbe() {
  const probe = shopProbe({
    codes: [
      { distributorCode: "PS", customerCode: " 0012345 " },
      { distributorCode: "QM", customerCode: "777" },
      { distributorCode: "EP-PHS", customerCode: "55" },
      { distributorCode: "EP-PHS", customerCode: "56", brickId: "BR-9" },
      { distributorCode: "DIRECTREQ", customerCode: null },
    ],
    venueIds: ["V-1", null, "V-2"],
    marketingPharmacyIds: ["MP-1"],
  });
  assert.ok(probe.pairKeys.has(pairKey(pair("PS", "12345"))), "a code is read the closing's way: spaces and leading zeros dropped");
  assert.ok(![...probe.pairKeys].some((key) => key.startsWith("QM|")), "El Qema never counts");
  assert.ok(!probe.pairKeys.has(pairKey({ distributorCode: "EP-PHS", codeKey: "55", brickId: null })), "a code that is not proof of a shop alone needs its brick");
  assert.ok(probe.pairKeys.has(pairKey(pair("EP-PHS", "56", "BR-9"))));
  assert.equal(probe.pairKeys.size, 2, "an empty Sato code adds nothing");
  assert.deepEqual([...probe.venueIds], ["V-1", "V-2"]);

  assert.ok(linkTouchesProbe({ sourceKind: "manual", sourceId: null, directOrderPharmacyId: "V-2" }, probe), "a link to the order's venue");
  assert.ok(linkTouchesProbe({ sourceKind: "direct_order", sourceId: "V-1", directOrderPharmacyId: null }, probe), "a link chosen from the direct-order desk");
  assert.ok(linkTouchesProbe({ sourceKind: "marketing_pharmacy", sourceId: "MP-1", directOrderPharmacyId: null }, probe), "a link to the request's marketing pharmacy");
  assert.ok(!linkTouchesProbe({ sourceKind: "crm_pharmacy", sourceId: "MP-1", directOrderPharmacyId: null }, probe), "an id of another kind is not the same pharmacy");

  const shops = new Map([
    ["shop-code", { pairs: [pair("PS-T", "9"), pair("PS", "12345")] }],
    ["shop-venue", { pairs: [] }],
    ["shop-other", { pairs: [pair("IS", "12345")] }],
  ]);
  const rows = new Map([
    ["shop-venue", [{ sourceKind: "manual", sourceId: null, directOrderPharmacyId: "V-1" }]],
    ["shop-other", [{ sourceKind: "crm_pharmacy", sourceId: "C-1", directOrderPharmacyId: null }]],
  ]);
  assert.deepEqual([...shopsOnProbe(shops, rows, probe)].sort(), ["shop-code", "shop-venue"], "by a shared code or by the venue — the same number under another distributor is another shop");
}

function customer(customerId: string, name: string, newestValue: number): PotentialSalesCustomer {
  return { customerId, customerName: name, seatId: "S", lineName: "CNS", areaName: "A", repName: null, teamId: "", brickId: null, brickName: null, months: [], products: [], contribution: {}, pharmacies: [], newestValue };
}

function theWords() {
  assert.match(approvalPotentialEmptyText({ kind: "direct_order", reason: "no_linked_customer" }), /No Phoenix CRM customer with a saved potential has linked this pharmacy yet/);
  assert.match(approvalPotentialEmptyText({ kind: "marketing", reason: "no_potential", customerName: "Dr Sample" }), /No customer potential has been saved for Dr Sample yet/);
  assert.match(approvalPotentialEmptyText({ kind: "marketing", reason: "not_on_crm_list", customerName: null }), /^This customer is not linked to a customer on a rep's Phoenix CRM list/);
  for (const text of [
    approvalPotentialEmptyText({ kind: "direct_order", reason: "no_linked_customer" }),
    approvalPotentialEmptyText({ kind: "marketing", reason: "no_potential", customerName: "X" }),
  ]) {
    assert.ok(!/\b0\b|zero/i.test(text), "nobody shown is said in words, never as a zero");
    assert.ok(!/…|\.\.\./.test(text), "never cut with an ellipsis");
  }
  assert.equal(approvalPotentialWhy(["linked_pharmacy", "campaign_customer"]), "The customer of the campaign this order came from · Linked this order's pharmacy");

  const ordered = orderApprovalCustomers([
    { customer: customer("b", "Beta", 900), onRequest: [], reasons: ["linked_pharmacy"], why: "" },
    { customer: customer("c", "Gamma", 10), onRequest: [], reasons: ["campaign_customer"], why: "" },
    { customer: customer("a", "Alpha", 900), onRequest: [], reasons: ["linked_pharmacy"], why: "" },
    { customer: customer("d", "Delta", 5000), onRequest: [], reasons: ["linked_pharmacy"], why: "" },
  ]);
  assert.deepEqual(ordered.map((entry) => entry.customer.customerId), ["c", "d", "a", "b"], "the campaign's own customer first, then by value, then by name");
}

function theReader() {
  // Golden Rule #1: the rep never feels checked, and an order's pharmacy can carry another rep's customers.
  assert.equal(approvalPotentialVisible("b-10", "B-10"), false, "never the person who raised the request");
  assert.equal(approvalPotentialVisible("AA", "CN-0013"), true);
  assert.equal(approvalPotentialVisible(null, "CN-0013"), false, "a viewer with no employee behind him reads nothing");

  // The Super Admin and the CEO read it on the request's own page at any stage (owner, 18 Dec 2026) — and only they.
  assert.equal(approvalPotentialOverseer({ role: "Super Admin" }), true);
  assert.equal(approvalPotentialOverseer({ role: "CEO" }), true);
  for (const role of ["Finance Manager", "National Sales Manager", "District Manager", "Medical Rep", "SFE Manager", "Group Product Manager", "", null]) {
    assert.equal(approvalPotentialOverseer({ role }), false, `${role} reads it only while a rung of theirs is current`);
  }
  assert.equal(approvalPotentialOverseer({ role: "CEO", seatView: { role: "CEO" } }), false, "a View as Seat is never an overseer");
}

function theWiring() {
  const server = readFileSync("src/lib/approvals-hub/customer-potential.ts", "utf8");
  const admitted = server.slice(server.indexOf("async function admittedMarketingRequest"), server.indexOf("export async function loadMarketingApprovalPotential"));
  const marketing = server.slice(server.indexOf("export async function loadMarketingApprovalPotential"));
  assert.match(marketing, /^[^{]*\{\n  const data = await admittedMarketingRequest\(requestId, access\);/, "a marketing read is admitted before anything else is read");
  assert.match(admitted, /approvalPotentialOverseer\(access\)\s*\? await resolveMarketingRequestUuid\(db, requestId\)\s*: \(await getMarketingRequestDecisionSummary\(requestId, "approve", access\)\)\.requestId;/, "the Super Admin and the CEO, else the approver detail's own guard: the approver who holds the request");
  assert.match(admitted, /if \(!approvalPotentialVisible\(access\.hrId, textOrNull\(\(data as Row\)\.requester_hr_id\)\)\) \{\n    throw forbiddenError/, "and never a request the viewer raised, overseer or not");
  assert.match(marketing, /keep: \(entry\) => entry\.asked,/, "a marketing request shows its own customer only");
  const order = server.slice(server.indexOf("export async function loadDirectOrderApprovalPotential"));
  assert.match(order, /^[\s\S]{0,400}await getDirectOrderRequest\(access, requestId\)/, "a direct-order read authorizes through the order's scope first");
  assert.match(order, /approvalPotentialVisible\(access\.hrId, request\.requesterHrId\)/, "and refuses the requester");
  assert.match(order, /keep: \(entry\) => entry\.asked \|\| entry\.onProbe,/, "every customer on the order's pharmacy, and the campaign's customer");

  // One engine: the page and the approval read both build through figuresOf.
  const engine = readFileSync("src/lib/phoenix-crm/server/potential-sales.ts", "utf8");
  assert.equal((engine.match(/buildPotentialSales(?:Paced)?\(\{/g) ?? []).length, 1, "the engine, at once or paced, is called in ONE place");
  assert.equal((engine.match(/await figuresOf\(\{/g) ?? []).length, 2, "the page and the approval windows share it");

  for (const file of [
    "src/components/marketing-requests/marketing-request-approver-detail.tsx",
    "src/components/employee-portal/marketing-request-decision-confirmation.tsx",
  ]) {
    assert.match(readFileSync(file, "utf8"), /<CustomerPotentialApprovalPanel[^>]*\/api\/marketing-requests\/\$\{encodeURIComponent\([^)]+\)\}\/customer-potential/, `${file} shows the panel`);
  }
  const caseFile = readFileSync("src/components/marketing-requests/marketing-request-case-file.tsx", "utf8");
  assert.match(caseFile, /\{showCustomerPotential \? \(\s*<CustomerPotentialApprovalPanel[\s\S]{0,80}\/api\/marketing-requests\/\$\{encodeURIComponent\(header\.requestId\)\}\/customer-potential/, "the Case File shows the panel when asked");
  assert.match(readFileSync("app/marketing-requests/[requestId]/page.tsx", "utf8"), /showCustomerPotential=\{approvalPotentialOverseer\(access\)\}/, "and the page asks for it for the Super Admin and the CEO only");
  assert.match(readFileSync("src/components/approvals-hub/direct-order-request-detail.tsx", "utf8"), /<CustomerPotentialApprovalPanel endpoint=\{`\/api\/direct-orders\/\$\{encodeURIComponent\(request\.id\)\}\/customer-potential`\} \/>/);

  const registry = readFileSync("src/lib/security/access-registry.ts", "utf8");
  assert.match(registry, /pattern: "\/api\/direct-orders\/:id\/customer-potential", permission: \{ resource: "direct_orders", action: "read" \}/);
  assert.match(registry, /methods: \["GET"\], pattern: "\/api\/marketing-requests\/:id\/customer-potential"/);
  const panel = readFileSync("src/components/approvals-hub/customer-potential-approval-panel.tsx", "utf8");
  assert.match(panel, /readMarketingPanel\(endpoint\)/, "the heavy read goes through the approval panels' queue");
  assert.match(panel, /response\.status === 403\) setLoad\(\{ state: "hidden" \}\)/, "the requester sees nothing at all");
}

export function runPhoenixCrmApprovalPotentialTests() {
  theProbe();
  theWords();
  theReader();
  theWiring();
}
