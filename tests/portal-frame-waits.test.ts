// The portal's frame asks its questions together, not in turn (26 Dec 2026, "speed up portal home").
//
// Nothing reaches the phone until the sidebar and the topbar have their data. Traced on production's data, that took
// four round trips one behind another, five or six after a quiet half minute: the sign-in check, the permission
// matrix, the module locks, then two account lookups that could never find anybody, or the interview calendar's three
// reads in a row. It is two now, with the same answers for 26 people in every role. These run the REAL functions
// against a database held in memory and count the waits in a row, because that number is what the person feels.

import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";

import { canAccess, createAccessContext, warmAccessChecks, type AccessContext, type PhoenixRole } from "../src/lib/auth/permissions.ts";
import { getEmployeePortalShellData } from "../src/lib/employee-portal/service.ts";
import { resolveInterviewCalendarRole } from "../src/lib/recruitment/interview-calendar.ts";
import { stripComments } from "./support/comment-strip.ts";
import { withPostgrestStandIn, type StandIn } from "./support/postgrest-stand-in.ts";

const MATRIX = "role_permission_overrides";
const LOCKS = "user_module_locks";
const SHARES = "ats_interview_calendar_shares";
const BOOKINGS = "ats_interview_bookings";

const viewer = (role: PhoenixRole, hrId = "ZZ-7"): AccessContext =>
  createAccessContext({ hrId: hrId.toLowerCase(), loginId: hrId, role, source: "session" });

type Trip = { ended: number; started: number; table: string };

/** Every answer takes a moment, and each read is noted as it leaves and as it returns. */
async function tripsOf(run: () => Promise<void>): Promise<Trip[]> {
  const trips: Trip[] = [];
  let step = 0;
  const answer = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const trip: Trip = { ended: Infinity, started: (step += 1), table: url.pathname.replace("/rest/v1/", "") };
    trips.push(trip);
    await new Promise((resolve) => setTimeout(resolve, 15));
    const response = await answer(input, init);
    trip.ended = step += 1;
    return response;
  }) as typeof fetch;
  try {
    await run();
  } finally {
    globalThis.fetch = answer;
  }
  return trips;
}

/** How many reads stand one behind another: a read that left after another had already answered waited for it. */
function waitsInARow(trips: Trip[]): number {
  const depth = new Map<Trip, number>();
  for (const trip of trips) {
    const before = trips.filter((other) => other.ended < trip.started).map((other) => depth.get(other) ?? 0);
    depth.set(trip, 1 + Math.max(0, ...before));
  }
  return Math.max(0, ...depth.values());
}

async function testTheAccessChecksAreUnderWayBeforeAnyoneAsks() {
  const standIn: StandIn = { tables: { [LOCKS]: [], [MATRIX]: [] } };
  await withPostgrestStandIn(standIn, async () => {
    const cold = await tripsOf(async () => {
      assert.equal(await canAccess(viewer("Medical Rep"), "employee_profile", "read"), true);
    });
    assert.equal(waitsInARow(cold), 2, "asked cold, the locks wait for the matrix");
  });
  await withPostgrestStandIn(standIn, async () => {
    const warmed = await tripsOf(async () => {
      warmAccessChecks();
      // The sign-in check is still on its way here; both answers are back before the page asks its first question.
      await new Promise((resolve) => setTimeout(resolve, 80));
      assert.equal(await canAccess(viewer("Medical Rep"), "employee_profile", "read"), true);
    });
    assert.equal(waitsInARow(warmed), 1, "🔴 started ahead, the two leave together");
    assert.deepEqual(warmed.map((trip) => trip.table).sort(), [MATRIX, LOCKS].sort(), "🔴 and the check joins them, it never reads again");
  });

  // Starting early decides nothing: a lock still closes the module, and a matrix that cannot be read still refuses.
  const locked: StandIn = {
    tables: {
      [LOCKS]: [{ hr_id: "ZZ-7", id: "1", locked_at: "2026-12-01T08:00:00Z", login_id: "ZZ-7", module_key: "expenses", released_at: null, unlock_at: null }],
      [MATRIX]: [],
    },
  };
  await withPostgrestStandIn(locked, async () => {
    warmAccessChecks();
    assert.equal(await canAccess(viewer("Medical Rep"), "expenses", "read"), false, "🔴 a locked module stays locked");
    assert.equal(await canAccess(viewer("Medical Rep", "ZZ-8"), "expenses", "read"), true, "for the person it was locked for, nobody else");
  });
  const down = { body: { message: "the database is away" }, status: 503 };
  await withPostgrestStandIn({ failReads: { [LOCKS]: down, [MATRIX]: down }, tables: {} }, async () => {
    warmAccessChecks();
    assert.equal(await canAccess(viewer("Medical Rep"), "employee_profile", "read"), false, "🔴 no matrix, no access, exactly as before");
  });
}

/** The page's one resolver starts them beside the sign-in check, and only for a browser that holds a session. */
function testThePageStartsThemBesideTheSignInCheck() {
  const server = stripComments(readFileSync("src/lib/auth/server.ts", "utf8"));
  const start = server.indexOf("const resolveAccessContextFromPageInner = cache(");
  const body = server.slice(start, server.indexOf("\nexport async function resolveAccessContextFromPage(", start));
  const warm = body.search(/if \(cookieValue\) warmAccessChecks\(\);/);
  const signIn = body.indexOf("await resolveSessionAccessContext(");
  assert.ok(warm > 0, "🔴 the page starts the access checks, for a browser with a session only");
  assert.ok(signIn > warm, "🔴 before it waits for the sign-in check, not after");
}

async function testTheFrameAsksForNoAccountRow() {
  const employee = {
    employment_status: "active",
    full_name: "Test Person Seven",
    hire_date: "2026-02-01",
    hr_id: "ZZ-7",
    job_title: "Medical Representative",
    manager_hr_id: "ZZ-1",
    nickname: "Seven",
  };
  const manager = { employment_status: "active", full_name: "Test Manager One", hr_id: "ZZ-1", job_title: "District Manager", nickname: "One" };
  const standIn: StandIn = {
    tables: { app_auth_users: [{ hr_id: "ZZ-7", is_active: true, login_id: "ZZ-7", name: "ANOTHER SPELLING", role: "Medical Rep" }], employees: [employee, manager] },
  };
  await withPostgrestStandIn(standIn, async () => {
    const access = viewer("Medical Rep");
    await getEmployeePortalShellData(access); // the directory is in memory now, as it is on a working day
    const trips = await tripsOf(async () => {
      const { employee: shown } = await getEmployeePortalShellData({ ...access });
      assert.equal(shown.hrId, "ZZ-7");
      assert.equal(shown.fullName, "Seven", "🔴 the name is the directory's");
      assert.equal(shown.roleLabel, "Medical Representative");
    });
    assert.deepEqual(trips.filter((trip) => trip.table === "app_auth_users"), [], "🔴 the lookup that never found anybody is gone");
    assert.equal(waitsInARow(trips), 1, "🔴 everything the frame's person needs is asked at once");
  });
}

async function testTheInterviewCalendarAsksItsThreeQuestionsTogether() {
  const person = (jobTitle: string) => [{ full_name: "Test Person Seven", hr_id: "ZZ-7", job_title: jobTitle, nickname: null }];
  const booking = [{ id: "b1", interviewer_hr_id: "ZZ-7" }];
  const share = [{ access_level: "editor", created_at: "2026-12-01T08:00:00Z", hr_id: "ZZ-7", shared_by_hr_id: "ZZ-1", updated_at: "2026-12-01T08:00:00Z" }];
  const role = async (standIn: StandIn, as: PhoenixRole) => {
    let answer: unknown;
    let trips: Trip[] = [];
    await withPostgrestStandIn(standIn, async () => {
      trips = await tripsOf(async () => {
        answer = await resolveInterviewCalendarRole(viewer(as));
      });
    });
    return { answer, trips };
  };

  const rep = await role({ tables: { [BOOKINGS]: [], [SHARES]: [], employees: person("Medical Representative") } }, "Medical Rep");
  assert.equal(rep.answer, null, "a rep holds no calendar");
  assert.equal(waitsInARow(rep.trips), 1, "🔴 the shares, the bookings and the person leave together");
  assert.equal(rep.trips.length, 3, "and each is asked once");

  const chosenRep = await role({ tables: { [BOOKINGS]: booking, [SHARES]: [], employees: person("Medical Representative") } }, "Medical Rep");
  assert.equal(chosenRep.answer, null, "🔴 a rep chosen for an interview still holds none");
  // An account whose role says nothing of his seat is judged by the title on his record, chosen or not.
  const byTitle = async (jobTitle: string) => (await role({ tables: { [BOOKINGS]: booking, [SHARES]: [], employees: person(jobTitle) } }, "Employee")).answer;
  assert.equal(await byTitle("District Manager"), "interviewer");
  assert.equal(await byTitle("Medical Representative"), null, "🔴 the title still decides");
  const manager = { [SHARES]: [], employees: person("District Manager") };
  assert.equal((await role({ tables: { ...manager, [BOOKINGS]: [] } }, "District Manager")).answer, "requester");
  const interviewer = await role({ tables: { ...manager, [BOOKINGS]: booking } }, "District Manager");
  assert.equal(interviewer.answer, "interviewer", "🔴 chosen for one, he is an interviewer before he is a requester");
  assert.equal(waitsInARow(interviewer.trips), 1);
  assert.equal(interviewer.trips.length, 3, "his record is read once, for both questions");
  assert.equal((await role({ tables: { ...manager, [BOOKINGS]: booking, [SHARES]: share } }, "District Manager")).answer, "editor", "🔴 a share comes before both");

  const ceo = await role({ tables: { [BOOKINGS]: [], [SHARES]: [], employees: [] } }, "CEO");
  assert.equal(ceo.answer, "viewer");
  assert.deepEqual(ceo.trips.map((trip) => trip.table), [SHARES], "a seat that reads the whole calendar needs neither of the other two");
  assert.deepEqual((await role({ tables: {} }, "Super Admin")).trips, [], "and its owner asks nothing");

  // A read that turns out not to be needed may fail; one that is needed still says so.
  const down = { body: { message: "the database is away" }, status: 503 };
  const failing = { [BOOKINGS]: down, employees: down };
  assert.equal((await role({ failReads: failing, tables: { [SHARES]: share } }, "District Manager")).answer, "editor", "🔴 a share answers without them");
  await assert.rejects(role({ failReads: failing, tables: { [SHARES]: [] } }, "District Manager"), "🔴 never a quiet no");
  await assert.rejects(role({ failReads: { [SHARES]: down }, tables: { [BOOKINGS]: booking, employees: person("District Manager") } }, "District Manager"));
}

export async function runPortalFrameWaitsTests() {
  await testTheAccessChecksAreUnderWayBeforeAnyoneAsks();
  testThePageStartsThemBesideTheSignInCheck();
  await testTheFrameAsksForNoAccountRow();
  await testTheInterviewCalendarAsksItsThreeQuestionsTogether();
}
