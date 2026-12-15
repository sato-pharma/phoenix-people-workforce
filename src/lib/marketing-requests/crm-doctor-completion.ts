/**
 * A waiting customer completes by himself once his doctor is validated in Phoenix CRM and his pharmacy is
 * complete (owner, 2026-12-15: "since they have a validation photo approved in phoenix crm … he is already
 * validated and the photo appears for the approvers", and his pick "Finish both + automatic … No Save needed").
 *
 * The rep's own Save already does all of it (`crm-doctor-proof.ts`); this only presses it for the customers
 * who need nothing more. It runs the SAME save, as the customer's own owner, so his reach, the photo copy,
 * the governorate hold and every refusal are the form's. Nothing here writes to Phoenix CRM or e-mails anyone.
 *
 * 🔴 With nobody looking, it is stricter than the form: it never sends a link a person holds, removed or
 * rejected, never a pharmacy without its own proof, never completes when a pharmacy stands past the 4 km
 * limit, and never completes a second copy of a doctor the same owner already holds.
 */

import { writeAuditLog } from "@/lib/admin/audit";
import { createAccessContext, parseRoleStrict, type AccessContext } from "@/lib/auth/permissions";
import { evaluateEmployeeLifecycleGate } from "@/lib/auth/session-lifecycle";
import { currentCairoDateOnlyIso } from "@/lib/i18n/format";
import { chooseCrmDoctorProof } from "@/lib/marketing-requests/crm-doctor-proof";
import { loadCrmDoctorProofs } from "@/lib/marketing-requests/crm-doctor-proof-service";
import { createMarketingValidationRecord } from "@/lib/marketing-requests/service";
import { MARKETING_MANUAL_HOLD_MARKER, type MarketingValidationInput } from "@/lib/marketing-requests/types";
import { chunk, dedupeIds, textOrNull } from "@/lib/phoenix-crm/server/db";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { checkCustomerPharmacyDistance } from "@/lib/venues/customer-pharmacy-distance";

type Row = Record<string, unknown>;

export type CompletionPharmacy = { id: string; latitude: number | null; longitude: number | null };
export type CompletionCandidate = {
  crmCustomerId: string;
  customerCode: string | null;
  customerId: string;
  customerType: string | null;
  displayName: string;
  ownerHrId: string;
  pharmacies: CompletionPharmacy[];
};
export type CompletionOutcome = CompletionCandidate & { reason: string | null; result: "completed" | "refused" | "waiting" };

const CUSTOMER_COLUMNS =
  "id, customer_code, display_name, customer_type, owner_hr_id, evidence_status, validation_status, validated_by_hr_id, phoenix_crm_customer_id, created_at";

const finite = (value: unknown): number | null =>
  value === null || value === undefined || value === "" || !Number.isFinite(Number(value)) ? null : Number(value);

/**
 * Who is ready, oldest first. `customers` are every live customer linked to the doctors involved, so a
 * doctor the same owner already holds complete, or waits for twice, is completed once and never copied.
 */
export function planCrmCompletions(input: {
  customers: ReadonlyArray<Row>;
  links: ReadonlyArray<Row>;
  pharmacies: ReadonlyArray<Row>;
}): CompletionCandidate[] {
  const shops = new Map(input.pharmacies.map((row) => [String(row.id), row]));
  const holder = (row: Row) => `${textOrNull(row.owner_hr_id)}::${textOrNull(row.phoenix_crm_customer_id)}`;
  const taken = new Set(input.customers.filter((row) => row.evidence_status === "complete" || row.validation_status !== "pending").map(holder));
  const out: CompletionCandidate[] = [];
  for (const row of [...input.customers].sort((left, right) => String(left.created_at).localeCompare(String(right.created_at)))) {
    const crmCustomerId = textOrNull(row.phoenix_crm_customer_id);
    const ownerHrId = textOrNull(row.owner_hr_id);
    const displayName = textOrNull(row.display_name);
    if (!crmCustomerId || !ownerHrId || !displayName || taken.has(holder(row))) continue;
    if (row.evidence_status === "complete" || row.validation_status !== "pending" || textOrNull(row.validated_by_hr_id)) continue;
    const pharmacies = new Map<string, CompletionPharmacy>();
    for (const link of input.links) {
      if (link.customer_id !== row.id || link.active === false || link.validation_status !== "pending") continue;
      if (!link.distributor_code_id || String(link.validation_notes ?? "").includes(MARKETING_MANUAL_HOLD_MARKER)) continue;
      const shop = shops.get(String(link.pharmacy_id));
      if (!shop || shop.active === false || shop.evidence_status !== "complete") continue;
      pharmacies.set(String(shop.id), { id: String(shop.id), latitude: finite(shop.captured_latitude), longitude: finite(shop.captured_longitude) });
    }
    if (pharmacies.size === 0) continue;
    taken.add(holder(row));
    out.push({
      crmCustomerId,
      customerCode: textOrNull(row.customer_code),
      customerId: String(row.id),
      customerType: textOrNull(row.customer_type),
      displayName,
      ownerHrId,
      pharmacies: [...pharmacies.values()],
    });
  }
  return out;
}

/** The waiting customers with a Phoenix CRM doctor and a complete pharmacy. Throws on a failed read. */
export async function loadCrmCompletionCandidates(): Promise<CompletionCandidate[]> {
  const supabase = getSupabaseAdmin();
  const live = () => supabase.from("marketing_customers").select(CUSTOMER_COLUMNS).eq("active", true).is("merged_into_customer_id", null);
  const waiting = await live()
    .eq("validation_status", "pending")
    .neq("evidence_status", "complete")
    .is("validated_by_hr_id", null)
    .not("phoenix_crm_customer_id", "is", null)
    .order("created_at", { ascending: true })
    .limit(500);
  if (waiting.error) throw waiting.error;
  const doctorIds = dedupeIds(((waiting.data ?? []) as Row[]).map((row) => String(row.phoenix_crm_customer_id)));
  const customers: Row[] = [];
  for (const part of chunk(doctorIds, 100)) {
    const read = await live().in("phoenix_crm_customer_id", part);
    if (read.error) throw read.error;
    customers.push(...((read.data ?? []) as Row[]));
  }
  const links: Row[] = [];
  for (const part of chunk(((waiting.data ?? []) as Row[]).map((row) => String(row.id)), 100)) {
    const read = await supabase
      .from("marketing_customer_pharmacies")
      .select("customer_id, pharmacy_id, distributor_code_id, active, validation_status, validation_notes")
      .in("customer_id", part);
    if (read.error) throw read.error;
    links.push(...((read.data ?? []) as Row[]));
  }
  const pharmacies: Row[] = [];
  for (const part of chunk(dedupeIds(links.map((link) => String(link.pharmacy_id))), 100)) {
    const read = await supabase
      .from("marketing_pharmacies")
      .select("id, active, evidence_status, captured_latitude, captured_longitude")
      .in("id", part);
    if (read.error) throw read.error;
    pharmacies.push(...((read.data ?? []) as Row[]));
  }
  return planCrmCompletions({ customers, links, pharmacies });
}

/** The owner's own access, from the rows a real session is checked against; null when he cannot sign in. */
async function ownerAccess(hrId: string): Promise<AccessContext | null> {
  const supabase = getSupabaseAdmin();
  const account = await supabase.from("app_auth_users").select("login_id, role").eq("hr_id", hrId).eq("is_active", true).neq("is_test_persona", true);
  if (account.error) throw account.error;
  const rows = (account.data ?? []) as Row[];
  if (rows.length !== 1) return null;
  const employee = await supabase.from("employees").select("employment_status, last_working_date").eq("hr_id", hrId).maybeSingle();
  if (employee.error) throw employee.error;
  if (!employee.data) return null;
  const data = employee.data as Row;
  const gate = evaluateEmployeeLifecycleGate({
    employmentStatus: textOrNull(data.employment_status),
    lastWorkingDate: textOrNull(data.last_working_date),
    lookupFailed: false,
    todayCairo: currentCairoDateOnlyIso(),
  });
  if (!gate.allowed) return null;
  return createAccessContext({ hrId, loginId: String(rows[0].login_id), role: parseRoleStrict(textOrNull(rows[0].role)), source: "system" });
}

async function completeOne(candidate: CompletionCandidate): Promise<CompletionOutcome> {
  const answer = (result: CompletionOutcome["result"], reason: string | null): CompletionOutcome => ({ ...candidate, reason, result });
  const access = await ownerAccess(candidate.ownerHrId);
  if (!access) return answer("waiting", "its owner has no active Phoenix account");
  const proofs = (await loadCrmDoctorProofs(access, [candidate.crmCustomerId])).get(candidate.crmCustomerId) ?? [];
  const proof = chooseCrmDoctorProof(proofs, candidate.pharmacies);
  if (!proof) return answer("waiting", "the doctor has no Phoenix CRM validation with a location and a photo in the owner's reach");
  const clinic = { latitude: proof.lat, longitude: proof.lng };
  if (candidate.pharmacies.some((pharmacy) => checkCustomerPharmacyDistance(clinic, pharmacy).refused)) {
    return answer("waiting", "a pharmacy is more than 4 km from the clinic");
  }
  const rows = await createMarketingValidationRecord({
    customers: [{
      customerType: candidate.customerType,
      displayName: candidate.displayName,
      existingCustomerId: candidate.customerId,
      pharmacies: candidate.pharmacies.map((pharmacy) => ({ existingPharmacyId: pharmacy.id })),
    }],
  } as unknown as MarketingValidationInput, access);
  if (rows[0]?.customer.evidenceStatus !== "complete") return answer("refused", "the save did not complete the customer");
  // The rows name the owner, who pressed nothing: the audit is where it says Phoenix did it.
  await writeAuditLog({
    actorLoginId: null,
    entityId: candidate.customerId,
    entityType: "marketing_customer",
    newValues: {
      customerCode: candidate.customerCode,
      ownerHrId: candidate.ownerHrId,
      pharmacyIds: candidate.pharmacies.map((pharmacy) => pharmacy.id),
      phoenixCrmPlaceId: proof.placeId,
      source: "marketing_validation_completed_from_phoenix_crm",
    },
    summary: `Customer ${candidate.displayName} completed automatically from the doctor's Phoenix CRM validation`,
  });
  return answer("completed", null);
}

/**
 * Completes every ready customer, or only the named ones, one at a time. A refusal is that customer's
 * alone and is tried again next hour; only a failed read of the list itself throws.
 */
export async function completeCustomersFromCrmProof(options: { customerCodes?: ReadonlyArray<string>; timeBudgetMs?: number } = {}): Promise<CompletionOutcome[]> {
  const named = options.customerCodes ? new Set(options.customerCodes) : null;
  const candidates = (await loadCrmCompletionCandidates()).filter((row) => !named || (row.customerCode !== null && named.has(row.customerCode)));
  const stopAt = Date.now() + (options.timeBudgetMs ?? Number.POSITIVE_INFINITY);
  const outcomes: CompletionOutcome[] = [];
  for (const candidate of candidates) {
    if (Date.now() >= stopAt) break;
    try {
      outcomes.push(await completeOne(candidate));
    } catch (error) {
      const reason = error instanceof Error ? error.message : String((error as { message?: unknown } | null)?.message ?? error);
      outcomes.push({ ...candidate, reason, result: "refused" });
    }
  }
  return outcomes;
}
