/**
 * WHICH NOTICES ASK THE READER TO DO SOMETHING (owner, 25 Dec 2026: "Action required" only when someone
 * must act). The bell used to put it on every notice with a link, and every notice has a link, so an
 * approved leave wore the same red label as one waiting for a decision.
 *
 * A type that is not here is NEWS. A type that is here says "Action required" only:
 *  - on the copy of the person who must act (`when`): one leave request is told to its approver, to the
 *    managers after him and to HR, and only the first of them can do anything;
 *  - until it is done (`open`): Phoenix looks the request up, so the label goes once it is decided,
 *    wherever it was decided. `leaves` marks a notice the system takes off the bell itself when it is
 *    done. Anything else asks until it is opened, which is where the work is.
 *
 * Pure: no database, no React. The look-up is notice-open-requests.ts.
 * Pinned by tests/notice-asks.test.ts, which also refuses a type nobody sends.
 */

import { canonicalHrIdKey } from "@/lib/hr-id";

export type NoticeFacts = {
  category?: string | null;
  type?: string | null;
  metadata: Record<string, unknown>;
  module?: string | null;
};

export type NoticeReader = { hrId: string; role: string; today: string };

/** What to look up to know whether the notice still asks. */
export type OpenRequest = { id: string; source: "direct_order" | "leave" | "list_request" | "marketing" | "plan_edit" | "rep_plan" | "request_hold" };

export type NoticeAsk =
  | { asks: false }
  /** `open` set: ask the database. `leaves`: asks for as long as it is on the bell. Neither: until it is opened. */
  | { asks: true; leaves: boolean; open: OpenRequest | null };

type When = (facts: NoticeFacts, reader: NoticeReader) => boolean;
type Rule = { leaves?: true; open?: (facts: NoticeFacts) => OpenRequest; when?: When };

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

/** The parts of the sender's own key: several notices name their record or their audience nowhere else. */
const keyParts = (facts: NoticeFacts) => text(facts.metadata.idempotencyKey).split(":");

const isReader = (reader: NoticeReader, hrId: unknown) => canonicalHrIdKey(text(hrId)) === canonicalHrIdKey(reader.hrId);

const field = (source: OpenRequest["source"], name: string) => (facts: NoticeFacts): OpenRequest => ({ id: text(facts.metadata[name]), source });
const keyId = (source: OpenRequest["source"]) => (facts: NoticeFacts): OpenRequest => ({ id: keyParts(facts)[2] ?? "", source });

/** A copy sent only so that somebody knows. */
const notForInformation: When = ({ metadata }) => metadata.audience !== "hr_awareness" && (metadata.approval as { step?: unknown } | undefined)?.step !== "fyi";
const statusIs = (...statuses: string[]): When => ({ metadata }) => statuses.includes(text(metadata.status));
/** HR's desk is told of every step; it has something to do only at these. */
const hrAt = (...statuses: string[]): When => (facts, reader) => reader.role === "Super Admin" && statusIs(...statuses)(facts, reader);

const UNTIL_OPENED: Rule = {};
const LEAVES: Rule = { leaves: true };
const LEAVES_FOR_DECIDER: Rule = { leaves: true, when: notForInformation };
const LEAVE: Rule = { open: field("leave", "requestId") };
/** Not metadata.requestId: a marketing notice may hold the request's code there (MKT-REQ-…). */
const MARKETING: Rule = { open: keyId("marketing") };
const DIRECT_ORDER: Rule = { open: field("direct_order", "directOrderId") };
const LIST_REQUEST: Rule = { open: keyId("list_request") };
/** On hold for a fake location: it asks the administrator until he releases it or cancels it. */
const REQUEST_HOLD: Rule = { open: keyId("request_hold") };

/** module → the types that ask, each with how. */
const ASKING: Record<string, Record<string, Rule>> = {
  aegis: { link_down: UNTIL_OPENED, message: UNTIL_OPENED, message_unreached: UNTIL_OPENED, message_urgent: UNTIL_OPENED },
  attendance: { attendance_agent_ingestion_stalled: UNTIL_OPENED, attendance_day_disputed: UNTIL_OPENED },
  attendance_digest: { dispute_center_reopen_requested: UNTIL_OPENED, dispute_filed: UNTIL_OPENED, week_released: UNTIL_OPENED },
  business_card_requests: { business_card_request_created: UNTIL_OPENED },
  clinical_trials: { confirm_names: UNTIL_OPENED },
  coaching: { report_submitted: UNTIL_OPENED },
  contract_renewal: { renewal_reminder: UNTIL_OPENED, workflow_updated: { when: hrAt("hr_review", "manager_review", "requested") } },
  deductions: {
    dispute_center_opened: UNTIL_OPENED,
    dispute_center_reopen_requested: UNTIL_OPENED,
    dispute_explanation_answered: UNTIL_OPENED,
    dispute_explanation_confirm_requested: UNTIL_OPENED,
  },
  direct_orders: {
    approval_rung_repaired: DIRECT_ORDER,
    approve: DIRECT_ORDER,
    held_notice_sent: DIRECT_ORDER,
    receipt_due_reminder: UNTIL_OPENED,
    receipt_late_reminder: UNTIL_OPENED,
    released: DIRECT_ORDER,
    request_on_hold: REQUEST_HOLD,
    resubmitted: DIRECT_ORDER,
    return: DIRECT_ORDER,
    reversal_submitted: DIRECT_ORDER,
    revived: DIRECT_ORDER,
    submitted: DIRECT_ORDER,
  },
  early_birds: { recommendation_pending: UNTIL_OPENED },
  excuse: {
    drift_alert: UNTIL_OPENED,
    excuse_sla_reminder: UNTIL_OPENED,
    request_decided: { when: (facts, reader) => text(facts.metadata.status) === "returned_to_employee" && isReader(reader, facts.metadata.employeeHrId) },
    request_resubmitted: LEAVES_FOR_DECIDER,
    request_submitted: LEAVES_FOR_DECIDER,
  },
  holiday_confirmation: { holiday_confirmation_reminder: UNTIL_OPENED },
  hr_forms: { print_request_waiting: UNTIL_OPENED },
  hr_ops_reports: { "hr_ops_reports.report_ready": UNTIL_OPENED, "hr_ops_reports.report_submitted": UNTIL_OPENED },
  mailbox_offboarding: { mailbox_offboarding_overdue: UNTIL_OPENED },
  market_awareness: { market_awareness_activity_returned: UNTIL_OPENED, market_awareness_decision_pending: UNTIL_OPENED },
  market_watch: { our_product: UNTIL_OPENED },
  marketing_functions: {
    "marketing_functions.mid_month_reminder": UNTIL_OPENED,
    "marketing_functions.month_reopened": UNTIL_OPENED,
    "marketing_functions.month_submitted": UNTIL_OPENED,
  },
  marketing_requests: {
    due_date_reminder: MARKETING,
    field_capture_backlog: UNTIL_OPENED,
    invoice_overdue: UNTIL_OPENED,
    overdue_reminder: MARKETING,
    request_assigned: MARKETING,
    request_on_hold: REQUEST_HOLD,
    request_returned: MARKETING,
  },
  needs_you: { needs_you_daily_digest: UNTIL_OPENED, needs_you_weekly_digest: UNTIL_OPENED },
  new_hire_mailbox: { employee_added: UNTIL_OPENED, starter_login_not_sent: UNTIL_OPENED },
  offers: { offer_approval_requested: UNTIL_OPENED, offer_approval_returned: UNTIL_OPENED, offer_joining_documents_pending: UNTIL_OPENED, offer_joining_form_blocked: UNTIL_OPENED },
  outstation: {
    outstation_departure_photo_due: UNTIL_OPENED,
    outstation_dm_arrival_due: UNTIL_OPENED,
    outstation_dm_double_visit_to_confirm: UNTIL_OPENED,
    outstation_sla_reminder: UNTIL_OPENED,
  },
  payroll: { automated_payroll_part1_ready: UNTIL_OPENED, automated_payroll_part1_submitted_review: UNTIL_OPENED, automated_payroll_part2_ready: UNTIL_OPENED },
  phoenix_crm: {
    add_request_waiting: LIST_REQUEST,
    approval_nudge: UNTIL_OPENED,
    crm_lock_asked: UNTIL_OPENED,
    double_visit_days_changed: LEAVES,
    double_visit_waiting: LEAVES,
    drop_request_waiting: LIST_REQUEST,
    fake_location_refused: UNTIL_OPENED,
    far_visit_stuck: UNTIL_OPENED,
    focus_list_waiting: LEAVES,
    grade_request_waiting: LIST_REQUEST,
    location_pattern: UNTIL_OPENED,
    manager_list_removal_waiting: LEAVES,
    manager_plan_conflict_waiting: UNTIL_OPENED,
    manager_plan_edit_reopened: UNTIL_OPENED,
    manager_plan_edit_waiting: LEAVES,
    manager_plan_returned: UNTIL_OPENED,
    manager_plan_waiting: LEAVES,
    manager_single_visit_day_waiting: LEAVES,
    monthly_plan_returned: UNTIL_OPENED,
    monthly_plan_waiting: UNTIL_OPENED,
    // The rep's own copy ends in ":rep"; his managers are only told that the week is open again.
    plan_edit_reopened: { when: (facts) => keyParts(facts)[5] === "rep" },
    // The managers who do not hold the step get a copy whose key says ":fyi".
    plan_edit_waiting: { open: keyId("plan_edit"), when: (facts) => keyParts(facts)[5] !== "fyi" },
    // The rep is asked to send his week, that day. His manager's copy only names who has not.
    plan_reminder: { when: (facts, reader) => keyParts(facts)[2] === "rep" && keyParts(facts)[5] === reader.today },
    plan_returned: { open: keyId("rep_plan") },
    plan_waiting: LEAVES,
    request_answered: LIST_REQUEST,
    request_returned: LIST_REQUEST,
    restore_request_waiting: LIST_REQUEST,
    suspicious_visit: UNTIL_OPENED,
    team_not_started: UNTIL_OPENED,
    unplanned_visit_waiting: LEAVES,
    validation_not_confirmed: LEAVES,
    validation_review_waiting: LEAVES,
    visit_ask_waiting: LEAVES,
    visit_other_phone: UNTIL_OPENED,
  },
  private_calendar: {
    dispute_center_reopen_requested: UNTIL_OPENED,
    dispute_explanation_answered: UNTIL_OPENED,
    dispute_explanation_confirm_requested: UNTIL_OPENED,
    private_calendar_dispute_submitted: UNTIL_OPENED,
    private_calendar_gap_notice: UNTIL_OPENED,
  },
  probation: { reminder_due: UNTIL_OPENED },
  recruitment: {
    candidate_assigned: UNTIL_OPENED,
    interview_assigned: UNTIL_OPENED,
    interview_awaiting_response: UNTIL_OPENED,
    interview_request_created: UNTIL_OPENED,
    mr_recommendation_ready: UNTIL_OPENED,
    recruitment_facebook_leads_unhealthy: UNTIL_OPENED,
    recruitment_inbound_intake_dead_letter: UNTIL_OPENED,
    recruitment_inbound_intake_spike: UNTIL_OPENED,
    recruitment_interview_declined: UNTIL_OPENED,
    recruitment_linkedin_payment_failed: UNTIL_OPENED,
    recruitment_manager_hold_returned: UNTIL_OPENED,
    recruitment_stale_send_nudge: UNTIL_OPENED,
    recruitment_stale_send_stranded: UNTIL_OPENED,
    recruitment_triage_backlog: UNTIL_OPENED,
    recruitment_whatsapp_buyer: UNTIL_OPENED,
    recruitment_whatsapp_intake_unhealthy: UNTIL_OPENED,
    whatsapp_handset_echoes_off: UNTIL_OPENED,
    whatsapp_handset_open_reminder: UNTIL_OPENED,
  },
  rep_development: {
    // The rep's own copy is for reading; the other one waits for the HR / L&D signature. The key names the rep.
    appraisal_shared: { when: (facts, reader) => !isReader(reader, keyParts(facts)[2]) },
    coaching_rep_acknowledged: UNTIL_OPENED,
    coaching_report_owed: UNTIL_OPENED,
    coaching_training_manager_acknowledged: UNTIL_OPENED,
    survey_manager_handed_in: UNTIL_OPENED,
    survey_self_handed_in: UNTIL_OPENED,
    weekly_waiting_list: UNTIL_OPENED,
  },
  report_it: { report_it_comment_finds: UNTIL_OPENED, report_it_new_report: UNTIL_OPENED },
  resignations: { resignation_sla_reminder: UNTIL_OPENED, workflow_updated: { when: hrAt("submitted", "under_review") } },
  retention_risk: { retention_risk_flagged: UNTIL_OPENED },
  sales: { distributor_upload_overdue: UNTIL_OPENED },
  satoslim: { satoslim_comments_waiting: UNTIL_OPENED, satoslim_pharmacist_invoice: UNTIL_OPENED, satoslim_pharmacist_question: UNTIL_OPENED },
  support_requests: {
    support_bot_digest: UNTIL_OPENED,
    support_bot_fix: UNTIL_OPENED,
    support_bot_follow_up: UNTIL_OPENED,
    support_bot_handover: UNTIL_OPENED,
    support_bot_outage: UNTIL_OPENED,
    support_bot_reply_given_up: UNTIL_OPENED,
    support_request_created: UNTIL_OPENED,
  },
  system: {
    ai_key_rejected: UNTIL_OPENED,
    ai_quota_exhausted: UNTIL_OPENED,
    attendance_device_silent: UNTIL_OPENED,
    attendance_punch_feed_stalled: UNTIL_OPENED,
    background_jobs_run_failed: UNTIL_OPENED,
    brick_move_net_unsettled: UNTIL_OPENED,
    brick_move_queue_stuck: UNTIL_OPENED,
    cv_lifecycle_link_expiring: UNTIL_OPENED,
    database_host_low_memory: UNTIL_OPENED,
    database_host_low_root_disk: UNTIL_OPENED,
    employee_mailbox_missing: UNTIL_OPENED,
    github_workflow_overdue: UNTIL_OPENED,
    mailboxes_due_for_deletion: UNTIL_OPENED,
    new_app_error: UNTIL_OPENED,
    notification_drain_stranded: UNTIL_OPENED,
    notification_held_for_review: UNTIL_OPENED,
    page_server_froze: UNTIL_OPENED,
    scheduled_job_stranded: UNTIL_OPENED,
    search_console_not_indexed: UNTIL_OPENED,
    system_audit_daily: UNTIL_OPENED,
    tablet_fleet_watch: UNTIL_OPENED,
  },
  training: { month_over: UNTIL_OPENED, reminder: UNTIL_OPENED },
  vacation: {
    "manager_review:approve": LEAVE,
    "manager_review:reject": LEAVE,
    next_manager_review: LEAVE,
    // Every step is told at once. The later ones are written "FYI" and carry another status.
    request_submitted: { ...LEAVE, when: statusIs("Action required", "Pending your approval") },
    resubmit: LEAVE,
    return: LEAVE,
    "sla:hr": LEAVE,
    "sla:manager": LEAVE,
  },
  weekly_plans: {
    ceo_return: UNTIL_OPENED,
    drift_alert: UNTIL_OPENED,
    manager_return: UNTIL_OPENED,
    plan_ceo_approved: LEAVES_FOR_DECIDER,
    plan_details_requested: UNTIL_OPENED,
    plan_edit_request_approved: UNTIL_OPENED,
    plan_edit_requested: UNTIL_OPENED,
    plan_manager_approved: LEAVES_FOR_DECIDER,
    plan_monthly_conflict: UNTIL_OPENED,
    plan_submitted: LEAVES_FOR_DECIDER,
  },
};

/** Every type that can ask, for the test that holds this list to the registry. */
export const ASKING_NOTICE_TYPES: ReadonlyArray<{ module: string; type: string }> = Object.entries(ASKING).flatMap(([module, types]) =>
  Object.keys(types).map((type) => ({ module, type })),
);

/** Does this notice ask THIS reader for something, and how is it known to be done? */
export function noticeAsk(facts: NoticeFacts, reader: NoticeReader): NoticeAsk {
  // The probation sweep writes its reminders ahead of time, with no module and no type.
  const rule = facts.module || facts.type
    ? ASKING[text(facts.module)]?.[text(facts.type)]
    : facts.category === "probation"
      ? UNTIL_OPENED
      : undefined;
  if (!rule || (rule.when && !rule.when(facts, reader))) return { asks: false };
  return { asks: true, leaves: rule.leaves === true, open: rule.open?.(facts) ?? null };
}
