import assert from "node:assert/strict";

import { addressNeighbourhood, brickNamedByAddress, GOOGLE_NAME_WIDER_THAN_BRICK, placeNameKey } from "@/lib/crm/address-brick-name";
import { fileBrickForPoint, resolveBrickForPoint } from "@/lib/crm/brick-geo";

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// A CAPTURE IS FILED IN THE TERRITORY IT WAS TAKEN IN — the capturing seat's own area breaks a near
// tie between brick centroids.
//
// Owner, 2026-10-10: "they capture the location in a place and is saved in another. Example Hana
// Abdelaziz captured Tabark in Faisal but it is saved in Imbaba."
//
// 🔴 THE CAUSE IS NOT THE GPS AND NOT THE PHOTO — IT IS THE BRICK MASTER'S REFERENCE POINTS. A brick
// has one geocoded centroid and no polygon, so `resolveBrickForPoint` answers with the nearest
// centroid. Measured on production the same day: 68 of the 699 live centroids sit on 25 SHARED
// coordinates, because a brick named after a street Google cannot place falls back to the town's or
// the governorate's own point — and 34 of those sit on 11 coordinates that straddle an AREA
// boundary. Among bricks sharing one coordinate the "nearest" is whichever the array happened to
// hold first, which is not a geographic fact at all:
//
//   - 30.0130557, 31.2088526 is carried by تكلا (GZ3, Imbaba) and by three Helwan-Maadi bricks. It
//     sat 1.26 km from Hana Abdelaziz's capture at Tabarak hospital on King Faisal Street, while the
//     real Haram-Faisal brick كفر طهرمس sat 1.45 km away — so her clinic was filed in Imbaba.
//   - 26.1551, 32.7160 is carried by مدينة قنا (UE7, Qena 1) and by كامولا (UE8, Qena 2) to thirteen
//     decimals. Six Qena 1 captures between 7 and 10 October were filed in Qena 2 on that tie, and
//     Qena 2 carries no CNS target at all.
//
// The fix hands the resolver the capturing seat's area codes and the same trust radius the match is
// judged by. It changed 7 of 631 live place rows and nothing else — 599 already resolved inside
// their own area, and the 13 whose own area has no brick within the radius keep the nearest brick
// anywhere, which is the honest answer for a rep working at the edge of a neighbouring district.
//
// These are BEHAVIOURAL assertions on the real production geometry, not source text: the numbers
// below are the coordinates and the area codes as production held them on 2026-10-10.
// ─────────────────────────────────────────────────────────────────────────────────────────────────

/** The junk coordinate four Giza bricks share — a geocode that is no brick's centre. */
const SHARED_GIZA = { lat: 30.0130557, lon: 31.2088526 };
/** The junk coordinate Qena 1's and Qena 2's city bricks share. */
const SHARED_QENA = { lat: 26.1551, lon: 32.716 };

const brick = (
  brickId: string,
  brickName: string,
  areaCode: string,
  areaName: string,
  at: { lat: number; lon: number },
) => ({
  areaCode,
  areaName,
  brickId,
  brickName,
  lat: at.lat,
  lon: at.lon,
  regionCode: areaCode.slice(0, 2),
  regionName: areaCode.startsWith("GZ") ? "Giza" : "Upper Egypt",
});

/** Hana Abdelaziz's capture: Tabarak hospital, King Faisal Street, filed from seat SEAT-PED-REP-GZ4. */
const TABARAK = { lat: 30.0126356327815, lon: 31.1958162077664 };
const TEKLA = brick("B160-2", "تكلا", "GZ3", "Imbaba - Imbaba Centers", SHARED_GIZA);
const TEBBIN = brick("B197-1", "تبين", "GZ5", "Helwan-Maadi", SHARED_GIZA);
const KAFR_TOHORMOS = brick("B195-3", "كفر طهرمس", "GZ4", "Haram - Faisal", { lat: 30.015173, lon: 31.181061 });

const QENA_CITY = brick("UE7-QENA", "مدينة قنا", "UE7", "Qena 1", SHARED_QENA);
const KAMOULA = brick("UE8-KAM", "كامولا", "UE8", "Qena 2", SHARED_QENA);

// Girga, as production held it on 2026-10-29: 40 validated clinics in the town read "no brick on
// record", because جرجا's one dot sat 15 km north-west of them and the nearest dot of any brick was a
// village 8.5 km away. Sohag1's nearest dot to the town is بلصفورة, 25 km off.
/** A validated capture: the agricultural secondary school in Girga, filed from seat SEAT-AIF-REP-UE6. */
const GIRGA_CLINIC = { lat: 26.3420207, lon: 31.8889412 };
const BARDIS = brick("B165-2", "برديس", "UE6", "Sohag2", { lat: 26.2857296, lon: 31.9464484 });
const ASIRAT = brick("B214-2", "العسيرات", "UE6", "Sohag2", { lat: 26.393673, lon: 31.821766 });
const GIRGA_OLD_DOT = brick("B165-3", "جرجا", "UE6", "Sohag2", { lat: 26.4478038062312, lon: 31.7912561820514 });
const BALSAFOURA = brick("B213-3", "بلصفورة", "UE5", "Sohag1", { lat: 26.52383, lon: 31.73772 });
const SOHAG_BRICKS = [BARDIS, ASIRAT, GIRGA_OLD_DOT, BALSAFOURA];
const FILING = { trustKm: 3, reachKm: 20 } as const;
const km = (value: number | undefined) => (value === undefined ? undefined : Math.round(value * 100) / 100);

export function runPhoenixCrmCaptureBrickTerritoryTests() {
  const GIZA_BRICKS = [TEKLA, TEBBIN, KAFR_TOHORMOS];

  // ── 1. The defect, reproduced: with no territory the junk centroid wins on raw distance ────────
  {
    const blind = resolveBrickForPoint(TABARAK.lat, TABARAK.lon, GIZA_BRICKS);
    assert.ok(blind, "the nearest centroid is found");
    assert.equal(blind.areaCode, "GZ3", "unguided, Tabarak on King Faisal Street resolves to Imbaba — the reported defect");
  }

  // ── 2. The fix: the capturing seat's own area wins inside the trust radius ─────────────────────
  {
    const filed = resolveBrickForPoint(TABARAK.lat, TABARAK.lon, GIZA_BRICKS, { areaCodes: ["GZ4"], withinKm: 3 });
    assert.ok(filed, "the capture still resolves to a brick");
    assert.equal(filed.brickName, "كفر طهرمس", "the Haram-Faisal brick is chosen, not the Imbaba one 190 m closer");
    assert.equal(filed.areaCode, "GZ4", "so the capture is filed in the area it was taken in");
    assert.equal(filed.areaName, "Haram - Faisal", "and the area NAME travels with the code — it is what the owner reads");
    // 🔴 THE DISTANCE IS THE CHOSEN BRICK'S, NEVER THE RUNNER-UP'S. `brick_distance_km` is the number
    // that justifies the brick, and the comment on it in place-location.ts is explicit that a wrong
    // brick is only ever visible in that number. Leaving 1.26 beside كفر طهرمس would make the row
    // evidence for a brick it does not name.
    assert.equal(Math.round(filed.distanceKm * 100) / 100, 1.45, "and the distance is the distance to the brick that was named");
  }

  // ── 3. An exact tie on a SHARED coordinate stops being decided by array order ──────────────────
  {
    // Production's order put كامولا first, which is why six Qena 1 captures read Qena 2.
    const asProduction = resolveBrickForPoint(SHARED_QENA.lat + 0.008, SHARED_QENA.lon, [KAMOULA, QENA_CITY]);
    assert.equal(asProduction?.areaCode, "UE8", "unguided, the tie is broken by whichever brick the array held first");
    for (const order of [
      [KAMOULA, QENA_CITY],
      [QENA_CITY, KAMOULA],
    ]) {
      const filed = resolveBrickForPoint(SHARED_QENA.lat + 0.008, SHARED_QENA.lon, order, { areaCodes: ["UE7"], withinKm: 3 });
      assert.equal(filed?.areaCode, "UE7", "with the seat's territory the answer is the same whatever order the centroids arrive in");
      assert.equal(filed?.brickName, "مدينة قنا", "and it is Qena 1's own city brick");
    }
  }

  // ── 4. OUTSIDE the radius nothing is dragged home — the Kafr El-Sheikh shape ───────────────────
  {
    // Eleven real captures by Kafr El-Sheikh 1 reps sit 0.08–0.99 km from بيلا, a Kafr El-Sheikh 2
    // brick, while their own area's nearest brick is 5.5 km away. That is a rep genuinely working at
    // the edge of the next district, and the nearest brick is the honest answer.
    const bila = brick("D17-BILA", "بيلا", "D17", "Kafr El-Sheikh 2", { lat: 31.2, lon: 30.95 });
    const abshan = brick("D16-ABS", "ابشان", "D16", "Kafr El-Sheikh 1", { lat: 31.25, lon: 30.95 });
    const at = { lat: 31.2005, lon: 30.95 };
    const filed = resolveBrickForPoint(at.lat, at.lon, [bila, abshan], { areaCodes: ["D16"], withinKm: 3 });
    assert.equal(filed?.brickName, "بيلا", "a brick 5.5 km away in the rep's own area never beats one 60 m away");
    assert.ok(filed && filed.distanceKm < 0.1, "and the distance is the real one, so the row shows exactly how it was decided");
  }

  // ── 5. A seat with no area in the organogram behaves exactly as it did before ──────────────────
  {
    const empty = resolveBrickForPoint(TABARAK.lat, TABARAK.lon, GIZA_BRICKS, { areaCodes: [], withinKm: 3 });
    const blind = resolveBrickForPoint(TABARAK.lat, TABARAK.lon, GIZA_BRICKS);
    assert.equal(empty?.brickId, blind?.brickId, "an empty territory is not a filter — a vacant or unmapped seat still gets the nearest brick");
    const missing = resolveBrickForPoint(TABARAK.lat, TABARAK.lon, GIZA_BRICKS, null);
    assert.equal(missing?.brickId, blind?.brickId, "and so does a caller with no territory to give at all");
  }

  // ── 6. The preference cannot invent a brick where there is none ────────────────────────────────
  {
    assert.equal(resolveBrickForPoint(TABARAK.lat, TABARAK.lon, [], { areaCodes: ["GZ4"], withinKm: 3 }), null, "no centroids, no brick");
    assert.equal(resolveBrickForPoint(null, null, GIZA_BRICKS, { areaCodes: ["GZ4"], withinKm: 3 }), null, "no point, no brick");
    // A preferred brick further than the radius does not become the answer just because it is the
    // seat's own — and a point with nothing in range at all still reports the nearest, untrusted, so
    // `brick_lookup` can say `none_nearby` rather than inventing a match.
    const far = resolveBrickForPoint(29.0, 31.0, GIZA_BRICKS, { areaCodes: ["GZ4"], withinKm: 3 });
    assert.ok(far && far.distanceKm > 3, "a point far from every centroid keeps its real distance, and the caller refuses the match on it");
  }

  // ── 7. Past the trust radius, ONLY the capturing seat's own area reaches — up to 20 km ─────────
  // Owner, 2026-10-29: "Validated · no brick on record how fucken come?" — 204 validated places sat
  // further than 3 km from every dot, at most 17.46 km. Asked, he chose "Rep's own area".
  {
    // Inside the trust radius nothing changes: the 60 m neighbour still wins over the own area's 5.5 km.
    const bila = brick("D17-BILA", "بيلا", "D17", "Kafr El-Sheikh 2", { lat: 31.2, lon: 30.95 });
    const abshan = brick("D16-ABS", "ابشان", "D16", "Kafr El-Sheikh 1", { lat: 31.25, lon: 30.95 });
    const edge = fileBrickForPoint(31.2005, 30.95, [bila, abshan], { areaCodes: ["D16"], ...FILING });
    assert.equal(edge.filed?.brickName, "بيلا", "a brick within 3 km is filed whatever area it is in, exactly as before");
    assert.equal(edge.measured?.brickName, "بيلا", "and the distance recorded is that brick's");

    // A Sohag2 rep at a Girga clinic: no dot within 3 km, so the nearest dot of HIS OWN area is filed.
    const sohag2 = fileBrickForPoint(GIRGA_CLINIC.lat, GIRGA_CLINIC.lon, SOHAG_BRICKS, { areaCodes: ["UE6"], ...FILING });
    assert.equal(sohag2.filed?.brickName, "برديس", "past 3 km the seat's own area's nearest dot within 20 km is the place's brick");
    assert.equal(sohag2.filed?.areaCode, "UE6", "so it is filed in the area the rep works");
    assert.equal(km(sohag2.filed?.distanceKm), 8.49, "and the distance recorded is the real one to the brick that was filed");
    assert.equal(sohag2.measured?.brickId, sohag2.filed?.brickId, "the measured brick IS the filed brick, so the row is evidence for what it names");

    // The same clinic with only جرجا's old dot to go by: 15.27 km, still the own area, still filed.
    const oldDot = fileBrickForPoint(GIRGA_CLINIC.lat, GIRGA_CLINIC.lon, [GIRGA_OLD_DOT, BALSAFOURA], { areaCodes: ["UE6"], ...FILING });
    assert.equal(oldDot.filed?.brickName, "جرجا", "an own-area dot 15 km away is within the reach");
    assert.equal(km(oldDot.filed?.distanceKm), 15.27, "and it is recorded at its true 15.27 km, never rounded into trust");

    // A Sohag1 rep at the same clinic: Sohag2's dots are 8.5 km off, his own area's are 25 km off.
    const sohag1 = fileBrickForPoint(GIRGA_CLINIC.lat, GIRGA_CLINIC.lon, SOHAG_BRICKS, { areaCodes: ["UE5"], ...FILING });
    assert.equal(sohag1.filed, null, "a neighbouring area's dot never reaches, and the own area's 25 km dot is past the reach — nothing is filed");
    assert.equal(sohag1.measured?.brickName, "برديس", "the row still records the nearest dot anywhere, so brick_lookup says none_nearby with the real distance");
    assert.equal(km(sohag1.measured?.distanceKm), 8.49, "at its true distance");
    const reachAt26 = fileBrickForPoint(GIRGA_CLINIC.lat, GIRGA_CLINIC.lon, SOHAG_BRICKS, { areaCodes: ["UE5"], trustKm: 3, reachKm: 26 });
    assert.equal(reachAt26.filed?.brickName, "بلصفورة", "it is the reach that refused بلصفورة, not a missing dot");
    // 🔴 The neighbour's برديس is 8.49 km off and the filed بلصفورة 25.21 km: the row records the
    // FILED brick's distance, never the nearer neighbour's, or it would be evidence for a brick it does not name.
    assert.equal(reachAt26.measured?.brickName, "بلصفورة", "the measured brick is the filed brick, not the nearer neighbour");
    assert.equal(km(reachAt26.measured?.distanceKm), 25.21, "and its distance is the filed brick's own");

    // A seat with no area in the organogram: no own area to reach with, so the old answer stands.
    const vacant = fileBrickForPoint(GIRGA_CLINIC.lat, GIRGA_CLINIC.lon, SOHAG_BRICKS, { areaCodes: [], ...FILING });
    assert.equal(vacant.filed, null, "with no territory nothing past 3 km is filed — the behaviour before the reach");
    assert.equal(vacant.measured?.brickName, "برديس", "and the nearest dot anywhere is still measured");

    // Nothing is invented where there is nothing to file.
    assert.deepEqual(fileBrickForPoint(GIRGA_CLINIC.lat, GIRGA_CLINIC.lon, [], { areaCodes: ["UE6"], ...FILING }), { filed: null, measured: null }, "no centroids, no brick");
    assert.deepEqual(fileBrickForPoint(null, null, SOHAG_BRICKS, { areaCodes: ["UE6"], ...FILING }), { filed: null, measured: null }, "no point, no brick");
  }

  runAddressPicksTheBrickTests();
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// 8. THE CLINIC'S ADDRESS PICKS THE BRICK WHEN IT NAMES ONE OF THE REP'S OWN BRICKS (owner,
// 2026-12-21: "Address picks the brick").
//
// Measured on Mohamed Hamed's Cairo East 1 list (SEAT-AIF-REP-CA3) that evening: three clinics whose
// Google address named one of his bricks were filed in another, because that brick's centre was a
// little nearer. The coordinates and centres below are production's, to six and five decimals.
// ─────────────────────────────────────────────────────────────────────────────────────────────────

const cairoEast = (brickId: string, brickName: string, lat: number, lon: number) => ({
  areaCode: "CA3",
  areaName: "Cairo East 1",
  brickId,
  brickName,
  lat,
  lon,
  regionCode: "CA",
  regionName: "Cairo",
});
const MATAREYA = cairoEast("B11-10", "المطريه", 30.1254, 31.31813);
const AIN_SHAMS_EAST = cairoEast("B11-11", "عين شمس الشرقيه", 30.1301, 31.327);
const AIN_SHAMS_WEST = cairoEast("B11-12", "عين شمس الغربيه", 30.12869, 31.3127);
const ARAB_EL_HESN = cairoEast("B10-8", "عرب الحصن", 30.13095, 31.30412);
const TOMAN_BAY = cairoEast("B10-14", "طومان باى", 30.0999, 31.31178);
const HADAYEK_EL_ZEITOUN = cairoEast("B10-12", "حدائق الزيتون", 30.10589, 31.31048);
const SALIM_EL_AWAL = cairoEast("B10-13", "سليم الأول", 30.11151, 31.31603);
const ZEITOUN = cairoEast("B10-5", "الزيتون", 30.10315, 31.30142);
const AMIRIYA = cairoEast("B184-4", "الأميريه", 30.08406, 31.24861);
const CAIRO_EAST_1 = [MATAREYA, AIN_SHAMS_EAST, AIN_SHAMS_WEST, ARAB_EL_HESN, TOMAN_BAY, HADAYEK_EL_ZEITOUN, SALIM_EL_AWAL, ZEITOUN, AMIRIYA];

function runAddressPicksTheBrickTests() {
  const own = { areaCodes: ["CA3"], ...FILING };
  const file = (at: { lat: number; lon: number }, address: string | null, rule = own) =>
    fileBrickForPoint(at.lat, at.lon, CAIRO_EAST_1, rule, address);

  // ── 8a. The one key: Google's English or Arabic spelling and the brick master's Arabic agree ─────
  for (const [spoken, brickName] of [
    ["Ain Shams Sharkeya", "عين شمس الشرقيه"],
    ["Ein Shams Al Gharbeyah", "عين شمس الغربيه"],
    ["Arab Al Hoson", "عرب الحصن"],
    ["Arab El Hesn", "عرب الحصن"],
    ["tomanbay", "طومان باى"],
    ["Toman Bay", "طومان باى"],
    ["Hadayek El Zeitoun", "حدائق الزيتون"],
    ["Salim Al Awal", "سليم الأول"],
    ["El Matareya", "المطريه"],
    ["عين شمس الشرقية", "عين شمس الشرقيه"],
  ] as const) {
    assert.equal(placeNameKey(spoken), placeNameKey(brickName), `"${spoken}" names ${brickName}`);
  }
  // A part of a place is not the place: North Matareya is not المطريه, East Zeitoun is not الزيتون.
  for (const [spoken, brickName] of [
    ["Al Matareyah Al Bahreyah", "المطريه"],
    ["Al Matareyah Al Gharbeyah", "المطريه"],
    ["El-Zaytoun Sharkeya", "الزيتون"],
    ["الزيتون الشرقية", "الزيتون"],
    ["Al Amireyah Ash Shamaleyah", "الأميريه"],
  ] as const) {
    assert.notEqual(placeNameKey(spoken), placeNameKey(brickName), `"${spoken}" does not name ${brickName}`);
  }

  // ── 8b. Only the neighbourhood is read — never the district, the street, the building or a code ─
  assert.equal(addressNeighbourhood("8 El-Shaheed Ahmed Esmat, Ain Shams Sharkeya, Ain Shams, Cairo Governorate 4540083, Egypt"), "Ain Shams Sharkeya");
  assert.equal(addressNeighbourhood("27a Nasouh, st. , tomanbay, el zaitoon, محافظة القاهرة\u202c 4521157, Egypt"), "tomanbay", "Google's Arabic governorate and its direction marks are read too");
  assert.equal(
    addressNeighbourhood("4836+WQF, Salim Al Awal, الزيتون الشرقية، قسم الزيتون، محافظة القاهرة\u202c 4521151, Egypt"),
    "الزيتون الشرقية",
    "an Arabic comma separates parts, and the street before the neighbourhood is never read",
  );
  assert.equal(
    addressNeighbourhood("Mohamedan Light Hospital (Ain Shams), Shagret Mariem, El Matareya, Cairo Governorate 4533225, Egypt"),
    "Shagret Mariem",
    "a building's name is never read, whatever place it mentions",
  );
  assert.equal(addressNeighbourhood("595J+RP El Marg, Egypt"), null, "no governorate part, no reading: the last part may be a district");
  assert.equal(addressNeighbourhood("Ain Shams, Cairo Governorate, Egypt"), null, "a district alone has no neighbourhood");
  assert.equal(addressNeighbourhood("12 Street, 6th of October, Giza Governorate, Egypt"), null, "a part with a number is never a neighbourhood");
  assert.equal(addressNeighbourhood(null), null);

  // ── 8c. The three clinics, filed where their address says ───────────────────────────────────────
  {
    // Dr. محمود ربيع عصمت: المطريه's centre 514 m, عين شمس الشرقيه's 596 m.
    const at = { lat: 30.129368, lon: 31.32086 };
    const address = "8 El-Shaheed Ahmed Esmat, Ain Shams Sharkeya, Ain Shams, Cairo Governorate 4540083, Egypt";
    assert.equal(file(at, null).filed?.brickName, "المطريه", "the defect: without the address the nearer centre wins");
    const named = file(at, address);
    assert.equal(named.filed?.brickName, "عين شمس الشرقيه", "the address names Ain Shams East, so he is filed there");
    assert.equal(named.filed?.areaCode, "CA3", "in his own area");
    assert.equal(named.measured?.brickId, named.filed?.brickId, "and the distance recorded is the filed brick's own");
    assert.equal(km(named.filed?.distanceKm), 0.6, "596 m, never the nearer centre's 514 m");
  }
  {
    const at = { lat: 30.13364, lon: 31.310889 };
    const address = "48M6+G7G, Arab Al Hoson, El Matareya, Cairo Governorate, Egypt";
    assert.equal(file(at, null).filed?.brickName, "عين شمس الغربيه");
    assert.equal(file(at, address).filed?.brickName, "عرب الحصن", "Arab Al Hoson is عرب الحصن, 716 m away, over Ain Shams West's 577 m");
  }
  {
    const at = { lat: 30.104226, lon: 31.314492 };
    const address = "27a Nasouh, st. , tomanbay, el zaitoon, محافظة القاهرة\u202c 4521157, Egypt";
    assert.equal(file(at, null).filed?.brickName, "حدائق الزيتون");
    assert.equal(file(at, address).filed?.brickName, "طومان باى", "a typed-together \"tomanbay\" still names طومان باى");
  }

  // ── 8d. What the address does NOT settle stays with the nearest centre ──────────────────────────
  {
    // Toman Bay's own clinics: the neighbourhood is East Zeitoun, a part of town no brick is named.
    const tomanBayClinic = { lat: 30.101902, lon: 31.311482 };
    assert.equal(
      file(tomanBayClinic, "20 El-Aziz Bellah, El-Zaytoun Sharkeya, Zeitoun, Cairo Governorate 4521152, Egypt").filed?.brickName,
      "طومان باى",
      "the district \"Zeitoun\" is never read, so 21 Toman Bay clinics are not pulled into الزيتون",
    );
    // The building on Salim Al Awal street: the street shares سليم الأول's name and is never read.
    const salimBuilding = { lat: 30.104826, lon: 31.31181 };
    assert.equal(
      file(salimBuilding, "4836+WQF, Salim Al Awal, الزيتون الشرقية، قسم الزيتون، محافظة القاهرة\u202c 4521151, Egypt").filed?.brickName,
      "حدائق الزيتون",
      "a street is not a neighbourhood",
    );
    // North Matareya is not المطريه; the church clinic keeps the nearer centre.
    const church = { lat: 30.121523, lon: 31.31075 };
    assert.equal(
      file(church, "48C6+M8F, Al Kanisa Al Qebtiah, Al Matareyah Al Bahreyah, El Matareya, Cairo Governorate 4533190, Egypt").filed?.brickName,
      "عين شمس الغربيه",
      "a part of Matareya does not name المطريه",
    );
    // The hospital whose own name says "(Ain Shams)".
    const hospital = { lat: 30.126824, lon: 31.307975 };
    assert.equal(
      file(hospital, "Mohamedan Light Hospital (Ain Shams), Shagret Mariem, El Matareya, Cairo Governorate 4533225, Egypt").filed?.brickName,
      "عين شمس الغربيه",
    );
    // The address agrees with the nearest centre: nothing changes.
    const agrees = { lat: 30.132296, lon: 31.31399 };
    assert.equal(file(agrees, "48J7+WJJ, Ezzat Basha, Ein Shams Al Gharbeyah, من، Cairo Governorate, Egypt").filed?.brickName, "عين شمس الغربيه");
  }

  // ── 8e. Only the seat's OWN area is named into, and only within its reach ───────────────────────
  {
    const at = { lat: 30.129368, lon: 31.32086 };
    const address = "8 El-Shaheed Ahmed Esmat, Ain Shams Sharkeya, Ain Shams, Cairo Governorate 4540083, Egypt";
    // A rep of another area at the same door: the address names a CA3 brick, which is not his.
    const neighbour = fileBrickForPoint(at.lat, at.lon, CAIRO_EAST_1, { areaCodes: ["CA2"], ...FILING }, address);
    assert.equal(neighbour.filed?.brickName, "المطريه", "a neighbouring area's brick is never named into — the nearest centre stands");
    const vacant = fileBrickForPoint(at.lat, at.lon, CAIRO_EAST_1, { areaCodes: [], ...FILING }, address);
    assert.equal(vacant.filed?.brickName, "المطريه", "a seat with no area names nothing");
    // The same name 30 km away is a namesake, past the reach.
    const farNamesake = cairoEast("FAR-1", "عين شمس الشرقيه", 30.4, 31.32);
    const far = fileBrickForPoint(at.lat, at.lon, [MATAREYA, farNamesake], own, address);
    assert.equal(far.filed?.brickName, "المطريه", "a brick named by the address but past the reach is not filed");
    // Two of the seat's bricks with one spoken name are never told apart by a guess.
    const twin = cairoEast("B11-11-B", "عين شمس الشرقيه - القاهرة شرق 1", 30.131, 31.328);
    const twins = fileBrickForPoint(at.lat, at.lon, [MATAREYA, AIN_SHAMS_EAST, twin], own, address);
    assert.equal(twins.filed?.brickName, "المطريه", "two bricks the address could mean: the nearest centre decides, as before");
    assert.equal(brickNamedByAddress(address, [AIN_SHAMS_EAST, twin]), null);
    assert.equal(brickNamedByAddress(address, [AIN_SHAMS_EAST])?.brickId, "B11-11");
  }

  runTheRefileGuardTests();
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// 9. THE THREE GUARDS THE 21 DEC 2026 RE-FILE FOUND. Its dry run planned 265 places and 8 venues; the
// company's own pharmacy filing contradicted four groups, and every move past 3 km was a namesake or
// a misplaced dot. Real production points, addresses and centres.
// ─────────────────────────────────────────────────────────────────────────────────────────────────

const brickOf = (areaCode: string, brickId: string, brickName: string, lat: number, lon: number) => ({
  areaCode,
  areaName: areaCode,
  brickId,
  brickName,
  lat,
  lon,
  regionCode: areaCode.slice(0, 2),
  regionName: areaCode.slice(0, 2),
});

function runTheRefileGuardTests() {
  // ── 9a. A governorate Google writes twice is taken off with the governorate part ────────────────
  {
    const address = "92 Ahmed Oraby, Shubra Al Kheimah, القليوبية، Al-Qalyubia Governorate 6215255, Egypt";
    assert.equal(addressNeighbourhood(address), null, "the district is Shubra Al Kheimah and the part before it a house number");
    const SHUBRA = brickOf("CA6", "B38-56", "شبرا الخيمه", 30.123385, 31.260929);
    const BIGAM = brickOf("CA6", "B38-59", "بيجام", 30.133225, 31.246965);
    const filed = fileBrickForPoint(30.1285320568664, 31.2509893732049, [SHUBRA, BIGAM], { areaCodes: ["CA6"], ...FILING }, address).filed;
    assert.equal(filed?.brickName, "بيجام", "the بيجام clinic stays where its nearer centre puts it, never read into شبرا الخيمه");
    // A governorate named after its capital is never taken off: there the bare name IS the district.
    assert.equal(addressNeighbourhood("55 ش Al Nadi, فيصل, Al Giza, Giza Governorate 3546350, Egypt"), "فيصل");
    // "Menouf" is a district of Monufia and shares the governorate's consonants: spelling decides
    // (a made-up address of the real shape).
    assert.equal(addressNeighbourhood("Al Bajour Road, Kafr El Sheikh Shehata, Menouf, Monufia Governorate, Egypt"), "Kafr El Sheikh Shehata");
  }

  // ── 9b. A brick whose Google name covers more than the brick is never named ─────────────────────
  {
    // Google calls Tima's own El-Geish street "Salamoun"; the company files that street in طما.
    const TIMA = brickOf("UE5", "B137-18", "طما", 26.9080249, 31.4337748);
    const SALAMOUN = brickOf("UE5", "B164-4", "سلامون", 26.9063627, 31.4284756);
    const address = "WC3P+V5C, El-Geish St, Salamoun, Tima, Sohag Governorate 1767102, Egypt";
    assert.equal(addressNeighbourhood(address), "Salamoun", "the address does name سلامون");
    assert.equal(placeNameKey("Salamoun"), placeNameKey("سلامون"));
    const tima = fileBrickForPoint(26.9048713, 31.4353859, [TIMA, SALAMOUN], { areaCodes: ["UE5"], ...FILING }, address).filed;
    assert.equal(tima?.brickName, "طما", "the Tima doctor stays in طما, 390 m off, never moved to سلامون");
    assert.equal(brickNamedByAddress(address, [TIMA, SALAMOUN]), null);
    // بيجام and ميت يزيد: the company files most pharmacies carrying their name in the other brick.
    const SHUBRA = brickOf("CA6", "B38-56", "شبرا الخيمه", 30.123385, 31.260929);
    const BIGAM = brickOf("CA6", "B38-59", "بيجام", 30.133225, 31.246965);
    const begam = "4 El-Sherbiny, Begam, Shubra El Kheima 1, Al-Qalyubia Governorate, Egypt";
    assert.equal(fileBrickForPoint(30.1235858, 31.2508798, [SHUBRA, BIGAM], { areaCodes: ["CA6"], ...FILING }, begam).filed?.brickName, "شبرا الخيمه");
    for (const id of ["B164-4", "B38-59", "B211-11"]) assert.ok(GOOGLE_NAME_WIDER_THAN_BRICK.has(id), `${id} is on the list`);
    assert.equal(GOOGLE_NAME_WIDER_THAN_BRICK.size, 3, "a brick joins the list only on the company's own filing, measured");
  }

  // ── 9c. Where a brick is trusted at the point, the named brick must be within the trust radius ──
  {
    // "Al Munib, Abu El Numrus" is a village, not Giza's المنيب, whose centre is 8.1 km off.
    const MANAWAT = brickOf("GZ1", "B43-24", "المنوات", 29.921189, 31.236882);
    const MONEEB = brickOf("GZ1", "B40-18", "المنيب", 29.986506, 31.201102);
    const munib = "W6GW+4WV, Al Munib, Abu El Numrus, Giza Governorate 3376701, Egypt";
    const filed = fileBrickForPoint(29.9255049, 31.247353, [MANAWAT, MONEEB], { areaCodes: ["GZ1"], ...FILING }, munib).filed;
    assert.equal(filed?.brickName, "المنوات", "the clinic 1.1 km from المنوات is never pulled 8 km to a namesake");
    assert.equal(brickNamedByAddress(munib, [MANAWAT, MONEEB])?.brickId, "B40-18", "the name alone would have moved it — the distance is what holds it");
    // "Senbo, El Qusiya" for clinics 90 m from القوصيه's centre, 6.2 km from صنبوة's.
    const QUSIYA = brickOf("UE3", "B133-12", "القوصيه", 27.4393423, 30.8172156);
    const SANABU = brickOf("UE3", "B133-13", "صنبوة", 27.489752, 30.792256);
    const senbo = "CRQ8+QCG، العصاره، Senbo, El Qusiya, Assiut Governorate 2135625, Egypt";
    assert.equal(fileBrickForPoint(27.4387636, 30.8165814, [QUSIYA, SANABU], { areaCodes: ["UE3"], ...FILING }, senbo).filed?.brickName, "القوصيه");
    // With no brick trusted at the point, the rural reach still lets the address choose.
    const ruralNearest = brickOf("UE3", "R-1", "القوصيه", 27.4, 30.7);
    const ruralNamed = brickOf("UE3", "R-2", "صنبوة", 27.3, 30.7);
    const ruralRule = { areaCodes: ["UE3"], ...FILING };
    assert.equal(fileBrickForPoint(27.42, 30.75, [ruralNearest, ruralNamed], ruralRule).filed?.brickName, "القوصيه", "without the address the nearer own-area brick, 5.4 km");
    const rural = fileBrickForPoint(27.42, 30.75, [ruralNearest, ruralNamed], ruralRule, senbo);
    assert.ok((rural.filed?.distanceKm ?? 0) > 3, "no brick within 3 km here");
    assert.equal(rural.filed?.brickName, "صنبوة", "past the trust radius the address names within the own-area reach, as before");
  }
}
