/**
 * The one type and spacing for a detail in the rep's identity panel, shared by the server-drawn details and
 * the KPI month, which is a client control and has to sit in the same line as them.
 */
export const REP_FIELD_LABEL =
  "text-phx-sm font-semibold leading-none text-slate-500 @[78rem]:text-phx-base @[78rem]:leading-none";

/** A long value wraps between its words inside its own row or cell: never cut, and never broken inside a word. */
export const REP_FIELD_VALUE =
  "min-w-0 text-sm font-semibold leading-tight text-[#0b1f3a] @[78rem]:text-lg @[78rem]:leading-none";

/** Beside a rank: one row of 34px on a phone, a cell on a laptop. */
export const REP_FIELD_LINE =
  "grid min-h-[34px] grid-cols-[72px_minmax(0,1fr)] items-center @[40rem]:grid-cols-[112px_minmax(0,1fr)] @[78rem]:flex @[78rem]:min-h-0 @[78rem]:flex-col @[78rem]:items-start @[78rem]:gap-2.5";

/** With no rank: a cell in his one row of details. It never goes narrower than its longest word. */
export const REP_FIELD_OPEN_CELL = "flex min-w-min flex-col px-3 py-3 @[56rem]:flex-none @[56rem]:px-0";

/** With no rank: the KPI month, a line under that row on a phone and its last cell on a laptop. */
export const REP_FIELD_OPEN_LINE =
  "grid min-h-[40px] grid-cols-[84px_minmax(0,1fr)] items-center px-3 @[56rem]:flex @[56rem]:min-h-0 @[56rem]:flex-col @[56rem]:items-start @[56rem]:gap-2.5 @[56rem]:px-0";
