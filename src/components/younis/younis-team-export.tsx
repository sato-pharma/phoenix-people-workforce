"use client";

import { useMemo, useState } from "react";
import { Download, FileSpreadsheet } from "lucide-react";

import { phxButtonGhostClassName, phxButtonPrimaryClassName, phxCheckInputClassName, phxHintClassName } from "@/components/ui/form-tokens";

export type YounisTeamExportRep = { seatId: string; label: string; area: string };

/**
 * The team file's picker (owner, 18 Dec 2026: "he can select all team, single select, or multiple select, and
 * export"): the chosen region's reps, area by area, with one box for the whole team and one per area. The file is
 * one sheet per rep, each tab named with the rep. It only builds the address; the route checks every rep again.
 */
export function YounisTeamExport({
  exportRoute,
  maxReps,
  month,
  reps,
  teamLabel,
}: {
  exportRoute: string;
  /** YOUNIS_TEAM_MAX, handed down so this client part never pulls the rules module into the browser. */
  maxReps: number;
  month: string;
  reps: YounisTeamExportRep[];
  teamLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<Set<string>>(() => new Set());
  const areas = useMemo(() => {
    const out = new Map<string, YounisTeamExportRep[]>();
    for (const rep of reps) out.set(rep.area, [...(out.get(rep.area) ?? []), rep]);
    return [...out.entries()];
  }, [reps]);
  const showAreas = areas.length > 1;
  const all = reps.length > 0 && reps.every((rep) => chosen.has(rep.seatId));
  const ordered = reps.filter((rep) => chosen.has(rep.seatId)).map((rep) => rep.seatId);
  const tooMany = ordered.length > maxReps;

  const toggle = (seatIds: string[], on: boolean) =>
    setChosen((current) => {
      const next = new Set(current);
      for (const seatId of seatIds) {
        if (on) next.add(seatId);
        else next.delete(seatId);
      }
      return next;
    });

  if (reps.length === 0) return null;
  return (
    <div className="border-t border-slate-200 pt-4">
      <button aria-expanded={open} className={phxButtonGhostClassName} onClick={() => setOpen((value) => !value)} type="button">
        <FileSpreadsheet className="h-4 w-4" />
        Excel for the team — one tab per rep
      </button>
      {open ? (
        <div className="mt-3 space-y-3">
          <label className="flex items-center gap-2 text-sm font-bold text-[#0D1015]">
            <input checked={all} className={phxCheckInputClassName} onChange={(event) => toggle(reps.map((rep) => rep.seatId), event.target.checked)} type="checkbox" />
            All of {teamLabel} ({reps.length})
          </label>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {areas.map(([area, members]) => {
              const areaAll = members.every((rep) => chosen.has(rep.seatId));
              return (
                <fieldset className="min-w-0 border border-slate-200 p-3" key={area}>
                  {showAreas ? (
                    <legend className="px-1">
                      <label className="flex items-center gap-2 text-[12px] font-bold uppercase tracking-[0.08em] text-slate-600">
                        <input
                          checked={areaAll}
                          className={phxCheckInputClassName}
                          onChange={(event) => toggle(members.map((rep) => rep.seatId), event.target.checked)}
                          type="checkbox"
                        />
                        {area}
                      </label>
                    </legend>
                  ) : null}
                  <ul className="space-y-1.5">
                    {members.map((rep) => (
                      <li key={rep.seatId}>
                        <label className="flex min-w-0 items-start gap-2 text-sm text-[#0D1015]">
                          <input
                            checked={chosen.has(rep.seatId)}
                            className={`${phxCheckInputClassName} mt-0.5`}
                            onChange={(event) => toggle([rep.seatId], event.target.checked)}
                            type="checkbox"
                          />
                          <span className="min-w-0 break-words">{rep.label}</span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </fieldset>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {ordered.length > 0 && !tooMany ? (
              <a className={phxButtonPrimaryClassName} download href={`${exportRoute}?${new URLSearchParams({ month, seats: ordered.join(",") }).toString()}`}>
                <Download className="h-4 w-4" />
                Download {ordered.length === 1 ? "1 rep" : `${ordered.length} reps`}
              </a>
            ) : (
              <button className={phxButtonPrimaryClassName} disabled type="button">
                <Download className="h-4 w-4" />
                Download
              </button>
            )}
            <span className={phxHintClassName}>
              {tooMany
                ? `One file holds ${maxReps} reps at most.`
                : "One sheet per rep, each tab named with the rep — the same sheet as each rep's own file. A big team takes a minute."}
            </span>
          </div>
        </div>
      ) : null}
    </div>
  );
}
