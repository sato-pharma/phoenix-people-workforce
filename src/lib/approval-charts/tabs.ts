/**
 * The name of the approvals tab on every page that has an approval (owner, 25 Dec 2026: "in everything that have
 * approval, you will add another tab in the same page that called, for example, expenses approvals, vacation
 * approvals, and you will put a chart of how the approvals should be").
 *
 * Kept apart from the routes themselves (`routes.ts`) so a page's tab bar carries one word and not every route;
 * the routes and the drawing library load when somebody opens the tab.
 */
export const APPROVAL_CHART_TAB = {
  attendance_exceptions: "Exception approvals",
  attendance_disputes: "Dispute approvals",
  attendance_review: "Attendance approvals",
  coaching: "Coaching approvals",
  contracts: "Contract approvals",
  contracts_and_resignations: "Contract and resignation approvals",
  crm: "CRM approvals",
  daily_deductions: "Deduction approvals",
  deductions: "Deduction approvals",
  direct_orders: "Direct order approvals",
  disputes: "Dispute approvals",
  early_bird: "Early Bird approvals",
  excuses: "Excuse approvals",
  expenses: "Expenses approvals",
  hiring: "Hiring approvals",
  hr_form_prints: "Print approvals",
  hr_reports: "Report approvals",
  market_awareness: "Awareness approvals",
  marketing: "Marketing approvals",
  marketing_functions: "Marketing functions approvals",
  offers: "Offer approvals",
  on_hold: "On hold approvals",
  payroll: "Payroll approvals",
  payroll_batch: "Payroll approvals",
  pharmacy_links: "Mapping approvals",
  place_checks: "Place approvals",
  plans: "Plan approvals",
  probation: "Probation approvals",
  resignations: "Resignation approvals",
  vacation: "Vacation approvals",
  weekly_plans: "Plan approvals",
} as const;

export type ApprovalChartId = keyof typeof APPROVAL_CHART_TAB;
