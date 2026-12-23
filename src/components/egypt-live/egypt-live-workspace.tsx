"use client";

/**
 * EGYPT LIVE — the company on Egypt in 3D (owner, 16 Dec 2026: "build Egypt Live in 3D with deck.gl").
 *
 * One screen in both shells. What may be drawn and what never travels: `src/lib/egypt-live/rules.ts`.
 * AM, PM and Pharmacies are three figures everywhere, never one sum; sales are value, never units.
 */

import { ChevronLeft, ChevronRight, Maximize2, Minimize2, Pause, Play } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { AreaList, PeopleOut, Swatch, perListText } from "@/components/egypt-live/egypt-live-lists";
import { EgyptLiveMap, type MapCamera } from "@/components/egypt-live/egypt-live-map";
import type { ScenePick, SceneColumn, SceneState } from "@/components/egypt-live/egypt-live-scene";
import { LABEL_CLASS, SURFACE_CLASS, achievementHex, achievementTone, chipClass, formatEgp, formatPct, formatPeriod } from "@/components/sales/target-visuals";
import { phxButtonGhostClassName, phxFieldClassName, phxLabelTextClassName } from "@/components/ui/form-tokens";
import { addDaysToDateOnly, formatDateOnly } from "@/lib/date-only";
import {
  ACHIEVEMENT_LEGEND,
  ALL_LINES,
  DAY_PLAY_SECONDS,
  EGYPT_LIVE_CAMERAS,
  EGYPT_LIVE_VIEW_LABEL,
  PEOPLE_STEPS,
  PLAY_SPEEDS,
  clockOf,
  columnShare,
  countsAt,
  perListTotalIsZero,
  playbackWindow,
  salesPeak,
  stopsByPerson,
  type EgyptLiveCell,
  type EgyptLiveDay,
  type EgyptLivePeople,
  type EgyptLiveSales,
  type EgyptLiveStop,
  type EgyptLiveView,
} from "@/lib/egypt-live/rules";
import { readFailureMessage } from "@/lib/http/connection-words";
import { MY_MAP_LAYERS, MY_MAP_LAYER_COLOUR, MY_MAP_LAYER_LABEL } from "@/lib/phoenix-crm/my-map-rules";
import { HEXAGON_OPEN_DATA_SOURCE } from "@/lib/territory-management/hexagon-rules";
import { cn } from "@/lib/utils";

const VIEWS: readonly EgyptLiveView[] = ["sales", "visits", "people"];
/** A month stays on screen this long while the months play. */
const MONTH_PLAY_MS = 2_200;
const FRAME_MS = 1000 / 30;

const ICON_BUTTON =
  "inline-flex h-10 w-10 shrink-0 items-center justify-center border border-slate-300 bg-white text-slate-700 transition hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-orange-500 disabled:pointer-events-none disabled:opacity-40";
const PLAY_BUTTON =
  "inline-flex h-10 shrink-0 items-center gap-2 border border-slate-900 bg-slate-900 px-4 text-sm font-bold text-white transition hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-orange-500 disabled:pointer-events-none disabled:opacity-40";
/** A little turned and tilted, the way every fly-to looks at a place. */
const CLOSE_LOOK = { bearing: -14, pitch: 52 };

type Loaded<T> = { data: T | null; error: string | null };

const FIGURES_FAILED = "The figures could not be loaded. Try again in a moment.";

async function readJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { cache: "no-store" });
  const body = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok || !body) throw new Error(body?.error ?? FIGURES_FAILED);
  return body;
}

function dayText(date: string): string {
  return formatDateOnly(date, "en-GB", { day: "numeric", month: "long", weekday: "long", year: "numeric" });
}

export function EgyptLiveWorkspace() {
  const [view, setView] = useState<EgyptLiveView>("sales");
  const [full, setFull] = useState(false);
  const [camera, setCamera] = useState<MapCamera | null>(null);
  /** The population laid flat under the sales or the visits. */
  const [ground, setGround] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const [sales, setSales] = useState<Loaded<EgyptLiveSales>>({ data: null, error: null });
  const [line, setLine] = useState(ALL_LINES);
  const [monthIndex, setMonthIndex] = useState(0);
  const [monthsPlaying, setMonthsPlaying] = useState(false);
  const [pickedArea, setPickedArea] = useState<string | null>(null);

  /** Null asks the server for the newest finished day. */
  const [date, setDate] = useState<string | null>(null);
  const [today, setToday] = useState<string | null>(null);
  const [day, setDay] = useState<Loaded<EgyptLiveDay>>({ data: null, error: null });
  const finishedDays = useRef(new Map<string, EgyptLiveDay>());
  const [minute, setMinute] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<(typeof PLAY_SPEEDS)[number]>(1);
  const [pickedPerson, setPickedPerson] = useState<number | null>(null);

  const [people, setPeople] = useState<Loaded<EgyptLivePeople>>({ data: null, error: null });

  const flyTo = useCallback((to: Omit<MapCamera, "nonce">) => setCamera((current) => ({ ...to, nonce: (current?.nonce ?? 0) + 1 })), []);

  // ── Loading: each view's figures the first time it is opened, then kept ────────────────────────────
  useEffect(() => {
    if (view !== "sales" || sales.data) return;
    let cancelled = false;
    readJson<EgyptLiveSales>("/api/egypt-live/sales")
      .then((data) => {
        if (cancelled) return;
        setSales({ data, error: null });
        setLine(data.months[0]?.views[0]?.line ?? ALL_LINES);
        setMonthIndex(Math.max(0, data.months.length - 1));
      })
      .catch((cause: unknown) => {
        if (!cancelled) setSales({ data: null, error: readFailureMessage(cause, FIGURES_FAILED) });
      });
    return () => {
      cancelled = true;
    };
  }, [attempt, sales.data, view]);

  const shownDate = day.data?.date ?? null;
  useEffect(() => {
    if (view !== "visits" || (shownDate !== null && (date === null || shownDate === date))) return;
    let cancelled = false;
    const kept = date ? finishedDays.current.get(date) : undefined;
    const read = kept ? Promise.resolve(kept) : readJson<EgyptLiveDay>(`/api/egypt-live/visits${date ? `?date=${date}` : ""}`);
    read
      .then((data) => {
        if (cancelled) return;
        // Today is still filling up, so it is read again each time; a finished day is kept.
        if (data.date !== data.today) finishedDays.current.set(data.date, data);
        setToday(data.today);
        setDay({ data, error: null });
        // The whole day stands drawn; Play takes it from its first visit.
        setMinute(playbackWindow(data.stops).to);
        setPickedPerson(null);
        setPlaying(false);
      })
      .catch((cause: unknown) => {
        if (!cancelled) setDay((current) => ({ data: current.data, error: readFailureMessage(cause, FIGURES_FAILED) }));
      });
    return () => {
      cancelled = true;
    };
  }, [attempt, date, shownDate, view]);

  const wantsPeople = view === "people" || ground;
  useEffect(() => {
    if (!wantsPeople || people.data) return;
    let cancelled = false;
    readJson<EgyptLivePeople>("/api/egypt-live/people")
      .then((data) => {
        if (!cancelled) setPeople({ data, error: null });
      })
      .catch((cause: unknown) => {
        if (!cancelled) setPeople({ data: null, error: readFailureMessage(cause, FIGURES_FAILED) });
      });
    return () => {
      cancelled = true;
    };
  }, [attempt, people.data, wantsPeople]);

  // ── Sales ──────────────────────────────────────────────────────────────────────────────────────────
  const months = useMemo(() => sales.data?.months ?? [], [sales.data]);
  const lastMonth = months.length - 1;
  const month = months[monthIndex] ?? null;
  const salesView = month?.views.find((entry) => entry.line === line) ?? null;
  const monthsRunning = monthsPlaying && monthIndex < lastMonth;

  useEffect(() => {
    if (!monthsRunning || view !== "sales") return;
    const timer = window.setInterval(() => setMonthIndex((current) => Math.min(lastMonth, current + 1)), MONTH_PLAY_MS);
    return () => window.clearInterval(timer);
  }, [lastMonth, monthsRunning, view]);

  const stepMonth = (by: number) => {
    setMonthsPlaying(false);
    setMonthIndex((current) => Math.max(0, Math.min(lastMonth, current + by)));
  };

  /** Every area the line ever has, in one fixed order, so a month's columns move into the next month's. */
  const salesScene = useMemo<SceneState["sales"]>(() => {
    if (!sales.data || !month) return null;
    const places = new Map<string, { at: [number, number]; name: string }>();
    for (const each of sales.data.months) {
      for (const area of each.views.find((entry) => entry.line === line)?.areas ?? []) {
        if (area.at) places.set(area.id, { at: area.at, name: area.name });
      }
    }
    const peak = salesPeak(sales.data, line);
    const now = new Map((month.views.find((entry) => entry.line === line)?.areas ?? []).map((area) => [area.id, area]));
    const when = formatPeriod(month.period);
    const columns: SceneColumn[] = [...places].map(([id, place]) => {
      const area = now.get(id);
      const tip = area
        ? `${area.name}\n${when}: ${formatEgp(area.value)}\n${area.achievement === null ? "No target" : `${formatPct(area.achievement)} of ${formatEgp(area.target)}`}`
        : `${place.name}\n${when}: no sales recorded`;
      return {
        at: place.at,
        colour: achievementHex(area?.achievement ?? null),
        id,
        name: area?.name ?? place.name,
        share: columnShare(area?.value ?? 0, peak),
        tip,
      };
    });
    return { columns, key: line, picked: pickedArea };
  }, [line, month, pickedArea, sales.data]);

  const pickArea = useCallback(
    (id: string) => {
      setPickedArea((current) => (current === id ? null : id));
      const at = salesView?.areas.find((area) => area.id === id)?.at;
      if (at) flyTo({ ...CLOSE_LOOK, center: { lat: at[1], lng: at[0] }, zoom: 9.6 });
    },
    [flyTo, salesView],
  );

  // ── A day's visits ─────────────────────────────────────────────────────────────────────────────────
  const stops = useMemo(() => day.data?.stops ?? [], [day.data]);
  const byPerson = useMemo(() => stopsByPerson(stops), [stops]);
  const span = useMemo(() => playbackWindow(stops), [stops]);
  const atEnd = minute >= span.to;
  const running = playing && !atEnd;

  useEffect(() => {
    if (!running || view !== "visits") return;
    const minutesPerMs = ((span.to - span.from) / (DAY_PLAY_SECONDS * 1000)) * speed;
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const passed = now - last;
      if (passed >= FRAME_MS) {
        last = now;
        // A tab left in the background comes back to where it was, never a jump over the hours between.
        setMinute((current) => Math.min(span.to, current + Math.min(passed, 250) * minutesPerMs));
      }
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [running, span, speed, view]);

  const visitsScene = useMemo<SceneState["visits"]>(
    () => (day.data ? { byPerson, minute, picked: pickedPerson, stops } : null),
    [byPerson, day.data, minute, pickedPerson, stops],
  );
  const soFar = useMemo(() => countsAt(stops, minute, pickedPerson), [minute, pickedPerson, stops]);

  const pickPerson = useCallback(
    (person: number) => {
      setPickedPerson((current) => (current === person ? null : person));
      const own = byPerson.get(person);
      if (!own?.length) return;
      const lat = own.reduce((sum, stop) => sum + stop.at[1], 0) / own.length;
      const lng = own.reduce((sum, stop) => sum + stop.at[0], 0) / own.length;
      flyTo({ ...CLOSE_LOOK, center: { lat, lng }, zoom: 10.8 });
    },
    [byPerson, flyTo],
  );

  const askedDate = date ?? shownDate;
  const stepDay = (by: number) => {
    if (askedDate) setDate(addDaysToDateOnly(askedDate, by));
  };

  // ── People ─────────────────────────────────────────────────────────────────────────────────────────
  const peopleFacts = useMemo(() => {
    const cells = people.data?.cells ?? [];
    let living = 0;
    let pharmacies = 0;
    let peak = 0;
    const steps = PEOPLE_STEPS.map((step) => ({ ...step, hexagons: 0, living: 0 }));
    for (const cell of cells) {
      living += cell[2];
      pharmacies += cell[3];
      peak = Math.max(peak, cell[2]);
      const step = steps.find((entry) => cell[2] < entry.upTo) ?? steps[steps.length - 1];
      step.hexagons += 1;
      step.living += cell[2];
    }
    return { living, peak, pharmacies, steps: steps.reverse() };
  }, [people.data]);
  const peopleScene = useMemo<SceneState["people"]>(
    () => (people.data && wantsPeople ? { data: people.data, flat: view !== "people", peak: peopleFacts.peak } : null),
    [people.data, peopleFacts.peak, view, wantsPeople],
  );

  const scene = useMemo(
    () => ({ people: peopleScene, sales: view === "sales" ? salesScene : null, visits: view === "visits" ? visitsScene : null }),
    [peopleScene, salesScene, view, visitsScene],
  );

  // ── Words for the tooltip, and what a press on the map picks ───────────────────────────────────────
  const names = day.data?.people;
  const stopWords = useCallback((stop: EgyptLiveStop) => `${stop.customer}\n${MY_MAP_LAYER_LABEL[stop.list]} · ${clockOf(stop.minute)}\n${names?.[stop.person] ?? ""}`, [names]);
  const personWords = useCallback((person: number) => `${names?.[person] ?? ""}\n${perListText(countsAt(stops, minute, person))}`, [minute, names, stops]);
  const cellWords = useCallback(
    (cell: EgyptLiveCell) => `${cell[2].toLocaleString("en-US")} people live here\n${cell[3] === 1 ? "1 pharmacy" : `${cell[3].toLocaleString("en-US")} pharmacies`} on the open map`,
    [],
  );
  const onPick = useCallback((pick: ScenePick) => {
    setPickedArea(pick?.kind === "area" ? pick.id : null);
    setPickedPerson(pick?.kind === "person" ? pick.person : null);
  }, []);

  // ── Full screen ────────────────────────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!full) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setFull(false);
    };
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [full]);

  const error = view === "sales" ? sales.error : view === "visits" ? day.error : people.error;
  const loading = !error && (view === "sales" ? !sales.data : view === "visits" ? !day.data || (date !== null && shownDate !== date) : !people.data);
  const notPublished = salesView?.linesNotPublished ?? [];

  return (
    <section className={cn("@container flex flex-col", full ? "fixed inset-0 z-[70] overflow-y-auto bg-white" : SURFACE_CLASS)}>
      {/* Which picture, and where to look from */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-slate-200 px-4 py-3">
        <div aria-label="What to show" className="flex flex-wrap gap-2" role="group">
          {VIEWS.map((entry) => (
            <button aria-pressed={view === entry} className={chipClass(view === entry, "portal")} key={entry} onClick={() => setView(entry)} type="button">
              {EGYPT_LIVE_VIEW_LABEL[entry]}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {EGYPT_LIVE_CAMERAS.map(({ id, label, ...look }) => (
            <button className={chipClass(false, "portal")} key={id} onClick={() => flyTo(look)} type="button">
              {label}
            </button>
          ))}
          <button aria-label={full ? "Leave full screen" : "Full screen"} className={ICON_BUTTON} onClick={() => setFull((current) => !current)} title={full ? "Leave full screen" : "Full screen"} type="button">
            {full ? <Minimize2 aria-hidden="true" className="size-4" /> : <Maximize2 aria-hidden="true" className="size-4" />}
          </button>
        </div>
      </div>

      {/* The view's own controls */}
      {view === "sales" && months.length > 0 ? (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3 border-b border-slate-200 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              className={PLAY_BUTTON}
              disabled={months.length < 2}
              onClick={() => {
                if (monthIndex >= lastMonth) setMonthIndex(0);
                setMonthsPlaying(!monthsRunning);
              }}
              type="button"
            >
              {monthsRunning ? <Pause aria-hidden="true" className="size-4" /> : <Play aria-hidden="true" className="size-4" />}
              {monthsRunning ? "Pause" : "Play the months"}
            </button>
            <div className="flex items-center gap-2">
              <button aria-label="Month before" className={ICON_BUTTON} disabled={monthIndex === 0} onClick={() => stepMonth(-1)} type="button">
                <ChevronLeft aria-hidden="true" className="size-4" />
              </button>
              <span className="min-w-20 text-center text-sm font-black text-slate-900">{formatPeriod(month?.period ?? null)}</span>
              <button aria-label="Month after" className={ICON_BUTTON} disabled={monthIndex >= lastMonth} onClick={() => stepMonth(1)} type="button">
                <ChevronRight aria-hidden="true" className="size-4" />
              </button>
            </div>
          </div>
          {month && month.views.length > 1 ? (
            <div aria-label="Line" className="flex flex-wrap gap-2" role="group">
              {month.views.map((entry) => (
                <button
                  aria-pressed={line === entry.line}
                  className={chipClass(line === entry.line, "portal")}
                  key={entry.line}
                  onClick={() => {
                    setLine(entry.line);
                    setPickedArea(null);
                  }}
                  type="button"
                >
                  {entry.lineLabel}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {view === "visits" ? (
        <div className="space-y-3 border-b border-slate-200 px-4 py-3">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
            <div className="flex items-center gap-2">
              <button aria-label="Day before" className={ICON_BUTTON} disabled={!askedDate} onClick={() => stepDay(-1)} type="button">
                <ChevronLeft aria-hidden="true" className="size-4" />
              </button>
              <input
                aria-label="Day"
                className={cn(phxFieldClassName, "w-40")}
                max={today ?? undefined}
                onChange={(event) => {
                  if (event.target.value) setDate(event.target.value);
                }}
                type="date"
                value={askedDate ?? ""}
              />
              <button aria-label="Day after" className={ICON_BUTTON} disabled={!askedDate || !today || askedDate >= today} onClick={() => stepDay(1)} type="button">
                <ChevronRight aria-hidden="true" className="size-4" />
              </button>
            </div>
            <div aria-label="Speed" className="flex items-center gap-2" role="group">
              <span className={phxLabelTextClassName}>Speed</span>
              {PLAY_SPEEDS.map((entry) => (
                <button aria-pressed={speed === entry} className={chipClass(speed === entry, "portal")} key={entry} onClick={() => setSpeed(entry)} type="button">
                  {entry}×
                </button>
              ))}
            </div>
          </div>
          {stops.length > 0 ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <button
                className={PLAY_BUTTON}
                onClick={() => {
                  if (atEnd) setMinute(span.from);
                  setPlaying(!running);
                }}
                type="button"
              >
                {running ? <Pause aria-hidden="true" className="size-4" /> : <Play aria-hidden="true" className="size-4" />}
                {running ? "Pause" : "Play the day"}
              </button>
              <span className="w-12 shrink-0 text-sm font-black tabular-nums text-slate-900">{clockOf(minute)}</span>
              <div className="min-w-40 flex-1">
                <input
                  aria-label="Time of the day"
                  aria-valuetext={clockOf(minute)}
                  className="block w-full accent-orange-600"
                  max={span.to}
                  min={span.from}
                  onChange={(event) => {
                    setPlaying(false);
                    setMinute(Number(event.target.value));
                  }}
                  step={1}
                  type="range"
                  value={minute}
                />
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* The map and its list */}
      <div className={cn("grid min-h-0 grid-cols-[minmax(0,1fr)] @4xl:grid-cols-[minmax(0,1fr)_20rem]", full && "@4xl:flex-1")}>
        <div className="relative min-h-0">
          <EgyptLiveMap
            camera={camera}
            cellWords={cellWords}
            className={full ? "h-[60vh] @4xl:h-full" : "h-[26rem] @4xl:h-[40rem]"}
            onPick={onPick}
            personWords={personWords}
            state={scene}
            stopWords={stopWords}
          />
          {error ? (
            <div className="absolute inset-x-4 bottom-4 z-10 flex flex-wrap items-center justify-between gap-3 border border-rose-200 bg-white px-4 py-3" role="alert">
              <p className="text-sm font-semibold text-rose-700">{error}</p>
              <button className={phxButtonGhostClassName} onClick={() => setAttempt((current) => current + 1)} type="button">
                Try again
              </button>
            </div>
          ) : loading ? (
            <p className="absolute bottom-4 left-14 z-10 border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-600" role="status">
              {view === "sales" ? "Reading the published closings…" : view === "visits" ? "Reading the day's visits…" : "Reading the population…"}
            </p>
          ) : null}
        </div>

        <aside className={cn("flex min-h-0 flex-col border-t border-slate-200 bg-white @4xl:border-l @4xl:border-t-0", !full && "@4xl:h-[40rem]")}>
          {view === "sales" && salesView ? (
            <>
              <div className="border-b border-slate-200 px-4 py-3">
                <p className={LABEL_CLASS}>
                  {salesView.lineLabel} · {formatPeriod(month?.period ?? null)}
                </p>
                <p className="mt-1 text-2xl font-black tabular-nums text-slate-900">{formatEgp(salesView.total.value)}</p>
                <p className={cn("text-sm font-bold", achievementTone(salesView.total.achievement))}>
                  {salesView.total.achievement === null ? "No target" : `${formatPct(salesView.total.achievement)} of ${formatEgp(salesView.total.target)}`}
                </p>
                {salesView.withoutArea !== 0 ? <p className="mt-1 text-xs text-slate-500">{formatEgp(salesView.withoutArea)} of it belongs to no area, so no column shows it.</p> : null}
                {notPublished.length > 0 ? <p className="mt-1 text-xs text-slate-500">Not published for this month: {notPublished.join(", ")}.</p> : null}
              </div>
              <div className="min-h-0 @4xl:flex-1 @4xl:overflow-y-auto">
                <AreaList onPick={pickArea} picked={pickedArea} view={salesView} />
              </div>
            </>
          ) : null}

          {view === "sales" && sales.data && months.length === 0 ? (
            <p className="px-4 py-4 text-sm text-slate-600">No published closing reaches your account yet, so there is nothing to draw here.</p>
          ) : null}

          {view === "visits" && day.data ? (
            <>
              <div className="border-b border-slate-200 px-4 py-3">
                <p className={LABEL_CLASS}>{dayText(day.data.date)}</p>
                <div className="mt-2 grid grid-cols-3 gap-2">
                  {MY_MAP_LAYERS.map((list) => (
                    <div key={list}>
                      <p className="text-2xl font-black tabular-nums" style={{ color: MY_MAP_LAYER_COLOUR[list] }}>
                        {soFar[list].toLocaleString("en-US")}
                      </p>
                      <p className="text-xs font-bold text-slate-600">{MY_MAP_LAYER_LABEL[list]}</p>
                    </div>
                  ))}
                </div>
                <p className="mt-2 text-xs text-slate-500">
                  {pickedPerson !== null
                    ? `${day.data.people[pickedPerson] ?? ""}, by ${clockOf(minute)}.`
                    : `Visits on the map by ${clockOf(minute)}. ${day.data.people.length.toLocaleString("en-US")} people were in the field that day.`}
                  {pickedPerson !== null || perListTotalIsZero(day.data.withoutPin) ? "" : ` Also made, with no saved place to draw: ${perListText(day.data.withoutPin)}.`}
                </p>
              </div>
              <div className="min-h-0 @4xl:flex-1 @4xl:overflow-y-auto">
                {day.data.people.length > 0 ? (
                  <PeopleOut day={day.data} minute={Math.ceil(minute / 5) * 5} onPick={pickPerson} picked={pickedPerson} />
                ) : (
                  <p className="px-4 py-4 text-sm text-slate-600">No visit is recorded for this day.</p>
                )}
              </div>
            </>
          ) : null}

          {view === "people" && people.data ? (
            <div className="px-4 py-3">
              <p className={LABEL_CLASS}>Living in Egypt</p>
              <p className="mt-1 text-2xl font-black tabular-nums text-slate-900">{(peopleFacts.living / 1_000_000).toFixed(1)} million</p>
              <p className="text-sm text-slate-600">{peopleFacts.pharmacies.toLocaleString("en-US")} pharmacies on the open map</p>
              <p className={cn(LABEL_CLASS, "mt-4")}>People in one hexagon</p>
              <ul className="mt-1 divide-y divide-slate-100">
                {peopleFacts.steps.map((step) => (
                  <li className="py-2.5" key={step.label}>
                    <span className="flex items-center justify-between gap-3 text-sm font-bold text-slate-900">
                      <Swatch colour={step.colour} label={step.label} />
                      <span className="tabular-nums">{(step.living / 1_000_000).toFixed(1)} million</span>
                    </span>
                    <span className="mt-0.5 block text-xs text-slate-500">in {step.hexagons.toLocaleString("en-US")} hexagons</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </aside>
      </div>

      {/* What the picture means */}
      <div className="space-y-2 border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
        {view !== "people" ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {view === "sales"
              ? ACHIEVEMENT_LEGEND.map((step) => <Swatch colour={achievementHex(step.sample)} key={step.label} label={step.label} />)
              : MY_MAP_LAYERS.map((list) => <Swatch colour={MY_MAP_LAYER_COLOUR[list]} key={list} label={MY_MAP_LAYER_LABEL[list]} />)}
            <button aria-pressed={ground} className={chipClass(ground, "portal")} onClick={() => setGround((current) => !current)} type="button">
              Show where people live
            </button>
          </div>
        ) : null}
        <p>
          {view === "sales"
            ? "A column is an area's published sales value, coloured by its achievement. Every month of a line is drawn to the same height scale."
            : view === "visits"
              ? "A visit is drawn at the customer's confirmed place, a pharmacy at its saved location. The lines between visits are straight, not the road taken."
              : "A hexagon is about 5 km². Its height grows with the square root of the people in it, so a small town still shows beside Cairo."}
          {wantsPeople ? ` ${HEXAGON_OPEN_DATA_SOURCE.Population}` : ""}
          {view === "people" ? ` ${HEXAGON_OPEN_DATA_SOURCE.OpenPharmacies}` : ""}
          {ground && view !== "people" && people.error ? ` ${people.error}` : ""}
        </p>
        <p>To tilt and turn the map, drag with the right mouse button, or with two fingers on a phone.</p>
      </div>
    </section>
  );
}
