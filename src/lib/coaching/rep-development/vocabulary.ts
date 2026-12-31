// REP DEVELOPMENT — THE WORDS OF THE THREE FORMS (owner, 9 Dec 2026, for OF-0006, Training
// Manager: "these are the application's forms"). Every label below is copied from her three papers —
// "Field Coaching Report", "MR Competency Survey" and "MR Performance Appraisal Form" — and this
// file is the only place a screen takes them from. Three deliberate changes, each because a paper
// travels and a screen does not:
//   * a signature line is an acknowledgement in the portal (the person's own account, dated);
//   * the survey's "L&D prints one form per rep" and "L&D enters each rep's ratings in the Team TNA
//     sheet" steps are gone — the form opens itself and the Team TNA is calculated;
//   * the appraisal's KPI "Target" and "Actual" are read by the system, never typed
//     (./calculations.ts and ./appraisal-figures.ts).
// Pinned by tests/rep-development-vocabulary.test.ts.

export const repDevelopmentTitle = "Rep Development";
export const repDevelopmentLead =
  "Field coaching, the competency survey and the yearly appraisal of each Medical Representative, in one place.";

/** The same line for a viewer the appraisal is closed to (access.ts, canOpenRepAppraisal). */
export const repDevelopmentLeadWithoutAppraisal =
  "Field coaching and the competency survey of each Medical Representative, in one place.";

export const repDevelopmentTabs = {
  coaching: "Field Coaching Report",
  competency: "Competency Survey",
  appraisal: "Performance Appraisal",
} as const;

export type RepDevelopmentTab = keyof typeof repDevelopmentTabs;

export const repDevelopmentTabOrder: readonly RepDevelopmentTab[] = ["coaching", "competency", "appraisal"];

/** The tab named in a page's `?tab=` or `?form=`, or the Field Coaching Report. */
export function parseRepDevelopmentTab(value: string | null | undefined): RepDevelopmentTab {
  return repDevelopmentTabOrder.includes(value as RepDevelopmentTab) ? (value as RepDevelopmentTab) : "coaching";
}

// ─── 1. Field Coaching Report ─────────────────────────────────────────────────

export const fieldCoachingTitle = "Field Coaching Report";
export const fieldCoachingSubtitle = "Medical Representative customer-facing skills assessment";

export const fieldCoachingHeaderLabels = {
  rep: "Medical Rep name",
  districtManager: "District Manager",
  /** The writer of a report the Training Manager wrote herself (owner, 20 Dec 2026). */
  trainingManager: "Training Manager",
  territory: "Territory / Area",
  visitDate: "Date of visit",
  line: "Product line",
  callsObserved: "No. of calls observed",
  specialties: "Specialties visited",
  visitType: "Visit type",
} as const;

export const fieldCoachingVisitTypes = { coaching: "Coaching", evaluation: "Evaluation" } as const;
export type FieldCoachingVisitType = keyof typeof fieldCoachingVisitTypes;

export const fieldCoachingScale: ReadonlyArray<{ score: number; label: string }> = [
  { score: 1, label: "Needs development" },
  { score: 2, label: "Developing" },
  { score: 3, label: "Competent" },
  { score: 4, label: "Role model" },
];

export const fieldCoachingNotObserved = { short: "N/O", label: "Not observed during this visit" } as const;

export type FieldCoachingSkill = { key: string; name: string };
export type FieldCoachingSection = { key: string; number: number; name: string; skills: readonly FieldCoachingSkill[] };

/** The paper's eight sections and twenty-five skills, in its order and its words. */
export const fieldCoachingSections: readonly FieldCoachingSection[] = [
  {
    key: "knowledge",
    number: 1,
    name: "Knowledge – develop deeper understanding",
    skills: [
      { key: "customer_understanding", name: "Customer understanding" },
      { key: "medical_product_knowledge", name: "Medical / product knowledge" },
      { key: "competitor_intelligence", name: "Competitor intelligence (knowledge)" },
      { key: "feedback", name: "Feedback (constructive & detailed)" },
      { key: "communication_approach", name: "Communication approach" },
    ],
  },
  {
    key: "pre_call_planning",
    number: 2,
    name: "Pre-call planning",
    skills: [
      { key: "c_smart_objective_setting", name: "C-SMART objective setting" },
      { key: "anticipate_objections", name: "Anticipate objections" },
    ],
  },
  {
    key: "opening_the_call",
    number: 3,
    name: "Opening the call",
    skills: [
      { key: "specific_patient_profile", name: "Specific patient profile" },
      { key: "dramatize", name: "Dramatize" },
      { key: "establish_unmet_need", name: "Establish unmet need" },
      { key: "patient_centric", name: "Patient-centric, not brand-centric" },
    ],
  },
  {
    key: "listen_drill_down",
    number: 4,
    name: "Listen & drill down",
    skills: [
      { key: "active_listening", name: "Active listening" },
      { key: "asking_questions", name: "Asking questions & running the discussion" },
    ],
  },
  {
    key: "personalize_the_message",
    number: 5,
    name: "Personalize the message",
    skills: [
      { key: "tailor_message", name: "Tailor a message for each specialty per patient profile" },
      { key: "benefit_for_each_feature", name: "Deliver a benefit for each feature" },
    ],
  },
  {
    key: "handling_objections",
    number: 6,
    name: "Handling objections",
    skills: [{ key: "ache_model", name: "Apply the ACHE model" }],
  },
  {
    key: "commitment",
    number: 7,
    name: "Commitment",
    skills: [
      { key: "commitment_patients", name: "Patient profile or number of patients" },
      { key: "commitment_dose", name: "Dose" },
      { key: "commitment_time", name: "Time" },
    ],
  },
  {
    key: "territory_management",
    number: 8,
    name: "Territory management & planning",
    skills: [
      { key: "time_territory_planning", name: "Time & territory planning" },
      { key: "execution_follow_up", name: "Execution & follow-up" },
      { key: "commitment_discipline", name: "Commitment & discipline" },
      { key: "appearance", name: "Appearance" },
      { key: "promotional_materials", name: "Usage of promotional materials" },
      { key: "market_feedback", name: "Market feedback" },
    ],
  },
];

export const fieldCoachingLabels = {
  skillsAssessment: "Skills assessment",
  skill: "Skill",
  observations: "Observations / comments",
  sectionAverage: "Section average",
  scoreSummary: "Score summary",
  section: "Section",
  average: "Average (1–4)",
  overallAverage: "Overall average",
  overallLevel: "Overall level",
  keyStrengths: "Key strengths observed",
  priorityAreas: "Priority development areas (max. 2–3)",
  actionPlan: "Development action plan",
  developmentArea: "Development area",
  agreedAction: "Agreed action",
  supportFromDm: "Support from DM",
  deadline: "Deadline",
  repComments: "Medical Rep comments",
  nextVisit: "Next coaching visit",
  followUpFocus: "Follow-up focus",
  repSignature: "Medical Rep signature",
  trainingManagerSignature: "Training Manager acknowledgement",
  secondLineSignature: "Second line acknowledgement",
  notHeldReason: "Why the visit did not take place",
  managerSignature: "District Manager signature",
  /** The first signature of a report the Training Manager wrote herself. */
  trainingManagerWriterSignature: "Training Manager signature",
  date: "Date",
} as const;

/**
 * THE FOLLOW-UP OF THE LAST VISIT (owner, 13 Dec 2026, OF-0006: the agreed actions are followed up
 * at the next visit). Every report after the first opens with what was agreed last time, and each
 * action is marked before the report is shared.
 */
export const fieldCoachingFollowUpOutcomes = { done: "Done", partly: "Partly", notYet: "Not yet" } as const;
export type FieldCoachingFollowUpOutcome = keyof typeof fieldCoachingFollowUpOutcomes;

export const fieldCoachingFollowUpLabels = {
  heading: "Agreed last visit",
  lead: "Mark how each action agreed at the last coaching visit went, before you rate this visit.",
  outcome: "How it went",
  note: "Note",
  none: "Nothing was agreed at the last visit.",
} as const;

/** The four acknowledgements of the chain, in order, as the tracker on every report names them. */
export const fieldCoachingChainSteps = [
  { key: "shared", label: "District Manager shares" },
  { key: "rep", label: "Medical Rep acknowledges" },
  { key: "trainingManager", label: "Training Manager acknowledges" },
  { key: "secondLine", label: "Second line acknowledges" },
] as const;

/**
 * The same four, on a report the Training Manager wrote herself (owner, 20 Dec 2026): she shares it,
 * the rep's acknowledgement signs her step, and the rep's own District Manager is the second line.
 */
export const fieldCoachingChainStepsByTrainingManager = [
  { key: "shared", label: "Training Manager shares" },
  { key: "rep", label: "Medical Rep acknowledges" },
  { key: "trainingManager", label: "Training Manager signs" },
  { key: "secondLine", label: "District Manager acknowledges" },
] as const;

/**
 * Who follows a gap up. THE OWNER'S GOLDEN RULE: product and medical knowledge belongs to the line's
 * Product Manager, never the Training Manager (.claude/rules/coaching.md) — so on the board the
 * "Medical / product knowledge" skill is marked for him, and every other skill for her.
 */
export const fieldCoachingProductManagerSkills: ReadonlySet<string> = new Set(["medical_product_knowledge"]);

export function fieldCoachingSkillOwner(skillKey: string): string {
  return fieldCoachingProductManagerSkills.has(skillKey)
    ? competencyTrainingOwners.productManager
    : competencyTrainingOwners.trainingManager;
}

/**
 * THE TRAINING MANAGER'S ACTION UNDER EACH SKILL (OF-0006, 15 Dec 2026: "I don't only want to
 * acknowledge, I want to tell him what to do with it at the next visit"). One short text per skill,
 * read by the Medical Rep and the District Manager on the report, and shown to the District Manager
 * again beside the same skill when the next report is written.
 */
export const fieldCoachingActionLabels = {
  write: "Action for the next visit",
  read: "Training Manager: action for the next visit",
  lastVisit: "The Training Manager asked for this at the last visit",
  heading: "Training Manager's actions for the next visit",
  lead: "Write under each skill what to work on at the next visit. The Medical Rep and the District Manager read it as soon as you send it. You can change it until you acknowledge the report.",
  productManager: "The line's Product Manager follows up product and medical knowledge.",
} as const;

/** The most one skill's action holds. */
export const FIELD_COACHING_ACTION_MAX = 600;

/** The skills the Training Manager writes an action for: every one but the Product Manager's. */
export const fieldCoachingActionSkillKeys: ReadonlySet<string> = new Set(
  fieldCoachingSections.flatMap((section) => section.skills.map((skill) => skill.key)).filter((key) => !fieldCoachingProductManagerSkills.has(key)),
);

/**
 * THE WRITER'S ACTION / SUPPORT FOR THE NEXT VISIT, UNDER EVERY SKILL (owner, 20 Dec 2026: a bar after each item,
 * "action / support for the next visit", optional). What the District Manager will work on with the rep at the next
 * visit, or the support the rep needs from him or from the marketing team. Optional on every skill: the share never
 * asks for it. Saved with the report, in `next_visit_actions`.
 */
export const fieldCoachingNextVisitLabels = {
  write: "Action / support for the next visit",
  hint: "Optional. What you will work on together at the next visit, or the support the rep needs from you or the marketing team.",
  heading: "Action / support for the next visit",
  /** Shown on the next report under the same skill, so the coach picks it up. */
  lastVisit: "Planned at the last visit",
} as const;

/** The most one skill's action / support holds. */
export const FIELD_COACHING_NEXT_VISIT_MAX = 600;

// ─── 2. MR Competency Survey ──────────────────────────────────────────────────

export const competencySurveyTitle = "MR Competency Survey";
export const competencySurveySubtitle = "Training Needs Analysis | Self-assessment + District Manager rating";

export const competencySurveyHeaderLabels = {
  rep: "MR name",
  line: "Line / district",
  districtManager: "District manager",
  assessmentDate: "Assessment date",
} as const;

export type CompetencyLevel = { level: number; name: string; meaning: string };

/** The survey's rating scale, word for word. */
export const competencyScale: readonly CompetencyLevel[] = [
  { level: 1, name: "Foundation", meaning: "Still learning; performs with guidance and support." },
  { level: 2, name: "Proficient", meaning: "Performs independently and reliably to the expected standard." },
  {
    level: 3,
    name: "Advanced",
    meaning: "Consistently above standard; handles difficult cases; peers come to them for help.",
  },
  {
    level: 4,
    name: "Role Model",
    meaning: "Benchmark for the team; coaches others and shapes how things are done.",
  },
];

export const competencyRulesHeading = "How priorities are calculated";

export const competencyRules: ReadonlyArray<{ measure: string; rule: string }> = [
  { measure: "Gap", rule: "Target level - DM rating (0 if at or above target)." },
  { measure: "Priority", rule: "High = 2+ levels below target | Medium = 1 below | Met = at or above." },
  {
    measure: "Self vs DM",
    rule: "A difference of 2 or more either way is a discussion point: +2 = blind spot, -2 = low confidence.",
  },
  { measure: "Team priority", rule: "High = 50%+ of reps below target | Medium = 25-49% | Low = under 25%." },
];

export const competencyHowToHeading = "How to run it";

/** The paper's steps, without the two a screen makes unnecessary (printing, and typing into the Team TNA). */
export const competencyHowTo: ReadonlyArray<{ who: string; what: string }> = [
  {
    who: "MR",
    what: "Rate yourself in the Self column (1-4) for every competency, honestly and on your own. Add a real example in the Evidence column where you can.",
  },
  {
    who: "DM",
    what: "Rate the rep independently in the DM column (1-4), based on field visits, coaching notes and results, before looking at the self-rating.",
  },
  {
    who: "MR + DM",
    what: "Meet one-to-one. Discuss every row where Self and DM differ by 2 or more, then agree a development action for each High and Medium priority row.",
  },
  { who: "L&D", what: "Competencies flagged High go into the training plan." },
];

export const competencyTargetLevelsNote =
  "Target levels: Proficient (2) for most competencies; Advanced (3) for product knowledge, core selling skills and communication.";

export type CompetencyGroup = "technical" | "behavioral";

export const competencyGroupLabels: Record<CompetencyGroup, string> = {
  technical: "Technical competencies",
  behavioral: "Behavioral competencies",
};

export type Competency = {
  id: string;
  group: CompetencyGroup;
  name: string;
  goodLooksLike: string;
  target: number;
};

/** The survey's twenty-one competencies, word for word, with the paper's target levels. */
export const competencies: readonly Competency[] = [
  {
    id: "T01",
    group: "technical",
    name: "Product knowledge",
    goodLooksLike: "Explains features, mechanism of action, indications, dosing and safety of each product accurately, without notes.",
    target: 3,
  },
  {
    id: "T02",
    group: "technical",
    name: "Disease & therapeutic area knowledge",
    goodLooksLike: "Understands the diseases, treatment guidelines and patient journey behind each product.",
    target: 2,
  },
  {
    id: "T03",
    group: "technical",
    name: "Competitor knowledge",
    goodLooksLike: "Knows competitor brands, their claims and prices, and positions our products against them correctly.",
    target: 2,
  },
  {
    id: "T04",
    group: "technical",
    name: "Customer targeting & segmentation",
    goodLooksLike: "Classifies doctors and pharmacies by potential and adoption, and focuses effort on the right list.",
    target: 2,
  },
  {
    id: "T05",
    group: "technical",
    name: "Call planning & territory management",
    goodLooksLike: "Plans routes, frequency and coverage to meet call targets with little wasted time.",
    target: 2,
  },
  {
    id: "T06",
    group: "technical",
    name: "Call opening & needs probing",
    goodLooksLike: "Opens each call with a clear purpose and uses questions to uncover the doctor's needs and patient types.",
    target: 3,
  },
  {
    id: "T07",
    group: "technical",
    name: "Detailing & key message delivery",
    goodLooksLike: "Links product features to benefits for the doctor's patients, using the visual aid effectively.",
    target: 3,
  },
  {
    id: "T08",
    group: "technical",
    name: "Objection handling",
    goodLooksLike: "Clarifies the real concern and answers with evidence and confidence, without arguing.",
    target: 3,
  },
  {
    id: "T09",
    group: "technical",
    name: "Closing & gaining commitment",
    goodLooksLike: "Asks for a clear, specific prescribing commitment and follows it up on the next visit.",
    target: 3,
  },
  {
    id: "T10",
    group: "technical",
    name: "Pharmacy coverage & stock follow-up",
    goodLooksLike: "Checks availability, solves stock gaps and builds pharmacist support across the territory.",
    target: 2,
  },
  {
    id: "T11",
    group: "technical",
    name: "Market reading & data use",
    goodLooksLike: "Reads sales, market share and prescription data to spot opportunities and adjust the plan.",
    target: 2,
  },
  {
    id: "T12",
    group: "technical",
    name: "CRM & reporting",
    goodLooksLike: "Logs calls, samples and activities accurately and on time.",
    target: 2,
  },
  {
    id: "T13",
    group: "technical",
    name: "Compliance & pharmacovigilance",
    goodLooksLike: "Promotes only approved claims within the code of practice and reports adverse events correctly and on time.",
    target: 2,
  },
  {
    id: "B01",
    group: "behavioral",
    name: "Communication & active listening",
    goodLooksLike: "Speaks clearly, listens fully and checks understanding before responding.",
    target: 3,
  },
  {
    id: "B02",
    group: "behavioral",
    name: "Customer relationship building",
    goodLooksLike: "Builds trust-based, long-term relationships with doctors and pharmacists.",
    target: 2,
  },
  {
    id: "B03",
    group: "behavioral",
    name: "Drive for results",
    goodLooksLike: "Owns targets, tracks progress and acts early to close gaps.",
    target: 2,
  },
  {
    id: "B04",
    group: "behavioral",
    name: "Resilience & self-motivation",
    goodLooksLike: "Stays positive and persistent after rejection and keeps energy up in the field.",
    target: 2,
  },
  {
    id: "B05",
    group: "behavioral",
    name: "Teamwork & collaboration",
    goodLooksLike: "Shares information and works with colleagues, the DM and marketing to win the territory.",
    target: 2,
  },
  {
    id: "B06",
    group: "behavioral",
    name: "Learning agility & openness to feedback",
    goodLooksLike: "Seeks feedback, applies coaching and keeps knowledge up to date.",
    target: 2,
  },
  {
    id: "B07",
    group: "behavioral",
    name: "Integrity & accountability",
    goodLooksLike: "Is honest in reports and expenses and owns mistakes.",
    target: 2,
  },
  {
    id: "B08",
    group: "behavioral",
    name: "Adaptability",
    goodLooksLike: "Adjusts the approach to different customers, plan changes and new products.",
    target: 2,
  },
];

export const competencyLabels = {
  ratings: "Competency ratings",
  id: "ID",
  competency: "Competency",
  goodLooksLike: "What good looks like (Proficient)",
  target: "Target",
  self: "Self (1-4)",
  dm: "DM (1-4)",
  gap: "Gap",
  evidence: "Evidence / example",
  developmentAction: "Development action",
  summary: "Summary",
  selfColumn: "Self",
  dmColumn: "DM",
  technicalAverage: "Technical average",
  behavioralAverage: "Behavioral average",
  highPriorityGaps: "High-priority gaps (count)",
  selfVsDmGaps: "Self vs DM gaps of 2+ (count)",
  topPriorities: "Top 3 development priorities agreed",
  repSignature: "MR signature",
  dmSignature: "DM signature",
  date: "Date",
} as const;

export const competencyPriorities = { high: "High", medium: "Medium", met: "Met" } as const;
export type CompetencyPriority = (typeof competencyPriorities)[keyof typeof competencyPriorities];

export const competencyDiscussionPoints = { blindSpot: "Blind spot", lowConfidence: "Low confidence" } as const;
export type CompetencyDiscussionPoint =
  (typeof competencyDiscussionPoints)[keyof typeof competencyDiscussionPoints];

export const teamTnaLabels = {
  heading: "Team Training Needs Analysis",
  lead: "Below target = rating lower than the target level. % below = below target / reps rated.",
  teamAverage: "Team avg",
  belowTarget: "Below target",
  percentBelow: "% below",
  priority: "Priority",
  repsRated: "Reps rated",
  trainingOwner: "Training by",
} as const;

export const teamTnaPriorities = { high: "High", medium: "Medium", low: "Low", noData: "No data" } as const;
export type TeamTnaPriority = (typeof teamTnaPriorities)[keyof typeof teamTnaPriorities];

/**
 * Who trains a gap. THE OWNER'S GOLDEN RULE: product and medical knowledge — training, testing, key
 * messages, diseases — belong to the Product Manager, never the Training Manager
 * (.claude/rules/coaching.md). So the two knowledge competencies route to him and the rest to her.
 */
export const competencyTrainingOwners = { productManager: "Product Manager", trainingManager: "Training Manager" } as const;

export function competencyTrainingOwner(competencyId: string): string {
  return competencyId === "T01" || competencyId === "T02"
    ? competencyTrainingOwners.productManager
    : competencyTrainingOwners.trainingManager;
}

// ─── 3. Medical Representative — Performance Appraisal ───────────────────────

export const appraisalTitle = "Medical Representative — Performance Appraisal";
export const appraisalSubtitle = "Final score = 60% Results + 40% Competencies";

export const appraisalHeaderLabels = {
  employee: "Employee name",
  territory: "Territory / line",
  districtManager: "District manager",
  reviewPeriod: "Review period",
  reviewDate: "Review date",
} as const;

export const appraisalOverallLabels = {
  heading: "Overall result",
  resultsScore: "Results score",
  resultsScoreHow: "Total of weighted KPI scores (Section A)",
  competencyScore: "Competency score",
  competencyScoreHow: "From Section B",
  weightedScore: "Weighted score",
  weightedScoreHow: "(Results score × 0.6) + (Competency score × 0.4)",
  complianceCheck: "Compliance check",
  complianceCheckHow: "Passed / Failed (Section C)",
  finalRating: "Final rating (1–5)",
  finalRatingHow: "Weighted score; if compliance failed, maximum 2.0",
  rating: "Rating",
  potential: "Potential (for 9-box)",
  passed: "Passed",
  failed: "Failed",
} as const;

export const appraisalPotentials = { high: "High", medium: "Medium", low: "Low" } as const;
export type AppraisalPotential = keyof typeof appraisalPotentials;

export const appraisalResultsLabels = {
  heading: "A. Results — KPIs (60% of final score)",
  lead: "Achievement = Actual ÷ Target. Convert it to a 1–5 score with the KPI bands in the Rating Guide. Weighted score = Weight × Score.",
  kpi: "KPI",
  weight: "Weight",
  target: "Target",
  actual: "Actual",
  achievement: "Achiev. %",
  score: "Score (1–5)",
  weightedScore: "Wtd. score",
  comments: "Comments",
  total: "Total · Results score (sum of weighted scores)",
} as const;

export type AppraisalKpiKey =
  | "sales_achievement"
  | "focus_products_share"
  | "call_rate"
  | "coverage_target_doctors"
  | "a_class_frequency"
  | "pharmacy_coverage"
  | "crm_data_quality";

/** The paper's seven KPIs and their weights (percent of the Results score). */
export const appraisalKpis: ReadonlyArray<{ key: AppraisalKpiKey; name: string; weight: number }> = [
  { key: "sales_achievement", name: "Sales achievement vs. target (value)", weight: 30 },
  { key: "focus_products_share", name: "Focus products share of sales", weight: 10 },
  { key: "call_rate", name: "Call rate (average calls per day)", weight: 15 },
  { key: "coverage_target_doctors", name: "Coverage of target doctors", weight: 15 },
  { key: "a_class_frequency", name: "A-class doctors visited at planned frequency", weight: 10 },
  { key: "pharmacy_coverage", name: "Pharmacy coverage & stock checks", weight: 10 },
  { key: "crm_data_quality", name: "CRM data quality & on-time reporting", weight: 10 },
];

export const appraisalCompetencyLabels = {
  heading: "B. Competencies (40% of final score)",
  lead: "Rate each competency: 1 Foundation · 2 Proficient · 3 Advanced · 4 Role Model. Gap = Manager rating – Required level (a negative gap is a development need).",
  competency: "Competency",
  type: "Type",
  requiredLevel: "Required level",
  selfRating: "Self rating",
  managerRating: "Manager rating",
  gap: "Gap",
  evidence: "Evidence / example",
  average: "Average",
  match: "Competency match = average of (Manager rating ÷ Required level)",
  score: "Competency score (1–5, using the KPI bands)",
} as const;

export type AppraisalCompetency = {
  key: string;
  name: string;
  type: "Technical" | "Behavioral";
  required: number;
  /** The Competency Survey rows this one summarises — shown as evidence, never copied in unasked. */
  surveyIds: readonly string[];
};

/** The appraisal's twelve competencies, word for word, with the paper's required levels. */
export const appraisalCompetencies: readonly AppraisalCompetency[] = [
  { key: "product_disease_knowledge", name: "Product & disease knowledge", type: "Technical", required: 3, surveyIds: ["T01", "T02"] },
  { key: "customer_targeting", name: "Customer targeting & segmentation", type: "Technical", required: 2, surveyIds: ["T04"] },
  {
    key: "selling_skills",
    name: "Selling skills (call structure, objection handling, closing)",
    type: "Technical",
    required: 2,
    surveyIds: ["T06", "T07", "T08", "T09"],
  },
  { key: "territory_call_planning", name: "Territory & call planning", type: "Technical", required: 2, surveyIds: ["T05"] },
  { key: "market_competitor_awareness", name: "Market & competitor awareness", type: "Technical", required: 2, surveyIds: ["T03", "T11"] },
  { key: "crm_reporting_discipline", name: "CRM use & reporting discipline", type: "Technical", required: 2, surveyIds: ["T12"] },
  { key: "communication_influence", name: "Communication & influence", type: "Behavioral", required: 2, surveyIds: ["B01"] },
  { key: "customer_relationship", name: "Customer relationship building", type: "Behavioral", required: 2, surveyIds: ["B02"] },
  { key: "drive_for_results", name: "Drive for results", type: "Behavioral", required: 2, surveyIds: ["B03"] },
  { key: "teamwork", name: "Teamwork & collaboration", type: "Behavioral", required: 2, surveyIds: ["B05"] },
  { key: "integrity_ethics", name: "Integrity & ethics", type: "Behavioral", required: 3, surveyIds: ["B07", "T13"] },
  { key: "learning_agility", name: "Learning agility & self-development", type: "Behavioral", required: 2, surveyIds: ["B06"] },
];

/** The appraisal's own wording of the four levels (its Rating Guide). */
export const appraisalCompetencyLevels: readonly CompetencyLevel[] = [
  { level: 1, name: "Foundation", meaning: "Knows the basics; needs regular guidance and coaching to apply them." },
  {
    level: 2,
    name: "Proficient",
    meaning: "Applies the competency independently in routine situations. Expected level for an MR.",
  },
  {
    level: 3,
    name: "Advanced",
    meaning: "Applies it well in complex or new situations, adapts the approach, and helps peers.",
  },
  { level: 4, name: "Role Model", meaning: "Consistently excellent; coaches others and sets the standard for the team." },
];

export const appraisalComplianceHeading = "C. Compliance & values — any “No” caps the final rating at 2.0";

export const appraisalComplianceItems: ReadonlyArray<{ key: string; requirement: string }> = [
  { key: "approved_materials", requirement: "Promotes only with approved materials and claims (promotional code)" },
  { key: "adverse_events", requirement: "Reports adverse events & product complaints within timelines" },
  { key: "sops_policies", requirement: "Follows company SOPs, expense and sample policies" },
  { key: "mandatory_training", requirement: "Completed all mandatory training on time" },
];

export const appraisalComplianceLabels = { requirement: "Requirement", yes: "Yes", no: "No", comments: "Comments" } as const;

export const appraisalDevelopmentLabels = {
  heading: "Development & Sign-off",
  keyStrengths: "Key strengths",
  strength: "Strength",
  example: "Specific example / evidence",
  developmentAreas: "Development areas",
  developmentArea: "Development area",
  idp: "Individual development plan (IDP)",
  developmentGoal: "Development goal",
  actionTraining: "Action / training",
  supportFrom: "Support from",
  targetDate: "Target date",
  status: "Status",
  comments: "Comments",
  from: "From",
  signOff: "Sign-off",
  role: "Role",
  name: "Name",
  signature: "Signature",
  date: "Date",
} as const;

export const appraisalParties = { employee: "Employee", districtManager: "District manager", hr: "HR / L&D" } as const;
export type AppraisalParty = keyof typeof appraisalParties;

export const appraisalRatingGuideHeading = "Rating guide";
export const appraisalBandsHeading = "KPI achievement → score (also used for the competency match)";

export const appraisalAchievementBands: ReadonlyArray<{ label: string; score: number; meaning: string; from: number }> = [
  { label: "120% or more", score: 5, meaning: "Outstanding — far above target", from: 120 },
  { label: "105% – 119%", score: 4, meaning: "Exceeds target", from: 105 },
  { label: "95% – 104%", score: 3, meaning: "Meets target", from: 95 },
  { label: "85% – 94%", score: 2, meaning: "Partially meets target", from: 85 },
  { label: "Below 85%", score: 1, meaning: "Below expectations", from: 0 },
];

export const appraisalFinalRatingHeading = "Final rating";

export const appraisalFinalRatings: ReadonlyArray<{ label: string; rating: string; meaning: string; from: number }> = [
  { label: "4.5 – 5.0", rating: "Outstanding", meaning: "Top performer; consider for stretch roles and the talent pool.", from: 4.5 },
  { label: "3.5 – 4.4", rating: "Exceeds expectations", meaning: "Strong performer; delivers above target.", from: 3.5 },
  { label: "2.5 – 3.4", rating: "Meets expectations", meaning: "Solid, fully effective performance.", from: 2.5 },
  { label: "1.5 – 2.4", rating: "Needs improvement", meaning: "Gaps to close; put a clear development plan in place.", from: 1.5 },
  { label: "Below 1.5", rating: "Unsatisfactory", meaning: "Performance improvement plan (PIP) needed.", from: 0 },
];

export const appraisalWorkedExample =
  "Sales achievement 110% → score 4 (weight 30% = 1.20). Call rate 90% → score 2 (weight 15% = 0.30). With all KPIs filled, add the weighted scores to get the Results score. If the Results score is 3.4 and the Competency score is 5, the weighted score is (3.4 × 0.6) + (5 × 0.4) = 4.04 → Exceeds expectations, unless a compliance item is “No”, which caps it at 2.0.";

// ─── What the system reads for each KPI ───────────────────────────────────────
// A KPI is scored only where Phoenix holds ONE figure that means what the paper's line says. Where it
// holds none, or holds a figure that is not the same thing, the row says so and shows what the system
// does measure beside it — never a typed number, never a blend (owner, 2026-09-04: AM against its
// target and PM against its target, "don't never get average").

export const appraisalKpiSources: Record<AppraisalKpiKey, { scored: boolean; source: string }> = {
  sales_achievement: {
    scored: true,
    source: "Published Monthly Closing: sales ÷ target over the months of the review year that carry a target.",
  },
  focus_products_share: {
    scored: true,
    source:
      "Published Monthly Closing: the sales value of the line's focus products ÷ the value of everything the rep sold, against the target share set in Settings.",
  },
  call_rate: {
    scored: true,
    source:
      "Phoenix CRM KPIs: AM calls against the AM target and PM calls against the PM target, each over the rep's own working days. Two halves, half the weight each, never blended into one rate.",
  },
  coverage_target_doctors: {
    scored: true,
    source: "Phoenix CRM KPIs: planned doctors visited ÷ planned doctors, month by month.",
  },
  a_class_frequency: {
    scored: true,
    source:
      "Phoenix CRM KPIs: planned doctors visited at their planned frequency ÷ planned doctors. Every doctor on the plan: Phoenix holds no class on a doctor.",
  },
  pharmacy_coverage: {
    scored: true,
    source:
      "Phoenix CRM KPIs: pharmacy visits ÷ (the rep's working days × the visits a day set in Settings). Stock checks are not measured.",
  },
  crm_data_quality: {
    scored: false,
    source: "Not scored yet: CRM data quality and on-time reporting have no agreed measure in Phoenix.",
  },
};

export const appraisalProvisionalNote =
  "Provisional: the Results score uses only the KPIs that carry a figure today. It is final once every KPI is scored — CRM data quality has no agreed measure yet.";

export const repDevelopmentStatus = {
  notStarted: "Not started",
  waitingForRep: "Waiting for the rep",
  waitingForManager: "Waiting for the District Manager",
  readyToMeet: "Ready to discuss",
  agreed: "Agreed",
  draft: "Draft",
  shared: "Shared with the rep",
  acknowledged: "Acknowledged",
  // The Field Coaching Report's chain after the rep (owner, 13 Dec 2026): the Training Manager, then the
  // second line — the District Manager's own manager.
  waitingForTrainingManager: "Waiting for the Training Manager",
  waitingForSecondLine: "Waiting for the second line",
  completed: "Acknowledged by all",
  notHeld: "Visit did not take place",
} as const;

export const repDevelopmentAcknowledge = {
  rep: "I have read this and discussed it with my District Manager.",
  trainingManager: "I have read this report and will follow the agreed actions.",
  secondLine: "I have read this report and will follow the agreed actions with the District Manager.",
  manager: "I confirm this as the District Manager.",
  hr: "I confirm this for HR / L&D.",
} as const;
