import assert from "node:assert/strict";

import {
  isQemaNoTownFlatCustomer,
  planShares,
  QEMA_NO_TOWN_FLAT_CUSTOMER_NAMES,
  splitTargetsFor,
  WAREHOUSE_NATIONAL_SPLIT_FLAT_QTY,
  type SplitRegions,
  type StoreSplitRow,
} from "../src/lib/sales/store-sales-city-split.ts";
import { referenceQemaShares } from "./qema-warehouse-split.test.ts";

/**
 * 🔒 EL QEMA CUSTOMERS WHOSE NAME CARRIES NO TOWN ARE SPREAD FLAT — owner, 6 Dec 2026.
 *
 * Loading November 2026 from his own lists, eight customers named no town at all and one
 * (فريندس فارم دار السلام) named a place that is both a Cairo district and a Sohag town. His answers:
 * "distrbute them flat" and "all". So each takes band 3, "nationwide, equal shares", at ANY quantity —
 * a 12-pack invoice included — and the صعيد pass still runs on the result.
 *
 * Every share is compared with `referenceQemaShares`, the second reading of the El Qema rule that
 * shares no code with `splitTargetsFor`, judged at the band-3 boundary. A town-named customer of the
 * same size, on the same origin, must stay in band 1.
 */

const PEDIA_OTHERS: ReadonlySet<string> = new Set([
  "CA5", "D17", "OT1", "OT2", "OT4", "OT5", "OT7", "OT8", "OT9", "OT10",
]);

const REGIONS: SplitRegions = {
  areasByRegion: new Map<string, ReadonlySet<string>>([
    ["CA", new Set(["CA1", "CA2", "CA3", "CA4", "CA6"])],
    ["OT", PEDIA_OTHERS],
  ]),
  others: PEDIA_OTHERS,
};

/** A 12-pack Lacto order on the placeholder origin the no-town mappings use (Nasr City, CA2). */
const BASE: StoreSplitRow = {
  areaCode: "CA2",
  clientCode: "سانوس فارم",
  clientName: "سانوس فارم",
  distributorCode: "QM",
  includedInClosing: true,
  isDirect: false,
  officialLine: "Pedia",
  productCode: "LA001",
  qty: 12,
  salesValue: 3_240,
};

const row = (over: Partial<StoreSplitRow> = {}): StoreSplitRow => ({ ...BASE, ...over });

const round = (value: number) => Number(value.toFixed(9));

/** Band 3 names itself first; the صعيد pass may add ", Upper Egypt redistributed" after it. */
const isFlatBand = (group: string | undefined) => String(group ?? "").startsWith("nationwide, equal shares");

function sharesOf(subject: StoreSplitRow, total: number): Map<string, number> {
  const plan = splitTargetsFor(subject, subject.qty, REGIONS);
  assert.ok(plan, "a CA2 row always has a plan");
  const shares = planShares(plan, total);
  const out = new Map<string, number>();
  plan.areas.forEach((area, index) => out.set(area, round((out.get(area) ?? 0) + shares[index])));
  return out;
}

function referenceOf(bandQty: number, total: number): Map<string, number> {
  const out = new Map<string, number>();
  for (const [area, amount] of referenceQemaShares("CA2", bandQty, total, PEDIA_OTHERS)) {
    if (amount !== 0) out.set(area, round(amount));
  }
  return out;
}

function withoutZeros(shares: Map<string, number>): Map<string, number> {
  return new Map([...shares].filter(([, amount]) => amount !== 0));
}

export function runQemaNoTownFlatTests() {
  // The nine names, exactly as he was shown them.
  assert.equal(QEMA_NO_TOWN_FLAT_CUSTOMER_NAMES.length, 9, "eight no-town names plus فريندس فارم دار السلام");

  // ── Every one of the nine takes band 3 on a 12-pack order ───────────────────────────────────────
  for (const name of QEMA_NO_TOWN_FLAT_CUSTOMER_NAMES) {
    const subject = row({ clientCode: name, clientName: name });
    assert.ok(isQemaNoTownFlatCustomer(subject), `${name} is a no-town customer`);
    const plan = splitTargetsFor(subject, 12, REGIONS);
    assert.ok(plan, `${name} has a plan`);
    assert.ok(isFlatBand(plan.group), `${name}: 12 packs is band 3, not band 1 (got ${plan.group})`);
    assert.deepEqual(
      withoutZeros(sharesOf(subject, 12)),
      referenceOf(WAREHOUSE_NATIONAL_SPLIT_FLAT_QTY, 12),
      `${name}: the 12 packs spread exactly as a 700-pack warehouse would`,
    );
  }

  // The spread reaches far beyond the origin's own city: Cairo is six areas, the flat band is the
  // whole line less Others, so this is the one assertion a band-1 plan can never pass.
  const flat = sharesOf(row(), 12);
  assert.ok(withoutZeros(flat).size > 20, "a flat order reaches the whole republic, not Cairo alone");
  assert.equal(flat.get("CA5") ?? 0, 0, "Down town is in Pedia's Others and receives nothing");
  // Each share above is rounded to nine places, so their sum is held to a tolerance, not to equality.
  const kept = [...flat.values()].reduce((sum, amount) => sum + amount, 0);
  assert.ok(Math.abs(kept - 12) < 1e-6, `the split keeps every pack (kept ${kept})`);

  // ── The control: a customer that names its town stays in band 1 ─────────────────────────────────
  const townNamed = row({ clientCode: "طيبه المنزله", clientName: "طيبه المنزله" });
  assert.equal(isQemaNoTownFlatCustomer(townNamed), false, "a town-named customer is not on the list");
  const townPlan = splitTargetsFor(townNamed, 12, REGIONS);
  assert.ok(townPlan, "the control has a plan");
  assert.equal(isFlatBand(townPlan.group), false, `a 12-pack town-named order stays local (got ${townPlan.group})`);
  assert.deepEqual(withoutZeros(sharesOf(townNamed, 12)), referenceOf(12, 12), "band 1, by the reference");

  // ── Matching ────────────────────────────────────────────────────────────────────────────────────
  // ة and ه are the same letter to the folding, so a re-typed name still matches.
  assert.ok(
    isQemaNoTownFlatCustomer(row({ clientCode: "", clientName: "شركة الدواء المصرية" })),
    "a re-spelled name still matches",
  );
  // With no ACCOUNT_ID the NAME is the customer code, so a row whose name cell is empty still matches.
  assert.ok(
    isQemaNoTownFlatCustomer(row({ clientCode: "بيكس للادويه", clientName: "" })),
    "the code carries the name when ACCOUNT_ID is blank",
  );
  // It is El Qema's rule alone: the same name from another distributor is an ordinary customer.
  const elsewhere = row({ distributorCode: "OS" });
  assert.equal(isQemaNoTownFlatCustomer(elsewhere), false, "another distributor's customer is not on the list");
  assert.equal(
    isFlatBand(splitTargetsFor(elsewhere, 12, REGIONS)?.group),
    false,
    "another distributor never takes El Qema's flat band",
  );
  // And El Qema's rule is a Pedia rule: off Pedia the ordinary city split stands.
  assert.equal(
    isFlatBand(splitTargetsFor(row({ officialLine: "Anti Infective" }), 12, REGIONS)?.group),
    false,
    "off Pedia, the no-town list changes nothing",
  );
}
