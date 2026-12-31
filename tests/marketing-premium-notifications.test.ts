import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { buildMarketingEmailContext } from "@/lib/marketing-requests/service";
import type { MarketingRequest, MarketingRequestProduct } from "@/lib/marketing-requests/types";
import { HTML_BLOCK_TOKENS, TOKEN_REGISTRY } from "@/lib/email-templates/token-registry";

function source(relPath: string): string {
  return readFileSync(relPath, "utf8");
}

function fakeRequest(): MarketingRequest {
  return {
    estimatedCost: 3000,
    expectedRoiValue: 10000,
    payDate: "2026-07-01",
    requestCode: "MKT-REQ-TEST",
    requiredRoiValue: 30000,
    roiDurationMonths: 1,
  } as unknown as MarketingRequest;
}

function fakeProduct(name: string, quantity: number, value: number): MarketingRequestProduct {
  return {
    expectedValue: value,
    forecastQuantity: quantity,
    productNameSnapshot: name,
  } as unknown as MarketingRequestProduct;
}

/**
 * The marketing email is now FULLY EDITABLE in /admin/email-templates: the premium layout lives in
 * the marketing_request template body using tokens, and the code only supplies the VALUES via the
 * `templateContext` passthrough. `productsTable` + `returnCallout` are pre-rendered HTML blocks (the
 * only parts that can't be hand-typed) — table-based + HTML-escaped, since the email sanitizer drops
 * `div`/`border-radius`/`margin`.
 */
export async function runMarketingPremiumNotificationTests() {
  const ctx = buildMarketingEmailContext({
    currentStepName: "Marketing Review",
    customerName: "El Ezaby — Nasr City",
    noteHeading: "Returned",
    products: [fakeProduct("Pediacare Drops 15ml", 120, 1800), fakeProduct("Pedia Syrup 100ml", 60, 900)],
    request: fakeRequest(),
    returnedByName: "Abdelhady Merna Abdelhady",
    returnNote: "Reduce the quantity and attach the pharmacy display photo.",
  });

  // ── Scalar token values (filled per request, arranged/labelled in the admin template) ──
  assert.equal(ctx.estimatedCost, "EGP 3,000");
  assert.equal(ctx.requiredRoi, "EGP 30,000");
  assert.equal(ctx.payDate, "2026-07-01");
  assert.equal(ctx.customerName, "El Ezaby — Nasr City");
  assert.equal(ctx.currentStep, "Marketing Review");
  assert.equal(ctx.requestCode, "MKT-REQ-TEST");
  assert.match(String(ctx.roiWindow), /.+/);

  // ── productsTable raw-HTML block: table-based, no div, with text projection ──
  assert.match(String(ctx.productsTable), /Pediacare Drops 15ml/);
  assert.match(String(ctx.productsTable), /EGP 1,800/);
  assert.match(String(ctx.productsTable), /<table/i);
  assert.doesNotMatch(String(ctx.productsTable), /<div/i);
  assert.match(String(ctx.productsTableText), /Pediacare Drops 15ml/);

  // ── returnCallout raw-HTML block: leads with heading + decider, reason HTML-escaped ──
  assert.match(String(ctx.returnCallout), /Returned by Abdelhady Merna Abdelhady · reason/);
  assert.match(String(ctx.returnCallout), /Reduce the quantity/);
  assert.doesNotMatch(String(ctx.returnCallout), /<div/i);
  assert.match(String(ctx.returnCalloutText), /reason: Reduce the quantity/);

  // Empty blocks when there's nothing to show (so the template renders cleanly).
  const empty = buildMarketingEmailContext({ products: [], request: fakeRequest() });
  assert.equal(empty.productsTable, "");
  assert.equal(empty.returnCallout, "");
  assert.equal(empty.customerName, "—");

  // XSS — the return note is HTML-escaped before going into the raw block.
  const injected = buildMarketingEmailContext({
    products: [],
    request: fakeRequest(),
    returnNote: "<script>alert(1)</script>",
  });
  assert.doesNotMatch(String(injected.returnCallout), /<script>/i);
  assert.match(String(injected.returnCallout), /&lt;script&gt;/);

  // ── Engine: tokens registered + the two raw-HTML blocks ──
  // Token registration now derives from TOKEN_REGISTRY (2026-07-23 consolidation), so this
  // checks the real registry/export rather than scanning service.ts's source for a literal
  // string or render-core.ts for a hand-listed array that no longer exists.
  const registryTokens = new Set(TOKEN_REGISTRY.map((t) => t.token));
  assert.ok(registryTokens.has("productsTable"), "productsTable must be a registered placeholder");
  assert.ok(registryTokens.has("estimatedCost"), "estimatedCost must be a registered placeholder");
  const htmlBlockTokenSet = new Set<string>(HTML_BLOCK_TOKENS);
  for (const token of ["planTable", "productsTable", "returnCallout", "scoreTable"]) {
    assert.ok(htmlBlockTokenSet.has(token), `${token} must be a raw-HTML block token`);
  }
  const templates = source("src/lib/email-templates/service.ts");
  assert.match(templates, /\{\{productsTable\}\}/, "marketing_request body must render {{productsTable}}");
  assert.match(templates, /\{\{estimatedCost\}\}/, "marketing_request body must render {{estimatedCost}}");

  // ── Passthrough wiring: the workflow email fills the template via templateContext ──
  // request_submitted stopped sending a templated email in the email-reduction project
  // (2026-08-13) -- the submitter no longer gets a confirmation of their own submission, so
  // there is no submittedContext left to wire up. Only the workflow email (assigned/approved/
  // rejected/returned) still needs it.
  const service = source("src/lib/marketing-requests/service.ts");
  const wiring = service.match(/templateContext: (emailContext|submittedContext)/g) ?? [];
  assert.equal(wiring.length, 1, "the workflow email must pass templateContext");
  assert.doesNotMatch(
    service,
    /submittedContext/,
    "request_submitted no longer builds or passes an email template context",
  );
  assert.match(service, /returnNote: comment/, "the decision flow must forward the return reason");
  const email = source("src/lib/notifications/email.ts");
  assert.match(
    email,
    /\.\.\.\(input\.templateContext \?\? \{\}\)/,
    "email.ts must merge the caller templateContext into the render context",
  );

  // ── Review view + returned-for-edit banner still in place ──
  assert.match(service, /export type MarketingDecisionProductLine/, "decision summary must expose product lines");
  const decisionView = source("src/components/employee-portal/marketing-request-decision-confirmation.tsx");
  assert.match(decisionView, /summary\.products\.map/, "the review view must render the products");
  const drafts = source("src/components/employee-portal/marketing-request-drafts.tsx");
  assert.match(drafts, /resubmitReturnReason/, "returned-for-edit banner must surface the return reason");
}
