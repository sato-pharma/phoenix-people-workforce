import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { customerListsToSearch, mergeCodeAndNameMatches, oneRowPerCustomer, typedCustomerCode } from "../src/lib/direct-orders/customer-code-search.ts";

// The "My venue is not in the database" form searched names only, so an Ibn Sina code typed off an
// invoice answered "No pharmacy matches" for a customer who was on the list (owner, 28 Dec 2026).

export function runDirectOrderSearchByCodeTests() {
  // What counts as a code: digits from any keyboard, and the codes that carry letters.
  assert.equal(typedCustomerCode(" 347849 "), "347849");
  assert.equal(typedCustomerCode("٣٤٧٨٤٩"), "347849", "an Arabic keyboard's digits are the same code");
  assert.equal(typedCustomerCode("NAG508091"), "NAG508091");
  assert.equal(typedCustomerCode("22199672-2"), "22199672-2");
  for (const name of ["زكريا شعلان", "صيدلية 24", "pharmacy", "7", "%%", "34%"]) {
    assert.equal(typedCustomerCode(name), null, `"${name}" is searched as a name alone`);
  }

  // The very code comes first, though the database answers in code order; one row per code.
  const row = (customer_code: string) => ({ customer_code });
  const codes = (rows: Array<{ customer_code: string }>) => rows.map((entry) => entry.customer_code);
  assert.deepEqual(
    codes(mergeCodeAndNameMatches("1559824", [row("91559824"), row("15598240"), row("0001559824")], [row("0001559824"), row("5")])),
    ["0001559824", "15598240", "91559824", "5"],
    "zeros nobody types do not hide the very code, and a name match is never listed twice",
  );

  // Ibn Sina's files share one numbering, so any of them searches them all, the chosen one first. EPDA's and EGD's
  // do not: the same code there is another shop, so no other company is ever widened.
  assert.deepEqual(customerListsToSearch("IS-S"), ["IS-S", "IS", "IS-L", "IS-T"]);
  assert.deepEqual(customerListsToSearch("IS"), ["IS", "IS-S", "IS-L", "IS-T"]);
  for (const code of ["EP", "EP-PHS", "EG-BR", "PS", "RM", "MC"]) assert.deepEqual(customerListsToSearch(code), [code]);

  // One customer in several lists is one row — a copy with a name first, then the chosen list's copy.
  const copy = (distributor_code: string, customer_code: string, customer_name: string | null) => ({ customer_code, customer_name, distributor_code });
  assert.deepEqual(
    oneRowPerCustomer(
      [copy("IS", "1", "A"), copy("IS-S", "1", "A"), copy("IS-S", "2", null), copy("IS-L", "2", "B"), copy("IS", "3", "C")],
      customerListsToSearch("IS-S"),
    ),
    [copy("IS-S", "1", "A"), copy("IS-L", "2", "B"), copy("IS", "3", "C")],
  );

  const service = readFileSync(new URL("../src/lib/direct-orders/service.ts", import.meta.url), "utf8");
  const start = service.indexOf("export async function searchDistributorCustomers(");
  const body = service.slice(start, service.indexOf("export async function searchDirectOrderPharmacyDirectory(", start));
  assert.match(body, /customersInScope\(\)\.eq\("customer_code", typedCode\)/, "the exact code is asked for by itself");
  assert.match(body, /customersInScope\(\)\.ilike\("customer_code", codePattern\)/, "a part of a code is searched too");
  // Every one of the three questions starts from the scoped query, and the scope is inside it — before a limit.
  assert.equal(body.match(/\.from\("source_of_sales_customer_map"\)/g)?.length, 1, "no question may skip the caller's areas");
  assert.match(body, /if \(!unrestricted\) query = query\.in\("area_code", areas\.map/, "the areas are bounded in the database");

  const picker = readFileSync(new URL("../src/components/direct-orders/distributor-customer-picker.tsx", import.meta.url), "utf8");
  assert.match(picker, /placeholder="Search by name or code"/, "the hint fits a phone whole");
  assert.match(picker, /distributorCode: option\.distributorCode/, "the pick carries the list the customer is in");
  assert.match(picker, /customerName: option\.customerName \|\| NO_NAME_ON_FILE/, "an unnamed customer found by code can be picked");
}
