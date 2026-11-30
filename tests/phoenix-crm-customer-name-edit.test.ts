import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { canEditCustomerNames, customerNameOf, editCustomerName } from "../src/lib/phoenix-crm/server/customer-name-edit.ts";
import { canDecideValidationReviews } from "../src/lib/phoenix-crm/server/access.ts";
import { stripComments } from "./support/comment-strip.ts";

/**
 * Phoenix CRM — Edit name on Place checks, the Super Admin's alone (owner, 30 Nov 2026: "make an option in check
 * places to edit the dr names").
 *
 * What must hold:
 *   * `canEditCustomerNames` is exactly whoever decides on Place checks — the Super Admin on `update` — never the
 *     SFE Manager, a district manager or a test account;
 *   * anybody else is refused BEFORE the database is read, and so is a request with no customer;
 *   * a PM doctor's name keeps the rep's own rule (last name required, no title, no place word); an AM account or a
 *     pharmacy keeps one free name of three letters or more;
 *   * the route asks its one permission (`approve`) and hands the body to the service; the access registry declares it;
 *   * the screen draws Edit name only inside `PlaceCheckNameEditProvider` (default false), the Super Admin's page
 *     hands it the server's answer, and every list that carries a customer's name draws it — never on a district
 *     manager's team board.
 *
 * The refusals below throw before the database is called, so no database is needed to drive them.
 */

const ROOT = new URL("../", import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, ROOT), "utf8");
const code = (path: string): string => stripComments(read(path));

const CUSTOMER = "5b0b8f8e-3f1c-4c55-9f0e-2a7d6c1b9e41";
const GOOD_NAME = { first: "احمد", middle: "محمد", last: "علي" };

const viewer = (overrides: Record<string, unknown>) =>
  ({ hrId: "B-1", isSuperAdmin: false, isSfeManager: false, isTestPersona: false, canApprove: false, canUpdate: false, ...overrides }) as never;

const SUPER_ADMIN = viewer({ hrId: "B-10", isSuperAdmin: true, canApprove: true, canUpdate: true });
const SFE_MANAGER = viewer({ hrId: "B-500", isSfeManager: true, canApprove: true, canUpdate: false });
const DISTRICT_MANAGER = viewer({ hrId: "B-77", canApprove: true, canUpdate: false });

async function refusal(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return "NOT REFUSED";
}

function thrown(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return "NOT REFUSED";
}

export async function runPhoenixCrmCustomerNameEditTests(): Promise<void> {
  // ── 1 · WHO MAY EDIT ──────────────────────────────────────────────────────────────────────────
  assert.equal(canEditCustomerNames(SUPER_ADMIN), true, "the Super Admin edits a customer's name");
  assert.equal(canEditCustomerNames(SFE_MANAGER), false, "🔴 the SFE Manager does not — he decides nothing on Place checks");
  assert.equal(canEditCustomerNames(DISTRICT_MANAGER), false, "never a district manager");
  assert.equal(canEditCustomerNames(viewer({ isSuperAdmin: true, canApprove: true, canUpdate: true, isTestPersona: true })), false, "never a test account");
  assert.equal(canEditCustomerNames(viewer({ isSuperAdmin: true, canApprove: true, canUpdate: false })), false, "never without update");
  for (const who of [SUPER_ADMIN, SFE_MANAGER, DISTRICT_MANAGER]) {
    assert.equal(canEditCustomerNames(who), canDecideValidationReviews(who), "the same people as the Place checks decider");
  }

  // ── 2 · REFUSED BEFORE THE DATABASE ───────────────────────────────────────────────────────────
  assert.equal(
    await refusal(() => editCustomerName(SFE_MANAGER, { customerId: CUSTOMER, nameParts: GOOD_NAME })),
    "Only the Super Admin edits a customer's name.",
    "🔴 the SFE Manager is refused before anything is read",
  );
  assert.equal(
    await refusal(() => editCustomerName(DISTRICT_MANAGER, { customerId: CUSTOMER, name: "Some Pharmacy" })),
    "Only the Super Admin edits a customer's name.",
    "🔴 a district manager is refused before anything is read",
  );
  assert.equal(await refusal(() => editCustomerName(SUPER_ADMIN, { nameParts: GOOD_NAME })), "Choose the customer to rename.", "a request names its customer");
  assert.equal(await refusal(() => editCustomerName(SUPER_ADMIN, { customerId: "not-a-uuid", nameParts: GOOD_NAME })), "Choose the customer to rename.");

  // ── 3 · THE NAME RULES ────────────────────────────────────────────────────────────────────────
  assert.equal(customerNameOf("PM", { nameParts: GOOD_NAME }), "احمد محمد علي", "a PM doctor's three boxes make one name");
  assert.equal(customerNameOf("pm", { nameParts: { first: "احمد", middle: "", last: "علي" } }), "احمد علي", "the middle box is optional");
  assert.equal(thrown(() => customerNameOf("PM", { nameParts: { first: "احمد", middle: "", last: "" } })), "Write the last name.", "the last name is required, as for a rep");
  assert.equal(
    thrown(() => customerNameOf("PM", { nameParts: { first: "مستشفي", middle: "محمد", last: "علي" } })),
    "First name names a place, not a person. Write the person's own name.",
    "a place word is not a doctor's name",
  );
  assert.equal(customerNameOf("AM", { name: "  El Salam   Hospital " }), "El Salam Hospital", "an AM account keeps one free name, its spaces folded");
  assert.equal(thrown(() => customerNameOf("AM", { name: "ab" })), "Write the customer's full name.", "an AM name of under three letters is refused");

  // ── 4 · THE ROUTE AND THE REGISTRY ────────────────────────────────────────────────────────────
  const route = code("app/api/phoenix-crm/customer-name/route.ts");
  assert.match(route, /assertSameOriginMutation\(request\)/, "the route refuses a cross-site post");
  assert.match(route, /assertPermission\(access, "phoenix_crm", "approve"\)/, "gate one is approve, the held names' own");
  assert.equal((route.match(/assertPermission\(/g) ?? []).length, 1, "one permission per route");
  assert.match(route, /editCustomerName\(viewer, await request\.json\(\)\)/, "gate two is the service");
  assert.match(
    read("src/lib/security/access-registry.ts"),
    /pattern: "\/api\/phoenix-crm\/customer-name", permission: \{ resource: "phoenix_crm", action: "approve" \}/,
    "the access registry declares the route",
  );
  const service = code("src/lib/phoenix-crm/server/customer-name-edit.ts");
  assert.match(service, /callPhoenixCrm<Row>\("phoenix_crm_rename_customer"/, "the rename is the list's own, so the history records it");
  assert.match(service, /speciality: typeof customer\.speciality === "string" \? customer\.speciality : null/, "the speciality is sent back as it is, so only the name moves");

  // ── 5 · THE SCREEN ────────────────────────────────────────────────────────────────────────────
  const control = code("src/components/phoenix-crm/place-check-name-edit.tsx");
  assert.match(control, /const NameEditContext = createContext\(false\)/, "🔴 outside the provider nobody sees Edit name");
  assert.match(control, /if \(!canEdit \|\| !customerId\) return null;/, "nothing is drawn without the provider's yes and a customer");
  assert.match(control, /<DoctorNameFields/, "a PM doctor gets the rep's own three boxes");
  const page = code("app/(admin)/admin/field-crm/validation-reviews/page.tsx");
  assert.match(page, /<PlaceCheckNameEditProvider canEdit=\{canEditCustomerNames\(viewer\)\}>/, "the Super Admin's page hands the server's answer");
  assert.doesNotMatch(code("app/employee-portals/place-checks/page.tsx"), /PlaceCheckNameEditProvider/, "a district manager's team board draws no Edit name");
  for (const file of [
    "src/components/phoenix-crm/validation-review-queue-evidence.tsx",
    "src/components/phoenix-crm/validated-place-list-evidence.tsx",
    "src/components/phoenix-crm/shared-place-customers-evidence.tsx",
  ]) {
    assert.match(code(file), /<CustomerNameEdit customerId=\{/, `${file} draws Edit name beside the customer's name`);
  }
  assert.match(code("src/lib/phoenix-crm/server/validation-reviews/queue.ts"), /customerId: String\(row\.customer_id\)/, "a capture carries its customer");
}
