"use client";

import { useEffect, useMemo, useState } from "react";

import { Card } from "@/components/ui/card";
import { readFailureMessage } from "@/lib/http/connection-words";
import {
  BUILDING_BRICK_REACH_KM,
  BUILDING_FIRST_YEAR,
  BUILDING_LAST_YEAR,
  BUILDING_SOURCE,
  BUILDING_YEARS,
  type BuildingFigures,
  type BuildingGrowthView,
  buildingCountText,
  buildingGain,
  buildingGainText,
  emptyBuildingGrowthView,
  type GrowthPeriod,
  growthPeriodLabel,
  newBuildingShare,
  periodLeaders,
  rankBricksByGain,
  satelliteHref,
  UNRANKED_REASON_TEXT,
} from "@/lib/territory-management/building-growth-rules";
import { cn } from "@/lib/utils";
import { replyMessage } from "@/lib/http/reply-words";

/**
 * "New buildings by brick" (owner, 24 Dec 2026: "which bricks gained the most buildings each year from 2016 to
 * 2023, to see where new clinics and pharmacies open"). Eight buttons name the brick that gained most in each year
 * and in all seven; pressing one ranks the list by it. The list follows the screen's own line, region and areas,
 * and with nothing picked it is the whole line.
 *
 * The table is fitted to its OWN width (the admin sidebar may be open): from 48rem (768px, `@3xl`) every year is a column, below
 * that each brick is a card carrying the same figures. Nothing is cut and nothing scrolls sideways.
 */

type Props = {
  /** The areas picked on the screen; none means the region, or the whole line. */
  areaCodes: string[];
  lineCode: string;
  regionCode: string;
};

/** How many bricks show before "Show all". */
const BRICKS_SHOWN = 25;
/** How many places with no brick are listed. */
const PLACES_SHOWN = 10;

const GAIN_YEARS = BUILDING_YEARS.slice(1);
const WHOLE = growthPeriodLabel("all");

const headCell = "px-1.5 py-2 text-xs font-bold";
const figureCell = "px-1.5 py-2 text-right align-top text-sm tabular-nums";

function gainTone(gain: number): string {
  return gain < 0 ? "text-rose-700" : "";
}

/** Every building there today, and how much of it is new. */
function AllCell({ figures }: { figures: BuildingFigures }) {
  const share = newBuildingShare(figures);
  return (
    <td className={figureCell}>
      {buildingCountText(figures.all)}
      {share != null ? <span className="text-muted-foreground block text-xs">{share}% new</span> : null}
    </td>
  );
}

/** A row of figures that is not a brick: all of Egypt, or the buildings no brick is near. */
function ReferenceRow({ figures, label }: { figures: BuildingFigures; label: string }) {
  const { counts } = figures;
  return (
    <tr className="border-t border-slate-300 bg-slate-50">
      <th className="px-2 py-2 text-left align-top text-sm font-semibold" colSpan={2} scope="row">{label}</th>
      {GAIN_YEARS.map((year) => (
        <td className={cn(figureCell, gainTone(buildingGain(counts, year)))} key={year}>{buildingGainText(buildingGain(counts, year))}</td>
      ))}
      <td className={cn(figureCell, gainTone(buildingGain(counts, "all")))}>{buildingGainText(buildingGain(counts, "all"))}</td>
      <AllCell figures={figures} />
    </tr>
  );
}

/** One brick's nine figures on a phone, the ranked one in bold. */
function PhoneFigures({ figures, period }: { figures: BuildingFigures; period: GrowthPeriod | null }) {
  const { counts } = figures;
  const share = newBuildingShare(figures);
  return (
    <dl className="mt-2 grid grid-cols-4 gap-x-2 gap-y-1.5 text-sm tabular-nums">
      {GAIN_YEARS.map((year) => (
        <div className={cn(period === year && "bg-sky-50 font-bold")} key={year}>
          <dt className="text-muted-foreground text-xs font-normal">{year}</dt>
          <dd className={gainTone(buildingGain(counts, year))}>{buildingGainText(buildingGain(counts, year))}</dd>
        </div>
      ))}
      <div className={cn("col-span-2", period === "all" && "bg-sky-50 font-bold")}>
        <dt className="text-muted-foreground text-xs font-normal">{WHOLE}</dt>
        <dd className={gainTone(buildingGain(counts, "all"))}>{buildingGainText(buildingGain(counts, "all"))}</dd>
      </div>
      <div className="col-span-2">
        <dt className="text-muted-foreground text-xs font-normal">All buildings, June {BUILDING_LAST_YEAR}</dt>
        <dd>
          {buildingCountText(figures.all)}
          {share != null ? <span className="text-muted-foreground"> ({share}% new)</span> : null}
        </dd>
      </div>
    </dl>
  );
}

export function BuildingGrowthCard({ areaCodes, lineCode, regionCode }: Props) {
  const [view, setView] = useState<BuildingGrowthView | null>(null);
  const [period, setPeriod] = useState<GrowthPeriod>("all");
  const [showAll, setShowAll] = useState(false);

  // The screen gives this card a new key per line, so `view` is always this line's.
  useEffect(() => {
    let cancelled = false;
    void fetch(`/api/territory-management/building-growth?lineCode=${encodeURIComponent(lineCode)}`)
      .then(async (response) => {
        const body = (await response.json().catch(() => null)) as (BuildingGrowthView & { error?: string }) | null;
        if (!response.ok || !body || !Array.isArray(body.bricks)) {
          throw new Error(replyMessage(body, "The new buildings could not be loaded."));
        }
        return body;
      })
      .then((next) => {
        if (!cancelled) setView(next);
      })
      .catch((cause: unknown) => {
        if (!cancelled) setView(emptyBuildingGrowthView(true, readFailureMessage(cause, "The new buildings could not be loaded.")));
      });
    return () => {
      cancelled = true;
    };
  }, [lineCode]);

  const inView = useMemo(() => {
    const areas = new Set(areaCodes);
    const kept = <T extends { areaCode: string; regionCode: string }>(brick: T) =>
      areas.size > 0 ? areas.has(brick.areaCode) : !regionCode || brick.regionCode === regionCode;
    return { bricks: (view?.bricks ?? []).filter(kept), places: (view?.places ?? []).filter(kept).slice(0, PLACES_SHOWN), unranked: (view?.unranked ?? []).filter(kept) };
  }, [areaCodes, regionCode, view]);
  const leaders = useMemo(() => periodLeaders(inView.bricks), [inView]);
  const ranked = useMemo(() => rankBricksByGain(inView.bricks, period), [inView, period]);
  const shown = showAll ? ranked : ranked.slice(0, BRICKS_SHOWN);
  const across = areaCodes.length > 0 ? "in the chosen areas" : regionCode ? "in the chosen region" : "across the whole line";

  return (
    <Card className="overflow-hidden p-0">
      <div className="space-y-1 border-b px-4 py-3">
        <h2 className="font-semibold">New buildings by brick, {WHOLE}</h2>
        <p className="text-muted-foreground text-sm">
          Buildings put up on ground that was open or nearly open in {BUILDING_FIRST_YEAR}, counted from satellite pictures, to
          show where new clinics and pharmacies are likely to open. Each year is the twelve months to 30 June, and June{" "}
          {BUILDING_LAST_YEAR} is the newest picture there is.
        </p>
      </div>

      {view == null ? (
        <p className="text-muted-foreground px-4 py-3 text-sm">Counting the buildings around every brick…</p>
      ) : view.unavailable ? (
        <p className="text-destructive px-4 py-3 text-sm">{view.note}</p>
      ) : ranked.length === 0 ? (
        <p className="text-muted-foreground px-4 py-3 text-sm">{view.note ?? "No brick here has a place on the map, so none can be ranked."}</p>
      ) : (
        <div className="@container">
          <div className="space-y-2 border-b px-4 py-3">
            <p className="text-sm font-medium">The brick that gained most each year, {across}. Press a year to rank by it.</p>
            <div className="grid grid-cols-2 gap-2 @xl:grid-cols-4">
              {leaders.map((leader) => {
                const active = leader.period === period;
                return (
                  <button
                    aria-pressed={active}
                    className={cn("border px-3 py-2 text-left text-sm transition", active ? "border-sky-700 bg-sky-50" : "border-slate-300 hover:bg-slate-50")}
                    key={leader.period}
                    onClick={() => setPeriod(leader.period)}
                    type="button"
                  >
                    <span className="block text-xs font-bold">{growthPeriodLabel(leader.period)}</span>
                    <bdi className="block text-left font-medium break-words">{leader.brick ? leader.brick.brickName : "No brick gained"}</bdi>
                    {leader.brick ? <span className="text-muted-foreground block tabular-nums">{buildingGainText(leader.gain)}</span> : null}
                  </button>
                );
              })}
            </div>
          </div>

          <table className="hidden w-full table-fixed @[48rem]:table">
            <colgroup>
              <col className="w-[5%]" />
              <col className="w-[23%]" />
              {GAIN_YEARS.map((year) => <col className="w-[7.5%]" key={year} />)}
              <col className="w-[10%]" />
              <col className="w-[9.5%]" />
            </colgroup>
            <thead>
              <tr>
                <th className={headCell} scope="col">Rank</th>
                <th className={headCell} scope="col">Brick</th>
                {GAIN_YEARS.map((year) => (
                  <th aria-sort={period === year ? "descending" : undefined} className={headCell} key={year} scope="col">{year}</th>
                ))}
                <th aria-sort={period === "all" ? "descending" : undefined} className={headCell} scope="col">{WHOLE}</th>
                <th className={headCell} scope="col">All buildings, June {BUILDING_LAST_YEAR}</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((brick, index) => (
                <tr className="border-t border-slate-200" key={brick.brickId}>
                  <td className="px-1.5 py-2 text-center align-top text-sm tabular-nums">{index + 1}</td>
                  <td className="px-2 py-2 text-left align-top text-sm break-words">
                    <bdi className="block text-left font-medium">{brick.brickName}</bdi>
                    <span className="text-muted-foreground block text-xs">
                      <bdi>{brick.areaName}</bdi> · <bdi>{brick.regionName}</bdi>
                    </span>
                  </td>
                  {GAIN_YEARS.map((year) => {
                    const gain = buildingGain(brick.counts, year);
                    return (
                      <td className={cn(figureCell, period === year && "bg-sky-50 font-bold", gainTone(gain))} key={year}>
                        {buildingGainText(gain)}
                      </td>
                    );
                  })}
                  <td className={cn(figureCell, period === "all" && "bg-sky-50 font-bold", gainTone(buildingGain(brick.counts, "all")))}>
                    {buildingGainText(buildingGain(brick.counts, "all"))}
                  </td>
                  <AllCell figures={brick} />
                </tr>
              ))}
            </tbody>
            <tfoot>
              <ReferenceRow figures={view.beyondReach} label={`In Egypt, over ${BUILDING_BRICK_REACH_KM} km from any brick`} />
              <ReferenceRow figures={view.egypt} label="All of Egypt" />
            </tfoot>
          </table>

          <ol className="divide-y divide-slate-200 @3xl:hidden">
            {shown.map((brick, index) => (
              <li className="px-4 py-3" key={brick.brickId}>
                <p className="text-sm font-medium break-words">
                  {index + 1}. <bdi>{brick.brickName}</bdi>
                </p>
                <p className="text-muted-foreground text-xs">
                  <bdi>{brick.areaName}</bdi> · <bdi>{brick.regionName}</bdi>
                </p>
                <PhoneFigures figures={brick} period={period} />
              </li>
            ))}
            <li className="bg-slate-50 px-4 py-3">
              <p className="text-sm font-semibold">In Egypt, over {BUILDING_BRICK_REACH_KM} km from any brick</p>
              <PhoneFigures figures={view.beyondReach} period={null} />
            </li>
            <li className="bg-slate-50 px-4 py-3">
              <p className="text-sm font-semibold">All of Egypt</p>
              <PhoneFigures figures={view.egypt} period={null} />
            </li>
          </ol>

          {ranked.length > BRICKS_SHOWN ? (
            <div className="border-t px-4 py-3">
              <button className="border border-slate-300 px-3 py-1.5 text-sm" onClick={() => setShowAll((current) => !current)} type="button">
                {showAll ? `Show the first ${BRICKS_SHOWN}` : `Show all ${ranked.length} bricks`}
              </button>
            </div>
          ) : null}
        </div>
      )}

      {inView.places.length > 0 ? (
        <div className="space-y-2 border-t px-4 py-3">
          <h3 className="text-sm font-semibold">Most new building with no brick within {BUILDING_BRICK_REACH_KM} km, {WHOLE}</h3>
          <ol className="divide-y divide-slate-200 text-sm">
            {inView.places.map((place, index) => (
              <li className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2" key={`${place.lat},${place.lng}`}>
                <span className="min-w-0 break-words">
                  {index + 1}. {place.km} km {place.direction} of <bdi className="font-medium">{place.nearestBrickName}</bdi>,{" "}
                  <bdi>{place.areaName}</bdi>
                </span>
                <span className="tabular-nums">
                  <strong>{buildingGainText(buildingGain(place.counts, "all"))}</strong> of {buildingCountText(place.all)} buildings{" "}
                  <a className="font-bold text-phx-accent-press underline" href={satelliteHref(place)} rel="noreferrer" target="_blank">
                    See it from above
                  </a>
                </span>
              </li>
            ))}
          </ol>
          <p className="text-muted-foreground text-sm">
            A place where one year brought half of the buildings or more is left out: that is how solar parks and greenhouses look.
          </p>
        </div>
      ) : null}

      {view && !view.unavailable && ranked.length + inView.unranked.length > 0 ? (
        <div className="text-muted-foreground space-y-2 border-t px-4 py-3 text-sm">
          <p>
            A brick has a pin on the map and no border, so each building is counted under its nearest brick, up to{" "}
            {BUILDING_BRICK_REACH_KM} km away. The count is an estimate. It leaves out building inside streets that were already
            full, where the pictures cannot tell new from old, so a district half built in {BUILDING_FIRST_YEAR} reads low, and
            rocks, solar panels or greenhouses can be read as buildings. There are no pictures of North Sinai. {BUILDING_SOURCE}
          </p>
          {inView.unranked.length > 0 ? (
            <details>
              <summary className="cursor-pointer">
                {inView.unranked.length === 1 ? "1 brick is" : `${inView.unranked.length} bricks are`} not ranked. Buildings around
                {inView.unranked.length === 1 ? " it" : " them"} count under the nearest brick that is.
              </summary>
              <ul className="mt-1 list-disc pl-5">
                {inView.unranked.map((brick) => (
                  <li key={brick.brickId}>
                    <bdi>{brick.brickName}</bdi>, <bdi>{brick.areaName}</bdi>: {UNRANKED_REASON_TEXT[brick.reason]}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}
