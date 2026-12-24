"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { AlertTriangle, HelpCircle, PencilLine } from "lucide-react";

import { adminPanelHeaderClassName } from "@/components/admin/admin-design-tokens";
import {
  phxButtonAccentClassName,
  phxButtonDangerClassName,
  phxButtonGhostClassName,
  phxFieldClassName,
  phxTextareaClassName,
} from "@/components/ui/form-tokens";
import { cn } from "@/lib/utils";

/**
 * THE APP'S OWN QUESTIONS — in place of the browser's `confirm()` and `prompt()`.
 *
 * Seventy-eight calls (delete a payroll sheet, withdraw an offer, drop a month's targets, reject a
 * claim) asked through the browser's grey box: headed with the site's address, unstyled, the same
 * "OK" whatever it did, and switched off for the whole tab once somebody ticked "prevent this page
 * from creating additional dialogs". These two ask the same words on the page, with a title and a
 * button that names what it will do.
 *
 *   if (!(await askConfirm("Delete this sheet?", { title: "Delete sheet", confirmLabel: "Delete", tone: "danger" }))) return;
 *   const reason = await askText("Why?", { title: "Reject claim", confirmLabel: "Reject" });   // null = cancelled
 *
 * 🔴 ALWAYS `await` IT. The browser's box stopped the page; this returns a promise, and a promise is
 * always truthy — so `if (!askConfirm(…)) return` never returns and the action runs UNASKED.
 * tests/in-page-questions.test.ts refuses a call that is not awaited, and a new `window.confirm`.
 *
 * It draws itself into its own node on demand, so no layout mounts it and a page that never asks
 * anything carries none of it. It behaves like the box it replaces: nothing behind it can be
 * clicked or typed into, Escape and the browser's Back button both mean "no", and closing it puts
 * the focus AND the text selection back exactly where they were (the letter editors make a link out
 * of the words that were selected before the question).
 */
type AskOptions = {
  /** What this is about, in two or three words: "Delete sheet", never "Are you sure?". */
  title: string;
  /** The button, named for what it does: "Delete", "Withdraw offer", never "OK". */
  confirmLabel: string;
  cancelLabel?: string;
};

type AskConfirmOptions = AskOptions & {
  /** "danger" for a delete, a withdrawal or anything nothing brings back. Focus starts on Cancel. */
  tone?: "commit" | "danger";
};

type AskTextOptions = AskOptions & {
  defaultValue?: string;
  placeholder?: string;
  /** A sentence or more: a tall box, where Enter starts a new line. */
  multiline?: boolean;
  /** The button stays off until something is typed. */
  required?: boolean;
  tone?: "commit" | "danger";
};

export function askConfirm(message: string, options: AskConfirmOptions): Promise<boolean> {
  return open<true>({ kind: "confirm", message, options }).then((answer) => answer === true);
}

/** Resolves to what was typed ("" when left empty), or null when the person cancelled. */
export function askText(message: string, options: AskTextOptions): Promise<string | null> {
  return open<string>({ kind: "text", message, options });
}

type Question =
  | { kind: "confirm"; message: string; options: AskConfirmOptions }
  | { kind: "text"; message: string; options: AskTextOptions };

// The questions on the page, oldest first. Only the last one answers a key: every one of them listens
// on the window, and stopPropagation does not stop a second listener on the SAME node, so without
// this one Escape would answer all of them. The first in locks the page's scroll and the last out
// gives it back, whichever order they close in.
const onPage: symbol[] = [];
let overflowBefore = "";

function open<Answer extends string | true>(question: Question): Promise<Answer | null> {
  return new Promise((resolve) => {
    const focused = document.activeElement;
    const selection = window.getSelection();
    const range = selection && selection.rangeCount > 0 ? selection.getRangeAt(0).cloneRange() : null;
    const id = Symbol(question.options.title);

    const host = document.createElement("div");
    // A page behind the question may listen for bare keys (the one-by-one reviews do). What is typed
    // here stays here.
    for (const type of ["keydown", "keyup", "keypress"]) host.addEventListener(type, (event) => event.stopPropagation());
    document.body.appendChild(host);
    if (onPage.length === 0) {
      overflowBefore = document.body.style.overflow;
      document.body.style.overflow = "hidden";
    }
    onPage.push(id);
    const root = createRoot(host);

    let settled = false;
    const settle = (answer: string | true | null) => {
      if (settled) return;
      settled = true;
      window.removeEventListener("popstate", onBack);
      root.unmount();
      host.remove();
      onPage.splice(onPage.indexOf(id), 1);
      if (onPage.length === 0) document.body.style.overflow = overflowBefore;
      if (focused instanceof HTMLElement && focused.isConnected) focused.focus({ preventScroll: true });
      if (range && range.startContainer.isConnected && range.endContainer.isConnected) {
        const current = window.getSelection();
        current?.removeAllRanges();
        current?.addRange(range);
      }
      resolve(answer as Answer | null);
    };
    const onBack = () => settle(null);
    window.addEventListener("popstate", onBack);

    // One microtask later, so it is drawn OUTSIDE whatever asked it. Asked inside `startTransition`,
    // the drawing would itself be part of that transition, which waits for this very answer: the page
    // locked and the question never appeared (a requisition's Hold and Close, 23 Dec 2026).
    queueMicrotask(() => {
      if (!settled) root.render(<AskDialog isOnTop={() => onPage.at(-1) === id} onSettle={settle} question={question} />);
    });
  });
}

// The second press of a double click lands here, on a question nobody has read yet.
const TOO_SOON_MS = 300;

const FOCUSABLE = "button:not([disabled]), input, textarea";

function AskDialog({
  isOnTop,
  onSettle,
  question,
}: {
  isOnTop: () => boolean;
  onSettle: (answer: string | true | null) => void;
  question: Question;
}) {
  const { kind, message, options } = question;
  const danger = options.tone === "danger";
  const titleId = useId();
  const messageId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const firstRef = useRef<HTMLElement | null>(null);
  const shownAt = useRef(Number.POSITIVE_INFINITY);
  const [value, setValue] = useState(question.kind === "text" ? (question.options.defaultValue ?? "") : "");
  const missing = question.kind === "text" && Boolean(question.options.required) && !value.trim();

  useEffect(() => {
    shownAt.current = performance.now();
    const first = firstRef.current;
    first?.focus();
    if (first instanceof HTMLInputElement) first.select();
  }, []);

  useEffect(() => {
    // On the window, in the capture phase, so it answers before a dialog this question was asked FROM:
    // that one traps Tab and closes on Escape too, and Escape must only take away the question.
    // A press on the question's own words leaves the focus on the page, so a key pressed then would reach the
    // page's own shortcuts: an arrow moved the box selected in the paper editor behind "Delete this page?".
    const outside = (event: KeyboardEvent) => {
      if (isOnTop() && !formRef.current?.contains(event.target as Node)) event.stopImmediatePropagation();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isOnTop()) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        onSettle(null);
        return;
      }
      if (event.key !== "Tab" || !formRef.current) return outside(event);
      event.preventDefault();
      event.stopPropagation();
      const stops = [...formRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const at = stops.indexOf(document.activeElement as HTMLElement);
      const next = event.shiftKey ? (at <= 0 ? stops.length - 1 : at - 1) : (at + 1) % stops.length;
      stops[next]?.focus();
    };
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", outside, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", outside, true);
    };
  }, [isOnTop, onSettle]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (missing || performance.now() - shownAt.current < TOO_SOON_MS) return;
    onSettle(kind === "text" ? value : true);
  };
  const Icon = danger ? AlertTriangle : kind === "text" ? PencilLine : HelpCircle;
  const setFirst = (element: HTMLElement | null) => {
    firstRef.current = element;
  };
  const buttonFocus = "justify-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-500";

  return (
    // A press on the dimmed page does nothing and takes no focus away: the browser's box did not
    // close on a stray click either, and half of these questions are about something being deleted.
    <div
      className="fixed inset-0 z-[1200] flex items-end justify-center bg-slate-950/50 sm:items-center sm:p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) event.preventDefault();
      }}
    >
      <form
        aria-describedby={messageId}
        aria-labelledby={titleId}
        aria-modal="true"
        className="flex max-h-full w-full max-w-lg flex-col border border-slate-200 bg-white text-left shadow-[0_24px_64px_rgba(15,23,42,0.28)]"
        onSubmit={submit}
        ref={formRef}
        role="alertdialog"
      >
        <div className={cn("flex items-center gap-2.5 px-5 py-3", adminPanelHeaderClassName)}>
          <Icon aria-hidden className={cn("h-4 w-4 shrink-0", danger ? "text-rose-300" : "text-orange-300")} />
          <h2 className="min-w-0 break-words text-xs font-black uppercase tracking-[0.14em] text-white" id={titleId}>
            {options.title}
          </h2>
        </div>
        <div className="min-h-0 space-y-3 overflow-y-auto px-5 py-5">
          <div className="space-y-3 break-words text-sm leading-relaxed text-slate-700" id={messageId}>
            {message
              .split(/\n{2,}/)
              .filter((paragraph) => paragraph.trim())
              .map((paragraph, index) => (
                <p className={cn("whitespace-pre-line", index === 0 && "font-semibold text-slate-900")} key={index}>
                  {paragraph}
                </p>
              ))}
          </div>
          {question.kind === "text" ? (
            question.options.multiline ? (
              <textarea
                aria-labelledby={messageId}
                className={cn(phxTextareaClassName, "text-base sm:text-sm")}
                onChange={(event) => setValue(event.target.value)}
                placeholder={question.options.placeholder}
                ref={setFirst}
                rows={4}
                value={value}
              />
            ) : (
              <input
                aria-labelledby={messageId}
                autoComplete="off"
                className={cn(phxFieldClassName, "text-base sm:text-sm")}
                onChange={(event) => setValue(event.target.value)}
                placeholder={question.options.placeholder}
                ref={setFirst}
                type="text"
                value={value}
              />
            )
          ) : null}
        </div>
        <div className="flex flex-col-reverse gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3 sm:flex-row sm:justify-end">
          <button
            className={cn(phxButtonGhostClassName, buttonFocus)}
            onClick={() => onSettle(null)}
            ref={kind === "confirm" && danger ? setFirst : undefined}
            type="button"
          >
            {options.cancelLabel ?? "Cancel"}
          </button>
          <button
            className={cn(danger ? phxButtonDangerClassName : phxButtonAccentClassName, buttonFocus)}
            disabled={missing}
            ref={kind === "confirm" && !danger ? setFirst : undefined}
            type="submit"
          >
            {options.confirmLabel}
          </button>
        </div>
      </form>
    </div>
  );
}
