// EPDA's two books by code. A leaf of its own, so a screen can ask which is which without loading the
// workbook reader epda-combined.ts sits on.

export const EPDA_BULK_CODE = "EP-BK";
export const EPDA_PHARMACIES_CODE = "EP-PHS";
export type EpdaSectorCode = typeof EPDA_BULK_CODE | typeof EPDA_PHARMACIES_CODE;
