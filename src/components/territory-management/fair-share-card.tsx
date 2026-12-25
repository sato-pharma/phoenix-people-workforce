"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { LoadingLine } from "@/components/ui/loading-line";
import { readFailureMessage } from "@/lib/http/connection-words";
import { replyMessage } from "@/lib/http/reply-words";
import { MY_MAP_LAYER_LABEL, type MyMapLayer } from "@/lib/phoenix-crm/my-map-rules";
import { shareRange, type FairShareCounts } from "@/lib/territory-management/fair-share";
import type { FairShareView } from "@/lib/territory-management/fair-share-server";
import { cn } from "@/lib/utils";

/**
 * "A fair share of customers": the bricks that could change area so the areas on screen hold closer shares of one
 * list. Super Admin only, worked out when asked for and never saved.
 *
 * 🔴 IT IS A SUGGESTION TO READ. There is no button that applies it, on purpose: a brick or a customer is moved by the
 * system administrator, by hand, and an area nobody works in is left out of it altogether.
 */

type Props = { areaCodes: string[]; lineCode: string };

const LISTS: readonly MyMapLayer[] = ["PM", "AM", "Pharmacy"];
const headCell = "px-2 py-2 text-xs font-bold";
const figureCell = "px-2 py-2 text-right align-top text-sm tabular-nums";

/** The three lists apart, never added up. */
function CountsText({ counts }: { counts: FairShareCounts }) {
  return <>{LISTS.map((list) => `${MY_MAP_LAYER_LABEL[list]} ${counts[list]}`).join(" · ")}</>;
}

export function FairShareCard({ areaCodes, lineCode }: Props) {
  const [list, setList] = useState<MyMapLayer>("PM");
  const [view, setView] = useState<FairShareView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function suggest(next: MyMapLayer) {
    setList(next);
    setBusy(true);
    setError(null);
    setView(null);
    try {
      const query = new URLSearchParams({ areaCodes: areaCodes.join(","), lineCode, list: next });
      const response = await fetch(`/api/territory-management/fair-share?${query}`, { cache: "no-store" });
      const body = (await response.json().catch(() => null)) as (FairShareView & { error?: string }) | null;
      if (!response.ok || !body || !Array.isArray(body.moves)) throw new Error(replyMessage(body, "The suggestion could not be worked out."));
      setView(body);
    } catch (cause) {
      setError(readFailureMessage(cause, "The suggestion could not be worked out."));
    } finally {
      setBusy(false);
    }
  }

  const before = view ? shareRange(view.areas, "before", view.list) : null;
  const after = view ? shareRange(view.areas, "after", view.list) : null;
  const changed = view ? view.areas.filter((area) => area.before[view.list] !== area.after[view.list]) : [];

  return (
    <Card className="overflow-hidden p-0">
      <div className="space-y-1 border-b px-4 py-3">
        <h2 className="font-semibold">A fair share of customers</h2>
        <p className="text-muted-foreground text-sm">
          Which bricks could change area so each area holds closer to the same number of customers. Nothing is moved: it is a
          suggestion to read, and an area with nobody working in it is left out.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3 border-b px-4 py-3">
        <div aria-label="Which list to level" className="flex border border-slate-300" role="group">
          {LISTS.map((choice) => (
            <button
              aria-pressed={list === choice}
              className={cn("px-3 py-2 text-sm font-semibold", list === choice ? "bg-slate-900 text-white" : "bg-white text-slate-700 hover:bg-slate-50")}
              key={choice}
              onClick={() => (view || busy ? void suggest(choice) : setList(choice))}
              type="button"
            >
              {MY_MAP_LAYER_LABEL[choice]}
            </button>
          ))}
        </div>
        <Button disabled={busy} onClick={() => void suggest(list)} type="button">
          Suggest a fair share
        </Button>
        <span className="text-muted-foreground text-sm">{areaCodes.length === 1 ? "1 area" : `${areaCodes.length} areas`} on this screen</span>
      </div>

      {busy ? <LoadingLine className="px-4 py-3 text-sm">Weighing the areas against each other</LoadingLine> : null}
      {error ? <p className="text-destructive px-4 py-3 text-sm">{error}</p> : null}
      {view?.note ? <p className={cn("px-4 py-3 text-sm", view.unavailable ? "text-destructive" : "text-muted-foreground")}>{view.note}</p> : null}

      {view && before && after && !view.note ? (
        <div className="@container">
          <div className="grid gap-px border-b bg-slate-200 @2xl:grid-cols-3">
            <p className="bg-white px-4 py-3 text-sm">
              <span className="text-muted-foreground block text-xs font-bold">Even share</span>
              <strong className="text-lg tabular-nums">{view.evenShare}</strong> {MY_MAP_LAYER_LABEL[view.list]} an area
            </p>
            <p className="bg-white px-4 py-3 text-sm">
              <span className="text-muted-foreground block text-xs font-bold">Today, smallest to largest</span>
              <strong className="text-lg tabular-nums">{before.smallest} to {before.largest}</strong>
            </p>
            <p className="bg-white px-4 py-3 text-sm">
              <span className="text-muted-foreground block text-xs font-bold">After the {view.moves.length === 1 ? "1 brick" : `${view.moves.length} bricks`} below</span>
              <strong className="text-lg tabular-nums">{after.smallest} to {after.largest}</strong>
            </p>
          </div>

          {view.moves.length === 0 ? (
            <p className="text-muted-foreground px-4 py-3 text-sm">No single brick would bring these areas closer without breaking one of them apart, so nothing is suggested.</p>
          ) : (
            <>
              <h3 className="px-4 pt-3 text-sm font-semibold">Bricks that could change area</h3>
              <table className="mt-2 hidden w-full table-fixed @2xl:table">
                <colgroup>
                  <col className="w-[26%]" />
                  <col className="w-[24%]" />
                  <col className="w-[24%]" />
                  <col className="w-[26%]" />
                </colgroup>
                <thead>
                  <tr>
                    <th className={headCell} scope="col">Brick</th>
                    <th className={headCell} scope="col">From</th>
                    <th className={headCell} scope="col">To</th>
                    <th className={headCell} scope="col">Customers in it</th>
                  </tr>
                </thead>
                <tbody>
                  {view.moves.map((move) => (
                    <tr className="border-t border-slate-200" key={move.brickId}>
                      <td className="px-2 py-2 align-top text-sm font-medium break-words"><bdi>{move.brickName}</bdi></td>
                      <td className="px-2 py-2 align-top text-sm break-words">{move.fromArea}</td>
                      <td className="px-2 py-2 align-top text-sm break-words">{move.toArea}</td>
                      <td className="px-2 py-2 align-top text-sm tabular-nums"><CountsText counts={move.counts} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <ul className="mt-2 @2xl:hidden">
                {view.moves.map((move) => (
                  <li className="border-t border-slate-200 px-4 py-2 text-sm" key={move.brickId}>
                    <bdi className="block text-left font-medium break-words">{move.brickName}</bdi>
                    <span className="block">{move.fromArea} to {move.toArea}</span>
                    <span className="text-muted-foreground block tabular-nums"><CountsText counts={move.counts} /></span>
                  </li>
                ))}
              </ul>

              <h3 className="border-t px-4 pt-3 text-sm font-semibold">The areas it changes, {MY_MAP_LAYER_LABEL[view.list]}</h3>
              <table className="mt-2 w-full table-fixed">
                <colgroup>
                  <col className="w-[40%]" />
                  <col className="w-[15%]" />
                  <col className="w-[15%]" />
                  <col className="w-[30%]" />
                </colgroup>
                <thead>
                  <tr>
                    <th className={headCell} scope="col">Area</th>
                    <th className={cn(headCell, "text-right")} scope="col">Today</th>
                    <th className={cn(headCell, "text-right")} scope="col">After</th>
                    <th className={cn(headCell, "text-right")} scope="col">Widest span</th>
                  </tr>
                </thead>
                <tbody>
                  {changed.map((area) => (
                    <tr className="border-t border-slate-200" key={area.areaCode}>
                      <td className="px-2 py-2 align-top text-sm font-medium break-words">{area.areaName}</td>
                      <td className={figureCell}>{area.before[view.list]}</td>
                      <td className={cn(figureCell, "font-bold")}>{area.after[view.list]}</td>
                      <td className={figureCell}>{area.widestBeforeKm === area.widestAfterKm ? `${area.widestAfterKm} km` : `${area.widestBeforeKm} to ${area.widestAfterKm} km`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}

          <div className="text-muted-foreground space-y-1 border-t px-4 py-3 text-xs">
            <p>A brick is in one area for every line, so moving one here moves it for the other lines too.</p>
            {view.leftOut.length > 0 ? <p>Left out, with nobody working in them or no brick on the map: {view.leftOut.join(", ")}.</p> : null}
            {view.withoutBrick > 0 ? <p>{view.withoutBrick === 1 ? "1 customer is" : `${view.withoutBrick} customers are`} in no share: the place is filed under a brick that is not on this map.</p> : null}
          </div>
        </div>
      ) : null}
    </Card>
  );
}
