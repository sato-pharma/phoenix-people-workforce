/**
 * A MARKETING REQUEST OR A DIRECT ORDER ON HOLD WITH THE ADMINISTRATOR (owner, 26 Dec 2026).
 *
 * A rep used a fake-location app on its customer, so nobody decides it until the administrator releases it or cancels it.
 * The database holds it (20261226054939_fake_location_request_holds.sql) and refuses every decision while it is held.
 * This file is how the rest of the app asks, tells and shows.
 *
 * 🔴 THE REQUEST ITSELF NEVER MOVES. It stays `pending_approval` with its steps as they are, so a release is only the hold
 * closing. That is also why every list and count that asks an approver to act must leave the held ones out
 * ({@link requestsOnHold}): to them the request still looks like his turn.
 *
 * 🔴 WHY IS THE SUPER ADMIN'S ALONE ({@link loadRequestHold}, {@link listRequestHolds}). Rule: fake-location-holds.md.
 */

import { raiseApproval } from "@/lib/approvals/raise-approval";
import {
  heldNotice,
  howLinked,
  ON_HOLD_SENTENCE,
  whatIsOnRecord,
  type HeldRequest,
  type HoldKind,
  type HoldReason,
  type RequestHold,
} from "@/lib/approvals/fake-location-hold-words";
import type { AccessContext } from "@/lib/auth/permissions";
import { namesByHrId } from "@/lib/employees/names-by-hr-id";
import { cairoDateTime12h, utcDate } from "@/lib/format/cairo-datetime";
import { conflictError, forbiddenError } from "@/lib/http/api-errors";
import { resolveHrIdsForRole } from "@/lib/notifications/role-recipients";
import { logError } from "@/lib/observability/log";
import { getSupabaseAdmin } from "@/lib/supabase/server";

type Row = Record<string, unknown>;

const COLUMN: Record<HoldKind, "marketing_request_id" | "direct_order_request_id"> = {
  marketing: "marketing_request_id",
  direct_order: "direct_order_request_id",
};
/** What the database raises when a decision reaches a held request by any road. */
const GUARD = "request_on_hold_with_administrator";
const ON_HOLD_CODE = "request_on_hold";

const text = (value: unknown) => String(value ?? "").trim();
const isAdministrator = (access: Pick<AccessContext, "role">) => access.role === "Super Admin";

/**
 * The requests of one kind that are on hold now, for a list or a count to leave out.
 *
 * Never throws: a list that cannot read this shows the held request too, and the decision door still refuses it.
 */
export async function requestsOnHold(kind: HoldKind): Promise<ReadonlySet<string>> {
  const column = COLUMN[kind];
  try {
    const { data, error } = await getSupabaseAdmin().from("fake_location_request_holds").select(column).is("outcome", null).not(column, "is", null);
    if (error) throw error;
    return new Set(((data ?? []) as unknown as Row[]).map((row) => text(row[column])));
  } catch (error) {
    logError("The requests on hold could not be read; the lists show them", { error, labels: { event: "fake_location_holds_unreadable", kind } });
    return new Set();
  }
}

/** Ask the database, which holds the request on the spot when it is due. A failure is an error, never "free to go on". */
export async function heldForAdministrator(kind: HoldKind, requestId: string): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin().rpc("phx_hold_for_fake_location", {
    p_direct_order_request_id: kind === "direct_order" ? requestId : null,
    p_marketing_request_id: kind === "marketing" ? requestId : null,
  });
  if (error) throw error;
  return data !== null && data !== undefined;
}

/** The door every decision passes: refuses a request on hold, and tells the administrator if this was the first to notice. */
export async function assertNotOnHold(kind: HoldKind, requestId: string): Promise<void> {
  if (!(await heldForAdministrator(kind, requestId))) return;
  await tellAdministratorOfHolds();
  throw onHoldError();
}

export function onHoldError(): Error {
  return conflictError(ON_HOLD_SENTENCE, ON_HOLD_CODE);
}

/** True for this module's own refusal, and for the database's when a decision got past it. */
export function isOnHoldError(error: unknown): boolean {
  const carried = error as { code?: unknown; message?: unknown } | null;
  return carried?.code === ON_HOLD_CODE || text(carried?.message).includes(GUARD);
}

/** The band on a request's own page: for the administrator with the reason, for everybody else without. Never throws. */
export async function loadRequestHold(access: Pick<AccessContext, "role">, kind: HoldKind, requestId: string): Promise<RequestHold | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("fake_location_request_holds")
    .select("id, held_at")
    .eq(COLUMN[kind], requestId)
    .is("outcome", null)
    .maybeSingle();
  if (error) {
    logError("The hold on a request could not be read", { error, labels: { event: "fake_location_hold_unreadable", kind } });
    return null;
  }
  const row = data as Row | null;
  if (!row) return null;
  const id = text(row.id);
  const since = cairoDateTime12h(text(row.held_at));
  if (!isAdministrator(access)) return { id, kind, reasons: null, since };
  try {
    return { id, kind, reasons: (await reasonsOf([id])).get(id) ?? [], since };
  } catch (failure) {
    logError("Why a request is on hold could not be read", { error: failure, labels: { event: "fake_location_hold_reason_unreadable", kind } });
    return { id, kind, reasons: [], since };
  }
}

async function reasonsOf(holdIds: readonly string[]): Promise<Map<string, HoldReason[]>> {
  const byHold = new Map<string, HoldReason[]>();
  if (holdIds.length === 0) return byHold;
  const { data, error } = await getSupabaseAdmin().rpc("phx_fake_location_hold_reasons", { p_hold_ids: [...holdIds] });
  if (error) throw error;
  const rows = (data ?? []) as Row[];
  const names = await namesByHrId(rows.map((row) => text(row.rep_hr_id)));
  for (const row of rows) {
    const first = utcDate(text(row.first_on));
    const last = utcDate(text(row.last_on));
    byHold.set(text(row.hold_id), [
      ...(byHold.get(text(row.hold_id)) ?? []),
      {
        customer: text(row.customer_name),
        how: howLinked((row.links as string[] | null) ?? []),
        person: names.get(text(row.rep_hr_id)) ?? "Somebody no longer on record",
        what: whatIsOnRecord(Number(row.fake_visits ?? 0), Number(row.refused_tries ?? 0)),
        when: first === last ? first : `${first} to ${last}`,
      },
    ]);
  }
  return byHold;
}

const money = (value: unknown) => `EGP ${Math.round(Number(value ?? 0)).toLocaleString("en-US")}`;

async function describeHolds(rows: readonly Row[]): Promise<HeldRequest[]> {
  if (rows.length === 0) return [];
  const supabase = getSupabaseAdmin();
  const marketingIds = rows.map((row) => text(row.marketing_request_id)).filter(Boolean);
  const orderIds = rows.map((row) => text(row.direct_order_request_id)).filter(Boolean);
  const [reasons, marketing, orders] = await Promise.all([
    reasonsOf(rows.map((row) => text(row.id))),
    marketingIds.length > 0
      ? supabase.from("marketing_requests").select("id, request_code, requester_hr_id, estimated_cost, customer:marketing_customers(display_name)").in("id", marketingIds)
      : { data: [], error: null },
    orderIds.length > 0
      ? supabase.from("direct_order_requests").select("id, product_name, requester_hr_id, sales_value, pharmacy:direct_order_pharmacies(pharmacy_name)").in("id", orderIds)
      : { data: [], error: null },
  ]);
  if (marketing.error) throw marketing.error;
  if (orders.error) throw orders.error;
  const requestOf = new Map([...((marketing.data ?? []) as unknown as Row[]), ...((orders.data ?? []) as unknown as Row[])].map((row) => [text(row.id), row] as const));
  const names = await namesByHrId([...requestOf.values()].map((row) => text(row.requester_hr_id)));

  return rows.flatMap((row): HeldRequest[] => {
    const kind: HoldKind = row.marketing_request_id ? "marketing" : "direct_order";
    const requestId = text(row[COLUMN[kind]]);
    const request = requestOf.get(requestId);
    if (!request) return [];
    const customer = kind === "marketing" ? text((request.customer as Row | null)?.display_name) : text((request.pharmacy as Row | null)?.pharmacy_name);
    return [
      {
        amount: money(kind === "marketing" ? request.estimated_cost : request.sales_value),
        customer: customer || null,
        href: kind === "marketing" ? `/marketing-requests/${encodeURIComponent(requestId)}` : `/admin/direct-orders/${encodeURIComponent(requestId)}`,
        id: text(row.id),
        kind,
        reasons: reasons.get(text(row.id)) ?? [],
        requester: names.get(text(request.requester_hr_id)) ?? "Somebody no longer on record",
        since: cairoDateTime12h(text(row.held_at)),
        title: kind === "marketing" ? `Marketing request ${text(request.request_code)}` : `Direct order, ${text(request.product_name)}`,
      },
    ];
  });
}

/** Every request on hold, oldest first, with why. The administrator's page, and nobody else's. */
export async function listRequestHolds(access: Pick<AccessContext, "role">): Promise<HeldRequest[]> {
  if (!isAdministrator(access)) throw forbiddenError("Forbidden: only the administrator reads the requests on hold.");
  const { data, error } = await getSupabaseAdmin()
    .from("fake_location_request_holds")
    .select("id, marketing_request_id, direct_order_request_id, held_at")
    .is("outcome", null)
    .order("held_at", { ascending: true });
  if (error) throw error;
  return describeHolds((data ?? []) as Row[]);
}

/** How many requests wait for the administrator. Throws, so a count that could not be read is never a zero. */
export async function countRequestHolds(): Promise<number> {
  const { count, error } = await getSupabaseAdmin().from("fake_location_request_holds").select("id", { count: "exact", head: true }).is("outcome", null);
  if (error) throw error;
  return count ?? 0;
}

/**
 * Tell the administrator of every hold he has not been told of, on the bell, on Telegram and on his phone.
 *
 * The database can hold a request on its own (a rep's refused try reaches one already in approval), so what is new is read
 * from the table and not passed in. Each is claimed first, so two callers never tell him twice. Never throws.
 */
export async function tellAdministratorOfHolds(): Promise<void> {
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("fake_location_request_holds")
      .update({ told_at: new Date().toISOString() })
      .is("told_at", null)
      .is("outcome", null)
      .select("id, marketing_request_id, direct_order_request_id, held_at");
    if (error) throw error;
    const claimed = (data ?? []) as Row[];
    if (claimed.length === 0) return;
    try {
      const [held, admins] = await Promise.all([describeHolds(claimed), resolveHrIdsForRole("Super Admin", "A request is on hold for a fake location")]);
      const recipientHrIds = admins.hrIds.filter((hrId) => !hrId.startsWith("TEST-"));
      if (recipientHrIds.length === 0) throw new Error("No Super Admin could be resolved.");
      for (const request of held) {
        const notice = heldNotice(request);
        await raiseApproval(
          { module: request.kind, step: "waiting" },
          {
            via: "notices",
            recipientHrIds,
            notice: {
              actionUrl: request.href,
              channels: ["in_app", "telegram", "push"],
              eventType: "request_on_hold",
              message: notice.message,
              metadata: { idempotencyKey: `request_hold:waiting:${request.id}` },
              module: request.kind === "marketing" ? "marketing_requests" : "direct_orders",
              priority: "high",
              recordId: request.id,
              telegram: { ctaLabel: "Release or cancel", ctaUrl: request.href },
              title: notice.title,
            },
          },
        );
      }
    } catch (error) {
      // He was not told, so the claim is given back and the next caller tells him.
      await supabase.from("fake_location_request_holds").update({ told_at: null }).in("id", claimed.map((row) => text(row.id)));
      throw error;
    }
  } catch (error) {
    logError("The administrator was not told of a request on hold", { error, labels: { event: "fake_location_hold_untold" } });
  }
}
