import assert from "node:assert/strict";

import {
  achievementPct,
  achievementScore,
  appraisalEvidenceFromSurvey,
  appraisalFigureMonths,
  appraisalFiguresFromStored,
  appraisalUnscoredReasons,
  buildAppraisalCompetencies,
  buildAppraisalOverall,
  buildAppraisalResults,
  buildTeamTna,
  competencyDiscussionPoint,
  competencyGap,
  competencyPriority,
  competencyRatingsComplete,
  compliancePassed,
  describeMonths,
  fieldCoachingSkillKeys,
  finalRatingLabel,
  normalizeCompliance,
  normalizeDateOnly,
  normalizePlanRows,
  normalizeRatings,
  readStoredKpiFigures,
  repDevelopmentYears,
  summarizeCompetencySurvey,
  summarizeFieldCoaching,
  type RatingMap,
} from "../src/lib/coaching/rep-development/calculations.ts";
import {
  appraisalCompetencies,
  appraisalComplianceItems,
  competencies,
} from "../src/lib/coaching/rep-development/vocabulary.ts";

// EVERY FIGURE OF THE THREE REP DEVELOPMENT FORMS IS THE PAPER'S OWN RULE (Salma Labib's three
// forms, owner 9 Dec 2026): the Field Coaching Report's averages, the Competency Survey's gap,
// priority, discussion point and Team TNA, and the appraisal's bands, 60/40 weighting and compliance
// cap. The appraisal's Rating Guide prints a worked example; it is replayed here to the digit.

function runFieldCoachingAverages() {
  const empty = summarizeFieldCoaching({});
  assert.equal(empty.total, 25, "the paper has twenty-five skills");
  assert.equal(empty.sections.length, 8, "in eight sections");
  assert.equal(empty.overallAverage, null, "a report with nothing rated has no average, never a zero");
  assert.equal(empty.overallLevel, null);

  // A visit that showed four skills is averaged over four, never over twenty-five.
  const summary = summarizeFieldCoaching({
    ache_model: 1,
    appearance: 3,
    customer_understanding: 4,
    medical_product_knowledge: 2,
  });
  assert.equal(summary.rated, 4);
  assert.equal(summary.overallAverage, 2.5, "N/O is in no average: (4 + 2 + 1 + 3) / 4");
  assert.equal(summary.overallLevel, 3, "the overall level is the average to the nearest whole level");
  const knowledge = summary.sections.find((section) => section.key === "knowledge");
  assert.deepEqual(
    knowledge,
    { average: 3, key: "knowledge", rated: 2, total: 5 },
    "a section averages only the skills rated in it",
  );
  assert.equal(
    summary.sections.filter((section) => section.average === null).length,
    5,
    "a section with nothing observed has no average",
  );

  assert.deepEqual(
    normalizeRatings(
      { ache_model: 5, appearance: 0, customer_understanding: 2.5, dose: 3, feedback: "3", market_feedback: 4 },
      fieldCoachingSkillKeys,
    ),
    { market_feedback: 4 },
    "only a whole 1 to 4 on a skill the paper names is kept; anything else is dropped, never guessed",
  );
  assert.deepEqual(normalizeRatings(null, fieldCoachingSkillKeys), {});
  assert.deepEqual(normalizeRatings([4, 4], fieldCoachingSkillKeys), {});
}

function runCompetencyGapAndPriority() {
  // "Gap: Target level - DM rating (0 if at or above target)."
  assert.equal(competencyGap(3, 1), 2);
  assert.equal(competencyGap(3, 2), 1);
  assert.equal(competencyGap(3, 3), 0);
  assert.equal(competencyGap(2, 4), 0, "above the target is no gap, never a negative one");
  assert.equal(competencyGap(3, null), null, "no gap until the District Manager rates");

  // "Priority: High = 2+ levels below target | Medium = 1 below | Met = at or above."
  assert.equal(competencyPriority(2), "High");
  assert.equal(competencyPriority(3), "High");
  assert.equal(competencyPriority(1), "Medium");
  assert.equal(competencyPriority(0), "Met");
  assert.equal(competencyPriority(null), null);

  // "+2 = blind spot, -2 = low confidence", the difference being Self − DM.
  assert.equal(competencyDiscussionPoint(4, 2), "Blind spot");
  assert.equal(competencyDiscussionPoint(4, 1), "Blind spot");
  assert.equal(competencyDiscussionPoint(1, 3), "Low confidence");
  assert.equal(competencyDiscussionPoint(3, 2), null, "one level apart is not a discussion point");
  assert.equal(competencyDiscussionPoint(4, null), null, "nothing is flagged from one side alone");
  assert.equal(competencyDiscussionPoint(null, 1), null);

  const atTarget: RatingMap = Object.fromEntries(competencies.map((competency) => [competency.id, competency.target]));
  assert.equal(competencyRatingsComplete(atTarget), true);
  const { T01: _dropped, ...oneMissing } = atTarget;
  assert.equal(competencyRatingsComplete(oneMissing), false, "a survey is handed in whole, never in part");

  const met = summarizeCompetencySurvey(atTarget, atTarget);
  assert.equal(met.highPriorityGaps, 0);
  assert.equal(met.mediumPriorityGaps, 0);
  assert.equal(met.selfVsManagerGaps, 0);

  // T01's target is 3: the District Manager's 1 is a High gap, and the rep's own 4 a blind spot.
  const summary = summarizeCompetencySurvey({ ...atTarget, T01: 4 }, { ...atTarget, T01: 1, T06: 2 });
  assert.equal(summary.highPriorityGaps, 1);
  assert.equal(summary.mediumPriorityGaps, 1, "T06 one level under its target of 3");
  assert.equal(summary.selfVsManagerGaps, 1);
  const first = summary.rows.find((row) => row.id === "T01");
  assert.deepEqual(
    { discussionPoint: first?.discussionPoint, gap: first?.gap, priority: first?.priority },
    { discussionPoint: "Blind spot", gap: 2, priority: "High" },
  );
  const technical = competencies.filter((competency) => competency.group === "technical");
  const technicalTargets = technical.reduce((sum, competency) => sum + competency.target, 0);
  assert.equal(
    summary.technicalAverage.manager,
    Math.round(((technicalTargets - 3) / technical.length) * 100) / 100,
    "the Technical average is the District Manager's ratings of the technical rows only",
  );
  assert.equal(
    summarizeCompetencySurvey({}, {}).behavioralAverage.manager,
    null,
    "no ratings is no average, never a zero",
  );
}

function runTeamTna() {
  // "% below = below target / reps rated." "High = 50%+ of reps below target | Medium = 25-49% | Low = under 25%."
  const row = (ratings: number[]) => buildTeamTna(ratings.map((value) => ({ T01: value }))).find((entry) => entry.id === "T01");

  const half = row([1, 2, 3, 4]);
  assert.deepEqual(
    {
      belowTarget: half?.belowTarget,
      percentBelow: half?.percentBelow,
      priority: half?.priority,
      repsRated: half?.repsRated,
      teamAverage: half?.teamAverage,
    },
    { belowTarget: 2, percentBelow: 50, priority: "High", repsRated: 4, teamAverage: 2.5 },
    "exactly half the reps under the target of 3 is High",
  );
  assert.equal(row([2, 3, 3, 3])?.priority, "Medium", "25% is Medium");
  assert.equal(row([2, 3, 3, 3, 3])?.priority, "Low", "20% is Low");
  assert.equal(row([3, 4])?.priority, "Low", "nobody below target is Low, not missing");

  const unrated = buildTeamTna([{ T01: 2 }, { T01: 3 }]).find((entry) => entry.id === "T02");
  assert.deepEqual(
    { percentBelow: unrated?.percentBelow, priority: unrated?.priority, repsRated: unrated?.repsRated },
    { percentBelow: null, priority: "No data", repsRated: 0 },
    "a competency nobody is rated on reads No data, never 0% below",
  );
  assert.equal(buildTeamTna([]).length, competencies.length, "one row per competency even before any survey");
}

function runAppraisalBands() {
  // The Rating Guide: 120% or more → 5, 105–119 → 4, 95–104 → 3, 85–94 → 2, below 85 → 1.
  assert.equal(achievementScore(150), 5);
  assert.equal(achievementScore(120), 5);
  assert.equal(achievementScore(119), 4);
  assert.equal(achievementScore(105), 4);
  assert.equal(achievementScore(104), 3);
  assert.equal(achievementScore(95), 3);
  assert.equal(achievementScore(94), 2);
  assert.equal(achievementScore(85), 2);
  assert.equal(achievementScore(84), 1);
  assert.equal(achievementScore(0), 1);
  assert.equal(achievementScore(104.6), 4, "the paper prints whole percents: 104.6% reads 105%");
  assert.equal(achievementScore(104.4), 3);
  assert.equal(achievementScore(null), null, "no achievement is no score, never a 1");
  assert.equal(achievementScore(Number.NaN), null);

  assert.equal(achievementPct(110, 100), 110);
  assert.equal(achievementPct(90, 0), null, "a target of zero gives no achievement");
  assert.equal(achievementPct(null, 100), null);
  assert.equal(achievementPct(50, null), null);
}

function runAppraisalResults() {
  const none = buildAppraisalResults({});
  assert.equal(none.resultsScore, null, "with nothing read there is no Results score, never a zero");
  assert.equal(none.scoredWeight, 0);
  assert.equal(none.rows.reduce((sum, row) => sum + row.weight, 0), 100, "the seven weights make 100%");

  // The Rating Guide's example: "Sales achievement 110% → score 4 (weight 30% = 1.20)."
  // The call rate is TWO halves (owner, 2026-09-04: "don't never get average"; 9 Dec 2026: AM on its
  // own target, PM on its own, half the 15% weight each). AM 90 of 100, PM 44 of 40.
  const results = buildAppraisalResults({
    call_rate: {
      actual: null,
      covers: "Jul 2026",
      parts: [
        { actual: 90, label: "AM calls", share: 0.5, target: 100, unit: "calls" },
        { actual: 44, label: "PM calls", share: 0.5, target: 40, unit: "calls" },
      ],
      target: null,
      unit: "calls",
    },
    coverage_target_doctors: { actual: 96, covers: "Jul 2026", target: 100, unit: "doctors" },
    sales_achievement: { actual: 110, covers: "Jul 2026", target: 100, unit: "value" },
  });
  const sales = results.rows.find((row) => row.key === "sales_achievement");
  assert.deepEqual(
    { achievementPct: sales?.achievementPct, score: sales?.score, weightedScore: sales?.weightedScore },
    { achievementPct: 110, score: 4, weightedScore: 1.2 },
  );
  assert.equal(achievementScore(90), 2, "and its second line: call rate 90% → score 2");
  const callRate = results.rows.find((row) => row.key === "call_rate");
  assert.deepEqual(
    { achievementPct: callRate?.achievementPct, score: callRate?.score, scored: callRate?.scored },
    { achievementPct: null, score: null, scored: true },
    "the call rate is scored, and its two halves are never put into one percentage or one score",
  );
  assert.deepEqual(
    callRate?.parts.map((part) => [part.label, part.weight, part.achievementPct, part.score, part.weightedScore]),
    [
      ["AM calls", 7.5, 90, 2, 0.15],
      ["PM calls", 7.5, 110, 4, 0.3],
    ],
    "AM against the AM target and PM against the PM target, half the 15% weight each",
  );
  assert.deepEqual(
    { scoredWeight: callRate?.scoredWeight, weightedScore: callRate?.weightedScore },
    { scoredWeight: 15, weightedScore: 0.45 },
    "the row's weighted score is the sum of its halves'",
  );
  assert.deepEqual(
    results.rows.filter((row) => row.scoredWeight > 0).map((row) => row.key),
    ["sales_achievement", "call_rate", "coverage_target_doctors"],
    "a KPI carries weight only where a figure was read for it",
  );
  assert.equal(results.scoredWeight, 60);
  assert.equal(results.resultsScore, 3.5, "(0.30 × 4 + 0.075 × 2 + 0.075 × 4 + 0.15 × 3) over the 60% that is scored");
  assert.equal(results.provisional, true, "and it says so until every KPI has a measure");

  // A half with no figure carries no weight; the other half still counts on its own.
  const amOnly = buildAppraisalResults({
    call_rate: {
      actual: null,
      covers: null,
      parts: [
        { actual: 90, label: "AM calls", share: 0.5, target: 100, unit: "calls" },
        { actual: null, label: "PM calls", share: 0.5, target: null, unit: "calls" },
      ],
      target: null,
      unit: "calls",
    },
  });
  assert.deepEqual(
    { resultsScore: amOnly.resultsScore, scoredWeight: amOnly.scoredWeight },
    { resultsScore: 2, scoredWeight: 7.5 },
    "a half that was not read is never scored as a zero",
  );
  assert.equal(amOnly.rows.find((row) => row.key === "call_rate")?.parts[1]?.score, null);

  // A KPI whose measure is not set in Settings, and the one KPI with no measure at all.
  const unscored = buildAppraisalResults({
    crm_data_quality: { actual: 90, covers: null, target: 100, unit: "percent" },
    focus_products_share: { actual: 30, covers: null, target: 25, unit: "percent", unscored: appraisalUnscoredReasons.focusNotSet },
  });
  for (const key of ["focus_products_share", "crm_data_quality"] as const) {
    const row = unscored.rows.find((entry) => entry.key === key);
    assert.deepEqual(
      { achievementPct: row?.achievementPct, score: row?.score, scored: row?.scored, scoredWeight: row?.scoredWeight },
      { achievementPct: null, score: null, scored: false, scoredWeight: 0 },
      `${key}: not scored, even when numbers are handed in`,
    );
  }
  assert.equal(unscored.resultsScore, null);
  assert.deepEqual(
    results.rows.filter((row) => row.scored).map((row) => row.key),
    ["sales_achievement", "focus_products_share", "call_rate", "coverage_target_doctors", "a_class_frequency", "pharmacy_coverage"],
    "six of the seven KPIs have a measure; CRM data quality has none",
  );
}

function runAppraisalCompetencies() {
  const required: RatingMap = Object.fromEntries(appraisalCompetencies.map((entry) => [entry.key, entry.required]));
  const atRequired = buildAppraisalCompetencies({}, required);
  assert.equal(atRequired.rows.length, 12, "the appraisal rates twelve competencies");
  assert.equal(atRequired.matchPct, 100, "every rating at its required level is a 100% match");
  assert.equal(atRequired.score, 3, "and 100% meets target");
  assert.equal(atRequired.averageRequired, 2.17);
  assert.equal(atRequired.averageSelf, null);

  const allFour: RatingMap = Object.fromEntries(appraisalCompetencies.map((entry) => [entry.key, 4]));
  const roleModel = buildAppraisalCompetencies(allFour, allFour);
  assert.equal(roleModel.matchPct, 188.9, "the average of (Manager rating ÷ Required level)");
  assert.equal(roleModel.score, 5);

  // "Gap = Manager rating – Required level (a negative gap is a development need)."
  const short = buildAppraisalCompetencies({}, { ...required, product_disease_knowledge: 1 });
  assert.equal(short.rows.find((row) => row.key === "product_disease_knowledge")?.gap, -2);

  const { teamwork: _dropped, ...eleven } = required;
  const partial = buildAppraisalCompetencies({}, eleven);
  assert.equal(partial.rated, 11);
  assert.equal(partial.matchPct, null, "the match waits for all twelve ratings");
  assert.equal(partial.score, null, "an average over the easy half would flatter the score");

  assert.deepEqual(
    appraisalEvidenceFromSurvey({ T01: 2, T02: 3, T06: 4 }),
    {
      ...Object.fromEntries(appraisalCompetencies.map((entry) => [entry.key, null])),
      product_disease_knowledge: 2.5,
      selling_skills: 4,
    },
    "the survey's ratings sit beside the appraisal's as evidence, averaged over the rows that are rated",
  );
}

function runAppraisalOverall() {
  const allYes = normalizeCompliance(
    Object.fromEntries(appraisalComplianceItems.map((item) => [item.key, { answer: "yes", comment: "" }])),
  );
  const oneNo = normalizeCompliance({ ...allYes, sops_policies: { answer: "no", comment: " late expense claims " } });
  const unanswered = normalizeCompliance({ approved_materials: { answer: "maybe" } });

  assert.equal(Object.keys(unanswered).length, 4, "the four requirements are always present");
  assert.equal(compliancePassed(allYes), true);
  assert.equal(compliancePassed(oneNo), false, "any No fails the check");
  assert.equal(compliancePassed(unanswered), null, "an unanswered check is neither passed nor failed");
  assert.equal(oneNo.sops_policies?.comment, "late expense claims");

  // The paper: "If the Results score is 3.4 and the Competency score is 5, the weighted score is
  // (3.4 × 0.6) + (5 × 0.4) = 4.04 → Exceeds expectations, unless a compliance item is "No", which
  // caps it at 2.0."
  const example = buildAppraisalOverall({ provisional: false, resultsScore: 3.4 }, { score: 5 }, allYes);
  assert.equal(example.weightedScore, 4.04);
  assert.equal(example.finalRating, 4.04);
  assert.equal(example.rating, "Exceeds expectations");
  assert.equal(example.provisional, false);

  const capped = buildAppraisalOverall({ provisional: false, resultsScore: 3.4 }, { score: 5 }, oneNo);
  assert.equal(capped.weightedScore, 4.04, "the weighted score is still shown as worked out");
  assert.equal(capped.finalRating, 2, "any No caps the final rating at 2.0");
  assert.equal(capped.rating, "Needs improvement");
  assert.equal(capped.compliancePassed, false);

  const alreadyLow = buildAppraisalOverall({ provisional: false, resultsScore: 1 }, { score: 1 }, oneNo);
  assert.equal(alreadyLow.finalRating, 1, "the cap is a ceiling: it never lifts a lower score to 2.0");

  const waiting = buildAppraisalOverall({ provisional: false, resultsScore: 3.4 }, { score: 5 }, unanswered);
  assert.equal(waiting.finalRating, 4.04, "an unanswered check caps nothing");
  assert.equal(waiting.provisional, true, "but the result is provisional until it is answered");

  const half = buildAppraisalOverall({ provisional: true, resultsScore: 3.4 }, { score: null }, allYes);
  assert.equal(half.weightedScore, null, "no final score from one half alone");
  assert.equal(half.rating, null);

  assert.equal(finalRatingLabel(5), "Outstanding");
  assert.equal(finalRatingLabel(4.5), "Outstanding");
  assert.equal(finalRatingLabel(4.4), "Exceeds expectations");
  assert.equal(finalRatingLabel(3.5), "Exceeds expectations");
  assert.equal(finalRatingLabel(3.4), "Meets expectations");
  assert.equal(finalRatingLabel(2.5), "Meets expectations");
  assert.equal(finalRatingLabel(2.4), "Needs improvement");
  assert.equal(finalRatingLabel(1.5), "Needs improvement");
  assert.equal(finalRatingLabel(1.4), "Unsatisfactory");
  assert.equal(finalRatingLabel(null), null);
}

function runStoredFigures() {
  const stored = readStoredKpiFigures({
    crm: {
      "2026-07": { amAttainmentPct: 80, found: true, frequencyPct: 70, pharmacyAttainmentPct: 60, plannedDoctors: 100, pmAttainmentPct: 90, readAt: "x", visitedDoctors: 90 },
      "2026-08": { found: false, plannedDoctors: 50, visitedDoctors: 50 },
      "not-a-month": { found: true, plannedDoctors: 10, visitedDoctors: 10 },
    },
    sales: {
      months: [
        { month: "2026-07", sales: 100, target: 100 },
        { month: "2026-08", sales: 120, target: 100 },
        { month: "2026-09", sales: 50, target: 0 },
        { month: "2026-13", sales: 1, target: 1 },
        { month: "2026-10", sales: "9", target: 1 },
      ],
      readAt: "2026-12-09T00:00:00Z",
    },
  });
  assert.deepEqual(Object.keys(stored.crm).sort(), ["2026-07", "2026-08"], "a key that is not a month is dropped");
  assert.equal(stored.sales?.months.length, 3, "a month that is not a month, or a figure that is not a number, is dropped");

  const figures = appraisalFiguresFromStored(stored);
  assert.deepEqual(
    figures.sales_achievement,
    { actual: 220, covers: "Jul 2026 and Aug 2026", target: 200, unit: "value" },
    "sales over target, across the months that carry a target only",
  );
  assert.deepEqual(
    figures.coverage_target_doctors,
    { actual: 90, covers: "Jul 2026", target: 100, unit: "doctors" },
    "a month whose board had no row for the rep is in no total",
  );
  // These months were read before 9 Dec 2026's measures: they carry none of the counts the halves are
  // summed from, so each of those KPIs asks for the months to be read again and carries no weight.
  assert.equal(figures.call_rate?.actual, null, "AM and PM are never blended into one call rate");
  assert.equal(figures.call_rate?.parts, undefined);
  for (const key of ["call_rate", "a_class_frequency", "pharmacy_coverage"] as const) {
    assert.equal(figures[key]?.unscored, appraisalUnscoredReasons.crmOldRead, `${key}: an old read says "read the months again"`);
  }
  assert.equal(figures.focus_products_share?.unscored, appraisalUnscoredReasons.focusOldRead, "sales read before the focus measure existed");
  assert.equal(figures.crm_data_quality, undefined, "the KPI with no measure gets no figure at all");
  assert.equal(buildAppraisalResults(figures).scoredWeight, 45, "an appraisal read before today keeps the two KPIs it had");

  // The same rep read again with the measures set. July: 20 working days at 2 AM and 9 PM calls a day
  // and 3 pharmacy visits a day. August: he logged nothing, so he has no call rate and is in neither half.
  const month = { amTarget: 2, found: true, pharmacyTarget: 3, pmTarget: 9, readAt: "x" };
  const reread = readStoredKpiFigures({
    crm: {
      "2026-07": { ...month, amVerified: 30, frequencyPct: 60, onPlanDoctors: 60, pharmacyVerified: 50, plannedDoctors: 100, pmVerified: 200, visitedDoctors: 90, workingDays: 20 },
      "2026-08": { ...month, amVerified: null, onPlanDoctors: null, pharmacyVerified: null, plannedDoctors: 0, pmVerified: null, visitedDoctors: 0, workingDays: 22 },
      "2026-09": { found: false, plannedDoctors: 50, visitedDoctors: 50 },
    },
    sales: {
      focus: {
        months: [
          { focusValue: 30, month: "2026-07", totalValue: 100 },
          { focusValue: 20, month: "2026-08", totalValue: 100 },
          { focusValue: "9", month: "2026-09", totalValue: 100 },
        ],
        productCodes: ["AA1", "BB2"],
        targetSharePct: 20,
      },
      months: [
        { month: "2026-07", sales: 100, target: 100 },
        { month: "2026-08", sales: 120, target: 100 },
      ],
      readAt: "2026-12-09T00:00:00Z",
    },
  });
  assert.equal(reread.sales?.focus?.months.length, 2, "a focus month whose figure is not a number is dropped");
  const mixed = appraisalFiguresFromStored({ ...reread, crm: { ...reread.crm, "2026-08": { ...reread.crm["2026-08"], workingDays: null } } });
  for (const key of ["call_rate", "a_class_frequency", "pharmacy_coverage"] as const) {
    assert.equal(mixed[key]?.unscored, appraisalUnscoredReasons.crmOldRead, `${key}: ONE month read before the measures asks for all of them again, never scores the rest alone`);
  }
  const scored = appraisalFiguresFromStored(reread);
  assert.deepEqual(
    scored.call_rate?.parts,
    [
      { actual: 30, label: "AM calls", share: 0.5, target: 40, unit: "calls" },
      { actual: 200, label: "PM calls", share: 0.5, target: 180, unit: "calls" },
    ],
    "calls made over working days × the calls a day asked for; a month with no call rate is in neither half",
  );
  assert.deepEqual(
    [scored.call_rate?.actual, scored.call_rate?.target, scored.call_rate?.covers, scored.call_rate?.unscored],
    [null, null, "Jul 2026", null],
    "the row itself carries no single rate",
  );
  assert.deepEqual(
    scored.a_class_frequency,
    { actual: 60, covers: "Jul 2026", target: 100, unit: "doctors" },
    "planned doctors visited at their planned frequency, over every doctor on the plan",
  );
  assert.deepEqual(scored.pharmacy_coverage, { actual: 50, covers: "Jul 2026", target: 60, unit: "calls" });
  assert.deepEqual(
    scored.focus_products_share,
    {
      actual: 25,
      covers: "Jul 2026 and Aug 2026",
      evidence: "Focus products: 50 of 200 in sales value. 2 focus products.",
      target: 20,
      unit: "percent",
    },
    "the focus products' value over everything he sold, against the share set in Settings",
  );
  const whole = buildAppraisalResults(scored);
  assert.deepEqual(
    { resultsScore: whole.resultsScore, scoredWeight: whole.scoredWeight, provisional: whole.provisional },
    { provisional: true, resultsScore: 2.86, scoredWeight: 90 },
    "six KPIs scored: 2.575 weighted over the 90% that carries a score; CRM data quality keeps it provisional",
  );

  // A measure that is not set leaves its KPI unscored and says who sets it.
  const noMeasures = appraisalFiguresFromStored(
    readStoredKpiFigures({
      crm: { "2026-07": { ...month, amVerified: 30, onPlanDoctors: 60, pharmacyTarget: null, pharmacyVerified: 50, plannedDoctors: 100, pmVerified: 200, visitedDoctors: 90, workingDays: 20 } },
      sales: { focus: { months: [{ focusValue: 30, month: "2026-07", totalValue: 100 }], productCodes: [], targetSharePct: null }, months: [] },
    }),
  );
  assert.equal(noMeasures.focus_products_share?.unscored, appraisalUnscoredReasons.focusNotSet);
  assert.equal(noMeasures.pharmacy_coverage?.unscored, appraisalUnscoredReasons.pharmacyNotSet);
  assert.equal(noMeasures.pharmacy_coverage?.evidence, "Pharmacy visits in the months read: 50.", "the visits are still shown beside it");
  assert.equal(noMeasures.pharmacy_coverage?.actual, null);
  for (const reason of Object.values(appraisalUnscoredReasons)) assert.ok(reason.startsWith("Not scored yet:"), reason);

  const returnsOnly = appraisalFiguresFromStored(
    readStoredKpiFigures({ sales: { focus: { months: [{ focusValue: -5, month: "2026-07", totalValue: 0 }], productCodes: ["AA1"], targetSharePct: 20 }, months: [] } }),
  );
  assert.deepEqual(
    returnsOnly.focus_products_share,
    { actual: null, covers: null, target: null, unit: "percent" },
    "a share of no sales value is no figure, never a zero or an infinity",
  );

  const unread = appraisalFiguresFromStored(readStoredKpiFigures({ sales: { months: [], readable: false } }));
  assert.deepEqual(
    unread.sales_achievement,
    { actual: null, covers: null, target: null, unit: "value" },
    "sales that could not be read are blank, never zero",
  );
  assert.deepEqual(appraisalFiguresFromStored(readStoredKpiFigures(null)), {}, "nothing read yet is nothing shown");

  assert.deepEqual(
    appraisalFigureMonths(2026, "2026-12-09", "2026-07"),
    ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11"],
    "from the first month the CRM holds to the last month that has ended",
  );
  assert.equal(appraisalFigureMonths(2026, "2027-01-15", "2026-07").length, 6, "the whole year once it has ended");
  assert.deepEqual(appraisalFigureMonths(2027, "2027-01-15", "2026-07"), [], "a month still running is not read");
  assert.equal(describeMonths(["2026-11", "2026-07", "2026-09", "2026-09"]), "3 months, Jul 2026 to Nov 2026");
  assert.equal(describeMonths([]), null);
}

function runTypedRows() {
  assert.deepEqual(
    normalizePlanRows(
      [
        { action: "  Role-play objections  ", area: "Objection handling", deadline: "", extra: "dropped", support: 7 },
        { action: " ", area: "" },
        null,
        { area: "Closing" },
        { area: "A fourth row" },
      ],
      ["area", "action", "support", "deadline"],
      2,
    ),
    [
      { action: "Role-play objections", area: "Objection handling", deadline: "", support: "" },
      { action: "", area: "Closing", deadline: "", support: "" },
    ],
    "named fields only, trimmed, empty rows dropped, no more rows than the paper has lines",
  );
  assert.deepEqual(normalizePlanRows("x", ["area"], 3), []);

  assert.equal(normalizeDateOnly("2026-12-09"), "2026-12-09");
  assert.equal(normalizeDateOnly("2026-02-30"), null, "a day that does not exist is no date");
  assert.equal(normalizeDateOnly("09/12/2026"), null);
  assert.equal(normalizeDateOnly(20261209), null);
}

// Every year since the first one can be opened (code review, 9 Dec 2026): the list used to be last
// year and this one, so from January 2028 a 2026 appraisal could no longer be read.
function runTheYearsAForm() {
  assert.deepEqual(repDevelopmentYears("2026-12-09"), [2026], "the first year alone, never a year before the forms existed");
  assert.deepEqual(repDevelopmentYears("2027-01-02"), [2026, 2027]);
  assert.deepEqual(repDevelopmentYears("2028-01-02"), [2026, 2027, 2028], "a 2026 record is still within reach in 2028");
}

export function runRepDevelopmentCalculationsTests() {
  runTheYearsAForm();
  runFieldCoachingAverages();
  runCompetencyGapAndPriority();
  runTeamTna();
  runAppraisalBands();
  runAppraisalResults();
  runAppraisalCompetencies();
  runAppraisalOverall();
  runStoredFigures();
  runTypedRows();
}
