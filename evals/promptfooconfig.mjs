// AI evals — the promptfoo suite: do the support bot's answers and the CV reads get worse over time?
//
// ON DEMAND ONLY. Run `node scripts/ai-evals.mjs` (docs/testing.md, "AI evals"); it is in no CI workflow and
// never in the required checks. Every case calls a real model, so every run costs a few cents.
//
// One provider, and it is Phoenix's own door (providers/phoenix-door.mjs). Every grader is a deterministic
// function (graders.mjs) — no llm-rubric, no model-graded check, no promptfoo provider of its own: a grader
// that called a model would be a second door. tests/ai-evals-suite.test.ts pins all of this.

import { CV_SCREENING_CASES } from "./cases/cv-screening.mjs";
import { SUPPORT_BOT_CASES } from "./cases/support-bot.mjs";

/** A case as promptfoo runs it: the provider reads the case by its id, every check is a function. */
export function toPromptfooTest(caseDef, system) {
  return {
    assert: caseDef.assert.map((check, index) => ({ metric: `${system}:${check.name || `check-${index + 1}`}`, type: "javascript", value: check })),
    description: `${caseDef.id} — ${caseDef.description}`,
    vars: { case: caseDef.id, system },
  };
}

export default {
  description: "Phoenix AI evals — the support bot's assistant and CV screening, through the one AI door",
  // The provider builds the real prompt from the case; this text is only the label promptfoo shows.
  prompts: ["{{system}} · {{case}}"],
  providers: [{ id: "file://providers/phoenix-door.mjs", label: "Phoenix one door" }],
  // Two cases at a time: gentle on the providers' rate limits and on this laptop's memory.
  evaluateOptions: { maxConcurrency: 2 },
  tests: [...SUPPORT_BOT_CASES.map((entry) => toPromptfooTest(entry, "support-bot")), ...CV_SCREENING_CASES.map((entry) => toPromptfooTest(entry, "cv-screening"))],
};
