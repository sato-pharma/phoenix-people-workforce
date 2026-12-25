/**
 * Phoenix CRM — the List tab's light half: where the list is read, what its screens are called, and the
 * one sentence the board prints for a customer's places.
 *
 * 🔴 WHY THIS FILE EXISTS (owner, 19 Dec 2026: "shrink the List"). These lived in `list-screens.tsx`,
 * beside Validate, Add a place, the grade and drop screens and everything they import (the camera, the
 * place editor, the timetable editor, the name fields). The List tab and the board needed only these
 * few lines, so a rep on a weak signal downloaded every screen of the List before his list answered a
 * tap. Keep this file free of components: it is what the list's first download is allowed to carry.
 * `list-screens.tsx` re-exports all of it, so its importers did not change.
 */

import { crmUrl } from "@/components/phoenix-crm/api";
import type { CapturedPhoto } from "@/components/phoenix-crm/live-photo-capture";
import { placeName } from "@/components/phoenix-crm/labels";
import type { PlaceDraftState } from "@/components/phoenix-crm/place-editor";
import type { SeatedDraftState } from "@/components/phoenix-crm/shared-place-screens";
import type { NoteTone } from "@/components/phoenix-crm/ui";
import type { ScheduleHeldBecause } from "@/lib/phoenix-crm/schedule-rules";
import { receivingDaysLabel } from "@/lib/phoenix-crm/timings";
import type { PhoenixCrmListType } from "@/lib/phoenix-crm/types";
import type { ListCustomer, TerritoryListView } from "@/lib/phoenix-crm/view-types";
import type { ProspectHandOff } from "@/lib/prospection/hand-off";

export type ListNotice = { tone: NoteTone; title: string; message?: string | null };

/**
 * A place just saved with a live photo: a customer validated onto the list, a new customer waiting
 * outside it for the district manager and SFE, or another clinic added to a customer.
 */
export type SavedPlace = {
  /**
   * `checking`: saved, and the system is checking the place against Google Maps (2026-10-03).
   * `venue_pending`: seated in a polyclinic that is not confirmed yet (2026-10-14) — on his list and
   * visited like any other, counted in the KPIs once the polyclinic is confirmed.
   */
  kind: "validated" | "waiting" | "added" | "checking" | "venue_pending";
  customerId: string;
  customerName: string;
  listType: PhoenixCrmListType;
  /**
   * Why the TIMETABLE scanner held a seating (owner, 2026-10-17: "tell the rep that the dr name is not
   * in the timetable so held for admin approval"). His ruling for this one photograph; every other
   * hold still reads as the system checking.
   */
  heldBecause?: ScheduleHeldBecause | null;
};

/** Where the List tab is. Only the screen that took a photo holds it, and "saved" hands it on. */
export type ListScreen =
  | { name: "home" }
  | { name: "customer"; customerId: string }
  | { name: "validate"; contactCrmId: number }
  /** A customer the SFE loaded from a sheet: on the list, not validated, and in iReports360 nowhere. */
  | { name: "validate-listed"; customerId: string }
  /** `prospect`: opened from a place of Prospection's map (`src/lib/prospection/hand-off.ts`). */
  | { name: "new"; prospect?: ProspectHandOff | null }
  /** A pharmacy added by its name, with no photo and no approval (owner, 2026-10-03). */
  | { name: "add-pharmacy" }
  /** A pharmacy's own location and its responsible person's phone, both optional (owner, 2026-10-09). */
  | { name: "pharmacy-details"; customerId: string }
  | { name: "restore"; customerId: string; from: "customer" | "list" }
  | { name: "add-request"; customerId: string }
  /**
   * Another clinic for a customer already on the list. `draft` carries a clinic entered on Add new
   * customer, `seated` a seating entered there — never both, because the screen it came from offered
   * one door or the other.
   */
  | { name: "add-place"; customerId: string; draft: PlaceDraftState | null; seated?: SeatedDraftState | null }
  | { name: "edit-place"; customerId: string; placeId: string }
  /** A new signboard photo for a place the system sent back to its rep (2026-10-18). */
  | { name: "retake-signboard"; customerId: string; placeId: string }
  | { name: "move-place"; customerId: string; placeId: string }
  /** The Super Admin moves several standalone customers into one validated polyclinic (owner, 2026-10-10). */
  | { name: "seat-in-venue"; customerId: string }
  /** The Super Admin validates a customer on the point the reps' readings agree on (owner, 2026-11-10). */
  | { name: "trusted-point"; customerId: string }
  | { name: "admin-photo"; customerId: string }
  /** A polyclinic's timetable photographed on its own, from the page of a customer waiting for it. */
  | { name: "venue-timetable"; customerId: string; sharedPlaceId: string; mode?: "add" | "replace" }
  | { name: "grade"; customerId: string }
  | { name: "edit-details"; customerId: string }
  | { name: "drop"; customerId: string | null; contactCrmId: number | null }
  // 🔴 `photo` IS NULL ON A REUSED TIMETABLE (owner, 2026-10-10: one timetable for the whole
  // building). From the second doctor behind a door onwards nothing is photographed at the save, so
  // there is no capture to name on the saved screen.
  | { name: "saved"; saved: SavedPlace; photo: CapturedPhoto | null };

/** What every List screen reads. */
export type ListScreenBase = {
  cairoToday: string;
  /** A read of the list is on its way, so a customer missing now may arrive with it. */
  refreshing: boolean;
  seatId: string;
  test: boolean;
  view: TerritoryListView;
  /** Put a list read while checking a save straight on screen. */
  onView: (next: TerritoryListView) => void;
  reload: () => void;
};

export function listUrl(seatId: string, test: boolean): string {
  return crmUrl("/api/phoenix-crm/list", { seatId, test });
}

/**
 * The same seat's list as the Reps List / My List board holds it — grouped by brick, with the
 * AM · PM · Pharmacies breakdown and this month's activity on each row.
 *
 * It is a SECOND read of the same territory, not a replacement for `listUrl`: the CRM list carries
 * what a rep can act on (places, timings, pending validations, requests), the board carries how the
 * list is shaped (bricks, coverage, who has not been visited). The two are joined on screen by the
 * contact's CRM id. `month` is left off unless a month is being chosen, so the server picks the
 * current one in Cairo rather than the browser's idea of today.
 */
export function listBoardUrl(seatId: string, test: boolean, month?: string): string {
  return crmUrl("/api/phoenix-crm/list/board", { month, seatId, test });
}

/** "Evening clinic: Sat, Mon, Tue · Al Salam Hospital: Sun" — each place and the days it receives. */
export function placesDaysText(customer: Pick<ListCustomer, "places">): string {
  if (customer.places.length === 0) return "No place on the list";
  return customer.places
    .map((place, index) => `${placeName(place, index)}: ${receivingDaysLabel(place.timings) || "no normal days"}`)
    .join(" · ");
}
