import { afterResponse } from "@/lib/http/after-response";
import { forbiddenError, validationError } from "@/lib/http/api-errors";
import { doctorListType } from "@/lib/phoenix-crm/pharmacy-call-rules";
import { isUuid } from "@/lib/phoenix-crm/plan-rules";
import { isListedCustomerType, normalizeCustomerType } from "@/lib/phoenix-crm/speciality-list";
import { canDecideValidationReviews, type PhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { callPhoenixCrm } from "@/lib/phoenix-crm/server/db";
import { shareAcrossLinesQuietly } from "@/lib/phoenix-crm/server/line-twins";

type Row = Record<string, unknown>;

/**
 * 🔴 THE SUPER ADMIN MOVES A CUSTOMER BETWEEN THE AM AND PM LISTS (owner, 5 Dec 2026: "make this account … pm
 * polyclinic instead of am, make an option for the admin to change from am to pm or vice versa").
 *
 * Until then nothing in the app changed a customer's list after he was created; a mis-filed account was moved by
 * hand in SQL, four tables at a time. This is that move as one call: `phoenix_crm_change_list_type` (migration
 * 20261205114451) moves the list entry, every plan item, every visit and every list request together under the
 * seat's lock, and writes one `list_type_changed` event. The customer's TYPE may change in the same save (an AM
 * hospital becomes a PM polyclinic).
 *
 * Exactly the people who decide on Place checks (`canDecideValidationReviews`: the Super Admin, never the SFE
 * Manager, a district manager or a test account) — the same gate as Edit name beside it. A pharmacy is never moved:
 * it has its own list, and the AM · PM · Pharmacies golden rule counts it apart.
 */
export function canChangeCustomerListType(viewer: PhoenixCrmViewer): boolean {
  return canDecideValidationReviews(viewer);
}

export type ListTypeTarget = "AM" | "PM";

export type ListTypeChange = {
  customerId: string;
  customerName: string;
  listType: ListTypeTarget;
  customerType: string | null;
  changed: boolean;
  planItems: number;
  visits: number;
  requests: number;
  /** Plan days from today on that now hold more of this list than its daily cap — said, never refused. */
  overCapDays: Array<{ planDate: string; count: number }>;
};

/** The request, checked: the customer, the list he moves to, and a type that list offers (or none). */
export function parseListTypeChange(raw: unknown): { customerId: string; listType: ListTypeTarget; customerType: string | null; sendsType: boolean } {
  const body = (raw && typeof raw === "object" ? raw : {}) as Row;
  if (!isUuid(body.customerId)) throw validationError("Choose the customer to move.");
  const listType = typeof body.listType === "string" ? body.listType.trim().toUpperCase() : "";
  if (listType !== "AM" && listType !== "PM") throw validationError("Choose AM or PM.");
  const sendsType = Object.prototype.hasOwnProperty.call(body, "customerType");
  const customerType = sendsType ? normalizeCustomerType(body.customerType) : null;
  if (customerType && !isListedCustomerType(customerType, listType)) {
    throw validationError(`A ${listType} customer cannot be a ${customerType}. Pick a type from the list.`);
  }
  return { customerId: String(body.customerId).toLowerCase(), listType, customerType, sendsType };
}

export async function changeCustomerListType(viewer: PhoenixCrmViewer, raw: unknown): Promise<ListTypeChange> {
  if (!canChangeCustomerListType(viewer)) throw forbiddenError("Only the Super Admin moves a customer between AM and PM.");
  const request = parseListTypeChange(raw);
  const result = await callPhoenixCrm<Row>("phoenix_crm_change_list_type", {
    p: {
      customer_id: request.customerId,
      list_type: request.listType,
      ...(request.sendsType ? { customer_type: request.customerType } : {}),
      actor_hr_id: viewer.hrId,
      reason: "Moved by the Super Admin from Place checks",
    },
  });
  // Twins are on one list, so on the new one he may have some (line-twins.ts).
  await afterResponse("phoenix-crm: share a customer moved between AM and PM across the lines", () => shareAcrossLinesQuietly(request.customerId));
  const over = Array.isArray(result.over_cap_days) ? (result.over_cap_days as Row[]) : [];
  return {
    customerId: String(result.customer_id ?? request.customerId),
    customerName: String(result.customer_name ?? ""),
    listType: doctorListType(result.list_type) ?? request.listType,
    customerType: typeof result.customer_type === "string" ? result.customer_type : null,
    changed: result.changed === true,
    planItems: Number(result.plan_items ?? 0),
    visits: Number(result.visits ?? 0),
    requests: Number(result.requests ?? 0),
    overCapDays: over.map((day) => ({ planDate: String(day.plan_date ?? ""), count: Number(day.count ?? 0) })),
  };
}
