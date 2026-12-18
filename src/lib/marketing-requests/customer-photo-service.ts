import type { SupabaseClient } from "@supabase/supabase-js";

import type { AccessContext } from "@/lib/auth/permissions";
import { notFoundError } from "@/lib/http/api-errors";
import { isUuid } from "@/lib/http/uuid";
import { customerPhotoLabel } from "@/lib/marketing-requests/crm-doctor-proof";
import { loadMarketingEvidencePhoto } from "@/lib/marketing-requests/evidence-photo-storage";
import {
  assertMarketingDraftWorkspaceAccess,
  canSeeMarketingCustomer,
  viewerAreaIdFor,
} from "@/lib/marketing-requests/service";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * THE CUSTOMER'S SIGNBOARD PHOTO, FOR THE PERSON RAISING THE REQUEST.
 *
 * Owner, 15 Dec 2026: "in marketing request must appear the signboard photo of customer". Every
 * approver already sees it (the approval window and the case file); the requester picked a name from a
 * list and never saw which clinic it was. This is the same stored photo, read for the customer he picks
 * and again on the request he sent.
 *
 * Keyed by CUSTOMER, so the customer rule is the boundary and not the screen: the viewer must be able
 * to see this customer (`canSeeMarketingCustomer`, the rule that fills his list), or have raised a
 * request for him himself. A customer he may not see answers exactly as one that does not exist.
 */
export type MarketingCustomerPhoto = {
  capturedAt: string | null;
  /** "Phoenix CRM validation photo" or "Live capture": which of the two stored photos this is. */
  label: string;
  url: string;
};

type CustomerRow = Parameters<typeof canSeeMarketingCustomer>[1];

export async function getMarketingCustomerPhoto(
  access: AccessContext,
  customerId: string,
  options: {
    employeeRows?: Parameters<typeof canSeeMarketingCustomer>[2];
    supabase?: SupabaseClient;
  } = {},
): Promise<MarketingCustomerPhoto | null> {
  assertMarketingDraftWorkspaceAccess(access);
  const id = customerId.trim();
  const notFound = () => notFoundError("Customer was not found.", "marketing_customer_not_found");
  if (!isUuid(id)) throw notFound();

  const supabase = options.supabase ?? getSupabaseAdmin();
  const employeeRows =
    options.employeeRows ?? (await (await import("@/lib/employees/employee-directory")).getEmployeeDirectoryRows());

  const { data, error } = await supabase.from("marketing_customers").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  if (!data) throw notFound();
  const row = data as CustomerRow;

  if (
    !canSeeMarketingCustomer(access, row, employeeRows, viewerAreaIdFor(access, employeeRows)) &&
    !(await raisedARequestFor(supabase, id, access.hrId))
  ) {
    throw notFound();
  }

  const photo = await loadMarketingEvidencePhoto({ entityId: id, entityType: "customer", supabase });
  if (!photo) return null;
  return { capturedAt: photo.capturedAt, label: customerPhotoLabel(row.evidence_photo_name), url: photo.signedUrl };
}

/** True when this person raised a request for the customer, so a customer who later moved area still shows. */
async function raisedARequestFor(supabase: SupabaseClient, customerId: string, hrId: string | null | undefined) {
  if (!hrId) return false;
  const { data, error } = await supabase
    .from("marketing_requests")
    .select("id")
    .eq("customer_id", customerId)
    .eq("requester_hr_id", hrId)
    .limit(1);
  if (error) throw error;
  return (data ?? []).length > 0;
}
