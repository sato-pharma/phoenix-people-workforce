import { strict as assert } from "node:assert";

import { formatEmployeeDisplayName } from "../src/lib/utils.ts";

export function runEmployeeDisplayNameTests() {
  assert.equal(formatEmployeeDisplayName("Abdelhady Merna Hoseiny", "Employee", 2), "Abdelhady Merna Hoseiny");
  assert.equal(formatEmployeeDisplayName("Youns Merna Khalil eldeeen Saad", "Employee", 3), "Youns Merna Khalil eldeeen Saad");
  assert.equal(formatEmployeeDisplayName("  Mahmoud   Merna   Hoseiny Eltanany  ", "Employee", 2), "Mahmoud Merna Hoseiny Eltanany");
  assert.equal(formatEmployeeDisplayName("", "Employee", 2), "Employee");
  assert.equal(formatEmployeeDisplayName(null, "Not available", 3), "Not available");
}
