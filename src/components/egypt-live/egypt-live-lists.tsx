"use client";

/** The lists beside Egypt Live's map: the same figures in words, so nothing is known only by its height or colour. */

import { memo, useMemo } from "react";

import { achievementHex, achievementTone, formatEgp, formatPct } from "@/components/sales/target-visuals";
import { columnShare, countsAt, perListTotalIsZero, type EgyptLiveDay, type EgyptLiveSalesView, type PerListCount } from "@/lib/egypt-live/rules";
import { MY_MAP_LAYERS, MY_MAP_LAYER_LABEL } from "@/lib/phoenix-crm/my-map-rules";
import { cn } from "@/lib/utils";

const ROW =
  "block w-full px-4 py-2.5 text-left transition hover:bg-orange-50/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-orange-500";

/** Three counts side by side, never one sum. */
export function perListText(counts: PerListCount): string {
  return MY_MAP_LAYERS.map((list) => `${MY_MAP_LAYER_LABEL[list]} ${counts[list].toLocaleString("en-US")}`).join(" · ");
}

export const AreaList = memo(function AreaList({ onPick, picked, view }: { onPick: (id: string) => void; picked: string | null; view: EgyptLiveSalesView }) {
  const areas = useMemo(() => [...view.areas].sort((a, b) => b.value - a.value), [view]);
  const most = areas[0]?.value ?? 0;
  return (
    <ol className="divide-y divide-slate-100">
      {areas.map((area) => (
        <li key={area.id}>
          <button aria-pressed={picked === area.id} className={cn(ROW, picked === area.id && "bg-orange-50")} onClick={() => onPick(area.id)} type="button">
            <span className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 text-sm font-bold text-slate-900">{area.name}</span>
              <span className="shrink-0 text-sm font-bold tabular-nums text-slate-900">{formatEgp(area.value)}</span>
            </span>
            <span className="mt-1.5 flex items-center gap-3">
              <span aria-hidden="true" className="h-1.5 min-w-0 flex-1 bg-slate-100">
                <span className="phx-light-island block h-full" style={{ backgroundColor: achievementHex(area.achievement), width: `${columnShare(area.value, most) * 100}%` }} />
              </span>
              <span className={cn("shrink-0 text-xs font-bold tabular-nums", achievementTone(area.achievement))}>
                {area.achievement === null ? "No target" : formatPct(area.achievement)}
              </span>
            </span>
            {area.at === null ? <span className="mt-1 block text-xs text-slate-500">Not on the map: none of its bricks has a place yet.</span> : null}
          </button>
        </li>
      ))}
    </ol>
  );
});

/** `minute` arrives rounded to five, so the list is worked out a few times a second while a day plays, not thirty. */
export const PeopleOut = memo(function PeopleOut({ day, minute, onPick, picked }: { day: EgyptLiveDay; minute: number; onPick: (person: number) => void; picked: number | null }) {
  const rows = useMemo(
    () =>
      day.people
        .map((name, person) => ({ counts: countsAt(day.stops, minute, person), name, person }))
        .sort((a, b) => a.name.localeCompare(b.name, "en")),
    [day, minute],
  );
  return (
    <ul className="divide-y divide-slate-100">
      {rows.map((row) => (
        <li key={row.person}>
          <button aria-pressed={picked === row.person} className={cn(ROW, picked === row.person && "bg-orange-50")} onClick={() => onPick(row.person)} type="button">
            <span className={cn("block text-sm font-bold", perListTotalIsZero(row.counts) ? "text-slate-500" : "text-slate-900")}>{row.name}</span>
            <span className="mt-0.5 block text-xs tabular-nums text-slate-600">{perListTotalIsZero(row.counts) ? "No visit yet" : perListText(row.counts)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
});

export function Swatch({ colour, label }: { colour: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span aria-hidden="true" className="phx-light-island inline-block size-3 shrink-0" style={{ backgroundColor: colour }} />
      {label}
    </span>
  );
}
