"use client";

/** Prospection — one place as its card and its row draw it: what it is, how to call it, how to reach it. */

import { Phone, Plus, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { DirectionsLink } from "@/components/phoenix-crm/directions-link";
import {
  CrmButton,
  CrmCard,
  CrmCardsOnPhone,
  CrmEmpty,
  CrmPill,
  CrmShowMore,
  CrmTable,
  crmTdClassName,
  crmThClassName,
} from "@/components/phoenix-crm/ui";
import { holdProspect } from "@/components/prospection/use-prospect-hand-off";
import { prospectAddHref } from "@/lib/prospection/hand-off";
import type { ProspectKind } from "@/lib/prospection/open-places";
import { phoneText, PROSPECT_KIND_COLOUR, PROSPECT_KIND_ONE, type Prospect } from "@/lib/prospection/rules";
import { directionsUrl } from "@/lib/phoenix-crm/directions";
import { cn } from "@/lib/utils";

const PAGE = 25;

/** `PROSPECT_KIND_COLOUR` written out, so the dark theme leaves it alone. */
const KIND_ACCENT: Record<ProspectKind, string> = { clinic: "border-l-[#86198f]", doctor: "border-l-[#2563eb]", hospital: "border-l-[#d97706]" };

export function KindTag({ kind }: { kind: ProspectKind }) {
  return (
    <>
      <span aria-hidden className="phx-light-island inline-block h-2.5 w-2.5 shrink-0 self-center" style={{ backgroundColor: PROSPECT_KIND_COLOUR[kind] }} />
      <CrmPill tone="info">{PROSPECT_KIND_ONE[kind]}</CrmPill>
    </>
  );
}

function specialityText(place: Prospect): string | null {
  return place.speciality ?? (place.kind === "hospital" ? null : "Speciality not stated");
}

function CallLink({ place }: { place: Prospect }) {
  if (!place.phone) return null;
  return (
    <a
      aria-label={`Call ${place.name}`}
      className="inline-flex min-h-10 min-w-0 items-center justify-center gap-1.5 rounded-none border border-slate-200 bg-white px-3 py-1.5 text-xs font-black tabular-nums text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 md:min-h-9"
      href={`tel:${place.phone}`}
    >
      <Phone aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
      {phoneText(place.phone)}
    </a>
  );
}

/** Opens the List's own "Add new customer" on this place's name; nothing is filed until he saves it at the door. */
function AddLink({ addTo, place, quiet = false }: { addTo: string | null; place: Prospect; quiet?: boolean }) {
  if (!addTo) return null;
  return (
    <Link
      aria-label={`Add ${place.name} to my List`}
      className={cn(
        "inline-flex min-h-10 min-w-0 items-center justify-center gap-1.5 rounded-none border px-3 py-1.5 text-xs font-black transition md:min-h-9",
        quiet ? "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50" : "border-orange-600 bg-orange-600 text-white hover:bg-orange-700",
      )}
      href={prospectAddHref(place.id)}
      onClick={() => holdProspect({ id: place.id, kind: place.kind, name: place.name, seatId: addTo, speciality: place.speciality })}
      prefetch={false}
    >
      <Plus aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
      Add to my List
    </Link>
  );
}

/** Where it is, as the map words it: Arabic and English mixed, each part in its own direction. */
function Where({ place }: { place: Prospect }) {
  return (
    <>
      {place.address ? (
        <span className="block break-words">
          <bdi>{place.address}</bdi>
        </span>
      ) : null}
      {place.brick ? (
        <span className="block break-words">
          Brick: <bdi>{place.brick}</bdi>
        </span>
      ) : null}
      {place.area ? <span className="block break-words">{`Area: ${place.area}`}</span> : null}
    </>
  );
}

/** `addTo`: the reader's own territory, or null where he adds nobody (a manager, the admin page). */
export function ProspectCard({ addTo, onClose, place }: { addTo: string | null; onClose: () => void; place: Prospect }) {
  return (
    <div className="border border-l-0 border-slate-200">
      <CrmCard
        accent={KIND_ACCENT[place.kind]}
        actions={
          <>
            <AddLink addTo={addTo} place={place} />
            <CallLink place={place} />
            <DirectionsLink customerName={place.name} href={directionsUrl(place)} />
            <CrmButton onClick={onClose} size="sm" variant="ghost">
              <X aria-hidden className="h-4 w-4" />
              Close
            </CrmButton>
          </>
        }
        meta={
          <>
            {specialityText(place)}
            <Where place={place} />
            {place.phone ? null : <span className="block">No phone number on the map</span>}
          </>
        }
        status={<KindTag kind={place.kind} />}
        title={<bdi>{place.name}</bdi>}
      />
    </div>
  );
}

export function ProspectList({ addTo, onShow, places }: { addTo: string | null; onShow: (id: string) => void; places: readonly Prospect[] }) {
  const [shown, setShown] = useState(PAGE);
  if (places.length === 0) return <CrmEmpty message="Move the map, or change what it shows, to list the places there." title="No place in this part of the map" />;
  const page = places.slice(0, shown);
  const show = (place: Prospect) => (
    <CrmButton onClick={() => onShow(place.id)} size="sm">
      Show on map
    </CrmButton>
  );
  return (
    <div className="min-w-0">
      <CrmCardsOnPhone>
        {page.map((place) => (
          <CrmCard
            accent={KIND_ACCENT[place.kind]}
            actions={
              <>
                <AddLink addTo={addTo} place={place} quiet />
                <CallLink place={place} />
                <DirectionsLink customerName={place.name} href={directionsUrl(place)} />
                {show(place)}
              </>
            }
            key={place.id}
            meta={
              <>
                {specialityText(place)}
                <Where place={place} />
              </>
            }
            status={<KindTag kind={place.kind} />}
            title={<bdi>{place.name}</bdi>}
          />
        ))}
      </CrmCardsOnPhone>
      <CrmTable columns={["30%", "15%", "25%", "30%"]}>
        <thead>
          <tr>
            <th className={crmThClassName}>Name</th>
            <th className={crmThClassName}>Speciality</th>
            <th className={crmThClassName}>Where</th>
            <th className={crmThClassName}>Reach it</th>
          </tr>
        </thead>
        <tbody>
          {page.map((place) => (
            <tr key={place.id}>
              <td className={crmTdClassName}>
                <p className="break-words font-black text-slate-950">
                  <bdi>{place.name}</bdi>
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-1">
                  <KindTag kind={place.kind} />
                </div>
              </td>
              <td className={crmTdClassName}>{specialityText(place) ?? "General hospital"}</td>
              <td className={crmTdClassName}>
                <Where place={place} />
              </td>
              <td className={crmTdClassName}>
                <div className="flex flex-wrap gap-1.5">
                  <AddLink addTo={addTo} place={place} quiet />
                  <CallLink place={place} />
                  <DirectionsLink customerName={place.name} href={directionsUrl(place)} />
                  {show(place)}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </CrmTable>
      <CrmShowMore left={places.length - page.length} onMore={() => setShown((current) => current + PAGE)} page={PAGE} />
    </div>
  );
}
