"use client";

// Business Review on the portal — what am I looking at: the months and the territory, in ONE line.
//
// Until 25 Dec 2026 these were two forms with two Apply buttons, and each had to carry the other's values as
// hidden fields so that one did not undo the other. They are one form now, so there is nothing to undo.
//
// STILL A PLAIN GET FORM. Every "Show" is a real navigation, so the page's server-side role gate re-runs on
// the new selection instead of a client fetch quietly reusing the gate that passed for the last one, and a
// narrowed review stays a link that can be sent to somebody.
//
// 🔴 THE OPTIONS ARE NEVER WIDER THAN THE VIEWER. They come from `filterChoices()`, which is derived from the
// scoped territory list and nothing else. A control that could offer only one thing is not drawn at all.
//
// SEVERAL REGIONS AND SEVERAL AREAS (owner, 2026-09-27): a ticked box submits one `region=` / `area=` param
// each, exactly what the old two-line list boxes sent, without asking anyone to hold Ctrl.

import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";

import {
  phxButtonGhostClassName,
  phxButtonPrimaryClassName,
  phxFieldClassName,
  phxLabelClassName,
  phxSelectClassName,
} from "@/components/ui/form-tokens";
import { periodLabel, windowLabel } from "@/lib/business-review/period-format";
import type { AppliedReviewFilter, ReviewFilterChoices } from "@/lib/business-review/scope-filter";
import { cn } from "@/lib/utils";

export type ReviewTerritory = {
  applied: AppliedReviewFilter;
  choices: ReviewFilterChoices;
  /** Anything asked for and refused, so a forwarded link does not lie about what it shows. */
  dropped: readonly string[];
};

type Props = {
  /** Where the form submits — the page's own path. */
  action: string;
  /** Every month the review can be asked about, ascending. */
  available: readonly string[];
  from: string;
  to: string;
  /**
   * The sections the viewer chose for himself, carried along so that changing the month or the territory does
   * not reset them. Null when he chose none: each level then keeps its own defaults.
   */
  metrics?: readonly string[] | null;
  territory?: ReviewTerritory | null;
};

type Option = { key: string; label: string; note?: string; value: string };

/** Several of one kind, ticked from a list that opens under the button. */
function MultiPick({ all, label, name, options, picked, plural }: {
  all: string;
  label: string;
  name: string;
  options: readonly Option[];
  picked: readonly string[];
  plural: string;
}) {
  const [values, setValues] = useState<ReadonlySet<string>>(() => new Set(picked));
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      opener.current?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  const chosen = [...new Set(options.filter((option) => values.has(option.value)).map((option) => option.label))];
  const words = chosen.length === 0 ? all : chosen.length <= 2 ? chosen.join(", ") : `${chosen.length} ${plural}`;
  const wanted = search.trim().toLowerCase();
  const shown = wanted ? options.filter((option) => `${option.label} ${option.note ?? ""}`.toLowerCase().includes(wanted)) : options;

  function toggle(value: string) {
    setValues((current) => {
      const next = new Set(current);
      if (!next.delete(value)) next.add(value);
      return next;
    });
  }

  return (
    <div className="relative min-w-0" ref={box}>
      <span className={phxLabelClassName} id={`${id}-label`}>
        {label}
      </span>
      {/* Only what this list still offers: an area ticked before another district was picked is not sent. */}
      {[...values].filter((value) => options.some((option) => option.value === value)).map((value) => (
        <input key={value} name={name} type="hidden" value={value} />
      ))}
      <button
        aria-controls={`${id}-list`}
        aria-expanded={open}
        aria-labelledby={`${id}-label ${id}-words`}
        className={cn(phxSelectClassName, "flex items-center justify-between gap-2 text-left font-semibold")}
        onClick={() => setOpen((is) => !is)}
        ref={opener}
        type="button"
      >
        <span className="min-w-0 break-words leading-tight" id={`${id}-words`}>
          {words}
        </span>
        <ChevronDown aria-hidden="true" className={cn("h-4 w-4 shrink-0 text-slate-500 transition-transform", open && "rotate-180")} />
      </button>
      {open ? (
        <div
          className="z-40 mt-1 w-full border border-slate-300 bg-white shadow-[0_18px_44px_rgba(15,23,42,0.18)] lg:absolute lg:left-0 lg:top-full lg:w-80"
          id={`${id}-list`}
        >
          {options.length > 10 ? (
            <div className="border-b border-slate-200 p-2">
              <input
                aria-label={`Find in ${plural}`}
                className={phxFieldClassName}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Type a name"
                type="search"
                value={search}
              />
            </div>
          ) : null}
          <ul className="max-h-72 overflow-y-auto py-1">
            {shown.map((option) => (
              <li key={option.key}>
                <label className="flex min-h-10 cursor-pointer items-center gap-3 px-3 py-1.5 text-sm font-semibold text-slate-800 hover:bg-slate-50">
                  <input
                    checked={values.has(option.value)}
                    className="h-4 w-4 shrink-0 accent-orange-600"
                    onChange={() => toggle(option.value)}
                    type="checkbox"
                  />
                  <span className="min-w-0 break-words">
                    {option.label}
                    {option.note ? <span className="block text-xs font-medium text-slate-500">{option.note}</span> : null}
                  </span>
                </label>
              </li>
            ))}
            {shown.length === 0 ? <li className="px-3 py-3 text-sm text-slate-500">No name matches.</li> : null}
          </ul>
          <div className="flex items-center justify-between gap-3 border-t border-slate-200 px-3 py-2">
            <button
              className="min-h-9 text-sm font-bold text-slate-600 underline-offset-2 hover:text-slate-900 hover:underline disabled:pointer-events-none disabled:opacity-40"
              disabled={values.size === 0}
              onClick={() => setValues(new Set())}
              type="button"
            >
              Untick all
            </button>
            <button className={cn(phxButtonGhostClassName, "min-h-9 py-1")} onClick={() => setOpen(false)} type="button">
              Done
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function MonthSelect({ available, label, name, value }: { available: readonly string[]; label: string; name: string; value: string }) {
  return (
    <label className="min-w-0 lg:w-36">
      <span className={phxLabelClassName}>{label}</span>
      <select className={cn(phxSelectClassName, "font-semibold")} defaultValue={value} name={name}>
        {available.map((period) => (
          <option key={period} value={period}>
            {periodLabel(period)}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Keyed on what is applied, so the controls start from what the page shows after every "Show". */
export function ReviewBar(props: Props) {
  const applied = props.territory?.applied;
  return <ReviewBarForm key={[props.from, props.to, applied?.line, applied?.regions, applied?.dmSeatId, applied?.areaCodes].join("|")} {...props} />;
}

function ReviewBarForm({ action, available, from, metrics = null, territory = null, to }: Props) {
  // On a phone the controls would push the answer's explanation a whole screen down, so they open on a tap.
  const [open, setOpen] = useState(false);
  const [districtSeat, setDistrictSeat] = useState(territory?.applied.dmSeatId ?? "");

  // Nothing to pick from means the engine returned no validated closing at all. Say that rather than draw
  // two empty lists that look broken.
  if (available.length === 0) {
    return (
      <p className="border border-t-0 border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-600">
        No closed months are available to review yet.
      </p>
    );
  }

  const choices = territory?.choices;
  const applied = territory?.applied;
  const severalLines = (choices?.lines.length ?? 0) > 1;
  const lineName = (value: string) => choices?.lines.find((line) => line.value === value)?.label;
  // With a district picked, only its own areas are offered: the server narrows outside-in, so an area of
  // another district would only be dropped after "Show".
  const district = choices?.districts.find((entry) => entry.seatId === districtSeat);
  const areaChoices = (choices?.areas ?? []).filter((area) => !district || (area.line === district.line && area.dm === district.name));
  const narrowed = [
    applied?.line ? lineName(applied.line) : null,
    ...(applied?.regions ?? []),
    choices?.districts.find((district) => district.seatId === applied?.dmSeatId)?.name,
    ...new Set(choices?.areas.filter((area) => applied?.areaCodes.includes(area.code)).map((area) => area.name)),
  ].filter(Boolean);

  return (
    <div className="relative z-20 border border-t-0 border-slate-200 bg-white shadow-[0_8px_22px_rgba(15,23,42,0.05)]">
      <button
        aria-expanded={open}
        className="flex min-h-12 w-full items-center justify-between gap-3 px-4 py-2.5 text-left lg:hidden"
        onClick={() => setOpen((is) => !is)}
        type="button"
      >
        <span className="min-w-0 break-words text-sm font-bold text-slate-900">
          {[windowLabel(from, to), ...narrowed].join(" · ")}
        </span>
        <span className="shrink-0 text-sm font-bold text-orange-700">{open ? "Close" : "Change"}</span>
      </button>

      <form
        action={action}
        className={cn("grid-cols-2 items-end gap-3 px-4 pb-4 lg:flex lg:flex-wrap lg:px-8 lg:py-4", open ? "grid" : "hidden")}
        method="get"
      >
        {metrics?.map((metric) => <input key={metric} name="m" type="hidden" value={metric} />)}
        {/* An empty choice is a choice: the page stripped to its headline stays stripped. */}
        {metrics && metrics.length === 0 ? <input name="m" type="hidden" value="" /> : null}

        <MonthSelect available={available} label="From" name="from" value={from} />
        <MonthSelect available={available} label="To" name="to" value={to} />

        {choices && severalLines ? (
          <label className="col-span-2 min-w-0 lg:w-44">
            <span className={phxLabelClassName}>Line</span>
            <select className={cn(phxSelectClassName, "font-semibold")} defaultValue={applied?.line ?? ""} name="line">
              <option value="">All lines</option>
              {choices.lines.map((line) => (
                <option key={line.value} value={line.value}>
                  {line.label}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        {choices && choices.regions.length > 1 ? (
          <div className="col-span-2 min-w-0 lg:min-w-40 lg:flex-1">
            <MultiPick
              all="All regions"
              label="Region"
              name="region"
              options={choices.regions.map((region) => ({ key: region, label: region, value: region }))}
              picked={applied?.regions ?? []}
              plural="regions"
            />
          </div>
        ) : null}

        {choices && choices.districts.length > 1 ? (
          <label className="col-span-2 min-w-0 lg:min-w-44 lg:flex-1">
            <span className={phxLabelClassName}>District</span>
            {/* Names, never seat codes. The VALUE is the seat, which is what the server narrows on. */}
            <select className={cn(phxSelectClassName, "font-semibold")} name="dm" onChange={(event) => setDistrictSeat(event.target.value)} value={districtSeat}>
              <option value="">All districts</option>
              {choices.districts.map((district) => (
                <option key={district.seatId} value={district.seatId}>
                  {severalLines ? `${district.name}, ${lineName(district.line) ?? ""}` : district.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        {areaChoices.length > 1 ? (
          <div className="col-span-2 min-w-0 lg:min-w-40 lg:flex-1">
            {/* A code repeats across lines, so an area is listed once PER LINE and both tick together:
                the code is what the server narrows on. */}
            <MultiPick
              all="All areas"
              label="Area"
              name="area"
              key={districtSeat}
              options={areaChoices.map((area) => ({
                key: `${area.line}:${area.code}`,
                label: area.name,
                note: severalLines ? `${lineName(area.line) ?? ""} · ${area.dm}` : district ? undefined : area.dm,
                value: area.code,
              }))}
              picked={applied?.areaCodes ?? []}
              plural="areas"
            />
          </div>
        ) : null}

        <div className="col-span-2 flex gap-2">
          <button className={cn(phxButtonPrimaryClassName, "h-10 flex-1 justify-center dark:border-orange-500 lg:flex-none")} type="submit">
            Show
          </button>
          {/* A LINK, not a submit: clearing means nothing in the address at all, and a submit button cannot
              remove the values standing beside it. */}
          <a className={cn(phxButtonGhostClassName, "h-10 justify-center")} href={action}>
            Clear
          </a>
        </div>
      </form>

      {/* A forwarded link may name a territory this viewer cannot see. The server drops it, and says so. */}
      {territory && territory.dropped.length > 0 ? (
        <p className="border-t border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 lg:px-8">{territory.dropped.join(" ")}</p>
      ) : null}
    </div>
  );
}
