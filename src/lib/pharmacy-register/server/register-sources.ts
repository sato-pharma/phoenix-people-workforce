/**
 * The pharmacy register: everything Phoenix holds about the distributors' customers, read for one run.
 *
 * It only reads: every distributor's customer list, the verified direct-order pharmacies, the codes people tied before
 * (Direct Orders, Marketing, the reps' own links), the shops placed on the map, Sofico's old and new codes, the Drug
 * Authority location codes the sales files carried, and what the register already holds.
 */

import { fetchAllRows, fetchAllRowsKeyset } from "@/lib/supabase/paginated";
import { getSupabaseAdmin, toQueryError } from "@/lib/supabase/server";
import { NOTHING_RECORDED, type RecordedTies } from "@/lib/pharmacy-register/pharmacy-groups";
import { ownLocationCodes } from "@/lib/pharmacy-register/location-code";
import { CHECKER_SIGNATURE } from "@/lib/pharmacy-register/register-view";
import { isAnotherShopNow, type StoredCode, type StoredPharmacy, type StoredRegister } from "@/lib/pharmacy-register/register-plan";
import { buildSheetWorld, registerCodeKey, registerCompanyOf, shopKey, type MapPoint, type Pause, type RegisterCompany, type SheetRow, type SheetShop, type SheetWorld } from "@/lib/pharmacy-register/sheet-shops";
import { sheetWords } from "@/lib/pharmacy-register/sheet-text";

type Row = Record<string, unknown>;
const text = (value: unknown) => String(value ?? "").trim();

async function readTable(table: string, columns: string, cursorColumn = "id", tune: (query: any) => any = (query) => query): Promise<Row[]> { // eslint-disable-line @typescript-eslint/no-explicit-any
  return fetchAllRowsKeyset<Row>(() => tune(getSupabaseAdmin().from(table).select(columns)), {
    cursorColumn,
    cursorOf: (row) => row[cursorColumn] as number | string,
    pageSize: 5000,
  });
}

/** The customer map is about 110,000 rows: read as eight walks at once, each a range of its key. */
async function readCustomerMap(): Promise<Row[]> {
  const admin = getSupabaseAdmin();
  const edge = async (ascending: boolean) => {
    const { data, error } = await admin.from("source_of_sales_customer_map").select("id").order("id", { ascending }).limit(1).maybeSingle();
    if (error) throw toQueryError(error);
    return Number((data as Row | null)?.id ?? 0);
  };
  const [lowest, highest] = await Promise.all([edge(true), edge(false)]);
  const step = Math.ceil((highest - lowest + 1) / 8);
  const parts = Array.from({ length: 8 }, (_, at) => [lowest + at * step, lowest + (at + 1) * step] as const);
  const columns = "id, distributor_code, customer_code, customer_name, address, brick_id, area_code, region_code";
  const read = await Promise.all(parts.map(([from, to], at) =>
    readTable("source_of_sales_customer_map", columns, "id", (query) => {
      const range = query.eq("active", true).not("brick_id", "is", null).gte("id", from);
      // The last walk is open above, so a row filed while this runs is still read.
      return at === parts.length - 1 ? range : range.lt("id", to);
    })));
  return read.flat();
}

/** Sofico renumbered its customers in 2026; its own sheets write both numbers on a row. */
async function readSoficoRenumbering(): Promise<Array<{ before: string; after: string }>> {
  const rows = await readTable("source_of_sales_import_rows", "id, before:raw_row->>OLDCUSTOMERCODE, after:raw_row->>CUSTOMERCODE", "id", (query) => query.in("distributor_code", ["SF", "SF-T"]));
  const pairs = new Map<string, { before: string; after: string }>();
  for (const row of rows) {
    const [before, after] = [text(row.before), text(row.after)];
    if (before && after && before !== after) pairs.set(`${before}|${after}`, { before, after });
  }
  return [...pairs.values()];
}

export type RegisterSources = { world: SheetWorld; brickNames: Map<string, string>; brickWords: Map<string, string[]>; known: RecordedTies; stored: StoredRegister };

export async function loadRegisterSources(pause: Pause): Promise<RegisterSources> {
  const [map, bricks, venues, venueCodes, captures, marketing, marketingCodes, repLinks, locations, pins, renumbered, pharmacies, codes, answers, locationCodes] = await Promise.all([
    readCustomerMap(),
    readTable("source_of_sales_bricks", "brick_id, brick_name, area_code, region_code", "brick_id"),
    readTable("direct_order_pharmacies", "id, phoenix_pharmacy_code, pharmacy_name, pharmacy_address, brick_id, merged_into_pharmacy_id, verification_status, venue_type, record_latitude, record_longitude"),
    readTable("direct_order_pharmacy_distributor_codes", "id, pharmacy_id, distributor_code, customer_code"),
    readTable("direct_order_pharmacy_validations", "id, matched_distributor_code, matched_customer_code, captured_latitude, captured_longitude"),
    readTable("marketing_pharmacies", "id, merged_into_pharmacy_id, venue_type, captured_latitude, captured_longitude"),
    readTable("marketing_pharmacy_distributor_codes", "id, pharmacy_id, mapped_distributor_code, mapped_customer_code", "id", (query) => query.eq("active", true)),
    readTable("phoenix_crm_pharmacy_distributor_links", "id, crm_customer_id, distributor_code, customer_code", "id", (query) => query.eq("active", true)),
    // Neither has a key of one column, and a walk on a column that repeats would drop the rows at a page's edge.
    fetchAllRows<Row>(() => getSupabaseAdmin().from("distributor_shop_locations").select("distributor_code, customer_code, latitude, longitude").eq("verdict", "located").order("book"), "code_key"),
    fetchAllRows<Row>(() => getSupabaseAdmin().from("distributor_address_pins").select("distributor_code, customer_code, latitude, longitude").eq("verdict", "located").order("distributor_code"), "customer_code"),
    readSoficoRenumbering(),
    readTable("pharmacy_register", "id, pharmacy_name, brick_id", "id", (query) => query.is("merged_into_pharmacy_id", null)),
    readTable("pharmacy_register_codes", "id, pharmacy_id, company, code_key, sheet_name, sheet_address, brick_id"),
    readTable("pharmacy_register_questions", "id, left_shop, right_shop, answer, answered_by_hr_id", "id", (query) => query.not("answer", "is", null)),
    fetchAllRows<Row>(() => getSupabaseAdmin().from("pharmacy_register_location_codes").select("company, code_key, location_code, last_seen_at").order("company").order("location_code"), "code_key"),
  ]);

  const keyOf = (distributorCode: unknown, customerCode: unknown): string | null => {
    const company = registerCompanyOf(text(distributorCode));
    const codeKey = registerCodeKey(text(customerCode));
    return company && codeKey ? shopKey(company, codeKey) : null;
  };

  // Where each shop stands: a person's photo first, then the desk's record, then what a search of its name found.
  const points = new Map<string, MapPoint>();
  const place = (key: string | null, latitude: unknown, longitude: unknown, seen: boolean) => {
    const point = { latitude: Number(latitude), longitude: Number(longitude), seen };
    if (key && point.latitude && point.longitude && !points.has(key)) points.set(key, point);
  };
  const venueById = new Map(venues.map((venue) => [text(venue.id), venue]));
  const marketingById = new Map(marketing.map((pharmacy) => [text(pharmacy.id), pharmacy]));
  for (const code of marketingCodes) place(keyOf(code.mapped_distributor_code, code.mapped_customer_code), marketingById.get(text(code.pharmacy_id))?.captured_latitude, marketingById.get(text(code.pharmacy_id))?.captured_longitude, true);
  for (const capture of captures) place(keyOf(capture.matched_distributor_code, capture.matched_customer_code), capture.captured_latitude, capture.captured_longitude, true);
  for (const code of venueCodes) place(keyOf(code.distributor_code, code.customer_code), venueById.get(text(code.pharmacy_id))?.record_latitude, venueById.get(text(code.pharmacy_id))?.record_longitude, false);
  for (const venue of venues) place(keyOf("DIRECTREQ", venue.phoenix_pharmacy_code), venue.record_latitude, venue.record_longitude, false);
  for (const shop of [...pins, ...locations]) for (const code of text(shop.customer_code).split("/")) place(keyOf(shop.distributor_code, code), shop.latitude, shop.longitude, false);

  const brickById = new Map(bricks.map((brick) => [text(brick.brick_id), brick]));
  const brickNames = new Map(bricks.map((brick) => [text(brick.brick_id), text(brick.brick_name)]));
  const brickWords = new Map([...brickNames].map(([brickId, name]) => [brickId, sheetWords(name)]));
  const survivorOf = (id: string): Row | undefined => {
    let venue = venueById.get(id);
    for (let step = 0; step < 5 && venue?.merged_into_pharmacy_id; step += 1) venue = venueById.get(text(venue.merged_into_pharmacy_id));
    return venue;
  };
  const isVerified = (venue: Row | undefined): venue is Row => Boolean(venue) && venue?.verification_status === "verified" && venue?.venue_type === "pharmacy";

  const rows: SheetRow[] = map.map((row) => ({
    distributorCode: text(row.distributor_code), customerCode: text(row.customer_code), name: text(row.customer_name) || null, address: text(row.address) || null,
    brickId: text(row.brick_id), areaCode: text(row.area_code), regionCode: text(row.region_code),
  }));
  for (const venue of venues) {
    const brick = brickById.get(text(venue.brick_id));
    if (venue.merged_into_pharmacy_id || !isVerified(venue) || !brick) continue;
    rows.push({
      distributorCode: "DIRECTREQ", customerCode: text(venue.phoenix_pharmacy_code), name: text(venue.pharmacy_name) || null, address: text(venue.pharmacy_address) || null,
      brickId: text(venue.brick_id), areaCode: text(brick.area_code), regionCode: text(brick.region_code),
    });
  }
  const world = await buildSheetWorld(rows, brickWords, { pointOf: (key) => points.get(key) ?? null, pause });

  const stored = readStored(pharmacies, codes);
  const known = readKnown({ world, keyOf, venueCodes, survivorOf, isVerified, marketingById, marketingCodes, repLinks, renumbered, stored, answers, locationCodes });
  return { world, brickNames, brickWords, known, stored };
}

function readStored(pharmacies: ReadonlyArray<Row>, codes: ReadonlyArray<Row>): StoredRegister {
  return {
    pharmacies: new Map(pharmacies.map((row): [string, StoredPharmacy] => [text(row.id), { id: text(row.id), name: text(row.pharmacy_name), brickId: text(row.brick_id) }])),
    codes: new Map(codes.map((row): [string, StoredCode] => [
      shopKey(text(row.company) as RegisterCompany, text(row.code_key)),
      { pharmacyId: text(row.pharmacy_id), name: (row.sheet_name as string | null) ?? null, address: (row.sheet_address as string | null) ?? null, brickId: text(row.brick_id) },
    ])),
  };
}

type KnownInput = {
  world: SheetWorld;
  keyOf: (distributorCode: unknown, customerCode: unknown) => string | null;
  venueCodes: ReadonlyArray<Row>;
  survivorOf: (id: string) => Row | undefined;
  isVerified: (venue: Row | undefined) => venue is Row;
  marketingById: ReadonlyMap<string, Row>;
  marketingCodes: ReadonlyArray<Row>;
  repLinks: ReadonlyArray<Row>;
  renumbered: ReadonlyArray<{ before: string; after: string }>;
  stored: StoredRegister;
  answers: ReadonlyArray<Row>;
  locationCodes: ReadonlyArray<Row>;
};

function readKnown(input: KnownInput): RecordedTies {
  const { world, keyOf, survivorOf, isVerified } = input;
  const at = (key: string | null): SheetShop | null => (key ? world.byKey.get(key) ?? null : null);
  const byRecord = new Map<string, Set<SheetShop>>();
  const hold = (record: string, shop: SheetShop | null) => {
    if (shop) byRecord.set(record, (byRecord.get(record) ?? new Set<SheetShop>()).add(shop));
  };

  const venueOf = new Map<number, string>();
  for (const code of input.venueCodes) {
    const venue = survivorOf(text(code.pharmacy_id));
    const shop = at(keyOf(code.distributor_code, code.customer_code));
    if (!isVerified(venue) || !shop) continue;
    hold(`person|venue|${text(venue.id)}`, shop);
    hold(`person|venue|${text(venue.id)}`, at(keyOf("DIRECTREQ", venue.phoenix_pharmacy_code)));
    if (!venueOf.has(shop.index)) venueOf.set(shop.index, registerCodeKey(text(venue.phoenix_pharmacy_code)));
  }
  for (const code of input.marketingCodes) {
    const pharmacy = input.marketingById.get(text(code.pharmacy_id));
    if (pharmacy?.venue_type === "pharmacy") hold(`person|marketing|${text(pharmacy.merged_into_pharmacy_id) || text(pharmacy.id)}`, at(keyOf(code.mapped_distributor_code, code.mapped_customer_code)));
  }
  for (const link of input.repLinks) hold(`rep|${text(link.crm_customer_id)}`, at(keyOf(link.distributor_code, link.customer_code)));
  const pairOf = (left: SheetShop, right: SheetShop) => (left.index < right.index ? `${left.index}|${right.index}` : `${right.index}|${left.index}`);
  const recorded = new Map<string, "authority" | "person" | "rep">();
  for (const [record, shops] of byRecord) {
    const maker = record.startsWith("person") ? "person" : "rep";
    const list = [...shops];
    for (const [at, left] of list.entries()) for (const right of list.slice(at + 1)) if (recorded.get(pairOf(left, right)) !== "person") recorded.set(pairOf(left, right), maker);
  }

  // A shop's newest location code speaks for it, and two shops that carry one code are one place.
  const locationCodeOf = new Map<number, string>();
  const byLocationCode = new Map<string, SheetShop[]>();
  const written = input.locationCodes.map((row) => ({ company: text(row.company) as RegisterCompany, codeKey: text(row.code_key), locationCode: text(row.location_code), seenAt: text(row.last_seen_at) }));
  for (const { company, codeKey, locationCode } of ownLocationCodes(written).sort((left, right) => right.seenAt.localeCompare(left.seenAt))) {
    const shop = at(shopKey(company, codeKey));
    if (!shop || locationCodeOf.has(shop.index)) continue;
    locationCodeOf.set(shop.index, locationCode);
    byLocationCode.set(locationCode, [...(byLocationCode.get(locationCode) ?? []), shop]);
  }
  for (const shops of byLocationCode.values()) for (const [at, left] of shops.entries()) for (const right of shops.slice(at + 1)) recorded.set(pairOf(left, right), "authority");

  const facts: Array<RecordedTies["facts"][number]> = [];
  // What the register holds is not judged again: a pharmacy's codes start a run already together.
  const storedOf = new Map<number, string>();
  const firstOf = new Map<string, SheetShop>();
  for (const [key, code] of input.stored.codes) {
    const shop = world.byKey.get(key);
    if (!shop || isAnotherShopNow(shop, code)) continue;
    storedOf.set(shop.index, code.pharmacyId);
    const first = firstOf.get(code.pharmacyId);
    if (first) facts.push({ left: first, right: shop, reason: "already one pharmacy in the register" });
    else firstOf.set(code.pharmacyId, shop);
  }
  const apart: Array<readonly [SheetShop, SheetShop]> = [];
  for (const row of input.answers) {
    const side = (value: unknown) => at(shopKey(text((value as Row | null)?.company) as RegisterCompany, text((value as Row | null)?.codeKey)));
    const [left, right] = [side(row.left_shop), side(row.right_shop)];
    if (!left || !right) continue;
    // What the checker linked stands by the register's own codes, never as a person's word.
    if (row.answer === "different") apart.push([left, right]);
    else if (row.answered_by_hr_id !== CHECKER_SIGNATURE) facts.push({ left, right, reason: "confirmed by a person" });
  }
  for (const { before, after } of input.renumbered) {
    const [left, right] = [at(keyOf("SF", before)), at(keyOf("SF", after))];
    if (left && right && left !== right) facts.push({ left, right, reason: "Sofico's own old and new code" });
  }
  return {
    ...NOTHING_RECORDED,
    facts,
    apart,
    recorded: (left, right) => recorded.get(pairOf(left, right)) ?? null,
    venueOf: (shop) => venueOf.get(shop.index) ?? null,
    storedOf: (shop) => storedOf.get(shop.index) ?? null,
    locationCodeOf: (shop) => locationCodeOf.get(shop.index) ?? null,
  };
}
