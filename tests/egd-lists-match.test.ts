import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { addCustomerMapRow } from "@/lib/sales/normalizer/customer-map";
import { egdMatchNote, egdSavesToMatch, planEgdMatch, type EgdBranchRow, type EgdOwnRow } from "@/lib/sales/normalizer/egd-lists-match";
import { saveMappings, upsertTerritoryAlias } from "@/lib/sales/normalizer/mapping";
import { normalizeAliasKey } from "@/lib/sales/normalizer/resolvers";

import { withPostgrestStandIn, writesTo, writtenRow, type Row, type StandIn } from "./support/postgrest-stand-in.ts";

/**
 * A pharmacy EGD Branch and EGD's own list share stays on one brick: a person's save in one list sets the
 * other (owner, 2026-12-24: "Keep them matched"). Names and codes are made up.
 */
const own = (id: number, distributor_code: string, customer_code: string, customer_name: string | null, brick_id: string, confidence: number | null = 95): EgdOwnRow =>
  ({ area_code: "OLD", brick_id, confidence, customer_code, customer_name, distributor_code, id, mapped_by: null, region_code: "OLD", source: "normalizer" });
const branch = (alias: string, target_code: string): EgdBranchRow => ({ alias, normalized_alias: normalizeAliasKey(alias), target_code });
const NAME = "صيدلية تجربة (24) النور";
const SPELT = "صيدليه تجربه 24 النور";

export async function runEgdListsMatchTests() {
  const toOwn = (rows: EgdOwnRow[], name = NAME) => planEgdMatch([{ brickId: "B2", list: "branch", name }], rows, [branch(name, "B2")]);
  const toBranch = (rows: EgdOwnRow[], names: EgdBranchRow[]) => planEgdMatch([{ brickId: "B2", customerCode: "601", distributorCode: "EG", list: "own" }], rows, names);

  // From EGD Branch to EGD's own list.
  assert.deepEqual(toOwn([own(1, "EG", "601", SPELT, "B1"), own(2, "EG", "602", "صيدلية اخرى", "B1")]).own.map((c) => [c.row.id, c.brickId]), [[1, "B2"]], "the same name, spelt EGD's way");
  assert.deepEqual(toOwn([own(1, "EG", "601", SPELT, "B1"), own(2, "EG-HOS", "601", NAME, "B1")]).own.map((c) => c.row.id), [1, 2], "both of EGD's own lists");
  assert.equal(toOwn([own(1, "EG", "601", SPELT, "B2")]).own.length, 0, "already matched: nothing is written");
  const two = toOwn([own(1, "EG", "601", NAME, "B1"), own(2, "EG", "0601", NAME, "B1")]);
  assert.equal(two.own.length, 0, "🔴 one name under two codes is two pharmacies, and a leading zero is part of the code");
  assert.deepEqual(two.twoPharmacies, [NAME]);
  assert.equal(toOwn([own(1, "EG", "601", "تجربة 24 النور", "B1")]).own.length, 0, "🔴 the whole name, صيدلية included");
  assert.equal(toOwn([own(1, "PS", "601", NAME, "B1")]).own.length, 0, "🔴 never another company's pharmacy");
  assert.equal(toOwn([own(1, "EG", "601", "فرع تجربة", "B1")], "فرع تجربة").own.length, 0, "a branch or a district is not a pharmacy");

  // From EGD's own list to EGD Branch.
  const back = toBranch([own(1, "EG", "601", SPELT, "B2"), own(2, "EG-HOS", "601", NAME, "B1")], [branch(NAME, "B1")]);
  assert.deepEqual(back.branch.map((c) => [c.row.alias, c.brickId]), [[NAME, "B2"]]);
  assert.deepEqual(back.own.map((c) => c.row.id), [2], "the hospital copy of the same code goes with it");
  const alone = toBranch([own(1, "EG", "601", NAME, "B2"), own(2, "EG-HOS", "601", NAME, "B1")], [branch("صيدلية اخرى", "B1")]);
  assert.deepEqual([alone.own.length, alone.branch.length], [0, 0], "🔴 a pharmacy EGD Branch does not name is not shared, so nothing else moves");
  assert.equal(toBranch([own(1, "EG", "601", null, "B2")], [branch(NAME, "B1")]).branch.length, 0, "no name, no match by code alone");

  assert.deepEqual(egdSavesToMatch([
    { brickId: "B2", customerCode: "601", distributorCode: "PS", list: "own" },
    { brickId: "B2", list: "branch", name: "طلخا" },
  ]), [], "everyone else's save asks nothing of these lists");
  assert.equal(egdMatchNote({ branch: [], failed: false, own: ["1", "2", "3", "4", "5", "6"], twoPharmacies: [] }), "EGD's own list now has the same brick for 6 pharmacies.");

  // The real saves, against the tables they write.
  const MAP = "source_of_sales_customer_map";
  const NAMES = "source_of_sales_territory_aliases";
  const world = (): StandIn => ({
    tables: {
      [MAP]: [
        { ...own(1, "EG", "601", SPELT, "B1"), active: true },
        { ...own(2, "EG", "700", "صيدلية اخرى", "B1"), active: true },
      ] as Row[],
      [NAMES]: [{ ...branch(NAME, "B1"), active: true, target_type: "brick" }],
      source_of_sales_areas: ["A1", "A2"].map((area_code) => ({ active: true, area_code, area_name: area_code, region_code: "R2" })),
      source_of_sales_blocks: [{ active: true, area_code: "A2", block_code: "K", description: "K", region_code: "R2" }],
      source_of_sales_bricks: [["B1", "A1", null], ["B2", "A2", null], ["B9", "A1", "B2"]].map(([brick_id, area_code, superseded_by_brick_id]) =>
        ({ active: true, area_code, block_code: "K", brick_id, brick_name: brick_id, region_code: "R2", superseded_by_brick_id })),
      source_of_sales_distributors: ["EG", "EG-BR", "PS"].map((distributor_code) => ({ active: true, distributor_code, distributor_name: distributor_code })),
      source_of_sales_regions: [{ active: true, region_code: "R2", region_name: "R2" }],
    },
  });
  const customer = (standIn: StandIn, code: string) => standIn.tables[MAP]!.find((row) => row.customer_code === code)!;
  const branchBricks = (standIn: StandIn) => standIn.tables[NAMES]!.filter((row) => row.active).map((row) => row.target_code);

  const forward = world();
  await withPostgrestStandIn(forward, async () => {
    const { egdLists } = await upsertTerritoryAlias({ actorLoginId: "T-1", brickId: "B2", raw: NAME });
    assert.equal(egdLists, `EGD's own list now has the same brick for ${SPELT}.`, "the screen says it");
  });
  const matched = customer(forward, "601");
  assert.deepEqual([matched.brick_id, matched.area_code, matched.region_code, matched.confidence, matched.mapped_by], ["B2", "A2", "R2", 100, "T-1"], "🔴 at 100, or the district in EGD's next file moves it away again");
  assert.equal(customer(forward, "700").brick_id, "B1", "nobody else moves");
  const trail = forward.tables.source_of_sales_mapping_audit!.find((row) => row.entity_type === "customer_map")!;
  assert.deepEqual([trail.entity_key, trail.distributor_code, (trail.before_json as Row).brick_id, (trail.before_json as Row).confidence, (trail.after_json as Row).brick_id], ["601", "EG", "B1", 95, "B2"], "the history keeps what it replaced");

  const reverse = world();
  const seen = await withPostgrestStandIn(reverse, async () => {
    const { egdLists } = await addCustomerMapRow({ actorLoginId: "T-1", brickId: "B2", customerCode: "601", customerName: SPELT, distributorCode: "EG" });
    assert.equal(egdLists, `EGD Branch now has the same brick for ${NAME}.`);
  });
  assert.deepEqual(branchBricks(reverse), ["B2"]);
  assert.deepEqual(writesTo(seen, NAMES).map((entry) => [entry.method, writtenRow(entry).active]), [["PATCH", false], ["POST", true]], "🔴 the old brick is switched off first, or the one-brick index refuses the new one");

  const picks = [{ code: "B2", raw: NAME, type: "territory" as const }];
  const byPerson = world();
  await withPostgrestStandIn(byPerson, async () => {
    const result = await saveMappings(picks, { matchEgdListsFor: "T-1" });
    assert.match(result.egdLists, /^EGD's own list now has the same brick/);
  });
  assert.equal(customer(byPerson, "601").brick_id, "B2");
  const byMachine = world();
  await withPostgrestStandIn(byMachine, async () => { assert.equal((await saveMappings(picks)).egdLists, ""); });
  assert.equal(customer(byMachine, "601").brick_id, "B1", "🔴 a machine's save changes one list only");

  const moved = world();
  await withPostgrestStandIn(moved, async () => {
    assert.match((await upsertTerritoryAlias({ actorLoginId: "T-1", brickId: "B9", raw: NAME })).egdLists, /could not be matched, so save the brick there too\.$/);
  });
  assert.equal(customer(moved, "601").brick_id, "B1", "🔴 a brick kept only as history is never copied across");

  const down = world();
  down.failReads = { [MAP]: { body: { message: "down" }, status: 500 } };
  await withPostgrestStandIn(down, async () => {
    assert.match((await upsertTerritoryAlias({ actorLoginId: "T-1", brickId: "B2", raw: NAME })).egdLists, /could not be matched/, "a failure is said, and never thrown at a save that already landed");
  });
  assert.deepEqual(branchBricks(down), ["B2"], "his own save stands");

  // Every door a person saves a brick through, and none a machine does.
  const read = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
  const body = (source: string, from: string) => { const at = source.indexOf(from); assert.ok(at >= 0, from); return source.slice(at, source.indexOf("\n}\n", at)); };
  const mapping = read("src/lib/sales/normalizer/mapping.ts");
  const customerMap = read("src/lib/sales/normalizer/customer-map.ts");
  assert.match(body(mapping, "export async function upsertTerritoryAlias"), /matchEgdLists\(/);
  assert.match(body(mapping, "export async function learnFromUploadedMappings"), /matchEgdListsFor: actorLoginId/);
  assert.match(body(customerMap, "export async function addCustomerMapRow"), /matchEgdLists\(/);
  assert.match(body(customerMap, "export async function importCustomerMap"), /matchEgdLists\(/);
  assert.match(body(read("src/lib/sales/sos-mapping-templates.ts"), "export async function importSosTerritoryMappingWorkbook"), /matchEgdListsFor:/);
  assert.match(read("app/api/sales/monthly-import/save-mappings/route.ts"), /matchEgdListsFor:/);
  assert.match(read("app/api/sales/normalizer/mappings/save/route.ts"), /matchEgdListsFor:/);
  assert.doesNotMatch(body(customerMap, "export async function applyCustomerBrickCorrections"), /matchEgdLists/, "🔴 an upload correcting itself is not his decision");
  assert.doesNotMatch(read("app/api/sales/normalizer/mappings/auto-map/route.ts"), /matchEgdLists/, "🔴 nor is Auto-map");
  assert.doesNotMatch(read("src/lib/sales/normalizer/service.ts"), /matchEgdLists/, "🔴 nor is learning from a file");
}
