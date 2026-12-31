// The photos HR held before people could upload their own (company photos). THIS REPOSITORY IS PUBLIC, so no picture of a
// person is ever a file in it: they live in the private "employee-photos" bucket under `company/<key>`, and this list
// says only which HR IDs have one. The address is answered by app/api/staff-photos/[key]/route.ts, to a signed-in person
// alone (owner, 31 December 2026). A new photo is an upload (employee-photo.ts), never a line here.
//
// CLIENT-SAFE: no Supabase import, so a screen can ask during its first render.

const COMPANY_PHOTO_KEYS: ReadonlySet<string> = new Set(
  `
  A1 A10 A12 A13 A16 A2 A3 A4 A7 A8 A9 AA AB ADMINHR AI0002 B1 B100 B104 B105 B106 B107 B108 B110 B111 B112
  B113 B115 B116 B117 B118 B119 B12 B120 B122 B124 B125 B126 B127 B128 B129 B13 B130 B131 B132 B133 B135 B136
  B137 B138 B139 B14 B140 B141 B142 B143 B144 B145 B146 B147 B148 B15 B151 B152 B153 B154 B155 B156 B157 B158
  B161 B162 B164 B166 B167 B168 B169 B170 B171 B172 B174 B175 B176 B177 B178 B179 B182 B183 B184 B185 B186
  B188 B189 B23 B25 B28 B3 B34 B40 B43 B5 B52 B55 B58 B59 B65 B7 B74 B76 B79 B82 B85 B91 B94 B95 B96 B97
  CN0001 OF0001 PD0001 PD0003 PD0004 PD0005
`
    .trim()
    .split(/\s+/),
);

/** The two dashboard portraits, kept beside the company photos and served by the same route. */
export const CEO_PORTRAIT_SRC = "/api/staff-photos/portrait-ceo";
export const SFE_PORTRAIT_SRC = "/api/staff-photos/portrait-sfe";
const PORTRAIT_KEYS: ReadonlySet<string> = new Set(["portrait-ceo", "portrait-sfe"]);

function normalizeProfileImageKey(value: string | null | undefined) {
  return String(value ?? "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

/** The key of this person's company photo, or null when HR holds none. */
export function companyPhotoKeyForHrId(hrId: string | null | undefined): string | null {
  const key = normalizeProfileImageKey(hrId);
  return COMPANY_PHOTO_KEYS.has(key) ? key : null;
}

/** Is this a picture the staff-photos route may give? Anything else in the bucket belongs to its own route. */
export function isCompanyPhotoKey(key: string): boolean {
  return COMPANY_PHOTO_KEYS.has(key) || PORTRAIT_KEYS.has(key);
}

export function employeeProfileImageForHrId(hrId: string | null | undefined) {
  const key = companyPhotoKeyForHrId(hrId);
  return key ? `/api/staff-photos/${key}` : null;
}
