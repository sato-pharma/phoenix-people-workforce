import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { SAME_SPOT_METERS, sameSpotCustomers, type SameSpotCandidate } from "../src/lib/phoenix-crm/same-spot-rules.ts";
import { stripComments } from "./support/comment-strip.ts";

const HERE = { lat: 31.0539, lon: 31.3783 };
/** A point due north of HERE; a degree of latitude is about 111,195 m on the haversine's own sphere. */
const north = (metres: number) => ({ lat: HERE.lat + metres / 111_195, lon: HERE.lon });

function hospital(name: string, metres: number, extra: Partial<SameSpotCandidate> = {}): SameSpotCandidate {
  return { name, listType: "AM", places: [north(metres)], ...extra };
}

function names(customers: SameSpotCandidate[], name = "مستشفى النور العام", listType: "AM" | "PM" | null = "AM", point: typeof HERE | null = HERE) {
  return sameSpotCustomers({ listType, name, point, customers }).map((customer) => customer.name);
}

/** A rep adding a hospital that stands where one of his already stands is asked once (owner, 23 Dec 2026). */
export function runPhoenixCrmSameSpotTests() {
  // ── What counts as the same spot ───────────────────────────────────────────────────────────────
  assert.deepEqual(names([hospital("مستشفى النور", 4)]), ["مستشفى النور"], "another spelling at the same door is named");
  assert.deepEqual(names([hospital("مستشفى الصدر", 45), hospital("مستشفى الحميات", 8)]), ["مستشفى الحميات", "مستشفى الصدر"], "every match, nearest first");
  assert.deepEqual(names([hospital("مستشفى النور", SAME_SPOT_METERS + 10)]), [], "a hospital further along the street is not asked about");
  assert.deepEqual(names([hospital("مستشفى النور", 0, { places: [north(5000), north(6)] })]), ["مستشفى النور"], "any one of its places is enough");

  // ── What is never asked about ──────────────────────────────────────────────────────────────────
  assert.deepEqual(names([hospital("مستشفي النور العام", 4)]), [], "the same name is the door's own name check, never a second question");
  assert.deepEqual(names([hospital("أحمد محمد علي", 2, { listType: "PM" })]), [], "a doctor in the building is no hospital");
  assert.deepEqual(names([hospital("مستشفى النور", 4)], "أحمد محمد علي", "PM"), [], "and a new doctor is never asked");
  assert.deepEqual(names([hospital("مركز الأمل", 0, { places: [{ ...HERE, sharedPlaceId: "venue-1" }] })]), [], "a customer seated in a building stands on the building's point");
  assert.deepEqual(names([hospital("مستشفى النور", 0, { places: [] })]), [], "a customer with no place yet cannot match");
  assert.deepEqual(names([hospital("مستشفى النور", 4)], "مستشفى النور العام", "AM", null), [], "no reading, no question");
  assert.deepEqual(names([hospital("مستشفى النور", 0, { places: [{ lat: 0, lon: 0 }] })], "مستشفى جديد", "AM", { lat: 0, lon: 0 }), [], "a lost lock is not a place");

  // ── Both doors a rep adds through ask it, before anything is sent, and one tap goes on ─────────
  for (const file of ["list-screens.tsx", "out-of-list-entry.tsx"]) {
    const source = stripComments(readFileSync(`src/components/phoenix-crm/${file}`, "utf8"));
    const start = source.indexOf("async function save(allowSameName: boolean, differentPlace = allowSameName || spotAnswered)");
    assert.ok(start > 0, `${file}: the save can be told it is a different place`);
    const save = source.slice(start, source.indexOf("crmPost<ValidateResult>", start));
    assert.ok(save.includes("if (atThisSpot.length > 0) return;"), `${file}: the question comes before the save is sent`);
    assert.ok(source.includes("onDifferent={saveAsDifferentPlace}"), `${file}: one tap answers`);
    const answer = /function saveAsDifferentPlace\(\) \{([\s\S]*?)\}/.exec(source)?.[1] ?? "";
    assert.ok(answer.includes("setSpotAnswered(true);"), `${file}: the answer stands for a second press`);
    assert.ok(answer.includes("void save(false, true);"), `${file}: it saves at once, and the name check still runs`);
    assert.ok(source.includes("point: placeDraftPoint(draft)"), `${file}: judged on the point the server will keep`);
  }
  const visits = stripComments(readFileSync("src/lib/phoenix-crm/server/visits.ts", "utf8"));
  assert.ok(visits.includes("sharedPlaceId: place.sharedPlaceId ?? null,"), "the visit form's customers say which are seated in a building");

  // ── Golden rule #1: the note names the hospital and never how near ─────────────────────────────
  const note = stripComments(readFileSync("src/components/phoenix-crm/same-spot-note.tsx", "utf8"));
  assert.ok(!/formatDistance|metres|meters|distance|accuracy/i.test(note), "no distance and no reading reaches the rep");

  console.log("phoenix-crm same spot: OK");
}
