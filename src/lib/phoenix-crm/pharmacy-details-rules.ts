/**
 * Phoenix CRM — a pharmacy's details: its name, its distributor code and where it is.
 *
 * Owner, 6 Dec 2026, about step 5 of Add visit ("Pharmacy you took feedback from"): "to submit the
 * pharmacy details while logging a visit must add pharmacy name, pharmacy code in POS or Ibn Sina, add a
 * button to capture the pharmacy location" — and, asked whether the step itself becomes required: "the
 * pharmacy is optional, but if will enter its data must enter all what I said".
 *
 * So the pharmacy stays OPTIONAL, and it is all or nothing:
 *
 *   - nothing about a pharmacy entered → nothing is asked, and the visit logs exactly as before;
 *   - anything about a pharmacy entered → its NAME, at least ONE code (Pharma Overseas — "POS" — or Ibn
 *     Sina) and its captured LOCATION are all needed before the save.
 *
 * This amends his two earlier rulings — "by its name alone" (2026-10-03) and "optional to add its
 * location" (2026-10-09). What survives of them: no photo, no approval, no validation, and the pin is
 * still a RECORD that nothing is measured against.
 *
 * 🔴 NOTHING IS ASKED TWICE. A pharmacy that already holds a code is not asked for one, and a pharmacy
 * that is already pinned is not asked to be pinned again ({@link PharmacyOnFile}). The rep is asked
 * only for what is missing on THAT pharmacy.
 *
 * 🔴 THE CODE IS TAKEN AS HE TYPES IT. It is never looked up in the distributor's master in front of
 * him and never refused for not being found there: he is recording what the pharmacy told him, and a
 * screen that answers "that code is wrong" is a check on the rep (Golden Rule #1). Its shape is all
 * that is read here.
 *
 * Pure and client-safe: the form's bar and the server's refusal are this ONE function
 * ({@link pharmacyDetailsProblem}), so the bar can only ever name what the save would refuse.
 */

import { linkNamedPharmacy, splitNamedPharmacies, type ListedPharmacy } from "@/lib/phoenix-crm/pharmacy-call-rules";

/** The two distributors whose code a rep may give. Stored as written here, never as a label. */
export type PharmacyCodeDistributor = "pharma_overseas" | "ibn_sina";

/** The two boxes, in the order every screen shows them. Either one alone is enough. */
export const PHARMACY_CODE_FIELDS: ReadonlyArray<{ distributor: PharmacyCodeDistributor; label: string }> = [
  { distributor: "pharma_overseas", label: "Pharma Overseas code" },
  { distributor: "ibn_sina", label: "Ibn Sina code" },
];

/**
 * The distributor codes of `phoenix_crm_pharmacy_distributor_links` that ARE one of the two: Pharma
 * Overseas and its tender book, Ibn Sina and its two other copies. A pharmacy holding an active link to
 * one of these already has its code on file (owner, 13 Nov 2026: "save the exact and strong matches as
 * links"), so it is not asked for it again.
 */
export const PHARMACY_CODE_LINK_FAMILY: Readonly<Record<PharmacyCodeDistributor, readonly string[]>> = {
  pharma_overseas: ["PS", "PS-T"],
  ibn_sina: ["IS", "IS-S", "IS-L"],
};

/** The longest code taken. Overseas prints ten digits; nothing either distributor issues is near this. */
export const PHARMACY_CODE_MAX = 30;
const PHARMACY_CODE_MIN = 3;

export const PHARMACY_CODE_SHAPE = `A pharmacy code is ${PHARMACY_CODE_MIN} to ${PHARMACY_CODE_MAX} numbers or letters, as the pharmacy gave it to you.`;
export const PHARMACY_NAME_NEEDED = "Write the pharmacy's name, or remove what you added about the pharmacy.";
export const ONE_PHARMACY_PER_BOX = "Write one pharmacy here, with its own code and location.";
export const PHARMACY_UNCLEAR = "Phoenix cannot tell which of your pharmacies this is. Write its full name, as on its sign.";
export const PHARMACY_CODE_NEEDED = "Write the pharmacy's Pharma Overseas code or its Ibn Sina code.";
export const PHARMACY_LOCATION_NEEDED = "Press Capture location to save where the pharmacy is.";

const ARABIC_INDIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹";

/**
 * A code as it is stored: an Arabic keyboard's digits read as digits, and every space dropped — a code
 * is one word however he spaced it. Empty is no code at all.
 */
export function cleanPharmacyCode(value: unknown): string {
  if (typeof value !== "string" && typeof value !== "number") return "";
  let out = "";
  for (const char of String(value)) {
    const arabic = ARABIC_INDIC_DIGITS.indexOf(char);
    const persian = PERSIAN_DIGITS.indexOf(char);
    out += arabic >= 0 ? String(arabic) : persian >= 0 ? String(persian) : char;
  }
  // Spaces, and the invisible direction marks an Arabic screen adds on a copy.
  return out.replace(/[\s‎‏؜]/g, "");
}

/** Whether a cleaned code has the shape of one: letters and digits, a dash or a slash inside, a digit somewhere. */
function codeHasShape(code: string): boolean {
  return (
    code.length >= PHARMACY_CODE_MIN &&
    code.length <= PHARMACY_CODE_MAX &&
    /^[0-9A-Za-z](?:[0-9A-Za-z\-/._]*[0-9A-Za-z])?$/.test(code) &&
    /[0-9]/.test(code)
  );
}

/**
 * The key two spellings of ONE code share: case and leading zeros dropped — Overseas prints
 * "0001513103" where a rep types "1513103" (the same rule as `distributorCodeMatchKey` on Customer
 * Validation). A lone "0" stays "0". Compared and never shown.
 */
export function pharmacyCodeKey(code: string): string {
  return cleanPharmacyCode(code).toLowerCase().replace(/^0+(?=.)/, "");
}

/** What a screen sends: each box as he left it. A missing or empty box is simply no code. */
export type PharmacyCodesInput = { pharmaOverseas?: unknown; ibnSina?: unknown } | null | undefined;

/** One code ready to be filed. */
export type PharmacyCodeEntry = { distributor: PharmacyCodeDistributor; code: string; codeKey: string };

export type PharmacyCodesResult = { ok: true; value: PharmacyCodeEntry[] } | { ok: false; error: string };

/** The codes he typed, cleaned. An empty box is skipped; a box that holds something not code-shaped is refused. */
export function parsePharmacyCodes(raw: PharmacyCodesInput): PharmacyCodesResult {
  const body = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const typed: Array<[PharmacyCodeDistributor, unknown]> = [
    ["pharma_overseas", body.pharmaOverseas],
    ["ibn_sina", body.ibnSina],
  ];
  const value: PharmacyCodeEntry[] = [];
  for (const [distributor, entry] of typed) {
    const code = cleanPharmacyCode(entry);
    if (!code) continue;
    if (!codeHasShape(code)) return { ok: false, error: PHARMACY_CODE_SHAPE };
    value.push({ distributor, code, codeKey: pharmacyCodeKey(code) });
  }
  return { ok: true, value };
}

/** A pharmacy on his list (the Archive included), with what is already on file for it. */
export type PharmacyOnFile = ListedPharmacy & {
  /** It already holds a Pharma Overseas or an Ibn Sina code — one he gave, or a saved distributor link. */
  hasCode: boolean;
  /** Its location has been captured before. */
  hasPin: boolean;
};

/**
 * Which row holds the details of the pharmacy he named:
 *
 *   listed  — a pharmacy already his (on his list, or in his Archive: it is the same shop either way, and
 *             recording its code or its place never brings it back to his list);
 *   new     — nothing of his is it: the save adds it to his list, and the details go on the new row;
 *   unclear — the name half-matches two or more of his pharmacies, so there is no ONE row to hold them.
 *
 * The match itself is `linkNamedPharmacy`, never a second copy of it. It answers "none" both for a name
 * in his Archive and for a half-match on several; the second pass reads the Archive as if it were listed,
 * which separates the two — an archived shop is then found, and a true half-match on several is still none.
 */
export type PharmacyDetailsHolder = { kind: "listed"; pharmacy: PharmacyOnFile } | { kind: "new" } | { kind: "unclear" };

export function pharmacyDetailsHolder(typed: string | null | undefined, listed: readonly PharmacyOnFile[]): PharmacyDetailsHolder {
  const byId = (customerId: string) => listed.find((pharmacy) => pharmacy.customerId === customerId);
  const link = linkNamedPharmacy(typed, listed);
  if (link.kind === "new") return { kind: "new" };
  if (link.kind === "existing") {
    const pharmacy = byId(link.customerId);
    return pharmacy ? { kind: "listed", pharmacy } : { kind: "unclear" };
  }
  const withArchive = linkNamedPharmacy(
    typed,
    listed.map((pharmacy) => (pharmacy.status === "dropped" ? { ...pharmacy, status: "archived-read-as-listed" } : pharmacy)),
  );
  const archived = withArchive.kind === "existing" ? byId(withArchive.customerId) : undefined;
  return archived ? { kind: "listed", pharmacy: archived } : { kind: "unclear" };
}

/** Everything a screen holds about the pharmacy, as the rule reads it. */
export type PharmacyDetailsEntry = {
  /** The name box, as typed. */
  name: string | null | undefined;
  /** How many stock answers he gave about it. On the write-up of a saved visit this is always 0. */
  stockAnswers: number;
  /** The two code boxes, as typed. */
  codes: PharmacyCodesInput;
  /** Whether he has captured its location on this screen. */
  pinCaptured: boolean;
};

/** Whether he entered ANYTHING about a pharmacy. False is the visit that asks nothing. */
export function pharmacyDataEntered(entry: PharmacyDetailsEntry): boolean {
  const codes = (entry.codes && typeof entry.codes === "object" ? entry.codes : {}) as Record<string, unknown>;
  return (
    String(entry.name ?? "").trim().length > 0 ||
    entry.stockAnswers > 0 ||
    cleanPharmacyCode(codes.pharmaOverseas).length > 0 ||
    cleanPharmacyCode(codes.ibnSina).length > 0 ||
    entry.pinCaptured
  );
}

/**
 * What is still to be asked for the pharmacy he named: a code, its location, both or neither. A screen
 * shows a box only when its answer here is true, so a pharmacy with everything on file shows none.
 */
export function pharmacyDetailsNeeded(
  name: string | null | undefined,
  listed: readonly PharmacyOnFile[],
): { needsCode: boolean; needsPin: boolean } {
  const names = splitNamedPharmacies(name);
  if (names.length !== 1) return { needsCode: true, needsPin: true };
  const holder = pharmacyDetailsHolder(names[0], listed);
  if (holder.kind !== "listed") return { needsCode: true, needsPin: true };
  return { needsCode: !holder.pharmacy.hasCode, needsPin: !holder.pharmacy.hasPin };
}

/**
 * Why the pharmacy he entered cannot be saved yet — the FIRST missing thing, in the order the boxes
 * stand — or null when nothing stops it. Null as well when he entered nothing about a pharmacy at all:
 * the pharmacy is optional.
 */
export function pharmacyDetailsProblem(entry: PharmacyDetailsEntry, listed: readonly PharmacyOnFile[]): string | null {
  if (!pharmacyDataEntered(entry)) return null;
  const names = splitNamedPharmacies(entry.name);
  if (names.length === 0) return PHARMACY_NAME_NEEDED;
  if (names.length > 1) return ONE_PHARMACY_PER_BOX;
  if (pharmacyDetailsHolder(names[0], listed).kind === "unclear") return PHARMACY_UNCLEAR;
  const codes = parsePharmacyCodes(entry.codes);
  if (!codes.ok) return codes.error;
  const needed = pharmacyDetailsNeeded(names[0], listed);
  if (needed.needsCode && codes.value.length === 0) return PHARMACY_CODE_NEEDED;
  if (needed.needsPin && !entry.pinCaptured) return PHARMACY_LOCATION_NEEDED;
  return null;
}

/**
 * The same rule for Add a pharmacy, where there is no list to match against yet: a pharmacy being added
 * holds nothing, so it needs a code and its location. One that turns out to be on his list already is
 * settled by the server with what that pharmacy holds.
 */
export function addedPharmacyDetailsProblem(entry: { codes: PharmacyCodesInput; pinCaptured: boolean }, onFile: { hasCode: boolean; hasPin: boolean } | null): string | null {
  const codes = parsePharmacyCodes(entry.codes);
  if (!codes.ok) return codes.error;
  if (!(onFile?.hasCode ?? false) && codes.value.length === 0) return PHARMACY_CODE_NEEDED;
  if (!(onFile?.hasPin ?? false) && !entry.pinCaptured) return PHARMACY_LOCATION_NEEDED;
  return null;
}

/** The line Step 4 reads back about the pharmacy's details: what he gave, never how good a reading was. */
export function pharmacyDetailsReadBack(entry: { codes: PharmacyCodesInput; pinCaptured: boolean }): string[] {
  const codes = parsePharmacyCodes(entry.codes);
  const lines = codes.ok
    ? codes.value.map(({ distributor, code }) => `${distributor === "pharma_overseas" ? "Pharma Overseas" : "Ibn Sina"} code ${code}`)
    : [];
  if (entry.pinCaptured) lines.push("Location captured");
  return lines;
}
