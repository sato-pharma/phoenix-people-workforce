import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { orderManagerDay, orderRepDay, type ListOrderer, type RepDayStopPoint } from "@/lib/phoenix-crm/best-order-rules";
import { buildVroomRequest, orderVisits, readVroomOrder, VISIT_ORDER_MAX_STOPS, VROOM_OPTIMIZATION_URL } from "@/lib/routing/visit-order";

import { stripComments } from "./support/comment-strip.ts";

/**
 * THE "BEST ORDER" BUTTON (owner, 15 Dec 2026: "VROOM", then "Both plans") — a day's stops put into the shortest drive
 * by VROOM through the openrouteservice key, on the medical rep's own day and on the district manager's day.
 *
 * What it pins:
 *   1. The request: VROOM's [lon, lat] order, the first stop is the vehicle's start, every other stop a job, no end,
 *      at most 50 jobs (the free plan's ceiling).
 *   2. The answer: read back into ids; what the route leaves out is kept at the end in the original order; a non-zero
 *      code, an HTTP error, a timeout or a thrown fetch is null, never a half answer and never a throw.
 *   3. AM · PM · Pharmacies are ordered APART — one call per list, never a mixed drive — and a manager's AM and PM
 *      halves likewise; a done visit never goes in.
 *   4. Both routes check access BEFORE any read — the rep route by the Today route's own gate, the manager route by the
 *      manager-day page's own function — and neither answer type carries a coordinate.
 *   5. Golden rule #1: the rep's button never asks the phone where he is, never runs on its own, and says nothing that
 *      judges him.
 */

const read = (path: string) => stripComments(readFileSync(path, "utf8"));

const CAIRO = { lat: 30.0444, lon: 31.2357 };
const GIZA = { lat: 30.0131, lon: 31.2089 };
const NASR = { lat: 30.0566, lon: 31.3301 };
const MAADI = { lat: 29.9602, lon: 31.2569 };

type Call = { url: string; init: RequestInit; body: { jobs: Array<{ id: number; location: [number, number] }>; vehicles: Array<{ start: [number, number] }> } };

function fakeFetch(answer: (call: Call) => Promise<Response> | Response) {
  const calls: Call[] = [];
  const fetchLike = async (url: string, init: RequestInit) => {
    const call = { body: JSON.parse(String(init.body)), init, url } as Call;
    calls.push(call);
    return answer(call);
  };
  return { calls, fetchLike };
}

function vroomAnswer(jobOrder: number[], unassigned: number[] = [], code = 0, duration = 2520, distance = 18_460) {
  return {
    code,
    routes: [
      {
        steps: [
          { arrival: 0, duration: 0, type: "start" },
          ...jobOrder.map((id, index) => ({ arrival: 600 * (index + 1), duration: 600 * (index + 1), id, type: "job" })),
          { arrival: duration, duration, type: "end" },
        ],
      },
    ],
    summary: { cost: duration, distance, duration },
    unassigned: unassigned.map((id) => ({ id })),
  };
}

const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });

export async function runVisitOrderTests(): Promise<void> {
  // ── 1. The request ─────────────────────────────────────────────────────────────────────────────────
  {
    const request = buildVroomRequest(
      [
        { id: "first", ...CAIRO },
        { id: "second", ...GIZA },
        { id: "third", ...NASR },
      ],
      "first",
    );
    assert.deepEqual(request.vehicles, [{ id: 1, profile: "driving-car", start: [CAIRO.lon, CAIRO.lat] }], "the vehicle starts at the first stop, [lon, lat], and has no end");
    assert.deepEqual(
      request.jobs,
      [
        { id: 2, location: [GIZA.lon, GIZA.lat] },
        { id: 3, location: [NASR.lon, NASR.lat] },
      ],
      "every other stop is a job, numbered by its place in the list, [lon, lat]",
    );
    assert.equal("end" in request.vehicles[0], false, "an open drive: nothing about where it ends");
    assert.equal(request.options.g, true, "asks for the route's kilometres");

    const many = Array.from({ length: 60 }, (_, index) => ({ id: `s${index}`, lat: 30 + index / 1000, lon: 31 + index / 1000 }));
    assert.equal(buildVroomRequest(many, "s0").jobs.length, VISIT_ORDER_MAX_STOPS, "never more than the free plan's 50 jobs");
  }

  // ── 2. Reading the answer ──────────────────────────────────────────────────────────────────────────
  {
    const ids = ["start", "b", "c", "d"];
    assert.deepEqual(
      readVroomOrder(vroomAnswer([4, 2], [3]), ids),
      { km: 18.5, minutes: 42, order: ["d", "b"], unassigned: ["start", "c"] },
      "the route's jobs in its order; everything else kept, in the order it was sent",
    );
    assert.deepEqual(readVroomOrder(vroomAnswer([4, 2]), ids)?.unassigned, ["start", "c"], "a job the answer forgot is kept, never lost");
    assert.equal(readVroomOrder(vroomAnswer([4, 2], [], 3), ids), null, "a non-zero code is no solution");
    assert.equal(readVroomOrder(vroomAnswer([9]), ids), null, "a job it was never sent is no solution");
    assert.equal(readVroomOrder(null, ids), null);
    assert.equal(readVroomOrder({ code: 0 }, ids), null, "no summary, no drive time, no answer");
    const noKm = vroomAnswer([2]) as { summary: { distance?: number } };
    delete noKm.summary.distance;
    assert.equal(readVroomOrder(noKm, ids)?.km, null, "no figure from the service is no kilometres, never zero");
  }

  // ── 2b. The call ───────────────────────────────────────────────────────────────────────────────────
  const realKey = process.env.OPENROUTESERVICE_API_KEY;
  try {
    const stops = [
      { id: "A", ...CAIRO },
      { id: "B", lat: null, lon: null },
      { id: "C", ...GIZA },
      { id: "D", ...NASR },
      { id: "E", lat: 0, lon: 0 },
    ];

    delete process.env.OPENROUTESERVICE_API_KEY;
    const none = fakeFetch(() => json(vroomAnswer([])));
    assert.equal(await orderVisits(stops, { fetch: none.fetchLike }), null, "with no key nothing is ordered");
    assert.equal(none.calls.length, 0, "and nothing is called");

    process.env.OPENROUTESERVICE_API_KEY = "test-key";
    // Sent: A (start, position 1), C (job 2), D (job 3). The answer drives D then C.
    const good = fakeFetch(() => json(vroomAnswer([3, 2])));
    assert.deepEqual(
      await orderVisits(stops, { fetch: good.fetchLike }),
      { km: 18.5, minutes: 42, order: ["A", "D", "C"], unplaced: ["B", "E"] },
      "the first stop with a point starts; the ones with none are kept after it in their own order",
    );
    assert.equal(good.calls.length, 1, "one press, one call for the list");
    assert.equal(good.calls[0].url, VROOM_OPTIMIZATION_URL);
    assert.equal((good.calls[0].init.headers as Record<string, string>).Authorization, "test-key", "the key goes in the Authorization header");
    assert.equal(good.calls[0].init.method, "POST");
    assert.deepEqual(good.calls[0].body.vehicles[0].start, [CAIRO.lon, CAIRO.lat], "the start is the first stop, never the phone");
    assert.deepEqual(good.calls[0].body.jobs.map((job) => job.id), [2, 3]);

    const leftOut = fakeFetch(() => json(vroomAnswer([3], [2])));
    assert.deepEqual(
      (await orderVisits(stops, { fetch: leftOut.fetchLike }))?.unplaced,
      ["B", "C", "E"],
      "a stop the route could not reach joins the unplaced ones, all in the order they arrived",
    );

    assert.equal(await orderVisits(stops, { fetch: async () => json({ error: "quota" }, 403) }), null, "a refusal (the daily quota) is null");
    assert.equal(await orderVisits(stops, { fetch: async () => json(vroomAnswer([3, 2]), 500) }), null, "an HTTP error is null, whatever its body says");
    assert.equal(await orderVisits(stops, { fetch: async () => json(vroomAnswer([3, 2], [], 2)) }), null, "a non-zero code is null");
    assert.equal(await orderVisits(stops, { fetch: async () => { throw new TypeError("network"); } }), null, "a thrown fetch is null, never a throw");
    const hanging = (_url: string, init: RequestInit) =>
      new Promise<Response>((_resolve, reject) => init.signal?.addEventListener("abort", () => reject(new Error("aborted"))));
    // AbortSignal.timeout's timer does not hold the process open, so the test holds it while it waits.
    const holdOpen = setTimeout(() => undefined, 5_000);
    try {
      assert.equal(await orderVisits(stops, { fetch: hanging, timeoutMs: 20 }), null, "a timeout is null");
    } finally {
      clearTimeout(holdOpen);
    }

    const lone = fakeFetch(() => json(vroomAnswer([])));
    assert.deepEqual(
      await orderVisits([{ id: "only", ...MAADI }, { id: "B", lat: null, lon: null }], { fetch: lone.fetchLike }),
      { km: 0, minutes: 0, order: ["only"], unplaced: ["B"] },
      "one stop with a point needs no call",
    );
    assert.equal(lone.calls.length, 0);

    const fiftyFive = Array.from({ length: 55 }, (_, index) => ({ id: `s${index}`, lat: 30 + index / 1000, lon: 31 + index / 1000 }));
    const capped = fakeFetch((call) => json(vroomAnswer(call.body.jobs.map((job) => job.id))));
    const cappedOrder = await orderVisits(fiftyFive, { fetch: capped.fetchLike });
    assert.equal(capped.calls[0].body.jobs.length, VISIT_ORDER_MAX_STOPS, "the free plan's 50 jobs, after the start");
    assert.deepEqual(cappedOrder?.unplaced, ["s51", "s52", "s53", "s54"], "the rest kept after the suggestion, in their order");
  } finally {
    if (realKey === undefined) delete process.env.OPENROUTESERVICE_API_KEY;
    else process.env.OPENROUTESERVICE_API_KEY = realKey;
  }

  // ── 3. AM · PM · Pharmacies apart, and a manager's halves apart ────────────────────────────────────
  {
    const day: RepDayStopPoint[] = [
      { customerId: "pm1", done: false, listType: "PM", ...GIZA },
      { customerId: "am1", done: false, listType: "AM", ...CAIRO },
      { customerId: "pm2", done: true, listType: "PM", ...NASR },
      { customerId: "ph1", done: false, listType: "Pharmacy", ...MAADI },
      { customerId: "am2", done: false, listType: "AM", ...NASR },
      { customerId: "pm3", done: false, listType: "PM", ...MAADI },
    ];
    const calls: string[][] = [];
    const orderer: ListOrderer = async (stops) => {
      calls.push(stops.map((stop) => stop.id));
      return { km: 3, minutes: 10, order: [...stops.map((stop) => stop.id)].reverse(), unplaced: [] };
    };
    const answer = await orderRepDay(day, orderer, "credit");
    assert.deepEqual(calls, [["am1", "am2"], ["pm1", "pm3"], ["ph1"]], "one call per list, never a mixed drive, each in the order his day shows it");
    assert.deepEqual(answer?.lists.map((list) => list.listType), ["AM", "PM", "Pharmacy"], "AM, then PM, then Pharmacies");
    assert.deepEqual(answer?.lists[1].done, ["pm2"], "a done visit stays out of the drive and is listed after it");
    assert.equal(JSON.stringify(answer).includes("lat"), false, "the answer carries no point");
    assert.equal(await orderRepDay(day, async () => null, "credit"), null, "a list that could not be ordered is no answer at all, never half a day");

    const managerCalls: string[][] = [];
    const halves = await orderManagerDay(
      [
        { half: "PM", key: "c:3", ...GIZA },
        { half: "AM", key: "c:1", ...CAIRO },
        { half: "AM", key: "m:9", ...NASR },
        { half: "PM", key: "c:3", ...GIZA },
        { half: "PM", key: "c:4", lat: null, lon: null },
      ],
      async (stops) => {
        managerCalls.push(stops.map((stop) => stop.id));
        return { km: null, minutes: 5, order: stops.map((stop) => stop.id), unplaced: [] };
      },
      "credit",
    );
    assert.deepEqual(managerCalls, [["c:1", "m:9"], ["c:3", "c:4"]], "the AM half and the PM half apart, each customer once");
    assert.deepEqual(halves?.halves.map((half) => half.half), ["AM", "PM"]);
  }

  // ── 4. Access before any read, and no coordinate in either answer ──────────────────────────────────
  {
    const repRoute = read("app/api/phoenix-crm/today/best-order/route.ts");
    const gate = repRoute.indexOf('await assertPermission(access, "phoenix_crm", "read");');
    assert.ok(gate > 0, "the rep route asks the Today route's own permission");
    assert.ok(gate < repRoute.indexOf("resolvePhoenixCrmViewer(access)"), "before the viewer is read");
    assert.ok(repRoute.indexOf("resolvePhoenixCrmViewer(access)") < repRoute.indexOf("loadRepBestOrder(viewer)"), "and the viewer before the day");
    assert.ok(repRoute.includes("const body: RepBestOrderResponse ="), "the answer is the point-free type");
    assert.doesNotMatch(repRoute, /getSupabaseAdmin|searchParams|request\.json/, "the route reads nothing itself, and the browser sends nothing but the press");

    const managerRoute = read("app/api/phoenix-crm/manager-day/best-order/route.ts");
    const door = managerRoute.indexOf("await openManagerDay(access,");
    assert.ok(door > 0, "the manager route opens the day through the page's own function");
    assert.ok(door < managerRoute.indexOf('if (door.kind === "refused") throw forbiddenError(door.message);'), "and refuses what the page refuses");
    assert.ok(managerRoute.indexOf('if (door.kind === "refused")') < managerRoute.indexOf("loadManagerBestOrder(door.viewer, door.day)"), "before any read of the plan");
    assert.ok(managerRoute.includes("const body: ManagerBestOrderResponse ="), "the answer is the point-free type");
    assert.doesNotMatch(managerRoute, /getSupabaseAdmin/);

    const managerDay = read("src/lib/phoenix-crm/server/manager-day-detail.ts");
    const opener = managerDay.slice(managerDay.indexOf("export async function openManagerDay("), managerDay.indexOf("export async function loadPhoenixCrmManagerDayPage("));
    assert.ok(opener.indexOf('canAccess(access, "phoenix_crm", "read")') > 0, "gate one, the permission");
    assert.ok(opener.indexOf('canAccess(access, "phoenix_crm", "read")') < opener.indexOf("gateManagerDay(viewer, raw)"), "then gate two, the organogram");
    assert.match(managerDay, /const door = await openManagerDay\(access, raw\);/, "the page opens its day through the very same function");

    const loader = read("src/lib/phoenix-crm/server/best-order.ts");
    assert.match(loader, /const \[own\] = viewer\.ownTerritories;/, "the rep's button reads his own territory only");
    assert.match(loader, /loadPhoenixCrmToday\(viewer, \{ seatId: own\.seatId, test: null \}\)/, "through the same day his panel shows");

    const rules = read("src/lib/phoenix-crm/best-order-rules.ts");
    const answerTypes = rules.slice(rules.indexOf("export type BestOrderList"), rules.indexOf("export const REP_BEST_ORDER_START_NOTE"));
    assert.ok(answerTypes.includes("RepBestOrderResponse") && answerTypes.includes("ManagerBestOrderResponse"), "the slice holds both answers");
    assert.doesNotMatch(answerTypes, /\b(lat|lon|lng|latitude|longitude|location|coordinates?|pin_lat|pin_lon)\b/, "no coordinate field in either answer");
  }

  // ── 5. Golden rule #1 on the rep's button ──────────────────────────────────────────────────────────
  {
    const repFiles = [
      "src/components/employee-portal/rep-today-plan-panel.tsx",
      "src/components/employee-portal/rep-best-order.tsx",
      "src/components/employee-portal/rep-best-order-view.tsx",
      "src/components/phoenix-crm/best-order-list.tsx",
      "src/lib/phoenix-crm/best-order-rules.ts",
    ];
    for (const path of repFiles) {
      const code = read(path);
      assert.doesNotMatch(code, /geolocation|getCurrentPosition|watchPosition/, `${path}: the button never asks the phone where he is`);
      for (const word of [/distance/i, /accuracy/i, /\bfar\b/i, /\blate(ness)?\b/i, /integrity/i, /\bflagg?ed\b/i, /suspic/i]) {
        assert.doesNotMatch(code, word, `${path} must not carry ${word} onto the rep's own day`);
      }
    }
    const island = read("src/components/employee-portal/rep-best-order.tsx");
    assert.doesNotMatch(island, /useEffect/, "it never runs on its own — a press, and only a press, calls the free plan");
    assert.match(island, /Back to my plan/, "and he goes back to his plan, untouched");
    assert.doesNotMatch(island, /crmPost|crmPatch|crmDelete|method:/, "it saves nothing");
    const view = read("src/components/employee-portal/rep-best-order-view.tsx");
    assert.doesNotMatch(view, /useEffect|crmPost|crmPatch|crmDelete|method:/, "what the press downloads never runs on its own and saves nothing either");
    assert.match(island, /await import\("@\/components\/employee-portal\/rep-best-order-view"\)/, "the order view arrives on the press, never with the landing page");
    const panel = read("src/components/employee-portal/rep-today-plan-panel.tsx");
    assert.match(panel, /plan\.bestOrderAvailable &&/, "shown only when the server says the key is set");
  }

  // ── 6. Each name sits beside its number (owner review, 15 Dec 2026) ────────────────────────────────
  // An Arabic name in a full-width box is right-aligned by its own direction, so on a desktop it sat across the
  // screen from its number. The name is sized to itself, and only the name carries the direction.
  {
    const list = read("src/components/phoenix-crm/best-order-list.tsx");
    const names = [...list.matchAll(/<bdi\b[^>]*>/g)].map((match) => match[0]);
    assert.ok(names.length >= 3, "every name on the card is its own isolate");
    for (const tag of names) {
      assert.doesNotMatch(tag, /\bflex-1\b|\bw-full\b/, "a name is never stretched across the row, away from its number");
      assert.match(tag, /dir="auto"/, "each name takes its own direction");
    }
    assert.doesNotMatch(list, /<li\b[^>]*dir="auto"/, "a row never takes the name's direction, so an Arabic name never drifts to the far side");
  }
}
