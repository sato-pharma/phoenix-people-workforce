import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";

import { crmCoveredAreaCodes, crmSeatsSharingAreas } from "../src/lib/marketing-requests/crm-doctor-pick.ts";
import {
  countNearbyPharmacies,
  crmDoctorValidatedMark,
  emptyVenueLine,
  estimatePharmacyPoint,
  nearbyBoxesOf,
  nearbyBoxOf,
  nearbyPharmaciesNotice,
  NEARBY_PHARMACY_METRES,
  nearbyPharmacyCountMark,
  nearbyPharmacyIsOnForm,
  type NearbyPharmacyCandidate,
  type NearbyVenueLine,
  rankNearbyPharmacies,
  splitCrmDoctorsByValidation,
} from "../src/lib/marketing-requests/nearby-pharmacies.ts";
import type { OrgSeat } from "../src/lib/phoenix-crm/scope.ts";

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
    approximate: false,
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
    assert.ok(Math.abs(Number(found[0].metres) - 1_990) <= 2, "the distance shown is the real one");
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
    assert.ok(Math.abs(Number(found[0].metres) - 300) <= 2, "the nearer clinic counts");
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
    assert.deepEqual(pair("لمياء شاكر", "صيدليات د/لمياء شاكر"), ["file"], "a title does not make a second shop");
    assert.deepEqual(pair("الدكتور احمد عبدالفتاح الجديدة", "صيدلية احمد عبدالفتاح الجديدة"), ["file"]);
    assert.equal(pair("احمد", "احمد ماهر").length, 2, "one shared first name is two shops");
    assert.equal(pair("احمد سعيد", "احمد ماهر").length, 2, "half a name is two shops");
    assert.equal(pair("لمياء شاكر", "صيدليات د/لمياء شاكر", 900).length, 2, "far apart is two branches");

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

  // 🔴 "every pharmacy is showing this" (owner, 2026-12-15, the empty box on every doctor of a manager). One: a
  // pharmacy with no saved location stands where the calls on it agree, and nowhere when they do not.
  {
    const call = (metres: number, atDoctor = false) => ({ ...north(metres), atDoctor });
    const at = (calls: Parameters<typeof estimatePharmacyPoint>[0]) => {
      const point = estimatePharmacyPoint(calls);
      return point && Math.round((point.latitude - CLINIC.latitude) * 111_195);
    };
    assert.equal(at([call(700)]), 700, "one call places it");
    assert.equal(at([call(700), call(760), call(9_000)]), 700, "the call made elsewhere is left out");
    assert.equal(at([call(700), call(9_000)]), null, "two calls that disagree place it nowhere");
    assert.equal(at([call(100, true), call(120, true), call(700)]), 700, "its own call outranks a doctor's door");
    assert.equal(at([call(700), call(9_000), call(100, true)]), null, "and no doctor's door settles calls that disagree");
    assert.equal(at([call(100, true)]), 100, "named at a doctor's is better than nothing");
    assert.equal(at([]), null);
  }

  // Two: an estimate is told without a distance, and is the same shop as a saved copy a little further away.
  {
    const estimated = { approximate: true, source: "phoenix_crm" as const, standing: "Needs its location", validated: false };
    // 🔴 Golden Rule #1: "300 m" beside "Needs its location" tells a rep that Phoenix knows where he stood.
    const [sentRow] = rankNearbyPharmacies([CLINIC], [pharmacy({ ...estimated, id: "e", point: north(340) })]);
    assert.equal(sentRow.metres, null, "an estimated distance is never sent");
    assert.ok(!("approximate" in sentRow) && !("point" in sentRow), "nor that it is an estimate, nor its point");
    assert.deepEqual(rankNearbyPharmacies([CLINIC], [pharmacy({ ...estimated, id: "e", point: north(2_010) })]), [], "and 2,000 m is its reach too");
    const ids = (apart: number, approximate: boolean) => rankNearbyPharmacies([CLINIC], [
      pharmacy({ ...estimated, approximate, id: "other", name: "صيدلية الشروق", point: north(50) }),
      pharmacy({ ...estimated, approximate: false, id: "saved", name: "الشروق", point: north(50 + apart) }),
    ]).map((entry) => entry.id);
    assert.deepEqual(ids(400, true), ["saved"], "one shop on two reps' lists shows once, as the one with a saved location");
    assert.equal(ids(400, false).length, 2, "two saved locations 400 m apart stay two shops");
    const withCode = rankNearbyPharmacies([CLINIC], [
      pharmacy({ ...estimated, id: "bare", name: "الشروق", point: north(50) }),
      pharmacy({ ...estimated, codes: [{ code: "444420", distributorId: 17 }], id: "coded", name: "الشروق", point: north(90) }),
    ]);
    assert.deepEqual(withCode.map((entry) => entry.id), ["coded"], "of two estimated copies the one with a code is shown");
  }

  // Three: a pharmacy belongs to its area, whatever line holds it (owner, 2026-08-19). Doctors do not travel.
  {
    const seat = (seatId: string, areaCode: string | null, extra: Partial<OrgSeat> = {}) =>
      ({ areaCode, areaName: areaCode, isOtherPseudoDm: false, seatId, ...extra }) as OrgSeat;
    const every = [seat("cns-d14", "D14"), seat("pedia-d14", "D14"), seat("ai-d15", "D15"), seat("loose", null), seat("other", "D14", { isOtherPseudoDm: true })];
    const from = (...ids: string[]) => crmSeatsSharingAreas(every.filter((entry) => ids.includes(entry.seatId)), every).map((entry) => entry.seatId);
    assert.deepEqual(from("cns-d14"), ["cns-d14", "pedia-d14"], "the other line's list of his own area is read");
    assert.deepEqual(from("loose"), ["loose"], "a territory with no area shares with nobody");
    assert.deepEqual(from(), [], "and nobody's reach is nobody's pharmacies");
    // Filed pharmacies come with the areas he COVERS. A role that only chooses from every area gains none.
    assert.deepEqual(crmCoveredAreaCodes(every, { role: "District Manager", scope: "team" }), ["D14", "D15"]);
    for (const role of ["Product Manager", "Group Product Manager", "Marketing Manager"]) {
      assert.deepEqual(crmCoveredAreaCodes(every, { role, scope: "team" }), [], `${role}: no area's filed pharmacies are added`);
    }
  }

  // The number beside each doctor (owner, 2026-12-15) is the box's own list, counted.
  {
    const far = north(40_000);
    const around = [
      pharmacy({ id: "a", point: north(100) }),
      pharmacy({ id: "b", point: north(1_900) }),
      pharmacy({ id: "a-again", name: "Pharmacy a", point: north(120), source: "phoenix_crm" }),
      pharmacy({ id: "c", point: north(200, far) }),
    ];
    const places = new Map([["two", [CLINIC]], ["both", [CLINIC, far]], ["none", [north(20_000)]]]);
    const counts = countNearbyPharmacies(places, around);
    for (const [id, points] of places) assert.equal(counts[id], rankNearbyPharmacies(points, around).length, "the number is what the box lists");
    assert.deepEqual(counts, { both: 3, none: 0, two: 2 });
    assert.deepEqual([0, 1, 2, undefined].map(nearbyPharmacyCountMark), ["0 pharmacies", "1 pharmacy", "2 pharmacies", null],
      "a number not known yet says nothing, never 0");

    const points = [CLINIC, north(3_000), north(-9_000), far, { latitude: 24.09, longitude: 32.9 }];
    const boxes = nearbyBoxesOf(points);
    assert.ok(boxes.length < points.length, "neighbours are read together");
    for (const point of points) {
      const own = nearbyBoxOf(point);
      assert.ok(boxes.some((box) => box.minLatitude <= own.minLatitude && box.maxLatitude >= own.maxLatitude
        && box.minLongitude <= own.minLongitude && box.maxLongitude >= own.maxLongitude), "and nobody's circle is cut");
    }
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
    assert.ok(service.includes("phoenixCrmUnread: perBox.some(([, crm]) => crm === null)"), "one square's failed read is enough to say so");
    assert.ok(service.slice(service.indexOf("export async function countPharmaciesNearDoctors(")).includes("if (phoenixCrmUnread || !potential) throw"),
      "and a short count is never sent as the number");
    const panel = read("src/components/marketing-requests/nearby-pharmacies-panel.tsx");
    assert.ok(panel.includes("nearbyPharmaciesNotice(answer, suggested.length)") && !panel.includes("No pharmacy on file"),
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
    assert.ok(/doctor\.name,\s+crmDoctorValidatedMark\(doctor\),\s+nearbyPharmacyCountMark\(pharmacies\),/.test(label),
      "the mark and the number stand right after the name, so a phone shows them");
    assert.ok(form.includes("crmDoctorOptions(list, saveOwnerHrId, crmPharmacyCounts[customer.crmAreaSeatId])"), "the list draws the area's numbers");
    const options = form.slice(form.indexOf("function crmDoctorOptions("));
    assert.ok(options.includes('data-tone="heading" disabled') && options.includes("half.doctors.length})`"), "each half carries its title and its count");
    const picker = form.slice(form.indexOf("return typedCrmDoctorOffer(typed, "), form.indexOf("crmDoctorOptions(list, saveOwnerHrId,"));
    assert.ok(picker.includes("maxResults={Number.POSITIVE_INFINITY}"),
      "an area holds up to 424 doctors: at the default 100 rows the ones not validated never came up");
    const panel = form.slice(form.indexOf("<NearbyPharmaciesPanel"));
    assert.ok(panel.includes("key={customer.notOnCrmList ? `typed:${customer.crmAreaSeatId}` : customer.crmCustomerId}"), "another doctor starts the suggestions again");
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
    for (const [door, check] of [["loadPharmaciesNearDoctor", "loadPickedDoctorPlaces(access, input)"], ["countPharmaciesNearDoctors", "loadAreaDoctorPlaces(access, input.areaSeatId)"]]) {
      const body = service.slice(service.indexOf(`export async function ${door}(`));
      assert.ok(body.includes(check) && body.indexOf(check) < body.indexOf("pharmaciesAround("), `${door}: his reach is checked before any pharmacy is read`);
    }
    assert.ok(service.includes("await crmPharmacyReach(access)") && service.includes("!reach.has(") && service.includes("isCertainWholesalerVenue(name)"),
      "a Phoenix CRM pharmacy only from a list of an area he reaches, and never a wholesaler");
    // Golden Rule #1: the box is on a rep's screen, and a field a browser receives counts as shown.
    const sent = service.slice(service.indexOf("out.push({"), service.indexOf("return out;"));
    assert.ok(sent.includes("approximate: !place") && !/visit|call/i.test(sent.replace(/\/\/.*/g, "")), "nothing sent says where an estimate comes from");
    const panelWords = read("src/components/marketing-requests/nearby-pharmacies-panel.tsx");
    assert.ok(panelWords.includes('pharmacy.metres === null ? (isAround ? "Nearby" : null) : formatDistance(pharmacy.metres)') && !/visit|estimat|about /i.test(panelWords));
    // One area rule for what is offered and what a save accepts, or the box offers a shop the save refuses.
    const marketing = read("src/lib/marketing-requests/service.ts");
    assert.equal(marketing.match(/canReuseMarketingPharmacy\(access, \w+, employeeRows, areaIds\)/g)?.length, 4);
    assert.equal(marketing.match(/const areaIds = await offeredPharmacyAreaIds\(access, employeeRows, \w+\);/g)?.length, 1, "My Venues, shorter when unread");
    assert.equal(marketing.match(/const areaIds = await reusablePharmacyAreaIds\(access, employeeRows, \w+\);/g)?.length, 3, "the box, which never shows a short list as the whole, and the two doors of the save");
    assert.ok(route.includes("assertMarketingRequestAccess(access)"));
    assert.ok(read("src/lib/marketing-requests/crm-doctor-pick-service.ts").includes("areaCodes: crmCoveredAreaCodes(reach, access)"));
    const pick = read("src/lib/marketing-requests/crm-doctor-pick-service.ts");
    const places = pick.slice(pick.indexOf("export async function loadPickedDoctorPlaces("), pick.indexOf("Re-checks a submitted pick"));
    assert.ok(places.includes("crmDoctorReach(access)") && places.includes("forbiddenError(") && places.includes("notFoundError("),
      "an area or a doctor outside his reach is refused");
    assert.ok(read("src/lib/security/access-registry.ts").includes('pattern: "/api/marketing-requests/nearby-pharmacies"'));
  }
}
