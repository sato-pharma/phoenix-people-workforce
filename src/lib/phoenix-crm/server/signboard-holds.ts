/**
 * Phoenix CRM — a place the DOOR held because its signboard did not confirm the customer, and the
 * system's own work on it before the Super Admin is asked (owner, 2026-10-17).
 *
 * His words, asked on the Place checks page about the photos filed "Not readable": *"how come any
 * unreadable should be not validated, should be wait until the system check and I manual approve or
 * reject"* — answered "Hold; re-read; else you decide". So the door saves every unconfirmed place HELD
 * (`signboardDoorHolds`), the rep reads "The system is checking this place", and this file:
 *
 *   1. re-reads the place right after the rep's reply, then hourly, up to `SIGNBOARD_HELD_MAX_READS`
 *      reads in all (`rereadHeldPlaceSignboard`: a blind read, then a guided read whose answer only a
 *      blind close look may confirm). A read nobody answered spends nothing, but a place the hourly run
 *      alone cannot read `HELD_SIGNBOARD_MAX_LOST_READS` runs in a row is handed over as if spent;
 *   2. 🔴 APPROVES THE HOLD ITSELF ON A CONFIRMED MATCH, through the SAME
 *      `phoenix_crm_decide_validation_review` approve the Super Admin's own button runs, as the actor
 *      `SYSTEM` — so one approve path, one audit shape, and the board can say "the system" approved it;
 *   3. tells the Super Admin only when it is DONE — every read spent, nothing confirmed — rather than
 *      at the door, because until then there is nothing for him to decide.
 *
 * THREE THINGS IT NEVER DOES, each of which would look like a tidy-up:
 *
 *   - it never REJECTS. A frame nobody can read is the Super Admin's; the system only ever says yes;
 *   - it never touches a Google hold (`google.verdict` is a Google kind there, never `signboard`), nor a
 *     VENUE — a building is the Super Admin's own decision since he un-validated the 19 with no
 *     timetable (2026-10-17), and the first capture of a building never has one yet;
 *   - it never tells the rep anything. He reads his customer validated, or still being checked.
 */

import { hasAiApiKey } from "@/lib/ai/openai-client";
import { afterResponse } from "@/lib/http/after-response";
import { logError } from "@/lib/observability/log";
import { approvalNeedsFullName } from "@/lib/phoenix-crm/pm-name-rules";
import type { OrgSeat } from "@/lib/phoenix-crm/scope";
import { callPhoenixCrm, selectByIds, throwIfError } from "@/lib/phoenix-crm/server/db";
import { shareAcrossLinesQuietly } from "@/lib/phoenix-crm/server/line-twins";
import { loadPhoenixCrmOrg } from "@/lib/phoenix-crm/server/org";
import { boardReadForStoredPlace, recordPlaceSignboard, rereadHeldPlaceSignboard } from "@/lib/phoenix-crm/server/signboard-check";
import {
  heldReviewNeedsFullName,
  notifyValidationReviewWaiting,
  withdrawValidationNotConfirmed,
  withdrawValidationReviewWaiting,
} from "@/lib/phoenix-crm/server/validation-reviews";
import {
  heldSignboardCheckToKeep,
  heldSignboardLostReadToKeep,
  heldSignboardOutcome,
  heldSignboardReaderIsDown,
  heldSignboardReadHappened,
  SIGNBOARD_HELD_MAX_READS,
  signboardApplies,
  signboardNameIsUsable,
  signboardReadsRecorded,
  signboardWaitsOnANote,
  type PhoenixCrmSignboardCheck,
} from "@/lib/phoenix-crm/signboard-rules";
import type { PhoenixCrmListType } from "@/lib/phoenix-crm/types";
import { getSupabaseAdmin } from "@/lib/supabase/server";

type Row = Record<string, unknown>;

/**
 * Who decided, when the system did. Upper-case because `phoenix_crm_decide_validation_review`
 * upper-cases its actor, and the same word the manager-plan expiry already writes. No person has it.
 */
export const SIGNBOARD_SYSTEM_ACTOR = "SYSTEM";

/** The decision note the board shows beside "the system" — the one sentence of why. */
const SIGNBOARD_SYSTEM_APPROVAL_NOTE = "The system read the customer's name on the signboard.";

/** Places re-read in one hourly run, and how long the run may keep starting them. */
const HELD_SIGNBOARD_RECHECK_LIMIT = 12;
const HELD_SIGNBOARD_RECHECK_BUDGET_MS = 50_000;
const HELD_SIGNBOARD_RECHECK_CONCURRENCY = 4;

export type HeldSignboardPlace = {
  reviewId: string;
  placeId: string;
  customerId: string;
  seatId: string;
  repHrId: string;
  isTest: boolean;
  photoPath: string;
  customerName: string;
  listType: PhoenixCrmListType;
  /** The brick the place's GPS resolved to — an AM name's town word (`signNamesCustomer`). */
  photoBrick: string | null;
  /** Reads already recorded on the place, the door's included. */
  readsSoFar: number;
  /** The place's `signboard_check`: its lost reads, and whether it already waits on a handwritten note. */
  storedCheck?: unknown;
};

export type HeldSignboardSettlement = "approved" | "again" | "done" | "lost" | "unread";

/**
 * Approve a held place as the system, because a reading confirmed the customer's name — through the SAME
 * `phoenix_crm_decide_validation_review` approve the Super Admin's own button runs. False when it did not
 * land: he decided it first (`review_decided`), or the review is gone, and his decision stands. One
 * approve for the hourly re-read, the one-off read of the old places and the rep's new photo alike.
 * False too for a clinic customer still short of a first and last name, who is left waiting (14 Nov 2026, below).
 *
 * `note` is the one sentence of why, which the board shows beside "the system". The sign-wins rule
 * (owner, 23 Nov 2026; `server/sign-wins.ts`) approves through here with its own sentence, because it
 * approves a place Google held, not one the sign held.
 */
export async function approveHeldSignboardBySystem(reviewId: string, note: string = SIGNBOARD_SYSTEM_APPROVAL_NOTE): Promise<boolean> {
  let approved: Row;
  try {
    // Phoenix CRM validation audit, 14 Nov 2026: Place checks never approves a clinic customer with one
    // or two names (owner, 2026-11-07: "Send them back to the rep"), and the two deciders' approve is
    // refused for one — but this approve called the function directly and asked nothing. It asks the
    // same gate now. A short name is left WAITING, never rejected: the system only ever says yes, and
    // the rejection with `short_name` is a decider's press. A gate that cannot be read approves nothing.
    if (await heldReviewNeedsFullName(reviewId)) return false;
    approved = await callPhoenixCrm<Row>("phoenix_crm_decide_validation_review", {
      p: {
        review_id: reviewId,
        actor_hr_id: SIGNBOARD_SYSTEM_ACTOR,
        decision: "approve",
        note,
        refusal_reason: null,
      },
    });
  } catch (error) {
    logError("Phoenix CRM held signboard approval did not land", {
      error,
      labels: { event: "phoenix_crm_held_signboard_approve_skipped" },
    });
    return false;
  }
  // A notice may already be in his bell from an older hold; it is answered now.
  await withdrawValidationReviewWaiting(reviewId);
  // Validated, so validated on the other two lines of his area too (owner, 2026-11-12; line-twins.ts).
  const customerId = typeof approved?.customer_id === "string" ? approved.customer_id : null;
  // Phoenix CRM validation audit, 14 Nov 2026: and the "validate again" notice an earlier refusal left
  // in the rep's bell is answered. The two callers in the rep's own save withdrew it themselves; the
  // hourly re-read and the one-off read of the old places did not, so a customer the system approved
  // overnight kept a bell asking for a photo already accepted. Never throws.
  if (customerId && approved?.validated === true) await withdrawValidationNotConfirmed(customerId);
  await afterResponse("phoenix-crm: share a system-approved validation across the lines", () => shareAcrossLinesQuietly(customerId));
  return true;
}

/** Whether a held review still waits, asked after the system's approve did not land: no means somebody decided it first, or it could not be read. Never throws. */
async function heldReviewStillWaits(reviewId: string): Promise<boolean> {
  try {
    const { data, error } = await getSupabaseAdmin().from("phoenix_crm_validation_reviews").select("status").eq("id", reviewId).maybeSingle();
    return !error && (data as Row | null)?.status === "pending";
  } catch {
    return false;
  }
}

/**
 * Read one held place once more and act on what the read says. Never throws: it runs after a rep's
 * reply and inside a cron, and the place is already saved and held whatever happens here.
 *
 * `lost` is a place whose decision raced the Super Admin's own (he approved or rejected it first, and
 * the RPC answered `review_decided`) — his decision stands and nothing more is done. `unread` is a read
 * the reader never answered (`heldSignboardReadHappened`): nothing is written and nothing is spent.
 */
export async function settleHeldSignboard(
  place: HeldSignboardPlace,
  context: { seat: OrgSeat | undefined },
): Promise<HeldSignboardSettlement> {
  try {
    // 🔴 A NOTE WRITTEN BY HAND IS HIS AT ONCE (owner, 27 Dec 2026, "Make slips wait too"): the reads are spent
    // without reading, so neither this pass nor the next can approve the place on a reading that missed the pen.
    if (signboardWaitsOnANote(place.storedCheck)) {
      await recordPlaceSignboard(place.placeId, heldSignboardCheckToKeep(place.storedCheck as PhoenixCrmSignboardCheck, SIGNBOARD_HELD_MAX_READS, "done"));
      if (!place.isTest && context.seat) {
        await notifyValidationReviewWaiting({ customerName: place.customerName, repHrId: place.repHrId, reviewId: place.reviewId, seat: context.seat });
      }
      return "done";
    }
    // One board, read once (owner, 20 Dec 2026): a doctor photographed since in front of the same board
    // may have had it read with this one's name on it — that confirms him without another read of his.
    const read =
      (await boardReadForStoredPlace(place.placeId, { customerName: place.customerName, listType: place.listType })) ??
      (await rereadHeldPlaceSignboard({
        customerName: place.customerName,
        listType: place.listType,
        photoBrick: place.photoBrick,
        photoPath: place.photoPath,
      }));
    // No key, or a reader that never answered (out of credit, down, timing out), is no read at all:
    // nothing is spent, and the place waits for the next run.
    if (!heldSignboardReadHappened(read)) return "unread";
    const reads = place.readsSoFar + 1;
    const outcome = heldSignboardOutcome(read, reads);
    // Phoenix CRM validation audit, 14 Nov 2026: a confirmed sign on a clinic customer with one or two
    // names is not the system's to approve (`approveHeldSignboardBySystem` refuses it). Left as an
    // ordinary "approved or lost", it would be re-read every hour to the same answer and then drop out
    // of the queue with nobody told. So it is handed over the way a place that lost its reads is: the
    // reading is kept as it is, every read is recorded as spent, and the Super Admin is told now.
    if (outcome === "approve" && approvalNeedsFullName({ listType: place.listType, customerName: place.customerName })) {
      await recordPlaceSignboard(place.placeId, heldSignboardCheckToKeep(read, SIGNBOARD_HELD_MAX_READS, "done"));
      if (!place.isTest && context.seat) {
        await notifyValidationReviewWaiting({
          customerName: place.customerName,
          repHrId: place.repHrId,
          reviewId: place.reviewId,
          seat: context.seat,
        });
      }
      return "done";
    }
    await recordPlaceSignboard(place.placeId, heldSignboardCheckToKeep(read, reads, outcome));

    if (outcome === "approve") {
      if (await approveHeldSignboardBySystem(place.reviewId)) return "approved";
      // 🔴 A CONFIRMED SIGN WHOSE APPROVAL DID NOT LAND IS HANDED TO HIM, NEVER LEFT IN SILENCE (23 Dec 2026,
      // the code review). The read above is spent, so the hourly queue never meets this place again, and
      // `lost` told nobody. `lost` is only a review he decided first; one still waiting is one the approve
      // call failed on, and he is told now, as for any hold the system gives up on.
      if (!(await heldReviewStillWaits(place.reviewId))) return "lost";
      await recordPlaceSignboard(place.placeId, heldSignboardCheckToKeep(read, SIGNBOARD_HELD_MAX_READS, "done"));
      if (!place.isTest && context.seat) {
        await notifyValidationReviewWaiting({ customerName: place.customerName, repHrId: place.repHrId, reviewId: place.reviewId, seat: context.seat });
      }
      return "done";
    }
    if (outcome === "done" && !place.isTest && context.seat) {
      await notifyValidationReviewWaiting({
        customerName: place.customerName,
        repHrId: place.repHrId,
        reviewId: place.reviewId,
        seat: context.seat,
      });
    }
    return outcome;
  } catch (error) {
    logError("Phoenix CRM held signboard re-read failed", { error, labels: { event: "phoenix_crm_held_signboard_failed" } });
    return "again";
  }
}

/**
 * Every place held by the SIGNBOARD and still waiting, oldest hold first — the ones the system still
 * has reads left on. A review raised by Google carries a Google verdict and is never here.
 *
 * Read in two steps rather than one filter over a JSON number: the reads left are counted here, in
 * code, from the place's own stored check — a wrong JSON filter reads as an empty queue with nothing
 * going red (this module's own rule for the night's backlog).
 */
export async function loadHeldSignboardPlaces(options: { limit?: number; includeSpent?: boolean } = {}): Promise<HeldSignboardPlace[]> {
  // Every page, not the first 500: a caller asking "is this place held?" must never read a hold past
  // the cap as no hold at all. `limit` (none = every one) trims the result, never the read.
  const reviews: Row[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await getSupabaseAdmin()
      .from("phoenix_crm_validation_reviews")
      .select("id, place_id, customer_id, seat_id, is_test, created_by_hr_id, created_at")
      // Both kinds: a first validation, and another clinic of a customer already validated
      // (`added_place`), whose approve settles the review and leaves the customer as he is.
      .eq("status", "pending")
      .eq("is_test", false)
      .eq("google->>verdict", "signboard")
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, from + 999);
    throwIfError(error);
    const page = (data ?? []) as Row[];
    reviews.push(...page);
    if (page.length < 1000) break;
  }
  if (reviews.length === 0) return [];

  const [places, customers] = await Promise.all([
    selectByIds<Row>("phoenix_crm_places", "id, photo_path, brick_name, status, signboard_check, shared_place_id", "id", reviews.map((row) => String(row.place_id))),
    selectByIds<Row>("phoenix_crm_customers", "id, name, list_type", "id", reviews.map((row) => String(row.customer_id))),
  ]);
  const placeById = new Map(places.map((row) => [String(row.id), row]));
  const customerById = new Map(customers.map((row) => [String(row.id), row]));

  const held: HeldSignboardPlace[] = [];
  for (const review of reviews) {
    const place = placeById.get(String(review.place_id));
    const customer = customerById.get(String(review.customer_id));
    if (!place || !customer || place.status !== "active" || place.shared_place_id) continue;
    const listType = String(customer.list_type ?? "") as PhoenixCrmListType;
    const customerName = String(customer.name ?? "");
    const photoPath = String(place.photo_path ?? "");
    if (!photoPath || !signboardApplies(listType) || !signboardNameIsUsable(customerName)) continue;
    const readsSoFar = signboardReadsRecorded(place.signboard_check);
    if (!options.includeSpent && readsSoFar >= SIGNBOARD_HELD_MAX_READS) continue;
    held.push({
      customerId: String(review.customer_id),
      customerName,
      isTest: review.is_test === true,
      listType,
      photoBrick: typeof place.brick_name === "string" && place.brick_name.trim() ? place.brick_name : null,
      photoPath,
      placeId: String(review.place_id),
      readsSoFar,
      repHrId: String(review.created_by_hr_id ?? ""),
      reviewId: String(review.id),
      seatId: String(review.seat_id ?? ""),
      storedCheck: place.signboard_check,
    });
  }
  return options.limit === undefined ? held : held.slice(0, options.limit);
}

/** The ids of every place a signboard hold is waiting on — so the night's backlog leaves them to this file. */
export async function loadHeldSignboardPlaceIds(): Promise<Set<string>> {
  const held = await loadHeldSignboardPlaces({ includeSpent: true });
  return new Set(held.map((place) => place.placeId));
}

export type HeldSignboardRecheckResult = {
  read: number;
  approved: number;
  /** Places that spent their last read this run and are now the Super Admin's. */
  done: number;
  moreWaiting: boolean;
  /** Places the reader never answered; none of their reads was spent. */
  unread: number;
  skipped: "no_api_key" | "reader_unavailable" | null;
};

/**
 * The hourly re-read of held places — riding the visit roll-up's hourly fire, after it. Allowed to
 * throw on the queue read (the caller catches it, so the roll-up is never failed by it); never on one
 * place, because `settleHeldSignboard` swallows its own.
 */
export async function runHeldSignboardRecheck(
  options: { limit?: number; budgetMs?: number } = {},
): Promise<HeldSignboardRecheckResult> {
  const result: HeldSignboardRecheckResult = { approved: 0, done: 0, moreWaiting: false, read: 0, skipped: null, unread: 0 };
  if (!hasAiApiKey()) return { ...result, skipped: "no_api_key" };
  const limit = Math.max(1, Math.min(options.limit ?? HELD_SIGNBOARD_RECHECK_LIMIT, 50));
  const deadline = Date.now() + (options.budgetMs ?? HELD_SIGNBOARD_RECHECK_BUDGET_MS);
  const queue = await loadHeldSignboardPlaces({ limit });
  result.moreWaiting = queue.length >= limit;
  if (queue.length === 0) return result;
  const org = await loadPhoenixCrmOrg();

  let next = 0;
  const unanswered: HeldSignboardPlace[] = [];
  const worker = async (): Promise<void> => {
    while (next < queue.length) {
      if (Date.now() >= deadline) {
        result.moreWaiting = true;
        return;
      }
      // The reader is down (out of credit, say): stop asking it, and spend no place's reads on it.
      if (heldSignboardReaderIsDown({ answered: result.read, unread: result.unread })) {
        result.moreWaiting = true;
        result.skipped = "reader_unavailable";
        return;
      }
      const place = queue[next];
      next += 1;
      const settled = await settleHeldSignboard(place, { seat: org.seats.get(place.seatId) });
      if (settled === "unread") {
        result.unread += 1;
        unanswered.push(place);
        continue;
      }
      result.read += 1;
      if (settled === "approved") result.approved += 1;
      if (settled === "done") result.done += 1;
    }
  };
  await Promise.all(Array.from({ length: Math.min(HELD_SIGNBOARD_RECHECK_CONCURRENCY, queue.length) }, () => worker()));
  // A place the run could not read while it read others is counted, and handed to him after
  // `HELD_SIGNBOARD_MAX_LOST_READS` such runs in a row; a run that read nobody counts nothing.
  for (const place of unanswered) {
    if (await keepLostHeldSignboard(place, result.read, { seat: org.seats.get(place.seatId) })) result.done += 1;
  }
  return result;
}

/**
 * Count one more lost read on a held place, and when that is its last, record every read spent and tell
 * the Super Admin as a spent read does. True when the place became his. Never throws.
 */
async function keepLostHeldSignboard(
  place: HeldSignboardPlace,
  runAnswered: number,
  context: { seat: OrgSeat | undefined },
): Promise<boolean> {
  try {
    const kept = heldSignboardLostReadToKeep(place.storedCheck, runAnswered);
    if (!kept) return false;
    await recordPlaceSignboard(place.placeId, kept.check);
    if (kept.done && !place.isTest && context.seat) {
      await notifyValidationReviewWaiting({
        customerName: place.customerName,
        repHrId: place.repHrId,
        reviewId: place.reviewId,
        seat: context.seat,
      });
    }
    return kept.done;
  } catch (error) {
    logError("Phoenix CRM held signboard lost read was not recorded", {
      error,
      labels: { event: "phoenix_crm_held_signboard_lost_read_failed" },
    });
    return false;
  }
}
