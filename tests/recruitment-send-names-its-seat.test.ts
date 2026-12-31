import assert from "node:assert/strict";

import type { AccessContext } from "../src/lib/auth/permissions.ts";
import { sendCandidatesToManager } from "../src/lib/recruitment/candidates.ts";
import type { DistrictSeatRow } from "../src/lib/recruitment/district-manager-folders.ts";
import { openSeatForFolder } from "../src/lib/recruitment/folder-seat.ts";
import { managerFolderShelves } from "../src/lib/recruitment/manager-cv-folders.ts";
import type { VacancyOption } from "../src/lib/recruitment/vacancy-options.ts";
import { withPostgrestStandIn, writesTo, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";

// A CV sent to a manager carries the open seat it is for (31 Dec 2026). None of the 52 sends on production did:
// the workspace names only the manager and the folder. The send is DRIVEN here, against tables held in memory.

const MANAGER = "D-1";
const SENDS = "ats_candidate_manager_sends";

const SEATS: DistrictSeatRow[] = [
  { is_vacant: false, line_name: "CNS", occupant_hr_id: "N-1", seat_display_label: "CNS NSM", seat_id: "nsm", seat_tier: "NSM" },
  { is_vacant: false, line_name: "CNS", occupant_hr_id: MANAGER, parent_seat_id: "nsm", region_name: "Cairo", seat_display_label: "CNS Cairo DM", seat_id: "dm", seat_tier: "DM" },
  { area_name: "Nasr City", is_vacant: true, parent_seat_id: "dm", seat_id: "rep-1", seat_tier: "REP" },
  { area_name: "Heliopolis", is_vacant: true, parent_seat_id: "dm", seat_id: "rep-2", seat_tier: "REP" },
];

const vacancyRow = (id: number, area: string, line: string, jobTitle = "Medical Representative"): Row => ({
  areas: { code: null, name: area },
  id,
  job_title: jobTitle,
  lines: { code: null, name: line },
  manager_hr_id: MANAGER,
  manager_name: null,
  region_name: "Cairo",
  seat_id: null,
  status: "open",
});

const option = (id: number, areaName: string | null, lineName: string | null, jobTitle = "Medical Representative"): VacancyOption => ({
  areaName,
  id,
  jobTitle,
  lineName,
  managerHrId: MANAGER,
  managerName: null,
  regionName: "Cairo",
  standingInFor: null,
});

const REP = { currentJobTitle: "Medical Representative" };

function theSeatOfAFolder() {
  const boards = managerFolderShelves(SEATS).filter((board) => board.managerHrId === MANAGER);
  const seat = (over: Partial<Parameters<typeof openSeatForFolder>[0]> = {}) =>
    openSeatForFolder({
      boards,
      candidate: REP,
      folder: "Nasr City",
      vacancies: [option(11, "Nasr City", "CNS"), option(12, "Heliopolis", "CNS"), option(13, "Nasr City", "Pedia")],
      ...over,
    })?.id ?? null;

  assert.equal(seat(), 11, "his line and the folder's area are one seat; another line's seat in the same area is not his");
  assert.equal(seat({ folder: "Heliopolis" }), 12);
  assert.equal(seat({ folder: null }), null, "Other CVs is no area");
  assert.equal(seat({ vacancies: [option(13, "Nasr City", "Pedia")] }), null, "🔴 another line's seat is never stamped");
  assert.equal(seat({ vacancies: [option(11, "Nasr City", "CNS"), option(14, "Nasr City", "CNS")] }), null, "🔴 two open seats: never a guess");
  assert.equal(seat({ candidate: { currentJobTitle: "Accountant" } }), null, "a CV for another kind of job is not for this seat");
  assert.equal(seat({ words: { areaName: "Nasr City", jobTitle: "Medical Representative" } }), 11, "the words of a booking name the same seat");
  assert.equal(seat({ words: { areaName: "Heliopolis", jobTitle: null } }), null, "🔴 a seat that contradicts what was said is not the answer");
  assert.equal(seat({ words: { areaName: null, jobTitle: "District Manager" } }), null);
}

const CNS_ONE = "00000000-0000-4000-8000-000000000001";
const CNS_TWO = "00000000-0000-4000-8000-000000000002";

const candidateRow = (id: string, name: string): Row => ({
  applied_for_job_title: "Medical Representative",
  created_at: "2026-12-20T08:00:00+00:00",
  current_job_title: "Medical Representative",
  full_name: name,
  id,
  status: "new",
  updated_at: "2026-12-20T08:00:00+00:00",
});

const scene = (over: Partial<StandIn> = {}): StandIn => ({
  tables: {
    ats_candidate_status_events: [],
    ats_candidates: [candidateRow(CNS_ONE, "Test Applicant One"), candidateRow(CNS_TWO, "Test Applicant Two")],
    [SENDS]: [],
    au_v_org_tree: SEATS.map((row) => ({ ...row })),
    employees: [
      { employment_status: "active", full_name: "Test Manager", hr_id: MANAGER, job_title: "District Manager", region_name: "Cairo" },
    ],
    position_vacancies: [vacancyRow(11, "Nasr City", "CNS"), vacancyRow(12, "Heliopolis", "CNS"), vacancyRow(13, "Nasr City", "Pedia")],
  },
  ...over,
});

const ACCESS = { hrId: "T-1", role: "Super Admin" } as unknown as AccessContext;

const sendsWritten = (seen: Seen[]): Row[] => writesTo(seen, SENDS).flatMap((entry) => entry.body as Row[]);
const stampsWritten = (seen: Seen[]): Row[] =>
  writesTo(seen, "ats_candidates")
    .map((entry) => entry.body as Row)
    .filter((body) => "manager_notified_at" in body);

async function theSendRecordsIt() {
  await withPostgrestStandIn(scene(), async (seen) => {
    const sent = await sendCandidatesToManager(ACCESS, [CNS_ONE, CNS_TWO], MANAGER, null, "Nasr City");
    assert.equal(sent.count, 2);
    const rows = sendsWritten(seen);
    assert.equal(rows.length, 2, "one row for each CV");
    for (const row of rows) {
      assert.equal(row.sent_for_vacancy_id, 11, "🔴 the send names the open seat");
      assert.equal(row.sent_for_area, "Nasr City");
      assert.equal(row.sent_for_job_title, "Medical Representative");
      assert.equal(row.sent_for_line, "CNS");
    }
    assert.deepEqual(stampsWritten(seen).map((body) => body.sent_for_vacancy_id), [11], "🔴 and so does the CV's own record, in one write");
  });

  // No open seat in that folder: the send goes out exactly as it always did.
  const noSeat = scene();
  noSeat.tables.position_vacancies = [];
  await withPostgrestStandIn(noSeat, async (seen) => {
    await sendCandidatesToManager(ACCESS, [CNS_ONE], MANAGER, null, "Nasr City");
    assert.deepEqual(sendsWritten(seen).map((row) => [row.sent_for_area, row.sent_for_vacancy_id]), [["Nasr City", null]]);
  });

  // The seats cannot be read: the CV still reaches the manager.
  const unreadable = scene({ failReads: { position_vacancies: { body: { code: "57014", message: "statement timeout" }, status: 500 } } });
  await withPostgrestStandIn(unreadable, async (seen) => {
    const sent = await sendCandidatesToManager(ACCESS, [CNS_ONE], MANAGER, null, "Nasr City");
    assert.equal(sent.count, 1, "🔴 a label that cannot be read never stops a send");
    assert.deepEqual(sendsWritten(seen).map((row) => [row.sent_for_area, row.sent_for_vacancy_id]), [["Nasr City", null]]);
  });

  // A vacancy the recruiter picked is taken as picked, whatever the folder's own seat is.
  await withPostgrestStandIn(scene(), async (seen) => {
    await sendCandidatesToManager(ACCESS, [CNS_ONE], MANAGER, { vacancyId: 12 }, "Nasr City");
    assert.deepEqual(sendsWritten(seen).map((row) => row.sent_for_vacancy_id), [12], "🔴 the recruiter's own choice wins");
  });
}

/** What PostgREST answers for a write naming a column the database does not have. */
const refusesColumns = (...columns: string[]) => (seen: Seen) =>
  columns.some((column) => column in (seen.body as Row)) ? { body: { code: "PGRST204", message: "no such column" }, status: 400 } : null;

async function aNarrowerDatabaseStillRecordsTheSend() {
  // The columns arrive in separate migrations, so a database can have the manager's seat and not the position.
  await withPostgrestStandIn(scene({ failWrites: { ats_candidates: refusesColumns("sent_for_area") } }), async (seen) => {
    assert.equal((await sendCandidatesToManager(ACCESS, [CNS_ONE], MANAGER, null, "Nasr City")).count, 1);
    const last = stampsWritten(seen).at(-1)!;
    assert.ok("manager_notified_area" in last && !("sent_for_area" in last), "🔴 only the position is left out, never the manager's own seat");
  });
  await withPostgrestStandIn(scene({ failWrites: { ats_candidates: refusesColumns("sent_for_area", "manager_notified_area") } }), async (seen) => {
    assert.equal((await sendCandidatesToManager(ACCESS, [CNS_ONE], MANAGER, null, "Nasr City")).count, 1);
    assert.deepEqual(Object.keys(stampsWritten(seen).at(-1)!).sort(), ["manager_notified_at", "manager_notified_hr_id", "manager_notified_name"]);
  });
  const broken = scene({
    failWrites: { ats_candidates: (seen) => ("manager_notified_at" in (seen.body as Row) ? { body: { code: "23514", message: "refused by the test" }, status: 400 } : null) },
  });
  await withPostgrestStandIn(broken, async (seen) => {
    await assert.rejects(sendCandidatesToManager(ACCESS, [CNS_ONE], MANAGER, null, "Nasr City"), (error: { message?: string }) => /refused by the test/.test(String(error.message)), "🔴 any other failure surfaces");
    assert.equal(stampsWritten(seen).length, 1, "and is not tried again with fewer columns");
    assert.equal(sendsWritten(seen).length, 0);
  });
}

export async function runRecruitmentSendNamesItsSeatTests(): Promise<void> {
  theSeatOfAFolder();
  await theSendRecordsIt();
  await aNarrowerDatabaseStillRecordsTheSend();
}
