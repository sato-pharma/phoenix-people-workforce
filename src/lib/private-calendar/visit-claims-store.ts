/**
 * Private calendar — the rows of `private_calendar_visit_claims`: one per visit a person says he made on a calendar
 * day and did not log on Phoenix CRM. Reads and plain writes only, so the calendar's own request service can save
 * and guard them without reaching the Phoenix CRM readers (`visit-claims.ts` holds those and the decisions).
 *
 * Service role only — the table has row security on, no policy and no browser grant.
 */

import { fetchAllRows } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import type { UnloggedOfflineCode, UnloggedWhyCode, VisitClaim, VisitClaimStatus } from "./unlogged-visit-rules.ts";

const TABLE = "private_calendar_visit_claims";

export const VISIT_CLAIM_COLUMNS =
  "id,dispute_id,customer_key,customer_name,customer_speciality,on_plan,why_code,offline_code,comment,status,decision_note,decided_by_hr_id,decided_at,entry_note,created_at";

type ClaimRow = {
  id: string;
  dispute_id: string;
  customer_key: string;
  customer_name: string;
  customer_speciality: string | null;
  on_plan: boolean;
  why_code: UnloggedWhyCode;
  offline_code: UnloggedOfflineCode | null;
  comment: string;
  status: VisitClaimStatus;
  decision_note: string | null;
  decided_by_hr_id: string | null;
  decided_at: string | null;
  entry_note: string | null;
  created_at: string;
};

export function mapVisitClaimRow(row: ClaimRow): VisitClaim {
  return {
    comment: row.comment ?? "",
    createdAt: row.created_at,
    customerKey: row.customer_key,
    customerName: row.customer_name,
    customerSpeciality: row.customer_speciality,
    decidedAt: row.decided_at,
    decidedByHrId: row.decided_by_hr_id,
    decisionNote: row.decision_note,
    disputeId: row.dispute_id,
    entryNote: row.entry_note,
    id: row.id,
    offlineCode: row.offline_code,
    onPlan: Boolean(row.on_plan),
    status: row.status,
    whyCode: row.why_code,
  };
}

/** A claim checked against his list and ready to save: his answers plus the customer as the list read. */
export type PreparedVisitClaim = {
  customerKey: string;
  customerName: string;
  customerSpeciality: string | null;
  onPlan: boolean;
  whyCode: UnloggedWhyCode;
  offlineCode: UnloggedOfflineCode | null;
  comment: string;
};

/** Saves one request's claims in one insert. Throws on failure — the caller removes the request. */
export async function insertVisitClaims(disputeId: string, claims: readonly PreparedVisitClaim[]): Promise<VisitClaim[]> {
  if (claims.length === 0) return [];
  const { data, error } = await getSupabaseAdmin()
    .from(TABLE)
    .insert(
      claims.map((claim) => ({
        comment: claim.comment,
        customer_key: claim.customerKey,
        customer_name: claim.customerName,
        customer_speciality: claim.customerSpeciality,
        dispute_id: disputeId,
        offline_code: claim.offlineCode,
        on_plan: claim.onPlan,
        status: "pending",
        why_code: claim.whyCode,
      })),
    )
    .select(VISIT_CLAIM_COLUMNS);
  if (error) throw error;
  return ((data ?? []) as ClaimRow[]).map(mapVisitClaimRow);
}

/** Every claim of these requests, by request, in the order he picked them. Paged, so no row ceiling cuts it. */
export async function loadVisitClaimsByDispute(disputeIds: readonly string[]): Promise<Map<string, VisitClaim[]>> {
  const out = new Map<string, VisitClaim[]>();
  const ids = [...new Set(disputeIds.filter(Boolean))];
  for (let start = 0; start < ids.length; start += 100) {
    const chunk = ids.slice(start, start + 100);
    const rows = await fetchAllRows<ClaimRow>(
      () => getSupabaseAdmin().from(TABLE).select(VISIT_CLAIM_COLUMNS).in("dispute_id", chunk).order("created_at", { ascending: true }),
      "id",
    );
    for (const row of rows) {
      const claim = mapVisitClaimRow(row);
      const list = out.get(claim.disputeId) ?? [];
      list.push(claim);
      out.set(claim.disputeId, list);
    }
  }
  return out;
}

/** The requests among these that still have a visit waiting for the Super Admin. */
export async function disputeIdsWithPendingClaims(disputeIds: readonly string[]): Promise<Set<string>> {
  const out = new Set<string>();
  const ids = [...new Set(disputeIds.filter(Boolean))];
  for (let start = 0; start < ids.length; start += 100) {
    const chunk = ids.slice(start, start + 100);
    const rows = await fetchAllRows<{ dispute_id: string; id: string }>(
      () => getSupabaseAdmin().from(TABLE).select("id,dispute_id").in("dispute_id", chunk).eq("status", "pending"),
      "id",
    );
    for (const row of rows) out.add(row.dispute_id);
  }
  return out;
}

/**
 * A request rejected as a whole (after a reopen) took its approved visits back off the record; their claims say
 * so. Only `approved` rows move, so a claim decided another way meanwhile is left as it is.
 */
export async function markApprovedClaimsTakenBack(disputeId: string, actorHrId: string): Promise<number> {
  const now = new Date().toISOString();
  const { data, error } = await getSupabaseAdmin()
    .from(TABLE)
    .update({
      decided_at: now,
      decided_by_hr_id: actorHrId,
      decision_note: "The whole day was rejected, so this visit was taken off the record.",
      entry_note: "Taken back",
      status: "rejected",
      updated_at: now,
    })
    .eq("dispute_id", disputeId)
    .eq("status", "approved")
    .select("id");
  if (error) throw error;
  return (data ?? []).length;
}

/**
 * A reopened request puts its NOT-approved visits back in front of the Super Admin: they wait again, and the day
 * closes itself again when the last is decided. An approved visit stays approved and on the record.
 */
export async function reopenRejectedClaims(disputeId: string): Promise<number> {
  const now = new Date().toISOString();
  const { data, error } = await getSupabaseAdmin()
    .from(TABLE)
    .update({ decided_at: null, decided_by_hr_id: null, decision_note: null, entry_note: null, status: "pending", updated_at: now })
    .eq("dispute_id", disputeId)
    .eq("status", "rejected")
    .select("id");
  if (error) throw error;
  return (data ?? []).length;
}
