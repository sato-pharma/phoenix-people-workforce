import assert from "node:assert/strict";

import ExcelJS from "exceljs";

import { selectCorrectionRows } from "@/lib/sales/normalizer/customer-map";
import { loadCrosswalks } from "@/lib/sales/normalizer/crosswalks";
import { normalizeRawWorkbook } from "@/lib/sales/normalizer/engine";
import { IBN_SINA_LISTS, IBN_SINA_ONE_BRICK_SOURCE, ibnSinaRuledBrick, indexIbnSinaRulings, loadIbnSinaRulings } from "@/lib/sales/normalizer/ibn-sina-one-brick";
import { RAW_DISTRIBUTOR_PROFILES } from "@/lib/sales/normalizer/profiles";
import { normalizeAliasKey, resolveBrick } from "@/lib/sales/normalizer/resolvers";
import type { Crosswalks } from "@/lib/sales/normalizer/types";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { withPostgrestStandIn, type Row, type StandIn } from "./support/postgrest-stand-in.ts";

/**
 * A pharmacy the owner ruled on in one of Ibn Sina's lists keeps that brick in the others too (owner,
 * 25 Dec 2026: "Build that"). Names, codes, bricks and addresses are made up.
 */
const NAME = "ص / تجربة النور";
const ADDRESS = "شارع التجربة بجوار مدرسة النموذج";
const ruling = (distributor_code: string, customer_code: string, brick_id: string, customer_name: string | null = NAME, address: string | null = ADDRESS) =>
  ({ address, brick_id, customer_code, customer_name, distributor_code });

const brick = (brickId: string, areaCode: string) =>
  [brickId, { areaCode, areaName: areaCode, blockCode: "K", brickId, brickName: brickId, regionCode: "R", regionName: "R" }] as const;
const crosswalks = (over: Partial<Crosswalks> = {}): Crosswalks => ({
  areaAliasByKey: new Map(),
  areaByCode: new Map(),
  brickById: new Map([brick("RULED", "A2"), brick("DISTRICT", "A1"), brick("OWN", "A3")]),
  customerBrickByCanonicalKey: new Map(),
  customerBrickByKey: new Map(),
  productAliasByKey: new Map(),
  productByCanonicalCode: new Map(),
  productByCode: new Map([["TS001", { factoryPrice: 10, line: "Pedia", productCode: "TS001", productName: "Test 1" }]]),
  productByName: new Map(),
  regionAliasByKey: new Map(),
  regionByCode: new Map(),
  territoryAliasByKey: new Map([[normalizeAliasKey("WIDE DISTRICT"), { targetCode: "DISTRICT", targetType: "brick" as const }]]),
  ...over,
});

async function upload(distributorCode: string, maps: Crosswalks, rows: ReadonlyArray<{ address?: string; code: string; name?: string }>) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Sheet1");
  sheet.addRow(["Item Code", "Item Name", "Quantity", "Date", "Client Code", "Client Name", "Address_En", "Address_Ar", "Brick Name"]);
  for (const row of rows) sheet.addRow(["TS001", "Test 1", 1, "2026-11-20", row.code, row.name ?? NAME, "", row.address ?? ADDRESS, "WIDE DISTRICT"]);
  const profile = RAW_DISTRIBUTOR_PROFILES.find((entry) => entry.distributorCode === distributorCode);
  assert.ok(profile, distributorCode);
  return normalizeRawWorkbook(Buffer.from(await workbook.xlsx.writeBuffer()), profile, maps);
}

export async function runIbnSinaOneBrickTests() {
  const rulings = indexIbnSinaRulings([ruling("IS", "900100", "RULED")]);
  const ask = (over: Partial<Parameters<typeof ibnSinaRuledBrick>[0]> = {}, known = rulings) =>
    ibnSinaRuledBrick({ addresses: ["", ADDRESS], customerCode: "900100", customerName: NAME, distributorCode: "IS-L", ...over }, known);

  // Whose rulings, and for whom.
  assert.ok(["IS", "IS-S", "IS-L"].every((code) => IBN_SINA_LISTS.includes(code)), "all three of Ibn Sina's lists");
  assert.equal(ask(), "RULED", "his brick in the first list is the Lacto copy's brick too");
  assert.equal(ask({ distributorCode: "IS-S" }), "RULED");
  assert.equal(ask({ customerCode: "0900100" }), "RULED", "a leading zero is the same customer, as the import reads it");
  assert.equal(ask({ distributorCode: "PS" }), null, "🔴 another company's customer 900100 is somebody else");
  assert.equal(ask({}, indexIbnSinaRulings([ruling("PS", "900100", "RULED")])), null, "🔴 and its ruling is not Ibn Sina's");
  assert.equal(ask({ customerCode: "900101" }), null, "a customer he never ruled on");
  assert.equal(ask({ customerCode: "" }), null);
  assert.equal(ibnSinaRuledBrick({ customerCode: "900100", distributorCode: "IS-L" }, undefined), null);

  // Two rulings.
  assert.equal(ask({}, indexIbnSinaRulings([ruling("IS", "900100", "RULED"), ruling("IS-S", "900100", "OWN")])), null, "🔴 two of his rulings on two bricks settle nothing");
  assert.equal(ask({}, indexIbnSinaRulings([ruling("IS", "900100", "RULED"), ruling("IS-S", "0900100", "RULED")])), "RULED", "two that agree do");

  // A number that was given to another pharmacy.
  assert.equal(ask({ addresses: ["", "ميدان اخر امام المستشفى العام"], customerName: "صيدلية مختلفة تماما" }), null, "🔴 another name at another address is another pharmacy");
  assert.equal(ask({ customerName: "صيدلية مختلفة تماما" }), "RULED", "a new name at the same address is the same shop");
  assert.equal(ask({ addresses: ["", "ميدان اخر امام المستشفى العام"] }), "RULED", "the same name with its address written another way");
  assert.equal(ask({}, indexIbnSinaRulings([ruling("IS", "900100", "RULED", null, null)])), "RULED", "a ruling saved without a name still counts: they share one numbering");

  // The order: his ruling on this copy itself, then on the other copy, then what the sheet says.
  const label = { customerKey: "IS-L 900100", distributorCode: "IS-L", territoryValues: ["WIDE DISTRICT"] };
  assert.equal(resolveBrick(label, crosswalks())?.brickId, "DISTRICT", "with no ruling, the district as before");
  const followed = resolveBrick({ ...label, ruledElsewhereBrickId: "RULED" }, crosswalks());
  assert.deepEqual([followed?.brickId, followed?.areaCode, followed?.source], ["RULED", "A2", "ruled-elsewhere"], "🔴 before the district the sheet prints");
  const own = crosswalks({ customerBrickByKey: new Map([["IS-L 900100", "OWN"]]), ownerVerifiedCustomerKeys: new Set(["IS-L 900100"]) });
  assert.equal(resolveBrick({ ...label, ruledElsewhereBrickId: "RULED" }, own)?.brickId, "OWN", "🔴 his ruling on this very copy comes first");
  assert.equal(resolveBrick({ ...label, ruledElsewhereBrickId: "GONE" }, crosswalks())?.brickId, "DISTRICT", "a brick that no longer exists is not followed");

  // A whole sheet, read by the real profile.
  const maps = crosswalks({ customerBrickByKey: new Map([["IS-L 900100", "DISTRICT"]]), ibnSinaRulings: rulings });
  const sheet = await upload("IS-L", maps, [{ code: "900100" }, { code: "900200", name: "ص / لم يحكم فيها" }]);
  assert.deepEqual(sheet.coded.map((row) => [row.brickId, row.areaCode]), [["RULED", "A2"], ["DISTRICT", "A1"]], "🔴 the ruled one follows him, the other its district");
  assert.deepEqual(sheet.customerBrickCorrections.map((c) => [c.customerCode, c.brickId, c.previousBrickId, c.source]), [
    ["900100", "RULED", "DISTRICT", "ruling"],
    ["900200", "DISTRICT", null, "sheet"],
  ], "🔴 and the saved list learns it as a ruling followed, never as the sheet's word");

  // How it is stored.
  const stored = selectCorrectionRows(sheet.customerBrickCorrections, new Map([
    ["RULED", { areaCode: "A2", brickId: "RULED", regionCode: "R" }],
    ["DISTRICT", { areaCode: "A1", brickId: "DISTRICT", regionCode: "R" }],
  ]), new Set<string>(), "T-1");
  assert.deepEqual(stored.rows.map((row) => row.source), [IBN_SINA_ONE_BRICK_SOURCE, "sheet-verified"]);
  assert.ok(stored.rows.every((row) => !Object.hasOwn(row, "confidence")), "🔴 a copy that followed never becomes a ruling of its own, or it would stay behind when he changes his mind");

  // Reading the rulings.
  const MAP = "source_of_sales_customer_map";
  const row = (id: number, code: string, over: Row = {}): Row => ({ ...ruling("IS", code, "RULED"), active: true, confidence: 100, id, ...over });
  const world: StandIn = {
    tables: {
      [MAP]: [
        ...Array.from({ length: 1001 }, (_, index) => row(index + 1, String(700000 + index))),
        row(2001, "800001", { confidence: 95 }),
        row(2002, "800002", { active: false }),
        row(2003, "800003", { distributor_code: "PS" }),
      ],
    },
  };
  await withPostgrestStandIn(world, async () => {
    const codes = (await loadIbnSinaRulings(getSupabaseAdmin())).map((entry) => String(entry.customer_code));
    assert.deepEqual(codes.filter((code) => code.startsWith("8")), [], "🔴 only his rulings, still in use, in Ibn Sina's lists");
    assert.equal(new Set(codes).size, 1001, "every page is read");
    assert.equal((await loadCrosswalks()).ibnSinaRulings?.get("700000")?.[0]?.brickId, "RULED", "🔴 the lists an upload is read with carry them");
  });
  world.failReads = { [MAP]: { body: { message: "down" }, status: 500 } };
  await withPostgrestStandIn(world, async () => {
    await assert.rejects(loadIbnSinaRulings(getSupabaseAdmin()), /Could not read the saved Ibn Sina bricks/, "🔴 a failed read stops the sheet, it never reads as no rulings");
  });
}
