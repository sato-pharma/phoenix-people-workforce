import type { AccessContext } from "@/lib/auth/permissions";
import { getScopedVacancyReport } from "@/lib/reports/organogram";
import type { OrganogramReportRow } from "@/lib/reports/vacancies";
import { loadAreaBrickPins, medianCentre, type LatLng } from "@/lib/territory-management/service";

/**
 * TALENT ACQUISITION'S HIRING MAP — where the empty seats are (owner, 17 Dec 2026: "add it to the talent
 * acquisition", answered "Both": the full Territory Management map in her menu, and this map on her page).
 *
 * Nothing is recomputed. The seats are the Vacancies Report's own (`getScopedVacancyReport`, the same
 * scope, the organogram's dropped seats already gone), and an area stands where Territory Management and
 * Egypt Live put it: the median of its in-force bricks' trusted pins (`loadAreaBrickPins`). A seat with no
 * area (a region or national seat, Head Office) is counted in words, never drawn at a guess, and so is an
 * area with no pinned brick yet.
 */

export type HiringMapSeat = {
  lineName: string;
  managerName: string | null;
  /** An offer is already out against the seat. A label, never a state: the seat is still empty. */
  offerOut: boolean;
  seatId: string;
  title: string;
};

export type HiringMapArea = {
  areaCode: string;
  areaName: string;
  /** Null when none of the area's bricks has a trusted pin yet — listed, never drawn. */
  centre: LatLng | null;
  regionName: string | null;
  seats: HiringMapSeat[];
};

export type HiringMapView = {
  /** Every area with at least one empty seat, most seats first. */
  areas: HiringMapArea[];
  /** Every empty seat in the viewer's scope, on the map or not. */
  openSeats: number;
  /** Empty seats that belong to no area (region and national seats, Head Office). */
  seatsWithoutArea: number;
};

function text(value: string | null | undefined): string {
  return typeof value === "string" ? value.trim() : "";
}

export function buildHiringMap(rows: readonly OrganogramReportRow[], pinsByArea: ReadonlyMap<string, LatLng[]>): HiringMapView {
  const byArea = new Map<string, HiringMapArea>();
  let openSeats = 0;
  let seatsWithoutArea = 0;
  const seen = new Set<string>();

  for (const row of rows) {
    if (row.type !== "vacancy") continue;
    const seatKey = text(row.seatId) || `${text(row.vacancyCode)}|${row.hrId}`;
    if (seen.has(seatKey)) continue;
    seen.add(seatKey);
    openSeats += 1;

    const areaCode = text(row.areaCode).toUpperCase();
    if (!areaCode) {
      seatsWithoutArea += 1;
      continue;
    }
    let area = byArea.get(areaCode);
    if (!area) {
      area = {
        areaCode,
        areaName: text(row.areaName) || areaCode,
        centre: medianCentre(pinsByArea.get(areaCode) ?? []),
        regionName: text(row.regionName) || null,
        seats: [],
      };
      byArea.set(areaCode, area);
    }
    area.seats.push({
      lineName: text(row.lineName),
      managerName: text(row.managerName) || null,
      offerOut: Boolean(row.pendingOffer),
      seatId: seatKey,
      title: text(row.positionTitle) || text(row.jobTitle) || "Open seat",
    });
  }

  const areas = [...byArea.values()];
  for (const area of areas) {
    area.seats.sort((a, b) => a.lineName.localeCompare(b.lineName) || a.title.localeCompare(b.title));
  }
  areas.sort((a, b) => b.seats.length - a.seats.length || a.areaName.localeCompare(b.areaName));
  return { areas, openSeats, seatsWithoutArea };
}

export async function loadHiringMap(access: AccessContext): Promise<HiringMapView> {
  const [report, pins] = await Promise.all([getScopedVacancyReport(access), loadAreaBrickPins()]);
  return buildHiringMap(report.organogramRows, pins);
}
