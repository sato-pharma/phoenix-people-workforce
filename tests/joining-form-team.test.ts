import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";

import { pickRegionTeam, regionTeamIdFor } from "../src/lib/employees/region-team.ts";
import { joiningFormTeamId } from "../src/lib/offers/joining-form-service.ts";
import { stripComments } from "./support/comment-strip.ts";
import { withPostgrestStandIn, type Row, type StandIn } from "./support/postgrest-stand-in.ts";

/**
 * THE JOINING FORM SETS THE NEW HIRE'S TEAM (owner, 31 Dec 2026: "Fix the joining form").
 *
 * The form left the team empty on everybody it hired. The nightly manager check then reported each new district
 * manager, and HR corrected the record by hand: four managers between 26 Nov and 30 Dec, and the rep and product
 * manager hired in November. The areas and teams below are production's own shape, by id, with nobody's name.
 */

const area = (id: number, code: string, name: string): Row => ({ id, code, name });
const team = (id: number, areaId: number, name: string, active = true): Row => ({ id, area_id: areaId, name, is_active: active });
const mapped = (line: string, areaCode: string, region: string): Row => ({ line_code: line, area_code: areaCode, area_name: areaCode, operational_region_code: region, effective_to: null });

const world = (over: Partial<StandIn> = {}): StandIn => ({
  tables: {
    lines: [{ id: 1, code: "AI" }, { id: 2, code: "PEDIA" }, { id: 3, code: "CNS" }],
    areas: [area(1, "CA", "Cairo"), area(7, "GZ", "Giza"), area(1109, "D2-3", "A rep's area"), area(42, "EG", "Egypt"), area(900, "NEW", "An area with no team"), area(901, "TWIN", "Two teams of one name")],
    teams: [
      team(49, 1, "Cairo"),
      team(41, 7, "Giza"),
      // Teams on reps' areas carry a region's name too: the name alone would pick one of these.
      team(27, 1200, "Cairo"),
      team(29, 1201, "Giza"),
      // One area, two regions' teams, and a retired one: the area alone would pick the wrong one.
      team(77, 1109, "Delta (1)"),
      team(78, 1109, "Delta (2)"),
      team(12, 1109, "Delta (2)", false),
      team(9, 42, "Egypt"),
      team(61, 901, "Cairo"),
      team(62, 901, "Cairo"),
    ],
    au_v_line_area_map: [mapped("AI", "CA", "CAI"), mapped("CNS", "GZ", "GIZ"), mapped("PEDIA", "D2-3", "D2"), mapped("CNS", "TWIN", "CAI")],
    au_v_regions: [{ region_code: "CAI", region_name: "Cairo" }, { region_code: "GIZ", region_name: "Giza" }, { region_code: "D2", region_name: "Delta (2)" }],
    app_error_events: [],
  },
  ...over,
});

async function quietly<T>(body: () => Promise<T>): Promise<{ said: string; value: T }> {
  const kept = { error: console.error, log: console.log, warn: console.warn };
  const lines: string[] = [];
  const keep = (...parts: unknown[]) => void lines.push(parts.map(String).join(" "));
  console.error = keep;
  console.log = keep;
  console.warn = keep;
  try {
    return { value: await body(), said: lines.join("\n") };
  } finally {
    Object.assign(console, kept);
  }
}

export async function runJoiningFormTeamTests() {
  // ── The rule itself ──────────────────────────────────────────────────────────────────────────
  assert.equal(pickRegionTeam([{ id: 5, name: " cairo " }], "Cairo"), 5, "a stray space or capital is the same region");
  assert.equal(pickRegionTeam([{ id: 5, name: "Giza" }], "Cairo"), null, "the only team on the area is another region's: not a match");
  assert.equal(pickRegionTeam([{ id: 5, name: null }], null), null, "no region is never a match for a team with no name");

  // ── The people the form hired without a team, and the team each was given by hand afterwards ──
  await withPostgrestStandIn(world(), async () => {
    assert.equal(await joiningFormTeamId({ areaId: 1, lineId: 1, regionName: "Cairo" }, "offer-1"), 49, "HEADLINE: a district manager hired into Cairo is on the Cairo team");
    assert.equal(await joiningFormTeamId({ areaId: 7, lineId: 3, regionName: "Giza" }, "offer-2"), 41, "HEADLINE: and one hired into Giza on the Giza team");
    assert.equal(await joiningFormTeamId({ areaId: 1109, lineId: 2, regionName: "Delta (2)" }, "offer-3"), 78, "HEADLINE: a rep is on his area's team for his own region, never its other one or a retired one");
    assert.equal(await joiningFormTeamId({ areaId: 42, lineId: 1, regionName: "Egypt" }, "offer-4"), 9, "a seat on no sales map keeps the region the seat names, as the record does");
    assert.equal(
      await regionTeamIdFor({ areaId: 1109, lineId: 2, regionName: "Delta (1)" }),
      78,
      "the map's region wins over the vacancy's typed one, because that is the region the record is saved with",
    );
    assert.equal(await joiningFormTeamId({ areaId: null, lineId: null, regionName: null }, "offer-5"), null, "head office has no area and so no team");
    assert.equal(await joiningFormTeamId(null, "offer-6"), null, "an offer with no seat has no team");
  });

  // ── No single answer, or no answer at all, never stops the hire and is never silent ───────────
  for (const [what, areaId, over] of [
    ["an area with no team for the region", 900, {}],
    ["an area with two teams of the region's name", 901, {}],
    ["teams that cannot be read", 1, { failReads: { teams: { status: 500, body: { message: "down" } } } }],
  ] as Array<[string, number, Partial<StandIn>]>) {
    await withPostgrestStandIn(world(over), async () => {
      const { said, value } = await quietly(() => joiningFormTeamId({ areaId, lineId: 3, regionName: "Cairo" }, "offer-7"));
      assert.equal(value, null, `${what}: no team is guessed, and nothing is thrown at the person submitting the form`);
      assert.match(said, /could not work out the new hire's team/, `${what}: the error log says the record was made without one`);
    });
  }

  // ── And the record is written with it ─────────────────────────────────────────────────────────
  const service = stripComments(readFileSync("src/lib/offers/joining-form-service.ts", "utf8")).replace(/\s+/g, " ");
  const record = service.slice(service.indexOf("const employee: EmployeeMutationInput = {"), service.indexOf("upsertEmployee({ ...employee, hrId: mintedHrId }"));
  assert.ok(record.length > 0, "the joining form still builds the record it hands to upsertEmployee");
  assert.match(record, /teamId: await joiningFormTeamId\(seat, offer\.id\)/, "HEADLINE: the record the form writes carries the team");
}
