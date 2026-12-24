"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ChevronDown, Download, Loader2, Search } from "lucide-react";

import { Input } from "@/components/ui/input";
import { SearchableSelect } from "@/components/ui/searchable-select";
import {
  phxButtonGhostClassName,
  phxButtonPrimaryClassName,
  phxFieldMessageClassName,
  phxLabelClassName,
} from "@/components/ui/form-tokens";
import { cn } from "@/lib/utils";
import { visitsReportHref } from "@/lib/visits-list/href";

export type VisitsReportFilterPerson = { hrId: string; label: string };
export type VisitsReportFilterBrick = { key: string; label: string };

/**
 * The Visits Report's filter bar. It only builds an address: the page reads it, and the server checks
 * the person against the viewer's scope again on every load — this bar decides nothing.
 */
export function VisitsReportFilters({
  basePath,
  bricks,
  exportHref,
  foldLabel,
  initial,
  maxDays,
  people,
  personLabel,
  startOpen,
}: {
  basePath: string;
  bricks: VisitsReportFilterBrick[];
  /** The Excel link for the report on screen, or null when nothing is shown yet. */
  exportHref: string | null;
  /** The folded button's words on a phone: they name everything behind it. */
  foldLabel: string;
  initial: { person: string; from: string; to: string; brick: string; list: string };
  maxDays: number;
  /** Whom the box offers. Empty when there is nobody left to choose: a rep on his own visits, a team that is all one-tap names. */
  people: VisitsReportFilterPerson[];
  personLabel: string;
  /** On a phone the boxes stay folded under one button once a report is on screen, so the visits come first. */
  startOpen: boolean;
}) {
  const router = useRouter();
  const [person, setPerson] = useState(initial.person);
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  // The brick list belongs to the person on screen, so a new person starts on every brick.
  const [brick, setBrick] = useState(initial.brick);
  const [message, setMessage] = useState<string | null>(null);
  const [open, setOpen] = useState(startOpen);
  const pickPerson = people.length > 0;
  const listed = people.some((entry) => entry.hrId === person);
  const [loading, startLoading] = useTransition();

  const personChanged = person !== initial.person;
  // The Excel link is the report ON SCREEN; once a filter moves, it would download something else.
  const dirty = personChanged || from !== initial.from || to !== initial.to || brick !== initial.brick;

  function show() {
    if (!person) {
      setMessage("Choose a person.");
      return;
    }
    if (!from || !to) {
      setMessage("Choose both dates.");
      return;
    }
    if (to < from) {
      setMessage("The end date is before the start date.");
      return;
    }
    const days = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
    if (days > maxDays) {
      setMessage(`A report covers at most ${maxDays} days; this one covers ${days}.`);
      return;
    }
    setMessage(null);
    // The list on screen (AM, PM or Pharmacy) is chosen on the figures below, so it is carried, not asked for here.
    const href = visitsReportHref(basePath, { brick: personChanged ? "" : brick, from, list: initial.list, person, to });
    startLoading(() => router.push(href, { scroll: false }));
  }

  return (
    <div className="flex flex-col gap-3">
      <button
        aria-expanded={open}
        className={cn(phxButtonGhostClassName, "h-11 w-full justify-between sm:hidden")}
        onClick={() => setOpen((value) => !value)}
        type="button"
      >
        {foldLabel}
        <ChevronDown aria-hidden className={cn("h-4 w-4 transition-transform", open && "rotate-180")} />
      </button>
      <div className={cn("grid-cols-2 gap-x-3 gap-y-4 sm:grid sm:gap-x-4 lg:grid-cols-12", open ? "grid" : "hidden")}>
        {pickPerson ? (
          <label className="col-span-2 block min-w-0 lg:col-span-6">
            <span className={phxLabelClassName}>{personLabel}</span>
            <SearchableSelect
              noResultsText="Nobody by that name in your team"
              onValueChange={(value) => {
                // Clearing the box goes back to whoever is on screen, never to nobody.
                setPerson(value || initial.person);
                setBrick(value ? "" : initial.brick);
              }}
              placeholder="Type a name"
              value={listed ? person : ""}
            >
              <option value="">Choose a person</option>
              {people.map((entry) => (
                <option key={entry.hrId} value={entry.hrId}>
                  {entry.label}
                </option>
              ))}
            </SearchableSelect>
          </label>
        ) : null}
        <label className={`block min-w-0 ${pickPerson ? "lg:col-span-3" : "lg:col-span-2"}`}>
          <span className={phxLabelClassName}>From</span>
          <Input onChange={(event) => setFrom(event.target.value)} type="date" value={from} />
        </label>
        <label className={`block min-w-0 ${pickPerson ? "lg:col-span-3" : "lg:col-span-2"}`}>
          <span className={phxLabelClassName}>To</span>
          <Input onChange={(event) => setTo(event.target.value)} type="date" value={to} />
        </label>
        <label className={`col-span-2 block min-w-0 ${pickPerson ? "lg:col-span-6" : "lg:col-span-4"}`}>
          <span className={phxLabelClassName}>Brick</span>
          <SearchableSelect
            disabled={personChanged || bricks.length === 0}
            noResultsText="No brick by that name"
            onValueChange={setBrick}
            placeholder="Every brick"
            value={personChanged ? "" : brick}
          >
            <option value="">Every brick</option>
            {bricks.map((entry) => (
              <option key={entry.key} value={entry.key}>
                {entry.label}
              </option>
            ))}
          </SearchableSelect>
        </label>
        <div className={`col-span-2 flex flex-wrap items-end gap-2.5 ${pickPerson ? "lg:col-span-6" : "lg:col-span-4"}`}>
          <button className={cn(phxButtonPrimaryClassName, "h-10 flex-1 justify-center sm:flex-none")} disabled={loading} onClick={show} type="button">
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
            {loading ? "Reading the visits" : "Show visits"}
          </button>
          {exportHref && !dirty ? (
            <a className={cn(phxButtonGhostClassName, "h-10 flex-1 justify-center sm:flex-none")} download href={exportHref}>
              <Download className="h-4 w-4" />
              Excel
            </a>
          ) : null}
        </div>
      </div>

      {personChanged && person ? <p className="text-xs text-slate-500">Press Show visits to load this person. Their bricks appear after.</p> : null}
      {message ? (
        <p className={phxFieldMessageClassName} role="alert">
          {message}
        </p>
      ) : null}
    </div>
  );
}
