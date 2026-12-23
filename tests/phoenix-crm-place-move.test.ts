import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { stripComments } from "./support/comment-strip.ts";

/**
 * Phoenix CRM — a validated clinic's location moves ONLY by the Super Admin or the SFE Manager, with a
 * written reason, and every move is on record.
 *
 * Owner, 2026-09-29: "the location is fixed forever, only the system administrator changes it" — widened
 * by him the same day to the SFE Manager. A rep never moves one and is never offered to (Golden Rule #1:
 * the readings a move is decided on are measurements, and the rep sees none).
 *
 * `place-move.ts` is a server file (it reads the database), so it cannot be imported here; every layer
 * is pinned by source instead, from the database up to the button:
 *
 *   1. the database refuses a move with no reason and records before and after;
 *   2. the service checks WHO before it reads anything, needs the reason, resolves the new location
 *      the way a validation does, and measures the customer's visits again;
 *   3. the access rule says who: the Super Admin (with update rights) and the SFE Manager in scope —
 *      never a test account, and never the SFE Manager in test mode;
 *   4. the screen is reachable only where the list says `canMovePlaces`, and asks for the reason.
 */

const ROOT = new URL("../", import.meta.url);

function read(path: string): string {
  return stripComments(readFileSync(new URL(path, ROOT), "utf8").replace(/\r\n/g, "\n"));
}

/** `export (async )?function name(...) { ... }` — the text from its signature to its closing brace at column 0. */
function functionBody(source: string, name: string): string {
  const match = new RegExp(`export (?:async )?function ${name}\\([\\s\\S]*?\\n\\}`).exec(source);
  assert.ok(match, `${name} is still declared as an exported function — this test resolves it by that name`);
  return match[0];
}

function checkDatabase(): void {
  const migration = readFileSync(new URL("supabase/migrations/20260929235106_phoenix_crm_list_admission.sql", ROOT), "utf8").replace(/\r\n/g, "\n");
  const fn = /create or replace function public\.phoenix_crm_move_place\(p jsonb\)([\s\S]*?)\n\$\$;/.exec(migration);
  assert.ok(fn, "phoenix_crm_move_place is in the list-admission migration");
  assert.match(fn[1], /char_length\(v_reason\) < 10/, "the database refuses a reason under 10 characters");
  assert.match(fn[1], /raise exception 'phoenix_crm:move_reason_required';/, "with its own refusal the screen names");
  assert.match(fn[1], /'place_moved'/, "every move is recorded as a place_moved event");
  assert.match(fn[1], /'before', jsonb_build_object\(/, "holding the point before the move");
  assert.match(fn[1], /'after', jsonb_build_object\(/, "and after it");
  assert.match(fn[1], /point_source = 'moved'/, "the clinic says its point was moved");
  assert.match(fn[1], /move_reason = v_reason/, "and why");
  // The two readings the rep captured stay as they were: a move replaces the FIXED point only.
  assert.doesNotMatch(fn[1], /\b(pin_lat|pin_lon|photo_lat|photo_lon)\s*=/, "a move never overwrites the readings the clinic was validated with");
}

function checkService(): void {
  const service = read("src/lib/phoenix-crm/server/place-move.ts");

  const move = functionBody(service, "movePlace");
  const gate = move.indexOf("assertPlaceMover(viewer, seat, isTest);");
  const firstRead = move.indexOf('.from("phoenix_crm_places")');
  assert.ok(gate > -1, "movePlace asks who is moving");
  assert.ok(firstRead > -1, "movePlace reads the place");
  assert.ok(gate < firstRead, "WHO is checked before anything is read — a rep learns nothing about the clinic from a refused move");
  assert.match(service, /export const PLACE_MOVE_REASON_MIN = 10;/, "a move's reason is at least 10 characters");
  assert.match(move, /if \(!reason \|\| reason\.length < PLACE_MOVE_REASON_MIN\)/, "and a shorter one is refused before the database is asked");
  assert.match(move, /const location = await resolvePlaceLocation\(point, territoryOfSeat\(seat\)\);/, "the new point is resolved into address, brick, area and region the way a validation is");
  assert.match(move, /restampVisitLocationsQuietly\(\{[\s\S]*?scope: "all",[\s\S]*?\}\)/, "every visit to the customer is measured again against the moved clinic");
  // The new point is one of the clinic's own readings, or coordinates held to Egypt's field bounds.
  assert.match(service, /if \(!isUsableFix\(lat, lon\)\) return null;/, "pasted coordinates outside Egypt's field range are refused");

  const retire = functionBody(service, "retirePlace");
  const retireGate = retire.indexOf("assertPlaceMover(viewer, seat, isTest);");
  const retireCall = retire.indexOf("callPhoenixCrm");
  assert.ok(retireGate > -1 && retireCall > -1 && retireGate < retireCall, "removing a clinic is the movers' alone, checked first");

  // A removal is kept exactly as a move is (2026-10-02): a written reason, and the customer's visits
  // measured again. Both live in retirePlace, so the rep's own edit path REFUSES a removal rather than
  // reaching the same RPC with neither — a second implementation is how one of them silently drifts.
  assert.match(retire, /reason\.length < PLACE_MOVE_REASON_MIN/, "a removal needs the same written reason a move does");
  assert.match(retire, /restampVisitLocationsQuietly\(\{[\s\S]*?scope: "all",[\s\S]*?\}\)/, "and re-measures the customer's visits");
  const list = read("src/lib/phoenix-crm/server/list.ts");
  const update = functionBody(list, "updatePlace");
  assert.match(update, /if \(body\.action === "retire"\) \{\s+throw validationError\(/, "the edit route refuses a removal: retirePlace is the one door");
}

function checkAccess(): void {
  const access = read("src/lib/phoenix-crm/server/access.ts");
  const can = functionBody(access, "canMovePlaces");
  const lines = can
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith("if") || line.startsWith("return"));
  assert.deepEqual(
    lines,
    [
      "if (viewer.isTestPersona) return false;",
      "if (viewer.isSuperAdmin) return viewer.canUpdate;",
      "if (isTest) return false;",
      "return viewer.isSfeManager && viewer.canApprove && viewer.scopeTerritories.some((entry) => entry.seatId === seat.seatId);",
    ],
    "a place is moved by the Super Admin (with update rights) and the SFE Manager in scope — never a test account, never anyone else",
  );
  const assertMover = functionBody(access, "assertPlaceMover");
  assert.match(assertMover, /if \(!canMovePlaces\(viewer, seat, isTest\)\) \{\s*throw forbiddenError\(/, "the assert is the same rule, refusing");

  // The list tells the screens, from the same rule.
  const list = read("src/lib/phoenix-crm/server/list.ts");
  assert.match(list, /canMovePlaces: canMovePlaces\(viewer, seat, isTest\),/, "the list view carries canMovePlaces from the one rule");

  const route = read("app/api/phoenix-crm/list/places/move/route.ts");
  assert.match(route, /await assertPermission\(access, "phoenix_crm", "approve"\);/, "the move route is an approver's route");
  assert.match(route, /movePlace\(viewer, body\)/, "it moves through the service");
  assert.match(route, /retirePlace\(viewer, body\)/, "and removes through it");
}

function checkScreens(): void {
  const screen = read("src/components/phoenix-crm/place-move-screen.tsx");
  assert.match(screen, /const gone = !view\.canMovePlaces\s*\?/, "the move screen draws for the movers alone");
  assert.match(screen, /const MOVE_REASON_MIN = 10;/, "it holds the database's reason floor");
  assert.match(
    screen,
    /if \(reasonLength < MOVE_REASON_MIN\) return `Write why the clinic is moved/,
    "and asks for the reason before the move is sent",
  );
  assert.match(screen, /"\/api\/phoenix-crm\/list\/places\/move"/, "it moves through the one route");
  assert.match(screen, /reason: reason\.trim\(\),/, "with the reason");
  for (const option of ["Use the photo reading", "Use the pin reading", "Enter coordinates"]) {
    assert.ok(screen.includes(option), `the mover chooses: ${option}`);
  }

  const customer = read("src/components/phoenix-crm/list-customer.tsx");
  const moveButton = customer.indexOf("Move this place");
  assert.ok(moveButton > -1, "the customer's page offers Move this place");
  const gate = customer.lastIndexOf("{view.canMovePlaces ? (", moveButton);
  assert.ok(gate > -1 && moveButton - gate < 400, "Move this place is drawn only under view.canMovePlaces");
  const removeButton = customer.indexOf("Remove this place");
  const removeGate = customer.lastIndexOf("{view.canMovePlaces && customer.places.length > 1 ? (", removeButton);
  assert.ok(removeButton > -1 && removeGate > -1 && removeButton - removeGate < 400, "Remove this place is the movers' too, and a customer keeps his last clinic");
  assert.match(
    customer,
    /"\/api\/phoenix-crm\/list\/places\/move",\s*\{ seatId, test, placeId: place\.placeId, action: "retire", reason: reason\.trim\(\) \}/,
    "removing goes through the movers' route, and carries the written reason (2026-10-02)",
  );
  assert.match(customer, /disabled=\{reasonLength < PLACE_REASON_MIN\}/, "and Remove cannot be pressed without one");

  const tab = read("src/components/phoenix-crm/list-tab.tsx");
  assert.match(tab, /case "move-place": \{[\s\S]*?<screens\.PlaceMoveScreen\b/, "the List opens the move screen, which itself refuses anyone but a mover");
}

/**
 * The Super Admin seats a customer still WAITING to be validated in an approved building that has a timetable
 * (owner, 26 Nov 2026: "We validate them with this timetable photo if it carries their name"). The door only
 * seats; the building's board validates, and only a doctor it names.
 */
function checkSeatWaitingInVenue(): void {
  const migration = stripComments(
    readFileSync(new URL("supabase/migrations/20261126003900_phoenix_crm_seat_waiting_customers_in_venue.sql", ROOT), "utf8").replace(/\r\n/g, "\n"),
  );
  const fn = /create or replace function public\.phoenix_crm_seat_waiting_customers_in_venue\(p jsonb\)([\s\S]*?)\n\$\$;/.exec(migration);
  assert.ok(fn, "phoenix_crm_seat_waiting_customers_in_venue is defined in its migration");
  const body = fn[1];
  assert.match(body, /security definer/, "it runs as the owner");
  assert.match(body, /schedule_photo_path is null then\s*raise exception 'phoenix_crm:shared_place_no_timetable';/, "a building with no timetable is refused");
  assert.match(body, /v_venue\.status <> 'active' then\s*raise exception 'phoenix_crm:shared_place_held';/, "a building still waiting for the Super Admin is refused");
  assert.match(body, /v_customer\.status <> 'pending' then\s*raise exception 'phoenix_crm:customer_not_waiting';/, "only a waiting customer is seated");
  assert.match(body, /raise exception 'phoenix_crm:customer_has_a_place';/, "a customer with a place is the move's, not this door's");
  assert.match(body, /raise exception 'phoenix_crm:customer_has_no_hours';/, "a customer with no hours is refused");
  assert.match(body, /raise exception 'phoenix_crm:pharmacy_cannot_be_seated';/, "a pharmacy is never seated");
  assert.match(body, /char_length\(v_reason\) < 10/, "a reason under 10 characters is refused");
  assert.match(body, /'shared_place', v_venue\.brick_lookup, v_venue\.id/, "the place is the building's own point");
  assert.match(body, /v_venue\.schedule_photo_path, now\(\), 'active'/, "and its photograph is the building's board");
  assert.match(body, /'place_seated'/, "every seating is on the list's record");
  assert.doesNotMatch(body, /validated_at/, "the door itself never validates anybody — the board's settle does");
  assert.doesNotMatch(body, /update public\.phoenix_crm_customers/, "and it never changes the customer's status");
  assert.match(migration, /grant execute on function public\.phoenix_crm_seat_waiting_customers_in_venue\(jsonb\) to service_role;/, "the server alone calls it");
  assert.match(migration, /revoke execute on function public\.phoenix_crm_seat_waiting_customers_in_venue\(jsonb\) from public, anon, authenticated;/, "never the browser");

  const service = read("src/lib/phoenix-crm/server/place-move.ts");
  const seat = functionBody(service, "seatWaitingCustomersInVenue");
  const gate = seat.indexOf("if (!canDecideSharedPlaces(viewer))");
  const call = seat.indexOf('callPhoenixCrm<Row>("phoenix_crm_seat_waiting_customers_in_venue"');
  const settle = seat.indexOf("settleVenueTimetable(");
  assert.ok(gate > -1 && call > gate, "the Super Admin is checked before anything is written");
  assert.ok(seat.indexOf("venue.schedulePhotoPath") > -1 && seat.indexOf("venue.schedulePhotoPath") < call, "and a building with no board is refused first");
  assert.ok(settle > call, "the board is read after the seating commits");
  // 🔴 He had no place, so nothing moved: his earlier visits keep their distances (22 Dec 2026). "all" would mark
  // every visit at his earlier hospital far from this building.
  assert.match(seat, /restampVisitLocationsQuietly\(\{[\s\S]*?scope: "unplaced",/, "🔴 only the visits never measured are measured");
  assert.doesNotMatch(seat, /scope: "all"/, "never the ones already measured at an earlier place");
  assert.match(functionBody(service, "seatPlacesInVenue"), /scope: "all"/, "a real move still measures every visit again");

  // The Super Admin's boards from the Phoenix Camera (server/camera-boards.ts).
  const camera = read("src/lib/phoenix-crm/server/camera-boards.ts");
  for (const name of ["addCameraBoardsToVenue", "confirmSeatedCustomers"]) {
    const door = functionBody(camera, name);
    const first = door.indexOf("if (!canDecideSharedPlaces(viewer)) throw");
    assert.ok(first > -1 && first < door.indexOf("approvedBuilding("), `${name}: the Super Admin alone, before anything is read`);
  }
  const boards = functionBody(camera, "addCameraBoardsToVenue");
  assert.ok(boards.indexOf('item.outcome !== "waiting"') > -1 && boards.indexOf("String(item.seat_id) !== building.seatId") > -1, "a waiting photo of the building's own territory");
  assert.ok(boards.indexOf("uploadPhotoBytesForSlot(") > boards.indexOf("photos.push("), "every photo is checked and read before the first is uploaded");
  const confirm = functionBody(camera, "confirmSeatedCustomers");
  assert.ok(confirm.indexOf("customerIds.some((id) => !placeOf.has(id))") > -1 && confirm.indexOf("customerIds.some((id) => !placeOf.has(id))") < confirm.indexOf("approveValidatedPlace(viewer, { placeId })"), "every seat is found before the first is approved, and no comment reaches the rep");
}

export function runPhoenixCrmPlaceMoveTests(): void {
  checkDatabase();
  checkService();
  checkAccess();
  checkScreens();
  checkSeatWaitingInVenue();
}
