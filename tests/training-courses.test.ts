import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";

import type { AccessContext } from "../src/lib/auth/permissions.ts";
import { addDaysToDateOnly } from "../src/lib/date-only.ts";
import { trainingBlocksTelegramFallback } from "../src/lib/notifications/training-channel-guard.ts";
import { handleAegisTrainingFeedRequest } from "../src/lib/training-courses/aegis-feed.ts";
import { courseMinutes, courseMonth, lastDayOfFirstMonth, PV_COURSE, takesCourse } from "../src/lib/training-courses/course.ts";
import { forgetNamedForTests, isNamedForCourse, showsMyTraining } from "../src/lib/training-courses/named.ts";
import { monthOverNotice, quizResultNotice, reminderNotice, sendTrainingNotice, videoCompletedNotice } from "../src/lib/training-courses/notices.ts";
import { managersAbove, reminderFor, runOfHour, type ChainPerson, type ReminderRun } from "../src/lib/training-courses/reminders.ts";
import { runTrainingReminders } from "../src/lib/training-courses/run.ts";
import { canReadCourseRecords, loadCourseRecords, loadMyCourse, markPaper, parseWatchBeat, recordWatchBeat, submitQuiz, TrainingCourseError } from "../src/lib/training-courses/service.ts";
import { WatchLog } from "../src/lib/training-courses/watch-log.ts";
import { clockLabel, creditSpans, gapsOf, isPartWatched, lengthLabel, mergeSpans, spanSeconds, unwatchedBetween, watchedPercent, type Span } from "../src/lib/training-courses/watching.ts";
import { withPostgrestStandIn, type Row, type StandIn } from "./support/postgrest-stand-in.ts";

/**
 * The first month's training (owner, 27 Dec 2026): a video that has to be really watched, an assessment after it, a
 * certificate, who is told, and who is reminded when. The people and the questions here are made up: this repository is
 * public, and the real questions live only in the database.
 */

function whoAndWhenTests() {
  assert.equal(takesCourse("2026-12-31"), false, "somebody who joined before 1 January 2027 is left out");
  assert.equal(takesCourse("2027-01-01"), true);
  assert.equal(takesCourse("2027-03-09T00:00:00+02:00"), true, "a moment is read as its day");
  assert.equal(takesCourse(null), false, "no date on file is no answer");
  assert.equal(takesCourse(""), false);

  assert.equal(lastDayOfFirstMonth("2027-01-01"), "2027-01-31");
  assert.equal(lastDayOfFirstMonth("2027-01-15"), "2027-02-14");
  assert.equal(lastDayOfFirstMonth("2027-01-31"), "2027-02-28", "February is shorter than the day they joined on");
  assert.equal(lastDayOfFirstMonth("2027-12-10"), "2028-01-09");
  assert.deepEqual(courseMonth("2027-01-10", "2027-01-10"), { dueOn: "2027-02-09", startsOn: "2027-01-10" });
  assert.deepEqual(courseMonth("2027-01-10", "2027-02-20"), { dueOn: "2027-02-26", startsOn: "2027-01-10" }, "a record opened late still leaves a week");

  assert.equal(PV_COURSE.parts.length, 3);
  assert.equal(courseMinutes(), 25);
}

function watchingTests() {
  assert.deepEqual(mergeSpans([[10, 20], [0, 5], [5.3, 9], [19, 30], ["a", 4], [7], [50, 40]], 25), [[0, 9], [10, 25]], "sorted, joined, cut to the part, and nonsense left out");
  assert.equal(spanSeconds([[0, 9], [10, 25]]), 24);
  assert.deepEqual(gapsOf([[0, 9], [20, 60]], 100), [[9, 20], [60, 100]]);
  assert.equal(unwatchedBetween([[0, 9], [20, 60]], 5, 70, 100), 21, "11 seconds in the middle and 10 after it");
  assert.equal(unwatchedBetween([[0, 60]], 10, 50, 100), 0, "a jump over what was watched skips nothing");

  assert.equal(watchedPercent([[0, 95]], 100), 95);
  assert.equal(watchedPercent([[0, 97.5]], 100), 100, "three seconds may be missing");
  assert.equal(watchedPercent([[0, 96.4]], 100), 96);
  assert.equal(isPartWatched([[0, 50], [51, 100]], 100), true);
  assert.equal(isPartWatched([[0, 40], [50, 100]], 100), false, "ten skipped seconds keep the part open");

  // The server credits no more than the time that passed, and its slack.
  assert.deepEqual(creditSpans([], [[0, 10]], 100, 10), [[0, 10]]);
  assert.deepEqual(creditSpans([], [[0, 100]], 100, 10), [[0, 15]], "a hundred seconds in ten were not watched");
  assert.deepEqual(creditSpans([[0, 30]], [[0, 100]], 100, 10), [[0, 45]], "counted from the first new second");
  assert.deepEqual(creditSpans([[0, 30]], [[0, 30]], 100, 0), [[0, 30]], "watching it again adds nothing");

  assert.equal(lengthLabel(525.6), "8\u00a0min 46\u00a0s", "a number never parts from its unit");
  assert.equal(lengthLabel(42), "42\u00a0s");
  assert.equal(clockLabel(130.2), "2:10");
  assert.equal(clockLabel(525.6), "8:46", "the same length as the words say");
}

/** Plays `from` to `to` the way a browser reports it: four times a second. */
function play(log: WatchLog, from: number, to: number, speed = 1) {
  log.play(from, speed);
  for (let at = from + 0.25 * speed; at < to; at += 0.25 * speed) log.tick(at, speed);
  log.tick(to, speed);
}

function watchLogTests() {
  const log = new WatchLog({ at: 0, opens: true, seconds: 100 });
  assert.deepEqual(log.take(), { events: [], fast: 0, position: 0, spans: [] }, "the first beat only opens the part");
  assert.equal(log.take(), null, "and then there is nothing to say");

  play(log, 0, 10);
  log.seek(10, 40);
  play(log, 40, 50);
  log.pause(50);
  const beat = log.take()!;
  assert.deepEqual(beat.spans, [[0, 10], [40, 50]], "the thirty seconds jumped over are not watched");
  assert.deepEqual(beat.events.map((event) => event.kind), ["play", "skip", "play", "pause"]);
  assert.deepEqual([beat.events[1].from, beat.events[1].to], [10, 40]);
  assert.equal(beat.position, 50);

  play(log, 50, 60, 2);
  const fast = log.take()!;
  assert.deepEqual(fast.spans, [], "seconds played at double speed do not count");
  assert.equal(Math.round(fast.fast), 10, "and are counted beside");

  log.tick(90, 1);
  assert.equal(log.take(), null, "a thirty-second step between two reports is a jump, never watching");

  play(log, 90, 92);
  const lost = log.take()!;
  log.putBack(lost);
  play(log, 92, 94);
  assert.deepEqual(log.take()!.spans, [[90, 94]], "a beat that did not arrive goes with the next one");
}

/** Every reminder of one person's month, by day, as the three runs of each day decide it. */
function remindersOf(dueOn: string, firstSeen: string, until: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (let today = firstSeen; today <= until; today = addDaysToDateOnly(today, 1)!) {
    for (const run of [0, 1, 2] as ReminderRun[]) {
      const reminder = reminderFor({ dueOn, firstSeen, run, today });
      if (reminder) (out[today] ??= []).push(reminder.kind);
    }
  }
  return out;
}

function reminderTests() {
  assert.deepEqual(remindersOf("2027-01-31", "2027-01-01", "2027-02-02"), {
    "2027-01-01": ["start"],
    "2027-01-08": ["week"],
    "2027-01-15": ["week"],
    "2027-01-22": ["week"],
    "2027-01-25": ["last_week"],
    "2027-01-26": ["last_week"],
    "2027-01-27": ["last_week"],
    "2027-01-28": ["last_week"],
    "2027-01-29": ["last_days", "last_days", "last_days"],
    "2027-01-30": ["last_days", "last_days", "last_days"],
    "2027-01-31": ["last_days", "last_days", "last_days"],
    "2027-02-01": ["late"],
    "2027-02-02": ["late"],
  }, "once a week, then daily in the last week, three times a day in the last three days, and daily after it");

  assert.deepEqual([9, 10, 13, 14, 17, 18, 23].map(runOfHour), [null, 0, 0, 1, 1, 2, 2]);

  const people: Record<string, ChainPerson> = {
    ceo: { hrId: "ceo", jobTitle: "CEO", managerHrId: null },
    dm: { hrId: "dm", jobTitle: "District Manager", managerHrId: "rsm" },
    head: { hrId: "head", jobTitle: "Finance Manager", managerHrId: "ceo" },
    nsm: { hrId: "nsm", jobTitle: "National Sales Manager", managerHrId: "ceo" },
    rsm: { hrId: "rsm", jobTitle: "Regional Sales Manager", managerHrId: "nsm" },
    senior: { hrId: "senior", jobTitle: "Senior Accountant", managerHrId: "head" },
  };
  const above = (managerHrId: string | null) => managersAbove({ hrId: "new", jobTitle: null, managerHrId }, (hrId) => people[hrId] ?? null);
  assert.deepEqual(above("dm"), ["dm", "rsm", "nsm"], "a Pedia rep: the district, the regional and the national manager");
  assert.deepEqual(above("nsm"), ["nsm"]);
  assert.deepEqual(above("senior"), ["senior", "head"], "an office seat: the manager and the manager of the manager");
  assert.deepEqual(above("head"), ["head"], "never the CEO");
  assert.deepEqual(above("ceo"), []);
  assert.deepEqual(above(null), []);
}

function gateTests() {
  assert.equal(canReadCourseRecords({ hrId: "A-3", role: "Manager" }), true, "the QPPV by HR id");
  assert.equal(canReadCourseRecords({ hrId: "ZZ-0009", role: "Manager" }), false, "her role is shared, so the role opens nothing");
  assert.equal(canReadCourseRecords({ hrId: "ZZ-0008", role: "Super Admin" }), true);
  assert.equal(canReadCourseRecords({ hrId: "ZZ-0007", role: "HR Resourcing" }), true);
  assert.equal(canReadCourseRecords({ hrId: "ZZ-0001", role: "Medical Rep" }), false);
  assert.equal(canReadCourseRecords({ hrId: "ZZ-0002", role: "District Manager" }), false);
  assert.equal(trainingBlocksTelegramFallback("training"), true, "a failed Telegram copy never sends the email twice");
  assert.equal(trainingBlocksTelegramFallback("vacation"), false);
}

const question = (no: number, right: boolean): Row => ({ course_key: PV_COURSE.key, id: `q-${no}`, is_active: true, question: `Made-up statement number ${no}`, question_no: no, right_answer: right });
const QUESTIONS = [question(1, true), question(2, true), question(3, false), question(4, true), question(5, false)];
const RIGHT = Object.fromEntries(QUESTIONS.map((row) => [row.id as string, row.right_answer as boolean]));

function paperTests() {
  const questions = QUESTIONS.map((row) => ({ id: row.id as string, question: row.question as string, question_no: row.question_no as number, right_answer: row.right_answer as boolean }));
  const whole = markPaper(questions, RIGHT, PV_COURSE.passMark);
  assert.deepEqual([whole.right, whole.asked, whole.percent, whole.passed], [5, 5, 100, true]);
  const four = markPaper(questions, { ...RIGHT, "q-1": false }, PV_COURSE.passMark);
  assert.deepEqual([four.percent, four.passed], [80, true], "four of five is the pass mark");
  const three = markPaper(questions, { ...RIGHT, "q-1": false, "q-2": false }, PV_COURSE.passMark);
  assert.deepEqual([three.percent, three.passed], [60, false]);
  assert.throws(() => markPaper(questions, { "q-1": true }, PV_COURSE.passMark), TrainingCourseError, "an unanswered question is refused, never marked wrong");
  assert.throws(() => markPaper(questions, { ...RIGHT, "q-1": "true" }, PV_COURSE.passMark), TrainingCourseError);
}

const person = (hr_id: string, full_name: string, more: Row = {}): Row => ({ employment_status: "active", full_name, hire_date: "2020-05-01", hr_id, job_title: "Tester", manager_hr_id: null, nickname: null, work_email: `${hr_id.toLowerCase()}@example.test`, ...more });
const access = (hrId: string, role = "Medical Rep") => ({ hrId, role }) as unknown as AccessContext;

function standIn(more: Partial<StandIn> = {}): StandIn {
  return {
    storage: (seen) => (seen.target.includes("/object/sign/") ? { body: PV_COURSE.parts.map((part) => ({ error: null, path: part.file, signedURL: `/object/sign/training-videos/${part.file}?token=made-up` })), status: 200 } : null),
    tables: {
      employee_open_badges: [],
      employee_training_passes: [],
      employees: [
        person("ZZ-0001", "New Person", { hire_date: "2027-01-01", job_title: "Medical Representative", manager_hr_id: "ZZ-0002" }),
        person("ZZ-0002", "District Person", { job_title: "District Manager", manager_hr_id: "ZZ-0003" }),
        person("ZZ-0003", "National Person", { job_title: "National Sales Manager" }),
        person("ZZ-0004", "Earlier Person", { hire_date: "2026-12-31" }),
      ],
      training_enrolments: [],
      training_part_progress: [],
      training_questions: QUESTIONS.map((row) => ({ ...row })),
      training_quiz_attempts: [],
      training_watch_events: [],
    },
    ...more,
  };
}

/** One person, from the first press of Play to the certificate, through the real service. */
async function wholeCourseTests() {
  const { privateKey } = generateKeyPairSync("ed25519");
  const kept = process.env.OPEN_BADGES_SIGNING_KEY;
  process.env.OPEN_BADGES_SIGNING_KEY = privateKey.export({ format: "pem", type: "pkcs8" }) as string;
  const world = standIn();
  const { tables } = world;
  const me = access("ZZ-0001");
  let clock = Date.parse("2027-01-05T08:00:00Z");
  const now = () => new Date(clock);
  const beat = (part: number, spans: Span[], events: Row[] = [], fast = 0) => recordWatchBeat(me, parseWatchBeat({ events, fast, part, position: spans.at(-1)?.[1] ?? 0, spans }), now());

  try {
    await withPostgrestStandIn(world, async (seen) => {
      assert.equal(await loadMyCourse(access("ZZ-0004"), now()), null, "somebody who joined before the start has no course");
      const look = await loadMyCourse(access("ZZ-0003", "Super Admin"), now());
      assert.equal(look?.preview, true, "a reader of the record sees it as a new joiner does");
      assert.equal(tables.training_enrolments.length, 0, "and is put on nothing");
      assert.equal(JSON.stringify(look).includes("right_answer"), false, "the right answers never leave the server");

      const first = await loadMyCourse(me, now());
      assert.equal(first?.dueOn, "2027-01-31");
      assert.equal(tables.training_enrolments.length, 1);
      assert.deepEqual(first?.questions?.length, 5);
      assert.match(first?.parts[0].url ?? "", /training-videos\/pv-introduction\/part-1\.mp4/);

      await assert.rejects(beat(2, []), (error: unknown) => error instanceof TrainingCourseError && error.status === 409, "part 2 waits for part 1");
      await assert.rejects(submitQuiz(me, RIGHT, now()), (error: unknown) => error instanceof TrainingCourseError && error.status === 409, "the assessment waits for the video");
      await assert.rejects(recordWatchBeat(access("ZZ-0004"), parseWatchBeat({ part: 1, spans: [] }), now()), (error: unknown) => error instanceof TrainingCourseError && error.status === 403);

      const { seconds } = PV_COURSE.parts[0];
      await beat(1, [], [{ from: 0, kind: "play", speed: 1 }]);
      clock += 10_000;
      const cheat = await beat(1, [[0, seconds]]);
      assert.deepEqual(cheat.result.watched, [[0, 15]], "a whole part in ten seconds is ten seconds and the slack");
      assert.equal(cheat.result.completed, false);

      // Skips to the end, watches the end, and is still short of what was jumped over.
      clock += 100_000;
      const skipped = await beat(1, [[500, seconds]], [{ from: 15, kind: "skip", to: 500 }], 4);
      assert.equal(skipped.result.completed, false, "the end alone does not finish the part");
      const [row] = tables.training_part_progress;
      assert.deepEqual([row.skips, row.skipped_seconds, row.fast_seconds, row.plays], [1, 485, 4, 1]);

      clock += 600_000;
      const done = await beat(1, [[15, 500]], [{ from: 525, kind: "skip", to: 15 }]);
      assert.equal(done.result.completed, true, "watching what was skipped finishes it");
      assert.equal(done.justFinished, false, "one part is not the video");
      assert.equal(tables.training_part_progress[0].skips, 1, "going back is not a skip");

      const finish = async (part: number) => {
        const length = PV_COURSE.parts[part - 1].seconds;
        await beat(part, []);
        clock += length * 1000;
        return beat(part, [[0, length]]);
      };
      assert.equal((await finish(2)).justFinished, false);
      const last = await finish(3);
      assert.equal(last.justFinished, true, "the last part finishes the video, once");
      clock += 1000;
      assert.equal((await beat(3, [[0, 5]])).justFinished, false, "watching again tells nobody a second time");
      assert.deepEqual(tables.training_watch_events.filter((event) => event.kind === "complete").map((event) => event.part_no), [1, 2, 3]);

      const failed = await submitQuiz(me, { ...RIGHT, "q-1": false, "q-2": false }, now());
      assert.deepEqual([failed.result.attempt.no, failed.result.attempt.percent, failed.result.attempt.passed, failed.result.certificateHref], [1, 60, false, null]);
      assert.equal(tables.employee_training_passes.length, 0, "a fail earns nothing");
      const passed = await submitQuiz(me, RIGHT, now());
      assert.deepEqual([passed.result.attempt.no, passed.result.attempt.passed], [2, true]);
      assert.match(passed.result.certificateHref ?? "", /^\/badges\//, "the pass gives the certificate at once");
      assert.deepEqual(tables.employee_training_passes.map((one) => [one.hr_id, one.training_title, one.recorded_by_hr_id]), [["ZZ-0001", PV_COURSE.title, null]], "on the person's own training record, recorded by nobody");
      await assert.rejects(submitQuiz(me, RIGHT, now()), (error: unknown) => error instanceof TrainingCourseError && error.status === 409, "a pass is taken once");

      const [record] = await loadCourseRecords(now());
      assert.deepEqual([record.name, record.status, record.percent, record.passedPercent, record.attempts.length, record.parts[0].skips], ["New Person", "passed", 100, 100, 2, 1]);

      // What the quality system reads: the pass, never how it was watched and never a question or an answer.
      const ask = (token: string | null, configured: string | undefined = "made-up-token") =>
        handleAegisTrainingFeedRequest(new Request("https://phoenix.test/api/integrations/aegis/training", { headers: token ? { authorization: `Bearer ${token}` } : {} }), { meter: async () => {}, now, token: configured });
      for (const [token, configured] of [[null, "made-up-token"], ["wrong", "made-up-token"], ["made-up-token", ""]] as const) {
        const refused = await ask(token, configured);
        assert.equal(refused.status, 401);
        assert.equal(await refused.text(), "", "a refusal says nothing");
      }
      const feed = (await (await ask("made-up-token")).json()) as { passes: Record<string, unknown>[] };
      assert.deepEqual(feed.passes, [{ attempts: 2, certificatePath: record.certificateHref, course: PV_COURSE.key, hrId: "ZZ-0001", minutes: 25, passedOn: "2027-01-05", score: 100, title: PV_COURSE.title, videoFinishedOn: "2027-01-05" }]);
      assert.equal(seen.some((one) => one.kind === "outbound"), false, "nothing left the machine");
    });
  } finally {
    if (kept === undefined) delete process.env.OPEN_BADGES_SIGNING_KEY;
    else process.env.OPEN_BADGES_SIGNING_KEY = kept;
  }
}

async function closedQuizTests() {
  const world = standIn();
  world.tables.training_questions = world.tables.training_questions.slice(0, 4);
  world.tables.training_enrolments = [{ course_key: PV_COURSE.key, created_at: "2027-01-01T08:00:00Z", due_on: "2027-01-31", hr_id: "ZZ-0001", id: "e-1", late_told_at: null, passed_at: null, passed_percent: null, starts_on: "2027-01-01", video_completed_at: "2027-01-03T08:00:00Z" }];
  await withPostgrestStandIn(world, async () => {
    assert.equal((await loadMyCourse(access("ZZ-0001"), new Date("2027-01-05T08:00:00Z")))?.questions, null, "with a question still missing nobody is shown the others");
    await assert.rejects(submitQuiz(access("ZZ-0001"), RIGHT, new Date("2027-01-05T08:00:00Z")), (error: unknown) => error instanceof TrainingCourseError && error.status === 409);
    const run = await runTrainingReminders(new Date("2027-01-30T08:10:00Z"));
    assert.deepEqual([run.ran, run.open, run.reminded], [true, 1, 0], "whoever finished the video is not chased for an assessment that is not open");
  });
  await withPostgrestStandIn(standIn(), async (seen) => {
    const before = await runTrainingReminders(new Date("2026-12-31T08:10:00Z"));
    assert.equal(before.ran, false, "nothing runs before 1 January 2027");
    assert.equal(seen.length, 0);
  });
}

const RECORD = {
  attempts: [],
  certificateHref: null,
  dueOn: "2027-01-31",
  hrId: "ZZ-0001",
  isActive: true,
  jobTitle: "Medical Representative",
  joinedOn: "2027-01-01",
  name: "New Person",
  parts: [
    { completedAt: "2027-01-05T09:00:00Z", fastSeconds: 0, no: 1, percent: 100, skippedSeconds: 185, skips: 2, topSpeed: 1 },
    { completedAt: "2027-01-05T09:30:00Z", fastSeconds: 42, no: 2, percent: 100, skippedSeconds: 0, skips: 0, topSpeed: 1.5 },
    { completedAt: "2027-01-06T09:00:00Z", fastSeconds: 0, no: 3, percent: 100, skippedSeconds: 0, skips: 0, topSpeed: 1 },
  ],
  passedAt: null,
  passedPercent: null,
  percent: 100,
  status: "quiz" as const,
  videoCompletedAt: "2027-01-06T09:00:00Z",
};

function noticeTests() {
  const video = videoCompletedNotice(RECORD);
  assert.match(video.mine!.message, /successfully completed .*ready for the assessment/);
  assert.match(video.about.message, /^New Person has watched all 3 parts/);
  assert.match(video.table.text, /3\smin 5\ss/, "what was skipped is in the table");
  assert.match(video.table.text, /42\ss/, "and what was played fast");

  const attempt = { asked: 5, no: 2, passed: true, percent: 80, right: 4, submittedAt: "2027-01-06T10:00:00Z" };
  const passed = quizResultNotice({ ...RECORD, certificateHref: "/badges/made-up" }, attempt);
  assert.match(passed.mine!.title, /You passed .* 80%/);
  assert.match(passed.about.message, /scored 4 of 5 \(80%\)/);
  assert.equal(passed.cta.href, "/badges/made-up");
  const failed = quizResultNotice(RECORD, { ...attempt, no: 1, passed: false, percent: 60, right: 3 });
  assert.match(failed.mine!.message, /taken again/);
  assert.notEqual(passed.key, failed.key, "every attempt is told");

  const last = reminderNotice(RECORD, { daysLeft: 2, kind: "last_days" }, "2027-01-29", 1);
  assert.equal(last.mine!.title, "2 days left to finish the pharmacovigilance training");
  assert.notEqual(last.key, reminderNotice(RECORD, { daysLeft: 2, kind: "last_days" }, "2027-01-29", 2).key, "each of the three a day is its own");
  const late = reminderNotice(RECORD, { daysLeft: -3, kind: "late" }, "2027-02-03", 0);
  assert.match(late.mine!.message, /written warning may follow/);
  const over = monthOverNotice(RECORD, ["District Person", "National Person"]);
  assert.equal(over.mine, null, "Human Resources alone is told to start the warning");
  assert.match(over.about.message, /start a written warning/);
  assert.match(over.about.message, /salary is paid on time/, "the salary is never held");

  // Put on it by name, long after they joined: "your first month" would be untrue.
  const earlier = { ...RECORD, joinedOn: "2026-11-18" };
  const named = [reminderNotice(earlier, { daysLeft: 20, kind: "week" }, "2027-01-11", 0), reminderNotice(earlier, { daysLeft: -3, kind: "late" }, "2027-02-03", 0), monthOverNotice(earlier, [])];
  for (const notice of named) assert.doesNotMatch(`${notice.mine?.message ?? ""} ${notice.about.message}`, /new joiner|first month/i);
  assert.match(named[0].mine!.message, /^Please finish the pharmacovigilance training by 31 January 2027\./);

  for (const notice of [video, passed, failed, last, late, over, ...named]) {
    const words = `${notice.mine?.title ?? ""} ${notice.mine?.message ?? ""} ${notice.about.title} ${notice.about.message} ${notice.table.text}`;
    assert.doesNotMatch(words, /ZZ-0001|undefined|null|NaN/, "names, never codes, and nothing unfilled");
  }
}

/** Who really gets each notice, on what, through the real sender: read from what it writes. */
async function whoIsToldTests() {
  const people = [
    person("ZZ-0001", "New Person"),
    person("ZZ-0002", "District Person"),
    person("ZZ-0003", "National Person"),
    person("ZZ-0008", "Admin Person"),
    person("A-3", "Doctor Person"),
  ];
  const sent = async (send: () => Promise<{ failed: number }>) => {
    const world: StandIn = { tables: { employees: people.map((row) => ({ ...row })) }, unknownRpc: () => ({ body: null, status: 200 }) };
    await withPostgrestStandIn(world, async () => {
      assert.deepEqual(await send(), { failed: 0 });
    });
    const channelsOf = (channel: string) => [...new Set((world.tables.notification_deliveries ?? []).filter((row) => row.channel === channel).map((row) => row.recipient_hr_id as string))].sort();
    const emails = [...new Map((world.tables.notification_outbox ?? []).map((row) => [row.id, row.payload as Record<string, unknown>])).values()];
    return { bell: channelsOf("in_app"), emails, telegram: channelsOf("telegram") };
  };
  const newPerson = { hrId: "ZZ-0001", workEmail: "zz-0001@example.test" };

  const reminder = await sent(() => sendTrainingNotice(reminderNotice(RECORD, { daysLeft: 2, kind: "last_days" }, "2027-01-29", 1), newPerson, { managers: ["ZZ-0002", "ZZ-0003"] }));
  assert.deepEqual(reminder.bell, ["ZZ-0001", "ZZ-0002", "ZZ-0003"]);
  assert.deepEqual(reminder.telegram, reminder.bell);
  assert.equal(reminder.emails.length, 1, "one email a reminder, never one a person");
  assert.deepEqual([reminder.emails[0].recipients, reminder.emails[0].cc], [["zz-0001@example.test"], ["zz-0002@example.test", "zz-0003@example.test"]], "to the person, their managers in copy");
  assert.equal(reminder.emails[0].templateKey, "training_course", "in the template that carries the table");
  assert.match(String((reminder.emails[0].templateContext as Record<string, unknown>).detailsTable), /<table/);

  const video = await sent(() => sendTrainingNotice(videoCompletedNotice(RECORD), newPerson, { hr: ["ZZ-0008"], qppv: true }));
  assert.deepEqual(video.bell, ["A-3", "ZZ-0001", "ZZ-0008"], "the person, the QPPV and Human Resources");
  assert.deepEqual([video.emails[0].recipients, [...(video.emails[0].cc as string[])].sort()], [["zz-0001@example.test"], ["a-3@example.test", "zz-0008@example.test"]]);
  // 27 Dec 2026: the email named its subject, so the sending path copied their direct manager, who was the CEO.
  for (const { emails } of [reminder, video]) {
    assert.ok(!emails[0].employeeHrId, "an email that names its subject copies that person's direct manager, whoever that is");
    assert.notEqual(emails[0].identityGuard, "subject_required", "and one that must name it would not go out without");
  }

  const over = await sent(() => sendTrainingNotice(monthOverNotice(RECORD, ["District Person"]), newPerson, { hr: ["ZZ-0008"] }));
  assert.deepEqual(over.bell, ["ZZ-0008"], "the written warning is asked of Human Resources, and the person is not told of it here");
  assert.deepEqual(over.emails.map((email) => email.recipients), [["zz-0008@example.test"]]);

  const noMailbox = await sent(() => sendTrainingNotice(videoCompletedNotice(RECORD), { hrId: "ZZ-0001", workEmail: null }, { hr: ["ZZ-0008"], qppv: true }));
  assert.equal(JSON.stringify(noMailbox.emails).includes("You have successfully"), false, "with no mailbox yet, nobody else reads an email written to the new joiner");
}

/** Somebody who joined earlier and was put on it by name: the course opens, the menu shows it, and it says when they joined. */
async function namedPersonTests() {
  const now = new Date("2026-12-28T10:00:00Z");
  const world = standIn();
  world.tables.training_enrolments = [{ course_key: PV_COURSE.key, created_at: "2026-12-28T09:00:00Z", due_on: "2027-01-27", hr_id: "ZZ-0004", id: "e-4", late_told_at: null, passed_at: null, passed_percent: null, starts_on: "2026-12-28", video_completed_at: null }];
  forgetNamedForTests();
  await withPostgrestStandIn(world, async () => {
    const mine = await loadMyCourse(access("ZZ-0004"), now);
    assert.deepEqual([mine?.preview, mine?.dueOn], [false, "2027-01-27"], "the course opens for somebody named, before 1 January 2027 too");
    assert.equal(showsMyTraining("2026-12-31", await isNamedForCourse("zz-0004")), true, "and is in their menu");
    assert.equal(showsMyTraining("2026-12-31", await isNamedForCourse("ZZ-0002")), false, "and in nobody else's");
    assert.equal(await isNamedForCourse(null), false);
    assert.equal((await loadCourseRecords(now))[0].joinedOn, "2026-12-31", "the record says when they joined, never when the course was opened");
    world.tables.training_enrolments.push({ ...world.tables.training_enrolments[0], hr_id: "ZZ-0002", id: "e-2" });
    assert.equal(await isNamedForCourse("ZZ-0002"), false, "kept for five minutes");
    assert.equal(await isNamedForCourse("ZZ-0002", Date.now() + 6 * 60 * 1000), true, "then asked again");
  });
  forgetNamedForTests();
  assert.equal(showsMyTraining("2027-01-01", false), true, "whoever joined from 1 January 2027 needs no name");
}

export async function runTrainingCoursesTests() {
  whoAndWhenTests();
  watchingTests();
  watchLogTests();
  reminderTests();
  gateTests();
  paperTests();
  noticeTests();
  await wholeCourseTests();
  await closedQuizTests();
  await namedPersonTests();
  await whoIsToldTests();
}
