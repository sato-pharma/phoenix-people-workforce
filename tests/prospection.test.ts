import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { areaBox, buildProspects, kmBetween, ourListsMatcher, ownBrick, PROSPECT_REACH_KM, type ListedCustomer, type ProspectBrick } from "@/lib/prospection/match";
import { egyptPhone, OPEN_PLACE_SAME_POINT_MOST, sortOpenPlace, sortOpenPlaces, type OpenPlaceRow } from "@/lib/prospection/open-places";
import { LINE_SPECIALITIES, phoneText, PROSPECT_KIND_COLOUR, releaseMonth, type ProspectRow } from "@/lib/prospection/rules";

import { stripComments } from "./support/comment-strip.ts";

/**
 * Prospection (owner, 25 Dec 2026): a map of the hospitals, clinics and doctors in a rep's own area, from the free open
 * map ("Open map only"), with nobody who is on any of our reps' lists ("I want the doctors not in our reps list").
 * Every name here is made up.
 */
const open = (name: string, more: Partial<OpenPlaceRow> = {}): OpenPlaceRow => ({ address: null, category: "doctor", confidence: 0.9, id: name, lat: 30, lon: 31, name, phones: null, town: null, ...more });
const what = (name: string, category = "doctor") => {
  const place = sortOpenPlace(open(name, { category }));
  return place && [place.kind, place.speciality];
};

/** A point this many metres north of the test's centre. */
const north = (metres: number) => ({ lat: 30 + metres / 111_320, lon: 31 });
const place = (name: string, metres: number, more: Partial<ProspectRow> = {}): ProspectRow => ({ address: null, id: name, kind: "doctor", name, phone: null, release: "2026-12-16.0", speciality: null, ...north(metres), ...more });
const listed = (name: string, metres: number | null, more: Partial<ListedCustomer> = {}): ListedCustomer => ({ building: false, name, points: metres === null ? [] : [north(metres)], speciality: null, ...more });
const brick = (areaCode: string, metres: number, brickName = `Brick of ${areaCode}`): ProspectBrick => ({ areaCode, brickName, ...north(metres) });

function sorting() {
  // The name decides what a place is and what it treats; the map's own tag is asked only when the name is silent.
  assert.deepEqual(what("دكتور سمير فاروق طب الأطفال", "dentist"), ["doctor", "Pediatrics"]);
  assert.deepEqual(what("مستشفى دكتور يسري"), ["hospital", null]);
  assert.deepEqual(what("عيادة دكتور سمير بمستشفى السلام"), ["doctor", null]);
  assert.deepEqual(what("مركز النور الطبي", "medical_center"), ["clinic", null]);
  assert.deepEqual(what("Dr. Samir Farouk", "pediatrician"), ["doctor", "Pediatrics"]);
  assert.deepEqual(what("دكتور سمير فاروق جراحة المخ والأعصاب"), ["doctor", "Neuro Surgery"], "a surgeon of the brain is not a neurologist");
  assert.deepEqual(what("دكتور سمير فاروق مخ واعصاب اطفال"), ["doctor", "Neuropedia"]);
  assert.deepEqual(what("دكتور سمير فاروق باطنة وقلب"), ["doctor", "Internal Medicine"], "the first speciality named is his");
  assert.deepEqual(what("دكتور سمير فاروق جراحة مسالك"), ["doctor", "Urology"], "the broad word is asked last");

  // 🔴 What no line of ours visits never enters the table.
  for (const name of ["صيدلية سمير", "معمل النور للتحاليل", "دكتور سمير لطب الأسنان", "دكتور سمير جلدية وتجميل", "مركز سمير للعلاج الطبيعي", "دكتور سمير نساء وتوليد", "مركز النور للعيون", "عيادة سمير البيطرية", "Smile Dental Clinic", "Alpha Lab"])
    assert.equal(what(name), null, `${name} is not for a rep`);
  assert.equal(what("Dr. Samir Farouk", "dentist"), null, "a silent name leaves the tag to rule it out");
  assert.equal(what("مركز طبي"), null, "a name that names nobody");
  assert.equal(sortOpenPlace(open("دكتور سمير فاروق", { confidence: 0.4 })), null, "the map itself doubts it");

  assert.deepEqual([egyptPhone(["+20 127 000 0001"]), egyptPhone(["+20233000001"]), egyptPhone(["+966500000001", "01000000001"]), egyptPhone(["+966500000001"]), egyptPhone(null)], ["01270000001", "0233000001", "01000000001", null, null]);

  // A town's own pin is nobody's door, and a place listed twice is one pin, the surer.
  const crowd = Array.from({ length: OPEN_PLACE_SAME_POINT_MOST + 1 }, (_, index) => open(`دكتور سمير فاروق ${"ابتثجحخد"[index]}${"ابتثجحخد"[index]}`));
  assert.equal(sortOpenPlaces(crowd).length, 0);
  assert.equal(sortOpenPlaces(crowd.slice(1)).length, OPEN_PLACE_SAME_POINT_MOST);
  const twice = [open("د. سمير فاروق", { confidence: 0.6, id: "a" }), open("دكتور سمير فاروق", { id: "b", ...north(200) }), open("دكتور سمير فاروق", { id: "c", ...north(2_000) })];
  assert.deepEqual(sortOpenPlaces(twice).map((kept) => kept.id), ["b", "c"]);
}

function ownArea() {
  const bricks = [brick("A", 0), brick("B", 10_000)];
  assert.equal(ownBrick(north(4_000), bricks, "A")?.brickName, "Brick of A");
  assert.equal(ownBrick(north(6_000), bricks, "A"), null, "🔴 nearer another area's brick is that area's place");
  assert.equal(ownBrick(north(-(PROSPECT_REACH_KM + 1) * 1000), bricks, "A"), null, "past the reach is nobody's visit");
  assert.equal(ownBrick(north(3_000), [brick("B", 0), brick("A", 0)], "A")?.areaCode, "A", "bricks sharing a town's point count for each");
  const box = areaBox(bricks, "A");
  assert.ok(box && box.south < 30 && box.north > 30 && Math.abs(kmBetween({ lat: box.south, lon: 31 }, { lat: 30, lon: 31 }) - PROSPECT_REACH_KM) < 0.1);
  assert.equal(areaBox(bricks, "C"), null);
}

function nobodyWeHave() {
  const onList = (customer: ListedCustomer, candidate: ProspectRow) => ourListsMatcher([customer])(candidate);

  // His whole name is him anywhere in the town; two of his names are him only at his own door.
  assert.equal(onList(listed("سمير فاروق حامد", 0), place("دكتور سمير فاروق حامد اطفال", 2_500)), true);
  assert.equal(onList(listed("سمير فاروق حامد", 0), place("دكتور سمير فاروق حامد", 5_000)), false, "another town");
  assert.equal(onList(listed("سمير فاروق حامد", 0), place("دكتور سمير حامد", 300)), true, "the open map often drops the middle name");
  assert.equal(onList(listed("سمير فاروق حامد", 0), place("دكتور سمير حامد", 1_500)), false);
  assert.equal(onList(listed("Samir Farouk Hamed", 0), place("دكتور سمير فاروق حامد", 200)), true, "written in the other script");
  assert.equal(onList(listed("سمير فاروق حامد", 0, { speciality: "Pediatrics" }), place("دكتور سمير حامد", 300, { speciality: "Chest" })), false, "two names alone, and he treats something else");

  // 🔴 "محمد محمد" is not two of his names when the list says one of them, and names count in their own order.
  assert.equal(onList(listed("محمد سمير حامد", 0), place("دكتور محمد محمد جلال", 100)), false, "one name, met once");
  assert.equal(onList(listed("سمير فاروق حامد", 0), place("دكتور حامد سمير", 100)), false, "another man, his names the other way round");

  // Not validated yet, so with no place: his whole name in a row, or nothing.
  assert.equal(onList(listed("سمير فاروق", null), place("عيادة دكتور سمير فاروق", 0)), true);
  assert.equal(onList(listed("سمير فاروق", null), place("دكتور سمير عادل فاروق", 0)), false);

  // A hospital is a building: the same spot whatever each calls it, or its own words a little farther.
  const hospital = listed("مستشفى النخيل التخصصي", 0, { building: true });
  assert.equal(onList(hospital, place("مستشفى السلام", 60, { kind: "hospital" })), true);
  assert.equal(onList(hospital, place("Palm Hospital", 300, { kind: "hospital" })), false);
  assert.equal(onList(hospital, place("مستشفى النخيل", 400, { kind: "hospital" })), true);
  assert.equal(onList(hospital, place("مستشفى النخيل", 900, { kind: "hospital" })), false);
  assert.equal(onList(hospital, place("دكتور سمير فاروق", 60)), false, "🔴 a doctor beside our hospital is still somebody new");
  assert.equal(onList(listed("سمير فاروق حامد", 0), place("مستشفى سمير فاروق حامد", 300, { kind: "hospital" })), false, "a hospital that carries his name is not him");
}

function wholeArea() {
  const built = buildProspects({
    areaCode: "A",
    bricks: [brick("A", 0), brick("B", 10_000)],
    customers: [listed("سمير فاروق حامد", 0)],
    lineCode: "pedia",
    places: [place("دكتور سمير فاروق حامد", 100), place("دكتور عادل منصور اطفال", 200, { speciality: "Pediatrics" }), place("دكتور عادل زكي مسالك", 300, { speciality: "Urology" }), place("دكتور هاني زكي", 400), place("دكتور هاني رشدي", 9_000)],
  });
  assert.equal(built.onOurLists, 1);
  assert.deepEqual(built.places.map((entry) => [entry.name, entry.brick, entry.fits]), [
    ["دكتور عادل منصور اطفال", "Brick of A", true],
    ["دكتور عادل زكي مسالك", "Brick of A", false],
    ["دكتور هاني زكي", "Brick of A", true],
  ]);
  assert.ok(built.places.every((entry) => !("release" in entry)));
  for (const line of ["anti_infective", "cns", "pedia"]) assert.ok(LINE_SPECIALITIES[line].length > 5, `${line} says what it visits`);
  assert.deepEqual([releaseMonth("2026-12-16.0"), phoneText("01270000001"), phoneText("0233000001"), phoneText("0453000001")], ["December 2026", "0127 000 0001", "02 3300 0001", "045 3000001"]);
}

function theDoorAndTheReader() {
  // Whoever My map opens for, on both pages, before anything is read.
  for (const file of ["app/employee-portals/prospection/page.tsx", "app/(admin)/admin/phoenix-crm/prospection/page.tsx"]) {
    const page = stripComments(readFileSync(file, "utf8"));
    const gate = page.search(/if \(!viewer \|\| !canReadMyMap\(viewer\)\) redirect\(/);
    assert.ok(gate > page.indexOf('canAccess(access, "phoenix_crm", "read")') && gate < page.indexOf("await loadProspection("), `${file} turns away anyone the gate refuses`);
  }
  for (const [file, row] of [
    ["src/components/employee-portal/employee-portal-layout.tsx", 'showMyMapTab ? [{ href: "/employee-portals/prospection"'],
    ["src/components/employee-portal/employee-portal-nav-registry.ts", 'href: "/employee-portals/prospection", icon: UserSearch, flags: ["showMyMapTab"]'],
    ["src/lib/employee-portal/sidebar-rows.ts", 'href: "/employee-portals/prospection", label: "Prospection"'],
  ] as const)
    assert.ok(readFileSync(file, "utf8").includes(row), `${file} carries the row under My map's own flag`);

  // 🔴 Every line's list of that area is read, validated or waiting, and it is read only to leave people out.
  const server = stripComments(readFileSync("src/lib/prospection/server.ts", "utf8"));
  assert.match(server, /\.in\("status", \["active", "pending"\]\)\.neq\("list_type", "Pharmacy"\)/);
  assert.match(server, /entry\.tier === TERRITORY_TIER && seat\.areaCode && entry\.areaCode === seat\.areaCode/);
  assert.match(server, /readOurLists\(seatsOfArea\(viewer, seat\)/);
  assert.ok(!/\.(?:insert|update|upsert|delete)\(/.test(server), "opening the page writes nothing");
  for (const file of ["src/components/prospection/prospection-screen.tsx", "src/components/prospection/prospect-parts.tsx"]) {
    const screen = stripComments(readFileSync(file, "utf8"));
    assert.ok(!/fetch\(|sendBeacon|getCurrentPosition|watchPosition/.test(screen), `${file} sends nothing about who looked at what`);
  }

  // A card's edge, its square and its pin are one colour, in the dark theme too.
  const parts = readFileSync("src/components/prospection/prospect-parts.tsx", "utf8");
  for (const [kind, colour] of Object.entries(PROSPECT_KIND_COLOUR)) assert.ok(parts.includes(`${kind}: "border-l-[${colour}]"`), `${kind} wears its pin's colour`);

  // The table is ours to read on the server only.
  const migration = readFileSync("supabase/migrations/20261225175133_prospect_places.sql", "utf8");
  assert.match(migration, /enable row level security/);
  assert.match(migration, /revoke all on table public\.prospect_places from public, anon, authenticated/);
  assert.match(migration, /revoke execute on function public\.prospect_places_within\([^)]*\) from public, anon, authenticated/);
}

export function runProspectionTests() {
  sorting();
  ownArea();
  nobodyWeHave();
  wholeArea();
  theDoorAndTheReader();
}
