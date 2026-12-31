import assert from "node:assert/strict";
import { createHmac } from "node:crypto";

import { POST as facebookWebhook } from "../app/api/webhooks/facebook/route.ts";
import type { AccessContext } from "../src/lib/auth/permissions.ts";
import { issueOfferAcceptToken } from "../src/lib/offers/accept-token.ts";
import { loadJoiningForm } from "../src/lib/offers/joining-form-service.ts";
import { drainInboundIntake } from "../src/lib/recruitment/inbound/intake-worker.ts";
import {
  createInterviewBooking,
  updateInterviewBooking,
  updateInterviewSession,
  type InterviewCalendarCaller,
} from "../src/lib/recruitment/interview-calendar.ts";
import { cairoDateKey, cairoLocalToUtc, isBookableDay } from "../src/lib/recruitment/interview-calendar-week.ts";
import { createJobPostTitle, saveJobPostTitleArabic, updateJobPostTitle } from "../src/lib/recruitment/job-posts/service.ts";
import type { JobPostTitleDraft } from "../src/lib/recruitment/job-posts/titles.ts";
import { buildCandidateHireHref, loadHireOptions } from "../src/lib/recruitment/workspace/hire.ts";
import { outboundCalls, withPostgrestStandIn, writesTo, writtenRow, type Failure, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";

// The fixes of the recruitment review (#1482, 23 Dec 2026) that shipped with no test of their own. Each one is
// the real function against the shared in-memory database. The seventh, the office scanner's pile, is in
// tests/hiring-document-scan-inbox.test.ts beside the rest of that screen.

/** The session's own id is the lowercase comparison key; the stored spelling is B-10. */
const HR: AccessContext = { hrId: "b-10", loginId: "stand-in", role: "Super Admin", scope: "company", source: "session" };
const OWNER: InterviewCalendarCaller = { access: HR, link: null, own: "owner" };

const uuid = (last: number) => `11111111-1111-4111-8111-${String(last).padStart(12, "0")}`;
const CANDIDATE = uuid(1);
const TIMED_OUT = { body: { code: "57014", message: "canceling statement: timed out" }, status: 500 };

// ── Interviews ──────────────────────────────────────────────────────────────────────────────────

const BOOKINGS = "ats_interview_bookings";
const SESSION = uuid(100);
const TEN = 10 * 60;
const SLOT_TAKEN = /That slot is already taken/;
const ZOOM = { accountId: "stand-in-account", clientId: "stand-in-client", clientSecret: "stand-in", hostUser: "host@example.test" };

/** A day the calendar books, about two weeks on. */
const DAY = (() => {
  for (let ahead = 14; ahead < 21; ahead += 1) {
    const key = cairoDateKey(new Date(Date.now() + ahead * 24 * 60 * 60 * 1000));
    if (isBookableDay(key)) return key;
  }
  throw new Error("no bookable day in a week");
})();
const at = (minutes: number) => cairoLocalToUtc(DAY, minutes).toISOString();

const booking = (id: string, minutes: number, fields: Row = {}): Row => ({
  candidate_id: CANDIDATE,
  created_at: at(0),
  duration_minutes: 30,
  id,
  outcome: null,
  panelist_hr_ids: [],
  platform: "in_office",
  session_id: SESSION,
  shared_with_hr_ids: [],
  starts_at: at(minutes),
  updated_at: at(0),
  zoom_meeting_id: null,
  zoom_status: "not_needed",
  ...fields,
});

/** The calendar, with the database's own rule in it: one session's slot holds one booking. */
function calendar(bookings: Row[]): StandIn {
  const standIn: StandIn = {
    outbound: (seen) => (seen.method === "DELETE" ? { body: null, status: 200 } : { body: { access_token: "stand-in", expires_in: 3600 }, status: 200 }),
    tables: {
      ats_candidates: [{ full_name: "Stand In Applicant", id: CANDIDATE }],
      [BOOKINGS]: bookings,
      ats_interview_sessions: [
        { created_at: at(0), duration_minutes: 120, id: SESSION, platform: "in_office", slot_minutes: 30, starts_at: at(TEN), title: "Stand-in day", updated_at: at(0), zoom_meeting_id: null, zoom_status: "not_needed" },
      ],
      employees: [{ full_name: "Stand In Manager", hr_id: "B-10", job_title: "HR Manager" }],
    },
  };
  standIn.failWrites = {
    [BOOKINGS]: (seen) => {
      const row = writtenRow(seen);
      const id = seen.params.get("id")?.replace("eq.", "");
      const own = standIn.tables[BOOKINGS].find((held) => held.id === id);
      const session = "session_id" in row ? row.session_id : own?.session_id;
      if (!session || row.starts_at === undefined) return null;
      const held = standIn.tables[BOOKINGS].some((other) => other.id !== id && other.session_id === session && other.starts_at === row.starts_at);
      return held ? { body: { code: "23505", message: "duplicate key value violates unique constraint" }, status: 409 } : null;
    },
  };
  return standIn;
}

/** Somebody else takes the slot between this request's read of it and its save. */
function takenBeforeTheSave(standIn: StandIn, minutes: number): void {
  const oneToASlot = standIn.failWrites![BOOKINGS] as (seen: Seen) => Failure | null;
  let taken = false;
  standIn.failWrites![BOOKINGS] = (seen) => {
    if (!taken) standIn.tables[BOOKINGS].push(booking(uuid(99), minutes));
    taken = true;
    return oneToASlot(seen);
  };
}

async function oneBookingToASlot() {
  const taken = calendar([]);
  takenBeforeTheSave(taken, TEN);
  await withPostgrestStandIn(taken, async () => {
    await assert.rejects(
      createInterviewBooking(OWNER, { candidateId: CANDIDATE, sessionId: SESSION, startMinutes: TEN }, { zoomConfig: null }),
      SLOT_TAKEN,
      "two people booking one slot in the same moment: the second is told it is taken, not shown a database error",
    );
  });
  assert.deepEqual(taken.tables[BOOKINGS].map((row) => row.id), [uuid(99)], "and only the first is booked");

  const free = calendar([]);
  await withPostgrestStandIn(free, async () => {
    await createInterviewBooking(OWNER, { candidateId: CANDIDATE, sessionId: SESSION, startMinutes: TEN }, { zoomConfig: null });
  });
  assert.equal(free.tables[BOOKINGS][0]?.starts_at, at(TEN), "a free slot books as before");
}

async function aMeetingIsGivenUpOnlyForASavedSlot() {
  const own = () => booking(uuid(10), 15 * 60, { platform: "zoom", session_id: null, zoom_join_url: "https://zoom.us/j/777", zoom_meeting_id: "777", zoom_status: "created" });
  const deletes = (seen: Seen[]) => outboundCalls(seen).filter((call) => call.method === "DELETE");
  const into = { sessionId: SESSION, startMinutes: TEN };

  const taken = calendar([own()]);
  takenBeforeTheSave(taken, TEN);
  const refused = await withPostgrestStandIn(taken, async () => {
    await assert.rejects(updateInterviewBooking(OWNER, uuid(10), into, ZOOM), SLOT_TAKEN, "a move into a slot taken a moment ago is refused in words");
  });
  assert.equal(deletes(refused).length, 0, "the interview that did not move keeps its Zoom meeting");
  assert.equal(taken.tables[BOOKINGS][0].zoom_meeting_id, "777");

  const free = calendar([own()]);
  const moved = await withPostgrestStandIn(free, async () => {
    await updateInterviewBooking(OWNER, uuid(10), into, ZOOM);
  });
  assert.equal(free.tables[BOOKINGS][0].session_id, SESSION);
  assert.equal(deletes(moved).length, 1, "a move that was saved gives its own meeting up");
  assert.ok(moved.indexOf(writesTo(moved, BOOKINGS)[0]) < moved.indexOf(deletes(moved)[0]), "and only after the save");
}

async function aSessionMovesOverItsOwnNeighbours() {
  for (const shift of [30, -30]) {
    const standIn = calendar([0, 30, 60].map((offset, index) => booking(uuid(20 + index), TEN + offset)));
    await withPostgrestStandIn(standIn, async () => {
      await assert.doesNotReject(updateInterviewSession(OWNER, SESSION, { startMinutes: TEN + shift }, null), `a session moved ${shift} minutes never lands on its own neighbour`);
    });
    assert.deepEqual(
      standIn.tables[BOOKINGS].map((row) => row.starts_at),
      [0, 30, 60].map((offset) => at(TEN + offset + shift)),
      `every interview follows its session ${shift > 0 ? "later" : "earlier"}, none stopped by the one beside it`,
    );
  }
}

// ── The joining form and Mark as hired ──────────────────────────────────────────────────────────

const OFFER = uuid(200);
const vacancy = (): Row => ({
  area_id: 7,
  areas: { name: "Nasr City" },
  department_id: 3,
  id: 501,
  job_title: "Medical Representative",
  line_id: 2,
  lines: { name: "CNS" },
  manager_hr_id: null,
  manager_name: null,
  position_id: 4,
  positions: { title: "Medical Representative" },
  region_name: "Cairo",
  replacement_for_hr_id: null,
  seat_id: null,
  status: "open",
  vacancy_code: "VAC-501",
});

function hiring(): StandIn {
  return {
    tables: {
      areas: [{ code: "CA-01", id: 7, name: "Nasr City" }],
      ats_candidate_placements: [],
      ats_candidates: [{ created_at: at(0), full_name: "Stand In Applicant", id: CANDIDATE, status: "shortlisted", updated_at: at(0) }],
      departments: [{ id: 3, name: "Sales" }],
      employees: [],
      offer_joining_documents: [],
      offer_joining_pending: [],
      offers: [
        {
          candidate_email: "applicant@example.test", candidate_name: "Stand In Applicant", created_at: at(0), id: OFFER, reports_to: "", revision: 0,
          sent_at: at(0), start_date: DAY, status: "sent", title: "Medical Representative", total_monthly: 15000, vacancy_id: 501,
        },
      ],
      position_vacancies: [vacancy()],
      role_permission_overrides: [],
    },
  };
}

async function anUnreadSeatNeverPricesAJoiner() {
  const env = { PHOENIX_AUTH_SECRET: "stand-in-secret-never-used-anywhere-else" };
  const opens = async (standIn: StandIn, body: (form: ReturnType<typeof loadJoiningForm>) => Promise<void>) => {
    await withPostgrestStandIn(standIn, async () => body(loadJoiningForm(issueOfferAcceptToken({ offerId: OFFER }))), { env });
  };
  await opens(hiring(), async (form) => {
    const view = await form;
    assert.equal(view.kind, "open");
    assert.equal(view.kind === "open" && view.job.departmentName, "Sales", "a seat that was read is shown");
  });
  for (const [table, words] of [["departments", /department could not be read/], ["areas", /area could not be read/]] as const) {
    await opens({ ...hiring(), failReads: { [table]: TIMED_OUT } }, async (form) => {
      await assert.rejects(form, words, `${table} not read: the form stops, and never works his pay out as if there were none`);
    });
  }
}

async function anUnreadSeatIsNotATakenOne() {
  await withPostgrestStandIn(hiring(), async () => {
    assert.deepEqual((await loadHireOptions(HR, CANDIDATE)).seats.map((seat) => seat.vacancyId), ["501"], "the open seat is offered");
    assert.match(await buildCandidateHireHref(CANDIDATE, "501"), /fromCandidate=/);
    await assert.rejects(buildCandidateHireHref(CANDIDATE, "999"), /no longer open/, "a seat that is gone is still said to be gone");
  });
  await withPostgrestStandIn({ ...hiring(), failReads: { position_vacancies: TIMED_OUT } }, async () => {
    const unread = /open seats could not be checked just now/;
    await assert.rejects(loadHireOptions(HR, CANDIDATE), unread, "the dialog never says there are no open seats when it could not look");
    await assert.rejects(buildCandidateHireHref(CANDIDATE, "501"), unread, "nor the press that the seat was taken");
  });
}

// ── Facebook ────────────────────────────────────────────────────────────────────────────────────

const SECRET = "stand-in-app-secret";
const FACEBOOK = {
  FACEBOOK_LEADS_ACCESS_TOKEN: "stand-in-facebook-key",
  FACEBOOK_LEADS_APP_SECRET: SECRET,
  FACEBOOK_LEADS_PAGE_ID: "111000111000",
  FACEBOOK_LEADS_VERIFY_TOKEN: "stand-in-verify-word",
};

/** One queued lead, claimed on its third attempt `late` milliseconds after the run began. */
async function drainsOneLead(late: number) {
  const row: Row = {
    attempts: 3, channel: "facebook", created_at: at(0), id: "queue-1", last_error: null, max_attempts: 12, provider_message_id: "333000333000", status: "processing",
    payload: { createdAt: null, formId: "222000222000", kind: "facebook", leadId: "333000333000", pageId: FACEBOOK.FACEBOOK_LEADS_PAGE_ID },
  };
  const waiting = [structuredClone(row)];
  const realNow = Date.now;
  const standIn: StandIn = {
    rpc: {
      claim_next_inbound_intake: () => {
        Date.now = () => realNow() + late;
        return waiting.splice(0, 1);
      },
    },
    tables: { ats_inbound_intake_queue: [row] },
  };
  let processed = -1;
  try {
    const seen = await withPostgrestStandIn(standIn, async () => {
      processed = (await drainInboundIntake(2)).processed;
    }, { env: FACEBOOK });
    return { askedMeta: outboundCalls(seen).some((call) => call.target === "graph.facebook.com"), processed, row };
  } finally {
    Date.now = realNow;
  }
}

async function aLeadNobodyAskedAboutKeepsItsAttempt() {
  const late = await drainsOneLead(46_000);
  assert.equal(late.askedMeta, false, "the run's time for Meta is used up");
  assert.deepEqual([late.row.status, late.row.attempts, late.row.last_error, late.processed], ["queued", 2, null, 0], "so the lead goes back as it was, its attempt given back");
  assert.ok(new Date(String(late.row.next_attempt_at)).getTime() > Date.now() + 20_000, "and waits, so this run does not claim it again");

  const inTime = await drainsOneLead(0);
  assert.equal(inTime.askedMeta, true, "a lead claimed in time is asked about");
  assert.deepEqual([inTime.row.attempts, inTime.processed], [3, 1], "and a try that was made is counted");
}

async function theSizeLimitIsInBytes() {
  const limit = 256 * 1024;
  const post = (body: string, headers: Record<string, string> = {}) => {
    let read = false;
    const request = { headers: new Headers(headers), text: async () => ((read = true), body) } as unknown as Request;
    return facebookWebhook(request).then((response) => ({ read, status: response.status }));
  };
  const signed = (body: string) => ({ "x-hub-signature-256": `sha256=${createHmac("sha256", SECRET).update(body).digest("hex")}` });
  await withPostgrestStandIn({ tables: { ats_inbound_intake_queue: [] } }, async () => {
    assert.deepEqual(await post("{}", { "content-length": String(limit + 1) }), { read: false, status: 413 }, "a call that says it is too large is refused unread");
    const arabic = JSON.stringify({ entry: [], note: "م".repeat(140 * 1024), object: "page" });
    assert.ok(arabic.length < limit && Buffer.byteLength(arabic) > limit);
    assert.deepEqual(await post(arabic, signed(arabic)), { read: true, status: 413 }, "Arabic is two bytes a letter: counted as what arrived, not as letters");
    const small = JSON.stringify({ entry: [], object: "page" });
    assert.equal((await post(small, { "content-length": String(small.length), ...signed(small) })).status, 200, "an ordinary call is taken");
  }, { env: FACEBOOK });
}

// ── Job titles ──────────────────────────────────────────────────────────────────────────────────

async function aJobTitleNamesItsAuthorAsStored() {
  const TABLE = "ats_job_post_titles";
  const draft: JobPostTitleDraft = {
    department: "Sales", duties: [], employment: "Full-time", headline: null, isActive: true, location: "Cairo", menuName: null,
    needs: [{ lead: "Pharmacist", rest: "" }], reportsTo: null, title: "Stand-in Representative",
  } as unknown as JobPostTitleDraft;
  const standIn: StandIn = { tables: { [TABLE]: [] } };
  await withPostgrestStandIn(standIn, async () => {
    const { id } = await createJobPostTitle(draft, "b-10");
    const [row] = standIn.tables[TABLE];
    assert.deepEqual([row.created_by_hr_id, row.updated_by_hr_id], ["B-10", "B-10"], "a new title names its author in the stored spelling");
    await updateJobPostTitle(id, draft, "cn-0013");
    assert.deepEqual([row.created_by_hr_id, row.updated_by_hr_id], ["B-10", "CN-0013"], "and so does an edit");
    await saveJobPostTitleArabic(id, { descriptionAr: "", titleAr: "مندوب" }, "pd-0010");
    assert.equal(row.updated_by_hr_id, "PD-0010", "and the Arabic");
  });
}

export async function runRecruitmentReviewFixesTests(): Promise<void> {
  await oneBookingToASlot();
  await aMeetingIsGivenUpOnlyForASavedSlot();
  await aSessionMovesOverItsOwnNeighbours();
  await anUnreadSeatNeverPricesAJoiner();
  await anUnreadSeatIsNotATakenOne();
  await aLeadNobodyAskedAboutKeepsItsAttempt();
  await theSizeLimitIsInBytes();
  await aJobTitleNamesItsAuthorAsStored();
}
