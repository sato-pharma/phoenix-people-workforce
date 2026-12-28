import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { mergeCodeAndNameMatches, typedCustomerCode } from "../src/lib/direct-orders/customer-code-search.ts";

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
  assert.match(picker, /customerName: option\.customerName \|\| NO_NAME_ON_FILE/, "an unnamed customer found by code can be picked");
}
