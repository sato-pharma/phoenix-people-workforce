"use client";

// Phoenix Support — the Saved answers tab: replies the Super Admin sent on a ticket and chose to keep, so
// the bot can give the same answer the next time somebody asks the same thing (plan: "an approved answer
// goes into the guide").
//
// An answer is saved from the ticket it was sent on ("Save my last reply for next time"); here it is read,
// reworded, switched off and on, or deleted. The bot sends it word for word, saying the HR Manager answered
// this before — it never writes one of its own. The question line is what the bot matches a new message
// against, so it is worth a plain, complete sentence.

import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

import { getJson, postJson } from "@/components/recruitment/recruitment-fetch";
import { Action } from "@/components/recruitment/workstation/workstation-look";
import { phxFieldClassName, phxLabelClassName, phxTextareaClassName } from "@/components/ui/form-tokens";
import { readFailureMessage, saveFailureMessage } from "@/lib/http/connection-words";
import type { SupportAnswerView } from "@/lib/support-bot/owner-admin";
import { SUPPORT_ADMIN_API, SUPPORT_OWNER_REPLY_MAX } from "@/lib/support-bot/rules";
import { cn } from "@/lib/utils";

import { SupportEmpty, SupportNotice, SupportPanel } from "./support-bot-parts";

function answersFrom(data: Record<string, unknown>): SupportAnswerView[] | null {
  return Array.isArray(data.answers) ? (data.answers as SupportAnswerView[]) : null;
}

export function SupportBotAnswers() {
  const [answers, setAnswers] = useState<SupportAnswerView[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const next = answersFrom(await getJson(`${SUPPORT_ADMIN_API}/answers`));
      if (next) setAnswers(next);
      setProblem(next ? null : "The saved answers could not be read just now.");
    } catch (caught) {
      setProblem(readFailureMessage(caught, "The saved answers could not be read just now."));
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set only after the awaited read
    void load();
  }, [load]);

  if (!answers) {
    return problem ? (
      <SupportNotice tone="warn">{problem}</SupportNotice>
    ) : (
      <p className="flex items-center gap-2 text-[12px] text-phx-ink-soft">
        <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" />
        Reading the saved answers
      </p>
    );
  }

  const live = answers.filter((answer) => answer.isActive).length;

  return (
    <div className="flex flex-col gap-4">
      <SupportNotice>
        When you answer a ticket and the answer would help the next person too, press &ldquo;Save my last reply for next time&rdquo; on that ticket. The bot then gives that answer, word for word,
        when somebody asks the same thing, and offers to pass the chat to you if it did not help.
      </SupportNotice>
      {problem ? <SupportNotice tone="warn">{problem}</SupportNotice> : null}
      <SupportPanel aside={<span className="text-[11px] font-bold tabular-nums text-phx-ink-soft">{live} in use</span>} title="Saved answers">
        {answers.length === 0 ? (
          <SupportEmpty body="Nothing is saved yet. The first one comes from a ticket you answered." compact title="No saved answers" />
        ) : (
          <ul className="flex flex-col">
            {answers.map((answer) => (
              <li className="border-b border-phx-line py-3 first:pt-0 last:border-b-0 last:pb-0" key={answer.id}>
                <AnswerRow answer={answer} onChanged={setAnswers} />
              </li>
            ))}
          </ul>
        )}
      </SupportPanel>
    </div>
  );
}

function AnswerRow({ answer, onChanged }: { answer: SupportAnswerView; onChanged: (answers: SupportAnswerView[]) => void }) {
  const [editing, setEditing] = useState(false);
  const [question, setQuestion] = useState(answer.question);
  const [answerText, setAnswerText] = useState(answer.answerText);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const direction = answer.language === "ar" ? "rtl" : "ltr";

  async function send(body: Record<string, unknown>, fallback: string) {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const next = answersFrom(await postJson(`${SUPPORT_ADMIN_API}/answers`, { id: answer.id, ...body }));
      if (next) onChanged(next);
      setEditing(false);
      setConfirming(false);
    } catch (caught) {
      setProblem(saveFailureMessage(caught, fallback));
    } finally {
      setBusy(false);
    }
  }

  const tooLong = answerText.trim().length > SUPPORT_OWNER_REPLY_MAX;
  const unchanged = question.trim() === answer.question && answerText.trim() === answer.answerText;

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className={cn("text-[11px] font-black uppercase tracking-[0.1em]", answer.isActive ? "text-phx-ok" : "text-phx-ink-faint")}>{answer.isActive ? "In use" : "Switched off"}</span>
        <span className="text-[11px] tabular-nums text-phx-ink-soft">
          {answer.language === "ar" ? "Arabic" : "English"} · sent {answer.timesSent} {answer.timesSent === 1 ? "time" : "times"}
          {answer.updatedAtText ? ` · saved ${answer.updatedAtText}` : ""}
        </span>
      </div>
      {editing ? (
        <>
          <label className="flex flex-col">
            <span className={phxLabelClassName}>The question this answers — one plain sentence</span>
            <input className={phxFieldClassName} dir="auto" disabled={busy} onChange={(event) => setQuestion(event.target.value)} value={question} />
          </label>
          <label className="flex flex-col">
            <span className={phxLabelClassName}>The answer — sent word for word</span>
            <textarea className={phxTextareaClassName} dir={direction} disabled={busy} onChange={(event) => setAnswerText(event.target.value)} rows={Math.min(14, Math.max(3, answerText.split("\n").length + 1))} value={answerText} />
          </label>
          {tooLong ? (
            <SupportNotice tone="warn">
              This answer is {answerText.trim().length} characters; one message holds {SUPPORT_OWNER_REPLY_MAX}.
            </SupportNotice>
          ) : null}
        </>
      ) : (
        <>
          <p className="break-words text-[13px] font-bold leading-snug text-phx-ink" dir="auto">
            {answer.question}
          </p>
          <p className="whitespace-pre-wrap break-words border-l-[3px] border-phx-line pl-2 text-[13px] leading-relaxed text-phx-ink-2" dir={direction}>
            {answer.answerText}
          </p>
        </>
      )}
      {problem ? <SupportNotice tone="warn">{problem}</SupportNotice> : null}
      {confirming ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[12px] font-bold text-phx-ink">Delete this answer for good?</span>
          <Action disabled={busy} onClick={() => void send({ action: "delete" }, "The answer was not deleted.")} tone="primary">
            {busy ? <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" /> : null}
            Yes, delete it
          </Action>
          <Action disabled={busy} onClick={() => setConfirming(false)} tone="ghost">
            Keep it
          </Action>
        </div>
      ) : editing ? (
        <div className="flex flex-wrap items-center gap-2">
          <Action disabled={busy || unchanged || tooLong || !answerText.trim() || question.trim().length < 3} onClick={() => void send({ action: "save", answerText, question }, "The answer was not saved.")} tone="primary">
            {busy ? <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" /> : null}
            Save
          </Action>
          <Action disabled={busy} onClick={() => setEditing(false)} tone="ghost">
            Cancel
          </Action>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Action
            disabled={busy}
            onClick={() => {
              setQuestion(answer.question);
              setAnswerText(answer.answerText);
              setProblem(null);
              setEditing(true);
            }}
            tone="ghost"
          >
            Change
          </Action>
          <Action disabled={busy} onClick={() => void send({ action: "save", isActive: !answer.isActive }, "The answer was not changed.")} tone="quiet">
            {busy ? <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" /> : null}
            {answer.isActive ? "Switch it off" : "Switch it on"}
          </Action>
          <Action disabled={busy} onClick={() => setConfirming(true)} tone="ghost">
            Delete
          </Action>
        </div>
      )}
    </div>
  );
}
