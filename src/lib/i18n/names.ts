/**
 * Country and currency names in English and Arabic, from Unicode CLDR (`cldr-names-generated.ts`).
 *
 * CLDR HOLDS NO NATIONALITIES: "مصري / مصرية" on the hiring papers stays its own rule in
 * `src/lib/hiring-pack/nationality.ts`.
 */
import { CLDR_COUNTRIES, CLDR_CURRENCIES, type CldrName } from "@/lib/i18n/cldr-names-generated";

export const COUNTRIES: readonly CldrName[] = CLDR_COUNTRIES;

/** Spellings people have typed that are not the list's own word for the place. */
const ALSO_KNOWN_AS: Readonly<Record<string, string>> = {
  "arab republic of egypt": "EG",
  "great britain": "GB",
  ksa: "SA",
  turkey: "TR",
  uae: "AE",
  uk: "GB",
  usa: "US",
};

function plain(value: string): string {
  return value.trim().replace(/\s+/g, " ").replace(/\.$/, "").toLowerCase();
}

const BY_NAME: ReadonlyMap<string, CldrName> = new Map(
  CLDR_COUNTRIES.flatMap((row) => [
    [plain(row.en), row] as const,
    [plain(row.ar), row] as const,
  ]),
);

/** The country a typed or stored name means, or null when it names none we know. */
export function countryFromText(value: string | null | undefined): CldrName | null {
  const key = plain(value ?? "");
  if (!key) return null;
  const known = BY_NAME.get(key);
  if (known) return known;
  const code = ALSO_KNOWN_AS[key];
  return code ? (CLDR_COUNTRIES.find((row) => row.code === code) ?? null) : null;
}

/** "Egypt · مصر"; a name we do not know is shown exactly as it was written. */
export function countryInBoth(value: string | null | undefined): string {
  const row = countryFromText(value);
  return row ? `${row.en} · ${row.ar}` : (value ?? "").trim();
}

/** A currency's full name: "Egyptian Pound", "جنيه مصري". The code itself when it is not one we price in. */
export function currencyName(code: string, language: "ar" | "en"): string {
  return CLDR_CURRENCIES.find((row) => row.code === code)?.[language] ?? code;
}
