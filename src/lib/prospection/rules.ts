/**
 * Prospection — the places of the open map in one rep's own area that are on none of our reps' lists (owner, 25 Dec 2026:
 * "when the rep open prospection, he have a map, and this map show the doctors … so he can prospect them when he is
 * new"). What the screen and the server share; who becomes a pin is decided in `match.ts`.
 *
 * 🔒 OPEN MAP ONLY, AND NOBODY WE ALREADY HAVE (the same day: "I don't want the validated doctors. I want the doctors
 * not in our reps list"). No customer of ours is ever a pin. The lists of every line in that area are read for one
 * thing: to leave out whoever is on any of them.
 *
 * 🔴 IT WATCHES NOBODY. Nothing is stored about who opened it, what he tapped or where he stood.
 */

import { MY_MAP_LAYER_COLOUR } from "@/lib/phoenix-crm/my-map-rules";
import type { ProspectKind, ProspectSpeciality } from "@/lib/prospection/open-places";

export const PROSPECT_KINDS: readonly ProspectKind[] = ["hospital", "clinic", "doctor"];
export const PROSPECT_KIND_LABEL: Record<ProspectKind, string> = { clinic: "Clinics and medical centres", doctor: "Doctors", hospital: "Hospitals" };
export const PROSPECT_KIND_ONE: Record<ProspectKind, string> = { clinic: "Clinic or medical centre", doctor: "Doctor", hospital: "Hospital" };
/** My map's own colours, so orange is a hospital and blue a doctor on both; a clinic is neither, and green is a pharmacy. */
export const PROSPECT_KIND_COLOUR: Record<ProspectKind, string> = { clinic: "#86198f", doctor: MY_MAP_LAYER_COLOUR.PM, hospital: MY_MAP_LAYER_COLOUR.AM };

/** What each line's reps visit, read from their validated lists on 25 Dec 2026: every speciality with ten or more. */
export const LINE_SPECIALITIES: Readonly<Record<string, readonly ProspectSpeciality[]>> = {
  anti_infective: ["Internal Medicine", "ENT", "Neurology", "Urology", "Chest", "General Surgery", "General Practitioner", "Vascular Surgery", "Gastroenterologist"],
  cns: ["Internal Medicine", "Neurology", "ENT", "Chest", "Psychiatry", "Neuro Surgery", "General Practitioner", "Neuropedia", "Gastroenterologist", "Cardiology"],
  pedia: ["Pediatrics", "ENT", "Internal Medicine", "Chest", "General Practitioner", "Gastroenterologist", "NICU", "Neuropedia"],
};

export type ProspectRow = {
  address: string | null;
  id: string;
  kind: ProspectKind;
  lat: number;
  lon: number;
  name: string;
  phone: string | null;
  release: string;
  speciality: ProspectSpeciality | null;
};

export type Prospect = Omit<ProspectRow, "release"> & {
  brick: string | null;
  /** His line visits this speciality, or the map does not say which it is. A hospital always fits. */
  fits: boolean;
};

export type ProspectTerritory = { line: string | null; name: string; people: string; seatId: string };

export type ProspectionView = {
  lineName: string | null;
  /** Places of the open map left out because one of our reps already has them. */
  onOurLists: number;
  places: Prospect[];
  /** The map's release day, for the credit under it. */
  release: string | null;
  scope: "manager" | "rep";
  seatId: string | null;
  territories: ProspectTerritory[];
  /** Why there is nothing to draw, in words. */
  unavailable: "map" | "no_area" | "no_territory" | null;
};

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "December 2026" from the map's release, "2026-12-16.0". */
export function releaseMonth(release: string): string {
  const [year, month] = release.split("-");
  return `${MONTHS[Number(month) - 1] ?? month} ${year}`;
}

/** "0127 990 2206" and "02 3303 3338": the number in groups a person can read aloud. */
export function phoneText(phone: string): string {
  if (/^01\d{9}$/.test(phone)) return `${phone.slice(0, 4)} ${phone.slice(4, 7)} ${phone.slice(7)}`;
  if (/^0[23]\d+$/.test(phone)) return `${phone.slice(0, 2)} ${phone.slice(2, 6)} ${phone.slice(6)}`.trim();
  return `${phone.slice(0, 3)} ${phone.slice(3)}`;
}
