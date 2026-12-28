/**
 * The database side of a training course (docs/training-courses.md): who takes it, what they watched, the quiz, and what
 * The QPPV and Human Resources read. Every rule is in course.ts, watching.ts and reminders.ts.
 *
 * A person reads and writes their OWN course only, by the HR id of their session. The right answers never leave the server.
 */
import { PV_TRAINING_EVIDENCE_HR_IDS } from "@/lib/pv-training/access";
import { hrNamespaceRoles, type AccessContext } from "@/lib/auth/permissions";
import { recordTrainingPasses } from "@/lib/badges/training-passes";
import { todayInCairo } from "@/lib/date-only";
import { resolveEmployeeDisplayName } from "@/lib/employees/display-name";
import { pickDeliverableEmail } from "@/lib/email/email-safety";
import { continuousServiceStartDate } from "@/lib/employees/continuous-service";
import { isActiveLifecycleStatus } from "@/lib/employees/employee-directory";
import { canonicalHrIdKey, hrIdsMatch } from "@/lib/hr-id";
import { logError } from "@/lib/observability/log";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { courseMinutes, courseMonth, PV_COURSE, takesCourse, TRAINING_VIDEO_BUCKET, type Course, type CoursePart } from "./course";
import { managersAbove, type ChainPerson } from "./reminders";
import { creditSpans, isPartWatched, mergeSpans, spanSeconds, unwatchedBetween, watchedPercent, type Span } from "./watching";

/** A signed video address lives long enough to watch the whole course twice, and no longer. */
const VIDEO_LINK_SECONDS = 2 * 60 * 60;

export class TrainingCourseError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "TrainingCourseError";
    this.status = status;
  }
}

// ── People ──────────────────────────────────────────────────────────────────────

export type CoursePerson = ChainPerson & { hireDate: string | null; isActive: boolean; name: string; workEmail: string | null };

type EmployeeRow = { employment_status: string | null; full_name: string | null; hire_date: string | null; hr_id: string; job_title: string | null; manager_hr_id: string | null; nickname: string | null; work_email: string | null };

/** Everybody on file, by any spelling of their HR id. */
export async function readPeople(): Promise<{ all: CoursePerson[]; find: (hrId: string | null | undefined) => CoursePerson | null }> {
  const { data, error } = await getSupabaseAdmin().from("employees").select("hr_id, full_name, nickname, job_title, hire_date, employment_status, manager_hr_id, work_email");
  if (error) throw new Error(`The employees could not be read for the training: ${error.message}`);
  const all = ((data ?? []) as EmployeeRow[]).map((row) => ({
    // A person re-hired with unbroken service is not a new joiner.
    hireDate: continuousServiceStartDate(row.hr_id, row.hire_date),
    hrId: row.hr_id,
    isActive: isActiveLifecycleStatus(row.employment_status),
    jobTitle: row.job_title?.trim() || null,
    managerHrId: row.manager_hr_id,
    name: resolveEmployeeDisplayName(row.full_name?.trim() ?? "", row.nickname, row.hr_id),
    workEmail: pickDeliverableEmail(row.work_email),
  }));
  const byKey = new Map(all.map((person) => [canonicalHrIdKey(person.hrId), person]));
  return { all, find: (hrId) => byKey.get(canonicalHrIdKey(hrId)) ?? null };
}

/** The QPPV by HR id, as the signed sheets are; the Super Admin and the HR seats by role. Nobody else reads who watched what. */
export function canReadCourseRecords(access: Pick<AccessContext, "hrId" | "role">): boolean {
  return PV_TRAINING_EVIDENCE_HR_IDS.some((hrId) => hrIdsMatch(hrId, access.hrId)) || access.role === "Super Admin" || hrNamespaceRoles.has(access.role);
}

// ── Enrolment ───────────────────────────────────────────────────────────────────

export type Enrolment = { course_key: string; created_at: string; due_on: string; hr_id: string; id: string; late_told_at: string | null; passed_at: string | null; passed_percent: number | null; starts_on: string; video_completed_at: string | null };
const ENROLMENT = "id, course_key, hr_id, starts_on, due_on, video_completed_at, passed_at, passed_percent, late_told_at, created_at";

/** Opens the course for everybody who takes it and has started. Somebody already on it is left as they are. */
export async function enrolJoiners(people: readonly CoursePerson[], now: Date = new Date(), course: Course = PV_COURSE): Promise<number> {
  const today = todayInCairo(now);
  const rows = people
    .filter((person) => person.isActive && takesCourse(person.hireDate, course) && person.hireDate!.slice(0, 10) <= today)
    .map((person) => {
      const { dueOn, startsOn } = courseMonth(person.hireDate!, today);
      return { course_key: course.key, due_on: dueOn, hr_id: person.hrId, starts_on: startsOn };
    });
  if (rows.length === 0) return 0;
  const { data, error } = await getSupabaseAdmin().from("training_enrolments").upsert(rows, { ignoreDuplicates: true, onConflict: "course_key,hr_id" }).select("id");
  if (error) throw new Error(`The new joiners could not be put on the training: ${error.message}`);
  return data?.length ?? 0;
}

async function enrolmentOf(hrId: string, course: Course): Promise<Enrolment | null> {
  const { data, error } = await getSupabaseAdmin().from("training_enrolments").select(ENROLMENT).eq("course_key", course.key).eq("hr_id", hrId).maybeSingle<Enrolment>();
  if (error) throw new Error(`The training could not be read: ${error.message}`);
  return data;
}

/** This person's own enrolment, opened now if they take the course and nobody has opened it yet. */
async function myEnrolment(hrId: string | null | undefined, course: Course, now: Date): Promise<{ enrolment: Enrolment; person: CoursePerson } | null> {
  if (!hrId) return null;
  const person = (await readPeople()).find(hrId);
  if (!person?.isActive) return null;
  const found = await enrolmentOf(person.hrId, course);
  if (found) return { enrolment: found, person };
  if ((await enrolJoiners([person], now, course)) === 0) return null;
  const opened = await enrolmentOf(person.hrId, course);
  return opened ? { enrolment: opened, person } : null;
}

// ── The person's own page ───────────────────────────────────────────────────────

type ProgressRow = { completed_at: string | null; enrolment_id: string; fast_seconds: number; last_beat_at: string; last_position: number; opened_at: string; part_no: number; plays: number; skipped_seconds: number; skips: number; top_speed: number; version: number; watched: unknown; watched_seconds: number };
const PROGRESS = "enrolment_id, part_no, watched, watched_seconds, last_position, plays, skips, skipped_seconds, fast_seconds, top_speed, opened_at, last_beat_at, completed_at, version";

export type AttemptRow = { asked: number; attempt_no: number; enrolment_id: string; passed: boolean; percent: number; right_count: number; submitted_at: string };
const ATTEMPT = "enrolment_id, attempt_no, right_count, asked, percent, passed, submitted_at";

export type MyPart = CoursePart & { completedAt: string | null; percent: number; position: number; url: string | null; watched: Span[] };
export type MyAttempt = { asked: number; no: number; passed: boolean; percent: number; right: number; submittedAt: string };
export type MyCourse = {
  attempts: MyAttempt[];
  certificateHref: string | null;
  dueOn: string | null;
  /** The month is over and it is not finished. */
  isLate: boolean;
  parts: MyPart[];
  passedAt: string | null;
  passedPercent: number | null;
  /** A look by the QPPV or HR: every part opens and nothing is saved. */
  preview: boolean;
  /** Null until every question is in: the quiz is not open yet. */
  questions: { id: string; no: number; text: string }[] | null;
  videoCompletedAt: string | null;
};

const spansOf = (value: unknown, seconds: number): Span[] => mergeSpans(Array.isArray(value) ? value : [], seconds);

type QuestionRow = { id: string; question: string; question_no: number; right_answer: boolean };

/** The quiz as it stands, or null while a question is still missing. */
async function readQuiz(course: Course): Promise<QuestionRow[] | null> {
  const { data, error } = await getSupabaseAdmin().from("training_questions").select("id, question_no, question, right_answer").eq("course_key", course.key).eq("is_active", true).order("question_no");
  if (error) throw new Error(`The quiz could not be read: ${error.message}`);
  const rows = (data ?? []) as QuestionRow[];
  return rows.length >= course.questions ? rows : null;
}

/** Whether people can take the assessment today. Closed, whoever finished the video has nothing left to do and is not reminded. */
export async function isQuizOpen(course: Course = PV_COURSE): Promise<boolean> {
  return (await readQuiz(course)) !== null;
}

async function videoLinks(course: Course): Promise<Map<string, string>> {
  const { data, error } = await getSupabaseAdmin().storage.from(TRAINING_VIDEO_BUCKET).createSignedUrls(course.parts.map((part) => part.file), VIDEO_LINK_SECONDS);
  if (error) throw new Error(`The training video could not be opened: ${error.message}`);
  return new Map((data ?? []).flatMap((row) => (row.path && row.signedUrl ? [[row.path, row.signedUrl] as const] : [])));
}

const attemptOf = (row: AttemptRow): MyAttempt => ({ asked: row.asked, no: row.attempt_no, passed: row.passed, percent: row.percent, right: row.right_count, submittedAt: row.submitted_at });

/** The badge the pass earned is the certificate: its public page is the Sato Pharma certificate anybody can check. */
async function certificatesOf(hrIds: readonly string[], course: Course): Promise<Map<string, string>> {
  if (hrIds.length === 0) return new Map();
  const { data, error } = await getSupabaseAdmin().from("employee_open_badges").select("id, hr_id, title").eq("achievement", "training-passed").in("hr_id", [...hrIds]).is("revoked_at", null).like("title", `${course.title}%`);
  if (error) throw new Error(`The certificates could not be read: ${error.message}`);
  return new Map(((data ?? []) as { hr_id: string; id: string }[]).map((row) => [canonicalHrIdKey(row.hr_id) ?? "", `/badges/${row.id}`]));
}

export async function loadMyCourse(access: AccessContext, now: Date = new Date(), course: Course = PV_COURSE): Promise<MyCourse | null> {
  const mine = await myEnrolment(access.hrId, course, now);
  if (!mine && !canReadCourseRecords(access)) return null;
  const supabase = getSupabaseAdmin();
  const [links, quiz, progress, attempts, certificates] = await Promise.all([
    videoLinks(course),
    readQuiz(course),
    mine ? supabase.from("training_part_progress").select(PROGRESS).eq("enrolment_id", mine.enrolment.id) : null,
    mine ? supabase.from("training_quiz_attempts").select(ATTEMPT).eq("enrolment_id", mine.enrolment.id).order("attempt_no") : null,
    mine?.enrolment.passed_at ? certificatesOf([mine.person.hrId], course) : new Map<string, string>(),
  ]);
  if (progress?.error) throw new Error(`What you watched could not be read: ${progress.error.message}`);
  if (attempts?.error) throw new Error(`Your quiz could not be read: ${attempts.error.message}`);
  const rows = new Map(((progress?.data ?? []) as ProgressRow[]).map((row) => [row.part_no, row]));
  return {
    attempts: ((attempts?.data ?? []) as AttemptRow[]).map(attemptOf),
    certificateHref: mine ? (certificates.get(canonicalHrIdKey(mine.person.hrId) ?? "") ?? null) : null,
    dueOn: mine?.enrolment.due_on ?? null,
    isLate: Boolean(mine && !mine.enrolment.passed_at && mine.enrolment.due_on < todayInCairo(now)),
    parts: course.parts.map((part) => {
      const row = rows.get(part.no);
      const watched = spansOf(row?.watched, part.seconds);
      return { ...part, completedAt: row?.completed_at ?? null, percent: row?.completed_at ? 100 : watchedPercent(watched, part.seconds), position: Number(row?.last_position ?? 0), url: links.get(part.file) ?? null, watched };
    }),
    passedAt: mine?.enrolment.passed_at ?? null,
    passedPercent: mine?.enrolment.passed_percent ?? null,
    preview: !mine,
    questions: quiz?.map((row) => ({ id: row.id, no: row.question_no, text: row.question })) ?? null,
    videoCompletedAt: mine?.enrolment.video_completed_at ?? null,
  };
}

// ── Watching ────────────────────────────────────────────────────────────────────

const EVENT_KINDS = ["play", "pause", "skip", "speed", "end"] as const;
type EventKind = (typeof EVENT_KINDS)[number];
export type WatchEvent = { from: number | null; kind: EventKind; speed: number | null; to: number | null };
export type WatchBeat = { events: WatchEvent[]; fast: number; part: CoursePart; position: number; spans: unknown[] };

const finite = (value: unknown, from: number, to: number): number | null => (typeof value === "number" && Number.isFinite(value) ? Math.min(to, Math.max(from, value)) : null);

/** One beat as the browser sent it, or the reason it is refused. */
export function parseWatchBeat(raw: unknown, course: Course = PV_COURSE): WatchBeat {
  const body = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const part = course.parts.find((one) => one.no === body.part);
  if (!part) throw new TrainingCourseError("This part of the training does not exist.");
  const spans = Array.isArray(body.spans) ? body.spans.slice(0, 60) : [];
  const events = (Array.isArray(body.events) ? body.events.slice(0, 60) : []).flatMap((value): WatchEvent[] => {
    const event = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
    if (!EVENT_KINDS.includes(event.kind as EventKind)) return [];
    return [{ from: finite(event.from, 0, part.seconds), kind: event.kind as EventKind, speed: finite(event.speed, 0, 16), to: finite(event.to, 0, part.seconds) }];
  });
  return { events, fast: finite(body.fast, 0, part.seconds) ?? 0, part, position: finite(body.position, 0, part.seconds) ?? 0, spans };
}

export type BeatResult = { completed: boolean; percent: number; videoCompleted: boolean; watched: Span[] };

/**
 * Saves one beat. Returns whether THIS beat finished the last part, so the notices go once. Two tabs saving at once: the
 * second one reads again, three times at most, so neither writes over the other.
 */
export async function recordWatchBeat(access: AccessContext, beat: WatchBeat, now: Date = new Date(), course: Course = PV_COURSE): Promise<{ enrolment: Enrolment; justFinished: boolean; result: BeatResult }> {
  const mine = await myEnrolment(access.hrId, course, now);
  if (!mine) throw new TrainingCourseError("This training is not open for you.", 403);
  const { enrolment } = mine;
  const { part } = beat;
  const supabase = getSupabaseAdmin();
  const stamp = now.toISOString();

  if (part.no > 1) {
    const { data, error } = await supabase.from("training_part_progress").select("part_no, completed_at").eq("enrolment_id", enrolment.id).lt("part_no", part.no).not("completed_at", "is", null);
    if (error) throw new Error(`The parts before this one could not be read: ${error.message}`);
    if ((data?.length ?? 0) < part.no - 1) throw new TrainingCourseError("Finish the part before this one first.", 409);
  }

  const topSpeed = Math.max(1, ...beat.events.map((event) => event.speed ?? 1));
  const plays = beat.events.filter((event) => event.kind === "play").length;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const { data: before, error: readError } = await supabase.from("training_part_progress").select(PROGRESS).eq("enrolment_id", enrolment.id).eq("part_no", part.no).maybeSingle<ProgressRow>();
    if (readError) throw new Error(`What you watched could not be read: ${readError.message}`);
    const watchedBefore = spansOf(before?.watched, part.seconds);
    // The first beat of a part opens it: no time has passed since, so it may bring no more than the slack.
    const elapsed = before ? (now.getTime() - new Date(before.last_beat_at).getTime()) / 1000 : 0;
    const watched = before?.completed_at ? watchedBefore : creditSpans(watchedBefore, beat.spans, part.seconds, elapsed);
    // A skip is a jump forward over something not watched yet. A second of it is the player's own step.
    const skips = beat.events.map((event) => (event.kind === "skip" ? unwatchedBetween(watched, event.from ?? 0, event.to ?? 0, part.seconds) : 0)).filter((missed) => missed > 1);
    const finishedNow = !before?.completed_at && isPartWatched(watched, part.seconds);
    const values = {
      completed_at: before?.completed_at ?? (finishedNow ? stamp : null),
      fast_seconds: Number(before?.fast_seconds ?? 0) + beat.fast,
      last_beat_at: stamp,
      last_position: beat.position,
      plays: (before?.plays ?? 0) + plays,
      skipped_seconds: skips.reduce((sum, missed) => sum + missed, Number(before?.skipped_seconds ?? 0)),
      skips: (before?.skips ?? 0) + skips.length,
      top_speed: Math.max(Number(before?.top_speed ?? 1), Math.min(16, topSpeed)),
      version: (before?.version ?? 0) + 1,
      watched,
      watched_seconds: spanSeconds(watched),
    };
    const written = before
      ? await supabase.from("training_part_progress").update(values).eq("enrolment_id", enrolment.id).eq("part_no", part.no).eq("version", before.version).select("part_no")
      : await supabase.from("training_part_progress").insert({ ...values, enrolment_id: enrolment.id, opened_at: stamp, part_no: part.no }).select("part_no");
    if (written.error && written.error.code !== "23505") throw new Error(`What you watched could not be saved: ${written.error.message}`);
    if (written.error || !written.data?.length) continue;

    const log = beat.events.map((event) => ({ enrolment_id: enrolment.id, from_second: event.from, kind: event.kind as string, part_no: part.no, speed: event.speed, to_second: event.to }));
    if (finishedNow) log.push({ enrolment_id: enrolment.id, from_second: null, kind: "complete", part_no: part.no, speed: null, to_second: null });
    if (log.length > 0) {
      const { error } = await supabase.from("training_watch_events").insert(log);
      // The counts above are saved; the line-by-line log is the lesser loss, and the person goes on watching.
      if (error) logError("A training watch log was not saved", { error, labels: { event: "training_watch_log_failed" } });
    }
    const justFinished = values.completed_at && !enrolment.video_completed_at ? await finishVideo(enrolment, course, stamp) : false;
    return {
      enrolment,
      justFinished,
      result: { completed: Boolean(values.completed_at), percent: values.completed_at ? 100 : watchedPercent(watched, part.seconds), videoCompleted: justFinished || Boolean(enrolment.video_completed_at), watched },
    };
  }
  throw new TrainingCourseError("The training is open in another window. Close it, then go on here.", 409);
}

/** Marks the whole video watched once every part is. True for the one beat that did it. */
async function finishVideo(enrolment: Enrolment, course: Course, stamp: string): Promise<boolean> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.from("training_part_progress").select("part_no").eq("enrolment_id", enrolment.id).not("completed_at", "is", null);
  if (error) throw new Error(`The finished parts could not be read: ${error.message}`);
  if ((data?.length ?? 0) < course.parts.length) return false;
  const { data: marked, error: markError } = await supabase.from("training_enrolments").update({ video_completed_at: stamp }).eq("id", enrolment.id).is("video_completed_at", null).select("id");
  if (markError) throw new Error(`The finished video could not be saved: ${markError.message}`);
  return (marked?.length ?? 0) > 0;
}

// ── The quiz ────────────────────────────────────────────────────────────────────

export type QuizResult = { attempt: MyAttempt; certificateHref: string | null };

/** Marks one paper. Every question is answered with true or false, or the paper is refused. Pure. */
export function markPaper(questions: readonly QuestionRow[], answers: unknown, passMark: number) {
  const given = answers && typeof answers === "object" ? (answers as Record<string, unknown>) : {};
  const paper = questions.map((question) => {
    const answer = given[question.id];
    if (typeof answer !== "boolean") throw new TrainingCourseError("Answer every question, then send the assessment.");
    return { answer, no: question.question_no, question: question.question, right: answer === question.right_answer, right_answer: question.right_answer };
  });
  const right = paper.filter((line) => line.right).length;
  const percent = Math.floor((right / paper.length) * 100);
  return { asked: paper.length, paper, passed: percent >= passMark, percent, right };
}

export async function submitQuiz(access: AccessContext, answers: unknown, now: Date = new Date(), course: Course = PV_COURSE): Promise<{ enrolment: Enrolment; result: QuizResult }> {
  const mine = await myEnrolment(access.hrId, course, now);
  if (!mine) throw new TrainingCourseError("This training is not open for you.", 403);
  const { enrolment, person } = mine;
  if (!enrolment.video_completed_at) throw new TrainingCourseError("Watch the whole video first. The assessment opens after it.", 409);
  if (enrolment.passed_at) throw new TrainingCourseError("You have already passed this assessment.", 409);
  const questions = await readQuiz(course);
  if (!questions) throw new TrainingCourseError("The assessment is not open yet. The video you watched is saved.", 409);
  const marked = markPaper(questions, answers, course.passMark);

  const supabase = getSupabaseAdmin();
  const { count, error: countError } = await supabase.from("training_quiz_attempts").select("id", { count: "exact", head: true }).eq("enrolment_id", enrolment.id);
  if (countError) throw new Error(`The quiz attempts could not be read: ${countError.message}`);
  const no = (count ?? 0) + 1;
  const { error } = await supabase.from("training_quiz_attempts").insert({ asked: marked.asked, attempt_no: no, enrolment_id: enrolment.id, paper: marked.paper, pass_mark: course.passMark, passed: marked.passed, percent: marked.percent, right_count: marked.right, submitted_at: now.toISOString() });
  // The same press twice: the first one counted.
  if (error?.code === "23505") throw new TrainingCourseError("This assessment was already sent. Reload the page to see the result.", 409);
  if (error) throw new Error(`The quiz could not be saved: ${error.message}`);

  if (marked.passed) {
    const { error: passError } = await supabase.from("training_enrolments").update({ passed_at: now.toISOString(), passed_percent: marked.percent }).eq("id", enrolment.id).is("passed_at", null);
    if (passError) throw new Error(`The pass could not be saved: ${passError.message}`);
    await giveCertificate(person.hrId, todayInCairo(now), course);
  }
  const certificates = marked.passed ? await certificatesOf([person.hrId], course).catch(() => new Map<string, string>()) : new Map<string, string>();
  return {
    enrolment,
    result: {
      attempt: { asked: marked.asked, no, passed: marked.passed, percent: marked.percent, right: marked.right, submittedAt: now.toISOString() },
      certificateHref: certificates.get(canonicalHrIdKey(person.hrId) ?? "") ?? null,
    },
  };
}

/** The pass goes on the person's training record, and earns the certificate. A failure is logged: the next run gives it again. */
async function giveCertificate(hrId: string, day: string, course: Course): Promise<void> {
  try {
    await recordTrainingPasses({ hrIds: [hrId], kind: "training", passedOn: day, trainingTitle: course.title }, null);
  } catch (error) {
    logError("A training certificate was not given", { error, labels: { course: course.key, event: "training_certificate_failed" } });
  }
}

/** Everybody who passed and has no certificate yet: a signing key that was missing, or a save that failed. */
export async function giveMissingCertificates(course: Course = PV_COURSE): Promise<number> {
  const { data, error } = await getSupabaseAdmin().from("training_enrolments").select("hr_id, passed_at").eq("course_key", course.key).not("passed_at", "is", null);
  if (error) throw new Error(`The passes could not be read: ${error.message}`);
  const passed = (data ?? []) as { hr_id: string; passed_at: string }[];
  const certificates = await certificatesOf(passed.map((row) => row.hr_id), course);
  const missing = passed.filter((row) => !certificates.has(canonicalHrIdKey(row.hr_id) ?? ""));
  for (const row of missing) await giveCertificate(row.hr_id, todayInCairo(new Date(row.passed_at)), course);
  return missing.length;
}

// ── What the QPPV and Human Resources read ──────────────────────────────────────

export type CourseRecord = {
  attempts: MyAttempt[];
  certificateHref: string | null;
  dueOn: string;
  hrId: string;
  isActive: boolean;
  jobTitle: string | null;
  joinedOn: string;
  name: string;
  parts: { completedAt: string | null; fastSeconds: number; no: number; percent: number; skippedSeconds: number; skips: number; topSpeed: number }[];
  passedAt: string | null;
  passedPercent: number | null;
  /** Of the whole video, 0 to 100. */
  percent: number;
  status: "passed" | "late" | "quiz" | "watching" | "not_started";
  videoCompletedAt: string | null;
};

const all = async <T>(read: PromiseLike<{ data: unknown; error: { message: string } | null }>, what: string): Promise<T[]> => {
  const { data, error } = await read;
  if (error) throw new Error(`${what} could not be read: ${error.message}`);
  return (data ?? []) as T[];
};

export async function loadCourseRecords(now: Date = new Date(), course: Course = PV_COURSE): Promise<CourseRecord[]> {
  const supabase = getSupabaseAdmin();
  const enrolments = await all<Enrolment>(supabase.from("training_enrolments").select(ENROLMENT).eq("course_key", course.key).order("starts_on", { ascending: false }), "The training records");
  if (enrolments.length === 0) return [];
  const [people, progress, attempts, certificates] = await Promise.all([
    readPeople(),
    all<ProgressRow>(supabase.from("training_part_progress").select(PROGRESS), "What was watched"),
    all<AttemptRow>(supabase.from("training_quiz_attempts").select(ATTEMPT).order("attempt_no"), "The quiz attempts"),
    certificatesOf(enrolments.map((row) => row.hr_id), course),
  ]);
  const today = todayInCairo(now);
  return enrolments.map((row) => {
    const person = people.find(row.hr_id);
    const parts = course.parts.map((part) => {
      const seen = progress.find((one) => one.enrolment_id === row.id && one.part_no === part.no);
      return { completedAt: seen?.completed_at ?? null, fastSeconds: Number(seen?.fast_seconds ?? 0), no: part.no, percent: seen?.completed_at ? 100 : watchedPercent(spansOf(seen?.watched, part.seconds), part.seconds), skippedSeconds: Number(seen?.skipped_seconds ?? 0), skips: seen?.skips ?? 0, topSpeed: Number(seen?.top_speed ?? 1) };
    });
    const total = course.parts.reduce((sum, part) => sum + part.seconds, 0);
    const percent = row.video_completed_at ? 100 : Math.min(99, Math.floor(parts.reduce((sum, part, index) => sum + (part.percent * course.parts[index].seconds) / total, 0)));
    const status = row.passed_at ? "passed" : row.due_on < today ? "late" : row.video_completed_at ? "quiz" : percent > 0 ? "watching" : "not_started";
    return {
      attempts: attempts.filter((one) => one.enrolment_id === row.id).map(attemptOf),
      certificateHref: certificates.get(canonicalHrIdKey(row.hr_id) ?? "") ?? null,
      dueOn: row.due_on,
      hrId: row.hr_id,
      isActive: person?.isActive ?? false,
      jobTitle: person?.jobTitle ?? null,
      joinedOn: person?.hireDate?.slice(0, 10) ?? row.starts_on,
      name: person?.name ?? "Not an employee",
      parts,
      passedAt: row.passed_at,
      passedPercent: row.passed_percent,
      percent,
      status,
      videoCompletedAt: row.video_completed_at,
    };
  });
}

/** One pass, as the quality system files it: who, what, when, the score and the certificate anybody can check. */
export type CoursePass = { attempts: number; certificatePath: string | null; course: string; hrId: string; minutes: number; passedOn: string; score: number; title: string; videoFinishedOn: string };

/** Everybody who passed, for AEGIS. Whoever has left stays: a training record outlives the job. */
export async function loadCoursePasses(course: Course = PV_COURSE): Promise<CoursePass[]> {
  const supabase = getSupabaseAdmin();
  const [passed, attempts] = await Promise.all([
    all<Enrolment>(supabase.from("training_enrolments").select(ENROLMENT).eq("course_key", course.key).not("passed_at", "is", null).order("passed_at"), "The passes"),
    all<AttemptRow>(supabase.from("training_quiz_attempts").select(ATTEMPT), "The quiz attempts"),
  ]);
  const certificates = await certificatesOf(passed.map((row) => row.hr_id), course);
  return passed.map((row) => ({
    attempts: attempts.filter((one) => one.enrolment_id === row.id).length,
    certificatePath: certificates.get(canonicalHrIdKey(row.hr_id) ?? "") ?? null,
    course: course.key,
    hrId: row.hr_id,
    minutes: courseMinutes(course),
    passedOn: todayInCairo(new Date(row.passed_at!)),
    score: row.passed_percent ?? 0,
    title: course.title,
    videoFinishedOn: todayInCairo(new Date(row.video_completed_at!)),
  }));
}

export async function openEnrolments(course: Course = PV_COURSE): Promise<Enrolment[]> {
  return all<Enrolment>(getSupabaseAdmin().from("training_enrolments").select(ENROLMENT).eq("course_key", course.key).is("passed_at", null), "The open trainings");
}

/** Human Resources was told that this person is late. */
export async function markLateTold(enrolmentId: string, now: Date = new Date()): Promise<void> {
  const { error } = await getSupabaseAdmin().from("training_enrolments").update({ late_told_at: now.toISOString() }).eq("id", enrolmentId).is("late_told_at", null);
  if (error) throw new Error(`The late notice could not be marked: ${error.message}`);
}

export const managersOf = (person: CoursePerson, find: (hrId: string | null | undefined) => CoursePerson | null): string[] => managersAbove(person, find);

