import { strict as assert } from "node:assert";

import { readEvidenceLocationStamp } from "../src/components/outstation/evidence-watermark.ts";
import { createAccessContext } from "../src/lib/auth/permissions.ts";
import { requestDirectOrderPharmacyValidation } from "../src/lib/direct-orders/pharmacy-validation.ts";
import { fillMissingEvidenceAddress } from "../src/lib/evidence/location-service.ts";
import { isUnresolvedLocationLabel } from "../src/lib/evidence/location-stamp.ts";
import { withPostgrestStandIn, writesTo, writtenRow, type StandIn } from "./support/postgrest-stand-in.ts";

// 28 Dec 2026, "Fill it automatically". A nursery photographed at midnight kept "Unresolved location at
// 27.739019°N, 30.843543°E" as its address for good: the phone got no answer from the address lookup and
// the save stored the phone's label as it came. The save now looks the pin up itself. Pinned here through
// the real save: a missing address is filled, one the phone sent is never looked up again or replaced, and
// a lookup that fails too never loses the claim.

const PIN = { latitude: 27.739019, longitude: 30.8435433 };
const ADDRESS = "Test Street, Mallawi, Minya Governorate, Egypt";
/** Exactly what the phone stores when its own lookup got no answer. */
const PHONE_LABEL = readEvidenceLocationStamp(null, PIN.latitude, PIN.longitude, 16).label;

const google = (status: number) => ({
  body: {
    results: [{ address_components: [{ long_name: "Mallawi", types: ["locality"] }], formatted_address: ADDRESS, geometry: { location: { lat: PIN.latitude, lng: PIN.longitude } } }],
    status: "OK",
  },
  status,
});

/** Files one claim through the real save and returns the stored address and how often Google was asked. */
async function file(capturedAddress: string | null, googleStatus = 200): Promise<{ asked: number; stored: unknown }> {
  const standIn: StandIn = {
    outbound: (seen) => (seen.target === "maps.googleapis.com" ? google(googleStatus) : null),
    rpc: { phx_suggest_direct_order_pharmacies: () => [] },
    storage: () => ({ body: { Id: "1", Key: "k" }, status: 200 }),
    tables: {
      direct_order_pharmacies: [{ active: true, area_code: "UE2", id: "venue-1", pharmacy_name: "Test nursery", venue_type: "nursery", verification_status: "pending_review" }],
      direct_order_pharmacy_validations: [],
      direct_order_requests: [{ id: "order-1", requester_hr_id: "T-0002", status: "pending_approval" }],
    },
  };
  const seen = await withPostgrestStandIn(
    standIn,
    async () => {
      const access = createAccessContext({ hrId: "T-0002", loginId: "T-0002", role: "District Manager", source: "session" });
      // What follows the insert (the photo reading, the audit line) is not this test's subject: only the row is.
      await requestDirectOrderPharmacyValidation(access, {
        capturedAccuracyMeters: 16,
        capturedAddress,
        capturedLatitude: PIN.latitude,
        capturedLongitude: PIN.longitude,
        claimedPharmacyName: "Test nursery",
        claimedReason: "Not with a distributor",
        pharmacyId: "venue-1",
        photoDataUrl: `data:image/jpeg;base64,${Buffer.from("photo").toString("base64")}`,
        requestId: "order-1",
      }).catch(() => null);
    },
    { env: { GOOGLE_MAPS_SERVER_KEY: "stand-in-maps-key-never-sent" } },
  );
  const insert = writesTo(seen, "direct_order_pharmacy_validations").find((entry) => entry.method === "POST");
  assert.ok(insert, "the claim is filed whatever the address lookup did");
  return { asked: seen.filter((entry) => entry.target === "maps.googleapis.com").length, stored: writtenRow(insert).captured_address };
}

export async function runDirectOrderMissingPinAddressTests() {
  assert.ok(PHONE_LABEL.startsWith("Unresolved location at 27.739019°N, 30.843543°E"), "the wording this was reported with");
  assert.equal(isUnresolvedLocationLabel(PHONE_LABEL), true, "the server recognises the phone's own wording");

  const filled = await file(PHONE_LABEL);
  assert.ok(String(filled.stored).startsWith(ADDRESS), `RED a phone with no answer gets the address at the save, not ${String(filled.stored)}`);
  assert.equal(filled.asked, 1, "asked once");
  assert.ok(String((await file(null)).stored).startsWith(ADDRESS), "RED a claim with no address at all is filled too");

  const own = await file("12 Phone Street, Minya");
  assert.deepEqual(own, { asked: 0, stored: "12 Phone Street, Minya" }, "RED an address the phone sent is kept, and nothing is looked up");

  assert.equal((await file(PHONE_LABEL, 503)).stored, PHONE_LABEL, "RED when the lookup fails again the claim keeps what the phone sent");

  // No pin (the invoice route) asks nothing, and a lookup that throws is not the rep's problem.
  let asked = 0;
  const lookup = async () => { asked += 1; throw new Error("down"); };
  assert.equal(await fillMissingEvidenceAddress({ address: null, latitude: null, longitude: null }, lookup), null);
  assert.equal(asked, 0, "no pin, nothing to look up");
  assert.equal(await fillMissingEvidenceAddress({ address: " ", ...PIN }, lookup), null, "a failed lookup leaves a blank address blank");
  assert.equal(asked, 1);
}
