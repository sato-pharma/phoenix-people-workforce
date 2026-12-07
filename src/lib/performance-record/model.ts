/**
 * Performance Record — what the record is built FROM, and what it prints.
 *
 * Two shapes, on purpose:
 *
 *   - `PerformanceRecordInputs` is the figures as the system holds them, read by `load.ts` through
 *     the source screens' own domain functions (the published Monthly Closing, the KPI board, the
 *     Phoenix CRM visit readers, the expense claims, the probation case). Nothing in it is worded.
 *   - `PerformanceRecordView` is the finished paper: every sentence, figure and heading as it
 *     prints. `build.ts` turns the first into the second and is PURE, so the wording rules are
 *     tested without a database, and `document.ts` only lays the view out.
 *
 * A section the system could not read is `null` in the inputs and is NAMED on the paper as not
 * read. It never prints as a zero.
 */

/** The two levels the record is written for (owner, 6 December 2026): a district or a line. */
export type PerformanceRecordLevel = "district" | "national";

/** One row of the screen's picker: a manager a record can be written about. */
export type PerformanceRecordSubject = {
  hrId: string;
  name: string;
  jobTitle: string | null;
  level: PerformanceRecordLevel;
  lineName: string | null;
  /** The district as the directory names it. Null for a national manager. */
  districtName: string | null;
  /** The hiring date, which the screen offers as the start of the period. */
  hireDate: string | null;
};

export type RecordSubject = {
  hrId: string;
  /** The short name the app shows everywhere. */
  name: string;
  /** The full legal name on the employee record. */
  fullName: string;
  jobTitle: string;
  level: PerformanceRecordLevel;
  lineName: string | null;
  /** The district as the seat tree names it ("Alex-BHR"). Null for a national manager. */
  districtName: string | null;
  gender: string | null;
  hireDate: string | null;
  managerName: string | null;
  /** The manager's role in words ("Regional Manager"). */
  managerRole: string | null;
  probationEndDate: string | null;
};

/** One published month of the subject's sales beside the comparison it is read against. */
export type RecordSalesMonth = {
  /** `YYYY-MM`. */
  period: string;
  sales: number;
  target: number;
  compareSales: number;
  compareTarget: number;
  /** The districts of the comparison that sold in the month and carry no target for it, by name. */
  compareDistrictsWithoutTarget: string[];
};

/** One row of "by territory": a rep's territory for a district, a district for a line. */
export type RecordSalesUnit = {
  key: string;
  name: string;
  holderHrId: string | null;
  holderName: string | null;
  holderGender: string | null;
  /** The day the holder took the seat, when that is inside the period. */
  holderSince: string | null;
  /** The day the seat fell empty, when nobody holds it at the end of the period. */
  vacantSince: string | null;
  /** True for a line's "Others" sales: printed so the rows add up, and never counted as a district. */
  bucket?: boolean;
  byPeriod: Record<string, { sales: number; target: number }>;
};

export type RecordSales = {
  /** The months before the period that the paper prints as a baseline, oldest first. */
  baseline: RecordSalesMonth[];
  /** The published months of the period, oldest first. */
  months: RecordSalesMonth[];
  units: RecordSalesUnit[];
  /** Product families over the period's months, largest target first. */
  products: Array<{ name: string; sales: number; target: number }>;
};

export type RecordKpiPeer = {
  hrId: string;
  name: string;
  hireDate: string | null;
  overallPct: number | null;
  coveragePct: number | null;
  frequencyPct: number | null;
  amAttainmentPct: number | null;
  pmAttainmentPct: number | null;
  amRate: number | null;
  pmRate: number | null;
};

export type RecordCustomerRow = {
  name: string;
  /** What stands beside the name: a territory, or "first month". */
  note: string | null;
  planned: number;
  visited: number;
};

export type RecordKpiMonth = {
  /** `YYYY-MM`. */
  month: string;
  /** Every manager of the subject's level on the board that month, the subject included. */
  peers: RecordKpiPeer[];
  customers: RecordCustomerRow[];
  /** The line (for a district) or every line (for a national manager), customer by customer. */
  compare: { planned: number; visited: number } | null;
};

export type RecordVisitPartner = {
  hrId: string | null;
  name: string;
  gender: string | null;
  count: number;
  hireDate: string | null;
  /** Set when the person has left the company. */
  lastWorkingDate: string | null;
};

export type RecordDoubleVisits = {
  total: number;
  days: number;
  workingDays: number;
  morning: number;
  evening: number;
  pharmacy: number;
  partners: RecordVisitPartner[];
  /** The same count for every other manager of the same line and level, for the fair-reading note. */
  peerTotals: number[];
};

export type RecordOwnVisits = { visits: number; days: number; morning: number; evening: number; pharmacy: number };

export type RecordClaim = {
  /** The day of the trip or meeting. */
  date: string;
  status: "approved" | "rejected" | "pending";
  claimed: number;
  approved: number | null;
};

export type RecordProbation = {
  endDate: string | null;
  feedbackCount: number;
  decision: string | null;
  decidedOn: string | null;
};

export type RecordPlanKept = { pct: number | null; peerPcts: number[] };

export type RecordTeam = {
  /** Reps under the subject who are employed on the last day of the period. */
  reps: number;
  /** Rep territories of a district; districts of a line. */
  units: number;
  /** People under the subject whose last working day falls inside the period. */
  leavers: Array<{ name: string; lastWorkingDate: string }>;
};

export type PerformanceRecordInputs = {
  subject: RecordSubject;
  fromIso: string;
  toIso: string;
  /** The Cairo day the record was read. */
  readOnIso: string;
  team: RecordTeam;
  /** What the sales are compared with, in words: "Pedia line", "all lines". */
  compareLabel: string;
  sales: RecordSales | null;
  /** The complete months of the period on the KPI board, oldest first; at most the last two. */
  kpiMonths: RecordKpiMonth[] | null;
  doubleVisits: RecordDoubleVisits | null;
  ownVisits: RecordOwnVisits | null;
  /** Days the system marked as worked in the afternoon only, and how many were charged. */
  morningFlags: { dates: string[]; charged: number } | null;
  claims: RecordClaim[] | null;
  probation: RecordProbation | null;
  planKept: RecordPlanKept | null;
};

// ── The paper ───────────────────────────────────────────────────────────────────────────────

/** A sentence that may carry `**strong**` runs; the renderer escapes it and bolds those runs. */
export type RichText = string;

export type RecordStat = { figure: string; small: string | null; label: string; detail?: string | null };

export type RecordSalesView = {
  heading: string;
  compareHead: string;
  /** The first column's head: "Month, 2026", or plain "Month" when the rows cross a year. */
  monthHead: string;
  rows: Array<{
    month: string;
    tag: string;
    before: boolean;
    sales: string;
    target: string;
    reached: string;
    /** 0–100, the length of the row's bar. */
    bar: number;
    compare: string;
  }>;
  total: { label: string; sales: string; target: string; reached: string };
  note: RichText | null;
  fine: string | null;
};

export type RecordUnitsView = {
  heading: string;
  /** What the running foot calls this section: "Territories" for a district, "Districts" for a line. */
  footLabel: string;
  firstHead: string;
  monthHeads: string[];
  ofTargetHead: string;
  changeHead: string;
  rows: Array<{ name: string; holder: string; values: string[]; ofTarget: string; change: string }>;
  total: { label: string; values: string[]; ofTarget: string; change: string };
  note: RichText | null;
};

export type RecordKpiView = {
  heading: string;
  /** One or two month names, oldest first. */
  monthHeads: string[];
  middleHead: string;
  rows: Array<{ measure: string; cells: Array<{ value: string; rank: string }>; middle: string }>;
  note: RichText | null;
};

export type RecordCustomersView = {
  heading: string;
  firstHead: string;
  rows: Array<{ name: string; note: string; planned: string; visited: string; notVisited: string; pct: string }>;
  total: { label: string; planned: string; visited: string; notVisited: string; pct: string };
  note: RichText | null;
  fine: string | null;
};

export type RecordDoubleVisitsView = {
  heading: string;
  stats: RecordStat[];
  /** The head over the bars: "Share of all their double visits", in the subject's own pronoun. */
  shareHead: string;
  rows: Array<{ name: string; named: boolean; count: string; share: string; bar: number; lead: boolean }>;
  total: { label: string; count: string };
  note: RichText | null;
  fine: string | null;
};

export type PerformanceRecordView = {
  /** The browser title and the PDF's own title. */
  title: string;
  /** The download's file name, without a folder. */
  fileName: string;
  mastheadTitle: string;
  mastheadSubtitle: string;
  eyebrow: string;
  heading: string;
  name: string;
  lead: string;
  facts: Array<{ label: string; value: string }>;
  stats: RecordStat[];
  inShort: Array<{ label: string; text: string }>;
  sales: RecordSalesView | null;
  products: { heading: string; cells: RecordStat[] } | null;
  units: RecordUnitsView | null;
  kpis: RecordKpiView | null;
  customers: RecordCustomersView | null;
  doubleVisits: RecordDoubleVisitsView | null;
  records: { heading: string; rows: Array<{ label: string; text: string }> } | null;
  fairness: string[];
  /** Sections the system could not read, each in plain words. Printed, never hidden. */
  notRead: string[];
  sources: string;
};
