import { addressBrick } from "@/lib/sales/normalizer/address-brick";
import { namesakeInRegions } from "@/lib/sales/normalizer/branch-regions";
import { foldArabicDigits } from "@/lib/sales/normalizer/header-normalize";
import type { BrickRef, Crosswalks } from "@/lib/sales/normalizer/types";

// Pure resolvers — no I/O, fully unit-tested. They translate a distributor's raw codes/text into
// Phoenix Product ID + Brick ID and derive the Area/Region hierarchy. Matching is done on a
// normalized key so spacing / case / Arabic punctuation differences don't break a lookup.

// Normalize a free-text alias for matching: trim, lowercase, collapse whitespace, drop Arabic
// tatweel + common separators so "الدقى / بين السريات" == "الدقي/بين السريات".
export function normalizeAliasKey(value: unknown): string {
  return foldArabicDigits(String(value ?? ""))
    .replace(/ـ/g, "") // tatweel
    .replace(/[إأآا]/g, "ا") // unify alef forms
    .replace(/ى/g, "ي")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

export function normalizeCodeKey(value: unknown): string {
  return foldArabicDigits(String(value ?? "")).trim().toUpperCase();
}

// Numeric-canonical key for leading-zero / number-vs-text drift. A code like "0001502731" (text)
// and "1502731" (read back as a number by Excel) must resolve to each other. Returns the digits
// with leading zeros stripped for a PURELY numeric code, else null (so alphanumeric codes such as
// "TE001" or "B100-11" are never collapsed). Used only as an additive fallback after the exact key.
export function numericCanonicalKey(value: unknown): string | null {
  const code = normalizeCodeKey(value);
  if (!/^\d+$/.test(code)) return null;
  return code.replace(/^0+(?=\d)/, "");
}

// item name / code -> Phoenix product code. NAME-FIRST (owner rule): pass 1 tries every value as a
// product NAME (master productByName index, then this distributor's learned name aliases); pass 2
// falls back to CODE (exact, numeric-canonical, then per-distributor code alias). Two passes so the
// name always wins over a colliding code regardless of the order values are supplied. Product aliases
// are per-distributor: the key is `${distributor} ${normalized alias}` (see crosswalks.loadCrosswalks).
export function resolveProduct(rawValues: (string | null | undefined)[], maps: Crosswalks, distributorCode = ""): string | null {
  const dist = normalizeCodeKey(distributorCode);
  // Pass 1 — NAME-FIRST
  for (const raw of rawValues) {
    const text = String(raw ?? "").trim();
    if (!text) continue;
    const nameKey = normalizeAliasKey(text);
    if (!nameKey) continue;
    const byName = maps.productByName?.get(nameKey);
    if (byName) return byName;
    if (dist) {
      const byNameAlias = maps.productAliasByKey.get(`${dist} ${nameKey}`);
      if (byNameAlias) return byNameAlias;
    }
  }
  // Pass 2 — CODE fallback
  for (const raw of rawValues) {
    const text = String(raw ?? "").trim();
    if (!text) continue;
    const code = normalizeCodeKey(text);
    if (maps.productByCode.has(code)) return code;
    const canon = numericCanonicalKey(code);
    if (canon) {
      const byCanon = maps.productByCanonicalCode.get(canon);
      if (byCanon) return byCanon;
    }
    if (dist) {
      const byCodeAlias = maps.productAliasByKey.get(`${dist} ${normalizeAliasKey(code)}`);
      if (byCodeAlias) return byCodeAlias;
    }
  }
  return null;
}

export type BrickResolution = { areaCode: string; brickId: string; regionCode: string; source: string } | null;

// Resolve the Phoenix Brick ID (and hence Area/Region). Priority (owner rule, 2026-10-13 — "the
// address is the first source of trust"; it replaces the 2026-07-07 order, which put the territory
// label first):
//  1. a direct Phoenix brick id the sheet already carries,
//  2. an OWNER RULING — a stored mapping at confidence 100 — which nothing below overrides; his ruling on
//     this customer itself first, then on the same pharmacy in another of Ibn Sina's lists,
//  3. a brick named in the customer's ADDRESS (address-brick.ts), when it disagrees with 4–6,
//  4. a territory text (brick name / district) via the territory alias — unless the distributor's own
//     branch says the place is in another region (branch-regions.ts),
//  5. an area text via the area alias (gives area+region, brick stays empty),
//  6. a customer code already mapped to a brick — when the sheet gave no BRICK-level signal.
// The label naming a BRICK still wins over an unruled stored mapping. An AREA-only label is coarser
// than a customer→brick mapping, so it does NOT win: the stored brick is used when it lies inside
// that area, and the area is kept when it does not (never move a sale across areas on a stored
// mapping). See engine.ts's customerBrickCorrections for the self-heal that keeps the stored
// mapping in sync when the sheet (its label or its address) disagrees with it.
export function resolveBrick(
  input: {
    addressValues?: (string | null | undefined)[];
    // The regions the branch that delivered serves (regionsOfBranch). A label pointing outside them is a namesake.
    branchRegions?: ReadonlySet<string> | null;
    brickIdValues?: (string | null | undefined)[];
    customerCanonicalKey?: string | null;
    // The customer is the distributor's own branch (DistributorProfile.branchNamePrefixes): only an
    // owner ruling on it places the row, never its unruled stored brick.
    customerIsBranch?: boolean;
    customerKey?: string | null;
    distributorCode?: string | null;
    // The brick he ruled for this pharmacy in another of its distributor's lists (ibn-sina-one-brick.ts).
    ruledElsewhereBrickId?: string | null;
    territoryValues?: (string | null | undefined)[];
  },
  maps: Crosswalks,
): BrickResolution {
  // 1) direct brick id
  for (const raw of input.brickIdValues ?? []) {
    const id = normalizeCodeKey(raw);
    if (id && maps.brickById.has(id)) {
      const b = maps.brickById.get(id)!;
      return { areaCode: b.areaCode, brickId: id, regionCode: b.regionCode, source: "direct" };
    }
  }
  // 2) an owner ruling. Source stays "customer" so engine.ts's self-heal never overwrites it.
  const storedBrickId = input.customerKey
    ? maps.customerBrickByKey.get(input.customerKey)
      ?? (input.customerCanonicalKey ? maps.customerBrickByCanonicalKey.get(input.customerCanonicalKey) : undefined)
    : undefined;
  const stored = storedBrickId ? maps.brickById.get(storedBrickId) : undefined;
  const ownerVerified = !!stored && (
    (input.customerKey ? (maps.ownerVerifiedCustomerKeys?.has(input.customerKey) ?? false) : false)
    || (input.customerCanonicalKey ? (maps.ownerVerifiedCustomerKeys?.has(input.customerCanonicalKey) ?? false) : false)
  );
  if (stored && ownerVerified) {
    return { areaCode: stored.areaCode, brickId: stored.brickId, regionCode: stored.regionCode, source: "customer" };
  }
  const ruledElsewhere = input.ruledElsewhereBrickId ? maps.brickById.get(input.ruledElsewhereBrickId) : undefined;
  if (ruledElsewhere) {
    return { areaCode: ruledElsewhere.areaCode, brickId: ruledElsewhere.brickId, regionCode: ruledElsewhere.regionCode, source: "ruled-elsewhere" };
  }
  // 4–6 give the baseline; 3) the address replaces it only when it names a different brick.
  const baseline = resolveFromLabelOrMap(input, maps);
  // Only a refused label lets the branch stand in for the governorate a lone address must state.
  const regions = !baseline && labelIsElsewhere(input, maps) ? input.branchRegions ?? undefined : undefined;
  const fromAddress = input.addressValues?.length
    ? addressBrick({ addressValues: input.addressValues, baseline, distributorCode: input.distributorCode ?? "", regions }, maps)
    : null;
  if (fromAddress) {
    return { areaCode: fromAddress.areaCode, brickId: fromAddress.brickId, regionCode: fromAddress.regionCode, source: "address" };
  }
  return baseline;
}

type LabelInput = { branchRegions?: ReadonlySet<string> | null; territoryValues?: (string | null | undefined)[] };

/** The label is known, but the branch that delivered says its place is in another region: it is never the thing to map. */
export function labelIsElsewhere(input: LabelInput, maps: Crosswalks): boolean {
  const regions = input.branchRegions;
  if (!regions) return false;
  return (input.territoryValues ?? []).some((raw) => {
    const key = normalizeAliasKey(raw);
    const hit = key ? maps.territoryAliasByKey.get(key) : undefined;
    const at = hit?.targetType === "brick" ? maps.brickById.get(normalizeCodeKey(hit.targetCode))
      : hit?.targetType === "area" ? maps.areaByCode.get(normalizeCodeKey(hit.targetCode)) : undefined;
    const region = at?.regionCode ?? (key ? normalizeCodeKey(maps.areaAliasByKey.get(key)?.regionCode) : "");
    return !!region && !regions.has(region);
  });
}

function resolveFromLabelOrMap(
  input: LabelInput & { customerIsBranch?: boolean; customerKey?: string | null; customerCanonicalKey?: string | null },
  maps: Crosswalks,
): BrickResolution {
  const served = (regionCode: string) => !input.branchRegions || input.branchRegions.has(normalizeCodeKey(regionCode));
  // 4) territory text -> brick / area (via the territory alias)
  //
  // An AREA-only hit is remembered, NOT returned. The sheet naming a brick outranks a stored
  // customer mapping — but the sheet naming only an AREA does not: the customer map may hold the
  // exact brick INSIDE that area, and taking the area instead throws that precision away. Returning
  // here is what put 3,282 of January's rows (1,356 customers) at area level while their exact
  // brick sat in source_of_sales_customer_map, active and valid — 733 of them the same customers
  // that failed the same way in June. It also contradicts the standing rule: always map on the
  // smallest brick available.
  // First area signal wins, preserving the old column-order behaviour.
  let areaOnly: NonNullable<BrickResolution> | null = null;
  // The brick a refused label means inside the branch's own zone.
  let namesake: BrickRef | null = null;

  for (const raw of input.territoryValues ?? []) {
    const key = normalizeAliasKey(raw);
    if (!key) continue;
    const hit = maps.territoryAliasByKey.get(key);
    if (hit) {
      if (hit.targetType === "brick") {
        const named = maps.brickById.get(normalizeCodeKey(hit.targetCode));
        if (named && served(named.regionCode)) {
          return { areaCode: named.areaCode, brickId: named.brickId, regionCode: named.regionCode, source: "territory" };
        }
        // "رشدي 1" is Down town's label and "رشدى" is Alexandria's: the label without its number may be the zone's own.
        const plain = maps.territoryAliasByKey.get(key.replace(/ ?\d+$/, ""));
        const plainBrick = plain?.targetType === "brick" ? maps.brickById.get(normalizeCodeKey(plain.targetCode)) : undefined;
        if (named) namesake ??= namesakeInRegions(String(raw), named, input.branchRegions!, maps)
          ?? (plainBrick && served(plainBrick.regionCode) ? plainBrick : null);
      } else if (hit.targetType === "area") {
        const a = maps.areaByCode.get(normalizeCodeKey(hit.targetCode));
        if (a && !areaOnly && served(a.regionCode)) {
          areaOnly = { areaCode: a.areaCode, brickId: "", regionCode: a.regionCode, source: "territory-area" };
        }
      }
    }
    // 5) area alias
    const areaHit = maps.areaAliasByKey.get(key);
    if (areaHit && !areaOnly && served(areaHit.regionCode)) {
      areaOnly = {
        areaCode: normalizeCodeKey(areaHit.areaCode),
        brickId: "",
        regionCode: normalizeCodeKey(areaHit.regionCode),
        source: "area",
      };
    }
  }

  // 6) customer -> brick (exact key, then numeric-canonical fallback for leading-zero drift). An
  // owner ruling (confidence=100) never reaches here — resolveBrick returned it at step 2.
  if (input.customerKey && !input.customerIsBranch) {
    const brickId = maps.customerBrickByKey.get(input.customerKey)
      ?? (input.customerCanonicalKey ? maps.customerBrickByCanonicalKey.get(input.customerCanonicalKey) : undefined);
    if (brickId && maps.brickById.has(brickId)) {
      const b = maps.brickById.get(brickId)!;
      // Only sharpen WITHIN the area the sheet named. If the stored brick sits in a different area,
      // the sheet wins and we keep the area — moving a sale across areas on an UNVERIFIED stored
      // mapping is exactly the cross-area auto-apply that is never allowed (it would silently shift a
      // rep's numbers).
      if (namesake ? served(b.regionCode) : !areaOnly || areaOnly.areaCode === b.areaCode) {
        return { areaCode: b.areaCode, brickId, regionCode: b.regionCode, source: "customer" };
      }
    }
  }

  if (namesake) return { areaCode: namesake.areaCode, brickId: namesake.brickId, regionCode: namesake.regionCode, source: "territory" };
  // The sheet's area, used only once the customer map had nothing better to offer inside it.
  return areaOnly;
}

// Brick id (or area code) -> full hierarchy names. Area/Region are NEVER typed by the user.
export function deriveHierarchy(
  resolution: BrickResolution,
  maps: Crosswalks,
): Pick<BrickRef, "areaCode" | "areaName" | "brickId" | "brickName" | "regionCode" | "regionName"> | null {
  if (!resolution) return null;
  if (resolution.brickId) {
    const b = maps.brickById.get(resolution.brickId);
    if (b) return { areaCode: b.areaCode, areaName: b.areaName, brickId: b.brickId, brickName: b.brickName, regionCode: b.regionCode, regionName: b.regionName };
  }
  // area-only resolution (no brick)
  const a = maps.areaByCode.get(resolution.areaCode);
  if (a) return { areaCode: a.areaCode, areaName: a.areaName, brickId: "", brickName: "", regionCode: a.regionCode, regionName: a.regionName };
  const r = maps.regionByCode.get(resolution.regionCode);
  if (r) return { areaCode: resolution.areaCode, areaName: resolution.areaCode, brickId: "", brickName: "", regionCode: r.regionCode, regionName: r.regionName };
  return null;
}
