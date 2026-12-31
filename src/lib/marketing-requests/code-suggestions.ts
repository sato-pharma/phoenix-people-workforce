/**
 * Typed pharmacy codes that are in no distributor's list, each with the pharmacy it was probably meant for.
 *
 * Owner, 26 Dec 2026: "Build the suggestion". Between 21 October and that night reps typed 222 codes in Marketing and 30
 * were in no list; each was found and corrected by hand, in Marketing and again in Direct Orders. A sale at such a
 * pharmacy counts in no campaign's ROI until then.
 *
 * WHAT IT NEVER DOES
 *   - It never blocks, delays or changes a save: an unlisted code is accepted and flagged (his ruling, 12 Aug 2026).
 *   - It never writes a code by itself. The Super Admin presses, one pharmacy at a time, and the server works the
 *     suggestion out again before it believes the press.
 *   - It never touches a code a person approved, corrected or wrote on (`isUntouchedCode`): that is their decision, and
 *     "Pharmacy codes the sales master now knows" (master-recheck.ts) is where those are asked about.
 *   - It never offers a code for a nursery: a nursery has no distributor account.
 *   - It never moves the pharmacy or its doctors to another area. Who sees them is another question, and his to ask.
 *
 * Which shop fits, and why, is `code-suggestion-rules.ts`. "Leave as typed" is `master_recheck_kept_at`, the mark
 * `keepCodeAsDecided` sets: the night still matches such a code the day a list knows it.
 */

import { writeRequiredAuditLog } from "@/lib/admin/audit";
import { assertRealSessionForDecision } from "@/lib/auth/preview-session-guard";
import type { AccessContext } from "@/lib/auth/permissions";
import { loadBrickCentroids } from "@/lib/crm/brick-geo";
import { namesByHrId } from "@/lib/employees/names-by-hr-id";
import { conflictError, forbiddenError, notFoundError, validationError } from "@/lib/http/api-errors";
import { hrIdForStorage } from "@/lib/hr-id";
import {
  agreeingShops,
  correctedSentence,
  openNameReader,
  SUGGESTION_BRICKS,
  SUGGESTION_KM,
  suggestShops,
  type AgreeingShop,
  type DirectOrderOutcome,
  type ListedShop,
  type SuggestedShop,
  type SuggestionSubject,
} from "@/lib/marketing-requests/code-suggestion-rules";
import { looksLikeNursery } from "@/lib/marketing-requests/crm-list-check-rules";
import { loadMarketingEvidencePhotosByEntityIds } from "@/lib/marketing-requests/evidence-photo-storage";
import { actorName, cairoDate, isUntouchedCode, type RecheckCodeRow } from "@/lib/marketing-requests/master-recheck";
import { resolveMarketingPharmacyCodes } from "@/lib/marketing-requests/master-resolution";
import { distributorCodeMatchKey } from "@/lib/marketing-requests/pharmacy-code-first";
import { SEARCHED_SHEETS } from "@/lib/marketing-requests/pharmacy-search-service";
import { MARKETING_DISTRIBUTOR_OF_BOOK } from "@/lib/marketing-requests/potential-pharmacies-service";
import { logWarning } from "@/lib/observability/log";
import { haversineKm, type Point } from "@/lib/pharmacy-search/geo";
import { registerCodeKey, registerCompanyOf } from "@/lib/pharmacy-register/sheet-shops";
import { pharmacyCodeKey } from "@/lib/phoenix-crm/pharmacy-details-rules";
import { selectByIds, textOrNull } from "@/lib/phoenix-crm/server/db";
import { fetchAllRowsKeyset } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { isLiveShopPoint, readSheetShopPoints, sheetShopKey } from "@/lib/venues/distributor-shop-points";
import { isEveryLinesBook, isShopBook, SHOP_BOOK_NAME, shopBookOf, type ShopBook } from "@/lib/venues/shop-books";
import { isLocationOfAVisit } from "@/lib/venues/pharmacy-location-on-file";

type Row = Record<string, unknown>;

export type CodeSuggestionShop = SuggestedShop & {
  distributorName: string;
  /** Another Marketing pharmacy already saved under this code: the two are one shop, or one of them is wrong. */
  heldBy: string | null;
};

export type CodeSuggestionRow = {
  codeId: string;
  /** The doctors this pharmacy was saved for. */
  doctors: string[];
  enteredCode: string;
  pharmacyName: string;
  photo: { capturedAt: string | null; signedUrl: string } | null;
  shops: CodeSuggestionShop[];
  /** Phoenix sees one shop, not several of the same name. */
  standsOut: boolean;
  typedAt: string;
  typedBy: string | null;
  vendorName: string;
};

/** A code no pharmacy of the lists fits. Said, never dropped: it is still a pharmacy nobody can count sales for. */
export type UnplacedCode = { codeId: string; enteredCode: string; pharmacyName: string; reason: "no_place" | "no_shop"; vendorName: string };

export type CodeSuggestionPage = { suggestions: CodeSuggestionRow[]; unplaced: UnplacedCode[] };

function assertSuggestionAccess(access: AccessContext): void {
  if (access.role !== "Super Admin") throw forbiddenError("Forbidden: correcting a pharmacy's distributor code is Super Admin only.");
}

const BOOK_OF_DISTRIBUTOR = new Map<number, ShopBook>(
  Object.entries(MARKETING_DISTRIBUTOR_OF_BOOK).flatMap(([book, id]) => (id !== null && isShopBook(book) ? [[id, book] as const] : [])),
);

type OpenCode = {
  createdAt: string;
  createdBy: string | null;
  distributorId: number;
  enteredCode: string;
  from: "the photo" | "the doctor";
  id: string;
  doctors: string[];
  at: Point | null;
  pharmacyId: string;
  pharmacyName: string;
};

const pointOf = (row: Row | undefined): Point | null => {
  const [latitude, longitude] = [Number(row?.captured_latitude), Number(row?.captured_longitude)];
  return latitude && longitude ? { latitude, longitude } : null;
};

/** The codes nobody has decided on that no list holds, with the pharmacy each was typed for and where it stands. */
async function readOpenCodes(onlyId?: string): Promise<OpenCode[]> {
  let query = getSupabaseAdmin()
    .from("marketing_pharmacy_distributor_codes")
    .select("id, pharmacy_id, distributor_id, distributor_pharmacy_code, reference_status, validated_by_hr_id, validation_notes, master_match_kind, master_recheck_kept_at, created_at, created_by_hr_id")
    .eq("active", true)
    .eq("master_match_kind", "unresolved")
    .eq("reference_status", "not_found")
    .is("master_recheck_kept_at", null);
  if (onlyId) query = query.eq("id", onlyId);
  const { data, error } = await query;
  if (error) throw error;
  const codes = ((data ?? []) as Array<RecheckCodeRow & Row>).filter((row) => isUntouchedCode(row) && row.pharmacy_id && row.distributor_pharmacy_code);
  const [pharmacies, links] = await Promise.all([
    selectByIds<Row>("marketing_pharmacies", "id, display_name, captured_latitude, captured_longitude, location_source, active, merged_into_pharmacy_id", "id", codes.map((row) => String(row.pharmacy_id))),
    selectByIds<Row>("marketing_customer_pharmacies", "id, customer_id, pharmacy_id", "pharmacy_id", codes.map((row) => String(row.pharmacy_id)), (rows) => rows.eq("active", true)),
  ]);
  const customers = await selectByIds<Row>("marketing_customers", "id, display_name, captured_latitude, captured_longitude, active, merged_into_customer_id", "id", links.map((row) => String(row.customer_id)));
  const pharmacyById = new Map(pharmacies.map((row) => [String(row.id), row]));
  const customerById = new Map(customers.filter((row) => row.active !== false && !row.merged_into_customer_id).map((row) => [String(row.id), row]));

  return codes.flatMap((code): OpenCode[] => {
    const pharmacy = pharmacyById.get(String(code.pharmacy_id));
    const name = textOrNull(pharmacy?.display_name);
    if (!pharmacy || !name || pharmacy.active === false || pharmacy.merged_into_pharmacy_id || looksLikeNursery(name)) return [];
    const doctors = links.filter((link) => link.pharmacy_id === code.pharmacy_id).map((link) => customerById.get(String(link.customer_id))).filter((row): row is Row => row !== undefined);
    // A place led to by a code proves nothing about that code.
    const own = isLocationOfAVisit(pharmacy.location_source) ? pointOf(pharmacy) : null;
    return [{
      at: own ?? doctors.map(pointOf).find((point) => point !== null) ?? null,
      createdAt: String(code.created_at),
      createdBy: textOrNull(code.created_by_hr_id),
      distributorId: Number(code.distributor_id),
      doctors: [...new Set(doctors.flatMap((row) => textOrNull(row.display_name) ?? []))],
      enteredCode: String(code.distributor_pharmacy_code),
      from: own ? "the photo" : "the doctor",
      id: String(code.id),
      pharmacyId: String(code.pharmacy_id),
      pharmacyName: name,
    }];
  });
}

/** The lists' shops in some bricks, one read for every code asked about. */
async function readShopsOfBricks(brickIds: readonly string[]): Promise<Map<string, Row[]>> {
  const ids = [...new Set(brickIds)];
  const parts = Array.from({ length: Math.ceil(ids.length / 60) }, (_, at) => ids.slice(at * 60, at * 60 + 60));
  const read = await Promise.all(parts.map((part) =>
    fetchAllRowsKeyset<Row>(
      () => getSupabaseAdmin()
        .from("source_of_sales_customer_map")
        .select("id, distributor_code, customer_code, customer_name, address, brick_id")
        .eq("active", true)
        .in("distributor_code", [...SEARCHED_SHEETS])
        .in("brick_id", part),
      { cursorColumn: "id", cursorOf: (row) => row.id as number, pageSize: 5_000 },
    )));
  const byBrick = new Map<string, Row[]>();
  for (const row of read.flat()) {
    const held = byBrick.get(String(row.brick_id));
    if (held) held.push(row);
    else byBrick.set(String(row.brick_id), [row]);
  }
  return byBrick;
}

type Judged = { code: OpenCode; shops: SuggestedShop[]; standsOut: boolean };

/** Each code with the shops it can have been meant for. Throws on a failed read, so a gap never reads as "no shop". */
async function judgeCodes(reading: Promise<OpenCode[]>): Promise<Judged[]> {
  const [codes, centres] = await Promise.all([reading, loadBrickCentroids()]);
  const placed = codes.filter((code) => code.at);
  if (placed.length === 0) return codes.map((code) => ({ code, shops: [], standsOut: false }));
  if (centres.length === 0) throw new Error("The brick map could not be read, so no pharmacy can be suggested just now.");
  const bricksNear = new Map(placed.map((code) => [
    code.id,
    centres
      .map((brick) => ({ brick, km: haversineKm(code.at as Point, { latitude: brick.lat, longitude: brick.lon }) }))
      .filter(({ km }) => km <= SUGGESTION_KM)
      .sort((left, right) => left.km - right.km)
      .slice(0, SUGGESTION_BRICKS),
  ]));
  const byBrick = await readShopsOfBricks([...bricksNear.values()].flat().map(({ brick }) => brick.brickId));

  const nameOf = openNameReader();
  const agreeing = new Map<string, AgreeingShop[]>(placed.map((code) => {
    const shops = (bricksNear.get(code.id) ?? []).flatMap(({ brick, km }) => (byBrick.get(brick.brickId) ?? []).flatMap((row): ListedShop[] => {
      const book = shopBookOf(String(row.distributor_code ?? ""));
      const [shopCode, name] = [textOrNull(row.customer_code), textOrNull(row.customer_name)];
      if (!book || !shopCode || !name || MARKETING_DISTRIBUTOR_OF_BOOK[book] === null) return [];
      return [{ address: textOrNull(row.address), book, brickId: brick.brickId, brickKm: km, brickName: brick.brickName, code: shopCode, distributorCode: String(row.distributor_code), name }];
    }));
    return [code.id, agreeingShops({ name: code.pharmacyName, typedCode: code.enteredCode }, shops, nameOf)];
  }));

  const every = [...agreeing.values()].flat();
  const [points, registered, own] = await Promise.all([
    readSheetShopPoints(every.flatMap((shop) => (isEveryLinesBook(shop.book) ? [{ distributor: shop.book, key: pharmacyCodeKey(shop.code) }] : []))),
    selectByIds<Row>("pharmacy_register_codes", "id, pharmacy_id, company, code_key", "code_key", every.map((shop) => registerCodeKey(shop.code))),
    selectByIds<Row>("marketing_pharmacy_distributor_codes", "id, pharmacy_id, distributor_id, distributor_pharmacy_code", "pharmacy_id", placed.map((code) => code.pharmacyId), (rows) => rows.eq("active", true)),
  ]);
  const registerIds = new Map(registered.map((row) => [`${row.company}|${row.code_key}`, String(row.pharmacy_id)]));

  return codes.map((code): Judged => {
    if (!code.at) return { code, shops: [], standsOut: false };
    // A code the pharmacy already carries on another line is no correction of this one.
    const carried = new Set(own.filter((row) => row.pharmacy_id === code.pharmacyId && row.id !== code.id).map((row) => distributorCodeMatchKey(row.distributor_id, row.distributor_pharmacy_code)));
    const subject: SuggestionSubject = { at: code.at, book: BOOK_OF_DISTRIBUTOR.get(code.distributorId) ?? null, name: code.pharmacyName, typedCode: code.enteredCode };
    const { shops, standsOut } = suggestShops(
      subject,
      (agreeing.get(code.id) ?? []).filter((shop) => !carried.has(distributorCodeMatchKey(MARKETING_DISTRIBUTOR_OF_BOOK[shop.book], shop.code))),
      (shop) => {
        const point = points.get(sheetShopKey(shop.book, shop.code));
        return {
          point: point && isLiveShopPoint(point) ? { latitude: point.latitude, longitude: point.longitude } : null,
          registerId: registerIds.get(`${registerCompanyOf(shop.distributorCode)}|${registerCodeKey(shop.code)}`) ?? null,
        };
      },
      code.from,
      nameOf,
    );
    return { code, shops, standsOut };
  });
}

/** The other live Marketing pharmacies saved under these codes, by `distributorCodeMatchKey`. */
async function readHolders(judged: readonly Judged[]): Promise<Map<string, string>> {
  const shops = judged.flatMap(({ shops: offered }) => offered);
  const spellings = [...new Set(shops.flatMap((shop) => {
    const key = pharmacyCodeKey(shop.code);
    return [shop.code.trim().toLowerCase(), key.toLowerCase(), key.toLowerCase().padStart(10, "0")];
  }))];
  const rows = await selectByIds<Row>("marketing_pharmacy_distributor_codes", "id, pharmacy_id, distributor_id, distributor_pharmacy_code", "normalized_pharmacy_code", spellings, (query) => query.eq("active", true));
  const pharmacies = await selectByIds<Row>("marketing_pharmacies", "id, display_name, active, merged_into_pharmacy_id", "id", rows.map((row) => String(row.pharmacy_id)));
  const names = new Map(pharmacies.filter((row) => row.active !== false && !row.merged_into_pharmacy_id).map((row) => [String(row.id), textOrNull(row.display_name) ?? "an unnamed pharmacy"]));
  return new Map(rows.flatMap((row) => {
    const name = names.get(String(row.pharmacy_id));
    return name ? [[distributorCodeMatchKey(row.distributor_id, row.distributor_pharmacy_code), name] as const] : [];
  }));
}

/** What Needs You counts: the codes that have a pharmacy to confirm, and since when the oldest waits. */
export async function countCodeSuggestions(access: AccessContext): Promise<{ count: number; oldestAt: string | null; pharmacies: string[] }> {
  assertSuggestionAccess(access);
  const waiting = (await judgeCodes(readOpenCodes())).filter(({ shops }) => shops.length > 0);
  return {
    count: waiting.length,
    oldestAt: waiting.map(({ code }) => code.createdAt).sort()[0] ?? null,
    pharmacies: waiting.map(({ code }) => code.pharmacyName),
  };
}

/** GET: the newest first. A failed read throws, so the panel says it could not read rather than showing an empty list. */
export async function listCodeSuggestions(access: AccessContext): Promise<CodeSuggestionPage> {
  assertSuggestionAccess(access);
  const judged = (await judgeCodes(readOpenCodes())).sort((left, right) => right.code.createdAt.localeCompare(left.code.createdAt));
  const fitting = judged.filter(({ shops }) => shops.length > 0);
  const [vendors, people, holders, photos] = await Promise.all([
    selectByIds<Row>("marketing_distributors", "id, display_name", "id", judged.map(({ code }) => String(code.distributorId))),
    namesByHrId(fitting.map(({ code }) => code.createdBy)),
    readHolders(fitting),
    loadMarketingEvidencePhotosByEntityIds({ entityIds: fitting.map(({ code }) => code.pharmacyId), entityType: "pharmacy" }),
  ]);
  const vendorName = (code: OpenCode) => textOrNull(vendors.find((row) => Number(row.id) === code.distributorId)?.display_name) ?? "Unknown distributor";
  return {
    suggestions: fitting.map(({ code, shops, standsOut }): CodeSuggestionRow => {
      const photo = photos.get(code.pharmacyId);
      return {
        codeId: code.id,
        doctors: code.doctors,
        enteredCode: code.enteredCode,
        pharmacyName: code.pharmacyName,
        photo: photo ? { capturedAt: photo.capturedAt, signedUrl: photo.signedUrl } : null,
        shops: shops.map((shop) => ({
          ...shop,
          distributorName: SHOP_BOOK_NAME[shop.book],
          heldBy: holders.get(distributorCodeMatchKey(MARKETING_DISTRIBUTOR_OF_BOOK[shop.book], shop.code)) ?? null,
        })),
        standsOut,
        typedAt: code.createdAt,
        typedBy: people.get(code.createdBy),
        vendorName: vendorName(code),
      };
    }),
    unplaced: judged.filter(({ shops }) => shops.length === 0).map(({ code }) => ({
      codeId: code.id,
      enteredCode: code.enteredCode,
      pharmacyName: code.pharmacyName,
      reason: code.at ? "no_shop" : "no_place",
      vendorName: vendorName(code),
    })),
  };
}

async function readOneOpenCode(codeId: unknown): Promise<OpenCode> {
  const id = String(codeId ?? "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw validationError("Name the code.");
  const [code] = await readOpenCodes(id);
  if (!code) throw notFoundError("That code was already settled, so there is nothing to confirm. Reload the list.");
  return code;
}

/** The pharmacy's own Direct Orders record gets the code too, only where it carries none and nobody else holds it. */
async function giveDirectOrdersTheCode(access: AccessContext, pharmacyId: string, shop: SuggestedShop): Promise<DirectOrderOutcome> {
  try {
    const supabase = getSupabaseAdmin();
    const link = await supabase.from("marketing_pharmacy_direct_order_venues").select("direct_order_pharmacy_id").eq("marketing_pharmacy_id", pharmacyId).maybeSingle();
    if (link.error) throw link.error;
    const venueId = textOrNull((link.data as Row | null)?.direct_order_pharmacy_id);
    if (!venueId) return "not_there";
    const key = pharmacyCodeKey(shop.code);
    const [venue, codes, holders] = await Promise.all([
      supabase.from("direct_order_pharmacies").select("id, active, merged_into_pharmacy_id").eq("id", venueId).maybeSingle(),
      supabase.from("direct_order_pharmacy_distributor_codes").select("id").eq("pharmacy_id", venueId).limit(1),
      // The unique rule compares the code as text, so "1583806" hides a holder of "0001583806".
      supabase.from("direct_order_pharmacy_distributor_codes").select("pharmacy_id").eq("distributor_code", shop.distributorCode).in("customer_code", [...new Set([shop.code, key, key.padStart(10, "0")])]).limit(1),
    ]);
    for (const read of [venue, codes, holders]) if (read.error) throw read.error;
    const row = venue.data as Row | null;
    if (!row || row.active === false || row.merged_into_pharmacy_id) return "not_there";
    if ((codes.data ?? []).length > 0) return "has_its_codes";
    if ((holders.data ?? []).length > 0) return "held_elsewhere";
    const { replaceDirectOrderPharmacyCodes } = await import("@/lib/direct-orders/service");
    await replaceDirectOrderPharmacyCodes(access, { distributorCodes: [{ customerCode: shop.code, distributorCode: shop.distributorCode }], pharmacyId: venueId });
    return "added";
  } catch (error) {
    // Marketing is already corrected; the screen says Direct Orders is not.
    logWarning("A corrected pharmacy code did not reach Direct Orders", {
      labels: { event: "marketing_code_suggestion_direct_orders_failed", reason: error instanceof Error ? error.message : String((error as { message?: unknown })?.message ?? error) },
    });
    return "failed";
  }
}

/**
 * PATCH confirm: the typed code becomes the chosen shop's. The row is corrected IN PLACE, so the doctors and the requests
 * attached to it stay. The shop must still be one Phoenix suggests: the browser's word for a code is never taken.
 */
export async function confirmCodeSuggestion(
  access: AccessContext,
  input: { book: unknown; codeId: unknown; shopCode: unknown },
): Promise<{ done: string; page: CodeSuggestionPage }> {
  assertSuggestionAccess(access);
  assertRealSessionForDecision(access, "correct a pharmacy's distributor code");
  const code = await readOneOpenCode(input.codeId);
  const [judged] = await judgeCodes(Promise.resolve([code]));
  const shop = judged.shops.find((offered) => offered.book === input.book && offered.code === input.shopCode);
  const distributorId = shop ? MARKETING_DISTRIBUTOR_OF_BOOK[shop.book] : null;
  if (!shop || !distributorId) throw conflictError("The distributors' lists changed since this page opened, and that pharmacy is no longer suggested. Reload the list.");

  const { buildUntrackedDistributorCodeNote, resolvePharmacyCodeReference } = await import("@/lib/marketing-requests/service");
  const supabase = getSupabaseAdmin();
  const normalized = shop.code.replace(/\s+/g, " ").trim().toLowerCase();
  const reference = await resolvePharmacyCodeReference({ distributorId, normalizedPharmacyCode: normalized, supabase });
  const now = new Date();
  const who = await actorName(supabase, access);
  const label = `${SHOP_BOOK_NAME[shop.book]} ${shop.code} (${shop.name})`;
  const note = `Corrected by ${who} on ${cairoDate(now)}: "${code.enteredCode}" was in no distributor's list; this pharmacy is ${label}.`;
  const written = await supabase
    .from("marketing_pharmacy_distributor_codes")
    .update({
      distributor_id: distributorId,
      distributor_pharmacy_code: shop.code,
      normalized_pharmacy_code: normalized,
      reference_id: reference.referenceId,
      reference_match_count: reference.matchCount,
      reference_status: reference.status,
      updated_at: now.toISOString(),
      validation_notes: note,
    })
    .eq("id", code.id)
    .eq("distributor_pharmacy_code", code.enteredCode)
    .eq("reference_status", "not_found")
    .is("validated_by_hr_id", null)
    .select("id");
  if (written.error) throw written.error;
  if ((written.data ?? []).length !== 1) throw conflictError("Somebody changed that code while this page was open. Reload the list.");

  // The night never touches a corrected code, so if this fails it waits under "the sales master now knows".
  await resolveMarketingPharmacyCodes(supabase, [code.id]);
  const stale = buildUntrackedDistributorCodeNote("not_found");
  if (stale && reference.status === "matched") {
    const links = await selectByIds<Row>("marketing_customer_pharmacies", "id, validation_notes", "distributor_code_id", [code.id]);
    for (const link of links.filter((row) => String(row.validation_notes ?? "").includes(stale))) {
      const cleaned = await supabase
        .from("marketing_customer_pharmacies")
        .update({ updated_at: now.toISOString(), updated_by_hr_id: hrIdForStorage(access.hrId), validation_notes: String(link.validation_notes).replace(stale, "").trim() || null })
        .eq("id", String(link.id));
      if (cleaned.error) throw cleaned.error;
    }
  }
  const directOrders = await giveDirectOrdersTheCode(access, code.pharmacyId, shop);
  await writeRequiredAuditLog({
    actorLoginId: access.loginId ?? access.hrId,
    entityId: code.pharmacyId,
    entityType: "marketing_pharmacy",
    newValues: { codeId: code.id, directOrders, distributorId, distributorPharmacyCode: shop.code },
    oldValues: { codeId: code.id, distributorId: code.distributorId, distributorPharmacyCode: code.enteredCode },
    summary: `${code.pharmacyName}: ${note}`,
  });
  return { done: correctedSentence(code.pharmacyName, label, directOrders), page: await listCodeSuggestions(access) };
}

/** PATCH keep: the code stays as the rep typed it and leaves the list; nothing else about it changes. */
export async function leaveCodeAsTyped(access: AccessContext, input: { codeId: unknown }): Promise<CodeSuggestionPage> {
  assertSuggestionAccess(access);
  assertRealSessionForDecision(access, "leave a pharmacy code as typed");
  const code = await readOneOpenCode(input.codeId);
  const now = new Date().toISOString();
  const kept = await getSupabaseAdmin()
    .from("marketing_pharmacy_distributor_codes")
    .update({ master_recheck_kept_at: now, master_recheck_kept_by_hr_id: hrIdForStorage(access.hrId ?? access.loginId ?? null) })
    .eq("id", code.id)
    .is("master_recheck_kept_at", null);
  if (kept.error) throw kept.error;
  await writeRequiredAuditLog({
    actorLoginId: access.loginId ?? access.hrId,
    entityId: code.pharmacyId,
    entityType: "marketing_pharmacy",
    newValues: { codeId: code.id, master_recheck_kept_at: now },
    oldValues: { codeId: code.id, master_recheck_kept_at: null },
    summary: `${code.pharmacyName}: the typed code "${code.enteredCode}", in no distributor's list, was left as typed.`,
  });
  return listCodeSuggestions(access);
}
