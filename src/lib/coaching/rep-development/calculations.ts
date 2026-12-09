// REP DEVELOPMENT — EVERY FIGURE OF THE THREE FORMS, each one the paper's own rule (Salma Labib's
// three forms, owner 9 Dec 2026). PURE: no database, no clock. The screens, the service and the
// tests all call these, so the number a District Manager sees while he fills a form is the number
// that is stored and the number the Team TNA counts.
// Pinned by tests/rep-development-calculations.test.ts.

import {
  appraisalAchievementBands,
  appraisalCompetencies,
  appraisalComplianceItems,
  appraisalFinalRatings,
  appraisalKpiSources,
  appraisalKpis,
  competencies,
  competencyDiscussionPoints,
  competencyPriorities,
  fieldCoachingSections,
  teamTnaPriorities,
  type AppraisalKpiKey,
  type CompetencyDiscussionPoint,
  type CompetencyGroup,
  type CompetencyPriority,
  type TeamTnaPriority,
} from "@/lib/coaching/rep-development/vocabulary";

export type RatingMap = Record<string, number>;
export type TextMap = Record<string, string>;

function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

function mean(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/** Keep only whole 1–4 ratings for known keys. Anything else is dropped, never guessed. */
export function normalizeRatings(input: unknown, allowedKeys: ReadonlySet<string>): RatingMap {
  const ratings: RatingMap = {};
  if (!input || typeof input !== "object" || Array.isArray(input)) return ratings;
  for (const [key, raw] of Object.entries(input as Record<string, unknown>)) {
    if (!allowedKeys.has(key)) continue;
    const value = typeof raw === "number" ? raw : Number.NaN;
    if (Number.isInteger(value) && value >= 1 && value <= 4) ratings[key] = value;
  }
  return ratings;
}

/** Keep trimmed text for known keys, each cut at `maxLength`. Empty text is left out. */
export function normalizeTexts(input: unknown, allowedKeys: ReadonlySet<string>, maxLength: number): TextMap {
  const texts: TextMap = {};
  if (!input || typeof input !== "object" || Array.isArray(input)) return texts;
  for (const [key, raw] of Object.entries(input as Record<string, unknown>)) {
    if (!allowedKeys.has(key) || typeof raw !== "string") continue;
    const text = raw.trim().slice(0, maxLength);
    if (text) texts[key] = text;
  }
  return texts;
}

export function formatScore(value: number | null | undefined, digits = 2): string {
  return value === null || value === undefined || !Number.isFinite(value) ? "" : value.toFixed(digits);
}

// ─── 1. Field Coaching Report ─────────────────────────────────────────────────

export const fieldCoachingSkillKeys: ReadonlySet<string> = new Set(
  fieldCoachingSections.flatMap((section) => section.skills.map((skill) => skill.key)),
);

export type FieldCoachingSectionAverage = { key: string; average: number | null; rated: number; total: number };

export type FieldCoachingSummary = {
  sections: FieldCoachingSectionAverage[];
  /** The average of every rated skill. A skill left on N/O is in no average. */
  overallAverage: number | null;
  /** The paper's "Overall level": the overall average to the nearest whole level, 1 to 4. */
  overallLevel: number | null;
  rated: number;
  total: number;
};

/**
 * Section averages and the overall average. "N/O = Not observed during this visit" is a skill with no
 * score: it is left out of its section's average and of the overall one, so a visit that showed four
 * skills is averaged over four, never over twenty-five.
 */
export function summarizeFieldCoaching(scores: RatingMap): FieldCoachingSummary {
  const all: number[] = [];
  const sections = fieldCoachingSections.map((section) => {
    const rated = section.skills.map((skill) => scores[skill.key]).filter((value): value is number => typeof value === "number");
    all.push(...rated);
    const average = mean(rated);
    return { average: average === null ? null : round(average, 2), key: section.key, rated: rated.length, total: section.skills.length };
  });
  const overall = mean(all);
  return {
    overallAverage: overall === null ? null : round(overall, 2),
    overallLevel: overall === null ? null : Math.min(4, Math.max(1, Math.round(overall))),
    rated: all.length,
    sections,
    total: fieldCoachingSkillKeys.size,
  };
}

/** The average of several reports' overall averages and section averages — the evidence a rater reads. */
export function averageFieldCoachingSummaries(summaries: readonly FieldCoachingSummary[]): {
  count: number;
  overallAverage: number | null;
  sections: Array<{ key: string; average: number | null }>;
} {
  const overall = mean(summaries.map((summary) => summary.overallAverage).filter((value): value is number => value !== null));
  return {
    count: summaries.length,
    overallAverage: overall === null ? null : round(overall, 2),
    sections: fieldCoachingSections.map((section) => {
      const values = summaries
        .map((summary) => summary.sections.find((entry) => entry.key === section.key)?.average ?? null)
        .filter((value): value is number => value !== null);
      const average = mean(values);
      return { average: average === null ? null : round(average, 2), key: section.key };
    }),
  };
}

// ─── 2. MR Competency Survey ──────────────────────────────────────────────────

export const competencyIds: ReadonlySet<string> = new Set(competencies.map((competency) => competency.id));

/** "Gap: Target level - DM rating (0 if at or above target)." Null until the District Manager rates. */
export function competencyGap(target: number, managerRating: number | null | undefined): number | null {
  if (typeof managerRating !== "number") return null;
  return Math.max(0, target - managerRating);
}

/** "Priority: High = 2+ levels below target | Medium = 1 below | Met = at or above." */
export function competencyPriority(gap: number | null): CompetencyPriority | null {
  if (gap === null) return null;
  if (gap >= 2) return competencyPriorities.high;
  if (gap >= 1) return competencyPriorities.medium;
  return competencyPriorities.met;
}

/**
 * "Self vs DM: a difference of 2 or more either way is a discussion point: +2 = blind spot,
 * -2 = low confidence." The difference is Self − DM.
 */
export function competencyDiscussionPoint(
  selfRating: number | null | undefined,
  managerRating: number | null | undefined,
): CompetencyDiscussionPoint | null {
  if (typeof selfRating !== "number" || typeof managerRating !== "number") return null;
  const difference = selfRating - managerRating;
  if (difference >= 2) return competencyDiscussionPoints.blindSpot;
  if (difference <= -2) return competencyDiscussionPoints.lowConfidence;
  return null;
}

export type CompetencyRow = {
  id: string;
  group: CompetencyGroup;
  target: number;
  self: number | null;
  manager: number | null;
  gap: number | null;
  priority: CompetencyPriority | null;
  discussionPoint: CompetencyDiscussionPoint | null;
};

export type CompetencySummary = {
  rows: CompetencyRow[];
  technicalAverage: { self: number | null; manager: number | null };
  behavioralAverage: { self: number | null; manager: number | null };
  highPriorityGaps: number;
  mediumPriorityGaps: number;
  selfVsManagerGaps: number;
};

/** The first year these forms exist for (the tables' own check). */
export const REP_DEVELOPMENT_FIRST_YEAR = 2026;

/** The years a form may be opened for: every year since the first one, oldest first. A kept record is never out of reach. PURE. */
export function repDevelopmentYears(todayIso: string): number[] {
  const current = Number(todayIso.slice(0, 4));
  const years: number[] = [];
  for (let year = REP_DEVELOPMENT_FIRST_YEAR; year <= current; year += 1) years.push(year);
  return years;
}

export function summarizeCompetencySurvey(selfRatings: RatingMap, managerRatings: RatingMap): CompetencySummary {
  const rows: CompetencyRow[] = competencies.map((competency) => {
    const self = selfRatings[competency.id] ?? null;
    const manager = managerRatings[competency.id] ?? null;
    const gap = competencyGap(competency.target, manager);
    return {
      discussionPoint: competencyDiscussionPoint(self, manager),
      gap,
      group: competency.group,
      id: competency.id,
      manager,
      priority: competencyPriority(gap),
      self,
      target: competency.target,
    };
  });
  const averageOf = (group: CompetencyGroup, pick: (row: CompetencyRow) => number | null) => {
    const average = mean(rows.filter((row) => row.group === group).map(pick).filter((value): value is number => value !== null));
    return average === null ? null : round(average, 2);
  };
  return {
    behavioralAverage: { manager: averageOf("behavioral", (row) => row.manager), self: averageOf("behavioral", (row) => row.self) },
    highPriorityGaps: rows.filter((row) => row.priority === competencyPriorities.high).length,
    mediumPriorityGaps: rows.filter((row) => row.priority === competencyPriorities.medium).length,
    rows,
    selfVsManagerGaps: rows.filter((row) => row.discussionPoint !== null).length,
    technicalAverage: { manager: averageOf("technical", (row) => row.manager), self: averageOf("technical", (row) => row.self) },
  };
}

/** True when every competency carries a rating. A survey is handed in whole, never in part. */
export function competencyRatingsComplete(ratings: RatingMap): boolean {
  return competencies.every((competency) => typeof ratings[competency.id] === "number");
}

export type TeamTnaRow = {
  id: string;
  target: number;
  repsRated: number;
  teamAverage: number | null;
  belowTarget: number;
  /** below target ÷ reps rated, 0 to 100. Null when nobody is rated yet. */
  percentBelow: number | null;
  priority: TeamTnaPriority;
};

/**
 * The paper's last page. "Below target = rating lower than the target level. % below = below target
 * / reps rated." "Team priority: High = 50%+ of reps below target | Medium = 25-49% | Low = under 25%."
 */
export function buildTeamTna(managerRatingsByRep: readonly RatingMap[]): TeamTnaRow[] {
  return competencies.map((competency) => {
    const ratings = managerRatingsByRep
      .map((entry) => entry[competency.id])
      .filter((value): value is number => typeof value === "number");
    const belowTarget = ratings.filter((value) => value < competency.target).length;
    const average = mean(ratings);
    const percentBelow = ratings.length === 0 ? null : round((belowTarget / ratings.length) * 100, 1);
    let priority: TeamTnaPriority = teamTnaPriorities.noData;
    if (percentBelow !== null) {
      priority = percentBelow >= 50 ? teamTnaPriorities.high : percentBelow >= 25 ? teamTnaPriorities.medium : teamTnaPriorities.low;
    }
    return {
      belowTarget,
      id: competency.id,
      percentBelow,
      priority,
      repsRated: ratings.length,
      target: competency.target,
      teamAverage: average === null ? null : round(average, 2),
    };
  });
}

// ─── 3. Performance Appraisal ─────────────────────────────────────────────────

export const appraisalCompetencyKeys: ReadonlySet<string> = new Set(appraisalCompetencies.map((entry) => entry.key));
export const appraisalComplianceKeys: ReadonlySet<string> = new Set(appraisalComplianceItems.map((entry) => entry.key));

/**
 * The Rating Guide's bands, for a KPI's achievement and for the competency match alike:
 * 120% or more → 5, 105–119 → 4, 95–104 → 3, 85–94 → 2, below 85 → 1. The paper prints whole
 * percents, so the achievement is rounded to a whole percent first — 104.6% reads 105% and scores 4.
 */
export function achievementScore(achievementPct: number | null | undefined): number | null {
  if (achievementPct === null || achievementPct === undefined || !Number.isFinite(achievementPct)) return null;
  const whole = Math.round(achievementPct);
  for (const band of appraisalAchievementBands) if (whole >= band.from) return band.score;
  return 1;
}

/** Actual ÷ Target as a percent. Null when either is missing or the target is not above zero. */
export function achievementPct(actual: number | null | undefined, target: number | null | undefined): number | null {
  if (typeof actual !== "number" || typeof target !== "number" || !Number.isFinite(actual) || !(target > 0)) return null;
  return round((actual / target) * 100, 1);
}

/** What the system read for one KPI. `actual` and `target` are null when it could not be read. */
export type AppraisalKpiFigure = {
  actual: number | null;
  target: number | null;
  /** How the two numbers are written: money, a count of doctors, or a percent. */
  unit: "value" | "doctors" | "percent";
  /** The months the figure covers, in words. */
  covers: string | null;
  /** A related figure Phoenix does measure, shown as evidence beside a KPI that is not scored. */
  evidence?: string | null;
};

export type AppraisalKpiRow = {
  key: AppraisalKpiKey;
  weight: number;
  scored: boolean;
  figure: AppraisalKpiFigure | null;
  achievementPct: number | null;
  score: number | null;
  /** weight × score, on the 1–5 scale (30% × 4 = 1.20). */
  weightedScore: number | null;
};

export type AppraisalResults = {
  rows: AppraisalKpiRow[];
  /** The sum of the weights that carry a score, 0 to 100. */
  scoredWeight: number;
  /**
   * The Results score. With every KPI scored it is the paper's plain sum of weighted scores. With some
   * unscored it is that sum over the weight that IS scored — the same scale, marked provisional.
   */
  resultsScore: number | null;
  provisional: boolean;
};

export function buildAppraisalResults(figures: Partial<Record<AppraisalKpiKey, AppraisalKpiFigure | null>>): AppraisalResults {
  const rows: AppraisalKpiRow[] = appraisalKpis.map((kpi) => {
    const figure = figures[kpi.key] ?? null;
    const scored = appraisalKpiSources[kpi.key].scored;
    const pct = scored && figure ? achievementPct(figure.actual, figure.target) : null;
    const score = achievementScore(pct);
    return {
      achievementPct: pct,
      figure,
      key: kpi.key,
      score,
      scored,
      weight: kpi.weight,
      weightedScore: score === null ? null : round((kpi.weight / 100) * score, 2),
    };
  });
  const scoredRows = rows.filter((row) => row.score !== null);
  const scoredWeight = scoredRows.reduce((sum, row) => sum + row.weight, 0);
  const weighted = scoredRows.reduce((sum, row) => sum + (row.weight / 100) * (row.score ?? 0), 0);
  return {
    provisional: scoredWeight < 100,
    resultsScore: scoredWeight === 0 ? null : round(weighted / (scoredWeight / 100), 2),
    rows,
    scoredWeight,
  };
}

export type AppraisalCompetencyResult = {
  rows: Array<{ key: string; required: number; self: number | null; manager: number | null; gap: number | null }>;
  averageRequired: number;
  averageSelf: number | null;
  averageManager: number | null;
  /** The average of (Manager rating ÷ Required level) as a percent. Null until every row is rated. */
  matchPct: number | null;
  /** The match put through the KPI bands, 1 to 5. */
  score: number | null;
  rated: number;
};

/**
 * Section B. "Gap = Manager rating – Required level (a negative gap is a development need)."
 * "Competency match = average of (Manager rating ÷ Required level)", scored with the KPI bands. The
 * match waits for all twelve manager ratings: an average over the easy half would flatter the score.
 */
export function buildAppraisalCompetencies(selfRatings: RatingMap, managerRatings: RatingMap): AppraisalCompetencyResult {
  const rows = appraisalCompetencies.map((competency) => {
    const self = selfRatings[competency.key] ?? null;
    const manager = managerRatings[competency.key] ?? null;
    return { gap: manager === null ? null : manager - competency.required, key: competency.key, manager, required: competency.required, self };
  });
  const rated = rows.filter((row) => row.manager !== null);
  const complete = rated.length === rows.length;
  const match = complete ? mean(rows.map((row) => (row.manager ?? 0) / row.required)) : null;
  const matchPct = match === null ? null : round(match * 100, 1);
  const averageOf = (values: Array<number | null>) => {
    const average = mean(values.filter((value): value is number => value !== null));
    return average === null ? null : round(average, 2);
  };
  return {
    averageManager: averageOf(rows.map((row) => row.manager)),
    averageRequired: round(mean(rows.map((row) => row.required)) ?? 0, 2),
    averageSelf: averageOf(rows.map((row) => row.self)),
    matchPct,
    rated: rated.length,
    rows,
    score: achievementScore(matchPct),
  };
}

export type ComplianceAnswer = "yes" | "no";
export type ComplianceMap = Record<string, { answer: ComplianceAnswer | null; comment: string }>;

export function normalizeCompliance(input: unknown): ComplianceMap {
  const map: ComplianceMap = {};
  const source = input && typeof input === "object" && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
  for (const item of appraisalComplianceItems) {
    const raw = source[item.key];
    const entry = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
    const answer = entry.answer === "yes" || entry.answer === "no" ? entry.answer : null;
    map[item.key] = { answer, comment: typeof entry.comment === "string" ? entry.comment.trim().slice(0, 600) : "" };
  }
  return map;
}

/** "Passed" needs four answers and no "No". Null while an item is still unanswered. */
export function compliancePassed(compliance: ComplianceMap): boolean | null {
  const answers = appraisalComplianceItems.map((item) => compliance[item.key]?.answer ?? null);
  if (answers.some((answer) => answer === "no")) return false;
  if (answers.some((answer) => answer === null)) return null;
  return true;
}

export type AppraisalOverall = {
  resultsScore: number | null;
  competencyScore: number | null;
  /** (Results score × 0.6) + (Competency score × 0.4). Null until both halves have a score. */
  weightedScore: number | null;
  compliancePassed: boolean | null;
  /** The weighted score; if compliance failed, at most 2.0. */
  finalRating: number | null;
  rating: string | null;
  provisional: boolean;
};

/** The band a final score falls in. The paper prints one decimal, so the score is read at one decimal. */
export function finalRatingLabel(finalRating: number | null): string | null {
  if (finalRating === null) return null;
  const shown = round(finalRating, 1);
  for (const band of appraisalFinalRatings) if (shown >= band.from) return band.rating;
  return appraisalFinalRatings[appraisalFinalRatings.length - 1]?.rating ?? null;
}

export function buildAppraisalOverall(
  results: Pick<AppraisalResults, "resultsScore" | "provisional">,
  competency: Pick<AppraisalCompetencyResult, "score">,
  compliance: ComplianceMap,
): AppraisalOverall {
  const passed = compliancePassed(compliance);
  const weighted =
    results.resultsScore === null || competency.score === null
      ? null
      : round(results.resultsScore * 0.6 + competency.score * 0.4, 2);
  const finalRating = weighted === null ? null : passed === false ? Math.min(weighted, 2) : weighted;
  return {
    competencyScore: competency.score,
    compliancePassed: passed,
    finalRating,
    provisional: results.provisional || passed === null,
    rating: finalRatingLabel(finalRating),
    resultsScore: results.resultsScore,
    weightedScore: weighted,
  };
}

/**
 * What the Competency Survey says about each appraisal competency: the average of the District
 * Manager's ratings of the survey rows it summarises. Evidence beside the rating, never the rating.
 */
export function appraisalEvidenceFromSurvey(surveyManagerRatings: RatingMap): Record<string, number | null> {
  const evidence: Record<string, number | null> = {};
  for (const competency of appraisalCompetencies) {
    const average = mean(
      competency.surveyIds.map((id) => surveyManagerRatings[id]).filter((value): value is number => typeof value === "number"),
    );
    evidence[competency.key] = average === null ? null : round(average, 1);
  }
  return evidence;
}

// ─── Rows a person types ──────────────────────────────────────────────────────

export type PlanRow = Record<string, string>;

/** Keep up to `maxRows` rows, each with only the named fields, trimmed and cut; empty rows are dropped. */
export function normalizePlanRows(input: unknown, fields: readonly string[], maxRows: number, maxLength = 400): PlanRow[] {
  if (!Array.isArray(input)) return [];
  const rows: PlanRow[] = [];
  for (const raw of input) {
    if (!raw || typeof raw !== "object") continue;
    const row: PlanRow = {};
    let filled = false;
    for (const field of fields) {
      const value = (raw as Record<string, unknown>)[field];
      const text = typeof value === "string" ? value.trim().slice(0, maxLength) : "";
      row[field] = text;
      if (text) filled = true;
    }
    if (filled) rows.push(row);
    if (rows.length >= maxRows) break;
  }
  return rows;
}

export const actionPlanFields = ["area", "action", "support", "deadline"] as const;
export const strengthFields = ["item", "example"] as const;
export const idpFields = ["goal", "action", "support", "targetDate", "status"] as const;

/** `YYYY-MM-DD` or null. */
export function normalizeDateOnly(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const parsed = new Date(`${text}T00:00:00Z`);
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== text ? null : text;
}

export function normalizeText(value: unknown, maxLength: number): string {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

// ─── The appraisal's figures, as the system read and stored them ──────────────
// The readers are heavy (one whole KPI board per month), so they run on a button, one month at a
// time, and what they return is stored on the appraisal row. Everything below works on that stored
// copy, so opening the appraisal never re-reads a board.

export type StoredSalesMonth = { month: string; sales: number; target: number };

export type StoredSales = { readAt: string; readable: boolean; months: StoredSalesMonth[] };

export type StoredCrmMonth = {
  readAt: string;
  /** False when the month's board had no row for this rep: he is then in no average. */
  found: boolean;
  plannedDoctors: number;
  visitedDoctors: number;
  frequencyPct: number | null;
  amAttainmentPct: number | null;
  pmAttainmentPct: number | null;
  pharmacyAttainmentPct: number | null;
};

export type StoredKpiFigures = { sales: StoredSales | null; crm: Record<string, StoredCrmMonth> };

function finite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

const MONTH_KEY = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Read the stored jsonb back, dropping anything that is not the shape this file wrote. */
export function readStoredKpiFigures(input: unknown): StoredKpiFigures {
  const source = input && typeof input === "object" && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
  let sales: StoredSales | null = null;
  const rawSales = source.sales;
  if (rawSales && typeof rawSales === "object" && !Array.isArray(rawSales)) {
    const entry = rawSales as Record<string, unknown>;
    const months: StoredSalesMonth[] = [];
    for (const raw of Array.isArray(entry.months) ? entry.months : []) {
      if (!raw || typeof raw !== "object") continue;
      const month = (raw as Record<string, unknown>).month;
      const amount = finite((raw as Record<string, unknown>).sales);
      const target = finite((raw as Record<string, unknown>).target);
      if (typeof month === "string" && MONTH_KEY.test(month) && amount !== null && target !== null) {
        months.push({ month, sales: amount, target });
      }
    }
    sales = { months, readAt: typeof entry.readAt === "string" ? entry.readAt : "", readable: entry.readable !== false };
  }
  const crm: Record<string, StoredCrmMonth> = {};
  const rawCrm = source.crm;
  if (rawCrm && typeof rawCrm === "object" && !Array.isArray(rawCrm)) {
    for (const [month, raw] of Object.entries(rawCrm as Record<string, unknown>)) {
      if (!MONTH_KEY.test(month) || !raw || typeof raw !== "object") continue;
      const entry = raw as Record<string, unknown>;
      crm[month] = {
        amAttainmentPct: finite(entry.amAttainmentPct),
        found: entry.found === true,
        frequencyPct: finite(entry.frequencyPct),
        pharmacyAttainmentPct: finite(entry.pharmacyAttainmentPct),
        plannedDoctors: finite(entry.plannedDoctors) ?? 0,
        pmAttainmentPct: finite(entry.pmAttainmentPct),
        readAt: typeof entry.readAt === "string" ? entry.readAt : "",
        visitedDoctors: finite(entry.visitedDoctors) ?? 0,
      };
    }
  }
  return { crm, sales };
}

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function monthLabel(month: string): string {
  const [year, number] = month.split("-");
  return `${MONTH_NAMES[Number(number) - 1] ?? number} ${year}`;
}

/** "Jul 2026", "Jul 2026 and Sep 2026", or "5 months, Jul 2026 to Nov 2026". */
export function describeMonths(months: readonly string[]): string | null {
  const sorted = [...new Set(months)].sort();
  if (sorted.length === 0) return null;
  if (sorted.length === 1) return monthLabel(sorted[0] as string);
  if (sorted.length === 2) return `${monthLabel(sorted[0] as string)} and ${monthLabel(sorted[1] as string)}`;
  return `${sorted.length} months, ${monthLabel(sorted[0] as string)} to ${monthLabel(sorted[sorted.length - 1] as string)}`;
}

/** The months of a review year the CRM figures are read for: from the floor month to the last month that has ended. */
export function appraisalFigureMonths(reviewYear: number, todayIso: string, floorMonth: string): string[] {
  const currentMonth = todayIso.slice(0, 7);
  const months: string[] = [];
  for (let number = 1; number <= 12; number += 1) {
    const month = `${reviewYear}-${String(number).padStart(2, "0")}`;
    if (month < floorMonth || month >= currentMonth) continue;
    months.push(month);
  }
  return months;
}

function averageOf(values: Array<number | null>): number | null {
  const average = mean(values.filter((value): value is number => value !== null));
  return average === null ? null : round(average, 1);
}

/**
 * Turn the stored reads into the seven KPI rows' figures. Two are scored (./vocabulary.ts,
 * `appraisalKpiSources`): sales achievement over the published months that carry a target, and
 * doctor coverage over the months that carry a plan. The rest carry evidence only.
 */
export function appraisalFiguresFromStored(stored: StoredKpiFigures): Partial<Record<AppraisalKpiKey, AppraisalKpiFigure | null>> {
  const figures: Partial<Record<AppraisalKpiKey, AppraisalKpiFigure | null>> = {};

  if (stored.sales) {
    const targeted = stored.sales.months.filter((entry) => entry.target > 0);
    figures.sales_achievement =
      !stored.sales.readable || targeted.length === 0
        ? { actual: null, covers: null, target: null, unit: "value" }
        : {
            actual: round(targeted.reduce((sum, entry) => sum + entry.sales, 0), 2),
            covers: describeMonths(targeted.map((entry) => entry.month)),
            target: round(targeted.reduce((sum, entry) => sum + entry.target, 0), 2),
            unit: "value",
          };
  }

  const crmMonths = Object.entries(stored.crm).filter(([, entry]) => entry.found);
  if (Object.keys(stored.crm).length > 0) {
    const planned = crmMonths.filter(([, entry]) => entry.plannedDoctors > 0);
    figures.coverage_target_doctors =
      planned.length === 0
        ? { actual: null, covers: null, target: null, unit: "doctors" }
        : {
            actual: planned.reduce((sum, [, entry]) => sum + entry.visitedDoctors, 0),
            covers: describeMonths(planned.map(([month]) => month)),
            target: planned.reduce((sum, [, entry]) => sum + entry.plannedDoctors, 0),
            unit: "doctors",
          };
    const covers = describeMonths(crmMonths.map(([month]) => month));
    const am = averageOf(crmMonths.map(([, entry]) => entry.amAttainmentPct));
    const pm = averageOf(crmMonths.map(([, entry]) => entry.pmAttainmentPct));
    const frequency = averageOf(planned.map(([, entry]) => entry.frequencyPct));
    const pharmacy = averageOf(crmMonths.map(([, entry]) => entry.pharmacyAttainmentPct));
    const pctText = (value: number | null) => (value === null ? "no figure" : `${formatScore(value, 1)}%`);
    figures.call_rate = {
      actual: null,
      covers,
      evidence: `AM calls: ${pctText(am)} of their target. PM calls: ${pctText(pm)} of their target. Monthly average.`,
      target: null,
      unit: "percent",
    };
    figures.a_class_frequency = {
      actual: null,
      covers,
      evidence: `Doctors visited at their planned frequency, all classes: ${pctText(frequency)}. Monthly average.`,
      target: null,
      unit: "percent",
    };
    figures.pharmacy_coverage = {
      actual: null,
      covers,
      evidence: `Pharmacy visits: ${pctText(pharmacy)} of their daily target. Monthly average.`,
      target: null,
      unit: "percent",
    };
  }
  return figures;
}
