"use client";

import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { LoadingLine } from "@/components/ui/loading-line";
import { SearchableSelect } from "@/components/ui/searchable-select";
import type { GoogleMapHandle, GoogleMapsApi, GooglePolylineHandle } from "@/lib/google-maps/browser";
import { readFailureMessage, saveFailureMessage } from "@/lib/http/connection-words";
import { replyMessage } from "@/lib/http/reply-words";
import { startBorderDrawing, type BorderDrawing } from "@/lib/maps/border-drawing";
import type { BrickBorderEntry, BrickBordersView } from "@/lib/territory-management/brick-borders";

/**
 * The brick borders on Territory Management: where each brick of the areas on screen ends, and the tools to correct
 * one by hand. Super Admin only. Mounted afresh for every line and set of areas (the screen keys it), so nothing of the
 * last selection is left behind.
 */

type Props = {
  areaCodes: string[];
  /** The map on screen now. Asked for when it is needed: Google can be swapped for the free map mid-way. */
  getMap: () => GoogleMapHandle | null;
  lineCode: string;
  maps: GoogleMapsApi;
};

type Editing = { brick: BrickBorderEntry; drawing: boolean; pieces: number };

/** Ink, because the area's own colour is on its route lines and its points. */
const BORDER_INK = "#1f2937";

const namesOf = (bricks: readonly BrickBorderEntry[]) => bricks.map((brick) => brick.brickName).join("، ");

export function BrickBordersStrip({ areaCodes, getMap, lineCode, maps }: Props) {
  const [view, setView] = useState<BrickBordersView | null>(null);
  const [chosen, setChosen] = useState("");
  const [editing, setEditing] = useState<Editing | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [reading, setReading] = useState(0);
  const tool = useRef<BorderDrawing | null>(null);
  const areas = areaCodes.join(",");
  const editedId = editing?.brick.brickId ?? null;

  useEffect(() => {
    let cancelled = false;
    void fetch(`/api/territory-management/brick-borders?${new URLSearchParams({ areaCodes: areas, lineCode })}`, { cache: "no-store" })
      .then(async (response) => {
        const body = (await response.json().catch(() => null)) as (BrickBordersView & { error?: string }) | null;
        if (!response.ok || !body || !Array.isArray(body.bricks)) throw new Error(replyMessage(body, "The brick borders could not be loaded."));
        if (!cancelled) setView(body);
      })
      .catch((cause: unknown) => {
        if (!cancelled) setError(readFailureMessage(cause, "The brick borders could not be loaded."));
      });
    return () => {
      cancelled = true;
    };
  }, [areas, lineCode, reading]);

  // Every border but the one being changed, which the drawing tool shows itself.
  useEffect(() => {
    const map = getMap();
    const Polyline = maps.Polyline;
    if (!view || !map || !Polyline) return;
    const lines: GooglePolylineHandle[] = [];
    for (const brick of view.bricks) {
      if (!brick.border || brick.brickId === editedId) continue;
      for (const ring of brick.border.flat()) {
        lines.push(
          new Polyline({
            map,
            path: ring.map(([lng, lat]) => ({ lat, lng })),
            strokeColor: BORDER_INK,
            strokeOpacity: 0.95,
            strokeWeight: brick.drawn ? 4 : 2,
          }),
        );
      }
    }
    return () => {
      for (const line of lines) line.setMap(null);
    };
  }, [editedId, getMap, maps, view]);

  useEffect(
    () => () => {
      tool.current?.stop();
      tool.current = null;
    },
    [],
  );

  const stopDrawing = () => {
    tool.current?.stop();
    tool.current = null;
    setEditing(null);
  };

  const beginDrawing = async () => {
    const brick = view?.bricks.find((entry) => entry.brickId === chosen);
    const map = getMap();
    if (!brick || !map) return;
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      const corners = brick.border?.flat(2) ?? [];
      const Bounds = maps.LatLngBounds;
      if (corners.length > 0 && Bounds) {
        const bounds = new Bounds();
        for (const [lng, lat] of corners) bounds.extend({ lat, lng });
        map.fitBounds(bounds, 60);
      }
      setEditing({ brick, drawing: corners.length === 0, pieces: brick.border?.length ?? 0 });
      tool.current = await startBorderDrawing({
        border: brick.border,
        map,
        onChange: (state) => setEditing((current) => (current ? { ...current, ...state } : current)),
      });
    } catch (cause) {
      stopDrawing();
      setError(readFailureMessage(cause, "The drawing tools could not be loaded. Try again."));
    } finally {
      setBusy(false);
    }
  };

  const send = async (body: Record<string, unknown>, done: string) => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/territory-management/brick-borders", {
        body: JSON.stringify(body),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      if (!response.ok) {
        throw new Error(replyMessage((await response.json().catch(() => null)) as { error?: string } | null, "The border could not be saved."));
      }
      stopDrawing();
      setSaved(done);
      setReading((count) => count + 1);
    } catch (cause) {
      setError(saveFailureMessage(cause, "The border could not be saved."));
    } finally {
      setBusy(false);
    }
  };

  if (!view) {
    return error ? <p className="text-destructive">{error}</p> : <LoadingLine className="text-muted-foreground">Loading brick borders</LoadingLine>;
  }

  const without = view.bricks.filter((brick) => !brick.border);
  const drawn = view.bricks.filter((brick) => brick.drawn);
  const chosenBrick = view.bricks.find((brick) => brick.brickId === chosen) ?? null;

  return (
    <div className="space-y-2">
      {editing ? (
        <>
          <p>
            <span className="font-medium">Border of <bdi>{editing.brick.brickName}</bdi>.</span>{" "}
            {editing.drawing
              ? "Tap the map at each corner, all the way round, then tap the first corner again."
              : "Drag a corner to move it, or a small white point to add one. Right-click a corner to take it out."}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={busy || editing.drawing || editing.pieces === 0}
              onClick={() => void send({ brickId: editing.brick.brickId, pieces: tool.current?.pieces() ?? [] }, `The border of ${editing.brick.brickName} is saved.`)}
              type="button"
            >
              Save border
            </Button>
            <Button disabled={busy || editing.drawing} onClick={() => tool.current?.addPiece()} type="button" variant="outline">
              Add another piece
            </Button>
            <Button disabled={busy} onClick={() => tool.current?.startAgain()} type="button" variant="outline">
              Draw it from nothing
            </Button>
            <Button disabled={busy} onClick={stopDrawing} type="button" variant="outline">
              Cancel
            </Button>
          </div>
        </>
      ) : (
        <div className="flex flex-wrap items-end gap-2">
          <label className="w-full max-w-sm space-y-1">
            <span className="font-medium">Correct a border</span>
            <SearchableSelect aria-label="Brick" onValueChange={setChosen} placeholder="Choose a brick" value={chosen}>
              <option value="">Choose a brick</option>
              {view.bricks.map((brick) => (
                <option key={brick.brickId} value={brick.brickId}>
                  {`${brick.brickName} · ${brick.areaName}`}
                </option>
              ))}
            </SearchableSelect>
          </label>
          <Button disabled={busy || !chosenBrick} onClick={() => void beginDrawing()} type="button">
            {chosenBrick && !chosenBrick.border ? "Draw its border" : "Change its border"}
          </Button>
          {chosenBrick?.drawn ? (
            <Button
              disabled={busy}
              onClick={() => void send({ brickId: chosenBrick.brickId, clear: true }, `The drawn border of ${chosenBrick.brickName} is taken away.`)}
              type="button"
              variant="outline"
            >
              {chosenBrick.hasWorkedOut ? "Go back to Phoenix's own" : "Take the border away"}
            </Button>
          ) : null}
        </div>
      )}
      {error ? <p className="text-destructive">{error}</p> : null}
      {saved ? <p className="font-medium text-green-700">{saved} Phoenix uses it within five minutes.</p> : null}
      <p className="text-muted-foreground">
        {view.bricks.length - without.length} of {view.bricks.length} bricks have a border. A photo or a visit inside a border is in that
        brick; anywhere else it is in the brick with the nearest point.
        {drawn.length > 0 ? <> Drawn by hand, with the thick line: <bdi>{namesOf(drawn)}</bdi>.</> : null}
        {without.length > 0 ? <> No border yet: <bdi>{namesOf(without)}</bdi>.</> : null}
      </p>
    </div>
  );
}
