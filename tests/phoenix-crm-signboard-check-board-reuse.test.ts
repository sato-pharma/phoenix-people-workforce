import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  boardReadingThatNamesHim,
  SIGNBOARD_BOARD_REUSE_DAYS,
  SIGNBOARD_BOARD_REUSE_METERS,
  type PhoenixCrmSign,
  type PhoenixCrmSignboardCheck,
  type StoredBoardReading,
} from "../src/lib/phoenix-crm/signboard-rules.ts";
import { boardReadAlreadyAtTheDoor, boardReadForStoredPlace, loadBoardReadingsNear } from "../src/lib/phoenix-crm/server/signboard-check.ts";
import { stripComments } from "./support/comment-strip.ts";
import { withPostgrestStandIn, type Row, type StandIn } from "./support/postgrest-stand-in.ts";

/**
 * One board, read once, for every doctor photographed in front of it (owner, 20 Dec 2026, "Reuse board
 * readings").
 *
 * On 20 Dec 2026 one rep photographed five doctors at the El Kot Medical Group in Al-Balyana between
 * 13:04 and 13:10 Cairo. The 13:06 and 13:07 photos had already read Dr عصام الراضي on the building's
 * front, yet his own photo at 13:09 was read whole, ran out of room, and waited until 13:49. What would
 * break silently, each pinned below:
 * - a reading of the same board that names him NOT confirming him (the whole point);
 * - a reading of a photo too far away, or too long before, lending its board;
 * - a borrowed reading FILING him as someone else — a photo pointed at another man's plate never says
 *   he is not there;
 * - a borrowed reading lending again, which walks one board down a street 30 m at a time;
 * - an AM customer, a name on paper, or a one-word name being confirmed off another photo;
 * - the door, the night's pass or the held re-read reading his photo BEFORE asking the board.
 */

const NOW = new Date("2026-12-20T11:09:05Z");
const EL_KOT = { lat: 26.229315, lon: 31.9985028 };

function sign(text: string, personNames: string[], legibility: PhoenixCrmSign["legibility"] = "partial"): PhoenixCrmSign {
  return { box: null, kind: "medical", legibility, personNames, placeNames: [], text };
}

function check(signs: PhoenixCrmSign[], extra: Partial<PhoenixCrmSignboardCheck> = {}): PhoenixCrmSignboardCheck {
  return {
    attempts: 1,
    checkedAt: "2026-12-20T11:07:10Z",
    croppedFraction: 0.12,
    nameScore: null,
    note: null,
    personNames: [],
    placeNames: [],
    reason: null,
    signText: null,
    signs,
    strongRead: true,
    verdict: "match",
    ...extra,
  };
}

/** Metres north of El Kot's 13:09 photo, as a latitude. */
function north(meters: number): { lat: number; lon: number } {
  return { lat: EL_KOT.lat + meters / 111_320, lon: EL_KOT.lon };
}

// The front of El Kot as the 13:06 and 13:07 photos read it (production, 20 Dec 2026).
const BOARD_1306 = sign(
  "الأستاذ الدكتور عصام الراضي / الأستاذ الدكتور عفت ابوعجينة / الأستاذ الدكتور أحمد رافت / الأستاذ الدكتور علي حلمي شكرى",
  ["عصام الراضي", "عفت ابوعجينة", "أحمد رافت", "علي حلمي شكرى", "عبدالناصر حسين"],
);
const PLATE_1307 = sign("الأستاذ الدكتور عصام الراضي استاذ واستشاري امراض القلب والقسطرة بمعهد القلب بالقاهرة", ["عصام الراضي"], "clear");
const ONLY_ANOTHER_MAN = sign("الدكتور هيثم عبدالله استاذ واستشاري امراض الصدر والحساسية", ["هيثم عبدالله"], "clear");

function reading(placeId: string, at: { lat: number; lon: number }, signs: PhoenixCrmSign[], extra: Partial<StoredBoardReading> = {}, checkExtra: Partial<PhoenixCrmSignboardCheck> = {}): StoredBoardReading {
  return { check: check(signs, checkExtra), lat: at.lat, lon: at.lon, placeId, takenAt: "2026-12-20T11:06:55Z", ...extra };
}

function borrow(readings: StoredBoardReading[], customerName = "عصام الراضي مصطقي", listType: "PM" | "AM" = "PM") {
  return boardReadingThatNamesHim({ customerName, listType, photo: { ...EL_KOT, takenAt: NOW }, readings });
}

function checkTheSameBoardConfirmsHim() {
  const confirmed = borrow([reading("a30d3584", north(4), [BOARD_1306])]);
  assert.ok(confirmed, "a photo of the same front, 4 m away, that read his name confirms him");
  assert.equal(confirmed.verdict, "match");
  assert.deepEqual(confirmed.readFrom, { meters: 4, placeId: "a30d3584", takenAt: "2026-12-20T11:06:55Z" }, "and says which photo was read, how far away");
  assert.deepEqual(confirmed.signs, [BOARD_1306], "the evidence kept is what that photo read");
  assert.equal(confirmed.strongRead, true, "the strong reader read that photo, so the record says so");
  assert.equal(confirmed.attempts, 1, "it is one verdict on his place");

  const nearest = borrow([reading("far", north(25), [PLATE_1307]), reading("near", north(2), [BOARD_1306])]);
  assert.equal(nearest?.readFrom?.placeId, "near", "of two photos that name him, the nearer one is the evidence");
  assert.equal(nearest?.readFrom?.meters, 2);

  const later = borrow([reading("later", north(3), [PLATE_1307], { takenAt: "2026-12-29T09:00:00Z" })]);
  assert.equal(later?.verdict, "match", "a photo taken after his (the night's pass, a held place) lends its board too");
}

function checkOnlyTheSameBoardLends() {
  assert.equal(
    borrow([reading("next-door", north(SIGNBOARD_BOARD_REUSE_METERS + 6), [BOARD_1306])]),
    null,
    `a photo more than ${SIGNBOARD_BOARD_REUSE_METERS} m from his is another front, not his board`,
  );
  assert.equal(borrow([reading("edge", north(SIGNBOARD_BOARD_REUSE_METERS - 1), [BOARD_1306])])?.verdict, "match", "inside the radius it lends");
  const old = new Date(NOW.getTime() - (SIGNBOARD_BOARD_REUSE_DAYS + 1) * 86_400_000).toISOString();
  assert.equal(borrow([reading("old", north(3), [BOARD_1306], { takenAt: old })]), null, `a board read more than ${SIGNBOARD_BOARD_REUSE_DAYS} days before is not today's board`);
  assert.equal(borrow([reading("unknown-time", north(3), [BOARD_1306], { takenAt: "" })]), null, "nor is one whose photo has no time");
  assert.equal(borrow([reading("no-signs", north(3), [])]), null, "a reading with no signs lends nothing");
  assert.equal(
    boardReadingThatNamesHim({ customerName: "عصام الراضي مصطقي", listType: "PM", photo: { lat: Number.NaN, lon: EL_KOT.lon, takenAt: NOW }, readings: [reading("x", north(1), [BOARD_1306])] }),
    null,
    "a photo with no position of its own stands in front of no board",
  );
}

function checkABorrowedReadingOnlyEverConfirms() {
  assert.equal(
    borrow([reading("another-plate", north(2), [ONLY_ANOTHER_MAN])]),
    null,
    "a photo pointed at another doctor's plate never files him as someone else — his own photo is read",
  );
  assert.equal(
    borrow([reading("same-board", north(2), [BOARD_1306])], "هيثم عبدالله احمد"),
    null,
    "a board that does not carry his name confirms nobody else by being near",
  );
}

function checkWhatNeverLends() {
  assert.equal(
    borrow([reading("borrowed", north(2), [BOARD_1306], {}, { readFrom: { meters: 25, placeId: "first", takenAt: "2026-12-20T11:00:00Z" } })]),
    null,
    "a reading that was itself borrowed never lends again — or one board walks down the street 30 m at a time",
  );
  assert.equal(
    borrow([reading("paper", north(2), [PLATE_1307], {}, { problem: "no_plate" })]),
    null,
    "a name on paper proves no doorway, on that photo or on his",
  );
  assert.equal(borrow([reading("am", north(2), [BOARD_1306])], "عصام الراضي مصطقي", "AM"), null, "an AM photo is read for its place's own name, never a person's");
  assert.equal(borrow([reading("one-word", north(2), [BOARD_1306])], "عصام"), null, "a one-word name is no evidence of anyone");
}

function checkEveryReaderAsksTheBoardFirst() {
  const code = (path: string) => stripComments(readFileSync(path, "utf8"));
  const between = (source: string, start: string, end: string) => {
    const from = source.indexOf(start);
    assert.ok(from >= 0, `${start} is still there`);
    const to = source.indexOf(end, from + start.length);
    return source.slice(from, to < 0 ? undefined : to);
  };

  const door = between(code("src/lib/phoenix-crm/server/list.ts"), "async function signboardCheckForSave(", "\nasync function ");
  const doorBorrow = door.indexOf("boardReadAlreadyAtTheDoor(");
  assert.ok(doorBorrow >= 0, "the door asks the board's stored readings");
  assert.ok(doorBorrow < door.indexOf("readPlaceSignboard("), "before it reads his photo");
  assert.match(door, /borrowed\s*\?\?/, "and reads his photo only when the board did not name him");
  assert.match(door, /point\.source === "photo"/, "standing on the photo's own position, never the pin");

  const night = between(code("src/lib/phoenix-crm/server/signboard-sweep.ts"), "async function readOne(", "\nasync function ");
  assert.ok(night.indexOf("boardReadForStoredPlace(") >= 0 && night.indexOf("boardReadForStoredPlace(") < night.indexOf("readStoredPlaceSignboard("), "the night's pass asks the board before reading his photo");
  assert.match(night, /if \(borrowed\) return borrowed;/, "and a confirmation from it is the night's answer");

  const held = between(code("src/lib/phoenix-crm/server/signboard-holds.ts"), "export async function settleHeldSignboard(", "\nexport async function ");
  assert.ok(held.indexOf("boardReadForStoredPlace(") >= 0 && held.indexOf("boardReadForStoredPlace(") < held.indexOf("rereadHeldPlaceSignboard("), "the held re-read asks the board before reading his photo again");
  assert.match(held, /boardReadForStoredPlace\([\s\S]*?\)\)\s*\?\?/, "and reads his photo again only when the board did not name him");
}

/** A place row as the loader reads it, with one board's reading on it. */
function placeRow(id: string, at: { lat: number; lon: number }, extra: Row = {}): Row {
  return {
    id,
    is_test: false,
    photo_captured_at: "2026-12-20T11:06:55.000Z",
    photo_lat: at.lat,
    photo_lon: at.lon,
    photo_path: `places/${id}.jpg`,
    shared_place_id: null,
    signboard_check: check([BOARD_1306]),
    status: "active",
    ...extra,
  };
}

/**
 * Against the shared PostgREST stand-in: only a real photo of a place in use lends its board. Every row
 * the loader must refuse stands NEARER than the one it must take, so a filter that goes missing hands
 * the nearer row over and the assertion names it.
 */
async function checkOnlyARealPhotoInUseLends() {
  const doctor = placeRow("doctor", EL_KOT, { photo_captured_at: NOW.toISOString(), signboard_check: check([PLATE_1307]) });
  const standIn: StandIn = {
    tables: {
      phoenix_crm_places: [
        doctor,
        placeRow("retired", north(1), { status: "retired" }),
        placeRow("test-place", north(1.5), { is_test: true }),
        placeRow("seated", north(2), { shared_place_id: "another-seat" }),
        placeRow("no-photo", north(2.5), { photo_path: null }),
        placeRow("unread", north(2.8), { signboard_check: null }),
        placeRow("last-month", north(3), { photo_captured_at: "2026-11-01T09:00:00.000Z" }),
        placeRow("a30d3584", north(4)),
        placeRow("next-door", north(36)),
      ],
    },
  };
  const seen = await withPostgrestStandIn(standIn, async () => {
    const readings = await loadBoardReadingsNear({ ...EL_KOT, exceptPlaceId: "doctor", takenAt: NOW });
    assert.deepEqual(
      readings.map((entry) => entry.placeId).sort(),
      ["a30d3584", "next-door"],
      "a retired place, a test place, a seat's share, a place with no photo, an unread photo, last month's photo and his own place never lend",
    );

    const night = await boardReadForStoredPlace("doctor", { customerName: "عصام الراضي مصطقي", listType: "PM" });
    assert.equal(night?.verdict, "match", "the night's pass and the held re-read confirm him from the board's stored reading");
    assert.equal(night?.readFrom?.placeId, "a30d3584", "from the one real photo in use, 4 m away — never his own reading");

    assert.equal(await boardReadForStoredPlace("doctor", { customerName: "عصام الراضي مصطقي", listType: "AM" }), null, "never for an AM place");
    assert.equal(await boardReadForStoredPlace("missing", { customerName: "عصام الراضي مصطقي", listType: "PM" }), null, "a place that is not there borrows nothing");

    const door = await boardReadAlreadyAtTheDoor({ customerName: "عصام الراضي مصطقي", listType: "PM", photo: null, readings: [reading("x", north(1), [BOARD_1306])] });
    assert.equal(door, null, "at the door, a place fixed by its pin has no photo position to stand on");
  });
  assert.equal(seen.filter((entry) => entry.kind === "write").length, 0, "finding a board's reading writes nothing");
  assert.equal(seen.filter((entry) => entry.kind === "outbound").length, 0, "and never calls the reader");

  const testDoctor = { tables: { phoenix_crm_places: [placeRow("doctor", EL_KOT, { is_test: true }), placeRow("a30d3584", north(4))] } };
  await withPostgrestStandIn(testDoctor, async () => {
    assert.equal(await boardReadForStoredPlace("doctor", { customerName: "عصام الراضي مصطقي", listType: "PM" }), null, "a test place is never confirmed off a real one");
  });
}

export async function runPhoenixCrmSignboardBoardReuseTests(): Promise<void> {
  checkTheSameBoardConfirmsHim();
  checkOnlyTheSameBoardLends();
  checkABorrowedReadingOnlyEverConfirms();
  checkWhatNeverLends();
  checkEveryReaderAsksTheBoardFirst();
  await checkOnlyARealPhotoInUseLends();
}
