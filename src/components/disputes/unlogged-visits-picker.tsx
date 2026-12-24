"use client";

import { useEffect, useMemo, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";

import {
  phxButtonGhostClassName,
  phxCheckInputClassName,
  phxCheckTileClassName,
  phxFieldClassName,
  phxHintClassName,
  phxLabelClassName,
  phxRequiredMarkClassName,
  phxTextareaClassName,
} from "@/components/ui/form-tokens";
import { readFailureMessage } from "@/lib/http/connection-words";
import {
  UNLOGGED_COMMENT_MAX_CHARS,
  UNLOGGED_MAX_VISITS,
  UNLOGGED_OFFLINE_ANSWERS,
  UNLOGGED_OFFLINE_QUESTION,
  UNLOGGED_WHY_ANSWERS,
  unloggedCommentRequired,
  type UnloggedVisitDraft,
  type UnloggedVisitOption,
  type UnloggedVisitOptions,
} from "@/lib/private-calendar/unlogged-visit-rules";
import { cn } from "@/lib/utils";

// "VISITS I DID NOT LOG ON PHOENIX" — THE PICKER (owner, 5 Dec 2026: "with every doctor the rep writes in the
// calendar dispute, he must clarify why didn't he do this visit or submit it on Phoenix ... make him choose
// ready-made answers, and this is a must. Okay, and optional to write a comment"). Every visit is picked from the
// person's OWN Phoenix CRM list for that day, never typed; each one picked asks why it was not logged (four answers,
// one required), and on "No network" why the visit was not kept without network (four more). "Something else", on
// either question, needs the comment; otherwise the comment is optional. The server checks every pick again.

const CHIP = "border px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wide";

/** The list for one day, as the picker reads it. */
export type UnloggedVisitLoad =
  | { state: "idle" }
  | { state: "loading" }
  | { state: "ready"; data: UnloggedVisitOptions }
  | { state: "error"; message: string };

type Loaded = { key: string; load: UnloggedVisitLoad };

/** Reads the person's own list for `date` while `enabled`; a new day or a retry reads it again. */
export function useUnloggedVisitOptions(date: string, enabled: boolean): { load: UnloggedVisitLoad; retry: () => void } {
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const key = `${date}#${attempt}`;

  useEffect(() => {
    if (!enabled || !date) return;
    let live = true;
    fetch(`/api/private-calendar/unlogged-visits?date=${encodeURIComponent(date)}`)
      .then(async (response) => {
        const payload = await response.json().catch(() => null);
        if (!response.ok || !payload?.success) throw new Error(payload?.message || "Unable to read your list for that day.");
        if (live) setLoaded({ key, load: { data: payload.data as UnloggedVisitOptions, state: "ready" } });
      })
      .catch((error: unknown) => {
        if (live) setLoaded({ key, load: { message: readFailureMessage(error, "Unable to read your list for that day."), state: "error" } });
      });
    return () => {
      live = false;
    };
  }, [date, enabled, key]);

  const load: UnloggedVisitLoad = !enabled ? { state: "idle" } : loaded && loaded.key === key ? loaded.load : { state: "loading" };
  return { load, retry: () => setAttempt((current) => current + 1) };
}

/** The picked customers' names, for the one-sentence check under the Send button. */
export function unloggedOptionName(load: UnloggedVisitLoad, key: string): string {
  if (load.state !== "ready" || !load.data.available) return "this customer";
  return load.data.options.find((option) => option.key === key)?.name ?? "this customer";
}

function kindOf(option: UnloggedVisitOption): string | null {
  return option.speciality?.trim() || (option.isPharmacy ? "Pharmacy" : null);
}

function fold(text: string): string {
  return text.toLocaleLowerCase().replace(/\s+/g, " ").trim();
}

function VisitQuestions({
  draft,
  name,
  onChange,
  optionName,
}: {
  draft: UnloggedVisitDraft;
  name: string;
  onChange: (next: UnloggedVisitDraft) => void;
  optionName: string;
}) {
  const commentRequired = unloggedCommentRequired(draft.whyCode, draft.whyCode === "no_network" ? draft.offlineCode : null);
  const commentId = `${name}-comment`;
  return (
    <div className="space-y-4 border-t border-orange-200 bg-white px-3 py-3">
      <fieldset>
        <legend className={phxLabelClassName}>
          Why was the visit to {optionName} not logged on Phoenix?<span aria-hidden className={phxRequiredMarkClassName}>*</span>
        </legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {UNLOGGED_WHY_ANSWERS.map((answer) => {
            const checked = draft.whyCode === answer.code;
            return (
              <label className={cn(phxCheckTileClassName(checked), "items-start")} key={answer.code}>
                <input
                  checked={checked}
                  className={cn(phxCheckInputClassName, "mt-0.5")}
                  name={`${name}-why`}
                  onChange={() => onChange({ ...draft, offlineCode: answer.code === "no_network" ? draft.offlineCode : "", whyCode: answer.code })}
                  type="radio"
                />
                <span className="min-w-0 break-words">{answer.label}</span>
              </label>
            );
          })}
        </div>
      </fieldset>

      {draft.whyCode === "no_network" ? (
        <fieldset>
          <legend className={phxLabelClassName}>
            {UNLOGGED_OFFLINE_QUESTION}
            <span aria-hidden className={phxRequiredMarkClassName}>*</span>
          </legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {UNLOGGED_OFFLINE_ANSWERS.map((answer) => {
              const checked = draft.offlineCode === answer.code;
              return (
                <label className={cn(phxCheckTileClassName(checked), "items-start")} key={answer.code}>
                  <input
                    checked={checked}
                    className={cn(phxCheckInputClassName, "mt-0.5")}
                    name={`${name}-offline`}
                    onChange={() => onChange({ ...draft, offlineCode: answer.code })}
                    type="radio"
                  />
                  <span className="min-w-0 break-words">{answer.label}</span>
                </label>
              );
            })}
          </div>
        </fieldset>
      ) : null}

      {draft.whyCode ? (
        <div>
          <label className={phxLabelClassName} htmlFor={commentId}>
            {commentRequired ? (
              <>
                What happened<span aria-hidden className={phxRequiredMarkClassName}>*</span>
              </>
            ) : (
              <>
                Comment <span className="font-semibold normal-case tracking-normal text-slate-500">(optional)</span>
              </>
            )}
          </label>
          <textarea
            className={phxTextareaClassName}
            id={commentId}
            maxLength={UNLOGGED_COMMENT_MAX_CHARS}
            onChange={(event) => onChange({ ...draft, comment: event.target.value })}
            placeholder={commentRequired ? "Say what it was" : "Anything the Super Admin should know about this visit"}
            rows={2}
            value={draft.comment}
          />
        </div>
      ) : null}
    </div>
  );
}

export function UnloggedVisitsPicker({
  load,
  name,
  onChange,
  onRetry,
  value,
}: {
  load: UnloggedVisitLoad;
  /** Unique per form, so each visit keeps its own radio groups. */
  name: string;
  onChange: (next: UnloggedVisitDraft[]) => void;
  onRetry: () => void;
  value: UnloggedVisitDraft[];
}) {
  const [query, setQuery] = useState("");
  const picked = useMemo(() => new Map(value.map((draft) => [draft.key, draft])), [value]);
  const options = useMemo(() => (load.state === "ready" && load.data.available ? load.data.options : []), [load]);
  const shown = useMemo(() => {
    const needle = fold(query);
    if (!needle) return options;
    // A picked visit stays in view while the list is filtered, so its answers never vanish under a search.
    return options.filter((option) => picked.has(option.key) || fold(`${option.name} ${kindOf(option) ?? ""}`).includes(needle));
  }, [options, picked, query]);

  if (load.state === "idle") return null;
  if (load.state === "loading") {
    return (
      <p className="flex items-center gap-2 border border-slate-200 bg-white px-3 py-3 text-sm font-semibold text-slate-600">
        <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
        Reading your Phoenix list for that day
      </p>
    );
  }
  if (load.state === "error") {
    return (
      <div className="flex flex-wrap items-center gap-2 border border-rose-200 bg-rose-50 px-3 py-3 text-sm font-semibold text-rose-800">
        <span className="min-w-0 flex-1 break-words">{load.message}</span>
        <button className={phxButtonGhostClassName} onClick={onRetry} type="button">
          <RefreshCw aria-hidden className="h-3.5 w-3.5" />
          Try again
        </button>
      </div>
    );
  }
  if (!load.data.available) {
    return <p className="border border-slate-200 bg-white px-3 py-3 text-sm font-semibold text-slate-700">{load.data.why}</p>;
  }

  const atLimit = value.length >= UNLOGGED_MAX_VISITS;

  function toggle(option: UnloggedVisitOption) {
    if (picked.has(option.key)) {
      onChange(value.filter((draft) => draft.key !== option.key));
      return;
    }
    if (atLimit || option.visited) return;
    onChange([...value, { comment: "", key: option.key, offlineCode: "", whyCode: "" }]);
  }

  function update(next: UnloggedVisitDraft) {
    onChange(value.map((draft) => (draft.key === next.key ? next : draft)));
  }

  return (
    <fieldset className="space-y-3">
      <legend className={phxLabelClassName}>
        Pick each visit you made that day<span aria-hidden className={phxRequiredMarkClassName}>*</span>
      </legend>
      <p className="text-sm leading-relaxed text-slate-600">
        Only customers on your own Phoenix list are here. Each visit you pick asks why it was not logged. The Super
        Admin decides each visit on its own, and an approved visit counts on your record.
      </p>
      {options.length > 8 ? (
        <input
          aria-label="Find a customer on your list"
          className={phxFieldClassName}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Find a customer by name"
          type="search"
          value={query}
        />
      ) : null}
      <p className="text-xs font-bold text-slate-700">
        {value.length === 0 ? "Nothing picked yet." : `${value.length} picked${atLimit ? ` — ${UNLOGGED_MAX_VISITS} is the most one day can name` : ""}.`}
      </p>
      {shown.length === 0 ? (
        <p className="border border-slate-200 bg-white px-3 py-3 text-sm font-semibold text-slate-600">
          {options.length === 0 ? "Your list for that day is empty." : "No customer on your list matches that name."}
        </p>
      ) : (
        <ul className="space-y-2">
          {shown.map((option) => {
            const draft = picked.get(option.key);
            const checked = Boolean(draft);
            const tickable = checked || (!option.visited && !atLimit);
            const kind = kindOf(option);
            return (
              <li className={cn("border", checked ? "border-orange-500" : "border-slate-200")} key={option.key}>
                <label
                  className={cn(
                    "flex items-start gap-3 px-3 py-2.5",
                    checked ? "bg-orange-50" : "bg-white",
                    tickable ? "cursor-pointer" : "cursor-default",
                  )}
                >
                  <input
                    checked={checked}
                    className={cn(phxCheckInputClassName, "mt-0.5")}
                    disabled={!tickable}
                    onChange={() => toggle(option)}
                    type="checkbox"
                  />
                  <span className="min-w-0 flex-1 space-y-1">
                    <span className={cn("block break-words text-sm font-bold", option.visited ? "text-slate-500" : "text-slate-900")}>
                      {option.name}
                    </span>
                    {kind ? <span className="block break-words text-xs text-slate-500">{kind}</span> : null}
                    <span className="flex flex-wrap gap-1.5">
                      {option.visited ? (
                        <span className={cn(CHIP, "border-slate-300 bg-slate-100 text-slate-700")}>Already logged that day</span>
                      ) : (
                        <span
                          className={cn(CHIP, option.onPlan ? "border-sky-300 bg-sky-50 text-sky-800" : "border-amber-300 bg-amber-50 text-amber-800")}
                        >
                          {option.onPlan ? "On that day's plan" : "Not on that day's plan"}
                        </span>
                      )}
                      {option.pending && !option.visited ? (
                        <span className={cn(CHIP, "border-slate-300 bg-slate-50 text-slate-600")}>Not validated yet — counts once validated</span>
                      ) : null}
                    </span>
                  </span>
                </label>
                {draft ? <VisitQuestions draft={draft} name={`${name}-${option.key}`} onChange={update} optionName={option.name} /> : null}
              </li>
            );
          })}
        </ul>
      )}
      <span className={phxHintClassName}>A customer already logged that day cannot be picked: that visit already counts.</span>
    </fieldset>
  );
}
