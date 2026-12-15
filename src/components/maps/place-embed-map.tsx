"use client";

import { Map as MapIcon } from "lucide-react";
import { useState } from "react";

import { placeEmbedUrl } from "@/lib/maps/place-embed";

/**
 * "Show map": one place on Google's own map, read-only, opened on demand so a page with many places
 * loads no map until asked (src/lib/maps/place-embed.ts). Nothing renders without a point or a key.
 */
export function PlaceEmbedMap({ label, lat, lon }: { label: string; lat: number | null | undefined; lon: number | null | undefined }) {
  const [open, setOpen] = useState(false);
  const src = placeEmbedUrl(lat, lon, process.env.NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY);
  if (!src) return null;
  return (
    <div className="mt-2">
      <button
        aria-expanded={open}
        className="inline-flex items-center gap-1.5 text-xs font-bold text-orange-700 hover:text-orange-900"
        onClick={() => setOpen((value) => !value)}
        type="button"
      >
        <MapIcon aria-hidden className="h-3.5 w-3.5" />
        {open ? "Hide map" : "Show map"}
      </button>
      {open ? (
        <iframe
          allowFullScreen
          className="mt-2 block h-64 w-full border border-slate-200 sm:h-72"
          loading="lazy"
          referrerPolicy="strict-origin-when-cross-origin"
          src={src}
          title={`Map: ${label}`}
        />
      ) : null}
    </div>
  );
}
