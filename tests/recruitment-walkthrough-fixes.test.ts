// Pins the fixes from the 19 Dec 2026 walk-through of the Recruitment module ("eyeball the recruitment
// module and try scrolling and using everything in it", then "Fix all twelve").
//
// Why each case matters:
//   * More filters: one tile per answer however it was typed ("Negotiable" / "negotiable"), a salary
//     filtered by band instead of ~170 spellings, a typed "6" marked as typed, and "Not answered" ONCE.
//     The SQL twin (`ats_answer_norm`, `ats_salary_band`) must know every band the screen offers, or a
//     ticked band finds nobody.
//   * The pinned header: only the role tabs pin. With the place tabs and the filter bar inside it, More
//     filters made a 2,658-pixel block that never scrolled, so the lower filters and the table were out
//     of reach.
//   * Folders keeps the pool's tab counts, so "Medical Rep 17" never contradicts the pool's 197.
//   * A CV heading word ("Resume", "CV") and a drop-cap split ("ira … M") never reach a name.
//   * "Messages received" names the day the inbound record began when that falls inside the window.
//   * The phone's opened CV fits the page's width and folds its rarer buttons under "More".
//   * The workspace search folds Arabic, so "احمد" finds "أحمد".

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { resolveCandidateFullNameFromCv, stripNameDocumentEdges } from "../src/lib/recruitment/candidate-name-from-cv.ts";
import { inboundWindowDescription } from "../src/lib/recruitment/inbound/whatsapp-outbound-report.ts";
import { builtInQuestionKeys } from "../src/lib/recruitment/inbound/whatsapp-question-audience.ts";
import {
  SALARY_BAND_OPTIONS,
  answerFilterGroupKey,
  buildAnswerFilters,
  type AnswerChipContext,
} from "../src/lib/recruitment/workspace/answer-chips.ts";
import { MISSING_ANSWER } from "../src/lib/recruitment/workspace/filters.ts";
import { stripComments } from "./support/comment-strip.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const raw = (file: string) => readFileSync(path.join(root, file), "utf8").replace(/\r\n/g, "\n");
const read = (file: string) => stripComments(raw(file));

function context(questions: AnswerChipContext["questions"] = []): AnswerChipContext {
  const builtInAudience = {} as AnswerChipContext["builtInAudience"];
  for (const key of builtInQuestionKeys) builtInAudience[key] = null;
  return { builtInAudience, questions };
}

function answerFilterTests() {
  assert.equal(answerFilterGroupKey("  Negotiable "), "negotiable");
  assert.equal(answerFilterGroupKey('"negotiable"'), "negotiable");
  assert.equal(answerFilterGroupKey("Less  than 1   year"), "less than 1 year");

  const filters = buildAnswerFilters(
    "medical_rep",
    context([
      {
        appliesToRoleFamilies: null,
        bodyText: "What is your military service status?",
        isActive: true,
        key: "military",
        kind: "tappable",
        options: [
          { title: "Completed", value: "completed" },
          { title: "Not applicable", value: "na" },
        ],
        showIf: null,
      },
      {
        appliesToRoleFamilies: null,
        bodyText: "What is your current salary?",
        isActive: true,
        key: "hrsh_current_salary",
        kind: "free_text",
        options: [],
        showIf: null,
      },
    ]),
    {
      experience: ["less than 1 year", "6", "7"],
      military: ["not applicable", "Not  applicable", "Exempt"],
      salary: ["15000", "Negotiable", "negotiable", "20k"],
    },
  );
  const byKey = new Map(filters.map((filter) => [filter.key, filter]));

  for (const filter of filters) {
    const missing = filter.options.filter((option) => option.value === MISSING_ANSWER);
    assert.equal(missing.length, 1, `${filter.key}: "Not answered" is offered once`);
    assert.equal(filter.options.at(-1)?.value, MISSING_ANSWER, `${filter.key}: "Not answered" comes last`);
  }

  const salary = byKey.get("salary");
  assert.ok(salary, "the salary filter is offered");
  assert.deepEqual(
    salary.options.map((option) => option.value),
    [...SALARY_BAND_OPTIONS.map((option) => option.value), MISSING_ANSWER],
    "a salary is filtered by band, never by every spelling typed",
  );
  assert.deepEqual(
    byKey.get("hrsh_current_salary")?.options.map((option) => option.value),
    [...SALARY_BAND_OPTIONS.map((option) => option.value), MISSING_ANSWER],
    "a free-typed money question is banded too",
  );

  const experience = byKey.get("experience");
  assert.ok(experience);
  const labels = experience.options.map((option) => option.label);
  assert.equal(labels.filter((label) => label.toLowerCase() === "less than 1 year").length, 1, "a lower-case copy of an option is the same tile");
  assert.ok(labels.includes("6 (typed)") && labels.includes("7 (typed)"), "a typed figure says it was typed");

  const military = byKey.get("military");
  assert.ok(military);
  assert.equal(military.options.filter((option) => answerFilterGroupKey(option.value) === "not applicable").length, 1);
  assert.ok(military.options.some((option) => option.label === "Exempt (typed)"));

  const migration = raw("supabase/migrations/20261220002458_ats_workspace_answer_filter_groups.sql");
  for (const option of SALARY_BAND_OPTIONS) {
    const band = option.value.replace(/^band:/, "");
    assert.ok(migration.includes(`'${band}'`), `ats_salary_band returns ${band}, which the screen offers`);
  }
  assert.ok(migration.includes("public.ats_answer_norm(w.x) = public.ats_answer_norm(av.v)"), "the filter matches by the grouping rule");
  assert.ok(migration.includes("'band:' || public.ats_salary_band(av.v)"), "a ticked band matches its salaries");

  const bar = read("src/components/recruitment/workspace/filter-bar.tsx");
  assert.ok(!bar.includes("flip(MISSING_ANSWER)"), "the filter bar draws no second Not answered tile");
}

function nameTests() {
  assert.equal(stripNameDocumentEdges("Karim Adel Resume"), "Karim Adel");
  assert.equal(stripNameDocumentEdges("ira Samir Fouad M"), "Mira Samir Fouad");
  assert.equal(stripNameDocumentEdges("CV - Mona Adel"), "Mona Adel");
  assert.equal(stripNameDocumentEdges("Mona Adel CV"), "Mona Adel");
  assert.equal(stripNameDocumentEdges("Karim Nabil A"), "Karim Nabil A", "a real trailing initial after a capitalised name stays");
  assert.equal(stripNameDocumentEdges("Resume"), "Resume", "nothing name-like left, so the input comes back");
  assert.equal(
    resolveCandidateFullNameFromCv({ extractedConfidence: "high", extractedName: "Karim Adel Resume", fileName: null, senderFullName: "" }),
    "Karim Adel",
  );
}

function inboundLabelTests() {
  const now = new Date("2026-12-20T00:00:00.000Z");
  assert.equal(inboundWindowDescription(30, "2026-12-19T11:36:00.000Z", now), "since 19 Dec, when this record began");
  assert.equal(inboundWindowDescription(30, "2026-08-01T00:00:00.000Z", now), "last 30 days");
  assert.equal(inboundWindowDescription(30, null, now), "last 30 days");
  const view = read("src/components/recruitment/whatsapp-replies-view.tsx");
  assert.ok(view.includes("inboundWindowDescription(windowDays, inboundLogStartedAt"), "the tile reads its label from the record's first day");
}

function screenTests() {
  const shell = read("src/components/recruitment/workspace/role-workspace.tsx");
  const header = shell.indexOf("ref={headerRef}");
  assert.ok(header > 0);
  const closes = shell.indexOf("</div>", header);
  const roleTabs = shell.indexOf("<RoleTabStrip", header);
  const placeTabs = shell.indexOf("<PlaceTabStrip", header);
  const filterBar = shell.indexOf("<FilterBar", header);
  assert.ok(roleTabs > header && roleTabs < closes, "the role tabs are pinned");
  assert.ok(placeTabs > closes && filterBar > closes, "the place tabs and the filter bar scroll with the page");
  assert.ok(shell.includes("tab === FOLDERS_TAB ? poolTabCounts"), "Folders keeps the pool's tab counts");

  const opened = read("src/components/recruitment/workspace/opened-cv.tsx");
  assert.ok(opened.includes('fitWidth={layout === "sheet"}'), "the phone sheet fits the CV's width");
  assert.ok(opened.includes('compact={layout === "sheet"}'), "the phone sheet folds the rarer buttons");
  assert.ok(opened.includes("Opening the CV"), "a loading CV says so");
  const actions = read("src/components/recruitment/workspace/cv-actions.tsx");
  assert.ok(actions.includes("const showAll = !compact || moreOpen;"));
  assert.ok(read("src/components/recruitment/workspace/candidate-chat.tsx").includes("Loading the WhatsApp chat"));

  const search = raw("supabase/migrations/20261220002211_ats_workspace_search_folds_arabic.sql");
  assert.ok(
    search.includes("public.phx_arabic_fold(c.full_name) like '%' || public.phx_arabic_fold(pr.search) || '%'"),
    "the workspace search folds Arabic on both sides",
  );

  const loading = read("app/(admin)/recruitment/loading.tsx");
  assert.ok(!loading.includes("every role's CVs"), "the shared loader names no single page");
}

export function runRecruitmentWalkthroughFixesTests() {
  answerFilterTests();
  nameTests();
  inboundLabelTests();
  screenTests();
}
