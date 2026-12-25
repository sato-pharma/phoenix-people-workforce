import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { buildingSignNamesCustomer, timetableNotAsked } from "../src/lib/phoenix-crm/own-building-rules.ts";
import { listRowAction, waitsForOwnBuilding } from "../src/lib/phoenix-crm/list-request-rules.ts";
import { placeWithoutMeasurements } from "../src/lib/phoenix-crm/server/blind-payloads.ts";
import { foldTerritoryCustomers } from "../src/lib/phoenix-crm/server/list.ts";
import { ownBuildingCheck, ownBuildingPlacePayload, type SeatingVenue } from "../src/lib/phoenix-crm/server/shared-places.ts";
import { settleVenueTimetable } from "../src/lib/phoenix-crm/server/venue-timetable.ts";
import { stripComments, stripSqlComments } from "./support/comment-strip.ts";
import { withPostgrestStandIn, type Row, type StandIn } from "./support/postgrest-stand-in.ts";
import { lastDefinerSql } from "./support/sql-definer.ts";

/**
 * Phoenix CRM — a customer who IS the building needs only the photo of its sign.
 *
 * Owner, 25 Dec 2026 ("Do both"). A timetable lists the people who receive in a building, so a hospital's own name
 * is never on it: 49 of them had been sent back for that, and 10 were waiting that morning. The reps had already
 * photographed the sign over the door when they added the building.
 *
 *   1. the rule: the SIGN answers, for an AM customer only, whatever name the rep typed for the building;
 *   2. the door: one door photo is one customer's place, and what is sent is the building and the hours;
 *   3. the rep's form asks no timetable of him, and still asks one of everybody else;
 *   4. a new board never sends him back for not being on it, and still judges everybody else;
 *   5. the database copies the place from the building under its lock, waits for a building still being checked,
 *      and brings him back with a building taken back.
 */

const sign = (placeNames: string[], more: Record<string, unknown> = {}) => ({ box: null, kind: "medical", legibility: "clear", personNames: [], placeNames, text: placeNames.join(" ") || null, ...more });
const stored = (...signs: unknown[]) => ({ attempts: 1, checkedAt: "2026-12-01T10:00:00Z", croppedFraction: 0.18, nameScore: 1, note: null, personNames: [], placeNames: [], reason: null, signText: null, signs, verdict: "match" });
const names = (customerName: string, check: unknown, listType: "AM" | "PM" | null = "AM", photoBrick: string | null = null) =>
  buildingSignNamesCustomer({ customerName, listType, photoBrick, stored: check }) !== null;

function checkRule(): void {
  // As their own photographs read on 25 Dec 2026.
  assert.ok(names("مركز تكلا", stored(sign(["مركز تكلا التخصصي"]))), "a centre, with a word more on its sign");
  assert.ok(names("مستشفى الأزهر اسيوط", stored(sign(["جامعة الأزهر", "كلية الطب", "المستشفيات الجامعية بأسيوط"]))), "a university hospital");
  assert.ok(
    names("تعاقد المطاحن", stored(sign(["مستشفى الرحاب"]), sign([], { kind: "other", text: "شركة مطاحن مصر العليا" }))),
    "a company's clinic stands under the company's sign, which the reader calls another trade's",
  );

  // 🔴 ANOTHER HOSPITAL OF THE SAME TOWN OR THE SAME NAME (review, 25 Dec 2026): each of these passed the first version.
  assert.ok(!names("مستشفى المنصورة العام", stored(sign(["مستشفى المنصورة الدولي"])), "AM", "المنصورة"), "a town's general hospital is not its international one");
  assert.ok(!names("مستشفى كفر الدوار العام", stored(sign(["مستشفى كفر الدوار للصدر"])), "AM", "كفر الدوار"), "nor its chest hospital");
  assert.ok(!names("مستشفى صدر كفر الدوار", stored(sign(["مستشفى كفر الدوار العام"])), "AM", "كفر الدوار"), "nor the other way round");
  assert.ok(!names("مستشفي ملوي العام", stored(sign(["مستشفى ملوى التخصصي"])), "AM", "ملاوى"), "nor a specialised one, seen on production that day");
  assert.ok(!names("مستشفى الحياة", stored(sign(["صيدلية الحياة"]))), "a pharmacy of the same name is a shop");
  assert.ok(!names("مستشفى السلام", stored(sign(["مستشفى السلامة"]))), "a customer's place is never forgiven a letter");
  assert.ok(!names("المركز الطبي بكفر صقر", stored(sign(["مستشفى كفر الزيات المركزي"])), "AM", "كفر صقر"), "the building's looser judge read this one wrong");
  assert.ok(names("مستشفى ميت غمر المركزى", stored(sign(["مستشفى ميت غمر العام"]))), "a district's hospital is called general and central");
  assert.ok(names("مستشفي الامل", stored(sign(["مستشفى الأمل التخصصي"]))), "a name that says no level is answered by any");
  assert.ok(names("مستشفي طيبة", stored(sign(["TIBA ROYAL HOSPITAL"]))), "an English board is compared as at a customer's own door");

  assert.ok(!names("مستشفى الشامله العام", stored(sign(["مستشفى اسيوط العام"]))), "another hospital's sign names nobody else");
  assert.ok(!names("تعاقد الكهرباء الاستاد", stored(sign(["عيادات المنصورة التخصصية"]))), "an account seen inside somebody else's building is asked for the timetable as before");
  assert.ok(!names("مستشفى سان بيشوى", stored()), "a photo nobody could read answers nothing");
  assert.ok(!names("مستشفى سان بيشوى", null), "nor does a building with no reading at all");
  assert.ok(!names("مستشفى سان بيشوى", { ...stored(), placeNames: ["مستشفى سان بيشوى"], signs: "x" }), "a damaged record is no reading");
  // The step that lets a hospital's department signs pass at its own door must not name anybody here.
  assert.ok(!names("مستشفى سان بيشوى", stored(sign([], { text: null }))), "a sign that names no place at all is not this customer's");
  assert.ok(!names("مركز تكلا", stored(sign(["مركز تكلا التخصصي"])), "PM"), "a PM customer is a person behind a shared door: the timetable names him");
  assert.ok(!names("مركز تكلا", stored(sign(["مركز تكلا التخصصي"])), null), "nor a pharmacy, nor an unknown list");

  const kept = buildingSignNamesCustomer({ customerName: "مركز تكلا", listType: "AM", stored: { ...stored(sign(["معمل النيل"]), sign(["مركز تكلا التخصصي"])), reason: "sign_other_name", retake: { advice: "x" }, verdict: "other_name" } });
  assert.equal(kept?.verdict, "match", "his place keeps the reading as a match for HIM, whatever it said of the typed building name");
  assert.equal(kept?.reason, null);
  assert.equal(kept?.retake, null, "and asks for no new photo");
  assert.deepEqual(kept?.placeNames, ["مركز تكلا التخصصي"], "the sign shown is the one that names him");
}

const venue = (over: Partial<SeatingVenue> = {}): SeatingVenue => ({
  accuracyMeters: 4,
  doorPhotoPath: "SEAT-1/door.jpg",
  kind: "medical_centre",
  lat: 26.55,
  location: { brick_name: null },
  lon: 31.69,
  name: "تكلا",
  readings: {} as SeatingVenue["readings"],
  scheduleExtraPhotoPaths: [],
  schedulePhotoPath: null,
  sharedPlaceId: "11111111-1111-4111-8111-111111111111",
  signboardCheck: stored(sign(["مركز تكلا التخصصي"])),
  ...over,
});
const takla = { customerId: "22222222-2222-4222-8222-222222222222", listType: "AM" as const, name: "مركز تكلا" };

async function checkDoor(): Promise<void> {
  const withPlaces = async (rows: Row[], body: () => Promise<void>) => {
    const standIn: StandIn = { tables: { phoenix_crm_places: rows } };
    await withPostgrestStandIn(standIn, body);
  };
  const doorPlace = (over: Row): Row => ({ customer_id: "33333333-3333-4333-8333-333333333333", id: "p1", photo_path: "SEAT-1/door.jpg", shared_place_id: null, status: "active", ...over });

  await withPlaces([], async () => {
    const check = await ownBuildingCheck(venue(), takla);
    assert.equal(check?.verdict, "match", "the sign names him and nobody holds the door photo");
    assert.equal(await ownBuildingCheck(venue(), { ...takla, name: "مستشفى سوهاج العام" }), null, "somebody else is asked for the timetable");
    assert.equal(await ownBuildingCheck(venue(), { ...takla, listType: "PM" }), null);
    assert.equal(await ownBuildingCheck(venue(), null), null, "an entry with no customer to ask about");
    assert.equal(await ownBuildingCheck(venue({ signboardCheck: null }), takla), null, "an unread sign");
    const seated = { addedPhotoPaths: [], extraPhotoPaths: [], label: "Gate 2", photoPath: "SEAT-1/a-floor.jpg", photoUploaded: false, session: "AM" as const, sharedPlaceId: venue().sharedPlaceId, standingAt: null, timings: [{ endMinute: null, season: "normal", startMinute: 600, weekday: 0 }] };
    const payload = ownBuildingPlacePayload(venue(), seated as never, check!);
    assert.deepEqual(Object.keys(payload).sort(), ["label", "own_building_id", "signboard_check", "timings"], "the building, the hours and the room; no point, no photo and no seat of his own");
    assert.equal(payload.own_building_id, venue().sharedPlaceId);
  });
  await withPlaces([doorPlace({})], async () => {
    assert.equal(await ownBuildingCheck(venue(), takla), null, "one door photo is one customer's place: the second is asked for the timetable");
  });
  await withPlaces([doorPlace({ status: "retired", customer_id: takla.customerId })], async () => {
    assert.equal(await ownBuildingCheck(venue(), takla), null, "a door photo already sent back is never used again");
  });
  await withPlaces([doorPlace({ customer_id: takla.customerId })], async () => {
    assert.ok(await ownBuildingCheck(venue(), takla), "the one already standing here goes on, and the database says he is already in this building");
  });
}

/** The screen decides nothing (the server asks again on Save), so its lines are read, not run. */
function checkForm(): void {
  const code = (path: string) => stripComments(readFileSync(path, "utf8").replace(/\r\n/g, "\n")).replace(/\s+/g, " ");
  const editor = code("src/components/phoenix-crm/shared-place-screens.tsx");
  assert.ok(editor.includes("if (!draft.ownBuilding && !draft.photo && (draft.replacingTimetable || !draft.timetableOnFile)) return SEATED_PLACE_NO_PHOTO;"), "no timetable is asked of the customer who is the building, and one still is of everybody else");
  assert.ok(editor.includes("if (!draft.ownBuilding && !draft.photo && draft.addingToTimetable &&"), "nor a further photo of it");
  assert.ok(editor.includes("timetableOnFile: false, ownBuilding: false, replacingTimetable: false, addingToTimetable: false"), "a new draft starts without the answer");
  assert.ok(editor.includes("sharedPlaceId, timetableOnFile: false, askingBuilding: mayBeTheBuilding, ownBuilding: false, replacingTimetable: false }));"), "so does a building just added");
  assert.ok(editor.includes("askingBuilding: sharedPlaceId === current.sharedPlaceId ? current.askingBuilding : mayBeTheBuilding,") && editor.includes("ownBuilding: sharedPlaceId === current.sharedPlaceId && current.ownBuilding, replacingTimetable: false, })) }"), "and one just chosen; tapping the same building again keeps its answer, which nothing would ask for a second time");
  assert.ok(editor.includes("onChange((draft) => (draft.ownBuilding || draft.askingBuilding ? { ...draft, ownBuilding: false, askingBuilding: false } : draft)); return;"), "and an answer about somebody else never stands");
  assert.ok(editor.includes(') : value.ownBuilding ? ( <CrmNote title={OWN_BUILDING_TITLE} tone="info">'), "a note stands where the camera would be");
  assert.ok(editor.includes('return answer === true ? { ...draft, askingBuilding: false, ownBuilding: true, session: "AM" } : { ...draft, askingBuilding: false, ownBuilding: false };') && editor.includes(') : chosen && !value.ownBuilding ? ( <div className="mt-3"> <CrmChoice columns={2} label="Does this customer receive here in the AM or the PM?"'), "AM or PM is not a question for the customer who is the building");
  assert.ok(editor.includes("}, [buildingId, customerId, customerName, listType, mayBeTheBuilding, seatId, test, value.timetableRetakes]);"), "a save sent back for a timetable asks again");
  assert.ok(editor.includes('const mayBeTheBuilding = listType === "AM" && customerName.trim() !== "";') && editor.includes("if (!buildingId || !mayBeTheBuilding) {"), "only an AM customer is asked about");
  // Until the building answers, neither question is on the screen and Next waits; no answer in time asks as before.
  assert.ok(editor.includes("if (draft.askingBuilding) return SEATED_PLACE_LOADING; if (!draft.session) return SEATED_PLACE_NO_SESSION;"), "Next waits for the building's answer");
  assert.ok(editor.includes('{chosen && value.askingBuilding ? ( <CrmLoading label="Loading the building" /> ) : chosen && !value.ownBuilding ? ('), "AM or PM is never offered to a hospital and then taken back");
  assert.ok(editor.includes(') : value.askingBuilding ? ( <CrmLoading label="Loading the building" /> ) : value.ownBuilding ? ('), "nor is the timetable camera");
  assert.ok(editor.includes('"ownBuilding", OWN_BUILDING_WAIT_MS)') && editor.includes("if (current) onChange((draft) => (draft.askingBuilding ? { ...draft, askingBuilding: false } : draft));"), "a lost answer never holds him");
  const screens = code("src/components/phoenix-crm/list-screens.tsx");
  assert.ok(screens.includes("asked === SEATED_PLACE_NO_VENUE || asked === SEATED_PLACE_LOADING || asked === SEATED_PLACE_NO_SESSION"), "the wait belongs to the building's step");
  assert.equal(screens.split("<SharedPlaceEditor customer={{").length - 1, 2, "both screens say who is being seated");
  assert.equal(screens.split('door === "shared" && messageOf(error) === SEATED_PLACE_NO_PHOTO) {').length - 1, 2, "both open the camera when the sign's answer has changed since");
  const card = code("src/components/phoenix-crm/list-customer.tsx");
  assert.ok(card.includes("const ownBuildingHeld = waitsForOwnBuilding(customer);") && card.includes("customer.places.some((place) => place.sharedPlaceId || place.ownBuildingHeld);"), "a hospital waiting for its building is never offered Validate, as if it had been sent back");
  assert.ok(card.includes('title={ownBuildingHeld ? "Waiting for this building to be confirmed"'), "and says what it waits for");
}

/** The card reads what the place itself says: written before anybody approved the building, and filled by the approval. */
function checkCard(): void {
  const place = (basis: unknown) => ({ captured_at: "2026-12-25T10:00:00Z", customer_id: "c", id: "p", lat: 26.5, lon: 31.6, photo_path: "SEAT-1/door.jpg", shared_place_id: null, timings: [], trusted_basis: basis });
  const held = (basis: unknown) => foldTerritoryCustomers({ customers: [], places: [place(basis)], venues: [] }).placesByCustomer.get("c")?.[0];
  const waiting = held({ approved_at: null, kind: "approved_building", shared_place_id: "b" });
  assert.equal(waiting?.ownBuildingHeld, true, "its building is not confirmed yet");
  assert.equal(held({ approved_at: "2026-12-25T12:00:00Z", kind: "approved_building", shared_place_id: "b" })?.ownBuildingHeld, undefined, "confirmed");
  assert.equal(held({ kind: "trusted_point" })?.ownBuildingHeld, undefined);
  assert.equal(held(null)?.ownBuildingHeld, undefined, "an ordinary place says nothing");
  assert.equal(placeWithoutMeasurements(waiting!).ownBuildingHeld, true, "and the rep's own card keeps it");

  // Seen in the browser on 25 Dec 2026: his card offered nothing, and his row under To validate still said Validate.
  const row = (status: "pending" | "active", places: Array<{ ownBuildingHeld?: boolean }>) => ({ listType: "AM", origin: "reference" as const, places, status, validatedAt: null });
  assert.equal(listRowAction(row("pending", [{ ownBuildingHeld: true }])), "open", "the list never offers Validate for a place already captured");
  assert.equal(listRowAction(row("pending", [])), "validate", "and still offers it to everybody else");
  assert.equal(waitsForOwnBuilding(row("active", [{ ownBuildingHeld: true }])), false, "a validated customer waits for nothing");
}

/** A rep photographs a new board in a building where the hospital itself and a clinic customer are seated. */
async function checkSettle(): Promise<void> {
  const building = venue().sharedPlaceId;
  const standIn: StandIn = {
    rpc: { phoenix_crm_settle_venue_timetable: () => ({ held: [], validated: [] }) },
    tables: {
      phoenix_crm_customers: [
        { id: "c-hospital", list_type: "AM", name: "مركز تكلا", status: "active" },
        { id: "c-waiting", list_type: "AM", name: "مركز تكلا التخصصي", status: "pending" },
        { id: "c-clinic", list_type: "PM", name: "كيرلس جرجس عيد", status: "active" },
      ],
      phoenix_crm_places: [
        { customer_id: "c-hospital", id: "p-hospital", schedule_check: null, shared_place_id: building, status: "active" },
        { customer_id: "c-waiting", id: "p-waiting", schedule_check: null, shared_place_id: building, status: "active" },
        { customer_id: "c-clinic", id: "p-clinic", schedule_check: null, shared_place_id: building, status: "active" },
      ],
      phoenix_crm_shared_places: [{ brick_name: null, id: building, signboard_check: stored(sign(["مركز تكلا التخصصي"])) }],
    },
  };
  await withPostgrestStandIn(standIn, async () => {
    await settleVenueTimetable({
      boards: [{ croppedFraction: 0.18, hoursRead: null, kind: "read", legibility: "clear", note: null, personNames: ["ميلاد حكيم سعد", "وسيم حلمي حليم"], problem: null, schedulePresent: true, scheduleText: "المواعيد" }],
      isTest: false,
      schedulePhotoPath: "SEAT-1/board.jpg",
      seatId: "SEAT-1",
      sharedPlaceId: building,
      viewer: { hrId: "B-1" } as never,
    });
    const verdictOf = (id: string) => (standIn.tables.phoenix_crm_places.find((row) => row.id === id)?.schedule_check as { verdict?: string } | null)?.verdict;
    assert.equal(verdictOf("p-hospital"), "match", "the hospital keeps its place in itself: a board of people is not asked about it");
    assert.equal(verdictOf("p-waiting"), "other_name", "one still waiting is judged as before: a board that does not name it must not be what validates it");
    assert.equal(verdictOf("p-clinic"), "other_name", "everybody else is still judged on the board");
  });
  assert.equal(timetableNotAsked().verdict, "match");
}

function sqlOf(name: string): string {
  const pattern = new RegExp(`\\bcreate\\s+or\\s+replace\\s+function\\s+public\\.${name}\\s*\\(`, "i");
  const sql = stripSqlComments(lastDefinerSql(pattern, name).replace(/\r\n/g, "\n"));
  const start = sql.search(pattern);
  const end = sql.indexOf("$$;", sql.indexOf("as $$", start) + 5);
  assert.ok(start >= 0 && end > start, `${name}: its body is found in its last-defining migration`);
  return sql.slice(start, end).replace(/\s+/g, " ");
}

function checkDatabase(): void {
  const insert = sqlOf("phoenix_crm_insert_place");
  const from = insert.indexOf("if v_own is not null then");
  const own = insert.slice(from, insert.indexOf("return jsonb_build_object('place_id', v_place_id, 'captured_at', v_venue.captured_at); end if;"));
  assert.ok(from > 0 && own.length > 0, "the building's own customer is its own branch");
  assert.match(own, /if v_shared is not null or not exists \(select 1 from public\.phoenix_crm_customers c where c\.id = p_customer_id and c\.list_type = 'AM'\) then raise exception 'phoenix_crm:bad_input'/, "an AM customer only, and never a seat as well");
  assert.match(own, /where s\.id = v_own and s\.seat_id = p_seat_id and s\.is_test = p_is_test for update/, "this rep's own building, under its lock");
  assert.match(own, /v_venue\.status = 'retired' then raise exception 'phoenix_crm:shared_place_retired'/, "never a rejected building");
  assert.match(own, /pl\.customer_id = p_customer_id and pl\.status = 'active' and \(pl\.photo_path = v_venue\.photo_path or pl\.shared_place_id = v_own\) \) then raise exception 'phoenix_crm:already_seated'/, "one customer is in one building once: not beside the seat it already had");
  assert.match(insert.slice(from + own.length), /pl\.shared_place_id = v_shared or \(pl\.trusted_basis ->> 'kind' = 'approved_building' and pl\.trusted_basis ->> 'shared_place_id' = v_shared::text\) \) and pl\.status = 'active' \) then raise exception 'phoenix_crm:already_seated'/, "nor a seat beside a place of its own");
  assert.match(own, /pl\.photo_path = v_venue\.photo_path and pl\.shared_place_id is null \) then raise exception 'phoenix_crm:photo_used'/, "a photo in use is said in words, never as a broken index");
  assert.match(own, /'kind', 'approved_building', 'shared_place_id', v_venue\.id/, "the shape a building's rejection and take-back already carry");
  assert.match(own, /v_venue\.lat, v_venue\.lon,/, "the point is the building's");
  assert.doesNotMatch(own, /p_place ->> '(lat|lon|photo_path|pin_lat|photo_lat|brick_id)'/, "nothing about the place is taken from the phone");
  assert.doesNotMatch(own, /schedule_photo_path/, "and the building's timetable is not touched");
  assert.match(insert, /or \(v_photo is null and v_own is null\) then raise exception 'phoenix_crm:bad_input'/, "every other place still brings its photo");

  const validate = sqlOf("phoenix_crm_validate_customer");
  assert.match(validate, /select \(s\.status = 'held'\) into v_venue_held from public\.phoenix_crm_shared_places s where s\.id = coalesce\(nullif\(p -> 'place' ->> 'shared_place_id', ''\), nullif\(p -> 'place' ->> 'own_building_id', ''\)\)::uuid/, "a building still being checked holds him too");

  const approve = sqlOf("phoenix_crm_validate_building_own_customer");
  const waiting = approve.slice(approve.indexOf("if v_waiting is not null then"), approve.indexOf("v_key := public.phoenix_crm_fold_name"));
  assert.match(waiting, /status = 'active', validated_at = v_venue\.decided_at/, "its approval validates him, dated with the approval");
  assert.match(waiting, /validated_by_hr_id = \(select pl\.created_by_hr_id/, "credited to the rep who put him there");
  assert.match(waiting, /set trusted_basis = pl\.trusted_basis \|\| jsonb_build_object\('approved_by_hr_id', v_venue\.decided_by_hr_id, 'approved_at', v_venue\.decided_at\)/, "the place says who approved its building");
  assert.match(waiting, /'own_building', true/, "and his earlier visits are measured with it");

  const restore = sqlOf("phoenix_crm_restore_shared_place");
  assert.match(restore, /v_seated\.seated_in is not null and \(v_venue\.schedule_photo_path is null or/, "a building taken back brings him back validated: a timetable holds a seat only");
}

function checkDoorsAskFirst(): void {
  const list = stripComments(readFileSync("src/lib/phoenix-crm/server/list.ts", "utf8").replace(/\r\n/g, "\n")).replace(/\s+/g, " ");
  const asked = list.split("const ownBuilding = seated && venue ? await ownBuildingCheck(venue, subject) : null;");
  assert.equal(asked.length, 3, "both doors, Validate and Another clinic, ask");
  assert.match(asked[1], /^ if \(seated && venue && ownBuilding\) \{ payload\.place = ownBuildingPlacePayload\(venue, seated, ownBuilding\); \} else if \(seated && venue\) \{ const seatedPhoto = effectiveSeatedPhoto/, "Validate asks before a timetable is wanted, read or counted as a try");
  assert.match(asked[2], /^ if \(seated && venue && !ownBuilding\) \{ const seatedPhoto = effectiveSeatedPhoto/, "and so does Another clinic");
}

export async function runPhoenixCrmOwnBuildingTests(): Promise<void> {
  checkRule();
  await checkDoor();
  checkForm();
  checkCard();
  await checkSettle();
  checkDatabase();
  checkDoorsAskFirst();
}
