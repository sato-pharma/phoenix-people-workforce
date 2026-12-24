import assert from "node:assert/strict";

import { adviseOnTimetable, type TimetableEvidence } from "../src/lib/phoenix-crm/place-check-advice.ts";
import { otherTimetablePhotosFor } from "../src/lib/phoenix-crm/server/timetable-other-photos.ts";
import { markOtherTimetablePhotos } from "../src/lib/phoenix-crm/server/validation-reviews/capture-marks.ts";
import { adviceOnWaitingReview } from "../src/lib/phoenix-crm/server/validation-reviews/queue.ts";
import type { ValidationReviewRow } from "../src/lib/phoenix-crm/server/validation-reviews/types.ts";
import { isOnePhotoReading, otherTimetablePhotoNaming, storedReadingNames, type StoredTimetableReading } from "../src/lib/phoenix-crm/timetable-other-photos.ts";
import { withPostgrestStandIn, type Row, type StandIn } from "./support/postgrest-stand-in.ts";

/**
 * A CUSTOMER WAITING IN A BUILDING IS LOOKED FOR ON EVERY PHOTO OF ITS TIMETABLE, NOT ONLY THE BOARD HE WAS
 * SEATED ON (owner, 24 Dec 2026: "Check all photos"). Each pin would break silently: an Approve on an older
 * timetable would let a customer in on a paper that has changed; a photo of a screen naming him would undo
 * the door's own rule; the name taken from a merged record would point at the wrong photo; and an advice
 * kept with the decision that is not the one shown would spoil the count of how often he agrees.
 *
 * Every name here is made up.
 */

const NAME = "كريم سامي عبد الهادي";
const OTHERS = ["منى فؤاد السيد", "طارق نبيل حسن"];
const clear = (personNames: string[], more: Row = {}): Row => ({ legibility: "clear", personNames, problem: null, scheduleText: personNames.join(" · "), ...more });

function reading(path: string, stored: unknown, takenAt: string | null, boardPath = path): StoredTimetableReading {
  return { boardPath, path, reading: stored, takenAt };
}

function checkTheRule(): void {
  assert.equal(storedReadingNames(NAME, clear([...OTHERS, NAME])), true);
  assert.equal(storedReadingNames(NAME, clear(OTHERS)), false);
  assert.equal(storedReadingNames(NAME, clear([NAME], { problem: "on_a_screen" })), false, "🔴 a photo of a screen names nobody, here as at the door");
  for (const nothing of [null, "x", [], {}, { personNames: [] }]) assert.equal(storedReadingNames(NAME, nothing), false, "an empty reading names nobody");

  const own = { boardPath: "new.jpg", name: NAME };
  assert.equal(otherTimetablePhotoNaming(own, [reading("new.jpg", clear([NAME]), "2026-12-20")]), null, "his own board is not another photo");
  assert.equal(otherTimetablePhotoNaming(own, [reading("new-2.jpg", clear([NAME]), "2026-12-20", "new.jpg")]), null, "nor is a page of it");
  assert.equal(otherTimetablePhotoNaming(own, [reading("old.jpg", clear(OTHERS), "2026-11-02")]), null);
  assert.deepEqual(
    otherTimetablePhotoNaming(own, [
      reading("oldest.jpg", clear([NAME]), "2026-11-02T08:00:00Z"),
      reading("undated.jpg", clear([NAME]), null),
      reading("newer.jpg", clear([NAME]), "2026-12-03T08:00:00Z"),
    ]),
    { path: "newer.jpg", takenAt: "2026-12-03T08:00:00Z" },
    "the newest photo that names him, an undated one last",
  );

  assert.equal(isOnePhotoReading(clear([NAME])), true);
  assert.equal(isOnePhotoReading(clear([NAME], { page: 1, pages: 3 })), false, "🔴 a record merged from several photos cannot say which one names him");
  assert.equal(isOnePhotoReading(null), false);
}

function checkTheAdvice(): void {
  const otherPhoto = { path: "old.jpg", takenOn: "Thursday, 3 December 2026" };
  const cases: Array<[string, NonNullable<TimetableEvidence>]> = [
    ["another name", { verdict: "other_name", scheduleText: "x", hoursRead: null }],
    ["not a timetable", { verdict: "no_schedule", scheduleText: null, hoursRead: null, problem: "not_a_timetable" }],
    ["unreadable", { verdict: "unjudged", scheduleText: null, hoursRead: null, reason: "unreadable" }],
    ["on a screen", { verdict: "no_schedule", scheduleText: null, hoursRead: null, problem: "on_a_screen" }],
  ];
  for (const [what, evidence] of cases) {
    const before = adviseOnTimetable(evidence);
    const after = adviseOnTimetable({ ...evidence, otherPhoto });
    assert.equal(after.kind, "look", `🔴 ${what}: another photo is a thing to look at, never an Approve and never a Reject`);
    assert.equal(after.refusal, null, `${what}: a reject opens on no reason`);
    assert.equal(after.confident, false, `${what}: never ready`);
    assert.equal(after.code, "timetable_other_photo");
    assert.ok(after.reason.startsWith(before.reason), `${what}: what his own photo showed is still said`);
    assert.ok(after.reason.includes("Another photo of this building's timetable, taken on Thursday, 3 December 2026, names this customer."));
    assert.deepEqual(adviseOnTimetable({ ...evidence, otherPhoto: null }), before, `${what}: with no other photo nothing changes`);
  }
  const named: TimetableEvidence = { verdict: "match", scheduleText: "x", hoursRead: null };
  assert.deepEqual(adviseOnTimetable({ ...named, otherPhoto }), adviseOnTimetable(named), "his own photo naming him needs no other");
  assert.equal(adviseOnTimetable({ ...cases[0][1], otherPhoto }, true).code, "timetable_exempt", "a building with no timetable keeps the administrator's exception");
}

const BUILDING = "b0000000-0000-4000-8000-000000000001";
const ELSEWHERE = "b0000000-0000-4000-8000-000000000002";
const place = (id: string, photo: string, at: string, check: Row | null, building = BUILDING): Row => ({
  id,
  shared_place_id: building,
  photo_path: photo,
  captured_at: at,
  schedule_check: check,
  lat: 30,
  lon: 31,
  signboard_check: null,
});

function world(more: Partial<StandIn> = {}): StandIn {
  return {
    tables: {
      phoenix_crm_customers: [{ id: "c1", name: NAME }],
      phoenix_crm_places: [
        place("p1", "new.jpg", "2026-12-20T09:00:00Z", clear(OTHERS)),
        // Two customers seated on one older board: it was taken when the first of them was.
        place("p2", "old.jpg", "2026-12-05T09:00:00Z", clear([...OTHERS, NAME])),
        place("p3", "old.jpg", "2026-12-03T09:00:00Z", clear([...OTHERS, NAME])),
        place("p4", "far.jpg", "2026-12-21T09:00:00Z", clear([NAME]), ELSEWHERE),
      ],
      phoenix_crm_shared_places: [{ id: BUILDING, timetable_exempt_at: null }],
      phoenix_crm_timetable_pages: [],
      phoenix_crm_validation_reviews: [
        { id: "r1", status: "pending", customer_id: "c1", place_id: "p1", google: { verdict: "schedule", reason: "schedule_other_name", scheduleText: "x", legibility: "clear" } },
      ],
    },
    ...more,
  };
}

const ASK = [{ customerName: NAME, key: "r1", photoPath: "new.jpg", sharedPlaceId: BUILDING }];

async function checkTheReads(): Promise<void> {
  await withPostgrestStandIn(world(), async (seen) => {
    const found = await otherTimetablePhotosFor(ASK);
    assert.deepEqual(found.get("r1"), { path: "old.jpg", takenOn: "Thursday, 3 December 2026" }, "🔴 the older board of the SAME building, never another building's");
    assert.equal(seen.filter((entry) => entry.kind !== "read").length, 0, "it reads and writes nothing");

    const advice = await adviceOnWaitingReview("r1");
    assert.equal(advice?.code, "timetable_other_photo", "🔴 the advice kept with the decision is the one the row showed");
  });

  // Several photos on the older board: the page that carries the name is the one opened.
  const paged = world();
  paged.tables.phoenix_crm_places = [
    place("p1", "new.jpg", "2026-12-20T09:00:00Z", clear(OTHERS)),
    place("p2", "old.jpg", "2026-12-03T09:00:00Z", clear([...OTHERS, NAME], { page: 1, pages: 2 })),
  ];
  paged.tables.phoenix_crm_timetable_pages = [
    { photo_path: "old-2.jpg", first_photo_path: "old.jpg", shared_place_id: BUILDING, added_at: "2026-12-02T09:00:00Z", reading: clear([NAME]) },
  ];
  await withPostgrestStandIn(paged, async () => {
    assert.equal((await otherTimetablePhotosFor(ASK)).get("r1")?.path, "old-2.jpg", "🔴 the photo that names him, never the board's first");
  });

  await withPostgrestStandIn(world({ failReads: { phoenix_crm_timetable_pages: { status: 500, body: { message: "down" } } } }), async () => {
    assert.equal((await otherTimetablePhotosFor(ASK)).size, 0, "a failed read says nothing");
    assert.equal((await adviceOnWaitingReview("r1"))?.code, "timetable_other_name", "and the advice is what it always was");
  });
}

async function checkWhoIsAsked(): Promise<void> {
  const row = (more: Partial<ValidationReviewRow>): ValidationReviewRow =>
    ({ customerName: NAME, evidence: {}, photoKind: "schedule", photoPath: "new.jpg", reviewId: "r1", sharedPlaceId: BUILDING, status: "pending", ...more }) as unknown as ValidationReviewRow;
  await withPostgrestStandIn(world(), async (seen) => {
    const manager = row({});
    await markOtherTimetablePhotos([manager], false);
    assert.equal(manager.evidence.otherPhoto, undefined, "🔴 a manager's board never carries it");
    const decided = row({ status: "approved" });
    const clinic = row({ photoKind: "signboard", sharedPlaceId: null });
    await markOtherTimetablePhotos([decided, clinic], true);
    assert.equal(decided.evidence.otherPhoto ?? clinic.evidence.otherPhoto, undefined);
    assert.equal(seen.length, 0, "and nothing is read for a decided row or a clinic");
    const waiting = row({});
    await markOtherTimetablePhotos([waiting], true);
    assert.equal(waiting.evidence.otherPhoto?.path, "old.jpg");
  });
}

export async function runPhoenixCrmTimetableOtherPhotosTests(): Promise<void> {
  checkTheRule();
  checkTheAdvice();
  await checkTheReads();
  await checkWhoIsAsked();
}
