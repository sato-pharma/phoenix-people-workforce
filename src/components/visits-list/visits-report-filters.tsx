"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Download, Search } from "lucide-react";

import { Input } from "@/components/ui/input";
import { SearchableSelect } from "@/components/ui/searchable-select";
import {
  phxButtonGhostClassName,
  phxButtonPrimaryClassName,
  phxFieldMessageClassName,
  phxLabelClassName,
} from "@/components/ui/form-tokens";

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
  initial,
  maxDays,
  people,
}: {
  basePath: string;
  bricks: VisitsReportFilterBrick[];
  /** The Excel link for the report on screen, or null when nothing is shown yet. */
  exportHref: string | null;
  initial: { person: string; from: string; to: string; brick: string; list: string };
  maxDays: number;
  people: VisitsReportFilterPerson[];
}) {
  const router = useRouter();
  const [person, setPerson] = useState(initial.person);
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  // The brick list belongs to the person on screen, so a new person starts on every brick.
  const [brick, setBrick] = useState(initial.brick);
  const [list, setList] = useState(initial.list);
  const [message, setMessage] = useState<string | null>(null);

  const personChanged = person !== initial.person;
  // The Excel link is the report ON SCREEN; once a filter moves, it would download something else.
  const dirty = personChanged || from !== initial.from || to !== initial.to || brick !== initial.brick || list !== initial.list;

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
    const params = new URLSearchParams({ from, person, to });
    if (brick && !personChanged) params.set("brick", brick);
    if (list) params.set("list", list);
    router.push(`${basePath}?${params.toString()}`);
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <label className="block">
          <span className={phxLabelClassName}>Person</span>
          <SearchableSelect
            noResultsText="Nobody by that name in your team"
            onValueChange={(value) => {
              setPerson(value);
              setBrick("");
            }}
            placeholder="Type a name"
            value={person}
          >
            <option value="">Choose a person</option>
            {people.map((entry) => (
              <option key={entry.hrId} value={entry.hrId}>
                {entry.label}
              </option>
            ))}
          </SearchableSelect>
        </label>
        <label className="block">
          <span className={phxLabelClassName}>From</span>
          <Input onChange={(event) => setFrom(event.target.value)} type="date" value={from} />
        </label>
        <label className="block">
          <span className={phxLabelClassName}>To</span>
          <Input onChange={(event) => setTo(event.target.value)} type="date" value={to} />
        </label>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <label className="block">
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
        <label className="block">
          <span className={phxLabelClassName}>List</span>
          <SearchableSelect onValueChange={setList} placeholder="AM, PM and Pharmacy" value={list}>
            <option value="">AM, PM and Pharmacy</option>
            <option value="AM">AM only</option>
            <option value="PM">PM only</option>
            <option value="Pharmacy">Pharmacy only</option>
          </SearchableSelect>
        </label>
        <div className="flex flex-wrap items-end gap-3">
          <button className={phxButtonPrimaryClassName} onClick={show} type="button">
            <Search className="h-4 w-4" />
            Show visits
          </button>
          {exportHref && !dirty ? (
            <a className={phxButtonGhostClassName} download href={exportHref}>
              <Download className="h-4 w-4" />
              Excel
            </a>
          ) : null}
        </div>
      </div>

      {personChanged ? <p className="text-xs text-slate-500">Press Show visits to load this person; their bricks appear after.</p> : null}
      {message ? (
        <p className={phxFieldMessageClassName} role="alert">
          {message}
        </p>
      ) : null}
    </div>
  );
}
