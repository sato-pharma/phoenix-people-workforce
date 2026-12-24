/** The pharmacy register, read a page at a time for its screen. Read by the Super Admin and the CEO (Pharmacy Master). */

import {
  companyName,
  readRegisterSearch,
  type RegisterPharmacy,
  type RegisterQuery,
  type RegisterQuestionCard,
  type RegisterSide,
  type RegisterTerritories,
  type TerritoryChoice,
} from "@/lib/pharmacy-register/register-view";
import { fetchAllRows } from "@/lib/supabase/paginated";
import { getSupabaseAdmin, toQueryError } from "@/lib/supabase/server";

type Row = Record<string, unknown>;
const text = (value: unknown) => String(value ?? "").trim();
/** A code without the zeros a sheet pads it with. */
const codeAsRead = (value: unknown) => text(value).replace(/^0+(?=.)/, "");

export const PHARMACIES_A_PAGE = 25;
export const QUESTIONS_A_PAGE = 20;

export async function loadRegisterTerritories(): Promise<RegisterTerritories> {
  const admin = getSupabaseAdmin();
  const [regions, areas, bricks] = await Promise.all([
    fetchAllRows<Row>(() => admin.from("source_of_sales_regions").select("region_code, region_name").eq("active", true), "region_code"),
    fetchAllRows<Row>(() => admin.from("source_of_sales_areas").select("area_code, area_name, region_code").eq("active", true), "area_code"),
    fetchAllRows<Row>(() => admin.from("source_of_sales_bricks").select("brick_id, brick_name, area_code, active"), "brick_id"),
  ]);
  const choice = (row: Row): TerritoryChoice => ({ code: text(row.brick_id), name: text(row.brick_name), parent: text(row.area_code) });
  const byName = (left: { name: string }, right: { name: string }) => left.name.localeCompare(right.name, "en", { numeric: true });
  return {
    regions: regions.map((row) => ({ code: text(row.region_code), name: text(row.region_name), parent: "" })).sort(byName),
    areas: areas.map((row) => ({ code: text(row.area_code), name: text(row.area_name), parent: text(row.region_code) })).sort(byName),
    bricks: bricks.filter((row) => row.active === true).map(choice).sort(byName),
    // Not offered in the filter, and still named where a pharmacy is filed under it.
    closedBricks: bricks.filter((row) => row.active !== true).map(choice),
  };
}

const namesOf = (territories: RegisterTerritories) => {
  const brick = new Map([...territories.closedBricks, ...territories.bricks].map((choice) => [choice.code, choice]));
  const area = new Map(territories.areas.map((choice) => [choice.code, choice]));
  const region = new Map(territories.regions.map((choice) => [choice.code, choice]));
  return (brickId: unknown) => {
    const own = brick.get(text(brickId));
    const its = own ? area.get(own.parent) : undefined;
    return { brick: own?.name ?? text(brickId), area: its?.name ?? "", region: its ? region.get(its.parent)?.name ?? "" : "" };
  };
};

/** The bricks a filter covers; null when it names none, which is every brick. */
function bricksOf(query: RegisterQuery, territories: RegisterTerritories): string[] | null {
  if (query.brick) return [query.brick];
  if (query.area) return territories.bricks.filter((brick) => brick.parent === query.area).map((brick) => brick.code);
  if (!query.region) return null;
  const areas = new Set(territories.areas.filter((area) => area.parent === query.region).map((area) => area.code));
  return territories.bricks.filter((brick) => areas.has(brick.parent)).map((brick) => brick.code);
}

/** The pharmacies a typed code or Sato code names, a merged record answered by the one that took it over. */
async function pharmaciesByCode({ codeKey, satoCode }: { codeKey: string; satoCode: string }): Promise<string[]> {
  const admin = getSupabaseAdmin();
  const found = new Set<string>();
  if (satoCode) {
    const { data, error } = await admin.from("pharmacy_register").select("id, merged_into_pharmacy_id").eq("sato_code", satoCode);
    if (error) throw toQueryError(error);
    for (const row of (data ?? []) as Row[]) found.add(text(row.merged_into_pharmacy_id) || text(row.id));
  }
  // A direct-order code is also one of the pharmacy's codes, when its Sato code was given before the direct order.
  if (codeKey) {
    const { data, error } = await admin.from("pharmacy_register_codes").select("pharmacy_id").eq("code_key", codeKey);
    if (error) throw toQueryError(error);
    for (const row of (data ?? []) as Row[]) found.add(text(row.pharmacy_id));
  }
  return [...found];
}

export async function loadRegisterPharmacies(query: RegisterQuery, territories: RegisterTerritories): Promise<{ pharmacies: RegisterPharmacy[]; total: number }> {
  const admin = getSupabaseAdmin();
  const search = readRegisterSearch(query.search);
  const ids = await pharmaciesByCode(search);
  let read = admin
    .from("pharmacy_register")
    .select("id, sato_code, pharmacy_name, brick_id, brick_count, pharmacy_register_codes(company, code_key, customer_code, sheet_name, sheet_address, brick_id)", { count: "exact" })
    .is("merged_into_pharmacy_id", null);
  // "الشماع 2" is a name with a number in it: what is no code is looked for as a name.
  if (ids.length > 0) read = read.in("id", ids);
  else if (search.namePattern) read = read.ilike("pharmacy_name", `%${search.namePattern}%`);
  const bricks = bricksOf(query, territories);
  if (bricks) read = read.in("brick_id", bricks);
  if (query.twoBricks) read = read.gt("brick_count", 1);
  const { data, error, count } = await read
    .order("sato_code", { ascending: true })
    .range(query.page * PHARMACIES_A_PAGE, (query.page + 1) * PHARMACIES_A_PAGE - 1);
  if (error) throw toQueryError(error);
  const place = namesOf(territories);
  return {
    total: count ?? 0,
    pharmacies: ((data ?? []) as Row[]).map((row) => ({
      id: text(row.id),
      satoCode: text(row.sato_code),
      name: text(row.pharmacy_name),
      ...place(row.brick_id),
      inTwoBricks: Number(row.brick_count) > 1,
      shops: ((row.pharmacy_register_codes ?? []) as Row[])
        .map((code) => ({
          company: text(code.company),
          codeKey: text(code.code_key),
          customerCode: codeAsRead(code.customer_code),
          name: text(code.sheet_name) || null,
          address: text(code.sheet_address) || null,
          brick: place(code.brick_id).brick,
        }))
        .sort((left, right) => left.company.localeCompare(right.company) || left.customerCode.localeCompare(right.customerCode)),
    })),
  };
}

export async function loadRegisterQuestions(query: RegisterQuery, territories: RegisterTerritories): Promise<{ questions: RegisterQuestionCard[]; total: number }> {
  const admin = getSupabaseAdmin();
  let read = admin.from("pharmacy_register_questions").select("id, left_shop, right_shop, brick_id, likelihood, reason", { count: "exact" }).is("answer", null).is("closed_at", null);
  const bricks = bricksOf(query, territories);
  if (bricks) read = read.in("brick_id", bricks);
  const { data, error, count } = await read
    .order("likelihood", { ascending: false })
    .order("id", { ascending: true })
    .range(query.page * QUESTIONS_A_PAGE, (query.page + 1) * QUESTIONS_A_PAGE - 1);
  if (error) throw toQueryError(error);
  const rows = (data ?? []) as Row[];

  // A side that is already registered shows its Sato code and its other codes, so an answer that joins two pharmacies is
  // seen for what it is.
  const keys = [...new Set(rows.flatMap((row) => [row.left_shop, row.right_shop].map((side) => text((side as Row).codeKey))))];
  const held = new Map<string, { satoCode: string; codes: Row[] }>();
  if (keys.length > 0) {
    const { data: codes, error: codesError } = await admin
      .from("pharmacy_register_codes")
      .select("company, code_key, pharmacy_register!pharmacy_register_codes_pharmacy_id_fkey(sato_code, pharmacy_register_codes(company, code_key, customer_code))")
      .in("code_key", keys);
    if (codesError) throw toQueryError(codesError);
    for (const code of (codes ?? []) as Row[]) {
      const pharmacy = code.pharmacy_register as Row | null;
      if (pharmacy) held.set(`${text(code.company)}|${text(code.code_key)}`, { satoCode: text(pharmacy.sato_code), codes: (pharmacy.pharmacy_register_codes ?? []) as Row[] });
    }
  }
  const place = namesOf(territories);
  const side = (value: unknown): RegisterSide => {
    const shop = value as Row;
    const key = `${text(shop.company)}|${text(shop.codeKey)}`;
    const registered = held.get(key);
    return {
      company: text(shop.company),
      customerCode: codeAsRead(shop.customerCode),
      name: text(shop.name) || text(shop.title),
      address: text(shop.address) || null,
      brick: place(shop.brickId).brick,
      satoCode: registered?.satoCode || null,
      others: (registered?.codes ?? [])
        .filter((code) => `${text(code.company)}|${text(code.code_key)}` !== key)
        .map((code) => `${companyName(text(code.company))} ${codeAsRead(code.customer_code)}`)
        .sort(),
    };
  };
  return {
    total: count ?? 0,
    questions: rows.map((row) => ({ id: Number(row.id), likelihood: Number(row.likelihood), reason: text(row.reason), ...place(row.brick_id), left: side(row.left_shop), right: side(row.right_shop) })),
  };
}

export async function countRegister(): Promise<{ pharmacies: number; questions: number }> {
  const admin = getSupabaseAdmin();
  const [pharmacies, questions] = await Promise.all([
    admin.from("pharmacy_register").select("id", { count: "exact", head: true }).is("merged_into_pharmacy_id", null),
    admin.from("pharmacy_register_questions").select("id", { count: "exact", head: true }).is("answer", null).is("closed_at", null),
  ]);
  for (const read of [pharmacies, questions]) if (read.error) throw toQueryError(read.error);
  return { pharmacies: pharmacies.count ?? 0, questions: questions.count ?? 0 };
}

export type RegisterAnswer = { answer: "same"; satoCode: string; codes: number } | { answer: "different" };

/** Records the Super Admin's answer and, when it is one pharmacy, ties the two in the same transaction. */
export async function answerRegisterQuestion(questionId: number, same: boolean, actorHrId: string): Promise<RegisterAnswer> {
  const { data, error } = await getSupabaseAdmin().rpc("phx_pharmacy_register_answer", { p_question: questionId, p_same: same, p_actor_hr_id: actorHrId });
  if (error) throw toQueryError(error);
  return data as RegisterAnswer;
}

/** Takes a code off a pharmacy it was tied to by mistake, and keeps the two apart for good. */
export async function separateRegisterCode(company: string, codeKey: string, actorHrId: string): Promise<{ satoCode: string }> {
  const { data, error } = await getSupabaseAdmin().rpc("phx_pharmacy_register_separate", { p_company: company, p_code_key: codeKey, p_actor_hr_id: actorHrId });
  if (error) throw toQueryError(error);
  return data as { satoCode: string };
}
