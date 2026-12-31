"use client";

import { useState } from "react";

import { SatoslimPanel } from "@/components/admin/satoslim/satoslim-panel";
import { phxButtonGhostClassName, phxFieldMessageClassName } from "@/components/ui/form-tokens";
import { COMMENT_PHARMACY_ANSWER, COMMENT_READY_ANSWERS, type CommentReadyAnswer } from "@/lib/satoslim-orders/comments/ready-answers";

const ANSWERS: readonly CommentReadyAnswer[] = [...COMMENT_READY_ANSWERS, COMMENT_PHARMACY_ANSWER];

/**
 * The approved answers to the health questions and the pharmacy one, each with a Copy button. It sends nothing: the
 * person pastes the words on Facebook or Instagram. A browser that refuses the clipboard says so, and one press on the words selects them all.
 */
export function SatoslimCommentReadyAnswers() {
  const [last, setLast] = useState<{ key: string; copied: boolean } | null>(null);

  async function copy(answer: CommentReadyAnswer) {
    try {
      await navigator.clipboard.writeText(answer.text);
      setLast({ copied: true, key: answer.key });
    } catch {
      setLast({ copied: false, key: answer.key });
    }
  }

  return (
    <SatoslimPanel
      title="Ready answers"
      description="Copy the one that fits, send it on Facebook or Instagram, then press Answered on the comment. Send the words as they are. Phoenix never sends a health answer under a comment itself; the pharmacy one it also sends, when a comment asks only about pharmacies."
    >
      <div className="@container">
        <ul className="divide-y divide-slate-200">
          {ANSWERS.map((answer) => (
            <li className="grid grid-cols-1 gap-2 px-4 py-3 text-sm sm:px-5 @2xl:grid-cols-[11rem_minmax(0,1fr)_8rem] @2xl:gap-4" key={answer.key}>
              <p className="font-semibold text-slate-900">{answer.label}</p>
              <p className="min-w-0 select-all whitespace-pre-line break-words leading-relaxed text-slate-900" dir="rtl" lang="ar">
                {answer.text}
              </p>
              <div>
                <button aria-label={`Copy the answer about: ${answer.label}`} className={phxButtonGhostClassName} onClick={() => copy(answer)} type="button">
                  <span aria-live="polite">{last?.key === answer.key && last.copied ? "Copied" : "Copy"}</span>
                </button>
                {last?.key === answer.key && !last.copied ? (
                  <span className={phxFieldMessageClassName} role="alert">
                    This browser did not copy it. Press the words to select them, then copy.
                  </span>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      </div>
    </SatoslimPanel>
  );
}
