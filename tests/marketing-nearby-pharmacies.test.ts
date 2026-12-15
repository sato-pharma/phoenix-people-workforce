import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";

import {
  crmDoctorValidatedMark,
  emptyVenueLine,
  nearbyBoxOf,
  nearbyPharmaciesNotice,
  NEARBY_PHARMACY_METRES,
  nearbyPharmacyIsOnForm,
  type NearbyPharmacyCandidate,
  type NearbyVenueLine,
  rankNearbyPharmacies,
  splitCrmDoctorsByValidation,
} from "../src/lib/marketing-requests/nearby-pharmacies.ts";

/**
 * Customer Validation (owner, 2026-12-15): "in customer validation from the drs droplist that appear show
 * who is validated and who is not ... also after i choose the validated dr the system recommends the
 * pharmacies that are within 2000 m".
 */

const CLINIC = { latitude: 31.25, longitude: 29.98 };
/** A point this many metres north of the clinic (the sphere the app measures on: 111,195 m a degree). */
const north = (metres: number, from = CLINIC) => ({ latitude: from.latitude + metres / 111_195, longitude: from.longitude });

function pharmacy(overrides: Partial<NearbyPharmacyCandidate> & { id: string }): NearbyPharmacyCandidate {
  return {
    address: null,
    codes: [],
    name: `Pharmacy ${overrides.id}`,
    place: null,
    point: north(100),
    source: "on_file",
    standing: "Validated",
    validated: true,
    ...overrides,
  };
}

function venue(overrides: Partial<NearbyVenueLine> = {}): NearbyVenueLine {
  return {
    capture: { latitude: null, photoDataUrl: null },
    existingPharmacyId: "",
    key: "v-1",
    license: null,
    name: "",
    source: "new",
    vendorCodes: [{ distributorCode: "", distributorId: "17" }],
    ...overrides,
  };
}

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

export function runMarketingNearbyPharmaciesTests() {
  // 2,000 m is the owner's number: a pharmacy at 1,990 m is suggested, one at 2,010 m is not.
  {
    assert.equal(NEARBY_PHARMACY_METRES, 2_000);
    const found = rankNearbyPharmacies([CLINIC], [
      pharmacy({ id: "in", point: north(1_990) }),
      pharmacy({ id: "out", point: north(2_010) }),
    ]);
    assert.deepEqual(found.map((entry) => entry.id), ["in"], "2,000 m is the reach");
    assert.ok(Math.abs(found[0].metres - 1_990) <= 2, "the distance shown is the real one");
    assert.ok(!("point" in found[0]), "the raw point stays on the server");
  }

  // The square the database is asked for holds the whole circle, in both directions.
  {
    const box = nearbyBoxOf(CLINIC);
    const metresEast = (box.maxLongitude - CLINIC.longitude) * 111_195 * Math.cos((CLINIC.latitude * Math.PI) / 180);
    const metresNorth = (box.maxLatitude - CLINIC.latitude) * 111_195;
    assert.ok(metresEast > NEARBY_PHARMACY_METRES && metresNorth > NEARBY_PHARMACY_METRES, "the square never cuts the circle");
    assert.ok(metresEast < 2_300 && metresNorth < 2_300, "and it asks for little more than the circle");
  }

  // Validated first, then the nearest; a doctor with two clinics is measured from the nearer one.
  {
    const second = north(10_000);
    const found = rankNearbyPharmacies([CLINIC, second], [
      pharmacy({ id: "waiting-near", point: north(50), validated: false }),
      pharmacy({ id: "far", point: north(1_500) }),
      pharmacy({ id: "by-second", point: north(300, second) }),
    ]);
    assert.deepEqual(found.map((entry) => entry.id), ["by-second", "far", "waiting-near"]);
    assert.ok(Math.abs(found[0].metres - 300) <= 2, "the nearer clinic counts");
  }
  assert.deepEqual(rankNearbyPharmacies([], [pharmacy({ id: "a" })]), [], "a doctor with no place suggests nothing");

  // One shop on two lists shows once, as the list that can do most with it.
  {
    const code = [{ code: "0001513103", distributorId: 19 }];
    const sameCode = rankNearbyPharmacies([CLINIC], [
      pharmacy({ id: "crm", codes: code, point: north(100), source: "phoenix_crm", validated: false }),
      pharmacy({ id: "file", codes: [{ code: "1513103", distributorId: 19 }], point: north(900) }),
    ]);
    assert.deepEqual(sameCode.map((entry) => entry.id), ["file"], "the one on file wins, and leading zeros are one code");

    const sameName = rankNearbyPharmacies([CLINIC], [
      pharmacy({ id: "crm", name: "الشروق", point: north(120), source: "phoenix_crm", validated: false }),
      pharmacy({ id: "file", name: "صيدلية الشروق", point: north(100) }),
    ]);
    assert.deepEqual(sameName.map((entry) => entry.id), ["file"], "one name within 200 m is one shop");

    // The real pairs of 2026-12-15: one door, two spellings. And three pairs that are two shops.
    const pair = (left: string, right: string, apart = 60) => rankNearbyPharmacies([CLINIC], [
      pharmacy({ id: "file", name: left, point: north(100) }),
      pharmacy({ id: "crm", name: right, point: north(100 + apart), source: "phoenix_crm", validated: false }),
    ]).map((entry) => entry.id);
    assert.deepEqual(pair("علياء شاكر", "صيدليات د/علياء شاكر"), ["file"], "a title does not make a second shop");
    assert.deepEqual(pair("الدكتور احمد عبدالفتاح الجديدة", "صيدلية احمد عبدالفتاح الجديدة"), ["file"]);
    assert.equal(pair("احمد", "احمد ماهر").length, 2, "one shared first name is two shops");
    assert.equal(pair("احمد سعيد", "احمد ماهر").length, 2, "half a name is two shops");
    assert.equal(pair("علياء شاكر", "صيدليات د/علياء شاكر", 900).length, 2, "far apart is two branches");

    const chain = rankNearbyPharmacies([CLINIC], [
      pharmacy({ id: "crm", name: "الشروق", point: north(900), source: "phoenix_crm", validated: false }),
      pharmacy({ id: "file", name: "صيدلية الشروق", point: north(100) }),
    ]);
    assert.equal(chain.length, 2, "one name 800 m apart is two branches");

    const copies = (metres: number) => rankNearbyPharmacies([CLINIC], [
      pharmacy({ id: "copy-a", codes: code, point: north(100) }),
      pharmacy({ id: "copy-b", codes: code, point: north(100 + metres) }),
    ]).length;
    assert.equal(copies(24), 1, "two copies on file with one code, standing together, show once");
    assert.equal(copies(900), 2, "one code on two places far apart is a question for a person: both show");
  }

  // A suggestion fills the venue he has not started, and never one he has.
  {
    assert.equal(emptyVenueLine([venue()])?.key, "v-1");
    assert.equal(emptyVenueLine([venue({ source: "existing" })])?.key, "v-1", "My Venues with nothing chosen is empty too");
    for (const started of [
      venue({ name: "الشفاء" }),
      venue({ vendorCodes: [{ distributorCode: "17", distributorId: "17" }] }),
      venue({ capture: { latitude: 31.2, photoDataUrl: null } }),
      venue({ capture: { latitude: null, photoDataUrl: "data:image/jpeg;base64,x" } }),
      venue({ license: { name: "license.jpg" } }),
      venue({ existingPharmacyId: "p-1", source: "existing" }),
    ]) assert.equal(emptyVenueLine([started]), null, "a venue he started is never written over");
  }

  // "Added" is read from the form itself, so a venue he removes can be added again.
  {
    const onFile = { codes: [], id: "p-1", name: "الشفاء", source: "on_file" as const };
    assert.equal(nearbyPharmacyIsOnForm(onFile, [venue()]), false);
    assert.equal(nearbyPharmacyIsOnForm(onFile, [venue({ existingPharmacyId: "p-1", source: "existing" })]), true);
    const coded = { codes: [{ code: "444420", distributorId: 17 }], id: "d-1", name: "محمد جمال", source: "phoenix_crm" as const };
    assert.equal(nearbyPharmacyIsOnForm(coded, [venue({ vendorCodes: [{ distributorCode: " 444420 ", distributorId: "17" }] })]), true);
    assert.equal(nearbyPharmacyIsOnForm(coded, [venue({ existingPharmacyId: "p-9", source: "existing" })]), false);
    assert.equal(nearbyPharmacyIsOnForm(coded, [venue({ existingPharmacyId: "p-9", source: "existing" })], "p-9"), true,
      "a shop from a rep's list attached as the record holding its code reads Added, or a second tap adds it twice");
    const crm = { codes: [], id: "c-1", name: "زمزم", source: "phoenix_crm" as const };
    assert.equal(nearbyPharmacyIsOnForm(crm, [venue({ name: "زمزم" })]), true);
  }

  // 🔴 A list that could not be read is said, and never reads as "no pharmacy within 2 km".
  {
    const answered = { doctorValidated: true, phoenixCrmUnread: false };
    const unread = { doctorValidated: true, phoenixCrmUnread: true };
    assert.equal(nearbyPharmaciesNotice(answered, 3), null, "a full answer needs no note");
    assert.match(nearbyPharmaciesNotice(answered, 0)?.text ?? "", /^No pharmacy on file within 2 km/);
    assert.match(nearbyPharmaciesNotice({ ...answered, doctorValidated: false }, 0)?.text ?? "", /not validated in Phoenix CRM yet/);
    for (const shown of [0, 3]) {
      const notice = nearbyPharmaciesNotice(unread, shown);
      assert.match(notice?.text ?? "", /^Phoenix CRM could not be read/, "an unread list is said, whatever is shown");
      assert.equal(notice?.mayRetry, true, "and it can be asked again");
    }
    const service = read("src/lib/marketing-requests/nearby-pharmacies-service.ts");
    const guarded = service.slice(service.indexOf("async function phoenixCrmOrUnread("), service.indexOf("/** GET:"));
    assert.ok(guarded.includes("return null;") && !guarded.includes("return [];"), "a failed read is never handed on as an empty list");
    assert.ok(service.includes("phoenixCrmUnread: perPlace.some(([, crm]) => crm === null)"), "one clinic's failed read is enough to say so");
    const panel = read("src/components/marketing-requests/nearby-pharmacies-panel.tsx");
    assert.ok(panel.includes("nearbyPharmaciesNotice(answer, pharmacies.length)") && !panel.includes("No pharmacy on file"),
      "the box takes its words from the one rule");
  }

  // Every doctor in the list says which he is, and the validated ones come first.
  {
    assert.equal(crmDoctorValidatedMark({ validated: true }), "Validated");
    assert.equal(crmDoctorValidatedMark({ validated: false }), "Not validated");
    const doctors = [{ id: 1, validated: false }, { id: 2, validated: true }, { id: 3, validated: true }];
    const halves = splitCrmDoctorsByValidation(doctors);
    assert.deepEqual(halves.validated.map((doctor) => doctor.id), [2, 3]);
    assert.deepEqual(halves.notValidated.map((doctor) => doctor.id), [1]);
  }

  // The form: the mark on every row, both headings with their counts, the whole list in reach, and the panel.
  {
    const form = read("src/components/employee-portal/marketing-validation-workspace.tsx");
    const label = form.slice(form.indexOf("function crmDoctorOptionLabel("), form.indexOf("function crmDoctorOptions("));
    assert.ok(label.includes("[doctor.name, crmDoctorValidatedMark(doctor),"), "the mark stands right after the name, so a phone shows it");
    const options = form.slice(form.indexOf("function crmDoctorOptions("));
    assert.ok(options.includes('data-tone="heading" disabled') && options.includes("half.doctors.length})`"), "each half carries its title and its count");
    const picker = form.slice(form.indexOf("freeTextValue={typedCrmDoctorValue}"), form.indexOf("crmDoctorOptions(list, saveOwnerHrId)"));
    assert.ok(picker.includes("maxResults={Number.POSITIVE_INFINITY}"),
      "an area holds up to 424 doctors: at the default 100 rows the ones not validated never came up");
    const panel = form.slice(form.indexOf("<NearbyPharmaciesPanel"));
    assert.ok(panel.includes("key={customer.crmCustomerId}"), "another doctor starts the suggestions again");
    assert.ok(panel.includes("nearbyPharmacyIsOnForm(nearby, customer.pharmacies, nearbyOnFileId(nearby))"));
    const add = form.slice(form.indexOf("function addNearbyPharmacy("), form.indexOf("function applyLivePhoto("));
    assert.ok(add.includes("emptyVenueLine(customer.pharmacies)") && add.includes("checkVendorCode("), "a filled code is checked like a typed one");
    assert.ok(!add.includes("fetch("), "a tap fills the form and saves nothing");
    const select = read("src/components/ui/searchable-select.tsx");
    assert.ok(select.includes('option.tone === "heading"'), "the dropdown draws a heading row");
  }

  // 🔴 The server: read-only, the doctor re-checked inside the viewer's reach, each list through its own door.
  {
    const service = read("src/lib/marketing-requests/nearby-pharmacies-service.ts");
    const route = read("app/api/marketing-requests/nearby-pharmacies/route.ts");
    for (const [name, source] of Object.entries({ route, service })) {
      assert.ok(!/\.(insert|update|upsert|delete|rpc)\(/.test(source), `${name} only reads`);
    }
    assert.ok(service.indexOf("loadPickedDoctorPlaces(access, input)") < service.indexOf("onFile(access, box)"),
      "the doctor is checked before any pharmacy is read");
    assert.ok(service.includes("!reach.has(") && service.includes("isCertainWholesalerVenue(name)"),
      "a Phoenix CRM pharmacy only from a list in his reach, and never a wholesaler");
    assert.ok(route.includes("assertMarketingRequestAccess(access)"));
    const pick = read("src/lib/marketing-requests/crm-doctor-pick-service.ts");
    const places = pick.slice(pick.indexOf("export async function loadPickedDoctorPlaces("), pick.indexOf("Re-checks a submitted pick"));
    assert.ok(places.includes("crmDoctorReach(access)") && places.includes("forbiddenError(") && places.includes("notFoundError("),
      "an area or a doctor outside his reach is refused");
    assert.ok(read("src/lib/security/access-registry.ts").includes('pattern: "/api/marketing-requests/nearby-pharmacies"'));
  }
}
