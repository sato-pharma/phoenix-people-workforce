// Phoenix Support — the assistant's guide mode: any question a medical rep asks about Phoenix. Pure: no I/O.
//
// THE OWNER'S WORDS (9 Dec 2026): train yourself on every module a medical rep has, "so the rep asks you anything:
// either you answer him, or you help him, or you guide him, and the last thing, you make him talk to Omar Gawish".
//
// WHAT CLAUDE IS HANDED. Only the guide pages the owner has APPROVED (guides.ts, `liveSupportGuides`), with his
// own edits laid over them (`renderSupportGuide`), for the pages a medical rep has in his menu
// (`SUPPORT_REP_GUIDE_KEYS`). A page that waits for his approval is never handed over, so the assistant can say
// nothing about a screen that he has not read first. What the pages cannot answer goes to Omar Gawish.

import type { SupportGuideFact } from "@/lib/support-bot/assistant";
import { liveSupportGuides, renderSupportGuide, type SupportGuideApprovals } from "@/lib/support-bot/guides";

/**
 * The guide pages about a medical rep's own screens, in the order of his menu. A manager's page (approving, a
 * team's figures, recruitment) and a Head Office page (excuses, the fingerprint report) are left out on purpose:
 * a rep sent one would look for a screen he does not have. The ROI Tracker has no page: its own name and its
 * address carry a word the bot never says, so a rep asking about it is handed to Omar Gawish.
 */
export const SUPPORT_REP_GUIDE_KEYS: readonly string[] = [
  // Signing in, a new joiner's first days
  "sign_in",
  "joiner_start",
  "joiner_leave",
  "joiner_help",
  // My Workspace
  "rep_command_center",
  "my_record",
  "rep_business_review",
  "rep_private_calendar",
  // Social
  "business_card",
  "email_signature",
  "milestones",
  "rep_spotlight",
  // Phoenix CRM and field work
  "crm_visit",
  "crm_list",
  "crm_plan",
  "rep_crm_focus_list",
  "rep_crm_calendar",
  "rep_crm_directory",
  "rep_crm_reports",
  "my_map",
  "daily_forecast",
  "rep_my_visits",
  "phoenix_ranks",
  // KPIs
  "kpis",
  // Sales data, performance, forecast and target
  "rep_source_of_sales",
  "weekly_sales",
  "rep_weekly_stock",
  "rep_sales_drilldown",
  "rep_area_direct_orders",
  "sales_vs_target",
  "monthly_closing",
  "rep_make_it_happen",
  "rep_targets",
  // Marketing and ROI
  "rep_customer_validation",
  // Expenses, leave, everything else
  "expense_submit",
  "leave_request",
  "leave_report",
  "rep_report_it",
  "hr_support_request",
];

/**
 * The approved pages a rep may be walked through, as Claude is shown them: the title, the page in English (the
 * owner's edit when he made one), and the page's address in Phoenix. Claude answers in the rep's language from
 * them. `link` builds the absolute address; a page with no address carries none.
 */
export function supportRepGuideFacts(approvals: SupportGuideApprovals, link: (path: string) => string | null): SupportGuideFact[] {
  const live = new Map(liveSupportGuides(approvals).map((guide) => [guide.key, guide]));
  return SUPPORT_REP_GUIDE_KEYS.flatMap((key) => {
    const guide = live.get(key);
    if (!guide) return [];
    const address = guide.path ? link(guide.path) : null;
    return [{ key: guide.key, link: address, page: renderSupportGuide(guide, "en", approvals, address), title: guide.title.en }];
  });
}
