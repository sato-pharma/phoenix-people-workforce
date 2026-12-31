/**
 * IS THE REQUEST BEHIND THIS NOTICE STILL WAITING FOR THIS PERSON? (owner, 25 Dec 2026, with notice-asks.ts)
 *
 * A decided leave, order or marketing request stays on the bell, so its notice alone cannot say whether
 * there is still something to do: on that night 3 of 984 leave requests were open. One read by id per kind
 * of request, all side by side, and only for the kinds this bell holds. It answers "still HIS", never
 * "still open": a request that moved to the next approver no longer asks the one before.
 *
 * A read that fails answers nothing for its kind, and the bell then shows no label: a label missing for a
 * minute costs nobody anything, and one that is wrong is what this replaced.
 */

import { canonicalHrIdKey } from "@/lib/hr-id";
import { isUuid } from "@/lib/http/uuid";
import { logError } from "@/lib/observability/log";
import type { NoticeFacts, NoticeReader, OpenRequest } from "@/lib/notifications/notice-asks";
import type { getSupabaseAdmin } from "@/lib/supabase/server";

type ReadClient = Pick<ReturnType<typeof getSupabaseAdmin>, "from">;
type Row = Record<string, unknown>;
export type AskedNotice = { facts: NoticeFacts; id: string; open: OpenRequest };

const text = (value: unknown) => String(value ?? "").trim();
const LEAVE_STEP_ORDER: Readonly<Record<string, number>> = { direct_manager: 1, manager_of_manager: 2, manager_level_3: 3, hr: 4 };

/** The step that can be decided now: every pending row of the lowest step (HR's is one row per HR approver). */
function currentSteps(rows: Row[], orderOf: (row: Row) => number): Row[] {
  const pending = rows.filter((row) => text(row.status) === "pending");
  const lowest = Math.min(...pending.map(orderOf));
  return pending.filter((row) => orderOf(row) === lowest);
}

/** On hold with the administrator (approvals/fake-location-holds.ts): its step is open and asks nobody. */
const openHolds = (rows: Row[], column: string) => new Set(rows.filter((row) => row.outcome == null).map((row) => text(row[column])));

/** The ids of the notices whose request still waits for `reader`. */
export async function noticesStillWaiting(client: ReadClient, notices: readonly AskedNotice[], reader: NoticeReader): Promise<Set<string>> {
  const waiting = new Set<string>();
  const me = canonicalHrIdKey(reader.hrId);
  const isMe = (hrId: unknown) => me !== null && canonicalHrIdKey(text(hrId)) === me;

  const read = async (table: string, columns: string, idColumn: string, ids: string[]): Promise<Row[]> => {
    const { data, error } = await client.from(table).select(columns).in(idColumn, ids);
    if (error) throw error;
    return (data ?? []) as unknown as Row[];
  };
  const answer = async (source: OpenRequest["source"], stillMine: (ids: string[]) => Promise<(id: string, facts: NoticeFacts) => boolean>) => {
    // The database refuses the whole read over one value that is not an id, so such a notice is left out.
    const mine = notices.filter((notice) => notice.open.source === source && isUuid(notice.open.id));
    if (mine.length === 0) return;
    try {
      const isStillMine = await stillMine([...new Set(mine.map((notice) => notice.open.id))]);
      for (const notice of mine) if (isStillMine(notice.open.id, notice.facts)) waiting.add(notice.id);
    } catch (error) {
      logError("The bell could not read whether a request is still waiting", { error, labels: { event: "bell_open_requests_unreadable", source } });
    }
  };
  const byId = (rows: Row[]) => new Map(rows.map((row) => [text(row.id), row]));

  await Promise.all([
    answer("leave", async (ids) => {
      const [requests, steps] = await Promise.all([
        read("v2_vacation_requests", "id,status,employee_hr_id", "id", ids),
        read("v2_vacation_approval_steps", "request_id,status,step_key,step_order,approver_hr_id", "request_id", ids),
      ]);
      const requestOf = byId(requests);
      return (id) => {
        const request = requestOf.get(id);
        const status = text(request?.status);
        if (status === "returned") return isMe(request?.employee_hr_id);
        if (status === "needs_assignment") return reader.role === "Super Admin";
        if (status !== "pending_manager" && status !== "pending_hr") return false;
        const own = steps.filter((step) => text(step.request_id) === id);
        return currentSteps(own, (step) => Number(step.step_order) || (LEAVE_STEP_ORDER[text(step.step_key)] ?? 9)).some((step) => isMe(step.approver_hr_id));
      };
    }),
    answer("marketing", async (ids) => {
      const [steps, holds] = await Promise.all([
        read("marketing_request_approval_steps", "request_id,status,assigned_hr_id", "request_id", ids),
        read("fake_location_request_holds", "marketing_request_id,outcome", "marketing_request_id", ids),
      ]);
      const onHold = openHolds(holds, "marketing_request_id");
      return (id, facts) =>
        !onHold.has(id) && steps.some((step) => text(step.request_id) === id && (step.status === "current" ? isMe(step.assigned_hr_id) : step.status === "returned" && isMe(facts.metadata.requestOwnerHrId)));
    }),
    answer("direct_order", async (ids) => {
      const [orders, steps, holds] = await Promise.all([
        read("direct_order_requests", "id,status,requester_hr_id", "id", ids),
        read("direct_order_approval_steps", "request_id,status,step_order,approver_kind,approver_role,approver_hr_id", "request_id", ids),
        read("fake_location_request_holds", "direct_order_request_id,outcome", "direct_order_request_id", ids),
      ]);
      const onHold = openHolds(holds, "direct_order_request_id");
      const orderOf = byId(orders);
      return (id) => {
        const order = orderOf.get(id);
        const status = text(order?.status);
        if (status === "returned" || status === "held") return isMe(order?.requester_hr_id);
        if (status !== "pending_approval" || onHold.has(id)) return false;
        const own = steps.filter((step) => text(step.request_id) === id);
        return currentSteps(own, (step) => Number(step.step_order)).some((step) => (step.approver_kind === "role" ? step.approver_role === reader.role : isMe(step.approver_hr_id)));
      };
    }),
    answer("list_request", async (ids) => {
      const requestOf = byId(await read("phoenix_crm_list_requests", "id,status,stage", "id", ids));
      return (id, facts) => {
        const request = requestOf.get(id);
        if (request?.status !== "pending") return false;
        // "rep": it is with him for a comment. A grade change has no stage and belongs to whoever was told.
        if (facts.type === "request_returned") return request.stage === "rep";
        return request.stage == null || request.stage === (reader.role === "SFE Manager" ? "sfe" : "manager");
      };
    }),
    answer("plan_edit", async (ids) => {
      const requestOf = byId(await read("phoenix_crm_plan_edit_requests", "id,status", "id", ids));
      // The key ends in the step that was asked, so a request that moved on no longer asks this person.
      return (id, facts) => text(requestOf.get(id)?.status) === text(facts.metadata.idempotencyKey).split(":")[4];
    }),
    answer("request_hold", async (ids) => {
      const waiting = new Set((await read("fake_location_request_holds", "id,outcome", "id", ids)).filter((row) => row.outcome == null).map((row) => text(row.id)));
      return (id) => waiting.has(id);
    }),
    answer("rep_plan", async (ids) => {
      const planOf = byId(await read("phoenix_crm_plans", "id,status", "id", ids));
      return (id) => planOf.get(id)?.status === "returned";
    }),
  ]);
  return waiting;
}
