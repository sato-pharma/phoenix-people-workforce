import { MASKED_SOURCE_DISTRIBUTORS } from "@/lib/sales/closing-source-mask";
import { distributorCompanyCode, distributorCompanyName, distributorFileLabel, foldDistributorCodes } from "@/lib/sales/distributor-company";
import { addressTokenOverlap, customerAddressTokens, foldCustomerNameText, normalizeCustomerNameKey } from "@/lib/sales/normalizer/customer-normalize";
import { sisterRoot } from "@/lib/sales/normalizer/product-suggest";
import { normalizeCodeKey } from "@/lib/sales/normalizer/resolvers";

// The brick a blocked pharmacy already has at another distributor (owner, 2026-12-24: "Build that").
// Sales Upload shows it beside the empty box, with where it came from. A person ticks it: nothing here
// saves, and nothing here is ticked for him. Pure, no I/O.
//
// Which evidence may speak was measured that day against 9,047 pharmacies he had ruled on himself:
//   same code and name, a sister list of the same company    94% in the right area (2,105)
//   an EGD Branch pharmacy by name, in EGD's own list        14 of 14 in the right area, 12 the brick
//   same name and same address, any company                  88% in the right area (226)
//   same name alone, another company                         74% (771) - never shown
//   same name alone, inside Ibn Sina's own lists             14% (93)  - never shown
// A common name is a different pharmacy too often, so a name alone counts only for a pharmacy the sheet
// names where its territory should be (EGD Branch), and only against that company's own other lists.

export type SamePharmacyQuestion = { type: "customer" | "territory"; raw: string; rawName?: string; rawAddress?: string };
export type KnownPharmacy = { address: string; brickId: string; customerCode: string; customerName: string; distributorCode: string };
export type SamePharmacyBrick = { brickName: string; areaName: string };
export type SamePharmacyAnswer = { type: SamePharmacyQuestion["type"]; raw: string; code: string; reason: string };
export type SamePharmacyContext = {
  distributorCode: string;
  known: readonly KnownPharmacy[];
  /** The live bricks alone: a brick kept only as history after a move is never an answer. */
  bricks: ReadonlyMap<string, SamePharmacyBrick>;
  distributorNames: ReadonlyMap<string, string>;
};

/** How much of the shorter address must be in the other one. At this level 88% landed in the right area. */
export const SAME_ADDRESS_MIN = 0.8;
const PHARMACY_WORDS = new Set(["صيدليه", "صيدليات", "pharmacy", "pharmacies"]);

/** A territory text that is a pharmacy's own name ("صيدلية جامعة المنيا"), never a district or a branch. */
export function isPharmacyName(text: string): boolean {
  return PHARMACY_WORDS.has(foldCustomerNameText(text).split(" ")[0] ?? "");
}

/**
 * The distributors whose lists can answer these questions: the company's own other lists when only
 * pharmacies named in the territory column are asked about, everyone (null) once a customer is.
 */
export function distributorsToRead(questions: readonly SamePharmacyQuestion[], distributorCode: string, all: readonly string[]): string[] | null {
  if (questions.some((question) => question.type === "customer")) return null;
  if (!questions.some((question) => isPharmacyName(question.raw))) return [];
  return all.filter((code) => sisterRoot(code) === sisterRoot(distributorCode) && normalizeCodeKey(code) !== normalizeCodeKey(distributorCode));
}

export function bricksFromSamePharmacy(questions: readonly SamePharmacyQuestion[], context: SamePharmacyContext): SamePharmacyAnswer[] {
  const own = normalizeCodeKey(context.distributorCode);
  const company = sisterRoot(context.distributorCode);
  const nameKeyOf = (question: SamePharmacyQuestion) => normalizeCustomerNameKey(question.type === "territory" ? question.raw : question.rawName);
  const asked = questions.filter((question) => question.type === "customer" || isPharmacyName(question.raw));
  const wanted = new Set(asked.map(nameKeyOf).filter(Boolean));
  if (wanted.size === 0) return [];

  // Only the names asked about are kept: the whole customer list is over 100,000 rows.
  const byName = new Map<string, KnownPharmacy[]>();
  for (const row of context.known) {
    const distributor = normalizeCodeKey(row.distributorCode);
    // El Qema is never named to anyone, so it never explains a suggestion either.
    if (distributor === own || MASKED_SOURCE_DISTRIBUTORS.has(distributor) || !context.bricks.has(row.brickId)) continue;
    const key = normalizeCustomerNameKey(row.customerName);
    if (!wanted.has(key)) continue;
    const list = byName.get(key);
    if (list) list.push(row);
    else byName.set(key, [row]);
  }

  const answers: SamePharmacyAnswer[] = [];
  for (const question of asked) {
    const key = nameKeyOf(question);
    const sameName = byName.get(key) ?? [];
    const sisters = sameName.filter((row) => sisterRoot(row.distributorCode) === company);
    const say = (rows: KnownPharmacy[], how: string): boolean => {
      // The same pharmacy on two bricks settles nothing, so it says nothing.
      const codes = new Set(rows.map((row) => row.brickId));
      if (codes.size !== 1) return false;
      const first = rows[0]!;
      const brick = context.bricks.get(first.brickId)!;
      // The list it was found in; a company found in two of its lists is named once.
      const files = [...new Set(rows.map((row) => row.distributorCode))];
      const names = foldDistributorCodes(files).map((companyCode) => {
        const own = files.filter((code) => distributorCompanyCode(code) === companyCode);
        const stored = context.distributorNames.get(normalizeCodeKey(own[0]!));
        return own.length === 1 ? distributorFileLabel(own[0], stored) : distributorCompanyName(companyCode, stored);
      });
      const place = brick.areaName ? `${brick.brickName} (${brick.areaName})` : brick.brickName;
      answers.push({ code: first.brickId, raw: question.raw, reason: `In ${place} at ${names.join(" and ")}: ${how}.`, type: question.type });
      return true;
    };

    if (question.type === "territory") {
      // One word ("صيدلية حلوان") is a place as often as a name.
      if (key.split(" ").length >= 2) say(sisters, "same name");
      continue;
    }
    // Text, never a number: "0001503279" and "1503279" are two different pharmacies.
    const sameCode = sisters.filter((row) => row.customerCode.trim() === question.raw.trim());
    if (sameCode.length > 0) {
      say(sameCode, "same customer code and name");
      continue;
    }
    const address = customerAddressTokens(question.rawAddress);
    if (address.size < 2) continue;
    say(sameName.filter((row) => {
      const theirs = customerAddressTokens(row.address);
      return theirs.size >= 2 && addressTokenOverlap(address, theirs) >= SAME_ADDRESS_MIN;
    }), "same name and address");
  }
  return answers;
}
