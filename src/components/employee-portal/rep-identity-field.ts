/**
 * The one type and spacing for a detail in the rep's identity panel, shared by the server-drawn details and
 * the KPI month, which is a client control and has to sit in the same line as them.
 */
export const REP_FIELD_LABEL =
  "text-phx-sm font-semibold leading-none text-slate-500 @[82rem]:text-phx-base @[82rem]:leading-none";

/**
 * A value is one line on a phone (owner, 25 Dec 2026: "fix reports to be never truncated, in one sentence").
 * One that does not fit beside its label goes under it, whole (REP_FIELD_LINE wraps); only a name wider than the
 * whole row would break, and then between its words.
 */
export const REP_FIELD_VALUE =
  "min-w-0 text-sm font-semibold leading-tight text-[#0b1f3a] @[82rem]:text-lg @[82rem]:leading-none";

/** The label's own width beside a rank, so every value starts on one edge. */
export const REP_FIELD_LINE_LABEL = `${REP_FIELD_LABEL} w-16 shrink-0 whitespace-nowrap @[82rem]:w-auto`;

/** Beside a rank: one row of 34px on a phone (taller when a value went under its label), a cell on a laptop. */
export const REP_FIELD_LINE =
  "flex min-h-[34px] flex-wrap content-center items-center gap-y-1.5 py-1.5 @[40rem]:grid @[40rem]:grid-cols-[112px_minmax(0,1fr)] @[82rem]:flex @[82rem]:min-h-0 @[82rem]:shrink-0 @[82rem]:flex-col @[82rem]:flex-nowrap @[82rem]:py-0 @[82rem]:items-start @[82rem]:gap-2.5";

/**
 * With no rank: a cell in his one row of details. A name too long to share the row takes the next one, whole.
 * Every cell draws the line on its left and above it, and the row clips the outer ones, so the lines stay right
 * wherever a cell lands.
 */
export const REP_FIELD_OPEN_CELL =
  "-ml-px -mt-px flex min-w-min grow flex-col border-l border-t border-slate-100 px-3 py-3 @[56rem]:m-0 @[56rem]:flex-none @[56rem]:border-0 @[56rem]:px-0";

/** With no rank: the KPI month, a line under that row on a phone and its last cell on a laptop. */
export const REP_FIELD_OPEN_LINE =
  "grid min-h-[40px] grid-cols-[84px_minmax(0,1fr)] items-center px-3 @[56rem]:flex @[56rem]:min-h-0 @[56rem]:flex-col @[56rem]:items-start @[56rem]:gap-2.5 @[56rem]:px-0";
