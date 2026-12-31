// Recruitment / ATS — the DB half of a candidate merge (rules: candidate-merge.ts).
//
// Kept apart from candidate-merge.ts so the refusal rules stay unit testable without a Supabase
// client, the same split as contact-review / contact-review-service.
//
// EVERY WRITE OF THE MERGE IS ONE SQL FUNCTION, SO ONE TRANSACTION — `phx_merge_ats_candidates`
// (supabase/migrations/20261113161727_ats_candidate_merge_atomic.sql). The table lists below are the
// map that function follows, kept here because the summary reads its counts table by table and
// tests/candidate-merge-atomic.test.ts pins the SQL against every entry. Before 2026-11-13 these
// were ~20 separate PostgREST calls, and a failure part-way left a half merge.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { AccessContext } from "@/lib/auth/permissions";
import { canReviewCandidateContacts } from "@/lib/recruitment/access";
import { candidateDisplayName } from "@/lib/recruitment/candidate-display";
import {
  normalizeEmail,
  normalizeNationalId,
  normalizePhone,
} from "@/lib/recruitment/candidate-matching";
import {
  borrowableFields,
  describeBorrowedFields,
  describeCopiedHistoryLine,
  mergeBlockReason,
  mergeScreeningExtraAnswers,
  type BorrowedField,
  type MergeApplicationFacts,
} from "@/lib/recruitment/candidate-merge";
import { getCandidate } from "@/lib/recruitment/candidates";
import { mapCandidate, recruitmentDb, type CandidateDbRow } from "@/lib/recruitment/db";
import { mirrorCandidateCvsToDrive } from "@/lib/recruitment/drive-cv-mirror";
import { conflictError, notFoundError } from "@/lib/http/api-errors";
import { logError } from "@/lib/observability/log";
import type { Candidate } from "@/lib/recruitment/types";

export type CandidateMergeResult = {
  borrowedFields: string[];
  candidate: Candidate;
  /** History lines AND comments: both are copied, because neither can be re-pointed. */
  copiedAppendOnlyRows: number;
  duplicateName: string;
  /** What could not travel, in the recruiter's words. Empty on a clean merge. */
  leftBehind: string[];
  movedApplications: number;
  movedFiles: number;
  /** Booked interviews carried onto the survivor. Reported because a human already promised one. */
  movedInterviews: number;
  summary: string;
};

/**
 * Every table whose rows a merge simply re-points at the survivor, in the order it must move them.
 *
 * `ats_applications` goes FIRST on purpose. It is the only one here carrying a unique constraint
 * (`recruitment_applications_active_uidx`, one live application per person per requisition), so it
 * is the only move in this list that can be rejected by the database. Moving it before anything
 * else means a refusal we failed to predict leaves the duplicate whole rather than half-emptied.
 *
 * Two kinds of table are deliberately NOT here, each with its own list below, because an UPDATE of
 * `candidate_id` is the wrong verb for them:
 *
 *  - `dedupedChildTables` — unique on `(candidate_id, something)`, so a blind move can be refused.
 *  - `appendOnlyChildTables` — `ats_candidate_status_events`, where an UPDATE can NEVER succeed.
 *
 * `ats_candidate_source_context` is NOT here and must never be added — it is a VIEW over
 * `ats_cv_intake_events`, so it follows that table automatically.
 *
 * ── `ats_interview_bookings` — THE BOOKED INTERVIEW, ADDED 2026-09-27 ──────────────────────────
 *
 * It carries `candidate_id` with `ON DELETE CASCADE` and sat in none of the three lists, so a merge
 * DELETED the duplicate's booked interview. Silently: a cascade is not a refusal, so nothing was
 * reported and nothing was left behind to notice. The 2026-09-04 pass that rescued the five tables
 * below missed this one.
 *
 * And it is the likeliest row of all to be on the duplicate rather than the survivor, because
 * booking an interview is what CREATED these duplicates: `createInterviewBooking` makes a candidate
 * for an outside person, so the record a recruiter merges away is precisely the one holding the
 * interview. Measured on production 2026-09-27, all three byte-identical-CV duplicate pairs were one
 * intake record with 0 bookings and one calendar record with exactly 1 — merging the calendar record
 * away, which is the direction the owner chose on the AI-0025 pair, would have destroyed
 * three booked interviews and told nobody.
 *
 * Safe as a plain reassign: the only UNIQUE index on the table is its primary key on `id`, so
 * moving `candidate_id` cannot collide, and two interviews for one person is an ordinary state.
 *
 * ── THE PERSON'S OWN RECORDS LEFT TO THE FOREIGN KEY, ADDED 19 DEC 2026 ─────────────────────────
 *
 * The last five were reviewed on 19 Dec 2026 (owner: "Move the 8 tables") after the tab filing was
 * found cascading away. Each is something a person did about THIS applicant, so each belongs to
 * whichever record is kept (the Medical Rep interview results and recommendations, the other two of
 * the eight's CASCADE half, are append-only and COPIED — see `copiedVerbatimTables`):
 *
 *  - `ats_mr_area_manager_notices` — the notice an area manager got about a Medical Rep interview
 *    result. It also cascades from its result, so the merge function first points it at the result's
 *    copy, then this plain move carries any left over. Its unique index is (result_id, manager_hr_id),
 *    which neither move can collide on.
 *  - `ats_candidate_call_results` — HR's logged calls; the newest shows on the workspace row. CASCADE
 *    until now.
 *  - `ats_interview_request_items`, `ats_whatsapp_template_sends`, `whatsapp_inbox_conversations` —
 *    SET NULL until now, so a merge left them pointing at nobody: the chat fell off the kept record.
 *    A chat HR unlinked by hand already has no candidate and is never touched.
 *
 * `ats_whatsapp_email_checks` (24 Dec 2026) is the bot's question about an address that cannot receive mail. The
 * applicant's reply is saved on the record it names, so it follows the person to the kept one.
 *
 * None has a unique index on `candidate_id` or an append-only trigger, so the plain move cannot be
 * refused, and the app reads every one of them as a list per person, so the kept record holding both
 * records' rows is an ordinary state.
 */
export const childTables = [
  "ats_applications",
  "ats_interview_bookings",
  "ats_files",
  "ats_candidate_cv_extractions",
  "ats_cv_intake_events",
  "ats_mr_area_manager_notices",
  "ats_candidate_call_results",
  "ats_interview_request_items",
  "ats_whatsapp_template_sends",
  "ats_whatsapp_email_checks",
  "whatsapp_inbox_conversations",
] as const;

/** How the merge summary names the plain moves it reports beyond interviews, files and applications. */
const childTableNouns: Partial<Record<(typeof childTables)[number], { plural: string; singular: string }>> = {
  ats_candidate_call_results: { plural: "logged calls", singular: "logged call" },
  whatsapp_inbox_conversations: { plural: "WhatsApp chats", singular: "WhatsApp chat" },
};

/** One unique-constrained child table, and how to move its rows safely. */
type DedupedChildTable = {
  /** The column naming the exact rows to move. `id` everywhere except ats_candidate_views. */
  identityColumn: string;
  /** The column the unique INDEX is on, alongside candidate_id. */
  keyColumn: string;
  /** Set when the unique index is PARTIAL; rows outside the predicate can never collide. */
  onlyWhen: { column: string; value: string } | null;
  /** True when the table has NO foreign key, so a blocked row would outlive the duplicate. */
  orphansOnDelete: boolean;
  plural: string;
  singular: string;
  table: string;
};

/**
 * The child tables that are UNIQUE on `(candidate_id, <key>)`, so moving a row can be refused.
 *
 * A collision here is ordinary rather than exceptional — the same manager being sent both records
 * of one person is exactly what makes them a duplicate — so the merge predicts it instead of
 * letting the database raise a 23505 half-way through. `phx_merge_ats_candidates` decides, by the
 * same rule as `splitRowsByExistingKey` (a NULL or empty key never blocks; a PARTIAL index's
 * predicate applies on both sides); the survivor's own row always wins, and the duplicate's is
 * reported to the recruiter and then left to die with the delete. Every field of every entry here
 * is mirrored in that function, and tests/candidate-merge-atomic.test.ts fails if the two drift.
 *
 * `keyColumn` must name the column the unique INDEX is actually on, which is not always the
 * obvious one: `ats_candidate_manager_folders` is unique on `manager_hr_id_norm`, not on the
 * `manager_hr_id` sitting beside it.
 *
 * `identityColumn` is how the movable rows are then named in the UPDATE. It is `id` everywhere
 * except `ats_candidate_views`, which HAS NO `id` COLUMN AT ALL — its primary key is
 * `(candidate_id, viewer_hr_id)`. Selecting `id` there answers 42703, which is why that table
 * cannot simply be appended to `childTables` above.
 *
 * ── ONE CHILD TABLE IS DELIBERATELY IN NONE OF THE THREE LISTS ─────────────────────────────────
 *
 * `ats_candidate_call_actions` — the manager's "I will call" / "Skip" — is not registered anywhere
 * here, and that is a decision rather than an omission. It carries TWO unique indexes, not one:
 * (candidate_id, manager_hr_id) and a PARTIAL one on (candidate_id) where action = 'will_call',
 * which is what keeps a reservation single across every manager. This shape models one index per
 * table, so a survivor claimed by manager A and a duplicate claimed by manager B would move cleanly
 * past the first index and raise 23505 on the second, HALF WAY THROUGH a merge that has already
 * moved the other tables.
 *
 * So its rows are left to the foreign key, which cascades them away with the duplicate. The loss is
 * bounded and fails in the safe direction: a claim that disappears leaves the CV unreserved with its
 * phone number hidden from everybody, which is where every CV starts, and a skip that disappears
 * puts one CV back in one manager's folder. Both are one press to redo. Reserving the survivor to
 * the wrong manager, or failing a live merge outright, are the two outcomes this avoids.
 */
export const dedupedChildTables: readonly DedupedChildTable[] = [
  {
    identityColumn: "id",
    keyColumn: "manager_hr_id",
    onlyWhen: null,
    orphansOnDelete: false,
    plural: "manager sends",
    singular: "manager send",
    table: "ats_candidate_manager_sends",
  },
  {
    identityColumn: "id",
    keyColumn: "manager_hr_id_norm",
    onlyWhen: null,
    // No foreign key, so a row left pointing at the duplicate survives the delete as an orphan
    // rather than cascading away. Blocked rows here are removed by hand below.
    orphansOnDelete: true,
    plural: "manager filings",
    singular: "manager filing",
    table: "ats_candidate_manager_folders",
  },
  {
    identityColumn: "id",
    keyColumn: "manager_hr_id",
    // `ats_candidate_district_returns_open_unique` is PARTIAL — it constrains open rows only, so a
    // resolved return never collides and always travels.
    onlyWhen: { column: "status", value: "open" },
    orphansOnDelete: false,
    plural: "district returns",
    singular: "district return",
    table: "ats_candidate_district_returns",
  },
  {
    identityColumn: "viewer_hr_id",
    keyColumn: "viewer_hr_id",
    onlyWhen: null,
    orphansOnDelete: false,
    plural: "view markers",
    singular: "view marker",
    table: "ats_candidate_views",
  },
  {
    identityColumn: "id",
    keyColumn: "folder_id",
    onlyWhen: null,
    // Unique on (folder_id, candidate_id) and, by design, no foreign key — a filing must never block a
    // candidate delete. Unlisted, the duplicate's filings survived every merge as ghosts: the folder
    // counted a CV nobody could open, and the survivor was missing from a folder the recruiter had put
    // them in (audit, 2026-09-12). A folder BOTH records sit in keeps the survivor's row; the
    // duplicate's is removed below.
    orphansOnDelete: true,
    plural: "folder filings",
    singular: "folder filing",
    table: "ats_cv_folder_items",
  },
  {
    identityColumn: "id",
    keyColumn: "role_tab",
    onlyWhen: null,
    // The workspace tab a person is filed in (Needs placing is having none). Unique on
    // (candidate_id, role_tab) with ON DELETE CASCADE, and it sat in none of these lists until
    // 19 Dec 2026, so every merge silently DELETED the duplicate's filing — Mohamed Nabil Bakr's
    // Talent Acquisition filing went that way the day the owner said "Merge the duplicates". A tab
    // both records are filed in keeps the survivor's row; the function then fills only that row's
    // BLANK region and area from the duplicate's (reported as `filled`), so a merge never leaves a
    // filed Medical Rep back in Needs placing for want of an area.
    orphansOnDelete: false,
    plural: "tab filings",
    singular: "tab filing",
    table: "ats_candidate_placements",
  },
];

/** One table whose rows may only be copied, never re-pointed. */
type AppendOnlyChildTable = {
  /**
   * Whether the duplicate's originals can be removed once copied.
   *
   * This is the ONE thing the two tables disagree about, and getting it wrong fails in opposite
   * directions: deleting where it is forbidden throws, and NOT deleting where it is allowed leaves
   * orphans behind, since neither table has a foreign key to cascade them away.
   */
  canDeleteOriginals: boolean;
  /** The columns carried over verbatim, so a copy sits in history where it actually happened. */
  columns: string[];
  /** The free-text column the provenance note is appended to. */
  noteColumn: string;
  plural: string;
  singular: string;
  table: string;
};

/**
 * Tables a merge may only ever APPEND to, so their rows are copied rather than moved.
 *
 * Both refuse an UPDATE of `candidate_id` outright, and BOTH were reached the hard way:
 *
 *  - `ats_candidate_status_events` carries `ats_candidate_status_events_immutable`, a
 *    BEFORE DELETE OR UPDATE row trigger raising `restrict_violation` for every role, plus a
 *    TRUNCATE guard. It sat in `childTables` — and LAST — until 2026-09-04, so its guaranteed
 *    failure landed after the files, extractions and intake events had already moved. Two of
 *    twenty-three production merges stopped there, each leaving the duplicate an empty shell that
 *    reads as "a candidate with no CV" rather than as a merge that stopped half-way.
 *  - `ats_candidate_comments` carries `ats_candidate_comments_no_update`, which refuses the same
 *    UPDATE with a different message ("delete and write a new comment instead"). The 2026-09-04 fix
 *    for the first table left this one in `childTables`, where it would have failed in EXACTLY the
 *    same way for any duplicate carrying a comment. Caught by rehearsing a full merge on staging,
 *    which is the only step that would have caught it: every catalogue read had been about the
 *    table the incident named.
 *
 * A trigger sweep across every child table of `ats_candidates` confirms these two are the whole
 * set — no other one carries a trigger at all.
 *
 * They differ on the originals. Status events cannot be deleted either, so the duplicate's rows
 * stay behind pointing at a candidate that no longer exists — not a leak to tidy up later, but an
 * append-only audit table keeping its own history, which is what was asked for. A comment CAN be
 * deleted, and has no foreign key, so its original must be removed or it outlives the duplicate as
 * an orphan.
 */
export const appendOnlyChildTables: readonly AppendOnlyChildTable[] = [
  {
    canDeleteOriginals: false,
    columns: ["actor_hr_id", "created_at", "from_status", "note", "to_status"],
    noteColumn: "note",
    plural: "history lines",
    singular: "history line",
    table: "ats_candidate_status_events",
  },
  {
    canDeleteOriginals: true,
    columns: ["author_hr_id", "author_job_title", "author_name", "body", "created_at"],
    noteColumn: "body",
    plural: "comments",
    singular: "comment",
    table: "ats_candidate_comments",
  },
];

/**
 * Rows that point at a candidate through a column of their OWN naming, which `reassign` cannot
 * move — it keys every child on `candidate_id`.
 *
 * The WhatsApp classification session is the only one today, and it is deliberately not in
 * `childTables` above: it is not a child record. It outlives the merge, it holds the applicant's
 * own answers, and `applied_candidate_id` is the note saying which record those answers were
 * written onto. Left pointing at the deleted duplicate it says they went somewhere that no longer
 * exists, so anything resolving a conversation back to a candidate finds nothing — which reads as
 * "this applicant never applied", not as a broken link. Two sessions were found in exactly that
 * state in production on 2026-09-02, both stranded by a merge run minutes earlier.
 *
 * `whatsapp_inbox_messages.saved_to_candidate_id` (19 Dec 2026) is the note saying which applicant
 * an inbox attachment was saved to. The file itself moves with `ats_files`; this column was SET NULL
 * by the delete, so the inbox stopped saying where the attachment went.
 *
 * Keep this list BELOW childTables: recruitment-candidate-merge.test.ts slices childTables to the
 * first `] as const` in the file, so a second one above it silently empties what that test reads.
 */
export const linkedByOwnColumn = [
  { column: "applied_candidate_id", table: "ats_whatsapp_classification_sessions" },
  { column: "saved_to_candidate_id", table: "whatsapp_inbox_messages" },
] as const;

/**
 * Every OTHER table with a foreign key to `ats_candidates`: the merge moves none of their rows, so
 * the database decides what becomes of the duplicate's — `cascade` deletes them with it, `set null`
 * keeps them pointing at nobody.
 *
 * WHY THIS LIST EXISTS: `ats_candidate_placements` sat in no list at all until 19 Dec 2026, and its
 * cascade silently deleted the duplicate's tab filing on every merge — nothing anywhere could notice,
 * because a cascade is not a refusal. `tests/candidate-merge-atomic.test.ts` now reads every foreign
 * key to `ats_candidates` in `supabase/schema/production.sql` and fails on one that is in neither a
 * merge list nor here, so the next table like it is a decision, never an accident.
 *
 * Every entry is a decision (reviewed 19 Dec 2026; the eight that belong to the person now travel —
 * see childTables and linkedByOwnColumn):
 *
 *  - `ats_candidate_call_actions` — see `dedupedChildTables`' header.
 *  - The two CV meaning-search tables — derived from the CV text, ONE row per candidate (primary key
 *    candidate_id), so the duplicate's row could not move onto a kept record that has its own. The
 *    meaning-search refresh (cv-meaning-vectors.ts) rebuilds the kept record's row from its newest CV
 *    reading — the duplicate's readings moved across with ats_candidate_cv_extractions — so deleting
 *    the duplicate's row loses nothing.
 *
 * A new entry here is a reviewed decision with its reason written above, never a parking place.
 * Moving one into a merge list needs the same table in a new migration of the function.
 */
export const leftToTheForeignKey = [
  { column: "candidate_id", onDelete: "cascade", table: "ats_candidate_call_actions" },
  { column: "candidate_id", onDelete: "cascade", table: "ats_candidate_cv_embeddings" },
  { column: "candidate_id", onDelete: "cascade", table: "ats_candidate_cv_embeddings_bge_m3" },
] as const;

/**
 * Medical Rep hiring's two append-only tables, COPIED onto the kept record with every column verbatim
 * (19 Dec 2026, owner: "Move the 8 tables").
 *
 * Both carry `phx_ats_mr_hiring_append_only`, a BEFORE UPDATE OR DELETE row trigger that refuses an
 * UPDATE outright and lets a DELETE through only when it is a cascade. So a re-point can never work —
 * the staging rehearsal of the first draft failed on exactly that, 23001 — and until this date the
 * cascade was what happened: deleting the duplicate deleted its interview results, with the rating,
 * the comment and the area HR confirmed at the 1st interview (which outranks the tab filing), and its
 * proposed salary and joining date.
 *
 * A copy keeps who decided, what and when (`created_at` and `by_hr_id` carried verbatim), and the
 * original still goes with the duplicate by the cascade the trigger allows. No provenance line is
 * written into the comment, unlike `appendOnlyChildTables`: the comment is the interviewer's own words
 * that a manager reads, and the merge's own history line on the kept record already says what came
 * across. An area manager's notice about a result is pointed at the result's copy first, or it would
 * cascade away with the original.
 */
export const copiedVerbatimTables = [
  {
    columns: [
      "booking_id", "step", "result", "rating", "comment", "decided_without_dsm", "by_hr_id", "created_at",
      "confirmed_area_name", "confirmed_line",
    ],
    plural: "Medical Rep interview results",
    singular: "Medical Rep interview result",
    table: "ats_mr_hiring_step_results",
  },
  {
    columns: ["booking_id", "recommendation", "proposed_salary", "proposed_joining_date", "note", "by_hr_id", "created_at"],
    plural: "hiring recommendations",
    singular: "hiring recommendation",
    table: "ats_mr_hiring_recommendations",
  },
] as const;

type ApplicationScopeRow = {
  candidate_id: unknown;
  converted_employee_hr_id?: unknown;
  requisition_id: unknown;
  stage: unknown;
};

/** Both candidates' applications, with the job title of the opening each one is against. */
async function loadApplicationFacts(
  supabase: SupabaseClient,
  candidateIds: readonly string[],
): Promise<Map<string, MergeApplicationFacts[]>> {
  const byCandidate = new Map<string, MergeApplicationFacts[]>();
  for (const id of candidateIds) byCandidate.set(id, []);

  const { data, error } = await supabase
    .from("ats_applications")
    .select("candidate_id,converted_employee_hr_id,requisition_id,stage")
    .in("candidate_id", [...candidateIds]);
  if (error) throw error;

  const rows = (data ?? []) as ApplicationScopeRow[];
  const requisitionIds = [...new Set(rows.map((row) => String(row.requisition_id ?? "")).filter(Boolean))];
  const titles = new Map<string, string>();
  if (requisitionIds.length > 0) {
    const { data: requisitions, error: requisitionError } = await supabase
      .from("ats_requisitions")
      .select("id,job_title")
      .in("id", requisitionIds);
    if (requisitionError) throw requisitionError;
    for (const row of (requisitions ?? []) as { id: unknown; job_title: unknown }[]) {
      titles.set(String(row.id ?? ""), String(row.job_title ?? ""));
    }
  }

  for (const row of rows) {
    const candidateId = String(row.candidate_id ?? "");
    const bucket = byCandidate.get(candidateId);
    if (!bucket) continue;
    const requisitionId = String(row.requisition_id ?? "");
    bucket.push({
      convertedEmployeeHrId: row.converted_employee_hr_id ? String(row.converted_employee_hr_id) : null,
      requisitionId,
      requisitionTitle: titles.get(requisitionId) ?? null,
      stage: String(row.stage ?? ""),
    });
  }
  return byCandidate;
}

/** The one SQL function that performs every write of a merge, in one transaction. */
export const MERGE_CANDIDATES_RPC = "phx_merge_ats_candidates";

/** The SQLSTATE the merge function raises when a row read a moment earlier is gone under the lock. */
export const MERGE_RACE_SQLSTATE = "PX409";

/** What the recruiter reads when another merge or delete got there first. */
export const MERGE_RACE_MESSAGE =
  "This candidate was merged or changed by someone else a moment ago; refresh and try again.";

function isMergeRaceError(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === MERGE_RACE_SQLSTATE;
}

/** What `phx_merge_ats_candidates` answers: counts per table, and the survivor row when it changed. */
type MergeOutcome = {
  candidate: CandidateDbRow | null;
  copied: Record<string, unknown>;
  deduped: Record<string, unknown>;
  reassigned: Record<string, unknown>;
  relinked: Record<string, unknown>;
};

function objectOrEmpty(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function readMergeOutcome(data: unknown): MergeOutcome {
  const bag = objectOrEmpty(data);
  const candidate = objectOrEmpty(bag.candidate);
  return {
    candidate: Object.keys(candidate).length > 0 ? (candidate as CandidateDbRow) : null,
    copied: objectOrEmpty(bag.copied),
    deduped: objectOrEmpty(bag.deduped),
    reassigned: objectOrEmpty(bag.reassigned),
    relinked: objectOrEmpty(bag.relinked),
  };
}

/** A row count the function reported; anything that is not a whole number reads as none. */
function countIn(bag: Record<string, unknown>, key: string): number {
  const value = Number(bag[key]);
  return Number.isFinite(value) && value > 0 ? Math.trunc(value) : 0;
}

/** Today in Cairo, as the recruiter would write it. */
function cairoToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());
}

/**
 * Joins a duplicate candidate record into the one being kept, then deletes the duplicate.
 *
 * TypeScript decides; ONE SQL function writes. This side holds the gate, the reads, the refusal
 * (`mergeBlockReason`), the choice of what the survivor borrows, the provenance wording of a copied
 * row and the summary. Everything that touches a row runs inside `phx_merge_ats_candidates`, one
 * transaction, in this order:
 *
 *  1. lock BOTH candidate rows FOR UPDATE, lowest id first, and refuse if either is gone — so a
 *     second click, or a second recruiter merging the same pair, loses cleanly instead of racing;
 *  2. move the deduped tables (`dedupedChildTables`), dropping a row whose key the survivor holds;
 *  3. move every plain child row (`childTables`) — applications first;
 *  4. copy the append-only history (`appendOnlyChildTables`) and the Medical Rep interview results
 *     and recommendations (`copiedVerbatimTables`), pointing each area-manager notice at its copy;
 *  5. repoint the records that link by a column of their own naming (`linkedByOwnColumn`);
 *  6. delete the duplicate;
 *  7. only THEN fill the survivor's blanks from `p_borrow` — whitelisted column by column in SQL.
 *
 * A failure at ANY step rolls back every step. Before 2026-11-13 these were separate PostgREST
 * calls, and the order above was the only protection: on 2026-09-04 two of twenty-three production
 * merges stopped at the status-events copy, leaving a duplicate with 0 files and 0 extractions that
 * read to a recruiter as "a candidate with no CV". The order is kept for the reasons it was chosen —
 * step 7 still comes after step 6 because `national_id` and `email` each carry a partial UNIQUE
 * index, so the duplicate has to free a value before the survivor can borrow it.
 *
 * `deps` exists for tests only; production passes nothing.
 */
export async function mergeCandidates(
  access: AccessContext,
  input: { duplicateId: string; survivorId: string },
  deps: CandidateMergeDeps = {},
): Promise<CandidateMergeResult> {
  // A merge writes the two columns dedupe itself is decided on (email_norm / phone_norm), so it is
  // gated on who may work the pipeline — the same authority as the contact review, not the broader
  // read gate. It is deliberately NOT Super Admin only: duplicates are Talent Acquisition's daily
  // problem, and a merge nobody with the problem can run is a merge that never happens.
  if (!canReviewCandidateContacts(access)) {
    throw new Error("Forbidden: only the Super Admin can merge candidate records.");
  }

  const survivorId = String(input.survivorId ?? "").trim();
  const duplicateId = String(input.duplicateId ?? "").trim();
  if (!survivorId || !duplicateId) throw new Error("Both the candidate to keep and the duplicate are required.");

  const supabase = deps.client ?? recruitmentDb();
  const loadCandidate = deps.loadCandidate ?? getCandidate;
  const mirrorCvs = deps.mirrorCvs ?? mirrorCandidateCvsToDrive;

  const [survivor, duplicate] = await Promise.all([loadCandidate(survivorId), loadCandidate(duplicateId)]);
  const applications = await loadApplicationFacts(supabase, [survivorId, duplicateId]);

  const blocked = mergeBlockReason({
    duplicate,
    duplicateApplications: applications.get(duplicateId) ?? [],
    survivor,
    survivorApplications: applications.get(survivorId) ?? [],
  });
  // An id that is not there BEFORE the merge starts is a 404 in mergeBlockReason's own words — never
  // the 409 below, which is kept for a row that vanished between this read and the lock.
  if (!survivor || !duplicate) throw notFoundError(blocked ?? "Candidate not found.");
  if (blocked) throw new Error(blocked);

  // Captured BEFORE the duplicate is deleted — after the function runs there is nothing left to read.
  const borrowed = borrowableFields(survivor, duplicate);
  // TWO DIFFERENT OFFER LETTERS CANNOT BOTH SURVIVE ONE MERGE, and this is the one skipped field
  // that has to be said out loud. `borrowableFields` fills a blank and steps over a collision, which
  // is the right rule for every fact on a CV — those can be re-read from the document. An offer
  // letter is joined to a person by this pointer and by nothing else, so a silent skip leaves a real
  // letter, in Offers, pointed at from nowhere. The letter itself is untouched; what is lost is the
  // only thread back to it, and only a human can say which of the two stands.
  const strandedOffer =
    Boolean(duplicate.offerId) && Boolean(survivor.offerId) && duplicate.offerId !== survivor.offerId;
  const { changed: extraAnswersChanged, merged: mergedExtraAnswers } = mergeScreeningExtraAnswers(
    survivor.screeningExtraAnswers,
    duplicate.screeningExtraAnswers,
  );
  // 40% of full_name holds a whole forwarded-mail envelope, so the stored value is not the name —
  // candidateDisplayName is what turns it back into one.
  const duplicateName = candidateDisplayName(duplicate.fullName) || "this duplicate record";

  // What the survivor borrows, decided here and whitelisted again column by column in SQL.
  const borrow: Record<string, unknown> = { ...borrowedPayload(borrowed) };
  if (extraAnswersChanged) borrow.screening_extra_answers = mergedExtraAnswers;

  // The provenance line a copied row carries. The SQL appends it to the row's own note exactly as
  // describeCopiedHistoryLine does (the note trimmed, one space, this line; or this line alone).
  const mergedOn = cairoToday();
  const provenance = (table: string) => describeCopiedHistoryLine({ duplicateId, existingNote: null, mergedOn, table });

  // Steps 1–7, ONE transaction. A refusal anywhere leaves both records exactly as they were.
  const { data, error } = await supabase.rpc(MERGE_CANDIDATES_RPC, {
    p_borrow: borrow,
    p_comment_provenance: provenance("ats_candidate_comments"),
    p_duplicate_id: duplicateId,
    p_status_event_provenance: provenance("ats_candidate_status_events"),
    p_survivor_id: survivorId,
  });
  if (error) {
    // A LOST RACE IS A 409, NEVER A 404. Both rows were read a moment ago, so a row the function
    // cannot lock is one a concurrent merge or delete just took — the recruiter refreshes and sees
    // what happened. An id that never existed is refused above, before the function is called.
    if (isMergeRaceError(error)) throw conflictError(MERGE_RACE_MESSAGE, "merge_race");
    throw error;
  }
  const outcome = readMergeOutcome(data);

  // Step 2's counts. A blocked row is one the survivor already held its own of, so it was dropped.
  const blockedDeduped: { count: number; plural: string; singular: string }[] = [];
  const leftBehind: string[] = [];
  const movedDeduped: { count: number; plural: string; singular: string }[] = [];
  let filledFilings = 0;
  for (const spec of dedupedChildTables) {
    const counts = objectOrEmpty(outcome.deduped[spec.table]);
    const moved = countIn(counts, "moved");
    const blocked = countIn(counts, "blocked");
    // Only ats_candidate_placements reports it: a blocked tab filing whose region and area went onto
    // the kept record's blank one in the same tab.
    filledFilings += countIn(counts, "filled");
    if (moved > 0) movedDeduped.push({ count: moved, plural: spec.plural, singular: spec.singular });
    if (blocked > 0) {
      blockedDeduped.push({ count: blocked, plural: spec.plural, singular: spec.singular });
      leftBehind.push(
        `${countedNoun(blocked, spec.singular, spec.plural)} could not move across — the record being `
        + `kept already had its own, so ${blocked === 1 ? "it was" : "they were"} dropped.`,
      );
    }
  }

  // Step 3's counts.
  let movedApplications = 0;
  let movedFiles = 0;
  let movedInterviews = 0;
  const movedRecords: { count: number; plural: string; singular: string }[] = [];
  for (const table of childTables) {
    const moved = countIn(outcome.reassigned, table);
    const noun = childTableNouns[table];
    if (noun && moved > 0) movedRecords.push({ count: moved, ...noun });
    if (table === "ats_applications") movedApplications = moved;
    if (table === "ats_files") movedFiles = moved;
    // Counted and reported, not merely moved. An interview is the one thing on a merged record that
    // a human has already promised to another human, so the recruiter has to be told which record
    // it now sits on — a silent move would leave them looking for it on the row that is gone.
    if (table === "ats_interview_bookings") movedInterviews = moved;
  }

  // Step 4's counts. An INSERT is the only verb these tables permit, so their rows are copied, not
  // moved — and the summary says "copied" for exactly that reason.
  const copied: { count: number; plural: string; singular: string }[] = [];
  let copiedAppendOnlyRows = 0;
  // The interview results lead: of what is copied, they are what a manager decides on.
  for (const spec of [...copiedVerbatimTables, ...appendOnlyChildTables]) {
    const count = countIn(outcome.copied, spec.table);
    copiedAppendOnlyRows += count;
    if (count > 0) copied.push({ count, plural: spec.plural, singular: spec.singular });
  }

  // Step 7's result: the survivor as the function left it, read inside the same transaction.
  let merged = survivor;
  if ((borrowed.length > 0 || extraAnswersChanged) && outcome.candidate) {
    merged = mapCandidate(outcome.candidate);
  }

  const summary = buildSummary({
    blockedDeduped,
    borrowed,
    copied,
    duplicateName,
    extraAnswersChanged,
    filledFilings,
    movedApplications,
    movedDeduped,
    movedFiles,
    movedInterviews,
    movedRecords,
    strandedOffer,
  });
  // Outside the transaction on purpose: its note IS the summary, which is built from the counts the
  // function returned, and it is best effort — see recordMergeEvent.
  await recordMergeEvent(supabase, {
    actorHrId: access.hrId ?? null,
    candidateId: survivorId,
    note: summary,
    status: merged.status,
  });

  // Step 8 — RE-FILE THE CABINET, because a merge is the one event that changes a CV's NAME without
  // ever touching the CV.
  //
  // A mirrored file is called `<person> - <number>.<ext>` and nothing else, and `copyLabelsFor` adds
  // an arrival-date label ONLY when one candidate holds more than one CV. Both records held one each
  // a moment ago, so both files sit in Drive under the plain name — and now that they are siblings on
  // one record, both names are wrong in the same way: identical, in one folder, with nothing to tell
  // a recruiter which document is which. The FOLDER can move too, since `cabinetPathFor` reads the
  // surviving record's answers and the duplicate's are gone.
  //
  // Measured on production 2026-09-21, after 19 merges: NINE folders were left holding two different
  // documents under one file name. Re-running the mirror renamed every one. Nothing else in the
  // system would have done it — the file rows are never written to again, so no later intake or
  // classification event revisits them, and the wrong name stays until somebody notices by hand.
  //
  // IT CANNOT FAIL THE MERGE. `mirrorCandidateCvsToDrive` logs and swallows its own errors, and the
  // database work above is already committed: a Drive outage must not turn a finished merge into an
  // exception the caller reads as "nothing happened". And it never runs for a merge the function
  // refused — that threw above, before this line.
  await mirrorCvs(survivorId);

  return {
    borrowedFields: borrowed.map((field) => field.label),
    candidate: merged,
    copiedAppendOnlyRows,
    duplicateName,
    leftBehind,
    movedApplications,
    movedFiles,
    movedInterviews,
    summary,
  };
}

/** Seams for tests. Production passes nothing and gets the real client, reader and Drive mirror. */
export type CandidateMergeDeps = {
  client?: SupabaseClient;
  loadCandidate?: (id: string) => Promise<Candidate | null>;
  mirrorCvs?: (candidateId: string) => Promise<unknown>;
};

/**
 * The borrowed values as columns — plus the `_norm` twin of each of the three identity columns.
 *
 * Nothing in the database maintains those: `candidatePayload`/`updateCandidatePayload` recompute
 * them in TypeScript on every write. A merge that set `email` without `email_norm` would leave the
 * survivor findable by a recruiter and invisible to dedup, which is how the duplicate got created.
 */
function borrowedPayload(borrowed: readonly BorrowedField[]): Record<string, string | number | null> {
  const payload: Record<string, string | number | null> = {};
  for (const field of borrowed) {
    payload[field.column] = field.value;
    if (field.key === "email") payload.email_norm = normalizeEmail(String(field.value));
    if (field.key === "phone") payload.phone_norm = normalizePhone(String(field.value));
    if (field.key === "nationalId") payload.national_id_norm = normalizeNationalId(String(field.value));
  }
  return payload;
}

/** "1 file" / "3 files" — the count is always shown, because "some" is not an answer. */
function countedNoun(count: number, singular: string, plural: string): string {
  return count === 1 ? `1 ${singular}` : `${count} ${plural}`;
}

/** "a", "a and b", "a, b and c" — the house list, matching describeBorrowedFields. */
function listPhrase(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

function buildSummary(input: {
  blockedDeduped: readonly { count: number; plural: string; singular: string }[];
  borrowed: readonly BorrowedField[];
  copied: readonly { count: number; plural: string; singular: string }[];
  duplicateName: string;
  extraAnswersChanged: boolean;
  /** Kept tab filings whose blank region and area were filled from the duplicate's filing in the same tab. */
  filledFilings: number;
  movedApplications: number;
  movedDeduped: readonly { count: number; plural: string; singular: string }[];
  movedFiles: number;
  movedInterviews: number;
  /** The person's other records the merge moved: interview results, recommendations, calls, chats. */
  movedRecords: readonly { count: number; plural: string; singular: string }[];
  strandedOffer: boolean;
}): string {
  const parts: string[] = [`Merged the duplicate record for ${input.duplicateName}.`];
  const moved: string[] = [];
  // Interviews lead the list: of everything a merge moves, the booked interview is the only row a
  // person is already expecting to happen, so it is the one the recruiter must see first.
  if (input.movedInterviews > 0) {
    moved.push(countedNoun(input.movedInterviews, "booked interview", "booked interviews"));
  }
  if (input.movedFiles > 0) moved.push(countedNoun(input.movedFiles, "file", "files"));
  if (input.movedApplications > 0) {
    moved.push(countedNoun(input.movedApplications, "application", "applications"));
  }
  for (const entry of input.movedDeduped) moved.push(countedNoun(entry.count, entry.singular, entry.plural));
  for (const entry of input.movedRecords) moved.push(countedNoun(entry.count, entry.singular, entry.plural));
  if (moved.length > 0) parts.push(`Moved ${listPhrase(moved)} across.`);
  if (input.copied.length > 0) {
    const copied = input.copied.map((entry) => countedNoun(entry.count, entry.singular, entry.plural));
    parts.push(
      `Copied ${listPhrase(copied)} onto this record — those are append-only, so the rows are copied `
      + "rather than moved.",
    );
  }
  const filledIn: string[] = [];
  if (input.borrowed.length > 0) filledIn.push(describeBorrowedFields(input.borrowed));
  if (input.extraAnswersChanged) filledIn.push("screening question answers");
  parts.push(filledIn.length > 0 ? `Filled in the ${listPhrase(filledIn)}.` : "Nothing was missing here, so no details changed.");
  // Last, and never omitted: a merge that dropped something has to say so on the one line the
  // recruiter is shown, or a partial merge is indistinguishable from a clean one. Grouped into ONE
  // sentence rather than one per table — three tables collide together far more often than any one
  // does alone, and three near-identical sentences in a row read as a stutter, not as three facts.
  if (input.blockedDeduped.length > 0) {
    const dropped = input.blockedDeduped.map((entry) => countedNoun(entry.count, entry.singular, entry.plural));
    const total = input.blockedDeduped.reduce((sum, entry) => sum + entry.count, 0);
    parts.push(
      `${listPhrase(dropped)} could not move across — the record being kept already had its own, so `
      + `${total === 1 ? "it was" : "they were"} dropped.`,
    );
  }
  // A tab filing both records held kept the survivor's — but where the survivor's lacked its region or
  // area, it took the duplicate's. Said, because it moves the person out of Needs placing.
  if (input.filledFilings > 0) {
    parts.push(
      input.filledFilings === 1
        ? "The kept record's tab filing took the region and area it was missing from the duplicate's."
        : `${input.filledFilings} of the kept record's tab filings took the region and area they were missing from the duplicate's.`,
    );
  }
  // Said in full rather than counted, because it is one fact about one person and the recruiter has
  // to be able to act on it without opening anything: which letter stands is a decision, and this
  // sentence is the only place the question ever gets asked.
  if (input.strandedOffer) {
    parts.push(
      "The duplicate record pointed at a DIFFERENT job offer letter, and the record being kept "
      + "already had one of its own, so the letter itself is untouched in Offers but nothing points "
      + "at it from here any more. Re-link it on this record if it is the offer that stands.",
    );
  }
  return parts.join(" ");
}

/**
 * One line on the survivor's decision history saying what was joined into it.
 *
 * Best effort, and for the same reason updateCandidateStatus writes its own event that way: the
 * merge has already happened by this point and cannot be undone by throwing. A missing history
 * line is a gap; reporting a completed merge as a failure would invite a second click, and the
 * second click would refuse because the duplicate is already gone.
 */
async function recordMergeEvent(
  supabase: SupabaseClient,
  input: {
    actorHrId: string | null;
    candidateId: string;
    note: string;
    status: string;
  },
): Promise<void> {
  const { error } = await supabase.from("ats_candidate_status_events").insert({
    actor_hr_id: input.actorHrId,
    candidate_id: input.candidateId,
    // The status did not move — this line is here for its note. Writing the same value on both
    // sides keeps it out of any "changed from X to Y" reading of the history.
    from_status: input.status,
    note: input.note,
    to_status: input.status,
  });
  if (error) {
    logError("Candidates merged but the history line could not be written", {
      error,
      labels: {
        candidate_id: input.candidateId,
        event: "candidate_merge_event_write_failed",
      },
    });
  }
}
