import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import ExcelJS from "exceljs";

import { phoenixRoles } from "@/lib/auth/permissions";
import { buildOrgIndex, type OrgSeat } from "@/lib/phoenix-crm/scope";
import type { PhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { nameFinder, samePersonNameWord } from "@/lib/phoenix-crm/signboard-name-spelling";
import { doctorFullNameProblem } from "@/lib/phoenix-crm/pm-name-rules";
import { DOCTOR_SPECIALITIES } from "@/lib/phoenix-crm/speciality-list";
import { areaMark, type AreaPolygon } from "@/lib/prospection/area-marks";
import { canReadProspection, marketerReach } from "@/lib/prospection/audience";
import { buildPhoenixTableWorkbook } from "@/lib/export/table-workbook";
import { prospectSheet } from "@/lib/prospection/export-sheet";
import { doctorNameOnMap, newCustomerStart } from "@/lib/prospection/new-customer-start";
import { prospectAddHref, readProspectHandOff, writeProspectHandOff, type ProspectHandOff } from "@/lib/prospection/hand-off";
import { areaBox, buildProspects, kmBetween, ourListsMatcher, ownBrick, PROSPECT_REACH_KM, withoutStrays, type ListedCustomer, type ProspectBrick } from "@/lib/prospection/match";
import { egyptPhone, OPEN_PLACE_SAME_POINT_MOST, sortOpenPlace, sortOpenPlaces, type OpenPlaceRow, type ProvenAnswer } from "@/lib/prospection/open-places";
import { isUnproven, LINE_SPECIALITIES, lineVisits, phoneText, PROSPECT_KIND_COLOUR, PROSPECT_KINDS, releaseMonth, type Prospect, type ProspectRow } from "@/lib/prospection/rules";
import { areasOf, marksOf, pickScope, prospectScopes, seatsCovering, type LineArea } from "@/lib/prospection/scopes";

import { stripComments } from "./support/comment-strip.ts";

/**
 * Prospection (owner, 25 Dec 2026): a map of the hospitals, clinics and doctors in a rep's own area, from the free open
 * map ("Open map only"), with nobody who is on any of our reps' lists ("I want the doctors not in our reps list"). Each
 * line sees only the specialities it visits, and the area is marked: a rep's own, a district manager's whole region.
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
const brick = (areaCode: string, metres: number, brickName = `Brick of ${areaCode}`): ProspectBrick => ({ areaCode, areaName: `Area ${areaCode}`, brickName, ...north(metres) });
const only = (...codes: string[]) => new Set(codes);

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

  // 🔴 The speciality decides who sees him, so an endoscope never makes an ear surgeon or a urologist a gastroenterologist.
  assert.deepEqual(["عيادة دكتور سمير لجراحات ومناظير الأذن والأنف", "دكتور سمير مناظير المسالك البولية", "دكتور سمير الجراحة العامة والمناظير", "مركز النور للمناظير", "دكتور سمير جراحة الأوعية الدموية والقدم السكري"].map((name) => what(name)?.[1]), ["ENT", "Urology", "General Surgery", "Gastroenterologist", "Vascular Surgery"]);

  // A hospital named for one speciality is that line's; one named for two, or for what every line visits, is everybody's.
  assert.deepEqual(["مستشفى النور للأطفال", "مستشفى الصحة النفسية", "مستشفى الكلى والمسالك", "مستشفى الحميات", "مستشفى النور باطنة واطفال"].map((name) => what(name)?.[1]), ["Pediatrics", "Psychiatry", "Urology", null, null]);

  // 🔴 What no line of ours visits never enters the table.
  for (const name of ["صيدلية سمير", "معمل النور للتحاليل", "دكتور سمير لطب الأسنان", "دكتور سمير جلدية وتجميل", "مركز سمير للعلاج الطبيعي", "دكتور سمير نساء وتوليد", "مركز النور للعيون", "عيادة سمير البيطرية", "Smile Dental Clinic", "Alpha Lab", "Plastic Surgery Clinic", "مركز النور للخصوبة وأطفال الأنابيب"])
    assert.equal(what(name), null, `${name} is not for a rep`);
  assert.equal(what("Dr. Samir Farouk", "dentist"), null, "a silent name leaves the tag to rule it out");
  assert.equal(what("مركز طبي"), null, "a name that names nobody");
  assert.equal(what("سمير للمطابخ والأثاث", "doctors_office"), null, "🔴 the map's tag alone makes nobody a doctor");
  assert.deepEqual(what("سمير فاروق أنف وأذن"), ["doctor", "ENT"], "his own name saying what he treats does");
  assert.equal(sortOpenPlace(open("دكتور سمير فاروق", { confidence: 0.4 })), null, "the map itself doubts it");

  // 🔒 A silent name is looked up, never shown as "not stated" (owner, 28 Dec 2026): what was proven of him by his map id
  // comes first, then his own email and website, and the name still decides before either.
  const silent = (more: Partial<OpenPlaceRow>, answer?: ProvenAnswer, name = "دكتور سمير فاروق") => {
    const sorted = sortOpenPlace(open(name, { id: "p", ...more }), answer ? { p: answer } : {});
    return sorted && [sorted.kind, sorted.speciality];
  };
  assert.deepEqual([silent({}, "ENT"), silent({}, "not_for_us"), silent({ category: "dentist" }, "Chest")], [["doctor", "ENT"], null, ["doctor", "Chest"]], "what was proven beats the map's tag");
  assert.deepEqual(silent({}, "Chest", "دكتور سمير فاروق أطفال"), ["doctor", "Pediatrics"], "his own name beats what was looked up");
  assert.deepEqual([silent({ websites: ["http://samir.dentalclinic.com/"] }), silent({ emails: ["samir.neurosurgery@example.com"] }), silent({ emails: ["president.europe.center@example.com"] })], [null, ["doctor", "Neuro Surgery"], ["doctor", null]], "a short word inside another says nothing");
  assert.deepEqual([what("مركز سمير للحقن المجهري والمناظير"), what("Samir Dental Clinic"), what("بنك الدم مستشفى النور")], [null, null, null], "🔴 an IVF centre with an endoscope is no gastroenterologist");
  assert.deepEqual([what("دكتور سمير فاروق قلب والحالات الحرجة")?.[1], what("وحدة الحالات الحرجة د سمير فاروق")], ["Cardiology", null], "critical care rules out only a name that says nothing else");
  // A clinic is a general one when its name says so or it was proven; one that says nothing is nobody's visit.
  assert.deepEqual([what("عيادات النور التخصصية"), what("Alpha Clinic"), silent({}, "several", "Alpha Clinic"), silent({}, "Urology", "Alpha Clinic"), silent({}, "several")], [["clinic", null], null, ["clinic", null], ["clinic", "Urology"], ["clinic", null]]);
  // The file holds map ids and answers alone: this repository is public.
  const proven = Object.entries(JSON.parse(readFileSync("scripts/prospect-places/proven-specialities.json", "utf8")) as Record<string, string>);
  assert.ok(proven.length > 300);
  for (const [id, answer] of proven) assert.ok(/^[0-9a-f-]{36}$/.test(id) && (answer === "several" || answer === "not_for_us" || (DOCTOR_SPECIALITIES as readonly string[]).includes(answer)), `${id}: ${answer}`);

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
  assert.equal(ownBrick(north(4_000), bricks, only("A"))?.brickName, "Brick of A");
  assert.equal(ownBrick(north(6_000), bricks, only("A")), null, "🔴 nearer another area's brick is that area's place");
  assert.equal(ownBrick(north(-(PROSPECT_REACH_KM + 1) * 1000), bricks, only("A")), null, "past the reach is nobody's visit");
  assert.equal(ownBrick(north(3_000), [brick("B", 0), brick("A", 0)], only("A"))?.areaCode, "A", "bricks sharing a town's point count for each");
  const box = areaBox(bricks, only("A"));
  assert.ok(box && box.south < 30 && box.north > 30 && Math.abs(kmBetween({ lat: box.south, lon: 31 }, { lat: 30, lon: 31 }) - PROSPECT_REACH_KM) < 0.1);
  assert.equal(areaBox(bricks, only("C")), null);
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

  // The prepared list answers exactly as asking name by name does.
  const names = ["سمير", "سامير", "الشريف", "شريف", "عبدالرحمن", "محمد", "محمود", "Sayed", "Saeed", "Elsherif", "Samir", "Mohamed"];
  const find = nameFinder(names);
  for (const word of [...names, "Abdelrahman", "Sherif", "Mahmoud", "سيد", "حامد"]) assert.deepEqual(find(word).sort(), names.filter((name) => samePersonNameWord(name, word)).sort(), word);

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
    areas: only("A"),
    bricks: [brick("A", 0), brick("B", 10_000)],
    customers: [listed("سمير فاروق حامد", 0)],
    lineCode: "pedia",
    places: [place("دكتور سمير فاروق حامد", 100, { speciality: "Pediatrics" }), place("دكتور عادل منصور اطفال", 200, { speciality: "Pediatrics" }), place("دكتور عادل زكي مسالك", 300, { speciality: "Urology" }), place("دكتور هاني زكي", 400), place("مركز النور الطبي", 500, { kind: "clinic" }), place("دكتور هاني رشدي", 9_000)],
  });
  assert.equal(built.onOurLists, 1);
  // 🔴 A urologist is no Pedia visit, so he never leaves the server for a Pedia rep; nor does a doctor nobody has proven. A general clinic is everybody's.
  assert.deepEqual(built.places.map((entry) => [entry.name, entry.brick, entry.area, isUnproven(entry)]), [
    ["دكتور عادل منصور اطفال", "Brick of A", null, false],
    ["مركز النور الطبي", "Brick of A", null, false],
  ]);
  assert.ok(built.places.every((entry) => !("release" in entry)));
  assert.deepEqual(["pedia", "cns", "anti_infective"].map((line) => [lineVisits(line, "Pediatrics"), lineVisits(line, "Psychiatry"), lineVisits(line, "Urology"), lineVisits(line, "Cardiology"), lineVisits(line, null)]), [
    [true, false, false, false, true],
    [false, true, false, false, true],
    [false, false, true, false, true],
  ]);
  assert.equal(lineVisits(null, "Pediatrics"), false, "a line nobody wrote down is shown no speciality, never all of them");
  assert.ok(Object.values(LINE_SPECIALITIES).every((list) => list.includes("ENT") && list.includes("Internal Medicine")));
  assert.deepEqual([releaseMonth("2026-12-16.0"), phoneText("01270000001"), phoneText("0233000001"), phoneText("0453000001")], ["December 2026", "0127 000 0001", "02 3300 0001", "045 3000001"]);
}

function theDoorAndTheReader() {
  // My map's readers and the marketers in the portal, My map's alone in the admin shell, before anything is read.
  for (const [file, reader] of [["app/employee-portals/prospection/page.tsx", "canReadProspection"], ["app/(admin)/admin/phoenix-crm/prospection/page.tsx", "canReadMyMap"]]) {
    const page = stripComments(readFileSync(file, "utf8"));
    const gate = page.indexOf(`if (!viewer || !${reader}(viewer)) redirect(`);
    assert.ok(gate > page.indexOf('canAccess(access, "phoenix_crm", "read")') && gate < page.indexOf("await loadProspection("), `${file} turns away anyone the gate refuses`);
  }
  for (const [file, row] of [
    ["src/components/employee-portal/employee-portal-layout.tsx", 'showProspectionTab ? [{ href: "/employee-portals/prospection"'],
    ["src/components/employee-portal/employee-portal-nav-registry.ts", 'href: "/employee-portals/prospection", icon: UserSearch, flags: ["showProspectionTab"]'],
    ["src/lib/employee-portal/sidebar-rows.ts", 'href: "/employee-portals/prospection", label: "Prospection"'],
    ["src/lib/employee-portal/navigation.ts", "showProspectionTab: hasProspection === true"],
    ["src/lib/phoenix-crm/server/sidebar-entries.ts", "prospection: canReadProspection(viewer)"],
  ] as const)
    assert.ok(readFileSync(file, "utf8").includes(row), `${file} carries the row under the page's own gate`);

  // The marketers (owner, 27 Dec 2026): the Marketing Manager every line, a Product or Group Product Manager his own.
  const reader = (role: string) => ({ basis: null, managerSeats: [], ownTerritories: [], role, scopeTerritories: [] }) as unknown as PhoenixCrmViewer;
  assert.deepEqual(
    phoenixRoles.filter((role) => canReadProspection(reader(role))).map((role) => [role, marketerReach(reader(role))]).sort(),
    [["Group Product Manager", "line"], ["Marketing Manager", "company"], ["Product Manager", "line"]],
    "🔴 with no territory and no team, these three roles and nobody else",
  );
  const loader = stripComments(readFileSync("src/lib/prospection/server.ts", "utf8"));
  assert.match(loader, /if \(canReadMyMap\(viewer\)\) return mapSeats\(viewer\);[\s\S]*?await boardSeats\(viewer, reach\)/, "🔴 a marketer's territories are his lines, never the company by default");

  // 🔴 Every line's list of that area is read, validated or waiting, and it is read only to leave people out.
  const server = stripComments(readFileSync("src/lib/prospection/server.ts", "utf8"));
  assert.match(server, /\.in\("status", \["active", "pending"\]\)\.neq\("list_type", "Pharmacy"\)/);
  assert.match(server, /readOurLists\(seatsCovering\(viewer\.org, areas, lineAreas\)/);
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

/** "Add to my List" (owner, 25 Dec 2026: "Add that button"): the List's own form, opened on the map's name. */
function theAddButton() {
  const named = (name: string) => {
    const { first, last, middle } = doctorNameOnMap(name);
    return [first, middle, last];
  };
  // His name is what stands between his title and the first word about his work or the place.
  for (const [name, first, middle, last] of [
    ["عيادة د/ سامي فريد نوار لجراحات ومناظير الأنف", "سامي", "فريد", "نوار"],
    ["عيادة الدكتور نادر حليم - استشاري طب الأطفال وحديثي الولادة", "نادر", "", "حليم"],
    ["دكتور / سامي عبد الحليم للباطنة والسكر", "سامي", "", "عبد الحليم"],
    ["أ.د. نور الدين فريد أستاذ الجراحة العامة", "نور الدين", "", "فريد"],
    ["عيادة أد. سامي عياد", "سامي", "", "عياد"],
    ["مركز النور - د نادر سامي عسكر", "نادر", "سامي", "عسكر"],
    ["عيادة الدكتورسامي حليم نوار", "سامي", "حليم", "نوار"],
    ["د. سامي فريد حليم نوار", "سامي", "فريد", "نوار"],
    ["Dr. Nader H. El-Nawar Kids Clinic", "Nader", "", "ElNawar"],
    ["Dr Nour El Din Halim", "NourElDin", "", "Halim"],
    ["Dr. Sami Abdel Halim ENT Clinic", "Sami", "", "AbdelHalim"],
    // Both writings on one sign: the Arabic one, which is how the lists and the plates are written.
    ["Dr. Nader Halim Clinic عيادة د. نادر حليم", "نادر", "", "حليم"],
  ] as const) {
    assert.deepEqual(named(name), [first, middle, last], name);
    assert.equal(doctorFullNameProblem({ first, last, middle }), null, `the form takes ${name} as it stands`);
  }
  // 🔴 Anything less than a name fills nothing: a wrong name saved is read against his sign.
  for (const name of ["دكتور سامي", "Dr. Nader Clinic", "دكتور اطفال مدينة نصر", "دكتور الأنف والأذن", "د. سامي سامي حليم", "النور للطب النفسي وعلاج الادمان", "سامي حليم أنف وأذن", "Halim Pediatrics"])
    assert.deepEqual(named(name), ["", "", ""], `${name} names nobody we can write for him`);

  const place = (kind: ProspectHandOff["kind"], name: string): ProspectHandOff => ({ id: "a1/ب", kind, name, seatId: "seat-1", speciality: "Pediatrics" });
  const doctor = place("doctor", "عيادة د. نادر حليم للاطفال");
  assert.deepEqual(newCustomerStart(doctor), { customerType: "Clinic", listType: "PM", name: "", nameParts: { first: "نادر", last: "حليم", middle: "" }, speciality: "Pediatrics" });
  // A hospital is AM under its own name and carries no speciality; a centre may be either, so he chooses.
  assert.deepEqual(newCustomerStart(place("hospital", "مستشفى النور")), { customerType: "", listType: "AM", name: "مستشفى النور", nameParts: { first: "", last: "", middle: "" }, speciality: "" });
  assert.deepEqual(newCustomerStart(place("clinic", "مركز النور")), { customerType: "", listType: null, name: "مركز النور", nameParts: { first: "", last: "", middle: "" }, speciality: "Pediatrics" });
  assert.deepEqual(newCustomerStart(null), { customerType: "", listType: null, name: "", nameParts: { first: "", last: "", middle: "" }, speciality: "" }, "Add new customer pressed on the List is as empty as it was");

  // 🔴 The address names the place by the map's id alone; the name stays in the tab.
  assert.equal(prospectAddHref(doctor.id), "/employee-portals/field-crm/list?prospect=a1%2F%D8%A8");
  const held = writeProspectHandOff({ ...doctor, phone: "0127" } as ProspectHandOff);
  assert.deepEqual(readProspectHandOff(held, doctor.id), doctor, "and it keeps nothing the form does not need");
  for (const [raw, id] of [[held, "another"], [held, null], [null, doctor.id], ["{", doctor.id], ["null", doctor.id], [JSON.stringify({ ...doctor, kind: "pharmacy" }), doctor.id]] as const) assert.equal(readProspectHandOff(raw, id), null);

  const read = (file: string) => stripComments(readFileSync(file, "utf8"));
  // Only a rep on his own territory is offered it.
  assert.ok(read("app/(admin)/admin/phoenix-crm/prospection/page.tsx").includes("canAdd={false}"));
  assert.ok(read("app/employee-portals/prospection/page.tsx").includes('canAdd={view.scope === "rep"}'));
  const screen = read("src/components/prospection/prospection-screen.tsx");
  assert.ok(screen.includes("const addTo = canAdd ? view.shownId : null;"));
  assert.equal(screen.match(/addTo=\{addTo\}/g)?.length, 2, "the card and the list both know it");
  const parts = read("src/components/prospection/prospect-parts.tsx");
  assert.match(parts, /if \(!addTo\) return null;/);
  assert.equal(parts.match(/<AddLink /g)?.length, 3, "on the card, on a phone's row and on the table's");
  // 🔴 It opens the form and files nothing, and it leaves with the form.
  for (const file of ["src/components/prospection/use-prospect-hand-off.ts", "src/lib/prospection/hand-off.ts"]) assert.ok(!/fetch\(|crmPost|localStorage|sendBeacon/.test(read(file)), `${file} sends and keeps nothing beyond this tab`);
  const tab = read("src/components/phoenix-crm/list-tab.tsx");
  assert.match(tab, /pendingProspect\.seatId === seatId/);
  assert.match(tab, /if \(prospectHandoff\) onPendingProspectDone\?\.\(\);/);
  assert.match(tab, /subject=\{\{ mode: "new", prospect: current\.prospect \}\}/);
  const app = read("src/components/phoenix-crm/phoenix-crm-app.tsx");
  assert.match(app, /pendingProspect=\{arrivedProspect\}/);
  assert.match(app, /list: seatOf\(overview, "list", chosenSeat \?\? arrivedProspect\?\.seatId \?\? null\)/);
  assert.match(app, /function pendingProspectDone\(\) \{[^}]*dropProspect\(\);/);
  assert.match(read("src/components/phoenix-crm/list-screens.tsx"), /useState\(\(\) => newCustomerStart\(prospect\)\)/);
}

const KM_PER_LON = 111.32 * Math.cos(Math.PI / 6);
/** A point this many kilometres east and north of the test's centre. */
const at = (east: number, up = 0) => ({ lat: 30 + up / 111.32, lon: 31 + east / KM_PER_LON });
/** How far west and east a mark runs, in kilometres. */
const widthOf = (mark: readonly AreaPolygon[]) => {
  const across = mark.flatMap((polygon) => polygon[0].map(([lon]) => (lon - 31) * KM_PER_LON));
  return [Math.round(Math.min(...across) * 10) / 10, Math.round(Math.max(...across) * 10) / 10];
};

function theMark() {
  const dry = { onLand: () => true, others: [], pins: [] };
  assert.deepEqual(widthOf(areaMark({ ...dry, others: [at(4)], own: [at(0)] })), [-3, 2], "halfway to the next area's brick, and three kilometres where there is none");
  assert.deepEqual(widthOf(areaMark({ ...dry, others: [at(0.01), at(4)], own: [at(0)] })), [-3, 2], "🔴 a town whose one point carries bricks of two areas is whole in both");
  const joined = areaMark({ ...dry, own: [at(0), at(12)] });
  assert.deepEqual([joined.length, widthOf(joined)], [1, [-3, 15]], "one piece, not two circles");
  assert.equal(areaMark({ ...dry, own: [at(0), at(40)] }).length, 2);
  assert.deepEqual(widthOf(areaMark({ ...dry, own: [at(0)], pins: [at(9)] })), [-3, 12], "a pin of the area never falls outside its line");
  assert.deepEqual(widthOf(areaMark({ ...dry, onLand: (point) => point.lon < at(1).lon, own: [at(0)] })), [-3, 1], "never over the sea");
  assert.ok(widthOf(areaMark({ ...dry, onLand: (point) => point.lon < at(1).lon, own: [at(0)], pins: [at(1.1)] }))[1] > 1.1, "but round a clinic on the seafront");
  const [ring] = areaMark({ ...dry, others: [at(0)], own: [at(4), at(-4), at(0, 4), at(0, -4)] });
  assert.equal(ring.length, 2, "another area in the middle is a hole in this one");
  for (const border of ring) assert.deepEqual(border[0], border[border.length - 1], "every border is closed");
  assert.deepEqual(areaMark({ ...dry, own: [] }), []);

  // A brick pinned in the wrong town draws nobody's doctors to its area.
  const town = (code: string, east: number) => [0, 1, 2, 3, 4, 5].map((step): ProspectBrick => ({ areaCode: code, areaName: code, brickName: `${code}${step}`, ...at(east + step * 0.3) }));
  const lost: ProspectBrick = { areaCode: "A", areaName: "A", brickName: "lost", ...at(40.7) };
  assert.deepEqual(withoutStrays([...town("A", 0), ...town("B", 40), lost]).map((entry) => entry.brickName).includes("lost"), false);
  assert.equal(withoutStrays([...town("A", 0), ...town("B", 40)]).length, 12, "and no other brick is dropped");
}

function whoSeesWhat() {
  const seat = (seatId: string, tier: string, above: string[], more: Partial<OrgSeat> = {}): OrgSeat => ({ areaCode: null, areaName: null, lineCode: "cns", lineName: "CNS", occupantHrId: null, parentSeatId: above.at(-1) ?? null, path: [...above, seatId], regionName: null, seatId, seatLabel: null, tier, ...more });
  const org = buildOrgIndex([
    seat("NSM", "NSM", [], { occupantHrId: "N-1" }),
    seat("DM-1", "DM", ["NSM"], { occupantHrId: "D-1", regionName: "South" }),
    seat("DM-2", "DM", ["NSM"], { regionName: "North" }),
    seat("R-1", "REP", ["NSM", "DM-1"], { areaCode: "A", areaName: "Area A", occupantHrId: "M-1" }),
    seat("R-2", "REP", ["NSM", "DM-1"], { areaCode: "C", areaName: "Area C" }),
    seat("R-3", "REP", ["NSM", "DM-2"], { areaCode: "D", areaName: "Area D" }),
    seat("P-1", "REP", ["NSM"], { areaCode: "B", areaName: "Area B", lineCode: "pedia" }),
  ]);
  const row = (area_code: string, rep_seat_id: string | null, dm_seat_id: string, line_code = "cns"): LineArea => ({ area_code, dm_seat_id, line_code, rep_seat_id });
  // One rep covers A and B on this line, two reps share them on the other; E is the manager's alone.
  const map = [row("A", "R-1", "DM-1"), row("B", "R-1", "DM-1"), row("C", "R-2", "DM-1"), row("D", "R-3", "DM-2"), row("E", null, "DM-1"), row("B", "P-1", "X", "pedia")];
  const team = (...ids: string[]) => ids.map((id) => org.seats.get(id) as OrgSeat);

  const rep = { hrId: "M-1", org, ownTerritories: team("R-1") };
  const his = prospectScopes(rep, team("R-1"));
  assert.deepEqual(his.map((scope) => [scope.kind, scope.seat.seatId]), [["territory", "R-1"]], "a rep is offered his own area alone");
  assert.equal(pickScope(rep, his, "R-2")?.seat.seatId, "R-1", "🔴 asking for another's by its address gives him his own");
  assert.deepEqual([...areasOf(his[0], map)].sort(), ["A", "B"], "🔴 every area his seat covers, not only the first");
  assert.deepEqual(seatsCovering(org, only("B"), map).sort(), ["P-1", "R-1"], "whoever covers an area on any line has a list to be left out");

  const manager = { hrId: "D-1", org, ownTerritories: [] };
  const hers = prospectScopes(manager, team("R-1", "R-2"));
  assert.deepEqual(hers.map((scope) => [scope.kind, scope.seat.seatId]), [["region", "DM-1"], ["territory", "R-1"], ["territory", "R-2"]]);
  const region = pickScope(manager, hers, null);
  assert.equal(region?.seat.seatId, "DM-1", "🔴 a district manager opens on the whole region");
  assert.deepEqual([...areasOf(hers[0], map)].sort(), ["A", "B", "C", "E"], "with the area only the manager holds");
  assert.equal(pickScope(manager, hers, "R-3")?.seat.seatId, "DM-1", "🔴 and another district is never opened");
  assert.equal(pickScope(manager, prospectScopes(manager, team("R-1", "R-2", "R-3")), null)?.seat.seatId, "DM-1", "his own region first, not the first in the list");
  assert.deepEqual(prospectScopes({ org, ownTerritories: [] }, team("R-1", "R-2", "R-3")).map((scope) => scope.seat.seatId), ["DM-2", "R-3", "DM-1", "R-1", "R-2"], "a vacant district is a region too");

  // The region's own thick line, and one thin line with a name for each rep, however many areas he covers.
  const bricks = ["A", "B", "C", "E"].map((code, index): ProspectBrick => ({ areaCode: code, areaName: `Area ${code}`, brickName: code, ...at(index * 4) }));
  const marks = marksOf({ areas: areasOf(hers[0], map), bricks, lineAreas: map, onLand: () => true, places: [], scope: hers[0] });
  assert.deepEqual(marks.map((mark) => [mark.edge, mark.name]), [["inner", "Area A"], ["inner", "Area C"], ["inner", "Area E"], ["outer", null]]);
  assert.deepEqual(widthOf(marks[0].polygons), [-3, 6], "one rep's two areas are one piece");
  assert.deepEqual(marksOf({ areas: areasOf(his[0], map), bricks, lineAreas: map, onLand: () => true, places: [], scope: his[0] }).map((mark) => mark.edge), ["outer"], "a rep sees one line, round his own");
}

/** "Export XLSX" (owner, 28 Dec 2026: "make sure it follow the filter"): the file is the filtered list, opened and read. */
async function theExcelFile() {
  const at = (name: string, more: Partial<Prospect> = {}): Prospect => ({ address: null, area: null, brick: null, id: name, kind: "doctor", lat: 30, lon: 31, name, phone: null, speciality: null, ...more });
  const long = "شارع النصر ".repeat(8).trim();
  const places = [at("دكتور سمير", { address: long, area: "Area B", phone: "01279902206", speciality: "ENT" }), at("مستشفى النور", { area: "Area A", kind: "hospital" }), at("مركز فاروق الطبي", { area: "Area A", kind: "clinic" })];
  const filter = { kinds: new Set(PROSPECT_KINDS), search: "", speciality: "What CNS visits" };
  const sheet = prospectSheet({ filter, places, release: "2026-12-16.0", where: "Delta (1)" });
  const book = new ExcelJS.Workbook();
  await book.xlsx.load((await buildPhoenixTableWorkbook(sheet)) as ArrayBuffer);
  const page = book.worksheets[0];
  const row = (index: number) => sheet.columns.map((_, column) => page.getRow(index).getCell(column + 1).value);
  const link = { hyperlink: "https://www.google.com/maps/dir/?api=1&destination=30,31", text: "Open in Google Maps" };

  assert.equal(page.getCell("A1").value, "Prospection Delta (1)");
  assert.equal(page.getCell("A2").value, "What CNS visits · Call before you go · © Overture Maps Foundation, December 2026");
  assert.deepEqual(row(3), ["Kind", "Name", "Speciality", "Phone", "Address", "Brick", "Area", "Directions"]);
  assert.deepEqual(row(4), ["Hospital", "مستشفى النور", "General hospital", "", "", "", "Area A", link]);
  assert.deepEqual(row(5), ["Clinic or medical centre", "مركز فاروق الطبي", "General clinic", "", "", "", "Area A", link]);
  assert.deepEqual(row(6), ["Doctor", "دكتور سمير", "ENT", "01279902206", long, "", "Area B", link], "the phone keeps its zero");
  assert.equal(page.rowCount, 6, "the places handed to it and no total");
  assert.ok((page.getColumn(5).width ?? 0) > long.length, "a long address is never cut");

  // One rep's area says no area, and the line under the title names what was picked.
  const narrowed = prospectSheet({ filter: { kinds: new Set(["doctor", "hospital"] as const), search: " النصر ", speciality: "ENT" }, places: [at("دكتور سمير")], release: null, where: "Qena" });
  assert.ok(!narrowed.columns.some((column) => column.key === "area"));
  assert.equal(narrowed.subtitle, "ENT · Only: Hospitals, Doctors · Search: النصر · Call before you go · © Overture Maps Foundation");

  assert.ok(!/not stated/i.test(readFileSync("src/components/prospection/prospection-screen.tsx", "utf8") + readFileSync("src/lib/prospection/rules.ts", "utf8")), "🔒 nobody on the page has no speciality");

  // 🔴 The screen hands it `shown`, which every filter has already narrowed, and never the whole list.
  const screen = stripComments(readFileSync("src/components/prospection/prospection-screen.tsx", "utf8"));
  assert.match(screen, /prospectSheet\(\{[\s\S]*?places: shown,/);
  assert.match(screen, /const shown = useMemo\(\(\) => beforeKinds\.filter\(\(place\) => kinds\.has\(place\.kind\)\)/);
  assert.match(screen, /view\.places\.filter\(\(place\) => speaksTo\(place, speciality\) && \(!needle \|\|/);
  assert.match(screen, /<ExportXlsxButton[^>]*\{\.\.\.sheet\}/);
}

export async function runProspectionTests() {
  sorting();
  ownArea();
  nobodyWeHave();
  wholeArea();
  theMark();
  whoSeesWhat();
  theDoorAndTheReader();
  theAddButton();
  await theExcelFile();
}
