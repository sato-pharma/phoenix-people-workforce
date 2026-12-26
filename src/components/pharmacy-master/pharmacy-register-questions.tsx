"use client";

import { useState, useTransition } from "react";

import { adminPanelDepthClassName } from "@/components/admin/admin-design-tokens";
import { PharmacyRegisterEvidence, PharmacyRegisterMark } from "@/components/pharmacy-master/pharmacy-register-evidence";
import { FormError } from "@/components/ui/form-kit";
import { phxButtonApproveClassName, phxButtonDangerClassName } from "@/components/ui/form-tokens";
import { replyMessage } from "@/lib/http/reply-words";
import { companyName, type RegisterQuestionCard, type RegisterSide } from "@/lib/pharmacy-register/register-view";
import { cn } from "@/lib/utils";
import { BreakableCode } from "@/components/ui/breakable-code";

type Said = { same: boolean; satoCode: string | null };

/** The pairs Phoenix is not certain of. The Super Admin answers; anyone else who opens the page only reads them. */
export function PharmacyRegisterQuestions({ questions, canAnswer }: { questions: RegisterQuestionCard[]; canAnswer: boolean }) {
  if (questions.length === 0) {
    return <p className="border border-dashed border-slate-300 bg-white p-8 text-center text-sm font-semibold text-slate-500">No pair is waiting here.</p>;
  }
  return (
    <ul className="space-y-3">
      {questions.map((question) => (
        <li key={question.id}>
          <Question canAnswer={canAnswer} question={question} />
        </li>
      ))}
    </ul>
  );
}

function Question({ question, canAnswer }: { question: RegisterQuestionCard; canAnswer: boolean }) {
  const [said, setSaid] = useState<Said | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const answer = (same: boolean) => {
    setError(null);
    startTransition(async () => {
      const response = await fetch("/api/pharmacy-register/answer", {
        body: JSON.stringify({ questionId: question.id, same }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      }).catch(() => null);
      const payload = (await response?.json().catch(() => null)) as { error?: string; satoCode?: string } | null;
      if (!response?.ok) {
        setError(replyMessage(payload, "The answer could not be saved. Try again."));
        return;
      }
      // The card stays with what was saved on it, so he sees his answer land before he moves on.
      setSaid({ same, satoCode: payload?.satoCode ?? null });
    });
  };
  const bothRegistered = question.left.satoCode && question.right.satoCode;

  return (
    <article className={cn("border border-slate-200 bg-white", adminPanelDepthClassName)}>
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 border-b border-slate-200 bg-slate-50 px-3 py-2">
        <p className="min-w-0 break-words text-xs font-bold text-slate-700">{[question.brick, question.area, question.region].filter(Boolean).join(" · ")}</p>
        <PharmacyRegisterMark question={question} />
      </header>
      <div className="grid grid-cols-1 divide-y divide-slate-200 md:grid-cols-2 md:divide-x md:divide-y-0">
        <Side side={question.left} homeBrick={question.brick} />
        <Side side={question.right} homeBrick={question.brick} />
      </div>
      <PharmacyRegisterEvidence question={question} />
      <footer className="space-y-2 border-t border-slate-200 px-3 py-2.5">
        {said ? (
          <p className="text-sm font-black text-emerald-700" role="status">
            {said.same ? `Saved as one pharmacy${said.satoCode ? `, ${said.satoCode}` : ""}.` : "Saved as two pharmacies. This pair will not be asked again."}
          </p>
        ) : canAnswer ? (
          <>
            {bothRegistered ? <p className="text-xs font-semibold text-slate-500">Both already have a Sato code. If you press One pharmacy, the older code is kept and the other one still finds it.</p> : null}
            <div className="flex flex-wrap gap-2">
              <button className={phxButtonApproveClassName} disabled={pending} type="button" onClick={() => answer(true)}>
                One pharmacy
              </button>
              <button className={phxButtonDangerClassName} disabled={pending} type="button" onClick={() => answer(false)}>
                Two pharmacies
              </button>
            </div>
          </>
        ) : null}
        <FormError>{error}</FormError>
      </footer>
    </article>
  );
}

function Side({ side, homeBrick }: { side: RegisterSide; homeBrick: string }) {
  return (
    <div className="min-w-0 space-y-0.5 px-3 py-2.5 text-xs text-slate-600">
      <p className="font-bold">
        {companyName(side.company)} <span className="[overflow-wrap:anywhere] font-mono font-black text-slate-900"><BreakableCode value={side.customerCode} /></span>
      </p>
      <p className="break-words text-left text-sm font-black text-slate-900" dir="auto">
        {side.name}
      </p>
      <p className="break-words text-left" dir="auto">
        {side.address ?? "No address on its sheet"}
      </p>
      {side.brick !== homeBrick ? <p className="font-bold text-amber-700">Filed under {side.brick}</p> : null}
      {side.satoCode ? <p className="font-semibold">Already {side.satoCode}{side.others.length > 0 ? `, with ${side.others.join(", ")}` : ""}</p> : null}
    </div>
  );
}
