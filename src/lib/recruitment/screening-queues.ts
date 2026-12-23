// Recruitment / ATS — "what needs my attention right now?", answered as five piles.
//
// WHY THIS EXISTS. The screening queue could answer "who is next" and nothing else. Every other
// question a recruiter opens the module with — which CVs nobody has read, which ones are worth
// reading first, which ones are sitting unanswered with a manager, which ones might be the same
// person twice, who is being interviewed today — had to be reconstructed by hand out of eight
// dropdowns, and four of them could not be reconstructed at all.
//
// So this is the classifier behind the work-queue rail. It is PURE and it takes a structural row,
// for the same reason `red-flag.ts` and `screening-order.ts` are: the rule that decides what a
// recruiter is shown first is worth testing against a plain object rather than against 555
// production candidates, and the candidate list is a "use client" component, so a database import
// anywhere in this chain would drag the service-role client into the browser bundle.
//
// IT SORTS, IT NEVER HIDES. Every candidate is still reachable — "Everyone" is a queue too, and
// nothing here changes a status, removes a row, or decides anything about a person.

import { STALE_SEND_NUDGE_AFTER_DAYS } from "@/lib/recruitment/stale-send-thresholds";
import type { ScreeningBand } from "@/lib/recruitment/screening-order";
import type { CandidateStatus } from "@/lib/recruitment/candidate-status";

/**
 * The piles, in the order a recruiter should meet them.
 *
 * `all` is last and is deliberately part of the same vocabulary rather than a special case beside
 * it: a rail whose only escape from a narrowed pile is a different narrowed pile is a rail a
 * recruiter gets stuck in, and the empty case — a pile worked down to zero — is exactly where that
 * bites. Every screen that renders these renders `all` too.
 */
export const screeningWorkQueues = [
  "new",
  "recommended",
  "followed_up",
  "unsaved_findings",
  "not_a_cv",
  "manager_feedback",
  "duplicates",
  "interviews",
  "red_flagged",
  "all",
] as const;

export type ScreeningWorkQueue = (typeof screeningWorkQueues)[number];

/** The headline on the rail. Short — this sits in a 210px column. */
export const screeningWorkQueueLabels: Record<ScreeningWorkQueue, string> = {
  all: "Everyone",
  duplicates: "Duplicate review",
  followed_up: "Followed up",
  interviews: "Interviews today",
  manager_feedback: "Manager feedback",
  new: "New CVs",
  recommended: "Recommended",
  red_flagged: "Red-flagged",
  not_a_cv: "Not a CV",
  unsaved_findings: "CV data to save",
};

/** The second line, saying what the pile actually is rather than repeating its name. */
export const screeningWorkQueueDescriptions: Record<ScreeningWorkQueue, string> = {
  all: "Every CV in this pool",
  duplicates: "Same number or same name",
  followed_up: "Sent the same CV again",
  interviews: "Scheduled for today",
  manager_feedback: "Pending / overdue",
  new: "First review required",
  recommended: "Strong role fit",
  red_flagged: "Cannot be hired",
  not_a_cv: "A certificate or a photo",
  unsaved_findings: "Read but never written",
};

/**
 * The sentence shown when a pile is empty.
 *
 * Written per queue rather than one generic "nothing here", because the four of these that can
 * legitimately read zero mean four different things, and "no duplicate groups" is good news while
 * "no CVs at all" is a filter the recruiter should undo.
 */
export const screeningWorkQueueEmptyLabels: Record<ScreeningWorkQueue, string> = {
  all: "No CVs match the filters above.",
  duplicates: "No two records share a number or a name. Nothing to review.",
  followed_up: "Nobody here has sent the same CV again a day or more later.",
  interviews: "Nobody is being interviewed today.",
  manager_feedback: "Every CV sent to a manager has been answered.",
  new: "Every CV here has been reviewed at least once.",
  recommended: "No field-force or pharma CVs are waiting in this pool.",
  red_flagged: "Nothing here is ineligible or already rejected.",
  not_a_cv: "Every document here reads as a real CV.",
  unsaved_findings:
    "Every experience, national ID and job title the CV reader found is already on the record.",
};

/**
 * The bands that put a CV in `recommended`.
 *
 * Field force is the job Phoenix hires into; pharma-adjacent is a pharmacist or product manager,
 * which is a real read even when the seat is not theirs. Everything below that — sales in another
 * industry, an unreadable title, another field entirely — is a CV worth reading, not a CV worth
 * reading FIRST, and putting it here would make the word "recommended" mean nothing.
 */
const RECOMMENDED_BANDS: readonly ScreeningBand[] = ["field_force", "pharma_adjacent"];

/**
 * Everything the classifier needs about one candidate.
 *
 * Structural rather than `Candidate`, so a test fixture is six fields instead of sixty and so the
 * server can hand this in already-derived — the client must never re-run the band computation over
 * 555 rows to draw a rail.
 */
export type WorkQueueInput = {
  band: ScreeningBand;
  status: CandidateStatus | null;
  /** How many records share this person's identity key, counting this one. 1 means no twin. */
  duplicateCount: number;
  /** When this CV went to a manager, or null. The ISO stamp, so "how long" is answerable. */
  sentToManagerAt: string | null;
  /**
   * When somebody with the CV in hand answered — a manager's comment, or a decision recorded after
   * the send. Null means the send is still open, which is the whole point of the pile.
   */
  answeredAt: string | null;
  /** An interview scheduled for today, Cairo. */
  interviewToday: boolean;
  /** Ineligible or already rejected — see red-flag.ts. Kept out of the "worth reading" piles. */
  redFlagged: boolean;
  /**
   * How many of the three checked CV findings the reader produced and the record still lacks.
   *
   * Three, not the whole schema — see cv-findings.ts for why the badge is a pointer rather than a
   * total, and why reading the whole extraction for every row would be the most expensive thing the
   * page does.
   */
  unsavedFindings: number;
  /**
   * Sent the same CV again, themselves, a day or more after the first time (followUpCandidateIds).
   * Optional so a fixture that never mentions it reads as "no follow-up", which is nearly everyone.
   */
  followedUp?: boolean;
};

/** How many whole days a CV has been sitting with a manager, as at `now`. */
export function daysSinceSend(sentAt: string, now: Date): number {
  const sent = new Date(sentAt).getTime();
  if (!Number.isFinite(sent)) return 0;
  return Math.max(0, Math.floor((now.getTime() - sent) / 86_400_000));
}

/**
 * Has this CV been with a manager long enough to chase?
 *
 * Reads the SAME threshold the nightly stale-send check nudges on, imported rather than repeated.
 * The owner set three days himself on 2026-08-28 and was shown the objection before doing it; a
 * second copy of the number here is a second thing that can drift away from what actually fires.
 */
export function isManagerFeedbackOverdue(input: WorkQueueInput, now: Date): boolean {
  if (!input.sentToManagerAt || input.answeredAt) return false;
  return daysSinceSend(input.sentToManagerAt, now) >= STALE_SEND_NUDGE_AFTER_DAYS;
}

/**
 * Which piles this candidate is in. A candidate can be in several — that is not a defect.
 *
 * A brand-new medical rep CV is genuinely both "nobody has read this" and "worth reading first",
 * and forcing a single home for each row would mean one of those two rails lied about its own
 * size. The counts are counts of the pile, not a partition of the pool.
 */
export function workQueuesFor(input: WorkQueueInput): ScreeningWorkQueue[] {
  const queues: ScreeningWorkQueue[] = ["all"];

  // Unread and unjudged. Red-flagged rows are excluded: a rejected candidate or one whose CV states
  // a nationality we cannot hire is not "first review required" — a person already answered.
  if (!input.redFlagged && input.band !== "no_cv" && input.status === "new") queues.push("new");

  // Worth meeting first. Shortlisted stays in on purpose: a CV shortlisted but not yet sent is
  // still a recommendation waiting to be acted on, and dropping it the moment somebody agreed with
  // it would empty the pile of exactly the people it exists to surface.
  if (
    !input.redFlagged &&
    (input.status === "new" || input.status === "shortlisted") &&
    RECOMMENDED_BANDS.includes(input.band)
  ) {
    queues.push("recommended");
  }

  // Sent, and nothing has come back. Keyed on the send stamp and the answer, never on the status:
  // production carries sends whose status was later moved by hand, and a pile that empties because
  // somebody re-labelled a row is a pile that loses the candidate it was tracking.
  if (input.sentToManagerAt && !input.answeredAt) queues.push("manager_feedback");

  // Two records, one phone. Red-flagged rows are excluded for the same reason as above — merging a
  // rejected duplicate into a rejected duplicate is not work.
  if (!input.redFlagged && input.duplicateCount > 1) queues.push("duplicates");

  if (input.interviewToday) queues.push("interviews");

  // ── THE PILE THE POOL ALREADY HAD AND THIS RAIL DID NOT ─────────────────────────────────────────
  //
  // `red-flag.ts` exists because the owner's complaint was that CVs he cannot hire sit mixed in
  // among the ones he can, and the candidate pool answers it with a two-tab split
  // (partitionCandidatesByRedFlag). The rail never got one: 97 of 597 rows on 2026-09-05 — 96
  // rejected, 24 stating a nationality we cannot hire — were excluded from the piles above and then
  // left unsorted in "Everyone", which is the one pile a recruiter searches.
  //
  // It is its OWN pile rather than a filter on the others, and that is the point: these rows stay
  // fully visible, fully actionable and fully counted, just not in the way of the rest — the exact
  // words red-flag.ts uses about its own tabs.
  if (input.redFlagged) queues.push("red_flagged");

  // ── READ, BUT NEVER WRITTEN DOWN ──────────────────────────────────────────────────────────────
  //
  // 271 of 582 candidates on 2026-09-05 — 47% of the pool — carried an experience figure, a national
  // ID or a job title that the CV reader had found and nothing had saved. Not an extraction failure:
  // cv-auto-apply writes unattended only at high confidence, and `low` correctly waits for a human.
  // For a candidate created by automatic intake there was simply no screen where that human ever saw
  // the proposal, so it waited for a review that never came.
  //
  // A pile rather than a badge alone, because a badge makes it visible and a pile makes it WORKABLE:
  // without an address, clearing 271 of them means opening every CV in the pool to find out which.
  //
  // Red-flagged rows are excluded for the same reason they are excluded from every pile above —
  // saving a rejected candidate's job title is not work waiting on anybody.
  if (!input.redFlagged && input.unsavedFindings > 0) queues.push("unsaved_findings");

  // ── NOT A CV AT ALL ──────────────────────────────────────────────────────────────────────────
  //
  // 20 documents in the pool on 2026-09-05 are certificates, photographs or covering notes that
  // the reader judged not to be a CV. Everything about them was already right — the `no_cv` band
  // sorts them last, the row wears a "Not a CV" pill, the CV pane says so — except that they were
  // still counted in "New CVs", so first review read 20 too high and a screener working that pile
  // top to bottom still had to open each one to find out.
  //
  // Its OWN pile rather than a hidden exclusion, exactly as `red_flagged` is: these stay fully
  // visible, fully actionable and fully counted, just not in the way of the CVs.
  //
  // NOTHING IS FILED AND NOTHING IS REJECTED. A document that is not a CV does not mean a person
  // who is not a candidate — a WhatsApp applicant photographing a certificate is the commonest
  // shape here, and their real CV may arrive by another route. Moving them off the pool would
  // hide a live applicant to tidy a queue.
  if (input.band === "no_cv") queues.push("not_a_cv");

  // ── THEY CAME BACK TO ASK ────────────────────────────────────────────────────────────────────
  //
  // Owner, 20 Dec 2026: "add a Followed up filter to screening". The applicant sent the same CV again
  // a day or more later — the most interested people in the pool, already first in the queue order
  // (screening-order.ts) and now reachable as a list of their own. Red-flagged rows are left out, as
  // from every pile that means "work": a rejected applicant asking again is not waiting on anybody.
  if (!input.redFlagged && input.followedUp === true) queues.push("followed_up");

  return queues;
}

export type WorkQueueCounts = Record<ScreeningWorkQueue, number>;

/** An empty tally — every queue present at zero, so a rail never has to guard a missing key. */
export function emptyWorkQueueCounts(): WorkQueueCounts {
  return {
    all: 0,
    duplicates: 0,
    followed_up: 0,
    interviews: 0,
    manager_feedback: 0,
    not_a_cv: 0,
    unsaved_findings: 0,
    new: 0,
    recommended: 0,
    red_flagged: 0,
  };
}

/**
 * How many are in each pile, plus how many of the manager sends are overdue.
 *
 * The overdue figure is reported BESIDE the manager-feedback count rather than replacing it: "12
 * pending, 4 of them overdue" is two facts a recruiter acts on differently, and collapsing them
 * into one number loses the eight that are merely in flight.
 */
export function tallyWorkQueues<T>(
  items: readonly T[],
  describe: (item: T) => WorkQueueInput,
  now: Date,
): { counts: WorkQueueCounts; overdueManagerFeedback: number } {
  const counts = emptyWorkQueueCounts();
  let overdueManagerFeedback = 0;
  for (const item of items) {
    const input = describe(item);
    for (const queue of workQueuesFor(input)) counts[queue] += 1;
    if (isManagerFeedbackOverdue(input, now)) overdueManagerFeedback += 1;
  }
  return { counts, overdueManagerFeedback };
}
