"use client";

import * as React from "react";
import { AlertCircle, ArrowDown, ArrowUp, CheckCircle2, Loader2, Plus, RotateCcw, Trash2 } from "lucide-react";

import { AdminCallout } from "@/components/admin/admin-design-system";
import { SatoslimPanel } from "@/components/admin/satoslim/satoslim-panel";
import { CheckTile, FormField } from "@/components/ui/form-kit";
import {
  phxButtonAddBlockClassName,
  phxButtonGhostClassName,
  phxButtonPrimaryClassName,
  phxFieldClassName,
  phxSelectClassName,
  phxTextareaClassName,
} from "@/components/ui/form-tokens";
import {
  questionViolations,
  SATOSLIM_LIST_ROW_MAX,
  SATOSLIM_LIST_ROWS_MAX,
  type SatoslimQuestion,
  type SatoslimQuestionOption,
} from "@/lib/satoslim-orders/whatsapp/rules";

import { errorText, satoslimWhatsAppCall } from "./satoslim-whatsapp-api";

type Draft = { key: string; prompt: string; promptEn: string; kind: "list" | "free_text"; options: SatoslimQuestionOption[]; isActive: boolean };

const NEW_KEY = "";

function draftOf(question: SatoslimQuestion): Draft {
  return {
    isActive: question.isActive,
    key: question.key,
    kind: question.kind,
    options: question.options.map((option) => ({ id: option.id, title: option.title, titleEn: option.titleEn ?? "" })),
    prompt: question.prompt,
    promptEn: question.promptEn,
  };
}

function sameDraft(a: Draft, b: Draft): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function nextOptionId(options: SatoslimQuestionOption[]): string {
  let n = options.length + 1;
  while (options.some((option) => option.id === `option_${n}`)) n += 1;
  return `option_${n}`;
}

/** The questions asked after a buyer confirms: reword, reorder, add, switch off, reset. */
export function SatoslimWhatsAppQuestionsEditor({ initialQuestions }: { initialQuestions: SatoslimQuestion[] }) {
  const [questions, setQuestions] = React.useState(initialQuestions);
  const [drafts, setDrafts] = React.useState<Record<string, Draft>>(() => Object.fromEntries(initialQuestions.map((question) => [question.key, draftOf(question)])));
  const [adding, setAdding] = React.useState<Draft | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  function adopt(next: SatoslimQuestion[]) {
    setQuestions(next);
    setDrafts(Object.fromEntries(next.map((question) => [question.key, draftOf(question)])));
  }

  async function run(key: string, action: () => Promise<{ questions: SatoslimQuestion[] }>, success: string) {
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      adopt((await action()).questions);
      setNotice(success);
      return true;
    } catch (caught) {
      setError(errorText(caught));
      return false;
    } finally {
      setBusy(null);
    }
  }

  function save(draft: Draft) {
    return run(draft.key || NEW_KEY, () => satoslimWhatsAppCall("questions", { body: { ...draft, key: draft.key || undefined } }), "Saved. The next buyer is asked it this way.");
  }

  function move(index: number, by: -1 | 1) {
    const keys = questions.map((question) => question.key);
    const target = index + by;
    if (target < 0 || target >= keys.length) return;
    [keys[index], keys[target]] = [keys[target]!, keys[index]!];
    void run("reorder", () => satoslimWhatsAppCall("questions", { body: { action: "reorder", keys } }), "The new order is saved.");
  }

  function renderEditor(draft: Draft, setDraft: (next: Draft) => void, footer: React.ReactNode) {
    const problems = questionViolations({ ...draft, key: draft.key || "new_question" });
    const id = draft.key || "new";
    return (
      <div className="space-y-3">
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <FormField htmlFor={`satoslim-q-${id}`} label="Arabic — what an Arabic buyer reads">
            <textarea className={phxTextareaClassName} dir="rtl" id={`satoslim-q-${id}`} onChange={(event) => setDraft({ ...draft, prompt: event.target.value })} rows={3} value={draft.prompt} />
          </FormField>
          <FormField hint="Empty means a buyer who chose English reads the Arabic." htmlFor={`satoslim-q-en-${id}`} label="English — what an English buyer reads">
            <textarea className={phxTextareaClassName} dir="ltr" id={`satoslim-q-en-${id}`} onChange={(event) => setDraft({ ...draft, promptEn: event.target.value })} rows={3} value={draft.promptEn} />
          </FormField>
        </div>
        <FormField htmlFor={`satoslim-q-kind-${id}`} label="How the buyer answers">
          <select
            className={phxSelectClassName}
            id={`satoslim-q-kind-${id}`}
            onChange={(event) => {
              const kind = event.target.value === "list" ? "list" : "free_text";
              setDraft({ ...draft, kind, options: kind === "list" && draft.options.length === 0 ? [{ id: "option_1", title: "", titleEn: "" }, { id: "option_2", title: "", titleEn: "" }] : draft.options });
            }}
            value={draft.kind}
          >
            <option value="list">Picks one of the answers below</option>
            <option value="free_text">Types the answer</option>
          </select>
        </FormField>
        {draft.kind === "list" ? (
          <div className="space-y-2">
            {draft.options.map((option, optionIndex) => (
              <div className="flex items-center gap-2" key={option.id}>
                <div className="grid min-w-0 flex-1 grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    aria-label={`Answer ${optionIndex + 1} in Arabic`}
                    className={phxFieldClassName}
                    dir="rtl"
                    onChange={(event) => setDraft({ ...draft, options: draft.options.map((candidate) => (candidate.id === option.id ? { ...candidate, title: event.target.value } : candidate)) })}
                    placeholder="عربي"
                    value={option.title}
                  />
                  <input
                    aria-label={`Answer ${optionIndex + 1} in English`}
                    className={phxFieldClassName}
                    dir="ltr"
                    onChange={(event) => setDraft({ ...draft, options: draft.options.map((candidate) => (candidate.id === option.id ? { ...candidate, titleEn: event.target.value } : candidate)) })}
                    placeholder="English"
                    value={option.titleEn ?? ""}
                  />
                </div>
                <button
                  aria-label={`Remove answer ${optionIndex + 1}`}
                  className={phxButtonGhostClassName}
                  disabled={draft.options.length <= 2}
                  onClick={() => setDraft({ ...draft, options: draft.options.filter((candidate) => candidate.id !== option.id) })}
                  type="button"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
            {draft.options.length < SATOSLIM_LIST_ROWS_MAX ? (
              <button className={phxButtonAddBlockClassName} onClick={() => setDraft({ ...draft, options: [...draft.options, { id: nextOptionId(draft.options), title: "", titleEn: "" }] })} type="button">
                <Plus className="h-3.5 w-3.5" />
                Add an answer
              </button>
            ) : null}
            <p className="text-xs text-slate-500">
              Up to three answers of 20 characters show as buttons; more show as a list. Each answer at most {SATOSLIM_LIST_ROW_MAX} characters.
            </p>
          </div>
        ) : null}
        <CheckTile checked={draft.isActive} onChange={(next) => setDraft({ ...draft, isActive: next })}>
          <span className="text-sm text-slate-800">{draft.isActive ? "Asked" : "Switched off — not asked"}</span>
        </CheckTile>
        {problems.length > 0 ? (
          <ul className="space-y-1">
            {problems.map((problem) => (
              <li className="break-words text-sm text-rose-700" key={problem}>
                {problem}
              </li>
            ))}
          </ul>
        ) : null}
        <div className="flex flex-wrap items-center gap-2">{footer}</div>
      </div>
    );
  }

  return (
    <SatoslimPanel
      title="The questions after Confirm"
      description="Asked one at a time, in this order, once the buyer presses Confirm and picks a language; each answer is saved the moment it arrives. When the last one is answered the closing message goes. A buyer who presses Change or Cancel is not asked these."
      action={
        adding ? null : (
          <button className={phxButtonGhostClassName} onClick={() => setAdding({ isActive: true, key: NEW_KEY, kind: "free_text", options: [], prompt: "", promptEn: "" })} type="button">
            <Plus className="h-3.5 w-3.5" />
            Add a question
          </button>
        )
      }
    >
      <div className="space-y-4 p-4 sm:p-5">
        {error ? (
          <AdminCallout tone="danger">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="break-words">{error}</span>
          </AdminCallout>
        ) : null}
        {notice ? (
          <AdminCallout tone="success">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="break-words">{notice}</span>
          </AdminCallout>
        ) : null}

        {questions.map((question, index) => {
          const draft = drafts[question.key] ?? draftOf(question);
          const dirty = !sameDraft(draft, draftOf(question));
          const problems = questionViolations(draft);
          const working = busy === question.key;
          return (
            <section className="border border-slate-200 p-4" key={question.key}>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-bold text-slate-900">
                  Question {index + 1}
                  <span className="ml-2 text-xs font-semibold text-slate-500">{question.isDefault ? (question.isCustomised ? "Default, your wording" : "Default") : "Added by you"}</span>
                </p>
                <div className="flex gap-1">
                  <button aria-label="Move up" className={phxButtonGhostClassName} disabled={busy !== null || index === 0} onClick={() => move(index, -1)} type="button">
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button aria-label="Move down" className={phxButtonGhostClassName} disabled={busy !== null || index === questions.length - 1} onClick={() => move(index, 1)} type="button">
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              {renderEditor(
                draft,
                (next) => setDrafts((prev) => ({ ...prev, [question.key]: next })),
                <>
                  <button className={phxButtonPrimaryClassName} disabled={busy !== null || !dirty || problems.length > 0} onClick={() => void save(draft)} type="button">
                    {working ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                    Save this question
                  </button>
                  {question.isCustomised ? (
                    <button
                      className={phxButtonGhostClassName}
                      disabled={busy !== null}
                      onClick={() => {
                        if (!question.isDefault && !window.confirm("Remove this question? Buyers stop being asked it; answers already given stay on their chats.")) return;
                        void run(question.key, () => satoslimWhatsAppCall("questions?key=" + encodeURIComponent(question.key), { method: "DELETE" }), question.isDefault ? "Back to the default wording." : "The question is removed.");
                      }}
                      type="button"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      {question.isDefault ? "Reset to default" : "Remove"}
                    </button>
                  ) : null}
                  {dirty ? <span className="text-xs text-amber-700">Not saved yet</span> : null}
                </>,
              )}
            </section>
          );
        })}

        {adding ? (
          <section className="border border-orange-300 p-4">
            <p className="mb-3 text-sm font-bold text-slate-900">New question (asked last)</p>
            {renderEditor(adding, setAdding, (
              <>
                <button
                  className={phxButtonPrimaryClassName}
                  disabled={busy !== null || questionViolations({ ...adding, key: "new_question" }).length > 0}
                  onClick={() => void save(adding).then((ok) => ok && setAdding(null))}
                  type="button"
                >
                  {busy === NEW_KEY ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                  Add this question
                </button>
                <button className={phxButtonGhostClassName} disabled={busy !== null} onClick={() => setAdding(null)} type="button">
                  Cancel
                </button>
              </>
            ))}
          </section>
        ) : null}
      </div>
    </SatoslimPanel>
  );
}
