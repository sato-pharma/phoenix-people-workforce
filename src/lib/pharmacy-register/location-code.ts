/**
 * The Drug Authority's location code (GLN) of a pharmacy, when a distributor's sales file carries one (owner, 26 Dec 2026).
 *
 * The track-and-trace system gives every place that handles a medicine one 13-digit number, the same whoever sells to it.
 * It is the one mark two distributors cannot write differently. No file carried it on that day (the latest 60,000 rows
 * were read); a file that starts to is read from its first upload.
 *
 * Pure: no read and no server, React or Next import.
 */

import { registerCodeKey, registerCompanyOf, shopKey, type RegisterCompany } from "@/lib/pharmacy-register/sheet-shops";
import { foldSheetText } from "@/lib/pharmacy-register/sheet-text";

export type LocationCode = { company: RegisterCompany; codeKey: string; locationCode: string };

/** A 13-digit number whose last digit is the one GS1's sum gives; anything else is some other number. */
export function readLocationCode(text: string | null | undefined): string | null {
  const digits = foldSheetText(text).replace(/[\s-]+/g, "");
  if (!/^\d{13}$/.test(digits) || /^0+$/.test(digits)) return null;
  const sum = [...digits.slice(0, 12)].reduce((total, digit, at) => total + Number(digit) * (at % 2 === 0 ? 1 : 3), 0);
  return (10 - (sum % 10)) % 10 === Number(digits[12]) ? digits : null;
}

const HEADINGS = /(^|[^a-z])(gln([^a-z]|$)|global\s*location|location\s*(number|no([^a-z]|$)))|(كود|رقم)\s*(ال)?موقع/;
export const isLocationCodeHeading = (heading: string): boolean => HEADINGS.test(foldSheetText(heading).replace(/[_.]+/g, " "));

/**
 * The codes a file's rows carry. One that two customers of a distributor share is the distributor's own, or a chain's, and
 * names neither.
 */
export function locationCodesOf(rows: ReadonlyArray<{ distributorCode: string; clientCode: string | null; rawRow?: Record<string, unknown> | null }>): LocationCode[] {
  const headings = new Map<string, boolean>();
  const found = new Map<string, LocationCode>();
  for (const { distributorCode, clientCode, rawRow } of rows) {
    for (const heading in rawRow ?? {}) {
      if (!headings.has(heading)) headings.set(heading, isLocationCodeHeading(heading));
      if (!headings.get(heading)) continue;
      const [company, codeKey, locationCode] = [registerCompanyOf(distributorCode), registerCodeKey(clientCode), readLocationCode(String(rawRow?.[heading] ?? ""))];
      if (company && codeKey && locationCode) found.set(`${shopKey(company, codeKey)}|${locationCode}`, { company, codeKey, locationCode });
    }
  }
  return ownLocationCodes([...found.values()]);
}

/** Those that one customer alone of its distributor carries. */
export function ownLocationCodes<Code extends LocationCode>(codes: ReadonlyArray<Code>): Code[] {
  const holders = new Map<string, Set<string>>();
  for (const { company, codeKey, locationCode } of codes) {
    const key = `${company}|${locationCode}`;
    holders.set(key, (holders.get(key) ?? new Set()).add(codeKey));
  }
  return codes.filter(({ company, locationCode }) => holders.get(`${company}|${locationCode}`)?.size === 1);
}
