"use client";

/**
 * Phoenix CRM — the module's own building blocks.
 *
 * Every Phoenix CRM screen draws with these and nothing else, so the owner's identity file, when it
 * arrives, restyles the whole module here in one place. Today they wear the employee portal's look
 * (white panels, slate lines, orange accent, black uppercase labels), with two house rules built in:
 * no rounded corners anywhere (`rounded-none` is written out, because a phone's native input and
 * select draw their own), and nothing that scrolls sideways — rows wrap, choices wrap, tables are
 * fixed-width with named columns and turn into cards below the `md` breakpoint.
 */

import type { ReactNode, SelectHTMLAttributes } from "react";
import { ArrowLeft, ChevronDown, Search } from "lucide-react";

import { cn } from "@/lib/utils";
import { CrmButton } from "@/components/phoenix-crm/crm-button";
import { BreakableCode } from "@/components/ui/breakable-code";
import { EmptyPicture } from "@/components/ui/empty-picture";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { countText, type Tone } from "@/components/phoenix-crm/format";
import { useInsideCrmStepForm, useUntitledCrmBlocks } from "@/components/phoenix-crm/step-form";
import { useCrmComboBoxes } from "@/components/phoenix-crm/surface";
import {
  phxFieldClassName,
  phxTextareaClassName,
} from "@/components/ui/form-tokens";

export const crmPanelClassName = "rounded-none border border-slate-200/90 bg-white shadow-[0_16px_40px_rgba(15,23,42,0.07)]";

export const crmInputClassName =
  `${phxFieldClassName} min-w-0`;

const crmSelectClassName = crmInputClassName;

/** Words drawn in place of a field's own value: 16px on a phone, as app/globals.css makes every real field there. */
const crmWrappedValueClassName = "max-md:text-base max-md:leading-snug";

export const crmTextareaClassName =
  cn(phxTextareaClassName, "min-h-24 min-w-0 leading-6");

export function CrmPanel({
  actions,
  children,
  className,
  description,
  eyebrow,
  title,
}: {
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
  description?: ReactNode;
  eyebrow?: ReactNode;
  title?: ReactNode;
}) {
  const hasHeader = Boolean(title || eyebrow || description || actions);
  // Inside the step form the form IS the card: a screen keeps its content and loses only its frame.
  const framed = useInsideCrmStepForm();
  return (
    <section className={cn(framed ? undefined : crmPanelClassName, "min-w-0", className)}>
      {hasHeader ? (
        <div className="flex flex-col gap-3 border-b border-slate-100 px-4 py-4 sm:flex-row sm:items-start sm:justify-between sm:px-5">
          {/* The words ask for two fifths and take what is left, so the buttons keep their own width: a long
              description used to press "Open my List" onto two lines. */}
          <div className="min-w-0 sm:grow sm:basis-2/5">
            {eyebrow ? <p className="text-phx-sm font-black uppercase tracking-[0.18em] text-orange-600">{eyebrow}</p> : null}
            {title ? <h2 className="mt-1 break-words text-lg font-black tracking-tight text-slate-950 sm:text-xl">{title}</h2> : null}
            {description ? <div className="mt-1 max-w-3xl text-sm font-medium leading-6 text-slate-500">{description}</div> : null}
          </div>
          {actions ? <div className="flex min-w-0 flex-wrap gap-2 sm:justify-end">{actions}</div> : null}
        </div>
      ) : null}
      {children}
    </section>
  );
}

/** A labelled block inside a panel. */
export function CrmBlock({
  actions,
  children,
  className,
  title,
}: {
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  title?: ReactNode;
}) {
  const untitled = useUntitledCrmBlocks();
  const shownTitle = untitled ? undefined : title;
  return (
    <div className={cn("min-w-0 px-4 py-4 sm:px-5", className)}>
      {shownTitle || actions ? (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {shownTitle ? <h3 className="text-phx-sm font-black uppercase tracking-[0.16em] text-slate-500">{shownTitle}</h3> : <span />}
          {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
        </div>
      ) : null}
      {children}
    </div>
  );
}

const NOTE_TONES = {
  bad: "border-rose-200 bg-rose-50 text-rose-800",
  good: "border-emerald-200 bg-emerald-50 text-emerald-800",
  info: "border-sky-200 bg-sky-50 text-sky-900",
  neutral: "border-slate-200 bg-slate-50 text-slate-700",
  warn: "border-amber-200 bg-amber-50 text-amber-900",
} as const;

export type NoteTone = keyof typeof NOTE_TONES;

export function CrmNote({
  children,
  className,
  title,
  tone = "neutral",
}: {
  children?: ReactNode;
  className?: string;
  title?: ReactNode;
  tone?: NoteTone;
}) {
  return (
    <div className={cn("rounded-none border px-3.5 py-3 text-sm leading-6", NOTE_TONES[tone], className)} role={tone === "bad" ? "alert" : undefined}>
      {title ? <p className="font-black">{title}</p> : null}
      {/* A sentence the server wrote may hold an English line above an Arabic one: each line takes its own direction. */}
      {children ? (
        <div className={cn("break-words font-medium", title ? "mt-0.5" : undefined, typeof children === "string" ? "whitespace-pre-line [unicode-bidi:plaintext]" : undefined)}>
          {children}
        </div>
      ) : null}
    </div>
  );
}

// The button lives in its own file so a screen that needs only it does not download this whole kit (crm-button.tsx).
export { CrmButton, type CrmButtonVariant } from "@/components/phoenix-crm/crm-button";

export function CrmField({
  children,
  className,
  error,
  hint,
  htmlFor,
  label,
}: {
  children: ReactNode;
  className?: string;
  error?: ReactNode;
  hint?: ReactNode;
  htmlFor?: string;
  label: ReactNode;
}) {
  return (
    <div className={cn("grid min-w-0 gap-1.5", className)}>
      <label className="text-phx-sm font-black uppercase tracking-[0.12em] text-slate-500" htmlFor={htmlFor}>
        {label}
      </label>
      {children}
      {hint ? <p className="text-xs font-medium leading-5 text-slate-500">{hint}</p> : null}
      {error ? <p className="text-xs font-bold leading-5 text-rose-700">{error}</p> : null}
    </div>
  );
}

const PILL_TONES = {
  bad: "border-rose-200 bg-rose-50 text-rose-700",
  good: "border-emerald-200 bg-emerald-50 text-emerald-700",
  info: "border-sky-200 bg-sky-50 text-sky-700",
  neutral: "border-slate-200 bg-slate-50 text-slate-600",
  orange: "border-orange-200 bg-orange-50 text-orange-700",
  // SFE's approval step, apart from the district manager's amber "warn" (owner, 2026-11-28: "visually
  // differentiated"). Indigo, so it never reads as the sky-blue "info" notes beside it.
  sfe: "border-indigo-300 bg-indigo-50 text-indigo-800",
  warn: "border-amber-200 bg-amber-50 text-amber-800",
} as const;

export type PillTone = keyof typeof PILL_TONES;

/** The pill tone and the card's left edge for each approval step — the district manager's amber, SFE's indigo. */
export const WAITING_STEP_LOOK = {
  manager: { tone: "warn", accent: "border-l-amber-500" },
  sfe: { tone: "sfe", accent: "border-l-indigo-600" },
} as const satisfies Record<"manager" | "sfe", { tone: PillTone; accent: string }>;

export function CrmPill({ children, className, tone = "neutral" }: { children: ReactNode; className?: string; tone?: PillTone }) {
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-1 rounded-none border px-1.5 py-0.5 text-phx-sm font-black uppercase tracking-[0.08em]",
        PILL_TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function CrmEmpty({ action, message, title }: { action?: ReactNode; message?: ReactNode; title: ReactNode }) {
  return (
    <div className="px-4 py-10 text-center sm:px-6">
      <EmptyPicture message={message} title={title} />
      <p className="mt-4 text-balance text-base font-black text-slate-950">{title}</p>
      {message ? <div className="mx-auto mt-2 max-w-md text-balance text-sm font-medium leading-6 text-slate-500">{message}</div> : null}
      {action ? <div className="mt-4 flex flex-wrap justify-center gap-2">{action}</div> : null}
    </div>
  );
}

export function CrmLoading({ label = "Loading" }: { label?: string }) {
  return (
    <div aria-busy="true" aria-live="polite" className="grid gap-2 px-4 py-5 sm:px-5">
      <span className="sr-only">{label}</span>
      <div className="h-4 w-2/5 animate-pulse rounded-none bg-slate-100" />
      <div className="h-4 w-4/5 animate-pulse rounded-none bg-slate-100" />
      <div className="h-4 w-3/5 animate-pulse rounded-none bg-slate-100" />
    </div>
  );
}

/** A load that failed, with a way to try again. */
export function CrmLoadError({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="px-4 py-4 sm:px-5">
      <CrmNote tone="bad">
        <span>{message}</span>
        {onRetry ? (
          <span className="mt-2 block">
            <CrmButton onClick={onRetry} size="sm">
              Try again
            </CrmButton>
          </span>
        ) : null}
      </CrmNote>
    </div>
  );
}

/**
 * A save that did not go through, with the one thing a rep can do about it.
 *
 * 🔴 THE BUTTON APPEARS ONLY WHEN SENDING THE SAME THING AGAIN CAN WORK — pass `action.retry`,
 * which `useCrmAction` leaves null for a refusal and for a signed-out session, so a decision the
 * server already made never grows a button that asks the rep to press it twice. A dropped
 * connection is the case this exists for: before it, the sentence stood alone and the rep had to
 * find the form, fill it in and press Save again.
 */
export function CrmSaveError({
  message,
  onRetry,
  title = "Not saved",
  tone = "bad",
}: {
  message: string;
  onRetry?: (() => void) | null;
  title?: ReactNode;
  tone?: NoteTone;
}) {
  return (
    <CrmNote title={title} tone={tone}>
      <span className="block">{message}</span>
      {onRetry ? (
        <span className="mt-2 block">
          <CrmButton onClick={onRetry} size="sm">
            Try again
          </CrmButton>
        </span>
      ) : null}
    </CrmNote>
  );
}

const STAT_BARS: Record<Tone, string> = {
  bad: "border-l-rose-500",
  good: "border-l-emerald-500",
  neutral: "border-l-slate-300",
  warn: "border-l-amber-500",
};

const STAT_VALUES: Record<Tone, string> = {
  bad: "text-rose-700",
  good: "text-emerald-700",
  neutral: "text-slate-950",
  warn: "text-amber-700",
};

export function CrmStat({ label, note, tone = "neutral", value }: { label: ReactNode; note?: ReactNode; tone?: Tone; value: ReactNode }) {
  return (
    <div className={cn("min-w-0 rounded-none border border-l-[3px] border-slate-200/80 bg-white px-3.5 py-3", STAT_BARS[tone])}>
      <p className="break-words text-phx-sm font-black uppercase tracking-[0.14em] text-slate-500">{label}</p>
      {/* `leading-tight`, not `leading-none`: a value such as "3 AM · 12 PM" wraps on a phone, and its
          two lines must not touch. */}
      <p className={cn("mt-2 break-words text-2xl font-black leading-tight", STAT_VALUES[tone])}>{value}</p>
      {note ? <p className="mt-1 break-words text-xs font-semibold leading-5 text-slate-500">{note}</p> : null}
    </div>
  );
}

const STAT_ROWS = { 3: "phx-tiles-3up", 4: "phx-tiles-4", 5: "phx-tiles-5" } as const;

/**
 * Two a row on a phone and up to `across` where they fit. The row's OWN width decides, never the window
 * (src/styles/whole-words.css): on a tablet held sideways with the menu open, four from `md` broke
 * "FREQUENCY" in two.
 */
export function CrmStatGrid({ across = 4, children, className }: { across?: keyof typeof STAT_ROWS; children: ReactNode; className?: string }) {
  return <div className={cn(STAT_ROWS[across], "gap-2", className)}>{children}</div>;
}

/**
 * How full something is, as one square hairline — the shape Today's AM and PM bars already use, so a
 * filling list reads the same everywhere: ORANGE while it fills, EMERALD the moment it is full.
 */
export function CrmFillBar({ full, label, of, value }: { full: boolean; label: string; of: number; value: number }) {
  const percent = of > 0 ? Math.min(100, Math.round((value / of) * 100)) : 0;
  return (
    <div
      aria-label={label}
      aria-valuemax={of}
      aria-valuemin={0}
      aria-valuenow={value}
      className="h-1.5 min-w-0 border border-slate-200 bg-slate-100"
      role="progressbar"
    >
      <div className={cn("h-full transition-[width] duration-500", full ? "bg-emerald-600" : "bg-orange-500")} style={{ width: `${percent}%` }} />
    </div>
  );
}

export type CrmChoiceOption<T extends string> = {
  value: T;
  label: ReactNode;
  note?: ReactNode;
  disabled?: boolean;
  /** "good" lights the option with an emerald rail and a soft bloom off it — a plan day that is full. */
  tone?: "good";
};

/** A one-of-several pick that wraps onto more rows instead of scrolling sideways. */
export function CrmChoice<T extends string>({
  className,
  columns = 3,
  label,
  onChange,
  options,
  value,
}: {
  className?: string;
  columns?: 2 | 3 | 4 | 7 | 8;
  label: string;
  onChange: (next: T) => void;
  options: ReadonlyArray<CrmChoiceOption<T>>;
  value: T | null;
}) {
  // 7 is the module's OWN seven-way formula, plus the one thing it does not need and this does:
  // SEVEN IS PRIME, so every column count except 7 leaves a hole in the last row. The last option
  // spans the gap at 2 and 4 columns and goes back to one at xl, where all seven share a row. That
  // ragged last row is exactly what the owner called unfinished on the List (2026-09-30).
  //, lifted from phoenix-crm-app's TAB_COLUMNS: a 4-column
  // grid holding seven options leaves a hole in its last row, which is the unfinished look the owner
  // called out on the List (2026-09-30). Three on a phone, four from sm, all seven in one row at xl.
  // 8 (the List with its "Today plan" part, 2026-12-05) divides evenly by 2, 4 and 8, so no row is ragged.
  const grid = { 2: "grid-cols-2", 3: "grid-cols-2 sm:grid-cols-3", 4: "grid-cols-2 sm:grid-cols-4", 7: "grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 [&>*:last-child]:col-span-2 xl:[&>*:last-child]:col-span-1", 8: "grid-cols-2 sm:grid-cols-4 xl:grid-cols-8" }[columns];
  return (
    <div aria-label={label} className={cn("grid gap-1.5", grid, className)} role="radiogroup">
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            aria-checked={selected}
            className={cn(
              "min-h-11 min-w-0 rounded-none border px-3 py-2 text-left text-sm font-black transition disabled:cursor-not-allowed disabled:opacity-50",
              selected ? "border-orange-500 bg-orange-50 text-orange-800" : "border-slate-200 bg-white text-slate-700 hover:border-slate-300",
              // Full: a 3px emerald rail with the colour blooming off it and fading away, never a
              // flat fill — and the orange of the option he is on still wins.
              option.tone === "good" &&
                cn("border-l-[3px] border-l-emerald-500", selected ? "bg-orange-50" : "bg-gradient-to-r from-emerald-50 via-emerald-50/40 to-white"),
            )}
            disabled={option.disabled}
            key={option.value}
            onClick={() => onChange(option.value)}
            role="radio"
            type="button"
          >
            <span className="block break-words">{option.label}</span>
            {option.note ? <span className="mt-0.5 block break-words text-xs font-semibold text-slate-500">{option.note}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

/**
 * The module's one dropdown.
 *
 * On the EMPLOYEE PORTAL it is a native select — a phone opens its own picker, with the module's own
 * arrow since `appearance-none` drops the phone's.
 *
 * 🔒 ON AN ADMIN ACCOUNT IT IS A COMBO BOX HE CAN TYPE INTO (owner, 2026-10-03: *"make any droplist
 * have a combo box not just droplist … i am talking now on admin account"*). The admin surface is the
 * one that picks from lists nobody scrolls — every rep seat in the company, every line, twelve
 * months — and it is the repo's own `SearchableSelect`, never a second one written here: that
 * component already carries the measured fixes a hand-rolled combo box would have to relearn (the
 * magnifier painting over a long value, the portal-rendered menu a panel's `overflow` would clip).
 *
 * 🔴 THE CALLER'S `<option>` CHILDREN ARE THE WHOLE API EITHER WAY, so no call site changes and none
 * can drift: a screen rendered on both surfaces gets the right control from the context alone. The
 * module's own class is passed FIRST and `pr-9` after it, so `rounded-none` beats the shared
 * component's radius (the square-edge golden rule) and a long value never paints under the magnifier.
 *
 * 🔴 `optgroup` LABELS ARE LOST IN THE COMBO BOX — it flattens the groups and keeps the options. A
 * caller carrying meaning in a group heading (the territory picker's line name) folds that word into
 * the option's own label on this surface, which is what makes it typeable anyway.
 */
export function CrmSelect({
  children,
  className,
  wrapped,
  ...rest
}: SelectHTMLAttributes<HTMLSelectElement> & {
  /**
   * The words of the chosen option, for a field whose value is longer than a phone is wide: they are drawn on as many
   * lines as they need, where a dropdown draws one and cuts it. Left out, the field keeps its one line.
   */
  wrapped?: string;
}) {
  if (useCrmComboBoxes()) {
    return (
      <div className="relative min-w-0">
        <SearchableSelect {...rest} className={cn(crmSelectClassName, "pr-9", wrapped !== undefined && crmWrappedValueClassName, className)}>
          {children}
        </SearchableSelect>
      </div>
    );
  }
  if (wrapped !== undefined) {
    // The real dropdown lies over the words, unseen: it still takes the tap, the keyboard and the screen reader.
    return (
      <div className="relative min-w-0">
        <select {...rest} className="peer absolute inset-0 z-[1] h-full w-full cursor-pointer appearance-none opacity-0">
          {children}
        </select>
        <div
          aria-hidden
          className={cn(
            crmSelectClassName,
            crmWrappedValueClassName,
            "flex h-auto min-h-10 items-center break-words py-2 pr-9 peer-focus:border-orange-500 peer-focus:ring-2 peer-focus:ring-orange-500/20 peer-disabled:opacity-50",
            className,
          )}
        >
          <span className="min-w-0 break-words">{wrapped}</span>
        </div>
        <ChevronDown aria-hidden className="pointer-events-none absolute right-3 top-3.5 h-4 w-4 text-slate-400" />
      </div>
    );
  }
  return (
    <div className="relative min-w-0">
      <select {...rest} className={cn(crmSelectClassName, "appearance-none pr-9", className)}>
        {children}
      </select>
      <ChevronDown aria-hidden className="pointer-events-none absolute right-3 top-3.5 h-4 w-4 text-slate-400" />
    </div>
  );
}

/**
 * The same combo-box rule as `CrmSelect`, for a dropdown that keeps the CALLER'S OWN look and its own
 * label — the customer list board's filter row, whose fields are shorter and tighter than the
 * module's standard field because five of them sit on one line.
 *
 * It exists so that rule lives in ONE place. The alternative was a second `useCrmComboBoxes()` branch
 * written out in that file, which is how a screen ends up with a native dropdown for an admin six
 * months later: nobody greps for a condition they do not know was duplicated.
 */
export function CrmBareSelect({ children, className, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  if (useCrmComboBoxes()) {
    return (
      <SearchableSelect {...rest} className={className}>
        {children}
      </SearchableSelect>
    );
  }
  return (
    <select {...rest} className={className}>
      {children}
    </select>
  );
}

/** A labelled search box; the list under it narrows as the person types. */
export function CrmSearchField({
  id,
  label,
  onChange,
  placeholder,
  value,
}: {
  id: string;
  label: ReactNode;
  onChange: (next: string) => void;
  placeholder: string;
  value: string;
}) {
  return (
    <CrmField htmlFor={id} label={label}>
      <div className="relative min-w-0">
        <Search aria-hidden className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-slate-400" />
        <input
          autoComplete="off"
          className={cn(crmInputClassName, "appearance-none pl-9")}
          id={id}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          type="search"
          value={value}
        />
      </div>
    </CrmField>
  );
}

/**
 * Under a list shown a page at a time: "Show 25 more of the 40 left", and "Show the last 7" when one more
 * page holds the rest ("Show 7 more of the 7 left" read as a sum). Nothing when nothing is left.
 */
export function CrmShowMore({ left, onMore, page }: { left: number; onMore: () => void; page: number }) {
  if (left <= 0) return null;
  return (
    <div className="border-t border-slate-100 px-4 py-3 sm:px-5">
      <CrmButton onClick={onMore} size="sm">
        {left <= page ? (left === 1 ? "Show the last one" : `Show the last ${countText(left)}`) : `Show ${countText(page)} more of the ${countText(left)} left`}
      </CrmButton>
    </div>
  );
}

/** Tick box with its sentence; the whole row is the target. */
export function CrmCheck({
  checked,
  children,
  disabled,
  onChange,
}: {
  checked: boolean;
  children: ReactNode;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <label className={cn("flex min-w-0 cursor-pointer items-start gap-2.5 text-sm font-semibold leading-6 text-slate-700", disabled && "cursor-not-allowed opacity-60")}>
      <input
        checked={checked}
        className="mt-1 h-4 w-4 shrink-0 rounded-none accent-orange-600"
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        type="checkbox"
      />
      <span className="min-w-0 break-words">{children}</span>
    </label>
  );
}

/** The bar above a screen opened from a list (Add Visit, one customer, one plan day). */
export function CrmBackBar({ backLabel = "Back", onBack, title }: { backLabel?: string; onBack: () => void; title: ReactNode }) {
  // Inside the step form, Back sits in the form's own foot and the step's heading names the screen.
  if (useInsideCrmStepForm()) return null;
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3 sm:px-5">
      <CrmButton onClick={onBack} size="sm" variant="ghost">
        <ArrowLeft aria-hidden className="h-4 w-4" />
        {backLabel}
      </CrmButton>
      <h2 className="min-w-0 break-words text-base font-black text-slate-950">{title}</h2>
    </div>
  );
}

/** One row as a card, for phones (and for lists that read better as cards everywhere). */
export function CrmCard({
  accent = "border-l-slate-300",
  actions,
  children,
  className,
  meta,
  status,
  title,
}: {
  accent?: string;
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
  meta?: ReactNode;
  status?: ReactNode;
  title: ReactNode;
}) {
  return (
    <article className={cn("min-w-0 border-l-[3px] bg-white px-4 py-3.5", accent, className)}>
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="break-words text-sm font-black text-slate-950">{title}</h3>
          {meta ? <div className="mt-1 break-words text-xs font-semibold leading-5 text-slate-500">{meta}</div> : null}
        </div>
        {/* 🔴 THE PILLS TAKE THEIR OWN LINE ON A PHONE (owner, 2026-09-30, of a card whose name read
            one character per line). The title is `flex-1 min-w-0`, so it may shrink to nothing,
            while a pill sets its own intrinsic width — one long label therefore squeezed an Arabic
            name into a two-character gutter and broke "Grade A" across lines mid-word. `basis-full`
            below `sm` drops the pills under the name instead, where they have the full width; from
            `sm` they sit beside it as before. */}
        {status ? <div className="flex w-full max-w-full flex-wrap gap-1 sm:w-auto sm:justify-end">{status}</div> : null}
      </div>
      {children ? <div className="mt-3 min-w-0">{children}</div> : null}
      {actions ? <div className="mt-3 flex flex-wrap gap-2">{actions}</div> : null}
    </article>
  );
}

/**
 * Label/value pairs inside a card. `wide` gives one the whole row: a file's name, a long title. The
 * labels are tracked only from `sm`, because "FINGERPRINT" spread out is wider than half a phone card.
 */
export function CrmFacts({ facts }: { facts: ReadonlyArray<{ label: ReactNode; value: ReactNode; wide?: boolean }> }) {
  return (
    <dl className="grid grid-cols-2 gap-2">
      {facts.map((fact, index) => (
        <div className={cn("min-w-0 rounded-none border border-slate-100 bg-slate-50 px-2 py-2 sm:px-2.5", fact.wide && "col-span-2")} key={index}>
          <dt className="break-words text-phx-sm font-black uppercase text-slate-500 sm:tracking-[0.12em]">{fact.label}</dt>
          <dd className="mt-0.5 min-w-0 break-words text-xs font-bold text-slate-800">
            {/* An address, a code or a file's name wraps at its joints, never inside a word. */}
            {typeof fact.value === "string" && /[@_]/.test(fact.value) ? <BreakableCode value={fact.value} /> : fact.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * When a table takes over from its cards. `md` asks the WINDOW, which is enough for a few columns. `920`
 * asks the box the table stands in (its parent carries `@container`): seven equal columns hold
 * "Ophthalmologist" from there up, and a tablet held upright, or a laptop with the menu open, is
 * narrower than that while its window is already past `md`.
 */
type CrmTableFrom = "md" | "920";

const TABLE_FROM: Record<CrmTableFrom, string> = { md: "hidden md:block", "920": "hidden @min-[920px]:block" };
const CARDS_UNTIL: Record<CrmTableFrom, string> = { md: "md:hidden", "920": "@min-[920px]:hidden" };

/**
 * A desktop table: fixed layout with named column widths, so it fits the panel and never scrolls
 * sideways. Hidden below `from`, where the same rows are cards.
 */
export function CrmTable({
  children,
  className,
  columns,
  desktopOnly = true,
  from = "md",
}: {
  children: ReactNode;
  className?: string;
  /** One width per column (e.g. "28%"); a column without one shares what is left. */
  columns: ReadonlyArray<string | null>;
  desktopOnly?: boolean;
  /** The same value as the `CrmCardsOnPhone` beside it. */
  from?: CrmTableFrom;
}) {
  return (
    <div className={cn(desktopOnly ? TABLE_FROM[from] : "block", "min-w-0")}>
      <table className={cn("w-full table-fixed border-collapse text-left text-sm", className)}>
        <colgroup>
          {columns.map((width, index) => (
            <col key={index} style={width ? { width } : undefined} />
          ))}
        </colgroup>
        {children}
      </table>
    </div>
  );
}

export const crmThClassName =
  "border-b border-slate-200 bg-slate-50 px-3 py-2.5 align-bottom text-phx-sm font-black uppercase tracking-[0.12em] text-slate-500";

export const crmTdClassName = "border-b border-slate-100 px-3 py-2.5 align-top break-words text-sm font-semibold text-slate-700";

/** Cards below `until`, the table from there up — the rows are drawn once per layout. */
export function CrmCardsOnPhone({ children, until = "md" }: { children: ReactNode; until?: CrmTableFrom }) {
  return <div className={cn("divide-y divide-slate-100", CARDS_UNTIL[until])}>{children}</div>;
}
