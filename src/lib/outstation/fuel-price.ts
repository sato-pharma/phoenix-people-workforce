// Fuel price watch (owner, 2026-12-23): what petrol costs in Egypt, and what the per-km rate would be if it
// moved with petrol 92. Pure: the page reading, the sums and the words. It never changes a rate.
//
// WHY TWO PAGES. The government publishes no feed, only a decision every few months, so the price comes from
// two news pages that do not copy each other. A price counts only when both show it: one page can be wrong,
// stale or redesigned, and a wrong price here would suggest a wrong pay rate.

import { todayInCairo } from "@/lib/date-only";
import { cairoDate } from "@/lib/format/cairo-datetime";
import { activePolicyForRole, EVERYONE_ELSE_ROLE } from "@/lib/outstation/policy-for-role";
import type { OutstationPolicyRule } from "@/lib/outstation/types";

/** Masrawy dates every decision; Banklive shows today's prices only. */
export const FUEL_PRICE_PAGES = {
  banklive: "https://banklive.net/en/petroleum-price",
  masrawy: "https://www.masrawy.com/fuel-prices",
} as const;

const GRADES = ["92", "95", "80"] as const;
type Grade = (typeof GRADES)[number];

/** EGP a litre. */
export type PetrolPrices = Record<Grade, number>;

export type FuelDecision = {
  /** The day the prices took effect, YYYY-MM-DD. */
  effectiveOn: string;
  prices: PetrolPrices;
};

export type StoredFuelDecision = FuelDecision & {
  /** The last time both pages showed these as today's prices. */
  confirmedAt: string | null;
  toldAt: string | null;
};

function price(text: string | undefined): number | null {
  const clean = (text ?? "").replace(/<[^>]*>/g, "").trim();
  return /^\d{1,3}(\.\d{1,2})?$/.test(clean) && Number(clean) > 0 ? Number(clean) : null;
}

function allGrades(read: (grade: Grade) => number | null): PetrolPrices | null {
  const prices = {} as PetrolPrices;
  for (const grade of GRADES) {
    const value = read(grade);
    if (value === null) return null;
    prices[grade] = value;
  }
  return prices;
}

export function samePrices(a: PetrolPrices, b: PetrolPrices): boolean {
  return GRADES.every((grade) => a[grade] === b[grade]);
}

/** The newest decision already in force on Masrawy's table. Its columns are found by their own headings. */
export function readMasrawyPage(html: string, todayIso: string): FuelDecision | null {
  const table = html.match(/<table[^>]*class="[^"]*\bfpTbl\b[^"]*"[^>]*>([\s\S]*?)<\/table>/)?.[1];
  if (!table) return null;
  const headings = [...table.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map((match) => match[1].replace(/<[^>]*>/g, "").trim());
  const column = (grade: Grade) => headings.indexOf(`بنزين ${grade}`);
  if (GRADES.some((grade) => column(grade) < 0)) return null;

  let newest: { cells: string[]; effectiveOn: string } | null = null;
  for (const [, row] of table.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
    const effectiveOn = row.match(/<time datetime="(\d{4}-\d{2}-\d{2})"/)?.[1];
    if (!effectiveOn || effectiveOn > todayIso || (newest && effectiveOn <= newest.effectiveOn)) continue;
    newest = { cells: [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((match) => match[1]), effectiveOn };
  }
  if (!newest) return null;
  const { cells, effectiveOn } = newest;
  const prices = allGrades((grade) => price(cells[column(grade)]));
  return prices && { effectiveOn, prices };
}

/** Today's prices on Banklive. Each grade is read inside its own table row: the same links also sit in its menus. */
export function readBanklivePage(html: string): PetrolPrices | null {
  const rows = html.split(/<tr\b/);
  return allGrades((grade) => {
    const row = rows.find((text) => text.includes(`/petroleum-price/gasoline-${grade}"`) && text.includes("petrol-rate-new"));
    return price(row?.match(/petrol-rate-new[^>]*>([^<]*)</)?.[1]);
  });
}

/** The price both pages show today, or why there is none. */
export function agreedPrice(
  pages: { banklive: string; masrawy: string },
  todayIso: string,
): { decision: FuelDecision } | { reason: string } {
  const masrawy = readMasrawyPage(pages.masrawy, todayIso);
  if (!masrawy) return { reason: "Masrawy's price table could not be read" };
  const banklive = readBanklivePage(pages.banklive);
  if (!banklive) return { reason: "Banklive's price table could not be read" };
  if (!samePrices(masrawy.prices, banklive)) {
    return { reason: `the two pages disagree: Masrawy shows petrol ${priceList(masrawy.prices)}, Banklive ${priceList(banklive)}` };
  }
  return { decision: masrawy };
}

function priceList(prices: PetrolPrices): string {
  return GRADES.map((grade) => `${grade} at ${prices[grade].toFixed(2)}`).join(", ");
}

/** Petrol 92 on that day, from the decisions Phoenix holds. Null before the first of them. */
export function petrol92On(decisions: readonly FuelDecision[], dayIso: string): number | null {
  let inForce: FuelDecision | null = null;
  for (const decision of decisions) {
    if (decision.effectiveOn <= dayIso && (!inForce || decision.effectiveOn > inForce.effectiveOn)) inForce = decision;
  }
  return inForce?.prices["92"] ?? null;
}

const round2 = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

/** The people on one rate set on one day, and what it would be if it had moved with petrol 92 since. */
export type FuelRateLine = {
  /** Null when petrol 92 on the day the rate was set is not known. */
  matchingRate: number | null;
  /** The extra cost a month at that rate, on the average month's fuel. Minus is a saving. */
  monthlyDifference: number | null;
  petrolWhenSet: number | null;
  rate: number;
  roles: string[];
  setOn: string;
};

export function fuelRateLines(input: {
  decisions: readonly FuelDecision[];
  /** The average month's car fuel, EGP, by the role on the trip. */
  monthlyFuelByRole: ReadonlyMap<string, number>;
  petrolNow: number;
  policies: readonly OutstationPolicyRule[];
}): FuelRateLine[] {
  const fuelByRule = new Map<string, number>();
  for (const [role, fuel] of input.monthlyFuelByRole) {
    const rule = activePolicyForRole(input.policies, role);
    if (rule) fuelByRule.set(rule.roleName, (fuelByRule.get(rule.roleName) ?? 0) + fuel);
  }

  const lines = new Map<string, FuelRateLine>();
  for (const rule of input.policies) {
    if (!rule.active || !rule.fuelRateSetAt || !(rule.fuelRatePerKm > 0)) continue;
    const setOn = todayInCairo(new Date(rule.fuelRateSetAt));
    const petrolWhenSet = petrol92On(input.decisions, setOn);
    const matchingRate = petrolWhenSet === null ? null : round2((rule.fuelRatePerKm * input.petrolNow) / petrolWhenSet);
    const extra = matchingRate === null ? null : (fuelByRule.get(rule.roleName) ?? 0) * (matchingRate / rule.fuelRatePerKm - 1);
    const role = rule.roleName === EVERYONE_ELSE_ROLE ? "Everyone else" : rule.roleName;
    const key = `${rule.fuelRatePerKm}:${setOn}`;
    const line = lines.get(key);
    if (line) {
      line.roles.push(role);
      if (line.monthlyDifference !== null && extra !== null) line.monthlyDifference += extra;
    } else {
      lines.set(key, { matchingRate, monthlyDifference: extra, petrolWhenSet, rate: rule.fuelRatePerKm, roles: [role], setOn });
    }
  }
  return [...lines.values()];
}

/** An average month is an estimate, so its difference is said to the nearest ten pounds: "EGP 1,470", or null for none. */
export function roundedPounds(amount: number): string | null {
  const rounded = Math.round(Math.abs(amount) / 10) * 10;
  return rounded === 0 ? null : `EGP ${rounded.toLocaleString("en-US")}`;
}

/** "about EGP 1,470 more a month", or "no change in cost". */
export function monthlyDifferenceText(amount: number): string {
  const pounds = roundedPounds(amount);
  return pounds ? `about ${pounds} ${amount > 0 ? "more" : "less"} a month` : "no change in cost";
}

/** The notice for one new price: what changed, what the rate would become, and that nothing was changed. */
export function fuelPriceNotice(input: {
  decision: FuelDecision;
  lines: readonly FuelRateLine[];
  previous: FuelDecision | null;
}): { message: string; title: string } {
  const { decision, lines, previous } = input;
  const now = decision.prices["92"];
  const before = previous?.prices["92"] ?? now;
  const title = now === before ? "Petrol prices changed" : `Petrol 92 went ${now > before ? "up" : "down"} to EGP ${now.toFixed(2)} a litre`;

  const prices = GRADES.map((grade) => {
    const was = previous && previous.prices[grade] !== decision.prices[grade] ? ` (was ${previous.prices[grade].toFixed(2)})` : "";
    return `petrol ${grade} EGP ${decision.prices[grade].toFixed(2)}${was}`;
  }).join(", ");

  const rates = lines.map((line) => {
    const who = lines.length > 1 ? `${line.roles.join(", ")}: ` : "";
    const set = `${who}Phoenix pays EGP ${line.rate.toFixed(2)} per km, set on ${cairoDate(line.setOn)}`;
    if (line.matchingRate === null || line.petrolWhenSet === null) return `${set}. Phoenix does not know what petrol cost that day.`;
    if (line.matchingRate === line.rate) return `${set}. It still matches petrol 92.`;
    const cost = line.monthlyDifference === null ? "" : `, ${monthlyDifferenceText(line.monthlyDifference)}`;
    return `${set}, when petrol 92 was EGP ${line.petrolWhenSet.toFixed(2)}. Matching petrol 92, it would be EGP ${line.matchingRate.toFixed(2)}${cost}.`;
  });

  return {
    message: [`From ${cairoDate(decision.effectiveOn)}, a litre costs: ${prices}.`, ...rates, "The rate has not changed. You set it on Outstation Policy."].join("\n"),
    title,
  };
}
