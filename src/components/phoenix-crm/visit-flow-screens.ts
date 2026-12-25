/**
 * Phoenix CRM — every screen of Add visit, in ONE file the Visits tab loads after its day list.
 *
 * 🔴 WHY THIS FILE EXISTS (owner, 18 Dec 2026: "shrink the Visits page for weak signal"). The Visits tab
 * used to import these screens directly, so a rep opening Visits downloaded the whole visit-recording
 * flow — the log form, the camera, the customer picker, Add a pharmacy, the step form — before he saw
 * a single row of his day. Measured on the dev build that day: 41% of the Visits screen's code is here.
 * The tab now asks for this file the moment the day is on screen (`preloadVisitFlowScreens`), so the
 * list arrives first and the flow follows on the same signal, BEFORE he can need it. A rep who later
 * loses the signal in the field still logs the visit exactly as before: the file is already on his
 * phone, and the held-visit outbox is untouched (`preloadVisitOutboxEngine`).
 *
 * Re-exports only: every screen stays in its own file, and nothing here may be imported statically by
 * the Visits tab (`tests/phoenix-crm-visits-light-open.test.ts` holds that).
 */

export { AddPharmacyScreen } from "@/components/phoenix-crm/add-pharmacy";
export { OutOfListEntry } from "@/components/phoenix-crm/out-of-list-entry";
export { PharmacyDetailsScreen } from "@/components/phoenix-crm/pharmacy-details";
export { SignboardRetakeForm } from "@/components/phoenix-crm/signboard-retake-screen";
export { CrmStepFooter, CrmStepForm, CrmStepFrame } from "@/components/phoenix-crm/step-form";
export { customersFor, OutOfPlanReason, VisitCustomerPicker } from "@/components/phoenix-crm/visit-customer-picker";
export { VisitKindGate } from "@/components/phoenix-crm/visit-kind-gate";
export { VisitLogForm } from "@/components/phoenix-crm/visit-log-form";
export { VisitRecordingGate } from "@/components/phoenix-crm/visit-recording-gate";
export { saveDayActivity, UnplannedChoice, VisitStart } from "@/components/phoenix-crm/visit-start";
