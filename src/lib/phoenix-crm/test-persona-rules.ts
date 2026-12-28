/**
 * Phoenix CRM — a TEST account is never refused a visit or a validation.
 *
 * 🔴 OWNER, 13 Dec 2026: "in test accounts make in phx crm never block any validation or visit logs because of
 * locations or any other thing make it accept in any way it is a test account".
 *
 * A `TEST-` login (`viewer.isTestPersona`, and only that — the Super Admin's own test flag was retired on
 * 2026-10-22) writes nothing but test entries, so a check that exists to protect real figures protects nothing
 * there and only stops him trying the flow. Every refusal a REAL rep can meet on Log visit, Validate, a second
 * clinic and a building capture is therefore waived for it:
 *
 *   · no reading at all on Log visit — the visit is filed at `testAccountStandInPoint` instead of refused;
 *   · a rough reading (visit 500 m, place 250 m) — saved as measured;
 *   · the visit logged far from the customer's validated place (300 m / 500 m), the second visit to a customer
 *     nobody validated, and the doctor's full name before a visit;
 *   · a capture's two readings far apart, an impossible-travel pin, seating away from the building;
 *   · the Google listing, the signboard and the timetable scanners, and the three names at the door.
 *
 * 🔴 A REAL REP IS UNTOUCHED: every caller asks `entryChecksWaived(viewer)`, which is `isTestPersona` and nothing
 * else, so a real login — whatever its role — meets every rule exactly as before. What a test save still needs is
 * the shape of a record (a customer, products, a comment, a photo for a place), never a judgement of it.
 *
 * Pinned by `tests/phoenix-crm-test-account-never-blocked.test.ts`.
 */

/** Whether this viewer's visit and validation saves skip every refusal: a `TEST-` login, and only that. */
export function entryChecksWaived(viewer: { isTestPersona: boolean }): boolean {
  return viewer.isTestPersona === true;
}

/**
 * Central Cairo — where a TEST visit is filed when the phone gave no reading at all and the customer has no place
 * on file. Test world only: no real visit, place or figure is ever written at it.
 */
export const TEST_ACCOUNT_STAND_IN_POINT = { lat: 30.0444, lon: 31.2357 } as const;

/**
 * Where a test visit with no reading is filed: the customer's own first place when the form holds one with real
 * coordinates, else `TEST_ACCOUNT_STAND_IN_POINT`. Accuracy is unknown (null) — it is not a measurement.
 */
export function testAccountStandInPoint(
  places: ReadonlyArray<{ lat?: unknown; lon?: unknown }> | null | undefined,
): { lat: number; lon: number; accuracyMeters: null } {
  for (const place of places ?? []) {
    const lat = typeof place.lat === "number" ? place.lat : Number.NaN;
    const lon = typeof place.lon === "number" ? place.lon : Number.NaN;
    if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0)) {
      return { lat, lon, accuracyMeters: null };
    }
  }
  return { ...TEST_ACCOUNT_STAND_IN_POINT, accuracyMeters: null };
}
