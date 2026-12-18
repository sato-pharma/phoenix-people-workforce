/**
 * Phoenix CRM — every screen the List opens after a tap, in ONE file the List tab loads after the list.
 *
 * 🔴 WHY THIS FILE EXISTS (owner, 19 Dec 2026: "shrink the List"). The List tab used to import these
 * screens directly, so a rep opening his list downloaded the customer page, Validate with its camera,
 * the place and timetable editors, the grade, drop and request screens, the Super Admin's own screens
 * and the Requests cards before he saw one row. Measured on the dev build that day they were about a
 * third of the List's code. The tab now asks for this file the moment the list is on screen
 * (`preloadListFlowScreens`), so the list arrives first and these follow on the same signal, before he
 * can tap a row.
 *
 * Re-exports only: every screen stays in its own file, and nothing here may be imported statically by
 * the List tab (`tests/phoenix-crm-list-light-open.test.ts` holds that).
 */

export { AddPharmacyScreen } from "@/components/phoenix-crm/add-pharmacy";
export { AdminPhotoAskCard } from "@/components/phoenix-crm/admin-photo-ask-card";
export { AdminPhotoScreen } from "@/components/phoenix-crm/admin-photo-screen";
export { CustomerScreen } from "@/components/phoenix-crm/list-customer";
export {
  AddPlaceScreen,
  AddRequestScreen,
  DropScreen,
  EditDetailsScreen,
  EditPlaceScreen,
  GradeScreen,
  RestoreRequestScreen,
  SavedScreen,
  ValidateScreen,
} from "@/components/phoenix-crm/list-screens";
export { PharmacyDetailsScreen } from "@/components/phoenix-crm/pharmacy-details";
export { PlaceMoveScreen } from "@/components/phoenix-crm/place-move-screen";
export { RequestCard } from "@/components/phoenix-crm/request-card";
export { SeatInVenueScreen } from "@/components/phoenix-crm/seat-in-venue-screen";
export { SignboardRetakeScreen } from "@/components/phoenix-crm/signboard-retake-screen";
export { TrustedPointScreen } from "@/components/phoenix-crm/trusted-point-screen";
export { VenueTimetableScreen } from "@/components/phoenix-crm/venue-timetable-screen";
