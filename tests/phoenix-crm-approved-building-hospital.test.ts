import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { placeOf } from "@/lib/phoenix-crm/server/places-to-recheck";

import { stripComments, stripSqlComments } from "./support/comment-strip.ts";
import { lastDefinerSql } from "./support/sql-definer.ts";

/**
 * Phoenix CRM — approving a hospital's building validates the hospital on the rep's list.
 *
 * Owner, 23 Dec 2026: "Make it automatic". مستشفى نقاده العام was photographed as a building on 25 Nov 2026 and
 * approved on 29 Nov, and its own AM row stayed "To validate" for 24 days, because the approval only ever
 * confirmed customers SEATED in a building. And the date, the same day: "Never show with today date. Show with
 * the date it was validated and approved in it."
 *
 * Rehearsed on staging inside a rolled-back block (approve, approve again, reject, take back, and the four cases
 * left alone). Pinned here against the SQL the database last ran and the service that follows it:
 *   1. approve asks for the hospital after the seats, and reports it in `validated`;
 *   2. it is dated with the building's own decision, never now(), and credited to the rep who took the photo;
 *   3. a photo is required, and an ambiguous name, a rejected or waiting capture, an open drop request or a place
 *      in use leaves the hospital exactly as it was;
 *   4. reject and take-back carry its place with the building;
 *   5. the service measures its earlier visits, and names the building when a rejection sends it back.
 */

const definer = (name: string) => new RegExp(`\\bcreate\\s+or\\s+replace\\s+function\\s+public\\.${name}\\s*\\(`, "i");
const OWN = "pl.trusted_basis ->> 'kind' = 'approved_building' and pl.trusted_basis ->> 'shared_place_id' = v_id::text";

/** One function as its last-defining migration holds it: comments out, whitespace folded. */
function functionText(name: string): string {
  const pattern = definer(name);
  const sql = stripSqlComments(lastDefinerSql(pattern, name).replace(/\r\n/g, "\n"));
  const start = sql.search(pattern);
  const end = sql.indexOf("$$;", sql.indexOf("as $$", start) + 5);
  assert.ok(start >= 0 && end > start, `${name}: its body is found in its last-defining migration`);
  return sql.slice(start, end).replace(/\s+/g, " ");
}

function checkHospital(): void {
  const name = "phoenix_crm_validate_building_own_customer";
  const body = functionText(name);
  assert.match(body, /security definer set search_path to 'public'/, "the helper is SECURITY DEFINER on a fixed path");
  const sql = lastDefinerSql(definer(name), name).replace(/\s+/g, " ");
  assert.ok(sql.includes(`revoke execute on function public.${name}(uuid) from public, anon, authenticated;`), "closed to the browser roles");

  assert.match(
    body,
    /v_venue\.status <> 'active' or v_venue\.decided_at is null or v_venue\.decided_by_hr_id is null or v_venue\.photo_path is null then return null/,
    "only a building a person approved, with a photograph, validates anything",
  );
  assert.match(body, /c\.list_type = 'AM' and c\.status in \('active', 'pending'\)[^;]*;\s*if v_matches <> 1 then return null/, "two rows of one name: nobody guesses which");
  assert.match(body, /r\.customer_id = v_customer\.id and r\.status in \('pending', 'rejected'\)/, "a capture of its own that waits or was rejected leaves it alone");
  assert.match(body, /q\.kind = 'drop' and q\.status = 'pending'/, "an open drop request leaves it alone");
  assert.match(body, /pl\.customer_id = v_customer\.id and pl\.status = 'active'\)/, "a hospital with a place in use is left alone");
  assert.match(body, /pl\.photo_path = v_venue\.photo_path and pl\.shared_place_id is null\)/, "a photo already used for a place never makes the approval itself fail");

  // The last of two: the first is the hospital a rep already put in its own building (phoenix-crm-own-building.test.ts).
  const update = body.slice(body.lastIndexOf("update public.phoenix_crm_customers c set status = 'active'"));
  const statement = update.slice(0, update.indexOf(";"));
  assert.match(statement, /validated_at = v_venue\.decided_at/, "validated on the day the building was approved");
  assert.match(statement, /status_changed_at = v_venue\.decided_at/, "and so is its change of status");
  assert.match(statement, /validated_by_hr_id = v_venue\.created_by_hr_id/, "credited to the rep who took the photograph");
  assert.match(statement, /reopened_at = null/, "every door that validates clears the wait");
  assert.doesNotMatch(statement, /validated_at = now\(\)/, "never the day the row is written");
  assert.match(body, /v_venue\.captured_at, v_venue\.device_skew_minutes, v_venue\.signboard_check, '\[\]'::jsonb/, "the photo keeps its own date, and no hours are invented");
}

function checkDoors(): void {
  const decide = functionText("phoenix_crm_decide_shared_place");
  const split = decide.indexOf("set status = 'retired', decided_at = now()");
  assert.ok(split > 0, "the reject branch is found");
  const approve = decide.slice(0, split);
  const reject = decide.slice(split);
  const call = approve.indexOf("v_own := public.phoenix_crm_validate_building_own_customer(v_id);");
  assert.ok(call > approve.lastIndexOf("end loop;"), "approve validates the hospital after the customers seated in the building");
  assert.match(approve.slice(call), /if v_own is not null then v_validated := v_validated \|\| jsonb_build_array\(v_own\)/, "and reports it with them");
  assert.ok(!reject.includes("phoenix_crm_validate_building_own_customer"), "a rejection validates nobody");
  assert.ok(reject.includes(`where (pl.shared_place_id = v_id or (${OWN})) and pl.status = 'active'`), "a rejection also retires the hospital's place");

  const restore = functionText("phoenix_crm_restore_shared_place");
  assert.ok(
    restore.includes(`where (pl.shared_place_id = v_id or (${OWN})) and pl.status = 'retired' and pl.retired_at = v_retired_at`),
    "taking it back brings the hospital's place back",
  );
  assert.ok(restore.includes(`pl.customer_id = c.id and (pl.shared_place_id = v_id or (${OWN})) and pl.status = 'active'`), "and clears its wait");
}

/** It stands on the rep's own two readings, so "Places to recheck" compares them; a trusted point has none to compare. */
function checkRecheck(): void {
  const row = { id: "p", customer_id: "c", seat_id: "s", lat: 26, lon: 32.7 };
  assert.equal(placeOf({ ...row, trusted_basis: { kind: "approved_building", shared_place_id: "b" } }).trusted, false, "the hospital a building is keeps its readings check");
  assert.equal(placeOf({ ...row, trusted_basis: { kind: "trusted_point" } }).trusted, true, "a trusted point is trusted, as before");
  assert.equal(placeOf({ ...row, trusted_basis: null }).trusted, false, "an ordinary capture is not");
}

function checkService(): void {
  const source = fs.readFileSync(path.join(process.cwd(), "src/lib/phoenix-crm/server/shared-places.ts"), "utf8").replace(/\r\n/g, "\n");
  const bodyOf = (name: string) => {
    const start = source.indexOf(`function ${name}(`);
    assert.ok(start >= 0, `${name} is found`);
    return stripComments(source.slice(start, source.indexOf("\n}\n", start))).replace(/\s+/g, " ");
  };
  const decide = bodyOf("decideSharedPlace");
  const measured = decide.indexOf('if (decision === "approve") await measureBuildingsOwnHospitalQuietly(viewer, result);');
  assert.ok(measured > 0 && measured < decide.indexOf("await shareAcrossLinesQuietly(customerId)"), "its earlier visits are measured on an approval, then it is shared across the lines");
  const measure = bodyOf("measureBuildingsOwnHospitalQuietly");
  assert.match(measure, /if \(row\.own_building !== true\) continue;/, "only the hospital itself, never a customer seated in it");
  assert.match(
    measure,
    /customerId: String\(row\.customer_id\), actorHrId: viewer\.hrId, settings: viewer\.config\.settings, scope: "unplaced"/,
    "only visits that had no place to be measured from",
  );

  assert.match(bodyOf("placesOfBuilding"), /"trusted_basis->>shared_place_id", \[sharedPlaceId\]/, "the hospital's place is read with the building's seats");
  assert.match(bodyOf("restampSeatedCustomersQuietly"), /await placesOfBuilding\(sharedPlaceId, seated\)/, "a building taken back measures the hospital's visits too");
  assert.match(decide, /await placesOfBuilding\(rejectedBuilding, "retired"\)/, "a rejected building's hospital takes its copies on the other lines with it");
  assert.match(
    bodyOf("loadSharedPlaceRefusalsForCustomers"),
    /shared_place_id\.not\.is\.null,trusted_basis->>kind\.eq\.approved_building/,
    "a hospital sent back by its building's rejection says so, with the building's reason",
  );
}

export function runPhoenixCrmApprovedBuildingHospitalTests(): void {
  checkHospital();
  checkDoors();
  checkService();
  checkRecheck();
}
