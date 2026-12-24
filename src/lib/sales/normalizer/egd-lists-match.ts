import { writeAuditLog } from "@/lib/admin/audit";
import { logWarning } from "@/lib/observability/log";
import { writeMappingAuditBatch, type MappingAuditEntry } from "@/lib/sales/mapping-audit";
import { foldCustomerNameText } from "@/lib/sales/normalizer/customer-normalize";
import { normalizeAliasKey, normalizeCodeKey } from "@/lib/sales/normalizer/resolvers";
import { isPharmacyName } from "@/lib/sales/normalizer/same-pharmacy-brick";
import { getSupabaseAdmin } from "@/lib/supabase/server";

// One EGD pharmacy, one brick, in both places EGD's files read it from (owner, 2026-12-24: "Keep them
// matched"). EGD Branch finds a pharmacy by its NAME, in source_of_sales_territory_aliases; EGD's own
// files find it by its CODE, in source_of_sales_customer_map (EG and EG-HOS). When a PERSON saves the
// brick in one, this sets the other. A machine's save (auto-map, learning, an upload correcting itself)
// never comes here.
//
// The two are joined by the whole name, صيدلية included, and only when EGD's own list has that name
// under ONE code. Never by the code EGD Branch prints: 60101 and 60260 are other customers in EGD's own
// list. Measured that day: 31 of EGD Branch's 47 pharmacies are in EGD's list, each exactly once.
//
// It changes where the NEXT file lands. Sales rows already stored are not touched.

export const EGD_OWN_LISTS = ["EG", "EG-HOS"];

/** What a person just saved: a customer of EGD's own list, or a name as EGD Branch writes it. */
export type EgdSave =
  | { list: "own"; distributorCode: string; customerCode: string; brickId: string }
  | { list: "branch"; name: string; brickId: string };
export type EgdOwnRow = {
  area_code: string | null; brick_id: string | null; confidence: number | null; customer_code: string; customer_name: string | null;
  distributor_code: string; id: number; mapped_by: string | null; region_code: string | null; source: string | null;
};
export type EgdBranchRow = { alias: string; normalized_alias: string; target_code: string };
export type EgdMatchPlan = {
  own: { row: EgdOwnRow; brickId: string }[];
  branch: { row: EgdBranchRow; brickId: string }[];
  /** A name EGD's own list has under two codes: nobody can say which one was meant. */
  twoPharmacies: string[];
};
export type EgdMatch = { own: string[]; branch: string[]; twoPharmacies: string[]; failed: boolean };

const isOwnList = (distributorCode: string) => EGD_OWN_LISTS.includes(normalizeCodeKey(distributorCode));
const listKey = (distributorCode: string, customerCode: string) => `${normalizeCodeKey(distributorCode)} ${customerCode.trim()}`;
const differs = (current: string | null, brickId: string) => normalizeCodeKey(current) !== normalizeCodeKey(brickId);

/** The saves that can concern the other list. Everyone else's cost no read at all. */
export function egdSavesToMatch(saves: readonly EgdSave[]): EgdSave[] {
  return saves.filter((save) => save.brickId && (save.list === "own" ? isOwnList(save.distributorCode) : isPharmacyName(save.name)));
}

export function planEgdMatch(saves: readonly EgdSave[], ownRows: readonly EgdOwnRow[], branchRows: readonly EgdBranchRow[]): EgdMatchPlan {
  const ownByName = new Map<string, EgdOwnRow[]>();
  const ownByCode = new Map<string, EgdOwnRow>();
  for (const row of ownRows) {
    if (!isOwnList(row.distributor_code)) continue;
    ownByCode.set(listKey(row.distributor_code, row.customer_code), row);
    if (!isPharmacyName(row.customer_name ?? "")) continue;
    const name = foldCustomerNameText(row.customer_name);
    ownByName.set(name, [...(ownByName.get(name) ?? []), row]);
  }
  const branchByName = new Map<string, EgdBranchRow[]>();
  for (const row of branchRows) {
    if (!isPharmacyName(row.alias)) continue;
    const name = foldCustomerNameText(row.alias);
    branchByName.set(name, [...(branchByName.get(name) ?? []), row]);
  }

  // The last save of a pharmacy is the one that stands, as it is in the list itself.
  const wanted = new Map<string, { brickId: string; list: EgdSave["list"]; name: string }>();
  for (const save of egdSavesToMatch(saves)) {
    const written = save.list === "branch" ? save.name : ownByCode.get(listKey(save.distributorCode, save.customerCode))?.customer_name ?? "";
    if (isPharmacyName(written)) wanted.set(foldCustomerNameText(written), { brickId: normalizeCodeKey(save.brickId), list: save.list, name: written.trim() });
  }

  const plan: EgdMatchPlan = { branch: [], own: [], twoPharmacies: [] };
  for (const [name, { brickId, list, name: written }] of wanted) {
    const own = ownByName.get(name) ?? [];
    const branch = branchByName.get(name) ?? [];
    // Only a pharmacy EGD Branch also names is shared. Every other customer of EGD's is its own business.
    if (own.length === 0 || (list === "own" && branch.length === 0)) continue;
    // Text, never a number. EG and EG-HOS under one code are one pharmacy; two codes are two.
    if (new Set(own.map((row) => row.customer_code.trim())).size > 1) {
      plan.twoPharmacies.push(written);
      continue;
    }
    for (const row of own) if (differs(row.brick_id, brickId)) plan.own.push({ brickId, row });
    for (const row of branch) if (differs(row.target_code, brickId)) plan.branch.push({ brickId, row });
  }
  return plan;
}

type Brick = { active: boolean | null; area_code: string; brick_id: string; region_code: string; superseded_by_brick_id: string | null };

function must<T>(result: { data: T; error: { message?: string } | null }, what: string): T {
  if (result.error) throw new Error(`${what}: ${result.error.message ?? "failed"}`);
  return result.data;
}

/**
 * Runs after a person's save has landed, so it never throws: a failure here must not read as if his own
 * save were lost. It is said beside the save instead (egdMatchNote).
 */
export async function matchEgdLists(saves: readonly EgdSave[], options: { actorLoginId: string }): Promise<EgdMatch> {
  const match: EgdMatch = { branch: [], failed: false, own: [], twoPharmacies: [] };
  const relevant = egdSavesToMatch(saves);
  if (relevant.length === 0) return match;

  const history: MappingAuditEntry[] = [];
  try {
    const supabase = getSupabaseAdmin();
    // Only names that carry the word pharmacy, about a hundred rows; the exact test is in the plan.
    const [ownResult, branchResult] = await Promise.all([
      supabase
        .from("source_of_sales_customer_map")
        .select("id,distributor_code,customer_code,customer_name,brick_id,area_code,region_code,confidence,mapped_by,source")
        .eq("active", true).in("distributor_code", EGD_OWN_LISTS).or("customer_name.ilike.%صيدلي%,customer_name.ilike.%pharmac%"),
      supabase
        .from("source_of_sales_territory_aliases")
        .select("alias,normalized_alias,target_code")
        .eq("active", true).eq("target_type", "brick").or("alias.ilike.%صيدلي%,alias.ilike.%pharmac%"),
    ]);
    const plan = planEgdMatch(relevant, must(ownResult, "EGD's own list") as unknown as EgdOwnRow[], must(branchResult, "EGD Branch's names") as unknown as EgdBranchRow[]);
    match.twoPharmacies = plan.twoPharmacies;

    const brickIds = [...new Set([...plan.own, ...plan.branch].map((change) => change.brickId))];
    if (brickIds.length > 0) {
      const bricks = must(
        await supabase.from("source_of_sales_bricks").select("brick_id,area_code,region_code,active,superseded_by_brick_id").in("brick_id", brickIds),
        "the bricks",
      ) as unknown as Brick[];
      // A brick kept only as history after a move credits the area it left, so it is never copied across.
      const live = new Map(bricks.filter((brick) => brick.active !== false && !brick.superseded_by_brick_id).map((brick) => [normalizeCodeKey(brick.brick_id), brick]));
      const stamp = new Date().toISOString();
      const source = `matched-egd-branch-${stamp.slice(0, 10)}`;

      for (const { brickId, row } of plan.own) {
        const brick = live.get(brickId);
        if (!brick) { match.failed = true; continue; }
        // Confidence 100, or the district EGD's file prints would move the pharmacy away again.
        const after = { area_code: brick.area_code, brick_id: brick.brick_id, confidence: 100, mapped_by: options.actorLoginId, region_code: brick.region_code, source };
        must(await supabase.from("source_of_sales_customer_map").update({ ...after, updated_at: stamp }).eq("id", row.id), "EGD's own list");
        match.own.push(String(row.customer_name ?? row.customer_code).trim());
        history.push({
          action: "edit", actor: options.actorLoginId, after,
          before: { area_code: row.area_code, brick_id: row.brick_id, confidence: row.confidence, mapped_by: row.mapped_by, region_code: row.region_code, source: row.source },
          distributorCode: row.distributor_code, entityKey: row.customer_code, entityType: "customer_map",
        });
      }

      for (const { brickId, row } of plan.branch) {
        const brick = live.get(brickId);
        if (!brick) { match.failed = true; continue; }
        // One active brick per name is a unique index, so the old one is switched off first
        // (upsertTerritoryAlias in mapping.ts has the whole account).
        const key = row.normalized_alias || normalizeAliasKey(row.alias);
        must(await supabase.from("source_of_sales_territory_aliases").update({ active: false }).eq("normalized_alias", key).eq("target_type", "brick").eq("active", true).neq("target_code", brick.brick_id), "EGD Branch's names");
        must(await supabase.from("source_of_sales_territory_aliases").upsert(
          { active: true, alias: row.alias, normalized_alias: key, source_file: "egd-lists-match", target_code: brick.brick_id, target_type: "brick" },
          { onConflict: "normalized_alias,target_type,target_code" },
        ), "EGD Branch's names");
        match.branch.push(row.alias.trim());
        history.push({
          action: "edit", actor: options.actorLoginId, after: { alias: row.alias, source: "egd-lists-match", target_code: brick.brick_id },
          before: { alias: row.alias, target_code: row.target_code }, entityKey: key, entityType: "territory_alias",
        });
      }
    }
  } catch (error) {
    match.failed = true;
    logWarning("A saved EGD pharmacy could not be matched in EGD's other list.", { error });
  }

  if (history.length > 0) {
    await writeMappingAuditBatch(history);
    await writeAuditLog({
      actorLoginId: options.actorLoginId,
      entityId: "source_of_sales_customer_map",
      entityType: "sales_import_batch",
      newValues: { egd_branch: match.branch, egd_own: match.own, source: "egd_lists_match" },
      summary: `EGD lists matched after a saved brick: ${match.own.length} in EGD's own list, ${match.branch.length} in EGD Branch.`,
    });
  }
  return match;
}

const NAMES_SAID = 5;
const said = (names: readonly string[]) => {
  const distinct = [...new Set(names)];
  return distinct.length > NAMES_SAID ? `${distinct.length} pharmacies` : distinct.join(", ");
};

/** What the screen adds to "saved", or nothing when the other list needed no change. */
export function egdMatchNote(match: EgdMatch): string {
  return [
    match.own.length > 0 ? `EGD's own list now has the same brick for ${said(match.own)}.` : "",
    match.branch.length > 0 ? `EGD Branch now has the same brick for ${said(match.branch)}.` : "",
    match.twoPharmacies.length > 0 ? `EGD's own list has more than one pharmacy named ${said(match.twoPharmacies)}, so it was left as it was.` : "",
    match.failed ? "EGD's other list could not be matched, so save the brick there too." : "",
  ].filter(Boolean).join(" ");
}
