/**
 * The pharmacy register: what one run writes (owner, 24 Dec 2026).
 *
 * A pharmacy that two or more distributors sell to is saved once and given one Sato code. A later run adds the codes that
 * turned up since, and asks about the pairs it is not certain of.
 *
 * 🔴 A run never takes anything back. A code stays on its pharmacy, a Sato code stays with the pharmacy that got it, and
 * two registered pharmacies become one only when a person says so or the checker is sure of it (`surestPairs`).
 *
 * Pure: no read and no server, React or Next import.
 */

import type { PairWitnesses } from "@/lib/pharmacy-register/pair-witnesses";
import type { PharmacyGroup, Tie } from "@/lib/pharmacy-register/pharmacy-groups";
import { shopKey, type RegisterCompany, type SheetShop } from "@/lib/pharmacy-register/sheet-shops";
import { sheetTitle, sheetWords, wordsMatch } from "@/lib/pharmacy-register/sheet-text";

export type RegisterCode = {
  company: RegisterCompany;
  codeKey: string;
  distributorCode: string;
  customerCode: string;
  brickId: string;
  name: string | null;
  address: string | null;
  reason: string;
  likelihood: number;
};
export type NewPharmacy = { satoCode: string | null; name: string; brickId: string; codes: RegisterCode[] };
export type QuestionSide = Omit<RegisterCode, "reason" | "likelihood"> & { title: string };
export type RegisterQuestion = { pairKey: string; left: QuestionSide; right: QuestionSide; brickId: string; likelihood: number; reason: string } & Partial<PairWitnesses>;

export type StoredPharmacy = { id: string; name: string; brickId: string };
export type StoredCode = { pharmacyId: string; name: string | null; address: string | null; brickId: string };
export type StoredRegister = {
  pharmacies: ReadonlyMap<string, StoredPharmacy>;
  /** By `shopKey`. */
  codes: ReadonlyMap<string, StoredCode>;
};
export const EMPTY_REGISTER: StoredRegister = { pharmacies: new Map(), codes: new Map() };

export type RegisterPlan = {
  create: NewPharmacy[];
  add: Array<{ pharmacyId: string; codes: RegisterCode[] }>;
  refresh: Array<{ pharmacyId: string; name: string; brickId: string }>;
  questions: RegisterQuestion[];
};

/**
 * The pairs a night links by itself, the surest first (owner, 26 Dec 2026: "Yes, link them"). Only what this run marked: a
 * night whose evidence was not read links nothing. `phx_pharmacy_register_link_surest` leaves out what a person read.
 */
export const surestPairs = ({ questions }: Pick<RegisterPlan, "questions">): string[] =>
  questions
    .filter((question) => question.says === "one")
    .sort((left, right) => (right.mark ?? 0) - (left.mark ?? 0))
    .map((question) => question.pairKey);

const keyOf = (shop: SheetShop) => shopKey(shop.company, shop.codeKey);

/**
 * EPDA's pharmacies list gives one code to shops of different bricks, and the customer map keeps the last one read. When
 * that code now stands in another brick it is another shop: the pharmacy that holds it keeps it as it was, and the new
 * one cannot be saved under a code that is taken.
 */
export function isAnotherShopNow(shop: SheetShop, held: StoredCode | undefined): boolean {
  return shop.company === "EPPHS" && held !== undefined && held.brickId !== shop.brickId;
}

/**
 * The distributors whose list looks unread: more than one in ten of the codes the register holds of it are gone, and
 * more than thirty. A list read short finds fewer namesakes, which would make a tie look certain.
 */
export function listsReadShort(shops: ReadonlyArray<SheetShop>, stored: StoredRegister): RegisterCompany[] {
  const read = new Set(shops.map(keyOf));
  const [held, gone] = [new Map<string, number>(), new Map<string, number>()];
  for (const key of stored.codes.keys()) {
    const company = key.slice(0, key.indexOf("|"));
    held.set(company, (held.get(company) ?? 0) + 1);
    if (!read.has(key)) gone.set(company, (gone.get(company) ?? 0) + 1);
  }
  return [...gone].filter(([company, count]) => count > 30 && count * 10 > (held.get(company) ?? 0)).map(([company]) => company as RegisterCompany);
}
/** The sheets that write a pharmacy's name best, first. Ibn Sina writes the name alone; Pharma Overseas adds the place. */
const NAME_FROM: readonly RegisterCompany[] = ["DIRECTREQ", "IS", "RM", "MC", "SF", "EG", "EPPHS", "EP", "PS", "EZB"];
const nameRank = (shop: SheetShop) => NAME_FROM.indexOf(shop.company);

/** The fullest name any sheet gives it, written as the best of those sheets writes it. */
export function pharmacyTitle(shops: ReadonlyArray<SheetShop>): string {
  const best = [...shops].sort((left, right) => right.words.length - left.words.length || nameRank(left) - nameRank(right) || left.index - right.index)[0];
  return sheetTitle(best.name, best.words) || String(best.name ?? "").trim() || best.customerCode;
}

/**
 * The brick a pharmacy is under when its distributors do not agree: the one most of its codes are filed in, a brick its
 * own addresses name, and the direct-order record, which is filed from where the pharmacy stands.
 */
export function homeBrick(shops: ReadonlyArray<SheetShop>, brickWords: ReadonlyMap<string, readonly string[]>): string {
  const votes = new Map<string, number>();
  const vote = (brickId: string, weight: number) => votes.set(brickId, (votes.get(brickId) ?? 0) + weight);
  for (const shop of shops) vote(shop.brickId, shop.company === "DIRECTREQ" ? 2 : 1);
  if (votes.size === 1) return shops[0].brickId;
  for (const brickId of [...votes.keys()]) {
    const words = (brickWords.get(brickId) ?? []).filter((word) => word.length >= 3);
    const naming = shops.filter((shop) => [...sheetWords(shop.address), ...shop.place].some((said) => words.some((word) => wordsMatch(word, said))));
    vote(brickId, naming.length);
  }
  return [...votes].sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))[0][0];
}

/** Why each shop is in its group: its strongest tie. */
function reasonFor(shop: SheetShop, ties: ReadonlyArray<Tie>): { reason: string; likelihood: number } {
  const own = ties.filter((tie) => tie.left === shop || tie.right === shop).sort((left, right) => right.likelihood - left.likelihood)[0];
  return own ? { reason: own.reason, likelihood: Math.min(1, Math.max(0.0001, Math.round(own.likelihood * 10000) / 10000)) } : { reason: "tied through another code", likelihood: 0.99 };
}

const codeOf = (shop: SheetShop) => ({
  company: shop.company,
  codeKey: shop.codeKey,
  distributorCode: shop.distributorCode.trim().toUpperCase(),
  customerCode: shop.customerCode.trim(),
  brickId: shop.brickId,
  name: shop.name,
  address: shop.address,
});

export function planRegister(
  { groups, questions }: { groups: ReadonlyArray<PharmacyGroup>; questions: ReadonlyArray<Tie> },
  brickWords: ReadonlyMap<string, readonly string[]>,
  stored: StoredRegister = EMPTY_REGISTER,
): RegisterPlan {
  const plan: RegisterPlan = { create: [], add: [], refresh: [], questions: [] };

  for (const { shops: together, ties } of groups) {
    const shops = together.filter((shop) => !isAnotherShopNow(shop, stored.codes.get(keyOf(shop))));
    if (shops.length === 0) continue;
    const codes = shops.map((shop) => ({ ...codeOf(shop), ...reasonFor(shop, ties) }));
    const owners = [...new Set(shops.flatMap((shop) => stored.codes.get(keyOf(shop))?.pharmacyId ?? []))];
    if (owners.length === 0) {
      if (new Set(shops.map((shop) => shop.company)).size < 2) continue;
      const direct = shops.find((shop) => shop.company === "DIRECTREQ");
      plan.create.push({ satoCode: direct ? direct.customerCode.trim().toUpperCase() : null, name: pharmacyTitle(shops), brickId: homeBrick(shops, brickWords), codes });
      continue;
    }
    if (owners.length > 1) continue;
    const [pharmacyId] = owners;
    const changed = codes.filter((code) => {
      const held = stored.codes.get(shopKey(code.company, code.codeKey));
      return !held || held.name !== code.name || held.address !== code.address || held.brickId !== code.brickId;
    });
    if (changed.length > 0) plan.add.push({ pharmacyId, codes: changed });
    const pharmacy = stored.pharmacies.get(pharmacyId);
    const [name, brickId] = [pharmacyTitle(shops), homeBrick(shops, brickWords)];
    if (pharmacy && (pharmacy.name !== name || pharmacy.brickId !== brickId)) plan.refresh.push({ pharmacyId, name, brickId });
  }

  const groupOf = new Map<SheetShop, ReadonlyArray<SheetShop>>();
  for (const { shops } of groups) for (const shop of shops) groupOf.set(shop, shops);
  const sideOf = (shop: SheetShop): QuestionSide => ({ ...codeOf(shop), title: pharmacyTitle(groupOf.get(shop) ?? [shop]) });
  // `groupPharmacies` gives the two sides in the order of their keys, so a pair has one key for ever.
  for (const { left: first, right: second, likelihood, reason } of questions) {
    plan.questions.push({
      pairKey: `${keyOf(first)}~${keyOf(second)}`,
      left: sideOf(first),
      right: sideOf(second),
      brickId: homeBrick([...(groupOf.get(first) ?? [first]), ...(groupOf.get(second) ?? [second])], brickWords),
      likelihood: Math.min(1, Math.max(0.0001, Math.round(likelihood * 10000) / 10000)),
      reason,
    });
  }
  // The codes run in the order the company reads its territories: brick by brick.
  plan.create.sort((left, right) => left.brickId.localeCompare(right.brickId, "en", { numeric: true }) || left.name.localeCompare(right.name, "ar"));
  return plan;
}
