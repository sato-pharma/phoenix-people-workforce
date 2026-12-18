/**
 * Phoenix CRM — every screen the Team tab opens after a tap, in ONE file the tab loads after the team.
 *
 * 🔴 WHY THIS FILE EXISTS (owner, 19 Dec 2026: "Shrink the Team page"). The Team tab used to import these
 * directly, so a manager opening Team downloaded the whole plan board (a rep's week or month, opened
 * from a review row), the manager-plan sections, the double-visit inbox and the Administrator's
 * reversals before he saw his team. Measured on the dev build that day they were about 45% of the
 * tab's code, and on the low tablets the team's data arrived about 1.3 s before the page was usable.
 * The tab now asks for this file the moment the team is on screen (`preloadTeamFlowScreens`), so the
 * team arrives first and these follow on the same signal, before he can tap.
 *
 * Re-exports only: every screen stays in its own file, and nothing here may be imported statically by
 * the Team tab (`tests/phoenix-crm-team-light-open.test.ts` holds that).
 */

export { AdministratorReversalsPanel } from "@/components/phoenix-crm/administrator-reversals-panel";
export { ManagerOwnListSection, ManagerPlansSection } from "@/components/phoenix-crm/manager-plan-team";
export { PlanBoard } from "@/components/phoenix-crm/plan-board";
export { VisitAskInbox } from "@/components/phoenix-crm/visit-asks";
