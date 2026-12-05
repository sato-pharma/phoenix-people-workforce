import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { listTypeMoveText, otherListType } from "../src/lib/phoenix-crm/list-type-move.ts";
import { canDecideValidationReviews } from "../src/lib/phoenix-crm/server/access.ts";
import { canChangeCustomerListType, changeCustomerListType, parseListTypeChange } from "../src/lib/phoenix-crm/server/customer-list-type.ts";
import { stripComments } from "./support/comment-strip.ts";

/**
 * Phoenix CRM — the Super Admin moves a customer between the AM and PM lists (owner, 5 Dec 2026: "make this account
 * … pm polyclinic instead of am, make an option for the admin to change from am to pm or vice versa").
 *
 * What must hold:
 *   * only whoever decides on Place checks (the Super Admin on `update`) moves a customer — never the SFE Manager,
 *     a district manager or a test account — and anybody else is refused BEFORE the database is called;
 *   * AM ⇄ PM only: a pharmacy, or a list type that is neither, moves nowhere;
 *   * the type sent with the move must be one the new list offers (a PM polyclinic yes, a PM pharmacy no);
 *   * 🔴 the move is ONE database function that moves all four copies of the list type — the customer, the plan
 *     items, the visits and the list requests — and writes the `list_type_changed` event; moving only the customer
 *     makes two boards disagree silently (the AM · PM · Pharmacies golden rule counts them apart);
 *   * the route asks one permission (`approve`); the access registry declares it; the screen draws the switch only
 *     inside the same provider as Edit name, beside it on every Place checks list.
 */

const ROOT = new URL("../", import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, ROOT), "utf8");
const code = (path: string): string => stripComments(read(path));

const CUSTOMER = "c11330f1-55ef-4bff-9e41-2f368095efdb";

const viewer = (overrides: Record<string, unknown>) =>
  ({ hrId: "B-1", isSuperAdmin: false, isSfeManager: false, isTestPersona: false, canApprove: false, canUpdate: false, ...overrides }) as never;

const SUPER_ADMIN = viewer({ hrId: "B-10", isSuperAdmin: true, canApprove: true, canUpdate: true });
const SFE_MANAGER = viewer({ hrId: "B-500", isSfeManager: true, canApprove: true, canUpdate: false });
const DISTRICT_MANAGER = viewer({ hrId: "B-77", canApprove: true, canUpdate: false });

function thrown(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return "NOT REFUSED";
}

async function refusal(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return "NOT REFUSED";
}

export async function runPhoenixCrmCustomerListTypeTests(): Promise<void> {
  // ── 1 · WHO MAY MOVE ──────────────────────────────────────────────────────────────────────────
  assert.equal(canChangeCustomerListType(SUPER_ADMIN), true, "the Super Admin moves a customer between AM and PM");
  assert.equal(canChangeCustomerListType(SFE_MANAGER), false, "🔴 never the SFE Manager");
  assert.equal(canChangeCustomerListType(DISTRICT_MANAGER), false, "never a district manager");
  assert.equal(canChangeCustomerListType(viewer({ isSuperAdmin: true, canApprove: true, canUpdate: true, isTestPersona: true })), false, "never a test account");
  for (const who of [SUPER_ADMIN, SFE_MANAGER, DISTRICT_MANAGER]) {
    assert.equal(canChangeCustomerListType(who), canDecideValidationReviews(who), "the same people as the Place checks decider");
  }
  assert.equal(
    await refusal(() => changeCustomerListType(SFE_MANAGER, { customerId: CUSTOMER, listType: "PM" })),
    "Only the Super Admin moves a customer between AM and PM.",
    "🔴 refused before the database is called",
  );

  // ── 2 · WHAT MAY MOVE, AND WHERE ──────────────────────────────────────────────────────────────
  assert.equal(otherListType("AM"), "PM");
  assert.equal(otherListType(" pm "), "AM");
  assert.equal(otherListType("Pharmacy"), null, "🔴 a pharmacy keeps its own list");
  assert.equal(otherListType(null), null);

  assert.deepEqual(parseListTypeChange({ customerId: CUSTOMER.toUpperCase(), listType: "pm", customerType: "poly clinic" }), {
    customerId: CUSTOMER,
    listType: "PM",
    customerType: "Polyclinic",
    sendsType: true,
  }, "the owner's own case: an AM account becomes a PM polyclinic, the type folded to the list's name");
  assert.deepEqual(parseListTypeChange({ customerId: CUSTOMER, listType: "AM" }), { customerId: CUSTOMER, listType: "AM", customerType: null, sendsType: false }, "no type sent leaves the type as it is");
  assert.equal(thrown(() => parseListTypeChange({ customerId: CUSTOMER, listType: "Pharmacy" })), "Choose AM or PM.", "🔴 nothing moves onto the pharmacy list");
  assert.equal(thrown(() => parseListTypeChange({ listType: "PM" })), "Choose the customer to move.");
  assert.equal(
    thrown(() => parseListTypeChange({ customerId: CUSTOMER, listType: "PM", customerType: "Pharmacy" })),
    "A PM customer cannot be a Pharmacy. Pick a type from the list.",
    "a type the new list does not offer is refused",
  );

  // ── 3 · WHAT THE SCREEN SAYS AFTER A MOVE ─────────────────────────────────────────────────────
  assert.equal(
    listTypeMoveText({ customerName: "x", listType: "PM", customerType: "Polyclinic", changed: true, planItems: 5, visits: 0, requests: 0, overCapDays: [] }),
    "Moved to PM · Polyclinic. 5 plan days moved with the customer.",
  );
  assert.equal(
    listTypeMoveText({ customerName: "x", listType: "AM", customerType: null, changed: true, planItems: 1, visits: 2, requests: 0, overCapDays: [{ planDate: "2026-12-06", count: 6 }] }),
    "Moved to AM. 1 plan day, 2 visits moved with the customer. Over the AM daily cap now: 2026-12-06 (6).",
    "a day now over its cap is said, never hidden",
  );

  // ── 4 · ONE FUNCTION MOVES EVERY COPY ─────────────────────────────────────────────────────────
  const migration = code("supabase/migrations/20261205114451_phoenix_crm_change_list_type.sql");
  for (const table of ["phoenix_crm_customers c", "phoenix_crm_plan_items pi", "phoenix_crm_visits v", "phoenix_crm_list_requests r"]) {
    assert.match(migration, new RegExp(`update public\\.${table.replace(" ", "\\s+")}\\s+set list_type = v_to`), `🔴 the move updates ${table.split(" ")[0]}`);
  }
  assert.match(migration, /'list_type_changed'/, "the move is written to the list's history");
  assert.match(migration, /raise exception 'phoenix_crm:pharmacy_list_type'/, "🔴 the database refuses a pharmacy too");
  assert.match(migration, /revoke execute on function public\.phoenix_crm_change_list_type\(jsonb\) from public, anon, authenticated/, "the browser key cannot call it");
  assert.match(code("src/lib/phoenix-crm/server/customer-list-type.ts"), /callPhoenixCrm<Row>\("phoenix_crm_change_list_type"/, "the service moves through that one function");
  assert.match(code("src/lib/phoenix-crm/server/db.ts"), /pharmacy_list_type: \{ status: 409/, "the pharmacy refusal reaches the screen in words");

  // ── 5 · THE ROUTE, THE REGISTRY AND THE SCREEN ────────────────────────────────────────────────
  const route = code("app/api/phoenix-crm/customer-list-type/route.ts");
  assert.match(route, /assertSameOriginMutation\(request\)/, "the route refuses a cross-site post");
  assert.match(route, /assertPermission\(access, "phoenix_crm", "approve"\)/, "gate one is approve, as on Edit name");
  assert.equal((route.match(/assertPermission\(/g) ?? []).length, 1, "one permission per route");
  assert.match(route, /changeCustomerListType\(viewer, await request\.json\(\)\)/, "gate two is the service");
  assert.match(
    read("src/lib/security/access-registry.ts"),
    /pattern: "\/api\/phoenix-crm\/customer-list-type", permission: \{ resource: "phoenix_crm", action: "approve" \}/,
    "the access registry declares the route",
  );
  const control = code("src/components/phoenix-crm/customer-list-type-switch.tsx");
  assert.match(control, /const canEdit = useCanEditCustomerNames\(\);/, "🔴 the same provider as Edit name — default false");
  assert.match(control, /if \(!canEdit \|\| !customerId \|\| !target\) return null;/, "nothing is drawn without the yes, a customer, or for a pharmacy");
  for (const file of [
    "src/components/phoenix-crm/validation-review-queue-evidence.tsx",
    "src/components/phoenix-crm/validated-place-list-evidence.tsx",
    "src/components/phoenix-crm/shared-place-customers-evidence.tsx",
  ]) {
    assert.match(code(file), /<CustomerListTypeSwitch customerId=\{/, `${file} draws the switch beside Edit name`);
  }
}
