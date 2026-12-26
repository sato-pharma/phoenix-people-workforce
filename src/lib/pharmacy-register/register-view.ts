/**
 * The pharmacy register as its screen reads it: the address of a view, and what one page of it holds.
 *
 * Pure: no read and no server, React or Next import, so the page, its filters and the tests share it.
 */

import type { CheckerSays, GoogleSays } from "@/lib/pharmacy-register/pair-checker";
import { foldSheetText } from "@/lib/pharmacy-register/sheet-text";
import { REGISTER_COMPANIES, registerCodeKey, type RegisterCompany } from "@/lib/pharmacy-register/sheet-shops";

export const REGISTER_TABS = ["pharmacies", "confirm", "marketing"] as const;
export type RegisterTab = (typeof REGISTER_TABS)[number];

/** What the checker makes of a waiting pair, in the order the list runs. */
export const CHECKER_WORDS: Readonly<Record<CheckerSays, string>> = { one: "Looks like one pharmacy", unclear: "Not clear", not_proven: "Not proven" };
export const CHECKER_ORDER: readonly CheckerSays[] = ["one", "unclear", "not_proven"];

/** How `phx_pharmacy_register_link_surest` signs a pair it linked, and what it writes on a code it added. */
export const CHECKER_SIGNATURE = "phoenix-checker";
export const TIED_BY_CHECKER = "linked by the checker";

export type RegisterQuery = { tab: RegisterTab; search: string; region: string; area: string; brick: string; twoBricks: boolean; says: CheckerSays | ""; page: number };

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value ?? "").trim();

export function readRegisterQuery(params: Record<string, string | string[] | undefined>): RegisterQuery {
  const tab = one(params.tab) as RegisterTab;
  const page = Number(one(params.page));
  const says = one(params.says) as CheckerSays;
  return {
    tab: REGISTER_TABS.includes(tab) ? tab : "pharmacies",
    search: one(params.q).slice(0, 80),
    region: one(params.region).slice(0, 20),
    area: one(params.area).slice(0, 20),
    brick: one(params.brick).slice(0, 20),
    twoBricks: one(params.bricks) === "two",
    says: CHECKER_ORDER.includes(says) ? says : "",
    page: Number.isInteger(page) && page > 0 ? page : 0,
  };
}

/** The address of a view. Changing a filter starts it from the first page; a wider territory clears the narrower one. */
export function registerHref(query: RegisterQuery, change: Partial<RegisterQuery> = {}): string {
  const next = { ...query, page: 0, ...change };
  if (change.region !== undefined && change.region !== query.region) Object.assign(next, { area: "", brick: "" });
  if (change.area !== undefined && change.area !== query.area) next.brick = "";
  const params = new URLSearchParams();
  if (next.tab !== "pharmacies") params.set("tab", next.tab);
  if (next.search) params.set("q", next.search);
  if (next.region) params.set("region", next.region);
  if (next.area) params.set("area", next.area);
  if (next.brick) params.set("brick", next.brick);
  if (next.twoBricks) params.set("bricks", "two");
  if (next.says) params.set("says", next.says);
  if (next.page > 0) params.set("page", String(next.page));
  const text = params.toString();
  return `/admin/pharmacy-master${text ? `?${text}` : ""}`;
}

/** What a typed search looks for: a code of any distributor, a Sato code, or a name. */
export function readRegisterSearch(search: string): { codeKey: string; satoCode: string; namePattern: string } {
  const typed = search.trim();
  return {
    codeKey: /[0-9]/.test(typed) ? registerCodeKey(typed) : "",
    satoCode: /^(sato|dop|phx)/i.test(typed) ? typed.toUpperCase().replace(/\s+/g, "") : "",
    // The letters every sheet writes both ways match either way: "الغنى" finds "الغني".
    namePattern: foldSheetText(typed).replace(/[%*\\]/g, " ").trim().replace(/[ايهو]/g, "_").replace(/\s+/g, "%"),
  };
}

export const companyName = (company: string) => REGISTER_COMPANIES[company as RegisterCompany] ?? company;

export type TerritoryChoice = { code: string; name: string; parent: string };
export type RegisterTerritories = { regions: TerritoryChoice[]; areas: TerritoryChoice[]; bricks: TerritoryChoice[]; closedBricks: TerritoryChoice[] };

/** `sureBy` is the checker's mark, 0 to 1, on a code it linked by itself; null on every other. */
export type RegisterShop = { company: string; codeKey: string; customerCode: string; name: string | null; address: string | null; brick: string; sureBy: number | null };
export type RegisterPharmacy = { id: string; satoCode: string; name: string; brick: string; area: string; region: string; inTwoBricks: boolean; shops: RegisterShop[] };
export type RegisterQuestionCard = {
  id: number;
  /** The checker's mark, 0 to 1; null for a pair no run has marked yet. */
  mark: number | null;
  says: CheckerSays | null;
  likelihood: number;
  reason: string;
  google: GoogleSays | null;
  directories: RegisterDirectoryRow[];
  brick: string;
  area: string;
  region: string;
  left: RegisterSide;
  right: RegisterSide;
};
/** How many pairs wait under each of the checker's words, in the territory chosen. */
export type RegisterQuestionCounts = Record<CheckerSays, number> & { all: number };
/** A row of a public list that names the pair, and the sides whose address it is like. */
export type RegisterDirectoryRow = { list: string; name: string; where: string; like: Array<"left" | "right"> };
/** A source that speaks about the waiting pairs: what it holds, and when it was last read. */
export type RegisterWitnessSource = { title: string; says: string; holds: string; readAt: string | null; note: string | null };
export type RegisterSide = { company: string; customerCode: string; name: string; address: string | null; brick: string; satoCode: string | null; others: string[] };
