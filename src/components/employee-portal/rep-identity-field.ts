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

/**
 * ZEBRA (owner, 25 Dec 2026: "make it zebra table"): every second detail is tinted, as a row on a phone and as a
 * column on a laptop. The tint replaces the thin lines between the details; the two are never drawn together.
 */
const REP_FIELD_ZEBRA = "even:bg-slate-100";

/** The label's own width beside a rank, so every value starts on one edge. */
export const REP_FIELD_LINE_LABEL = `${REP_FIELD_LABEL} w-16 shrink-0 whitespace-nowrap @[82rem]:w-auto`;

/** Beside a rank: one row of 34px on a phone (taller when a value went under its label), a cell on a laptop. */
export const REP_FIELD_LINE =
  `flex min-h-[34px] flex-wrap content-center items-center gap-y-1.5 px-4 py-1.5 @[40rem]:grid @[40rem]:grid-cols-[112px_minmax(0,1fr)] @[40rem]:px-6 @[82rem]:flex @[82rem]:shrink-0 @[82rem]:flex-col @[82rem]:flex-nowrap @[82rem]:items-start @[82rem]:justify-center @[82rem]:gap-2.5 @[82rem]:py-0 ${REP_FIELD_ZEBRA}`;

/** With no rank: the same table over the whole width on a phone, and one row of cells on a laptop. */
export const REP_FIELD_OPEN_LINE =
  `grid min-h-[34px] grid-cols-[84px_minmax(0,1fr)] items-center px-4 py-1.5 @[40rem]:grid-cols-[112px_minmax(0,1fr)] @[40rem]:px-6 @[56rem]:flex @[56rem]:shrink-0 @[56rem]:flex-col @[56rem]:items-start @[56rem]:justify-center @[56rem]:gap-2.5 @[56rem]:py-0 ${REP_FIELD_ZEBRA}`;
