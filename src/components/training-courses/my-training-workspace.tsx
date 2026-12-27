"use client";

import { useCallback, useRef, useState } from "react";
import { Check, ChevronRight, Lock } from "lucide-react";

import { PortalSection } from "@/components/employee-portal/portal-primitives";
import { CoursePlayer } from "@/components/training-courses/course-player";
import { CourseQuiz } from "@/components/training-courses/course-quiz";
import { Badge } from "@/components/ui/badge";
import { phxButtonAccentClassName } from "@/components/ui/form-tokens";
import { formatDateOnly } from "@/lib/date-only";
import { courseMinutes, courseSeconds, PV_COURSE } from "@/lib/training-courses/course";
import type { BeatResult, MyCourse, MyPart, QuizResult } from "@/lib/training-courses/service";
import { lengthLabel } from "@/lib/training-courses/watching";
import { cn } from "@/lib/utils";

const COURSE = PV_COURSE;

const wholeDay = (value: string): string => formatDateOnly(value, "en-GB", { day: "numeric", month: "long", year: "numeric" }, value);

/** The certificate stands at the top of the page: whoever has just passed is taken to it. */
const bringIntoView = (node: HTMLDivElement | null) => node?.scrollIntoView({ block: "start" });

/** The person's own training: the parts, the video, the assessment, the certificate (docs/training-courses.md). */
export function MyTrainingWorkspace({ course }: { course: MyCourse }) {
  const { preview } = course;
  const [parts, setParts] = useState<MyPart[]>(course.parts);
  const [current, setCurrent] = useState(() => course.parts.find((part) => !part.completedAt)?.no ?? 1);
  const [videoDone, setVideoDone] = useState(Boolean(course.videoCompletedAt));
  const [attempts, setAttempts] = useState(course.attempts);
  const [certificateHref, setCertificateHref] = useState(course.certificateHref);
  const [justPassed, setJustPassed] = useState(false);
  const quizRef = useRef<HTMLDivElement>(null);

  const passed = attempts.find((attempt) => attempt.passed) ?? null;
  const last = attempts.at(-1) ?? null;
  const part = parts.find((one) => one.no === current)!;
  const next = parts.find((one) => one.no === current + 1) ?? null;
  const isOpen = (one: MyPart) => preview || one.no === 1 || Boolean(parts.find((before) => before.no === one.no - 1)?.completedAt);
  const percent = videoDone ? 100 : Math.min(99, Math.floor(parts.reduce((sum, one) => sum + one.percent * one.seconds, 0) / courseSeconds(COURSE)));
  const by = course.dueOn ? ` by ${wholeDay(course.dueOn)}` : "";
  const late = course.isLate && course.dueOn ? `Your first month ended on ${wholeDay(course.dueOn)}, so please finish it today. ` : "";
  const whatToDo = videoDone
    ? "You watched the whole video. You can watch it again before you answer."
    : `${late}Watch all ${courseMinutes(COURSE)} minutes at normal speed, then pass the assessment${late ? "" : by}. You can stop and come back: it goes on where you stopped.`;
  const lastDay = late || (course.dueOn ? `Your last day is ${wholeDay(course.dueOn)}.` : "");
  // As the page opened, so that finishing the last part never moves the video from under the person.
  const quizFirst = Boolean(course.videoCompletedAt);

  // Kept the same between draws: the player saves again whenever it changes.
  const onSaved = useCallback((partNo: number, result: BeatResult, position: number) => {
    setParts((before) => before.map((one) => (one.no === partNo ? { ...one, completedAt: result.completed ? (one.completedAt ?? new Date().toISOString()) : null, percent: result.percent, position, watched: result.watched } : one)));
    if (result.videoCompleted) setVideoDone(true);
  }, []);

  const onResult = (result: QuizResult) => {
    setAttempts((before) => [...before, result.attempt]);
    setCertificateHref(result.certificateHref);
    setJustPassed(result.attempt.passed);
    if (!result.attempt.passed) quizRef.current?.scrollIntoView({ block: "start" });
  };

  const assessment = passed ? null : (
    <div className="scroll-mt-24" ref={quizRef}>
      <PortalSection
        description={course.questions === null ? undefined : `${course.questions.length} questions, true or false. The pass mark is ${COURSE.passMark}%, and you can take it again if you need to. ${videoDone ? lastDay : ""}`}
        eyebrow="After the video"
        title="The assessment"
      >
        {course.questions === null ? (
          <p className="p-4 text-sm font-semibold text-slate-700 sm:p-5">The assessment is not open yet. {videoDone ? "Your video is saved, so there is nothing else to do today." : "Watch the video first: everything you watch is saved."}</p>
        ) : videoDone || preview ? (
          <CourseQuiz last={last} onResult={onResult} passMark={COURSE.passMark} preview={preview} questions={course.questions} />
        ) : (
          <p className="flex items-center gap-2 p-4 text-sm font-semibold text-slate-700 sm:p-5">
            <Lock aria-hidden className="h-4 w-4 shrink-0" /> It opens when all {COURSE.parts.length} parts are watched.
          </p>
        )}
      </PortalSection>
    </div>
  );

  return (
    <>
      {preview ? (
        <p className="border-l-2 border-orange-600 bg-white px-4 py-3 text-sm font-semibold text-slate-800">This is what a new joiner sees. Every part is open for you, and nothing you do here is saved.</p>
      ) : null}

      {passed ? (
        <div className="scroll-mt-24" ref={justPassed ? bringIntoView : undefined}>
          <PortalSection description={`You passed the assessment with ${passed.right} of ${passed.asked} (${passed.percent}%). It is on your record.`} eyebrow="Passed" title="Your certificate">
            <div className="p-4 sm:p-5">
              {certificateHref ? (
                <a className={phxButtonAccentClassName} href={certificateHref} rel="noreferrer" target="_blank">
                  Open the certificate
                </a>
              ) : (
                <p className="text-sm font-semibold text-slate-700">The certificate is being made. It will be here tomorrow morning.</p>
              )}
            </div>
          </PortalSection>
        </div>
      ) : null}

      {quizFirst ? assessment : null}

      <PortalSection
        actions={<Badge tone={videoDone ? "ok" : "neutral"}>{`${percent}% watched`}</Badge>}
        description={passed ? "You finished this training. You can watch it again whenever you like." : whatToDo}
        eyebrow={COURSE.by}
        title={COURSE.title}
      >
        <div className="grid gap-5 p-4 sm:p-5 xl:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="grid min-w-0 content-start gap-3">
            <h3 className="text-base font-black text-slate-950">{`Part ${part.no} of ${parts.length}: ${part.title}`}</h3>
            <CoursePlayer key={part.no} onSaved={onSaved} part={part} preview={preview} />
            {part.completedAt && !passed && !quizFirst ? (
              <div className="flex flex-wrap items-center gap-3 border-l-2 border-emerald-600 bg-white px-3 py-2" role="status">
                <span className="text-sm font-semibold text-slate-800">{videoDone ? "You watched the whole video. The assessment is open." : `Part ${part.no} is finished.`}</span>
                {videoDone ? (
                  <button className={phxButtonAccentClassName} onClick={() => quizRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })} type="button">
                    Start the assessment
                  </button>
                ) : next ? (
                  <button className={phxButtonAccentClassName} onClick={() => setCurrent(next.no)} type="button">
                    {`Go on to part ${next.no}`}
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>

          <ol className="grid content-start gap-2">
            {parts.map((one) => {
              const open = isOpen(one);
              return (
                <li key={one.no}>
                  <button
                    aria-current={one.no === current ? "step" : undefined}
                    className={cn(
                      "flex w-full items-start gap-3 border px-3 py-3 text-left transition disabled:cursor-not-allowed",
                      one.no === current ? "border-orange-500 bg-orange-50" : open ? "border-slate-200 bg-white hover:border-slate-400" : "border-slate-200 bg-slate-50",
                    )}
                    disabled={!open}
                    onClick={() => setCurrent(one.no)}
                    type="button"
                  >
                    <span className={cn("mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center text-xs font-black", one.completedAt ? "bg-emerald-600 text-white" : "border border-slate-300 bg-white text-slate-700")}>
                      {one.completedAt ? <Check aria-label="Finished" className="h-4 w-4" /> : open ? one.no : <Lock aria-label="Not open yet" className="h-3.5 w-3.5" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-bold text-slate-950">{one.title}</span>
                      <span className="mt-0.5 block text-xs leading-5 text-slate-600">{one.about}</span>
                      <span className="mt-1.5 block text-xs font-bold text-slate-700">{open ? `${lengthLabel(one.seconds)}, ${one.percent}% watched` : `${lengthLabel(one.seconds)}, opens after part ${one.no - 1}`}</span>
                    </span>
                    {open && one.no !== current ? <ChevronRight aria-hidden className="mt-1 h-4 w-4 shrink-0 text-slate-400" /> : null}
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      </PortalSection>

      {quizFirst ? null : assessment}
    </>
  );
}
