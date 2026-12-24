/**
 * Which COMPANY a distributor code belongs to, and what its file is called on a screen.
 *
 * 🔒 ONE COMPANY IS COUNTED AND LISTED ONCE (owner, 24 Dec 2026, of Ibn Sina, Ibn Sina Sato and Ibn Sina Lacto:
 * "هم دول كلهم ابن سينا، يعني دول تعدهم كواحد ... ما تمنشنهمش على ان هم موزعين تانيين", and the same for EPDA and
 * EGD). A code is one FILE a company sends: Ibn Sina sends four, so four codes are one distributor.
 *
 * - A COUNT of distributors is `countDistributorCompanies`. Direct and Office are channels, never counted.
 * - A list, chart, table or filter shows `distributorCompanyName`, one row or one choice per company.
 * - Where a person needs the file itself (uploading it, seeing which one is late, mapping its customers, a raw row),
 *   it is named by `distributorFileLabel`: "Ibn Sina (Sato file)", never as a distributor of its own.
 *
 * 🔴 DISPLAY AND COUNTING ONLY. Import, mapping, de-cumulation, the closing, attribution, exclusions and the El Qema
 * mask all work on the CODE. Fold after they have run and after the last filter on a code, never before: a filter
 * takes a company and is widened back to its codes with `expandDistributorCompanies`.
 *
 * 🔴 `QM` CARRIES NO NAME HERE. This file reaches the browser, and that distributor's name must not
 * (`closing-source-mask.ts`). Its label is the stored name the caller already holds, which the mask has
 * already blanked for everyone who may not read it.
 *
 * The same parents are stored in `marketing_roi_distributor_rollup` for the marketing SQL. `POS` is not there because
 * it is a weekly-only file: Pharma Overseas' purchasing sales ("overseas POS", `weekly/pos-region-mappings.ts`).
 *
 * Client-safe: no server import.
 */

import { isDirectChannelCode } from "@/lib/sales/direct-channel";
import { isOfficeDistributorCode } from "@/lib/sales/office-distributor";

type DistributorCompany = {
  /** The company's own code: its main file's, and the parent `marketing_roi_distributor_rollup` stores. */
  code: string;
  /** Null when this file may not say the name. */
  name: string | null;
  /** Its other files: code → what the file holds. The main file is the company's own code. */
  files: Readonly<Record<string, string>>;
};

export const DISTRIBUTOR_COMPANIES: readonly DistributorCompany[] = [
  { code: "IS", name: "Ibn Sina", files: { "IS-S": "Sato", "IS-L": "Lacto", "IS-T": "tender" } },
  { code: "EG", name: "EGD", files: { "EG-BR": "branch", "EG-HOS": "hospital" } },
  { code: "EP", name: "EPDA", files: { "EP-BK": "bulk", "EP-PHS": "pharmacies" } },
  { code: "PS", name: "Pharma Overseas", files: { "PS-T": "tender", POS: "purchasing sales" } },
  { code: "RM", name: "Ramco", files: { "RM-T": "tender" } },
  { code: "SF", name: "Sofico", files: { "SF-T": "tender" } },
  { code: "MC", name: "MEC", files: {} },
  { code: "CP", name: "Chimipharm", files: {} },
  { code: "EZB", name: "El Ezaby", files: {} },
  { code: "QM", name: null, files: {} },
];

const COMPANY_BY_CODE: ReadonlyMap<string, DistributorCompany> = new Map(
  DISTRIBUTOR_COMPANIES.flatMap((company) =>
    [company.code, ...Object.keys(company.files)].map((code) => [code, company] as const),
  ),
);

const raw = (value: unknown): string => String(value ?? "").trim();
/** The marketing desk files a distributor it copied from Source of Sales as "SOS_<code>". */
const fileCode = (code: unknown): string => raw(code).toUpperCase().replace(/^SOS_/, "");
const companyOf = (code: unknown): DistributorCompany | undefined => COMPANY_BY_CODE.get(fileCode(code));

/** Direct (both of its codes) and Office: how a sale reached us, not a distributor. */
export function isDistributorChannel(code: unknown): boolean {
  return isDirectChannelCode(code) || isOfficeDistributorCode(code);
}

/**
 * The company a code belongs to. A code this file does not know (a channel, a masked "—", a distributor added next
 * month) is its own company and comes back exactly as stored, so no row can disappear.
 */
export function distributorCompanyCode(code: unknown): string {
  return companyOf(code)?.code ?? raw(code);
}

/** The company's name; for a code this file cannot name, the stored name, then the code. */
export function distributorCompanyName(code: unknown, storedName?: string | null): string {
  return companyOf(code)?.name ?? (raw(storedName) || raw(code));
}

/** One file, named as its company's: "Ibn Sina (Sato file)". The company's main file is simply "Ibn Sina". */
export function distributorFileLabel(code: unknown, storedName?: string | null): string {
  const company = distributorCompanyName(code, storedName);
  const file = companyOf(code)?.files[fileCode(code)];
  return file ? `${company} (${file} file)` : company;
}

/**
 * A list of files read as a list of companies (owner, 25 Dec 2026, of EGD's branch and hospital files: show that they
 * are EGD, do not count them): each company's main file, and right under it its other files, whose `file` is what the
 * row says there: "Branch file". A main file has no `file`, and so has a file whose main one is not in the list: it
 * keeps its full name, "EGD (branch file)", because nothing above it says EGD. Companies keep the order they came in.
 */
export function groupDistributorFiles<T extends { name: string }>(
  entries: readonly T[],
  codeOf: (entry: T) => string,
): { entry: T; file: string | null }[] {
  const companies = new Map<string, T[]>();
  for (const entry of entries) {
    const company = distributorCompanyCode(codeOf(entry)).toUpperCase();
    companies.set(company, [...(companies.get(company) ?? []), entry]);
  }
  return [...companies].flatMap(([company, files]) => {
    const main = files.find((entry) => fileCode(codeOf(entry)) === company);
    if (!main) return files.map((entry) => ({ entry, file: null }));
    return [
      { entry: main, file: null },
      ...files.filter((entry) => entry !== main).map((entry) => {
        const holds = companyOf(codeOf(entry))?.files[fileCode(codeOf(entry))];
        // Only a name this file made is shortened; a second template ("EPDA Bulk 2") keeps its own.
        const own = holds && entry.name === distributorFileLabel(codeOf(entry), entry.name);
        return { entry, file: own ? `${holds[0].toUpperCase()}${holds.slice(1)} file` : entry.name };
      }),
    ];
  });
}

/** How many distributors these codes are: companies, with the channels and blanks left out. */
export function countDistributorCompanies(codes: Iterable<string | null | undefined>): number {
  const companies = new Set<string>();
  for (const code of codes) {
    if (raw(code) && !isDistributorChannel(code)) companies.add(distributorCompanyCode(code).toUpperCase());
  }
  return companies.size;
}

/**
 * The files that number customers in a list of their own: a branch's code in EG-BR, or a pharmacy's in EP-PHS, is some
 * other shop's code in the company's main file. Ibn Sina's files share one list (production, Oct and Nov 2026: 3,647 of
 * the 3,648 codes two of them share carry one name).
 */
const OWN_CUSTOMER_LIST: ReadonlySet<string> = new Set(["EG-BR", "EP-PHS"]);

/** Whose numbering a customer code is: "Ibn Sina", or "EGD (branch file)" for a file that numbers its own. */
export function distributorNumberingName(code: unknown, storedName?: string | null): string {
  return OWN_CUSTOMER_LIST.has(fileCode(code)) ? distributorFileLabel(code, storedName) : distributorCompanyName(code, storedName);
}

/** What a company's customers are counted by, so a pharmacy buying from two of its files is one customer. */
export function companyCustomerKey(distributorCode: unknown, customerCode: unknown): string {
  const code = fileCode(distributorCode);
  return `${OWN_CUSTOMER_LIST.has(code) ? code : distributorCompanyCode(code)}|${raw(customerCode)}`;
}

/**
 * One branch of a company, whichever of its files names it: its code, or its name when it has no code. Ibn Sina's files
 * share one branch list (production, Nov and Dec 2026: 54 branches, every shared code under one name), so a branch
 * keyed by file was listed and counted three times.
 */
export function companyBranchKey(distributorCode: unknown, branchCode: unknown, branchName: unknown): string {
  return [distributorCompanyCode(distributorCode), raw(branchCode) || raw(branchName)].join("|").toUpperCase();
}

/** A branch picked before its company's files became one ("IS-S|A2"), as the key it has now ("IS|A2"). */
export function foldCompanyBranchKey(key: string): string {
  return key.replace(/^[^|]*/, (code) => distributorCompanyCode(code));
}

/** A filter's companies as the codes the data is stored under. A code this file does not know passes as it is. */
export function expandDistributorCompanies(codes: readonly string[] | null | undefined): string[] {
  const expanded = new Set<string>();
  for (const code of codes ?? []) {
    const company = companyOf(code);
    if (!company) {
      if (raw(code)) expanded.add(raw(code));
      continue;
    }
    for (const member of [company.code, ...Object.keys(company.files)]) expanded.add(member);
  }
  return [...expanded];
}

/** The companies behind a set of codes, each once, in the order they first appear: what a filter shows as chosen. */
export function foldDistributorCodes(codes: readonly string[] | null | undefined): string[] {
  return [...new Set((codes ?? []).map((code) => distributorCompanyCode(code)).filter(Boolean))];
}

/** One option per company, named and in name order, from options that each stood for one code. */
export function distributorCompanyOptions(
  options: readonly { code: string; name: string }[],
): { code: string; name: string }[] {
  const companies = new Map<string, { code: string; name: string }>();
  for (const option of options) {
    const code = distributorCompanyCode(option.code);
    if (code && !companies.has(code)) companies.set(code, { code, name: distributorCompanyName(option.code, option.name) });
  }
  return [...companies.values()].sort((left, right) => left.name.localeCompare(right.name));
}
