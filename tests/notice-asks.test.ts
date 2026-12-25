import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import type { AccessContext } from "../src/lib/auth/permissions.ts";
import { todayInCairo } from "../src/lib/date-only.ts";
import { listInAppNotificationsForViewer } from "../src/lib/notifications/in-app.ts";
import { ASKING_NOTICE_TYPES, noticeAsk, type NoticeFacts, type NoticeReader } from "../src/lib/notifications/notice-asks.ts";
import { isRegisteredNotificationType, NOTIFICATION_TYPES } from "../src/lib/notifications/notification-types.ts";
import { stripComments } from "./support/comment-strip.ts";
import { withPostgrestStandIn, type Row, type StandIn } from "./support/postgrest-stand-in.ts";

// "Action required" only when someone must act (owner, 25 Dec 2026). The bell put it on every notice with a link.

const reader = (hrId: string, role = "District Manager"): NoticeReader => ({ hrId, role, today: "2026-12-25" });
const facts = (type: string, metadata: Record<string, unknown> = {}): NoticeFacts => {
  const [module, ...eventType] = type.split("/");
  return { category: "general", eventType: eventType.join("/"), metadata, module };
};
const asks = (type: string, metadata: Record<string, unknown> = {}, who = reader("DM-1")) => noticeAsk(facts(type, metadata), who).asks;

export function runNoticeAsksRuleTests() {
  for (const { eventType, module } of ASKING_NOTICE_TYPES) {
    assert.ok(isRegisteredNotificationType(module, eventType), `${module} ${eventType} asks for something, but nothing sends it (notification-types.ts)`);
  }

  // A new type that says somebody is waited for is news until it is put on the list, and this names it.
  const asking = new Set(ASKING_NOTICE_TYPES.map((type) => `${type.module}/${type.eventType}`));
  const heldForAnother = new Set([
    "outstation/request_submitted", // the employee's own copy of his own claim
    "rep_development/coaching_shared",
    "vacation/admin_override", // says "No action is needed from you"
    "vacation/employee_step_approved", // the employee's own copy
    "phoenix_crm/plan_resent", // says "nothing is waiting on you"
  ]);
  const missed = NOTIFICATION_TYPES.filter((type) => type.delivery !== "direct_email")
    .filter((type) => /waiting (for|on) (you|a person|manager|HR)|needs your|sent back for changes|for your (approval|review|decision)/i.test(type.label))
    .map((type) => `${type.module}/${type.eventType}`)
    .filter((type) => !asking.has(type) && !heldForAnother.has(type));
  assert.deepEqual(missed, [], "each of these says somebody must act: add it to notice-asks.ts, or name here why it does not ask its reader");

  for (const news of ["vacation/decision:approve", "vacation/decision:reject", "phoenix_crm/day_start_seen", "phoenix_crm/request_approved", "module_launch/module_live", "payroll/payslip_available", "sales/closing_published", "nobody/knows_this"]) {
    assert.ok(!asks(news), `${news} is news`);
  }
  assert.ok(asks("early_birds/recommendation_pending") && asks("probation/reminder_due"));
  assert.ok(noticeAsk({ category: "probation", eventType: null, metadata: {}, module: null }, reader("DM-1")).asks, "the probation reminders written ahead carry no type");
  assert.ok(!noticeAsk({ category: "general", eventType: null, metadata: {}, module: null }, reader("DM-1")).asks);

  // One event, several copies: only the copy of the person who must act.
  assert.ok(asks("vacation/request_submitted", { status: "Action required" }) && asks("vacation/request_submitted", { status: "Pending your approval" }));
  assert.ok(!asks("vacation/request_submitted", { status: "Available after the first management approval" }), "the next manager is only told");
  assert.ok(asks("excuse/request_submitted", { approval: { step: "waiting" } }) && !asks("excuse/request_submitted", { approval: { step: "fyi" } }), "HR's copy of an excuse is for information");
  assert.ok(asks("weekly_plans/plan_submitted") && !asks("weekly_plans/plan_submitted", { audience: "hr_awareness" }));
  const edit = "phoenix_crm:plan_edit:p1:v2:manager_pending";
  assert.ok(asks("phoenix_crm/plan_edit_waiting", { idempotencyKey: `${edit}:DM-1` }) && !asks("phoenix_crm/plan_edit_waiting", { idempotencyKey: `${edit}:fyi:DM-1` }));
  assert.ok(asks("phoenix_crm/plan_edit_reopened", { idempotencyKey: "phoenix_crm:plan_edit:p1:v3:reopened:rep" }) && !asks("phoenix_crm/plan_edit_reopened", { idempotencyKey: "phoenix_crm:plan_edit:p1:v3:reopened" }));
  const reminder = (to: string, day: string) => ({ idempotencyKey: `phoenix_crm:plan_reminder:${to}:MR-1:2026-12-26:${day}:evening` });
  assert.ok(asks("phoenix_crm/plan_reminder", reminder("rep", "2026-12-25")), "the rep has his week to send");
  assert.ok(!asks("phoenix_crm/plan_reminder", reminder("dm", "2026-12-25")) && !asks("phoenix_crm/plan_reminder", reminder("rep", "2026-12-24")), "his manager is told who has not, and yesterday's reminder is over");
  const hr = reader("HR-1", "Super Admin");
  assert.ok(asks("resignations/workflow_updated", { status: "submitted" }, hr) && !asks("resignations/workflow_updated", { status: "completed" }, hr) && !asks("resignations/workflow_updated", { status: "submitted" }));
  assert.ok(asks("excuse/request_decided", { employeeHrId: "MR-1", status: "returned_to_employee" }, reader("mr-1")) && !asks("excuse/request_decided", { employeeHrId: "MR-1", status: "approved" }, reader("MR-1")));

  const panel = stripComments(readFileSync("src/components/layout/in-app-notifications-panel.tsx", "utf8"));
  assert.match(panel, /!notification\.isRead && notification\.needsAction\)\.length/, "the count at the top is of the notices that ask");
  assert.match(panel, /\{notification\.needsAction \? \(\s*<span[^>]*>\s*Action required/, "the label is the server's answer, never whether the notice has a link");
}

const ID = Object.fromEntries(["L1", "M1", "D1", "C1", "E1", "P1"].map((name, index) => [name, `00000000-0000-4000-8000-00000000000${index}`])) as Record<string, string>;
/** The database refuses a whole read over one value that is not an id. */
const idsOnly: NonNullable<StandIn["failReads"]>[string] = (seen) =>
  [...seen.params.values()].some((value) => value.startsWith("in.(") && value.slice(4, -1).split(",").some((id) => !/^"?[0-9a-f-]{36}"?$/.test(id)))
    ? { body: { code: "22P02", message: "invalid input syntax for type uuid" }, status: 400 }
    : null;

type Notice = { id: string; metadata?: Row; read?: boolean; type: string };

/** The bell as one person gets it, from these notices over these tables: which of them say "Action required". */
async function labelled(notices: Notice[], who: { hrId: string; role: string }, tables: StandIn["tables"], failReads?: StandIn["failReads"]) {
  const at = new Date().toISOString();
  const events = notices.map(({ id, metadata = {}, type }): Row => {
    const [module, eventType] = [type.slice(0, type.indexOf("/")), type.slice(type.indexOf("/") + 1)];
    return { action_url: "/x", category: "general", created_at: at, employee_hr_id: who.hrId, event_type: eventType, id, metadata, module, priority: "high", recipients: [who.hrId], scheduled_for: todayInCairo(), sent_at: at, status: "sent", subject: id };
  });
  const states = notices.filter((notice) => notice.read).map((notice) => ({ hr_id: who.hrId, notification_event_id: notice.id, read_at: at }));
  const standIn: StandIn = { failReads: { marketing_request_approval_steps: idsOnly, ...failReads }, rpc: { phx_in_app_notices: () => ({ events, states, unread_messages: 0 }) }, tables };
  let labels: string[] = [];
  let reads: Array<string | null> = [];
  await withPostgrestStandIn(standIn, async (seen) => {
    const list = await listInAppNotificationsForViewer({ hrId: who.hrId, loginId: who.hrId, role: who.role } as AccessContext, 20);
    assert.equal(list.length, notices.length, "every notice is still on the bell: the label changes, never the list");
    reads = seen.filter((entry) => entry.kind === "read").map((entry) => entry.table);
    labels = list.filter((notice) => notice.needsAction).map((notice) => notice.id).sort();
  });
  return { labels, reads };
}

export async function runNoticeStillAsksTests() {
  const DM = { hrId: "DM-1", role: "District Manager" };
  const NSM = { hrId: "NSM-1", role: "National Sales Manager" };
  const HR = { hrId: "HR-1", role: "Super Admin" };
  const REP = { hrId: "MR-1", role: "Medical Rep" };

  // Leave: the label follows the step, and goes with the decision.
  const leaveSteps = (dm: string, nsm: string, hrStep: string) => [
    { approver_hr_id: "DM-1", request_id: ID.L1, status: dm, step_key: "direct_manager", step_order: 1 },
    { approver_hr_id: "NSM-1", request_id: ID.L1, status: nsm, step_key: "manager_of_manager", step_order: 2 },
    { approver_hr_id: "HR-1", request_id: ID.L1, status: hrStep, step_key: "hr", step_order: 4 },
  ];
  const leave = (status: string, steps: Row[]) => ({ v2_vacation_approval_steps: steps, v2_vacation_requests: [{ employee_hr_id: "MR-1", id: ID.L1, status }] });
  const submitted: Notice = { id: "a", metadata: { requestId: ID.L1, status: "Action required" }, read: true, type: "vacation/request_submitted" };
  assert.deepEqual((await labelled([submitted], DM, leave("pending_manager", leaveSteps("pending", "pending", "pending")))).labels, ["a"], "his to decide, opened or not");
  assert.deepEqual((await labelled([submitted], DM, leave("pending_manager", leaveSteps("approved", "pending", "pending")))).labels, [], "he approved it: it waits for the next manager now");
  const next: Notice = { id: "n", metadata: { requestId: ID.L1 }, type: "vacation/next_manager_review" };
  assert.deepEqual((await labelled([next], NSM, leave("pending_manager", leaveSteps("approved", "pending", "pending")))).labels, ["n"]);
  // HR's notice goes to the employee and both managers too, under one title.
  const toHr: Notice = { id: "h", metadata: { requestId: ID.L1 }, type: "vacation/manager_review:approve" };
  const atHr = leave("pending_hr", leaveSteps("approved", "approved", "pending"));
  assert.deepEqual((await labelled([toHr], HR, atHr)).labels, ["h"]);
  for (const other of [DM, NSM, REP]) assert.deepEqual((await labelled([toHr], other, atHr)).labels, [], `${other.role} has nothing to do about it`);
  assert.deepEqual((await labelled([toHr], HR, leave("approved", leaveSteps("approved", "approved", "approved")))).labels, [], "acknowledged");
  const back: Notice = { id: "r", metadata: { requestId: ID.L1 }, type: "vacation/return" };
  assert.deepEqual((await labelled([back], REP, leave("returned", leaveSteps("pending", "pending", "pending")))).labels, ["r"]);
  assert.deepEqual((await labelled([back], REP, leave("pending_manager", leaveSteps("pending", "pending", "pending")))).labels, [], "he sent it again");

  // Marketing: the reminder goes to the approver and to the one who asked.
  // Its first notice stores the request's code as "requestId"; the sender's key always holds the id.
  const overdue: Notice = { id: "m", metadata: { idempotencyKey: `marketing-request:overdue_reminder:${ID.M1}:sla:2026-12-20:B-1`, requestId: "MKT-REQ-20261221-D363DBAD", requestOwnerHrId: "DM-1" }, type: "marketing_requests/overdue_reminder" };
  const step = (status: string) => ({ marketing_request_approval_steps: [{ assigned_hr_id: "NSM-1", request_id: ID.M1, status }] });
  assert.deepEqual((await labelled([overdue], NSM, step("current"))).labels, ["m"]);
  assert.deepEqual((await labelled([overdue], DM, step("current"))).labels, [], "the requester can only wait");
  assert.deepEqual((await labelled([overdue], DM, step("returned"))).labels, ["m"], "returned: his to correct");
  assert.deepEqual((await labelled([overdue], NSM, step("approved"))).labels, []);

  const odd: Notice = { id: "x", metadata: { idempotencyKey: "marketing-request:request_assigned:MKT-REQ-1:s" }, type: "marketing_requests/request_assigned" };
  assert.deepEqual((await labelled([odd, overdue], NSM, step("current"))).labels, ["m"], "a notice that names no request takes nobody else's label");

  // Direct orders: a step held by a role, a step held by a person, a returned order.
  const order: Notice = { id: "o", metadata: { directOrderId: ID.D1 }, type: "direct_orders/approve" };
  const orderAt = (status: string, first: string) => ({
    direct_order_approval_steps: [
      { approver_hr_id: null, approver_kind: "role", approver_role: "SFE Manager", request_id: ID.D1, status: first, step_order: 1 },
      { approver_hr_id: "NSM-1", approver_kind: "person", approver_role: null, request_id: ID.D1, status: "pending", step_order: 2 },
    ],
    direct_order_requests: [{ id: ID.D1, requester_hr_id: "DM-1", status }],
  });
  assert.deepEqual((await labelled([order], { hrId: "SF-1", role: "SFE Manager" }, orderAt("pending_approval", "pending"))).labels, ["o"]);
  assert.deepEqual((await labelled([order], NSM, orderAt("pending_approval", "pending"))).labels, [], "not his turn yet");
  assert.deepEqual((await labelled([order], NSM, orderAt("pending_approval", "approved"))).labels, ["o"]);
  assert.deepEqual((await labelled([{ ...order, type: "direct_orders/return" }], DM, orderAt("returned", "pending"))).labels, ["o"], "the requester corrects it");
  assert.deepEqual((await labelled([{ ...order, type: "direct_orders/return" }], NSM, orderAt("returned", "pending"))).labels, []);

  // The reps' lists and weeks name their record in the sender's key.
  const listed = (type: string, event = "created"): Notice => ({ id: "c", metadata: { idempotencyKey: `phoenix_crm:request:${ID.C1}:${event}` }, type: `phoenix_crm/${type}` });
  const request = (status: string, stage: string | null) => ({ phoenix_crm_list_requests: [{ id: ID.C1, stage, status }] });
  assert.deepEqual((await labelled([listed("drop_request_waiting")], DM, request("pending", "manager"))).labels, ["c"]);
  assert.deepEqual((await labelled([listed("drop_request_waiting")], DM, request("pending", "sfe"))).labels, [], "he approved it: it is with SFE");
  assert.deepEqual((await labelled([listed("grade_request_waiting")], DM, request("pending", null))).labels, ["c"], "a grade change has one step");
  assert.deepEqual((await labelled([listed("grade_request_waiting")], DM, request("approved", null))).labels, []);
  assert.deepEqual((await labelled([listed("request_returned", "returned:2026")], REP, request("pending", "rep"))).labels, ["c"]);
  assert.deepEqual((await labelled([listed("request_returned", "returned:2026")], REP, request("pending", "sfe"))).labels, [], "he answered");
  const editAsk: Notice = { id: "e", metadata: { idempotencyKey: `phoenix_crm:plan_edit:${ID.E1}:v1:manager_pending` }, type: "phoenix_crm/plan_edit_waiting" };
  assert.deepEqual((await labelled([editAsk], DM, { phoenix_crm_plan_edit_requests: [{ id: ID.E1, status: "manager_pending" }] })).labels, ["e"]);
  assert.deepEqual((await labelled([editAsk], DM, { phoenix_crm_plan_edit_requests: [{ id: ID.E1, status: "sfe_pending" }] })).labels, []);
  const week: Notice = { id: "w", metadata: { idempotencyKey: `phoenix_crm:plan:${ID.P1}:v5:returned` }, type: "phoenix_crm/plan_returned" };
  assert.deepEqual((await labelled([week], REP, { phoenix_crm_plans: [{ id: ID.P1, status: "returned" }] })).labels, ["w"]);
  assert.deepEqual((await labelled([week], REP, { phoenix_crm_plans: [{ id: ID.P1, status: "submitted" }] })).labels, []);

  // Nothing to look up: until it is opened; a notice the system takes away itself, for as long as it is there.
  const plain = await labelled(
    [{ id: "1", type: "early_birds/recommendation_pending" }, { id: "2", read: true, type: "early_birds/recommendation_pending" }, { id: "3", read: true, type: "phoenix_crm/validation_review_waiting" }, { id: "4", type: "vacation/decision:approve" }],
    DM,
    {},
  );
  assert.deepEqual(plain.labels, ["1", "3"]);
  assert.deepEqual(plain.reads, [], "a bell with nothing to look up reads nothing more");

  // A read that fails takes the label, never the bell, and never another kind's label.
  const failing = await labelled([submitted, overdue], NSM, step("current"), { v2_vacation_requests: { body: { message: "down" }, status: 500 } });
  assert.deepEqual(failing.labels, ["m"]);
}
