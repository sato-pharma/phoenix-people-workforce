import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  appraisalAchievementBands,
  appraisalCompetencies,
  appraisalCompetencyLevels,
  appraisalComplianceHeading,
  appraisalComplianceItems,
  appraisalFinalRatings,
  appraisalKpiSources,
  appraisalKpis,
  appraisalParties,
  appraisalProvisionalNote,
  appraisalSubtitle,
  appraisalTitle,
  appraisalWorkedExample,
  competencies,
  competencyHowTo,
  competencyRules,
  competencyScale,
  competencySurveyTitle,
  competencyTargetLevelsNote,
  competencyTrainingOwner,
  fieldCoachingNotObserved,
  fieldCoachingScale,
  fieldCoachingSections,
  fieldCoachingTitle,
  fieldCoachingVisitTypes,
  parseRepDevelopmentTab,
  repDevelopmentTabOrder,
  repDevelopmentTabs,
  repDevelopmentTitle,
} from "../src/lib/coaching/rep-development/vocabulary.ts";
import { stripComments, stripSqlComments } from "./support/comment-strip.ts";

// THE THREE REP DEVELOPMENT FORMS SPEAK THEIR PAPERS' WORDS (owner, 9 Dec 2026, for Salma Labib,
// Training Manager: "these are the application's forms"). Every string below is copied from "Field
// Coaching Report", "MR Competency Survey" and "MR Performance Appraisal Form". Change a word here
// only when she changes the paper.

function runFieldCoachingReport() {
  assert.equal(repDevelopmentTitle, "Rep Development");
  assert.deepEqual(repDevelopmentTabOrder, ["coaching", "competency", "appraisal"]);
  assert.deepEqual(repDevelopmentTabs, {
    appraisal: "Performance Appraisal",
    coaching: "Field Coaching Report",
    competency: "Competency Survey",
  });
  assert.equal(parseRepDevelopmentTab("appraisal"), "appraisal");
  assert.equal(parseRepDevelopmentTab("payroll"), "coaching", "an unknown tab opens the first form, never an error");
  assert.equal(parseRepDevelopmentTab(null), "coaching");

  assert.equal(fieldCoachingTitle, "Field Coaching Report");
  assert.deepEqual(
    fieldCoachingSections.map((section) => [section.number, section.key, section.skills.length]),
    [
      [1, "knowledge", 5],
      [2, "pre_call_planning", 2],
      [3, "opening_the_call", 4],
      [4, "listen_drill_down", 2],
      [5, "personalize_the_message", 2],
      [6, "handling_objections", 1],
      [7, "commitment", 3],
      [8, "territory_management", 6],
    ],
    "the paper's eight sections, in its order, with its twenty-five skills",
  );
  const skillKeys = fieldCoachingSections.flatMap((section) => section.skills.map((skill) => skill.key));
  assert.equal(skillKeys.length, 25);
  assert.equal(new Set(skillKeys).size, 25, "a skill key stores one rating, so no two skills may share one");
  assert.deepEqual(
    fieldCoachingSections[0]?.skills.map((skill) => skill.name),
    [
      "Customer understanding",
      "Medical / product knowledge",
      "Competitor intelligence (knowledge)",
      "Feedback (constructive & detailed)",
      "Communication approach",
    ],
  );
  assert.deepEqual(fieldCoachingSections[5]?.skills, [{ key: "ache_model", name: "Apply the ACHE model" }]);
  assert.deepEqual(fieldCoachingScale, [
    { label: "Needs development", score: 1 },
    { label: "Developing", score: 2 },
    { label: "Competent", score: 3 },
    { label: "Role model", score: 4 },
  ]);
  assert.deepEqual(fieldCoachingNotObserved, { label: "Not observed during this visit", short: "N/O" });
  assert.deepEqual(fieldCoachingVisitTypes, { coaching: "Coaching", evaluation: "Evaluation" });
}

function runCompetencySurvey() {
  assert.equal(competencySurveyTitle, "MR Competency Survey");
  assert.deepEqual(
    competencies.map((competency) => competency.id),
    [
      "T01", "T02", "T03", "T04", "T05", "T06", "T07", "T08", "T09", "T10", "T11", "T12", "T13",
      "B01", "B02", "B03", "B04", "B05", "B06", "B07", "B08",
    ],
    "thirteen technical and eight behavioral competencies, in the paper's order",
  );
  for (const competency of competencies) {
    assert.equal(competency.group, competency.id.startsWith("T") ? "technical" : "behavioral", competency.id);
    assert.ok(competency.name.trim() && competency.goodLooksLike.trim(), `${competency.id} carries the paper's name and example`);
  }
  // "Target levels: Proficient (2) for most competencies; Advanced (3) for product knowledge, core
  // selling skills and communication."
  assert.deepEqual(
    competencies.filter((competency) => competency.target === 3).map((competency) => competency.id),
    ["T01", "T06", "T07", "T08", "T09", "B01"],
  );
  assert.ok(competencies.every((competency) => competency.target === 2 || competency.target === 3));
  assert.match(competencyTargetLevelsNote, /Proficient \(2\) for most competencies; Advanced \(3\)/);
  assert.deepEqual(
    competencyScale.map((level) => [level.level, level.name]),
    [
      [1, "Foundation"],
      [2, "Proficient"],
      [3, "Advanced"],
      [4, "Role Model"],
    ],
  );
  assert.deepEqual(competencyRules, [
    { measure: "Gap", rule: "Target level - DM rating (0 if at or above target)." },
    { measure: "Priority", rule: "High = 2+ levels below target | Medium = 1 below | Met = at or above." },
    {
      measure: "Self vs DM",
      rule: "A difference of 2 or more either way is a discussion point: +2 = blind spot, -2 = low confidence.",
    },
    { measure: "Team priority", rule: "High = 50%+ of reps below target | Medium = 25-49% | Low = under 25%." },
  ]);
  assert.deepEqual(
    competencyHowTo.map((step) => step.who),
    ["MR", "DM", "MR + DM", "L&D"],
    "the paper's steps, without printing a form and typing into the Team TNA sheet",
  );
  assert.match(competencyHowTo[1]?.what ?? "", /before looking at the self-rating/);

  // The owner's golden rule: product and medical knowledge belong to the Product Manager, never the
  // Training Manager.
  assert.equal(competencyTrainingOwner("T01"), "Product Manager");
  assert.equal(competencyTrainingOwner("T02"), "Product Manager");
  for (const competency of competencies.filter((entry) => entry.id !== "T01" && entry.id !== "T02")) {
    assert.equal(competencyTrainingOwner(competency.id), "Training Manager", competency.id);
  }
}

function runPerformanceAppraisal() {
  assert.equal(appraisalTitle, "Medical Representative — Performance Appraisal");
  assert.equal(appraisalSubtitle, "Final score = 60% Results + 40% Competencies");

  assert.deepEqual(
    appraisalKpis.map((kpi) => [kpi.key, kpi.name, kpi.weight]),
    [
      ["sales_achievement", "Sales achievement vs. target (value)", 30],
      ["focus_products_share", "Focus products share of sales", 10],
      ["call_rate", "Call rate (average calls per day)", 15],
      ["coverage_target_doctors", "Coverage of target doctors", 15],
      ["a_class_frequency", "A-class doctors visited at planned frequency", 10],
      ["pharmacy_coverage", "Pharmacy coverage & stock checks", 10],
      ["crm_data_quality", "CRM data quality & on-time reporting", 10],
    ],
  );
  assert.equal(appraisalKpis.reduce((sum, kpi) => sum + kpi.weight, 0), 100, "the seven weights make 100%");
  assert.deepEqual(Object.keys(appraisalKpiSources).sort(), appraisalKpis.map((kpi) => kpi.key).sort());
  assert.deepEqual(
    appraisalKpis.filter((kpi) => appraisalKpiSources[kpi.key].scored).map((kpi) => kpi.key),
    ["sales_achievement", "focus_products_share", "call_rate", "coverage_target_doctors", "a_class_frequency", "pharmacy_coverage"],
    "six KPIs have a measure (owner, 9 Dec 2026); CRM data quality has none and is never scored",
  );
  for (const kpi of appraisalKpis) {
    const { scored, source } = appraisalKpiSources[kpi.key];
    assert.equal(source.startsWith("Not scored yet:"), !scored, `${kpi.key}: an unscored KPI says so and says why`);
  }
  assert.match(appraisalKpiSources.sales_achievement.source, /^Published Monthly Closing:/, "sales come from the published closing");
  assert.match(
    appraisalKpiSources.call_rate.source,
    /AM calls against the AM target and PM calls against the PM target.*Two halves, half the weight each, never blended into one rate\./,
    "the call rate is two halves, never one rate",
  );
  assert.match(appraisalKpiSources.a_class_frequency.source, /Every doctor on the plan: Phoenix holds no class on a doctor\./, "it says plainly that it is not A-class only");
  assert.match(appraisalKpiSources.focus_products_share.source, /against the target share set in Settings\.$/);
  assert.match(appraisalKpiSources.pharmacy_coverage.source, /the visits a day set in Settings\)\. Stock checks are not measured\.$/);
  assert.match(appraisalProvisionalNote, /CRM data quality has no agreed measure yet\.$/, "the score stays provisional, and it says which KPI keeps it so");

  assert.equal(appraisalCompetencies.length, 12);
  assert.equal(new Set(appraisalCompetencies.map((entry) => entry.key)).size, 12);
  assert.deepEqual(
    appraisalCompetencies.map((entry) => entry.type),
    [...Array<string>(6).fill("Technical"), ...Array<string>(6).fill("Behavioral")],
    "six technical, then six behavioral",
  );
  assert.deepEqual(
    appraisalCompetencies.filter((entry) => entry.required === 3).map((entry) => entry.key),
    ["product_disease_knowledge", "integrity_ethics"],
  );
  assert.ok(appraisalCompetencies.every((entry) => entry.required === 2 || entry.required === 3));
  const surveyIds = new Set(competencies.map((competency) => competency.id));
  const used = appraisalCompetencies.flatMap((entry) => entry.surveyIds);
  for (const id of used) assert.ok(surveyIds.has(id), `${id} is shown as evidence, so it must be a survey row`);
  assert.equal(new Set(used).size, used.length, "a survey row is evidence for one appraisal competency only");
  assert.ok(appraisalCompetencies.every((entry) => entry.surveyIds.length > 0), "every appraisal competency has survey evidence");
  assert.deepEqual(
    appraisalCompetencyLevels.map((level) => level.name),
    ["Foundation", "Proficient", "Advanced", "Role Model"],
  );

  assert.equal(appraisalComplianceHeading, "C. Compliance & values — any “No” caps the final rating at 2.0");
  assert.deepEqual(
    appraisalComplianceItems.map((item) => item.key),
    ["approved_materials", "adverse_events", "sops_policies", "mandatory_training"],
  );
  assert.deepEqual(appraisalParties, { districtManager: "District manager", employee: "Employee", hr: "HR / L&D" });

  assert.deepEqual(
    appraisalAchievementBands.map((band) => [band.label, band.score, band.from]),
    [
      ["120% or more", 5, 120],
      ["105% – 119%", 4, 105],
      ["95% – 104%", 3, 95],
      ["85% – 94%", 2, 85],
      ["Below 85%", 1, 0],
    ],
  );
  assert.deepEqual(
    appraisalFinalRatings.map((band) => [band.label, band.rating, band.from]),
    [
      ["4.5 – 5.0", "Outstanding", 4.5],
      ["3.5 – 4.4", "Exceeds expectations", 3.5],
      ["2.5 – 3.4", "Meets expectations", 2.5],
      ["1.5 – 2.4", "Needs improvement", 1.5],
      ["Below 1.5", "Unsatisfactory", 0],
    ],
  );
  assert.match(appraisalWorkedExample, /\(3\.4 × 0\.6\) \+ \(5 × 0\.4\) = 4\.04 → Exceeds expectations/);
  assert.match(appraisalWorkedExample, /which caps it at 2\.0\.$/);
}

// The three tables are reached only through the app, which scopes every read per viewer. A grant to a
// browser role would hand the District Manager's half of a survey to the rep it is hidden from.
function runTheTablesAreServiceRoleOnly() {
  const sql = stripSqlComments(
    readFileSync(new URL("../supabase/migrations/20261209021611_rep_development_forms.sql", import.meta.url), "utf8"),
  );
  const tables = ["rep_field_coaching_reports", "rep_competency_surveys", "rep_performance_appraisals"];
  assert.deepEqual(
    [...sql.matchAll(/create table if not exists public\.(\w+)/g)].map((match) => match[1]),
    tables,
    "three tables, one per form, and nothing else",
  );
  for (const table of tables) {
    assert.ok(sql.includes(`alter table public.${table} enable row level security;`), `${table}: row level security on`);
    assert.ok(
      sql.includes(`revoke all on table public.${table} from public, anon, authenticated;`),
      `${table}: nothing for the browser roles`,
    );
    assert.ok(sql.includes(`grant all on table public.${table} to service_role;`), `${table}: the app's own role`);
    assert.match(
      sql,
      new RegExp(`create policy ${table}_service_role on public\\.${table}\\s+for all to service_role using \\(true\\) with check \\(true\\);`),
      `${table}: its one policy is the service role's`,
    );
  }
  assert.deepEqual(
    [...sql.matchAll(/\bgrant\b[^;]*;/g)].map((match) => match[0]).filter((grant) => /\b(anon|authenticated|public)\s*;/.test(grant)),
    [],
    "no grant to anon, authenticated or public",
  );
  assert.equal([...sql.matchAll(/create policy /g)].length, 3, "no policy for a browser role");
  assert.match(sql, /constraint rep_competency_surveys_one_per_cycle unique \(rep_hr_id, cycle_key\)/, "one survey per rep per cycle");
  assert.match(sql, /constraint rep_performance_appraisals_one_per_year unique \(rep_hr_id, review_year\)/, "one appraisal per rep per year");
  assert.match(sql, /constraint rep_performance_appraisals_year check \(review_year between 2026 and 2100\)/);
  assert.equal(
    [...sql.matchAll(/references public\.employees \(hr_id\) on update cascade on delete restrict/g)].length,
    6,
    "every person column is a real employee, and a person with a form cannot be deleted from under it",
  );
  assert.doesNotMatch(sql, /\b(drop table|truncate|delete from|insert into|update public\.)/i, "additive only: nothing existing is touched and nothing is seeded");

  const source = stripComments(readFileSync(new URL("../src/lib/coaching/rep-development/service.ts", import.meta.url), "utf8"));
  assert.deepEqual(
    [...new Set([...source.matchAll(/\.from\("(\w+)"\)/g)].map((match) => match[1]))].sort(),
    [...tables].sort(),
    "the service reads and writes its own three tables and no other — the Team Coaching Skills Survey is not touched",
  );
}

// The Settings tab's one row (owner, 9 Dec 2026: "make a settings tab to control such rules"). The
// same boundary as the three forms: the app's own role and nobody else, one row for ever, and only
// one file that names the table.
function runTheSettingsTableIsServiceRoleOnly() {
  const sql = stripSqlComments(
    readFileSync(new URL("../supabase/migrations/20261209044557_rep_development_settings.sql", import.meta.url), "utf8"),
  );
  const table = "rep_development_settings";
  assert.deepEqual([...sql.matchAll(/create table if not exists public\.(\w+)/g)].map((match) => match[1]), [table], "one table and nothing else");
  assert.ok(sql.includes(`alter table public.${table} enable row level security;`), "row level security on");
  assert.ok(sql.includes(`revoke all on table public.${table} from public, anon, authenticated;`), "nothing for the browser roles");
  assert.ok(sql.includes(`grant all on table public.${table} to service_role;`), "the app's own role");
  assert.match(
    sql,
    new RegExp(`create policy ${table}_service_role on public\\.${table}\\s+for all to service_role using \\(true\\) with check \\(true\\);`),
    "its one policy is the service role's",
  );
  assert.deepEqual(
    [...sql.matchAll(/\bgrant\b[^;]*;/g)].map((match) => match[0]).filter((grant) => /\b(anon|authenticated|public)\s*;/.test(grant)),
    [],
    "no grant to anon, authenticated or public",
  );
  assert.match(sql, /constraint rep_development_settings_one_row check \(id = 1\)/, "one row, for ever");
  assert.match(sql, /constraint rep_development_settings_rules_object check \(jsonb_typeof\(rules\) = 'object'\)/, "the rules are one object");
  assert.match(
    sql,
    /insert into public\.rep_development_settings \(id\) values \(1\) on conflict \(id\) do nothing;/,
    "seeded empty, so every rule starts at the code's default; a second run changes nothing",
  );
  assert.doesNotMatch(sql, /\b(drop table|truncate|delete from|update public\.)/i, "additive only");

  const read = (path: string) => stripComments(readFileSync(new URL(path, import.meta.url), "utf8"));
  const store = read("../src/lib/coaching/rep-development/settings-store.ts");
  assert.deepEqual([...new Set([...store.matchAll(/\.from\("(\w+)"\)/g)].map((match) => match[1]))], [table], "the store reads and writes that one table");
  assert.match(store, /\.upsert\(\{ id: 1, rules: settings, /, "a save writes the whole set of rules onto the one row");
  for (const other of ["service.ts", "notify.ts", "appraisal-figures.ts"]) {
    assert.doesNotMatch(read(`../src/lib/coaching/rep-development/${other}`), /\.from\("rep_development_settings"\)/,`${other} goes through the store`);
  }
}

export function runRepDevelopmentVocabularyTests() {
  runFieldCoachingReport();
  runCompetencySurvey();
  runPerformanceAppraisal();
  runTheTablesAreServiceRoleOnly();
  runTheSettingsTableIsServiceRoleOnly();
}
