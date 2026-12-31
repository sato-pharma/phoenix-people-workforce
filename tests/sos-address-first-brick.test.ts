import assert from "node:assert/strict";

import { addressBrick, isFiledOnAnotherBrick } from "../src/lib/sales/normalizer/address-brick.ts";
import { addressCorrectionsToHeal, healAddressCorrectionHistory } from "../src/lib/sales/normalizer/customer-map.ts";
import { resolveBrick } from "../src/lib/sales/normalizer/resolvers.ts";
import type { BrickRef, Crosswalks, CustomerBrickCorrection } from "../src/lib/sales/normalizer/types.ts";

// THE ADDRESS IS THE FIRST SOURCE OF TRUST (owner, 2026-10-13). A brick named in the customer's own
// address outranks the distributor's territory label and the stored customer mapping; only an owner
// ruling (confidence 100) and a direct brick id stand above it. The 13 Oct 2026 audit found 1,463 map
// rows whose address named another brick — 380 of them in another area — and the importer had been
// re-stamping every one of them from the label or the stale map each month.
export async function runSosAddressFirstBrickTests() {
  const brick = (brickId: string, brickName: string, areaCode: string, regionCode = "UE"): BrickRef => ({
    areaCode, areaName: areaCode, blockCode: `BL-${areaCode}`, blockName: "", brickId, brickName, regionCode, regionName: regionCode,
  });
  const bricks = [
    brick("B1", "مدينة سوهاج", "UE5"),
    brick("B2", "طهطا", "UE5"),
    brick("B3", "جرجا", "UE6"),
    brick("B4", "البلينا", "UE6"),
    brick("B6", "الصالحية", "D24", "D2"), // a Sharkia namesake in another region
    brick("B7", "الصالحية", "UE7"),
    brick("B8", "قوص", "UE7"), // moved: kept as history, must never be picked
    brick("B9", "قوص", "UE8"),
  ];
  const base = {
    areaAliasByKey: new Map(),
    areaByCode: new Map(),
    brickById: new Map(bricks.map((b) => [b.brickId, b])),
    customerBrickByCanonicalKey: new Map(),
    customerBrickByKey: new Map([
      ["PS CITY", "B1"],
      ["PS TAHTA", "B2"],
      ["PS RULED", "B2"],
      ["PS GERGA", "B3"],
      ["PS SALHIA", "B7"],
    ]),
    movedBrickIds: new Set(["B8"]),
    ownerVerifiedCustomerKeys: new Set(["PS RULED"]),
    productAliasByKey: new Map(),
    productByCanonicalCode: new Map(),
    productByCode: new Map(),
    regionAliasByKey: new Map(),
    regionByCode: new Map(),
    territoryAliasByKey: new Map([["tahta district", { targetCode: "B2", targetType: "brick" }]]),
  } as unknown as Crosswalks;
  const resolve = (customerKey: string | null, address: string | (string | null)[], extra: Record<string, unknown> = {}) =>
    resolveBrick({
      addressValues: Array.isArray(address) ? address : [address],
      customerKey,
      distributorCode: "PS",
      ...extra,
    }, base);

  // ── 1. The address beats the stored mapping, inside the area… ───────────────────────────────
  const sameArea = resolve("PS CITY", "طهطا - بجوار الموقف");
  assert.equal(sameArea?.brickId, "B2", "a town named in the address must replace the stored city brick");
  assert.equal(sameArea?.source, "address", "and say it came from the address, so the self-heal updates the map");

  // …and across areas, when the address names nothing in the current one.
  const crossArea = resolve("PS TAHTA", "جرجا - بجوار المستشفى");
  assert.equal(crossArea?.brickId, "B3");
  assert.equal(crossArea?.areaCode, "UE6", "the sale moves to the area the address names");

  // ── 2. The address beats the distributor's territory LABEL — the headline of the ruling ──────
  const overLabel = resolve("PS NEW", "جرجا", { territoryValues: ["Tahta District"] });
  assert.equal(overLabel?.brickId, "B3", "a brick named in the address must outrank the label's brick");
  assert.equal(overLabel?.source, "address");
  // With no address, the label still decides exactly as before.
  assert.equal(resolve("PS NEW", "", { territoryValues: ["Tahta District"] })?.source, "territory");

  // ── 3. An owner ruling (confidence 100) outranks the address, and the label too ─────────────
  const ruled = resolve("PS RULED", "جرجا", { territoryValues: ["Tahta District"] });
  assert.equal(ruled?.brickId, "B2", "nothing below an owner ruling may override it");
  assert.equal(ruled?.source, "customer", "source stays customer so the self-heal never rewrites a ruling");

  // ── 4. The address must DISAGREE to move anything ───────────────────────────────────────────
  assert.equal(resolve("PS TAHTA", "طهطا جرجا")?.brickId, "B2", "an address naming the current brick keeps it");
  assert.equal(resolve("PS GERGA", "مدينة سوهاج")?.brickId, "B3", "a governorate city alone never moves a pharmacy");
  assert.equal(resolve("PS TAHTA", "ش جرجا - امام البنك")?.brickId, "B2", "a street is not a place");
  assert.equal(resolve("PS TAHTA", "كفر جرجا")?.brickId, "B2", "a name inside a longer village name is not that place");
  assert.equal(resolve("PS TAHTA", "جرجا البلينا")?.brickId, "B2", "two bricks named is ambiguous: keep the baseline");
  // Across areas, naming anything in the current area keeps the pharmacy there — here its block.
  const blockNamed = {
    ...base,
    brickById: new Map([...base.brickById].map(([id, b]) => [id, id === "B2" ? { ...b, blockName: "المراغة" } : b])),
  } as unknown as Crosswalks;
  assert.equal(
    addressBrick({ addressValues: ["المراغة - جرجا"], baseline: { areaCode: "UE5", brickId: "B2", regionCode: "UE" }, distributorCode: "PS" }, blockNamed),
    null,
    "an address naming the current brick's block never moves the pharmacy to another area",
  );
  // A capped address whose markaz was cut to a stub that begins a place in the current area.
  assert.equal(
    addressBrick({ addressValues: ["بجوار السلخانه – جرجا – مركز ط"], baseline: { areaCode: "UE5", brickId: "B1", regionCode: "UE" }, distributorCode: "PS" }, base),
    null,
    "\"مركز ط\" may be مركز طهطا — never move out of the area on the village name alone",
  );

  // ── 5. Namesakes: only inside the region, never a moved (history) brick ──────────────────────
  const region = resolve("PS TAHTA", "الصالحية");
  assert.equal(region?.brickId, "B7", "the namesake in the pharmacy's own region is the one meant");
  const moved = resolve("PS SALHIA", "مركز قوص");
  assert.equal(moved?.brickId, "B9", "a brick kept as history after a move is never picked");

  // الزهور is a street, a compound and a district all over Cairo, and one Nasr City brick carries the name
  // (owner, 25 Dec 2026: "Fix الزهور"). The word alone never pulls a pharmacy into that brick.
  const cairo = {
    ...base,
    brickById: new Map([
      brick("ZOHOUR", "الزهور", "CA2", "CA"), brick("NAKHL", "عزبة النخل", "CA4", "CA"),
      brick("NASR", "مدينة نصر", "CA2", "CA"), brick("MOKATTAM", "المقطم", "CA2", "CA"),
    ].map((b) => [b.brickId, b])),
  } as unknown as Crosswalks;
  const cairoBrick = (address: string, areaCode: string, brickId: string) =>
    addressBrick({ addressValues: [address], baseline: { areaCode, brickId, regionCode: "CA" }, distributorCode: "RM" }, cairo);
  assert.equal(cairoBrick("63 عبد الحميد الشامى الزهور", "CA4", "NAKHL"), null, "الزهور alone never moves a عزبة النخل pharmacy to Nasr City");
  assert.equal(cairoBrick("حي الزهور", "CA2", "NASR"), null, "nor between two bricks of the same area");
  assert.equal(cairoBrick("5 الزهور - المقطم", "CA4", "NAKHL")?.brickId, "MOKATTAM", "a real town beside it still decides");

  // الرحمانية is one Beheira town with a brick of its name in Behira 1 and in Kafr El-Sheikh 2. Overseas sells it
  // under Desouk, so its address was read in Kafr El-Sheikh's region and a new pharmacy landed there (owner,
  // 25 Dec 2026: "File them in Behira 1").
  const delta = {
    ...base,
    brickById: new Map([
      brick("B200-4", "الرحمانية", "D17", "D1"), brick("B182-2", "الرحمانيه", "AB4", "AB"),
      brick("B199-8", "دسوق", "D16", "D1"), brick("B200-1", "قلين", "D17", "D1"), brick("B199-1", "مدينة كفر الشيخ", "D16", "D1"),
      brick("B182-1", "شبراخيت", "AB4", "AB"), brick("B209-9", "نجع حمادي", "UE8", "UE"),
    ].map((b) => [b.brickId, b])),
  } as unknown as Crosswalks;
  const rahmaniya = (address: string, brickId: string, maps = delta) => {
    const at = maps.brickById.get(brickId)!;
    return addressBrick({ addressValues: [address], baseline: { areaCode: at.areaCode, brickId, regionCode: at.regionCode }, distributorCode: "PS" }, maps)?.brickId ?? null;
  };
  for (const address of ["الرحمانية ش جسر النيل", "قرية درشابه الرحمانيه", "محطة الرحمانية مركز الرحمانية", "الرحمانية - البحيرة"]) {
    assert.equal(rahmaniya(address, "B199-8"), "B182-2", `a دسوق-labelled pharmacy in الرحمانية is filed in Behira 1: ${address}`);
  }
  assert.equal(rahmaniya("الرحمانية", "B200-1"), "B182-2", "from the area of the other الرحمانية brick too");
  assert.equal(rahmaniya("الرحمانية", "B200-4"), "B182-2", "and one left on that brick without a ruling moves with the next file");
  assert.equal(rahmaniya("الرحمانية", "B182-1"), "B182-2", "its own region reads it as before");
  assert.equal(rahmaniya("ش الجيش دسوق", "B199-8"), null, "a دسوق address stays in دسوق");
  assert.equal(rahmaniya("شارع الرحمانية دسوق", "B199-8"), null, "a street called الرحمانية is not the town");
  assert.equal(rahmaniya("الرحمانية", "B209-9"), null, "Qena has villages of the name: no other region reads it as Beheira's");
  assert.equal(rahmaniya("الرحمانية كفر الشيخ", "B200-1"), null, "an address that states Kafr El-Sheikh is not taken out of it");
  // كفر الشيخ حسن is a village of the Beheira town, so its first two words are not the governorate.
  for (const address of ["كفر الشيخ حسن الرحمانية البحير", "حسن الرحمانيه كفر الشيخ", "كفرالشيخ حسن الرحمانية البحيرة"]) {
    assert.equal(rahmaniya(address, "B199-8"), "B182-2", `a village of الرحمانية is filed with it: ${address}`);
  }
  assert.equal(rahmaniya("ش حسن كفر الشيخ", "B199-8"), null, "without الرحمانية, كفر الشيخ stays the governorate");
  const retired = { ...delta, movedBrickIds: new Set(["B182-2"]) } as unknown as Crosswalks;
  assert.equal(rahmaniya("الرحمانية", "B199-8", retired), "B200-4", "never onto a brick a later move left as history");
  assert.equal(isFiledOnAnotherBrick("B200-4"), true);
  assert.equal(isFiledOnAnotherBrick("B182-2"), false);

  // فوه moved from Kafr El-Sheikh 2 to Kafr El-Sheikh 1 on 1 August 2026; its old brick keeps the name and the months
  // before. Ibn Sina's district "FOHA - MOTOBAS" holds both towns and means the Kafr El-Sheikh 2 side, so the address
  // must be what takes فوه out of it, and must leave مطوبس in it (owner, 28 Dec 2026: "fix the cause").
  const kafr = {
    ...base,
    brickById: new Map([
      brick("B200-5", "فوه - كفر الشيخ 2", "D17", "D1"), brick("B199-9", "فوه", "D16", "D1"),
      brick("B200-6", "مطوباس", "D17", "D1"), brick("B199-1", "كفر الشيخ", "D16", "D1"), brick("B200-3", "سيدى سالم", "D17", "D1"),
    ].map((b) => [b.brickId, b])),
    customerBrickByKey: new Map([["IS-S RULED", "B200-5"]]),
    ownerVerifiedCustomerKeys: new Set(["IS-S RULED"]),
  } as unknown as Crosswalks;
  const fowa = (address: string, brickId: string) =>
    addressBrick({ addressValues: [address], baseline: { areaCode: "D17", brickId, regionCode: "D1" }, distributorCode: "IS-S" }, kafr)?.brickId ?? null;
  for (const label of ["B200-5", "B200-6"]) {
    for (const address of ["فوه ش البرهامية كفرالشيخ", "فوةالسالمية كفرالشيخ", "ش المستشفى المركزى فوه", "فوةخلف مدرسة فوة الثانوية", "قبريطمركز فوه امام مسجد", "ش الفتح فوه", "فوهش الزهيرى بم احمد"]) {
      assert.equal(fowa(address, label), "B199-9", `a فوه address leaves the district's side: ${address}`);
    }
    assert.notEqual(fowa("امام موقف اسكندرية مطوبس", label), "B199-9", "a مطوبس address never goes to فوه");
    assert.equal(fowa("سيدى سالم ش الجيش طريق فوه", label) === "B199-9", false, "a road to فوه is not فوه");
    assert.notEqual(fowa("طريق فوه مطوبس", label), "B199-9", "the road between the two towns is not فوه");
    assert.notEqual(fowa("فوةمطوبس الزراعىامام مصنع فضل", label), "B199-9", "an address naming both towns is not moved out of the area");
    assert.equal(fowa("ارض المحاربين", label), null, "an address naming no town keeps the label's answer");
  }
  assert.equal(
    resolveBrick({ addressValues: ["فوه"], customerKey: "IS-S RULED", distributorCode: "IS-S" }, kafr)?.brickId,
    "B200-5",
    "an owner ruling still stands above the address",
  );
  assert.equal(isFiledOnAnotherBrick("B200-5"), true);
  assert.equal(isFiledOnAnotherBrick("B199-9"), false);

  // ── 6. Feeds the matcher does not read, and Ibn Sina's English column ─────────────────────────
  assert.equal(
    resolveBrick({ addressValues: ["جرجا"], customerKey: "PS TAHTA", distributorCode: "PS-T" }, base)?.brickId,
    "B2",
    "a tender feed's address is an institution, never read",
  );
  assert.equal(resolve("PS TAHTA", ["Gerga, Sohag", "جرجا"])?.brickId, "B3", "the Arabic column is the one read");

  // ── 7. With nothing else to go on, the address must also state the governorate ──────────────
  assert.equal(resolve(null, "جرجا"), null, "a bare village name with no region to check it against places nothing");
  assert.equal(resolve(null, "جرجا - سوهاج")?.brickId, "B3", "a village plus its governorate is enough");
  assert.equal(resolve(null, "جرجا - قنا"), null, "a village outside the governorate stated is a namesake");

  // ── 8. THE FUTURE HEALS THE PAST: an address move re-points the pharmacy's earlier sales ──────
  // Owner, 2026-10-13: "fix and heal historical and future". Only ADDRESS corrections that were
  // actually WRITTEN heal — a label correction updates the map and leaves history alone, and an
  // owner ruling is never written, so it never heals.
  const corrections: CustomerBrickCorrection[] = [
    { brickId: "B3", customerCode: "1001", distributorCode: "ps", previousBrickId: "B2", source: "address" },
    { brickId: "B3", customerCode: "1002", distributorCode: "PS", previousBrickId: "B2", source: "sheet" },
    { brickId: "B3", customerCode: "1003", distributorCode: "PS", previousBrickId: "B2" },
    { brickId: "B3", customerCode: "1004", distributorCode: "PS", previousBrickId: "B2", source: "address" },
    { brickId: "B9", customerCode: "1005", distributorCode: "PS", previousBrickId: null, source: "address" },
  ];
  const written = new Set(["PS 1001", "PS 1002", "PS 1003", "PS 1005"]); // 1004 was an owner ruling
  const heal = addressCorrectionsToHeal(corrections, written);
  assert.deepEqual(heal.map((c) => c.customerCode), ["1001", "1005"], "only written ADDRESS corrections heal history");

  const calls: Array<{ args: Record<string, unknown>; fn: string }> = [];
  const queued: Array<Record<string, unknown>> = [];
  let conflictKey = "";
  const fake = {
    from: (table: string) => ({
      upsert: (rows: Array<Record<string, unknown>>, opts: { onConflict: string }) => {
        assert.equal(table, "source_of_sales_brick_move_files", "the touched files go to the brick-move queue");
        queued.push(...rows); // one write per correction, as it lands (audit P4-06)
        conflictKey = opts.onConflict;
        return Promise.resolve({ error: null });
      },
    }),
    rpc: (fn: string, args: Record<string, unknown>) => {
      calls.push({ args, fn });
      const files = args.p_customer === "1001" ? ["batch-jan", "batch-feb"] : ["batch-feb"];
      return Promise.resolve({ data: [{ affected_batch_ids: files, updated_rows: files.length * 3 }], error: null });
    },
  };
  const healed = await healAddressCorrectionHistory(fake as never, heal);
  assert.deepEqual(calls.map((c) => c.fn), ["sos_reconcile_import_rows_from_customer_map", "sos_reconcile_import_rows_from_customer_map"]);
  assert.deepEqual(calls[0].args, { p_customer: "1001", p_distributor: "PS" }, "the distributor is normalized before the reconcile");
  assert.equal(healed.rows, 9);
  assert.equal(healed.files, 2, "each file is counted once however many pharmacies touched it");
  assert.equal(conflictKey, "old_brick_id,batch_id");
  assert.ok(queued.every((q) => q.refreshed_at === null && q.refresh_started_at === null), "a queued file waits for the drain");
  assert.deepEqual(
    queued.map((q) => `${String(q.old_brick_id)} ${String(q.batch_id)}`).sort(),
    ["B2 batch-feb", "B2 batch-jan", "B9 batch-feb"],
    "keyed by the brick the pharmacy left, or the one it joined when it had none",
  );
}
