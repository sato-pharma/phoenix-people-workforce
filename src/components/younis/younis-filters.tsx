"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Download, Search } from "lucide-react";

import { SearchableSelect } from "@/components/ui/searchable-select";
import {
  phxButtonGhostClassName,
  phxButtonPrimaryClassName,
  phxFieldMessageClassName,
  phxLabelClassName,
} from "@/components/ui/form-tokens";

export type YounisFilterOption = { value: string; label: string };

/**
 * Younis's filter bar. It only builds an address: the page reads it, and the server looks the territory up in the
 * viewer's own scope again on every load — this bar decides nothing.
 */
export function YounisFilters({
  basePath,
  exportHref,
  initial,
  months,
  pickRep,
  territories,
}: {
  basePath: string;
  /** The Excel link for the sheet on screen, or null when nothing is shown yet. */
  exportHref: string | null;
  initial: { seat: string; month: string };
  months: YounisFilterOption[];
  /** False for a rep on his own month: there is nobody else to choose. */
  pickRep: boolean;
  territories: YounisFilterOption[];
}) {
  const router = useRouter();
  const [seat, setSeat] = useState(initial.seat);
  const [month, setMonth] = useState(initial.month);
  const [message, setMessage] = useState<string | null>(null);
  // The Excel link is the sheet ON SCREEN; once a filter moves it would download something else.
  const dirty = seat !== initial.seat || month !== initial.month;

  function show() {
    if (!seat) {
      setMessage("Choose a rep.");
      return;
    }
    setMessage(null);
    router.push(`${basePath}?${new URLSearchParams({ month, seat }).toString()}`);
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto]">
        {pickRep ? (
          <label className="block">
            <span className={phxLabelClassName}>Rep</span>
            <SearchableSelect noResultsText="Nobody by that name in your team" onValueChange={setSeat} placeholder="Type a name or an area" value={seat}>
              <option value="">Choose a rep</option>
              {territories.map((entry) => (
                <option key={entry.value} value={entry.value}>
                  {entry.label}
                </option>
              ))}
            </SearchableSelect>
          </label>
        ) : null}
        <label className="block">
          <span className={phxLabelClassName}>Month</span>
          <SearchableSelect onValueChange={setMonth} placeholder="Month" value={month}>
            {months.map((entry) => (
              <option key={entry.value} value={entry.value}>
                {entry.label}
              </option>
            ))}
          </SearchableSelect>
        </label>
        <div className="flex flex-wrap items-end gap-3">
          <button className={phxButtonPrimaryClassName} onClick={show} type="button">
            <Search className="h-4 w-4" />
            Show the month
          </button>
          {exportHref && !dirty ? (
            <a className={phxButtonGhostClassName} download href={exportHref}>
              <Download className="h-4 w-4" />
              Excel
            </a>
          ) : null}
        </div>
      </div>
      {message ? (
        <p className={phxFieldMessageClassName} role="alert">
          {message}
        </p>
      ) : null}
    </div>
  );
}
