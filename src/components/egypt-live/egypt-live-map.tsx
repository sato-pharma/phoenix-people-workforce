"use client";

/**
 * Egypt Live's map box: the one map engine, tilted, with the deck.gl drawing over it. It holds one map for the
 * life of the box and redraws only the drawing, so a month, a day or a minute never reloads a street.
 */

import { useEffect, useRef, useState } from "react";

import type { EgyptScene, ScenePick, SceneState } from "@/components/egypt-live/egypt-live-scene";
import { EGYPT_LIVE_CAMERAS, cameraZoomOffset, type EgyptLiveCell, type EgyptLiveStop } from "@/lib/egypt-live/rules";
import type { GoogleMapHandle, MapCameraView } from "@/lib/google-maps/browser";
import { readFailureMessage } from "@/lib/http/connection-words";
import { loadOpenMap } from "@/lib/maps/open-map";

type LiveMap = GoogleMapHandle & {
  addListener?(eventName: string, handler: () => void): unknown;
  getZoom?(): number;
};

export type MapCamera = MapCameraView & { nonce: number };

/** The tallest column as a share of the box's height, inside limits that read well on a phone and on a wall screen. */
function tallestFor(element: HTMLElement): number {
  return Math.max(120, Math.min(260, element.clientHeight * 0.34));
}

export function EgyptLiveMap({
  camera,
  cellWords,
  className,
  onPick,
  personWords,
  state,
  stopWords,
}: {
  /** Where to fly; a new `nonce` flies again, even to the same place. */
  camera: MapCamera | null;
  cellWords: (cell: EgyptLiveCell) => string;
  className: string;
  onPick: (pick: ScenePick) => void;
  personWords: (person: number) => string;
  state: Omit<SceneState, "zoom" | "tallest">;
  stopWords: (stop: EgyptLiveStop) => string;
}) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LiveMap | null>(null);
  const sceneRef = useRef<EgyptScene | null>(null);
  const handlers = useRef({ cellWords, onPick, personWords, stopWords });
  const [ready, setReady] = useState(false);
  const [zoom, setZoom] = useState(EGYPT_LIVE_CAMERAS[0].zoom);
  const [tallest, setTallest] = useState(190);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    handlers.current = { cellWords, onPick, personWords, stopWords };
  }, [cellWords, onPick, personWords, stopWords]);

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    let cancelled = false;
    let overlay: { remove(): void } | null = null;
    let map: LiveMap | null = null;
    const measure = new ResizeObserver(() => setTallest(tallestFor(box)));
    measure.observe(box);
    void Promise.all([loadOpenMap(), import("./egypt-live-scene")])
      .then(([maps, { createEgyptScene }]) => {
        if (cancelled || !maps.Map) return;
        const home = EGYPT_LIVE_CAMERAS[0];
        const openAt = home.zoom + cameraZoomOffset(box.clientWidth, box.clientHeight);
        const live = new maps.Map(box, { center: home.center, heading: home.bearing, threeD: true, tilt: home.pitch, zoom: openAt }) as LiveMap;
        const scene = createEgyptScene({
          cellWords: (cell) => handlers.current.cellWords(cell),
          onPick: (pick) => handlers.current.onPick(pick),
          personWords: (person) => handlers.current.personWords(person),
          stopWords: (stop) => handlers.current.stopWords(stop),
        });
        overlay = live.addOverlay?.(scene.overlay) ?? null;
        live.addListener?.("zoom", () => {
          const next = live.getZoom?.();
          // Redrawn in small steps: a tenth of a zoom level is finer than an eye follows.
          if (typeof next === "number") setZoom(Math.round(next * 10) / 10);
        });
        map = live;
        mapRef.current = live;
        sceneRef.current = scene;
        setZoom(openAt);
        setReady(true);
      })
      .catch((cause: unknown) => {
        if (!cancelled) setError(readFailureMessage(cause, "The map could not be drawn."));
      });
    return () => {
      cancelled = true;
      measure.disconnect();
      overlay?.remove();
      map?.release?.();
      mapRef.current = null;
      sceneRef.current = null;
    };
  }, []);

  const { people, sales, visits } = state;
  useEffect(() => {
    if (ready) sceneRef.current?.draw({ people, sales, tallest, visits, zoom });
  }, [people, ready, sales, tallest, visits, zoom]);

  useEffect(() => {
    const box = boxRef.current;
    if (!ready || !camera || !box) return;
    // On a phone the list is under the map: a name pressed there brings the map back to the eye.
    if (box.clientWidth < 640) box.scrollIntoView({ behavior: "smooth", block: "nearest" });
    mapRef.current?.flyTo?.({ ...camera, zoom: camera.zoom + cameraZoomOffset(box.clientWidth, box.clientHeight) });
  }, [camera, ready]);

  return (
    <div className={`relative overflow-hidden bg-slate-100 ${className}`}>
      <div aria-label="Map of Egypt" className="h-full w-full" ref={boxRef} role="region" />
      {error ? (
        <p className="absolute inset-x-4 top-4 z-10 border border-rose-200 bg-white px-4 py-3 text-sm font-semibold text-rose-700" role="alert">
          {error} The list still holds every figure.
        </p>
      ) : !ready ? (
        <p className="absolute left-4 top-4 z-10 border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-600" role="status">
          Drawing Egypt…
        </p>
      ) : null}
    </div>
  );
}
