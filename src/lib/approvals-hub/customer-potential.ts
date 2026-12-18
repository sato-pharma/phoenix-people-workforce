/**
 * The approval windows — reading Phoenix CRM's customer potential for a marketing request or a direct order
 * (owner, 18 Dec 2026). It lives with the approvals hub, not in src/lib/phoenix-crm/server, because it reads the
 * marketing and direct-order tables that Phoenix CRM's own services never touch. The rules and the words
 * are in `approval-potential-rules.ts`; the figures are Potential vs sales' own (`loadPotentialSalesOfCustomers`).
 *
 * WHO READS IT. Each read authorizes through the window's own choke point before anything else is read:
 *   - a marketing request through `getMarketingRequestDecisionSummary` — the approver who holds it now, the same guard
 *     as its approver detail and its decision page; or, for the Super Admin and the CEO (`approvalPotentialOverseer`),
 *     on the request's own Case File at any stage — never on a request either of them raised;
 *   - a direct order through `getDirectOrderRequest` — whoever may open the order — and then never the person who
 *     raised it (`approvalPotentialVisible`, Golden Rule #1).
 */

import { getDirectOrderRequest } from "@/lib/direct-orders/service";
import { readMarketingDirectOrderVenues } from "@/lib/direct-orders/pharmacy-sightings";
import type { AccessContext } from "@/lib/auth/permissions";
import { forbiddenError, notFoundError } from "@/lib/http/api-errors";
import { currentCairoDateOnlyIso } from "@/lib/i18n/format";
import { getMarketingRequestDecisionSummary, resolveMarketingRequestUuid } from "@/lib/marketing-requests/service";
import {
  APPROVAL_POTENTIAL_BADGE,
  APPROVAL_POTENTIAL_INTRO,
  APPROVAL_POTENTIAL_TARGET_RULE,
  approvalPotentialEmptyText,
  approvalPotentialOverseer,
  approvalPotentialVisible,
  approvalPotentialWhy,
  orderApprovalCustomers,
  shopProbe,
  type ApprovalPotentialAbsence,
  type ApprovalPotentialKind,
  type ApprovalPotentialPanel,
  type ApprovalPotentialReason,
  type ApprovalShopProbe,
} from "@/lib/phoenix-crm/approval-potential-rules";
import { DIRECT_ORDER_DISTRIBUTOR, halfName } from "@/lib/phoenix-crm/potential-sales-rules";
import { selectByIds, textOrNull } from "@/lib/phoenix-crm/server/db";
import { loadPotentialSalesOfCustomers } from "@/lib/phoenix-crm/server/potential-sales";
import { getSupabaseAdmin } from "@/lib/supabase/server";

type Row = Record<string, unknown>;

function emptyPanel(kind: ApprovalPotentialKind, absence: ApprovalPotentialAbsence, halfLabel = ""): ApprovalPotentialPanel {
  return {
    kind,
    intro: APPROVAL_POTENTIAL_INTRO[kind],
    halfLabel,
    badge: APPROVAL_POTENTIAL_BADGE[kind],
    customers: [],
    empty: approvalPotentialEmptyText(absence),
    targetRule: APPROVAL_POTENTIAL_TARGET_RULE,
  };
}

/** A marketing customer's Phoenix CRM customer and name. */
async function marketingCustomer(customerId: string | null): Promise<{ crmCustomerId: string | null; name: string | null }> {
  if (!customerId) return { crmCustomerId: null, name: null };
  const { data, error } = await getSupabaseAdmin().from("marketing_customers").select("display_name, phoenix_crm_customer_id").eq("id", customerId).maybeSingle();
  if (error) throw error;
  const row = (data ?? null) as Row | null;
  return { crmCustomerId: textOrNull(row?.phoenix_crm_customer_id), name: textOrNull(row?.display_name) };
}

async function readPanel(
  kind: ApprovalPotentialKind,
  input: { customerIds: Array<string | null>; probe: ApprovalShopProbe; reasonOf: (entry: { asked: boolean; onProbe: boolean }) => ApprovalPotentialReason[]; absence: ApprovalPotentialAbsence; keep: (entry: { asked: boolean; onProbe: boolean }) => boolean },
): Promise<ApprovalPotentialPanel> {
  const read = await loadPotentialSalesOfCustomers({ customerIds: input.customerIds, probe: input.probe, cairoToday: currentCairoDateOnlyIso() });
  const kept = read.customers.filter(input.keep);
  const halfLabel = halfName(read.half);
  if (kept.length === 0) return emptyPanel(kind, input.absence, halfLabel);
  const customers = orderApprovalCustomers(
    kept.map((entry) => {
      const reasons = input.reasonOf(entry);
      return { customer: entry.customer, onRequest: entry.probeShops, reasons, why: approvalPotentialWhy(reasons) };
    }),
  );
  return { ...emptyPanel(kind, input.absence, halfLabel), customers, empty: null };
}

/**
 * Which request, once this viewer is admitted: the approver who holds it now (the decision page's own guard), or the
 * Super Admin or the CEO on any request but one they raised themselves.
 */
async function admittedMarketingRequest(requestId: string, access: AccessContext): Promise<Row> {
  const db = getSupabaseAdmin();
  const requestUuid = approvalPotentialOverseer(access)
    ? await resolveMarketingRequestUuid(db, requestId)
    : (await getMarketingRequestDecisionSummary(requestId, "approve", access)).requestId;
  const { data, error } = await db.from("marketing_requests").select("id, customer_id, requester_hr_id").eq("id", requestUuid).maybeSingle();
  if (error) throw error;
  if (!data) throw notFoundError("This marketing request was not found.");
  if (!approvalPotentialVisible(access.hrId, textOrNull((data as Row).requester_hr_id))) {
    throw forbiddenError("The customer potential is shown to the approvers of this request.");
  }
  return data as Row;
}

/** The marketing request's customer: his potential, every pharmacy he has, and the request's own pharmacies marked. */
export async function loadMarketingApprovalPotential(requestId: string, access: AccessContext): Promise<ApprovalPotentialPanel> {
  const data = await admittedMarketingRequest(requestId, access);
  const requestUuid = String(data.id);
  const customer = await marketingCustomer(textOrNull(data.customer_id));
  if (!customer.crmCustomerId) return emptyPanel("marketing", { kind: "marketing", reason: "not_on_crm_list", customerName: customer.name });

  const targets = await selectByIds<Row>("marketing_request_pharmacies", "id, pharmacy_id", "request_id", [requestUuid]);
  const pharmacyIds = targets.flatMap((row) => textOrNull(row.pharmacy_id) ?? []);
  const [codes, venues] = await Promise.all([
    selectByIds<Row>("marketing_pharmacy_distributor_codes", "id, pharmacy_id, mapped_distributor_code, mapped_customer_code, mapped_brick_id", "pharmacy_id", pharmacyIds, (query) => query.eq("active", true)),
    readMarketingDirectOrderVenues(pharmacyIds),
  ]);
  const probe = shopProbe({
    codes: codes.map((row) => ({ distributorCode: row.mapped_distributor_code, customerCode: row.mapped_customer_code, brickId: row.mapped_brick_id })),
    venueIds: [...venues.values()],
    marketingPharmacyIds: pharmacyIds,
  });
  return readPanel("marketing", {
    customerIds: [customer.crmCustomerId],
    probe,
    // Only the request's own customer: a target pharmacy can be linked to other reps' customers too.
    keep: (entry) => entry.asked,
    reasonOf: () => ["request_customer"],
    absence: { kind: "marketing", reason: "no_potential", customerName: customer.name },
  });
}

/** The order's venue, the venue it was merged into, and every venue merged into that one — one shop. */
async function venueFamily(pharmacyId: string): Promise<Row[]> {
  const db = getSupabaseAdmin();
  const columns = "id, merged_into_pharmacy_id, phoenix_pharmacy_code";
  let survivor = pharmacyId;
  for (let hop = 0; hop < 3; hop += 1) {
    const { data, error } = await db.from("direct_order_pharmacies").select(columns).eq("id", survivor).maybeSingle();
    if (error) throw error;
    const next = textOrNull((data as Row | null)?.merged_into_pharmacy_id);
    if (!next || next === survivor) break;
    survivor = next;
  }
  const seen = new Map<string, Row>();
  let wave = [survivor, pharmacyId];
  for (let hop = 0; hop < 3 && wave.length > 0; hop += 1) {
    const [byId, mergedIn] = await Promise.all([selectByIds<Row>("direct_order_pharmacies", columns, "id", wave), selectByIds<Row>("direct_order_pharmacies", columns, "merged_into_pharmacy_id", wave)]);
    const fresh: string[] = [];
    for (const row of [...byId, ...mergedIn]) {
      const id = String(row.id);
      if (seen.has(id)) continue;
      seen.set(id, row);
      fresh.push(id);
    }
    wave = fresh;
  }
  return [...seen.values()];
}

/** Every customer with a potential on the order's pharmacy, and the doctor of the campaign it came from. */
export async function loadDirectOrderApprovalPotential(requestId: string, access: AccessContext): Promise<ApprovalPotentialPanel> {
  const loaded = await getDirectOrderRequest(access, requestId);
  if (!loaded) throw notFoundError("This direct order request was not found, or you do not have access to it.");
  const { request } = loaded;
  if (!approvalPotentialVisible(access.hrId, request.requesterHrId)) throw forbiddenError("The customer potential is shown to the approvers of this order.");

  const venues = await venueFamily(request.pharmacyId);
  const venueIds = venues.map((row) => String(row.id));
  const [codes, campaign] = await Promise.all([
    selectByIds<Row>("direct_order_pharmacy_distributor_codes", "id, pharmacy_id, distributor_code, customer_code, mapped_brick_id", "pharmacy_id", venueIds),
    request.marketingRequestId
      ? getSupabaseAdmin().from("marketing_requests").select("customer_id").eq("id", request.marketingRequestId).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  if (campaign.error) throw campaign.error;
  const campaignCustomer = await marketingCustomer(textOrNull((campaign.data as Row | null)?.customer_id));
  const probe = shopProbe({
    codes: [
      ...codes.map((row) => ({ distributorCode: row.distributor_code, customerCode: row.customer_code, brickId: row.mapped_brick_id })),
      ...venues.map((row) => ({ distributorCode: DIRECT_ORDER_DISTRIBUTOR, customerCode: row.phoenix_pharmacy_code })),
    ],
    venueIds,
  });
  return readPanel("direct_order", {
    customerIds: [campaignCustomer.crmCustomerId],
    probe,
    keep: (entry) => entry.asked || entry.onProbe,
    reasonOf: (entry) => [...(entry.onProbe ? (["linked_pharmacy"] as const) : []), ...(entry.asked ? (["campaign_customer"] as const) : [])],
    absence: { kind: "direct_order", reason: "no_linked_customer" },
  });
}
