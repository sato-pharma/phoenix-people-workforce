/**
 * Prospection — the places on the map as an Excel sheet (owner, 28 Dec 2026: "make prospection module able to export
 * xlsx", "make sure it follow the filter").
 *
 * 🔒 IT IS HANDED THE FILTERED LIST AND NEVER THE WHOLE ONE: what the screen leaves out is not in the file, and the line
 * under the title says which filter it was. It holds the open map's places alone, so no customer of ours can be in it,
 * and nothing is recorded about who took it.
 */

import type { ExportColumn, ExportRow } from "@/lib/export/table-workbook";
import { directionsUrl } from "@/lib/phoenix-crm/directions";
import { compareMyMapNames } from "@/lib/phoenix-crm/my-map-rules";
import { PROSPECT_KIND_LABEL, PROSPECT_KIND_ONE, PROSPECT_KINDS, releaseMonth, specialityText, type Prospect } from "@/lib/prospection/rules";
import type { ProspectKind } from "@/lib/prospection/open-places";

export type ProspectSheetFilter = {
  /** The kinds switched on. */
  kinds: ReadonlySet<ProspectKind>;
  /** What was typed in "Find a place", or empty. */
  search: string;
  /** The speciality choice, in the words the select shows. */
  speciality: string;
};

const COLUMNS: ReadonlyArray<ExportColumn & { key: "address" | "area" | "brick" | "kind" | "name" | "phone" | "speciality" }> = [
  { key: "kind", label: "Kind" },
  { key: "name", label: "Name" },
  { key: "speciality", label: "Speciality" },
  { key: "phone", label: "Phone", text: true },
  { key: "address", label: "Address" },
  { key: "brick", label: "Brick" },
  { key: "area", label: "Area" },
];

/** Wide enough for its longest value: a cell of this sheet does not wrap, and a word is never cut. */
function widthFor(column: ExportColumn, rows: readonly ExportRow[]): number {
  return Math.min(160, rows.reduce((most, row) => Math.max(most, String(row[column.key] ?? "").length), column.label.length) + 4);
}

export function prospectSheet(input: { filter: ProspectSheetFilter; places: readonly Prospect[]; release: string | null; where: string }) {
  const { filter, places, release, where } = input;
  const rows: ExportRow[] = [...places]
    .sort((left, right) => (left.area ?? "").localeCompare(right.area ?? "", "en") || PROSPECT_KINDS.indexOf(left.kind) - PROSPECT_KINDS.indexOf(right.kind) || compareMyMapNames(left.name, right.name))
    .map((place) => ({
      address: place.address,
      area: place.area,
      brick: place.brick,
      directions: directionsUrl(place),
      kind: PROSPECT_KIND_ONE[place.kind],
      name: place.name,
      phone: place.phone,
      speciality: specialityText(place) ?? "General hospital",
    }));
  // Whose area a place is in is said for a region alone, as on the screen.
  const columns: ExportColumn[] = [
    ...COLUMNS.filter((column) => column.key !== "area" || rows.some((row) => row.area)).map((column) => ({ ...column, width: widthFor(column, rows) })),
    { key: "directions", label: "Directions", link: "Open in Google Maps", width: 24 },
  ];
  const kinds = PROSPECT_KINDS.filter((kind) => filter.kinds.has(kind));
  const subtitle = [
    filter.speciality,
    kinds.length === PROSPECT_KINDS.length ? null : `Only: ${kinds.map((kind) => PROSPECT_KIND_LABEL[kind]).join(", ")}`,
    filter.search.trim() ? `Search: ${filter.search.trim()}` : null,
    "Call before you go",
    `© Overture Maps Foundation${release ? `, ${releaseMonth(release)}` : ""}`,
  ]
    .filter(Boolean)
    .join(" · ");
  return { columns, rows, sheetName: "Prospection", subtitle, title: `Prospection ${where}` };
}
