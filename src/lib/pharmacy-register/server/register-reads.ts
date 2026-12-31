/** The pharmacy register, read a page at a time for its screen. Read by the Super Admin and the CEO (Pharmacy Master). */

import { DIRECTORIES, DIRECTORY_SOURCES, type DirectorySource, type DirectoryWitness } from "@/lib/pharmacy-register/directories";
import type { CheckerSays, GoogleSays } from "@/lib/pharmacy-register/pair-checker";
import {
  CHECKER_ORDER,
  CHECKER_SIGNATURE,
  companyName,
  readRegisterSearch,
  type RegisterPharmacy,
  type RegisterQuery,
  type RegisterDirectoryRow,
  type RegisterQuestionCard,
  type RegisterQuestionCounts,
  type RegisterSide,
  type RegisterTerritories,
  type RegisterWitnessSource,
  type TerritoryChoice,
  TIED_BY_CHECKER,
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
    .select("id, sato_code, pharmacy_name, brick_id, brick_count, pharmacy_register_codes(company, code_key, customer_code, sheet_name, sheet_address, brick_id, tied_by, likelihood)", { count: "exact" })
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
          sureBy: code.tied_by === TIED_BY_CHECKER ? Number(code.likelihood) : null,
        }))
        .sort((left, right) => left.company.localeCompare(right.company) || left.customerCode.localeCompare(right.customerCode)),
    })),
  };
}

/** The pairs that wait in the territory chosen, by what the checker makes of them. */
export async function countRegisterQuestions(query: RegisterQuery, territories: RegisterTerritories): Promise<RegisterQuestionCounts> {
  const bricks = bricksOf(query, territories);
  const count = async (says: CheckerSays | null) => {
    let read = getSupabaseAdmin().from("pharmacy_register_questions").select("id", { count: "exact", head: true }).is("answer", null).is("closed_at", null);
    if (says) read = read.eq("checker_says", says);
    if (bricks) read = read.in("brick_id", bricks);
    const { count: found, error } = await read;
    if (error) throw toQueryError(error);
    return found ?? 0;
  };
  const [all, one, unclear, notProven] = await Promise.all([null, ...CHECKER_ORDER].map(count));
  return { all, one, unclear, not_proven: notProven };
}

const directoryRow = ({ source, name, place, address, like }: DirectoryWitness): RegisterDirectoryRow => ({ list: DIRECTORIES[source]?.title ?? "", name, where: [address, place].filter(Boolean).join(" - "), like });

/** The surest pairs first; one no run has marked yet is last. */
export async function loadRegisterQuestions(query: RegisterQuery, territories: RegisterTerritories): Promise<{ questions: RegisterQuestionCard[]; total: number }> {
  const admin = getSupabaseAdmin();
  let read = admin
    .from("pharmacy_register_questions")
    .select("id, left_shop, right_shop, brick_id, likelihood, reason, checker_mark, checker_says, google_says, directory_rows", { count: "exact" })
    .is("answer", null)
    .is("closed_at", null);
  if (query.says) read = read.eq("checker_says", query.says);
  const bricks = bricksOf(query, territories);
  if (bricks) read = read.in("brick_id", bricks);
  const { data, error, count } = await read
    .order("checker_mark", { ascending: false, nullsFirst: false })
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
    questions: rows.map((row) => ({
      id: Number(row.id),
      mark: row.checker_mark === null ? null : Number(row.checker_mark),
      says: (row.checker_says as CheckerSays | null) ?? null,
      likelihood: Number(row.likelihood),
      reason: text(row.reason),
      google: (row.google_says as GoogleSays | null) ?? null,
      directories: ((row.directory_rows ?? []) as DirectoryWitness[]).map(directoryRow),
      ...place(row.brick_id),
      left: side(row.left_shop),
      right: side(row.right_shop),
    })),
  };
}

/** The nine sources that speak about the waiting pairs, what each holds and when it was last read. */
export async function loadWitnessSources(): Promise<RegisterWitnessSource[]> {
  const admin = getSupabaseAdmin();
  const [marked, linked, places, directories, locationCodes] = await Promise.all([
    admin.from("pharmacy_register_questions").select("id", { count: "exact", head: true }).is("answer", null).is("closed_at", null).not("checker_mark", "is", null),
    admin.from("pharmacy_register_questions").select("id", { count: "exact", head: true }).eq("answered_by_hr_id", CHECKER_SIGNATURE),
    admin.from("pharmacy_register_address_places").select("asked_at", { count: "exact" }).order("asked_at", { ascending: false }).limit(1),
    admin.from("pharmacy_register_directories").select("source, entry_count, read_at, problem"),
    admin.from("pharmacy_register_location_codes").select("last_seen_at", { count: "exact" }).order("last_seen_at", { ascending: false }).limit(1),
  ]);
  for (const read of [marked, linked, places, directories, locationCodes]) if (read.error) throw toQueryError(read.error);
  const counted = (count: number | null, what: string) => `${(count ?? 0).toLocaleString("en-US")} ${what}`;
  const lists = new Map(((directories.data ?? []) as Row[]).map((row) => [text(row.source) as DirectorySource, row]));
  return [
    { title: "Phoenix's own checker", says: "How likely the two are one pharmacy, from their names, addresses and the shops around them. It links a new pair it is at least 97% sure of.", holds: counted(marked.count, "pairs marked"), readAt: null, note: `Every night. ${counted(linked.count, "linked by itself")}` },
    { title: "Google place search", says: "Whether the two addresses are one place.", holds: counted(places.count, "addresses asked"), readAt: text((places.data?.[0] as Row | undefined)?.asked_at) || null, note: null },
    ...DIRECTORY_SOURCES.map((source) => {
      const row = lists.get(source);
      return {
        title: DIRECTORIES[source].title,
        says: "How a public list writes the pharmacy and its address.",
        holds: counted(Number(row?.entry_count ?? 0), "pharmacies"),
        readAt: text(row?.read_at) || null,
        note: text(row?.problem) ? "The last try did not read it. The older rows stay." : null,
      };
    }),
    {
      title: "Drug Authority location code",
      says: "The place's own 13-digit number. Two lists with one number are one pharmacy.",
      holds: counted(locationCodes.count, "codes"),
      readAt: text((locationCodes.data?.[0] as Row | undefined)?.last_seen_at) || null,
      note: locationCodes.count ? null : "No distributor's file has written one yet",
    },
  ];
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
