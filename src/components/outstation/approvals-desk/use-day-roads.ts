"use client";

import { useEffect, useState } from "react";

import type { TripDayRoads } from "@/lib/outstation/approvals/day-roads";

/**
 * The road through each day's points, asked for once the trip is on screen. `roads` is null until it
 * answers and null when it cannot: the maps then keep their straight line, and nothing says it
 * failed, because no part of the claim rests on it. `reading` is what the PDF of this page waits on.
 */
export function useDayRoads(requestId: number): { reading: boolean; roads: TripDayRoads | null } {
  const [answer, setAnswer] = useState<{ requestId: number; roads: TripDayRoads | null } | null>(null);
  useEffect(() => {
    const stop = new AbortController();
    fetch(`/api/admin/outstation/approvals/${requestId}/roads`, { cache: "no-store", headers: { accept: "application/json" }, signal: stop.signal })
      .then(async (response) => {
        const roads = response.ok ? ((await response.json()) as TripDayRoads) : null;
        setAnswer({ requestId, roads: Array.isArray(roads?.days) ? roads : null });
      })
      .catch(() => {
        if (!stop.signal.aborted) setAnswer({ requestId, roads: null });
      });
    return () => stop.abort();
  }, [requestId]);
  return answer?.requestId === requestId ? { reading: false, roads: answer.roads } : { reading: true, roads: null };
}
