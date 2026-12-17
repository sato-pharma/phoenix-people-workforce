import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { hrBundleGrants } from "@/lib/auth/hr-functions";
import { isPageFencedForRole } from "@/lib/auth/seat-page-fences";
import type { OrganogramReportRow } from "@/lib/reports/vacancies";
import { accessRegistry } from "@/lib/security/access-registry";
import { buildHiringMap } from "@/lib/territory-management/hiring-map";

import { stripComments } from "./support/comment-strip.ts";

/**
 * TERRITORY MANAGEMENT FOR TALENT ACQUISITION (owner, 17 Dec 2026: "make the territory management use google
 * maps and add it to the talent acquisition", answered "Both").
 *
 * What it pins:
 *   1. The hiring map places the Vacancies Report's own empty seats by their seat-model area, counts a seat
 *      once, keeps an offer-out seat empty, counts a seat with no area in words, and leaves an area with no
 *      pinned brick off the map rather than drawing it at a guess.
 *   2. The Talent Acquisition seat reads Territory Management company-wide — territory:read in her bundle,
 *      her seat among the non-sales seats that see every line, and a row in her sidebar — and still cannot
 *      move a pin or publish a link.
 *   3. Egypt Live, which shares the territory key, is fenced off her, data routes included.
 *   4. The hiring map's route asks both keys and is declared; her page draws the panel only for a seat
 *      holding both.
 */

function seatRow(overrides: Partial<OrganogramReportRow>): OrganogramReportRow {
  return {
    areaCode: null,
    areaId: null,
    areaName: null,
    departmentId: null,
    departmentName: null,
    displayName: "",
    fullName: "",
    hireDate: null,
    hrId: "",
    jobTitle: "Medical Rep",
    lineId: 1,
    lineName: "CNS",
    managerHrId: null,
    managerName: null,
    positionId: null,
    positionTitle: "Medical Rep",
    regionName: "Cairo",
    seatId: null,
    sourceRowNumber: null,
    status: "open",
    teamId: null,
    teamName: null,
    type: "vacancy",
    ...overrides,
  };
}

function read(path: string): string {
  return stripComments(readFileSync(path, "utf8"));
}

export function runTerritoryHiringMapTests(): void {
  // ── 1. The hiring map ──────────────────────────────────────────────────────────────────────────────
  const rows: OrganogramReportRow[] = [
    seatRow({ areaCode: "CN1", areaName: "Nasr City", hrId: "V-1", managerName: "Area Manager", seatId: "SEAT-1" }),
    seatRow({ areaCode: "cn1", areaName: "Nasr City", hrId: "V-2", lineName: "Pedia", pendingOffer: { candidateName: "x" } as unknown as OrganogramReportRow["pendingOffer"], seatId: "SEAT-2" }),
    // The same seat listed twice (a handover) is one empty seat.
    seatRow({ areaCode: "CN1", areaName: "Nasr City", hrId: "V-1", seatId: "SEAT-1" }),
    // A filled seat is not a vacancy.
    seatRow({ areaCode: "CN1", hrId: "CN-0001", seatId: "SEAT-3", type: "employee" }),
    // A seat with no area: counted in words, never drawn.
    seatRow({ hrId: "V-4", jobTitle: "Regional Manager", positionTitle: "Regional Manager", seatId: "SEAT-4" }),
    // An area none of whose bricks is pinned: listed, never placed at a guess.
    seatRow({ areaCode: "AL9", areaName: "Siwa", hrId: "V-5", regionName: "Alexandria", seatId: "SEAT-5" }),
  ];
  const pins = new Map([
    ["CN1", [{ lat: 30.0, lng: 31.3 }, { lat: 30.1, lng: 31.4 }, { lat: 30.2, lng: 31.5 }]],
  ]);
  const view = buildHiringMap(rows, pins);
  assert.equal(view.openSeats, 4, "four empty seats: the repeated seat once, the filled seat not at all");
  assert.equal(view.seatsWithoutArea, 1, "the regional seat is counted in words");
  assert.deepEqual(view.areas.map((area) => area.areaCode), ["CN1", "AL9"], "areas by code (upper case), most seats first");
  const nasr = view.areas[0]!;
  assert.deepEqual(nasr.centre, { lat: 30.1, lng: 31.4 }, "an area stands at the median of its pinned bricks, as Territory Management puts it");
  assert.equal(nasr.seats.length, 2);
  assert.deepEqual(nasr.seats.map((seat) => seat.lineName), ["CNS", "Pedia"], "seats ordered by line");
  assert.equal(nasr.seats.find((seat) => seat.seatId === "SEAT-2")?.offerOut, true, "an offer out is a label on a seat that is still empty");
  assert.equal(nasr.seats.find((seat) => seat.seatId === "SEAT-1")?.managerName, "Area Manager");
  assert.equal(view.areas[1]!.centre, null, "an area with no pinned brick has no place on the map");
  assert.deepEqual(buildHiringMap([], pins), { areas: [], openSeats: 0, seatsWithoutArea: 0 }, "no open seat, an empty map");

  // ── 2. Her access ──────────────────────────────────────────────────────────────────────────────────
  const grants = hrBundleGrants("HR Resourcing") as Record<string, string[] | undefined>;
  assert.deepEqual(grants.territory, ["read"], "the Talent Acquisition seat READS Territory Management");
  assert.ok(!(grants.sales ?? []).includes("import"), "she cannot move a brick pin (sales:import)");
  assert.ok(!(grants.sales ?? []).includes("export"), "she cannot publish a territory link (sales:export)");
  assert.match(
    read("src/lib/territory-management/service.ts"),
    /const TERRITORY_COMPANY_WIDE_NON_SALES_ROLES = new Set<PhoenixRole>\(\["HR Resourcing"\]\);/,
    "her map is company-wide: she recruits for every line, and a sales scope would hand her a blank map",
  );
  assert.match(
    read("src/config/system-navigation.ts"),
    /\{ href: "\/hr\/sales\/territory-management", icon: Waypoints, label: "Territory Management", permissions: \[\{ resource: "territory" \}\], roles: \["HR Resourcing"\] \}/,
    "Territory Management is a row in her sidebar",
  );
  assert.equal(isPageFencedForRole("HR Resourcing", "/hr/sales/territory-management"), false, "the map is open to her");

  // ── 3. Egypt Live stays closed to her ──────────────────────────────────────────────────────────────
  assert.equal(isPageFencedForRole("HR Resourcing", "/hr/sales/egypt-live"), true, "Egypt Live is fenced off her seat");
  assert.equal(isPageFencedForRole("HR Resourcing", "/sales/egypt-live"), true, "under either spelling");
  assert.equal(isPageFencedForRole("Super Admin", "/sales/egypt-live"), false, "and only off hers");
  const egyptLive = read("src/lib/egypt-live/server.ts");
  const gate = egyptLive.slice(egyptLive.indexOf("export async function assertEgyptLiveAccess"), egyptLive.indexOf("function roundDegrees"));
  assert.match(gate, /assertPageOpenForRole\(access\.role, "\/sales\/egypt-live"\);/, "Egypt Live's data routes ask the fence too");

  // ── 4. The route, its declaration and her page ─────────────────────────────────────────────────────
  const route = read("app/api/territory-management/hiring-map/route.ts");
  assert.match(route, /await assertPermission\(access, "territory", "read"\);/, "the hiring map asks the territory key");
  assert.match(route, /await assertPermission\(access, "vacancies", "read"\);/, "and the vacancies key");
  const declared = accessRegistry.find((entry) => entry.pattern === "/api/territory-management/hiring-map");
  assert.ok(declared, "the hiring map route is declared in the access registry");
  assert.deepEqual(declared?.permission, [{ action: "read", resource: "territory" }, { action: "read", resource: "vacancies" }], "both keys are declared");
  const page = read("app/(admin)/admin/hr-command-center/page.tsx");
  assert.match(page, /canAccess\(access, "territory", "read"\)/, "her page asks the territory key before drawing the panel");
  assert.match(page, /canAccess\(access, "vacancies", "read"\)/, "and the vacancies key");
  assert.match(page, /hiringMap=\{territoryOpen && vacanciesOpen \? \{ browserKey: getBrowserKey\(\) \|\| null \} : undefined\}/, "the panel is drawn only for a seat holding both");

  // ── 5. The map is tall enough to open on the Delta ────────────────────────────────────────────────
  // fitBounds picks a whole zoom step. Alexandria to Luxor is about 252px at zoom 6 and 503px at zoom 7,
  // plus the 48px padding top and bottom, so a 440px strip opened on the whole region (owner, 2026-12-17:
  // "make the Talent Acquisition hiring map taller").
  const panel = read("src/components/hr/talent-acquisition/hiring-map.tsx");
  assert.match(panel, /lg:h-\[min\(640px,72vh\)\]/, "on a wide screen the map strip is up to 640px tall, enough for zoom 7");
  assert.match(panel, /map\.fitBounds\(bounds, 48\)/, "the fit padding the height above was measured with");
}
