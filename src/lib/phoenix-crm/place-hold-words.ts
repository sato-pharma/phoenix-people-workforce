/**
 * Phoenix CRM — why a request card waits on Place checks, in the approver's words.
 *
 * Owner, 9 Dec 2026, on the note beside his own Approve: it said "Google Maps could not confirm this
 * customer's place" on eight cards, and Google Maps had held none of their nine places — production held two
 * timetables photographed off a screen, one photo with no timetable, one timetable nobody could read, one
 * that did not name the doctor, two signs nobody could read, one in another script and one with no name. Of
 * the 17 places waiting company-wide that night only two were Google's. The sentence was written when the
 * Google listing was the only thing that could hold a place (October 2026); the sign reader and the timetable
 * reader hold far more now, on the same review row.
 *
 * 🔴 THE CAUSE IS READ FROM THE DETECTOR AND ITS REASON TOGETHER, NEVER THE REASON ALONE. `unreadable` is
 * written by the sign reader AND the timetable reader (457 and 266 reviews), and `schedule_missing` is also
 * what a timetable photographed off a screen is filed under — `heldBecause` is what tells the two apart.
 *
 * Pure: the server words the sentence (`withPlaceCheckHolds`, `decideListRequest`) and the card only shows
 * it. Read by whoever decides the step, never by the rep (Golden Rule #1).
 */

/** What held a place, in the ways the approver is told about. */
export type PlaceHoldCause =
  | "timetable_on_screen"
  | "timetable_handwritten"
  | "timetable_missing"
  | "timetable_other_name"
  | "timetable_unread"
  | "sign_other_name"
  | "sign_no_name"
  | "sign_handwritten"
  | "sign_other_script"
  | "sign_unread"
  | "google"
  | "unknown";

/** The three fields of the review's evidence record that say what held it (`signboardHoldRecord`, `scheduleHoldRecord`). */
export type PlaceHoldEvidence = { verdict: string | null; reason: string | null; heldBecause: string | null };

/** What holds one customer's request: how many of his places wait, and what held the one waiting longest. */
export type PlaceHold = { cause: PlaceHoldCause; places: number };

/**
 * Who reads the sentence. The Administrator approves through the hold; whoever decides Place checks is sent
 * there; everyone else is told the request waits for that decision.
 */
export type PlaceHoldReader = "administrator" | "decides_place" | "waits";

const GOOGLE_VERDICTS = new Set(["no_listing", "far_listing", "mismatch"]);
const GOOGLE_REASONS = new Set(["no_confident_listing", "lookup_failed", "listing_far", "listing_off"]);

export function placeHoldCause(evidence: PlaceHoldEvidence): PlaceHoldCause {
  const { verdict, reason, heldBecause } = evidence;
  if (verdict === "schedule") {
    // A screen photo is filed under `schedule_missing`, so it is asked first.
    if (heldBecause === "timetable_on_a_screen") return "timetable_on_screen";
    if (heldBecause === "timetable_handwritten") return "timetable_handwritten";
    if (reason === "schedule_other_name" || heldBecause === "name_not_on_timetable") return "timetable_other_name";
    if (reason === "schedule_missing" || heldBecause === "timetable_missing") return "timetable_missing";
    return "timetable_unread";
  }
  if (verdict === "signboard") {
    if (reason === "sign_other_name") return "sign_other_name";
    if (reason === "sign_no_name") return "sign_no_name";
    if (reason === "sign_handwritten") return "sign_handwritten";
    if (reason === "not_comparable") return "sign_other_script";
    return "sign_unread";
  }
  // One review of 2026 carries Google's reason and no verdict at all.
  if ((verdict !== null && GOOGLE_VERDICTS.has(verdict)) || (reason !== null && GOOGLE_REASONS.has(reason))) return "google";
  return "unknown";
}

/** Each cause as the end of "… is waiting on Place Checks because …". */
const CAUSE_CLAUSE: Record<PlaceHoldCause, string> = {
  timetable_on_screen: "the timetable was photographed on a phone or computer screen, not in the building",
  timetable_handwritten: "the timetable in the photo is written by hand",
  timetable_missing: "the system found no timetable in the photo",
  timetable_other_name: "the system did not find this customer's name on the timetable in the photo",
  timetable_unread: "the system could not read the timetable in the photo",
  sign_other_name: "the sign in the photo names somebody else",
  sign_no_name: "no sign in the photo names this customer",
  sign_handwritten: "the name in the photo is written by hand on a piece of paper",
  sign_other_script: "the sign is written in another script from this customer's name, so the system could not compare them",
  sign_unread: "the system could not read the sign in the photo",
  google: "Google Maps could not confirm it",
  unknown: "the system could not confirm it",
};

const READER_TAIL: Record<PlaceHoldReader, string> = {
  administrator: "You can approve this request now as the Administrator, or decide the place first.",
  decides_place: "Approve or reject the place there first, then approve this request.",
  waits: "This request can be approved once the place is decided.",
};

/** The note on the card, and the refusal of an Approve pressed anyway: what is waiting, why, and what its reader can do. */
export function placeHoldSentence(hold: PlaceHold, reader: PlaceHoldReader): string {
  const clause = CAUSE_CLAUSE[hold.cause];
  const waiting =
    hold.places > 1
      ? `This customer has ${hold.places} places waiting on Place Checks. The one waiting longest is held because ${clause}.`
      : `This customer's place is waiting on Place Checks because ${clause}.`;
  return `${waiting} ${READER_TAIL[reader]}`;
}
