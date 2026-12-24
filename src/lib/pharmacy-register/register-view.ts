/**
 * The pharmacy register as its screen reads it: the address of a view, and what one page of it holds.
 *
 * Pure: no read and no server, React or Next import, so the page, its filters and the tests share it.
 */

import { foldSheetText } from "@/lib/pharmacy-register/sheet-text";
import { REGISTER_COMPANIES, registerCodeKey, type RegisterCompany } from "@/lib/pharmacy-register/sheet-shops";

export const REGISTER_TABS = ["pharmacies", "confirm", "marketing"] as const;
export type RegisterTab = (typeof REGISTER_TABS)[number];

export type RegisterQuery = { tab: RegisterTab; search: string; region: string; area: string; brick: string; twoBricks: boolean; page: number };

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value ?? "").trim();

export function readRegisterQuery(params: Record<string, string | string[] | undefined>): RegisterQuery {
  const tab = one(params.tab) as RegisterTab;
  const page = Number(one(params.page));
  return {
    tab: REGISTER_TABS.includes(tab) ? tab : "pharmacies",
    search: one(params.q).slice(0, 80),
    region: one(params.region).slice(0, 20),
    area: one(params.area).slice(0, 20),
    brick: one(params.brick).slice(0, 20),
    twoBricks: one(params.bricks) === "two",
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

export type RegisterShop = { company: string; codeKey: string; customerCode: string; name: string | null; address: string | null; brick: string };
export type RegisterPharmacy = { id: string; satoCode: string; name: string; brick: string; area: string; region: string; inTwoBricks: boolean; shops: RegisterShop[] };
export type RegisterQuestionCard = { id: number; likelihood: number; reason: string; brick: string; area: string; region: string; left: RegisterSide; right: RegisterSide };
export type RegisterSide = { company: string; customerCode: string; name: string; address: string | null; brick: string; satoCode: string | null; others: string[] };
