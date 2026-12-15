/**
 * Phoenix CRM — a pharmacy's details on the server: what is already on file for each of a territory's
 * pharmacies, and filing the code and the location a rep just gave.
 *
 * The rule itself is `pharmacy-details-rules.ts` (owner, 6 Dec 2026: "the pharmacy is optional, but if
 * will enter its data must enter all what I said" — its name, its Pharma Overseas or Ibn Sina code and
 * its captured location). This file is the two things that rule needs from the database.
 *
 * 🔴 THE VISIT'S OWN SAVE IS NEVER TOUCHED FOR THIS. The code and the location are filed by their own
 * function (`phoenix_crm_file_pharmacy_details`) AFTER the visit is saved, so a doctor's visit can never
 * be lost to a pharmacy's code. The refusal happens before anything is written; the filing after.
 *
 * It imports nothing from `list.ts`, which imports this file: the pin arrives here already resolved
 * (`resolvePharmacyPinPayload`, which stays beside the table it writes).
 */

import {
  PHARMACY_CODE_FIELDS,
  PHARMACY_CODE_LINK_FAMILY,
  pharmacyDetailsHolder,
  type PharmacyCodeDistributor,
  type PharmacyCodeEntry,
  type PharmacyCodesInput,
  type PharmacyOnFile,
} from "@/lib/phoenix-crm/pharmacy-details-rules";
import { PHARMACY_LIST_TYPE } from "@/lib/phoenix-crm/pharmacy-call-rules";
import { callPhoenixCrm, selectByIds } from "@/lib/phoenix-crm/server/db";
import { fetchAllRowsKeyset } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";

type Row = Record<string, unknown>;

const CODE_DISTRIBUTORS = PHARMACY_CODE_FIELDS.map((field) => field.distributor);

/** Every distributor code that counts as one of the two — the saved links' own vocabulary. */
const LINKED_CODE_FAMILY = [...PHARMACY_CODE_LINK_FAMILY.pharma_overseas, ...PHARMACY_CODE_LINK_FAMILY.ibn_sina];

/**
 * Every pharmacy on the seat's list, the Archive included, with what is already on file for it — the
 * same rows `loadListedPharmacies` reads, so a name matches here exactly as it does there.
 *
 * `hasCode` is a code a rep gave (`phoenix_crm_pharmacy_codes`) OR an active saved link to Pharma
 * Overseas or Ibn Sina (`phoenix_crm_pharmacy_distributor_links`, owner 13 Nov 2026). Both are read by
 * id in chunks and paged: a `.in()` of hundreds of ids fails, and an un-paged read stops at 1,000 rows.
 *
 * `codesOnFile` says WHICH of the two it holds, so a pharmacy with one distributor's code can still be
 * given the other's (owner, 6 Dec 2026: "either only POS or Ibn Sina, or … both"). A link's own
 * distributor code is read through `PHARMACY_CODE_LINK_FAMILY` — "IS-S" is Ibn Sina.
 */
export async function loadPharmaciesOnFile(seatId: string, isTest: boolean): Promise<PharmacyOnFile[]> {
  const rows = await fetchAllRowsKeyset<Row>(
    () =>
      getSupabaseAdmin()
        .from("phoenix_crm_customers")
        .select("id, name, status, pharmacy_pin_lat")
        .eq("seat_id", seatId)
        .eq("is_test", isTest)
        .eq("list_type", PHARMACY_LIST_TYPE)
        // As `loadListedPharmacies`: a pharmacy the history import archived is not one he dropped.
        .is("imported_from_ireports360_at", null),
    { cursorColumn: "id", cursorOf: (row) => String(row.id) },
  );
  const held = await loadCodesOnFile(rows.map((row) => String(row.id)));
  return rows.map((row) => {
    const codesOnFile = CODE_DISTRIBUTORS.filter((distributor) => held.get(String(row.id))?.has(distributor));
    return {
      customerId: String(row.id),
      name: String(row.name ?? ""),
      status: String(row.status ?? ""),
      hasCode: codesOnFile.length > 0,
      codesOnFile,
      hasPin: row.pharmacy_pin_lat !== null && row.pharmacy_pin_lat !== undefined,
    };
  });
}

/**
 * Which of the two distributors' codes each of these pharmacies holds: a code a rep gave, or an active saved
 * link. A pharmacy with neither is not in the map. Customer potential reads it too: a located pharmacy that
 * holds one of them is a validated pharmacy (owner, 15 Dec 2026).
 */
export async function loadCodesOnFile(ids: string[]): Promise<Map<string, Set<PharmacyCodeDistributor>>> {
  const [given, linked] = await Promise.all([
    selectByIds<Row>("phoenix_crm_pharmacy_codes", "id, crm_customer_id, distributor", "crm_customer_id", ids),
    selectByIds<Row>("phoenix_crm_pharmacy_distributor_links", "id, crm_customer_id, distributor_code", "crm_customer_id", ids, (query) =>
      query.eq("active", true).in("distributor_code", LINKED_CODE_FAMILY),
    ),
  ]);
  const held = new Map<string, Set<PharmacyCodeDistributor>>();
  const hold = (customerId: unknown, distributor: PharmacyCodeDistributor | undefined) => {
    if (!distributor) return;
    const id = String(customerId);
    held.set(id, (held.get(id) ?? new Set<PharmacyCodeDistributor>()).add(distributor));
  };
  for (const row of given) hold(row.crm_customer_id, CODE_DISTRIBUTORS.find((distributor) => distributor === row.distributor));
  for (const row of linked) {
    hold(row.crm_customer_id, CODE_DISTRIBUTORS.find((distributor) => PHARMACY_CODE_LINK_FAMILY[distributor].includes(String(row.distributor_code))));
  }
  return held;
}

/**
 * What a screen sent about the pharmacy's code and location, or null when it sent nothing of the kind.
 *
 * 🔴 NULL IS "THIS SCREEN HAS NO SUCH BOXES", AND THEN NOTHING IS ASKED. The rule is enforced for a
 * save that carries the `pharmacyDetails` key, which is every save from a screen that shows the boxes.
 * A save with no such key comes from a screen that cannot show them — a tab still running the bundle
 * from before this shipped, or a press the phone was already holding — and refusing it would name a box
 * that is not on the rep's screen. It is saved exactly as it was before the rule.
 */
export function pharmacyDetailsSent(body: Record<string, unknown>): { codes: PharmacyCodesInput; pin: unknown } | null {
  const sent = body.pharmacyDetails;
  if (!sent || typeof sent !== "object" || Array.isArray(sent)) return null;
  const details = sent as Record<string, unknown>;
  return {
    codes: { pharmaOverseas: details.pharmaOverseasCode, ibnSina: details.ibnSinaCode },
    pin: details.pin,
  };
}

export type FiledPharmacyDetails = { codesAdded: number; pinned: boolean };

/**
 * File the codes and the location on ONE pharmacy of the territory. A code the pharmacy already holds
 * is left alone, and the location is written only where the pharmacy has none — the database's own rule
 * (`phoenix_crm_file_pharmacy_details`), so a second press files nothing twice.
 */
export async function filePharmacyDetails(input: {
  seatId: string;
  actorHrId: string;
  isTest: boolean;
  customerId: string;
  source: "visit" | "visit_detail" | "add_pharmacy";
  visitId?: string | null;
  codes: readonly PharmacyCodeEntry[];
  /** The pin as the database takes it (`resolvePharmacyPinPayload`), or null when none was captured. */
  pin: Row | null;
}): Promise<FiledPharmacyDetails> {
  if (input.codes.length === 0 && !input.pin) return { codesAdded: 0, pinned: false };
  const result = await callPhoenixCrm<Row>("phoenix_crm_file_pharmacy_details", {
    p: {
      seat_id: input.seatId,
      actor_hr_id: input.actorHrId,
      is_test: input.isTest,
      customer_id: input.customerId,
      source: input.source,
      visit_id: input.visitId ?? null,
      codes: input.codes.map((entry) => ({ distributor: entry.distributor, code: entry.code, code_key: entry.codeKey })),
      ...(input.pin ? { pin: input.pin } : {}),
    },
  });
  return { codesAdded: Number(result.codes_added ?? 0), pinned: result.pinned === true };
}

/**
 * The pharmacy row that holds the details of the name a visit carried, once the visit is saved: the one
 * on his list the name matched, or the one the save just added for it.
 *
 * The save answers with the pharmacies it filed (`linked_pharmacies`), which is where a NEW pharmacy's
 * id comes from. A save sent twice answers with none — the visit was already there — so the list is
 * read again: the first save added the pharmacy, and the name now matches it.
 */
export async function pharmacyHoldingDetails(input: {
  seatId: string;
  isTest: boolean;
  name: string;
  listed: readonly PharmacyOnFile[];
  linkedPharmacies: unknown;
}): Promise<string | null> {
  const holder = pharmacyDetailsHolder(input.name, input.listed);
  if (holder.kind === "listed") return holder.pharmacy.customerId;
  if (holder.kind === "unclear") return null;
  const filed = (Array.isArray(input.linkedPharmacies) ? input.linkedPharmacies : []).find(
    (linked): linked is Row => Boolean(linked) && typeof linked === "object" && typeof (linked as Row).customer_id === "string",
  );
  if (filed) return String(filed.customer_id);
  const again = pharmacyDetailsHolder(input.name, await loadPharmaciesOnFile(input.seatId, input.isTest));
  return again.kind === "listed" ? again.pharmacy.customerId : null;
}
