import { afterResponse } from "@/lib/http/after-response";
import { forbiddenError, validationError } from "@/lib/http/api-errors";
import { CUSTOMER_NAME_MAX, cleanText } from "@/lib/phoenix-crm/entry-rules";
import { isUuid } from "@/lib/phoenix-crm/plan-rules";
import { parseDoctorFullName } from "@/lib/phoenix-crm/pm-name-rules";
import { canDecideValidationReviews, type PhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { callPhoenixCrm, throwIfError } from "@/lib/phoenix-crm/server/db";
import { shareAcrossLinesQuietly } from "@/lib/phoenix-crm/server/line-twins";
import { getSupabaseAdmin } from "@/lib/supabase/server";

type Row = Record<string, unknown>;

/**
 * 🔴 THE SUPER ADMIN EDITS A CUSTOMER'S NAME ON PLACE CHECKS, ON ANY ROW (owner, 30 Nov 2026: "make an option in
 * check places to edit the dr names"). Until now a name was corrected there only while a held PM full name was
 * approved (`decideHeldFullName`) or a short-named rejection was brought back. This is the plain correction, on a
 * waiting, decided or validated row and on a customer seated in a building, with no decision attached to it.
 *
 * Exactly the people who decide on Place checks (`canDecideValidationReviews`: the Super Admin, never the SFE
 * Manager, a district manager or a test account) — the same gate as correcting a held name.
 */
export function canEditCustomerNames(viewer: PhoenixCrmViewer): boolean {
  return canDecideValidationReviews(viewer);
}

/**
 * Renames one customer through the list's own `phoenix_crm_rename_customer`, so the list event
 * (`customer_renamed`, with the old and the new name), the same-name guard and the name fold are the ones a rep's own
 * correction gets. A PM doctor's name is held to the rep's own rule (first and last name, middle optional, no title,
 * no place word: `parseDoctorFullName`); an AM account and a pharmacy keep their one free name. The speciality and
 * the phone are sent back as they are, so only the name moves. No board match is asked: he is the one correcting it.
 */
export async function editCustomerName(
  viewer: PhoenixCrmViewer,
  raw: unknown,
): Promise<{ customerId: string; customerName: string; changed: boolean }> {
  if (!canEditCustomerNames(viewer)) throw forbiddenError("Only the Super Admin edits a customer's name.");
  const body = (raw && typeof raw === "object" ? raw : {}) as Row;
  if (!isUuid(body.customerId)) throw validationError("Choose the customer to rename.");
  const customerId = String(body.customerId).toLowerCase();

  const read = await getSupabaseAdmin()
    .from("phoenix_crm_customers")
    .select("id, seat_id, is_test, name, list_type, speciality, status")
    .eq("id", customerId)
    .maybeSingle();
  throwIfError(read.error);
  const customer = read.data as Row | null;
  if (!customer || !customer.seat_id) throw validationError("This customer is no longer on a territory's list. Reload the page.");
  if (customer.status === "dropped") throw validationError("This customer has left the list, so the name cannot be changed here.");

  const name = customerNameOf(String(customer.list_type ?? ""), body);
  const current = String(customer.name ?? "");
  if (sameName(name, current)) return { customerId, customerName: current, changed: false };

  const result = await callPhoenixCrm<Row>("phoenix_crm_rename_customer", {
    p: {
      seat_id: String(customer.seat_id),
      actor_hr_id: viewer.hrId,
      is_test: customer.is_test === true,
      customer_id: customerId,
      name,
      speciality: typeof customer.speciality === "string" ? customer.speciality : null,
      allow_same_name: body.allowSameName === true,
    },
  });
  // The name is what makes a twin, so a corrected one is looked at again (line-twins.ts).
  await afterResponse("phoenix-crm: share a renamed customer across the lines", () => shareAcrossLinesQuietly(customerId));
  return { customerId, customerName: String(result.customer_name ?? name), changed: true };
}

/** The name to save: a PM doctor's three boxes (or one typed name split the same way), else one free name. */
export function customerNameOf(listType: string, body: Row): string {
  if (listType.toUpperCase() === "PM") {
    const parsed = parseDoctorFullName(body.nameParts, body.name);
    if (!parsed.ok) throw validationError(parsed.error);
    return cleanText(parsed.value, CUSTOMER_NAME_MAX) ?? parsed.value;
  }
  const typed = cleanText(body.name, CUSTOMER_NAME_MAX);
  if (!typed || typed.length < 3) throw validationError("Write the customer's full name.");
  return typed;
}

function sameName(left: string, right: string): boolean {
  return left.replace(/\s+/g, " ").trim() === right.replace(/\s+/g, " ").trim();
}
