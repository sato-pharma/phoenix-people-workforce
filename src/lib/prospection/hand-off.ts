/**
 * Prospection → the List's "Add new customer": a place of the free map handed over by the "Add to my List" button, so the
 * rep at the door does not type the name again (owner, 25 Dec 2026: "Add that button").
 *
 * 🔴 IT OPENS THE FORM, IT FILES NOTHING. He is still added at the door, with the live photo of the sign, and every box
 * filled here stays his to change.
 *
 * 🔴 THE ADDRESS CARRIES THE MAP'S OWN ID AND NOTHING ELSE. The name waits in this tab's own storage, goes nowhere, and is
 * dropped the moment the form is left, so a reload or a shared link opens the List as it always did.
 */

import { PHOENIX_CRM_PORTAL_BASE, phoenixCrmModulePath } from "@/lib/phoenix-crm/modules";
import type { ProspectKind, ProspectSpeciality } from "@/lib/prospection/open-places";

export type ProspectHandOff = {
  id: string;
  kind: ProspectKind;
  name: string;
  /** The territory whose map he was reading: the List opens on the same one. */
  seatId: string;
  speciality: ProspectSpeciality | null;
};

export const PROSPECT_ADD_PARAM = "prospect";
export const PROSPECT_ADD_KEY = "phx.prospection.add-to-list";

export function prospectAddHref(id: string): string {
  return `${phoenixCrmModulePath(PHOENIX_CRM_PORTAL_BASE, "list")}?${PROSPECT_ADD_PARAM}=${encodeURIComponent(id)}`;
}

export function writeProspectHandOff({ id, kind, name, seatId, speciality }: ProspectHandOff): string {
  return JSON.stringify({ id, kind, name, seatId, speciality });
}

/** What was handed over, when it is the place this address names; null for anything else, old or broken. */
export function readProspectHandOff(raw: string | null, id: string | null): ProspectHandOff | null {
  if (!raw || !id) return null;
  try {
    const held = JSON.parse(raw) as Partial<ProspectHandOff> | null;
    if (!held || held.id !== id || typeof held.name !== "string" || typeof held.seatId !== "string") return null;
    if (held.kind !== "clinic" && held.kind !== "doctor" && held.kind !== "hospital") return null;
    return { id, kind: held.kind, name: held.name, seatId: held.seatId, speciality: typeof held.speciality === "string" ? held.speciality : null };
  } catch {
    return null;
  }
}
