"use client";

import { useState, type FormEvent } from "react";

import { CheckTile, FormActions, FormError } from "@/components/ui/form-kit";
import { phxButtonAccentClassName } from "@/components/ui/form-tokens";
import { LoadingSpinner } from "@/components/ui/loading-state";
import type { MyAttempt, MyCourse, QuizResult } from "@/lib/training-courses/service";

type Question = NonNullable<MyCourse["questions"]>[number];

/** The assessment, true or false. It is marked on the server: the right answers never reach this page. */
export function CourseQuiz({ last, onResult, passMark, preview, questions }: { last: MyAttempt | null; onResult: (result: QuizResult) => void; passMark: number; preview: boolean; questions: readonly Question[] }) {
  const [answers, setAnswers] = useState<Record<string, boolean>>({});
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const answered = questions.filter((question) => question.id in answers).length;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (preview || sending) return;
    setSending(true);
    setError(null);
    try {
      const response = await fetch("/api/training/quiz", { body: JSON.stringify({ answers }), headers: { "Content-Type": "application/json" }, method: "POST" });
      const body = (await response.json().catch(() => null)) as (QuizResult & { message?: string }) | null;
      if (!response.ok || !body?.attempt) throw new Error(body?.message ?? "");
      setAnswers({});
      onResult(body);
    } catch (problem) {
      const message = problem instanceof Error && !(problem instanceof TypeError) ? problem.message : "";
      setError(message || "The assessment could not be sent. Check the internet and press Send again.");
    } finally {
      setSending(false);
    }
  }

  return (
    <form className="grid gap-5 p-4 sm:p-5" onSubmit={(event) => void submit(event)}>
      {last && !last.passed ? (
        <p className="border-l-2 border-orange-600 bg-white px-3 py-2 text-sm font-semibold text-slate-800" role="status">
          {`You scored ${last.right} of ${last.asked} (${last.percent}%). The pass mark is ${passMark}%, so take it again.`}
        </p>
      ) : null}
      {questions.map((question, index) => (
        <fieldset className="grid gap-2" key={question.id}>
          <legend className="mb-2 text-base font-semibold leading-relaxed text-slate-950">{`${index + 1}. ${question.text}`}</legend>
          <div className="grid max-w-md grid-cols-2 gap-2">
            {[true, false].map((value) => (
              <CheckTile checked={answers[question.id] === value} key={String(value)} name={`question-${question.id}`} onChange={() => setAnswers((before) => ({ ...before, [question.id]: value }))} type="radio">
                <span className="text-sm font-semibold text-slate-900">{value ? "True" : "False"}</span>
              </CheckTile>
            ))}
          </div>
        </fieldset>
      ))}
      <FormError>{error}</FormError>
      {preview ? null : (
        <FormActions
          right={(
            <button className={phxButtonAccentClassName} disabled={sending || answered < questions.length} type="submit">
              {sending ? <LoadingSpinner className="text-white" /> : null}
              {sending ? "Sending…" : answered < questions.length ? `${answered} of ${questions.length} answered` : "Send the assessment"}
            </button>
          )}
        />
      )}
    </form>
  );
}
