/**
 * Whether Phoenix knows an Ibn Sina or POS code, asked BEFORE the pharmacy exists in Marketing.
 *
 * Customer Validation says "Validated" beside a pharmacy it offers only when the save would say it too, so the two
 * answers the save reads are read here the same way: the distributor's own reference list
 * (`resolvePharmacyCodeReference`) and the sales master (`phx_resolve_marketing_pharmacy_codes`: the code stands in one
 * brick of the distributor's books). A code of any other distributor is never recognised here: it does not validate a
 * pharmacy (`pharmacy-on-record.ts`). The region each code is registered in is read too, whatever its distributor,
 * because the save holds a link whose code belongs to another governorate.
 *
 * It only READS. Throws on a failed read.
 */

import { distributorCodeMatchKey } from "@/lib/marketing-requests/pharmacy-code-first";
import { pharmacyRecordDistributor } from "@/lib/marketing-requests/pharmacy-on-record";
import { PHARMACY_CODE_LINK_FAMILY, pharmacyCodeKey } from "@/lib/phoenix-crm/pharmacy-details-rules";
import { chunk } from "@/lib/phoenix-crm/server/db";
import { getSupabaseAdmin } from "@/lib/supabase/server";

type Row = Record<string, unknown>;

export type AskedPharmacyCode = { code: string; distributorId: number };

/** The rows that answer for the codes: the reference list's by distributor, the sales master's by its own books. */
export type PharmacyCodeEvidence = {
  master: ReadonlyArray<{ brickId: string | null; customerCode: string; distributorCode: string }>;
  references: ReadonlyArray<{ code: string; distributorId: number; region?: string | null }>;
};

/** The one row of the reference list a code is, or null: two rows leave open which shop it is, unless one is written exactly as asked. */
function referenceOf(asked: AskedPharmacyCode, evidence: Pick<PharmacyCodeEvidence, "references">) {
  const key = distributorCodeMatchKey(asked.distributorId, asked.code);
  const listed = evidence.references.filter((row) => distributorCodeMatchKey(row.distributorId, row.code) === key);
  const exact = listed.filter((row) => row.code.trim().toLowerCase() === asked.code.trim().toLowerCase());
  return exact.length === 1 ? exact[0] : listed.length === 1 ? listed[0] : null;
}

/** Which of the codes Phoenix knows, as `distributorCodeMatchKey`. Pure, so each refusal is pinned. */
export function codesRecognisedBy(codes: readonly AskedPharmacyCode[], evidence: PharmacyCodeEvidence): Set<string> {
  const known = new Set<string>();
  for (const asked of codes) {
    const family = pharmacyRecordDistributor(asked.distributorId);
    const key = distributorCodeMatchKey(asked.distributorId, asked.code);
    if (!family || !pharmacyCodeKey(asked.code)) continue;
    if (referenceOf(asked, evidence)) {
      known.add(key);
      continue;
    }
    const bricks = new Set(evidence.master
      .filter((row) => PHARMACY_CODE_LINK_FAMILY[family].includes(row.distributorCode) && pharmacyCodeKey(row.customerCode) === pharmacyCodeKey(asked.code))
      .flatMap((row) => row.brickId ?? []));
    if (bricks.size === 1) known.add(key);
  }
  return known;
}

/** What Phoenix knows of some codes, each by its `distributorCodeMatchKey`. */
export type KnownPharmacyCodes = {
  recognised: ReadonlySet<string>;
  /** The region the distributor's list registers the code in; absent where the list does not say. */
  regions: ReadonlyMap<string, string>;
};

export async function readKnownPharmacyCodes(codes: readonly AskedPharmacyCode[]): Promise<KnownPharmacyCodes> {
  const asked = codes.filter((line) => pharmacyCodeKey(line.code));
  if (asked.length === 0) return { recognised: new Set(), regions: new Map() };
  const keys = [...new Set(asked.map((line) => pharmacyCodeKey(line.code)))];
  const books = [...new Set(asked.flatMap((line) => {
    const family = pharmacyRecordDistributor(line.distributorId);
    return family ? PHARMACY_CODE_LINK_FAMILY[family] : [];
  }))];
  const supabase = getSupabaseAdmin();
  const reads = await Promise.all(chunk(keys, 80).map((part) => {
    // Overseas prints "0001513103" for "1513103": the reference list folds it itself, the master is asked for both.
    const spellings = [...new Set(part.flatMap((key) => [key, key.toLowerCase(), key.toUpperCase(), key.padStart(10, "0")]))];
    return Promise.all([
      supabase
        .from("marketing_pharmacy_code_references")
        .select("distributor_id, normalized_pharmacy_code, raw_region")
        .in("distributor_id", [...new Set(asked.map((line) => line.distributorId))])
        .in("compact_pharmacy_code", [...new Set(part.flatMap((key) => [key, key.toLowerCase()]))]),
      supabase
        .from("source_of_sales_customer_map")
        .select("distributor_code, customer_code, brick_id")
        .eq("active", true)
        .in("distributor_code", books)
        .in("customer_code", spellings),
    ]);
  }));
  const evidence = { master: [], references: [] } as { master: Array<PharmacyCodeEvidence["master"][number]>; references: Array<PharmacyCodeEvidence["references"][number]> };
  for (const [references, master] of reads) {
    if (references.error) throw references.error;
    if (master.error) throw master.error;
    evidence.references.push(...((references.data ?? []) as Row[]).map((row) => ({
      code: String(row.normalized_pharmacy_code ?? ""),
      distributorId: Number(row.distributor_id),
      region: typeof row.raw_region === "string" && row.raw_region.trim() ? row.raw_region.trim() : null,
    })));
    evidence.master.push(...((master.data ?? []) as Row[]).map((row) => ({
      brickId: row.brick_id ? String(row.brick_id) : null,
      customerCode: String(row.customer_code ?? ""),
      distributorCode: String(row.distributor_code ?? ""),
    })));
  }
  return {
    recognised: codesRecognisedBy(asked, evidence),
    regions: new Map(asked.flatMap((line) => {
      const region = referenceOf(line, evidence)?.region;
      return region ? [[distributorCodeMatchKey(line.distributorId, line.code), region] as const] : [];
    })),
  };
}
