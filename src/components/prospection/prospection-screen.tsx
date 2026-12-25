"use client";

/**
 * Prospection — the map a rep opens to find somebody new: the hospitals, clinics and doctors of his own area that are
 * on none of our reps' lists (owner, 25 Dec 2026). Rules and sources: `src/lib/prospection/rules.ts`.
 *
 * Everything of the territory arrives once, so a filter never waits on the server; only choosing another territory
 * asks again. The map is My map's own canvas, so "Where I am" is drawn on this screen and sent nowhere.
 *
 * 🔴 IT IS HELP, NEVER A TASK. No count of places not visited, no target, nothing sent and nothing recorded.
 */

import { ListPlus, RotateCcw } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";

import { countText, plural } from "@/components/phoenix-crm/format";
import { MyMapCanvas, type DrawnPin, type MapView } from "@/components/phoenix-crm/my-map/my-map-canvas";
import { CrmBlock, CrmButton, CrmEmpty, CrmField, CrmNote, CrmPanel, CrmSearchField, CrmSelect } from "@/components/phoenix-crm/ui";
import { ProspectCard, ProspectList } from "@/components/prospection/prospect-parts";
import { PHOENIX_CRM_PORTAL_BASE } from "@/lib/phoenix-crm/modules";
import { insideBounds } from "@/lib/phoenix-crm/my-map-geometry";
import { compareMyMapNames } from "@/lib/phoenix-crm/my-map-rules";
import { foldPlaceName, type ProspectKind } from "@/lib/prospection/open-places";
import { PROSPECT_KIND_COLOUR, PROSPECT_KIND_LABEL, PROSPECT_KINDS, releaseMonth, type Prospect, type ProspectionView } from "@/lib/prospection/rules";
import { cn } from "@/lib/utils";

const SEARCH_SETTLES_AFTER_MS = 250;
const LINE = "line";
const EVERY = "every";
const UNSTATED = "unstated";

const WHY_EMPTY: Record<NonNullable<ProspectionView["unavailable"]>, { message: string; title: string }> = {
  map: { message: "The places did not load, so nothing is drawn rather than an empty map. Refresh in a minute.", title: "Prospection could not be read just now" },
  no_area: { message: "This territory has no brick with a place on the map yet, so Phoenix cannot tell which places are in it.", title: "This territory has no area on the map" },
  no_territory: { message: "The map opens for a territory. Yours appears here as soon as one is given to you.", title: "No territory yet" },
};

function speaksTo(place: Prospect, speciality: string): boolean {
  if (speciality === EVERY || place.kind === "hospital") return true;
  if (speciality === LINE) return place.fits;
  return speciality === UNSTATED ? place.speciality === null : place.speciality === speciality;
}

export function ProspectionScreen({ canAdd, view }: { canAdd: boolean; view: ProspectionView }) {
  const router = useRouter();
  const pathname = usePathname();
  const [changing, startChange] = useTransition();
  const [kinds, setKinds] = useState<ReadonlySet<ProspectKind>>(() => new Set(PROSPECT_KINDS));
  const [speciality, setSpeciality] = useState(LINE);
  const [query, setQuery] = useState("");
  const [settled, setSettled] = useState("");
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [focus, setFocus] = useState<{ id: string; lat: number; lon: number; nonce: number } | null>(null);
  const [mapView, setMapView] = useState<MapView | null>(null);
  const mapTop = useRef<HTMLDivElement | null>(null);
  const card = useRef<HTMLDivElement | null>(null);
  const scrollToCard = useRef(false);
  const nonce = useRef(0);
  const needle = foldPlaceName(settled);

  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(query), SEARCH_SETTLES_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (!pickedId || !scrollToCard.current) return;
    scrollToCard.current = false;
    card.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [pickedId]);

  const specialities = useMemo(() => {
    const counts = new Map<string, number>();
    for (const place of view.places) if (place.speciality) counts.set(place.speciality, (counts.get(place.speciality) ?? 0) + 1);
    return [...counts].sort((left, right) => left[0].localeCompare(right[0], "en"));
  }, [view.places]);
  const unstated = useMemo(() => view.places.filter((place) => place.kind !== "hospital" && !place.speciality).length, [view.places]);

  const searchable = useMemo(() => new Map(view.places.map((place) => [place.id, foldPlaceName([place.name, place.address, place.brick].filter(Boolean).join(" "))])), [view.places]);
  const beforeKinds = useMemo(
    () => view.places.filter((place) => speaksTo(place, speciality) && (!needle || (searchable.get(place.id) ?? "").includes(needle))),
    [needle, searchable, speciality, view.places],
  );
  const shown = useMemo(() => beforeKinds.filter((place) => kinds.has(place.kind)), [beforeKinds, kinds]);
  const drawn = useMemo<DrawnPin[]>(
    () => shown.map((place) => ({ fill: PROSPECT_KIND_COLOUR[place.kind], hollow: false, id: place.id, isNew: false, lat: place.lat, lon: place.lon, planned: false, title: place.name })),
    [shown],
  );
  const listed = useMemo(
    () => [...(needle || !mapView ? shown : shown.filter((place) => insideBounds(place, mapView.bounds)))].sort((left, right) => compareMyMapNames(left.name, right.name)),
    [mapView, needle, shown],
  );
  const fitKey = JSON.stringify([view.seatId, [...kinds].sort(), speciality, needle]);
  const picked = pickedId ? shown.find((place) => place.id === pickedId) ?? null : null;
  const filtered = kinds.size !== PROSPECT_KINDS.length || speciality !== LINE || query.trim() !== "";

  const showEverything = () => {
    setKinds(new Set(PROSPECT_KINDS));
    setSpeciality(LINE);
    setQuery("");
    setSettled("");
  };
  const toggle = (kind: ProspectKind) =>
    setKinds((current) => {
      const next = new Set(current);
      if (!next.delete(kind)) next.add(kind);
      return next;
    });
  const showOnMap = (id: string) => {
    const place = view.places.find((candidate) => candidate.id === id);
    if (!place) return;
    nonce.current += 1;
    setPickedId(id);
    setFocus({ id, lat: place.lat, lon: place.lon, nonce: nonce.current });
    mapTop.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const territoryPicker =
    view.territories.length > 1 ? (
      <CrmField htmlFor="prospection-territory" label="Territory">
        <CrmSelect
          disabled={changing}
          id="prospection-territory"
          onChange={(event) => {
            const seatId = event.target.value;
            setPickedId(null);
            startChange(() => router.push(`${pathname}?territory=${encodeURIComponent(seatId)}`));
          }}
          value={view.seatId ?? ""}
        >
          {view.territories.map((territory) => (
            <option key={territory.seatId} value={territory.seatId}>
              {[territory.name, territory.people].filter(Boolean).join(" · ")}
            </option>
          ))}
        </CrmSelect>
      </CrmField>
    ) : null;
  const here = view.territories.find((territory) => territory.seatId === view.seatId);

  if (view.unavailable || view.places.length === 0) {
    const why = view.unavailable ? WHY_EMPTY[view.unavailable] : { message: "The free map knows no hospital, clinic or doctor here that is not on our reps' lists already.", title: "Nobody new on the map in this area" };
    return (
      <CrmPanel eyebrow="Prospection" title={here?.name ?? "Your area"}>
        {territoryPicker ? <CrmBlock>{territoryPicker}</CrmBlock> : null}
        <CrmEmpty message={why.message} title={why.title} />
      </CrmPanel>
    );
  }

  return (
    <div aria-busy={changing} className={cn("grid min-w-0 gap-4", changing && "opacity-60")}>
      <CrmPanel
        actions={
          canAdd ? (
            <Link
              className="inline-flex min-h-10 min-w-0 items-center justify-center gap-1.5 rounded-none border border-slate-200 bg-white px-3 py-1.5 text-xs font-black text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 md:min-h-9"
              href={`${PHOENIX_CRM_PORTAL_BASE}/list`}
            >
              <ListPlus aria-hidden="true" className="h-4 w-4 shrink-0" />
              Open my List
            </Link>
          ) : null
        }
        description={canAdd ? "Tap a pin to call or get directions. When you have met them, press Add new customer on your List." : "Tap a pin to call or get directions."}
        eyebrow="Prospection"
        title={here?.name ?? "Your area"}
      >
        <CrmBlock
          actions={
            filtered ? (
              <CrmButton onClick={showEverything} size="sm" variant="ghost">
                <RotateCcw aria-hidden className="h-4 w-4" />
                Show everything
              </CrmButton>
            ) : null
          }
          title="What the map shows"
        >
          <div className="grid min-w-0 gap-3">
            <div aria-label="Kinds on the map" className="grid grid-cols-1 gap-1.5 sm:grid-cols-3" role="group">
              {PROSPECT_KINDS.map((kind) => {
                const on = kinds.has(kind);
                const count = beforeKinds.filter((place) => place.kind === kind).length;
                return (
                  <button
                    aria-pressed={on}
                    className={cn(
                      "flex min-h-11 min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 rounded-none border px-3 py-2 text-left text-sm font-black transition",
                      on ? "border-slate-900 bg-white text-slate-950" : "border-slate-200 bg-slate-50 text-slate-500 hover:border-slate-300",
                    )}
                    key={kind}
                    onClick={() => toggle(kind)}
                    type="button"
                  >
                    <span
                      aria-hidden
                      className="phx-light-island inline-block h-3.5 w-3.5 shrink-0 border-2 border-white"
                      style={{ backgroundColor: on ? PROSPECT_KIND_COLOUR[kind] : "#e2e8f0", outline: "1px solid #cbd5e1" }}
                    />
                    <span className="min-w-0 flex-1 break-words">{PROSPECT_KIND_LABEL[kind]}</span>
                    <span className="break-words text-xs font-semibold text-slate-500">{on ? countText(count) : "Hidden"}</span>
                  </button>
                );
              })}
            </div>
            <div className={cn("grid min-w-0 gap-3 sm:grid-cols-2", territoryPicker && "lg:grid-cols-3")}>
              <CrmSearchField id="prospection-search" label="Find a place" onChange={setQuery} placeholder="Name, street or brick" value={query} />
              <CrmField htmlFor="prospection-speciality" label="Speciality">
                <CrmSelect id="prospection-speciality" onChange={(event) => setSpeciality(event.target.value)} value={speciality}>
                  <option value={LINE}>{view.lineName ? `What ${view.lineName} visits` : "What the line visits"}</option>
                  <option value={EVERY}>Every speciality</option>
                  {specialities.map(([name, count]) => (
                    <option key={name} value={name}>{`${name} (${countText(count)})`}</option>
                  ))}
                  {unstated > 0 ? <option value={UNSTATED}>{`Speciality not stated (${countText(unstated)})`}</option> : null}
                </CrmSelect>
              </CrmField>
              {territoryPicker}
            </div>
          </div>
        </CrmBlock>

        <CrmBlock className="border-t border-slate-100">
          <div className="min-w-0 scroll-mt-4" ref={mapTop}>
            {shown.length === 0 ? (
              <CrmNote className="mb-3" tone="neutral" title="No place matches what is picked">
                Clear the search, choose Every speciality, or turn a kind back on.
              </CrmNote>
            ) : null}
            <MyMapCanvas
              failedWords="The map could not load. The list below still holds every place."
              fitKey={fitKey}
              focus={focus}
              onPick={(id) => {
                scrollToCard.current = id !== null;
                setPickedId(id);
              }}
              onView={setMapView}
              pickedId={pickedId}
              pins={drawn}
            />
            {picked ? (
              <div className="mt-3 min-w-0 scroll-mt-4" ref={card}>
                <ProspectCard onClose={() => setPickedId(null)} place={picked} />
              </div>
            ) : null}
            <div className="mt-3 space-y-1 border-t border-slate-100 pt-3 text-xs font-semibold leading-5 text-slate-600">
              <p>These come from a free public map, not from Phoenix, so call before you go. A pin can be a street away, and a clinic may have moved or closed.</p>
              {view.onOurLists > 0 ? <p>{`${plural(view.onOurLists, "place", "places")} already on our reps' lists ${view.onOurLists === 1 ? "is" : "are"} left out. One written another way can still show.`}</p> : null}
              <p>
                <a className="underline underline-offset-2" href="https://overturemaps.org" rel="noopener noreferrer" target="_blank">
                  © Overture Maps Foundation
                </a>
                {view.release ? `, map of ${releaseMonth(view.release)}` : null}
              </p>
            </div>
          </div>
        </CrmBlock>
      </CrmPanel>

      <CrmPanel
        description={needle ? "Every place matching the search." : "The places in the part of the map on screen. Move or zoom the map and the list follows."}
        title={needle ? "Places matching the search" : "Places on this part of the map"}
      >
        <ProspectList key={fitKey} onShow={showOnMap} places={listed} />
      </CrmPanel>
    </div>
  );
}
