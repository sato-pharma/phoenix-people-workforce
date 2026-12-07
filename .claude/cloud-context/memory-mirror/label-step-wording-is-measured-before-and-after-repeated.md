---
name: label-step-wording-is-measured-before-and-after-repeated
description: "Phoenix Support — any change to what the label step reads (a page's questions line or an intent line in understanding.ts) is measured with scripts/support-bot-question-test.ts before AND after, several runs; one run is a sample, and intent-line examples reshuffle unrelated questions."
metadata:
  node_type: memory
  type: project
  originSessionId: 2346d43d-c516-4206-9720-0e16a32dcfa8
  modified: 2026-12-07T22:05:14.679Z
---

**Phoenix Support (module `support-bot`).** A change to what the label step reads — a guide page's `questions` line, or a line of `SUPPORT_UNDERSTANDING_INSTRUCTIONS` in `src/lib/support-bot/understanding.ts` — is measured with `scripts/support-bot-question-test.ts` before AND after, at least three runs of all 40 questions each, plus a set of everyday validation messages. One run is a sample, never a result.

Measured on 7 Dec 2026 (PR 988, account `docs/support-bot-question-test-2026-12.md`), ten wordings, `claude-haiku-5-5`:

- The model swings between runs on one prompt, and every wording change reshuffled three to five unrelated questions.
- Examples added to the `how_to` line sent "Where are the CVs sent to me?" to `request_status` 9 times of 9 and an Arabic list of waiting doctors to the wrong validation guide 3 of 3; putting that one line back fixed both 4 of 4.
- A negative sentence pulls: "never leave days" in the sales page's line drew "Where do I see my sales vs target?" to the leave balance 5 of 5. Name an example only under the label it belongs to.
- Where a sentence sits matters: "a plain hello is sure" in the "confident" paragraph made other short messages "not sure"; in the `greeting` line it did not.
- The page line is the safer tool; change the fewest intent lines.
- A `questions` line is outside `supportGuideFingerprint`, so tuning it un-approves no page; the label step reads only its first `SUPPORT_PAGE_QUESTIONS_MAX_CHARS` (300).
- In almost every miss the PAGE was named right and the TOPIC wrong, and the desk follows the topic. The owner decided it for ONE topic on 8 Dec 2026 ("let a page Phoenix Support is sure of outrank the leave-balance topic"): a sure page or saved answer outranks leave balance, except the leave page itself (`SUPPORT_LEAVE_BALANCE_GUIDE` in `coach.ts`); eight runs measured 91.6% without it, 94.4% with it. Every other topic still decides — do not widen it unasked. It does NOT fix question 22, which names no page on the shipped wording.

**Why:** two and a half hours went to chasing single questions; the misses only moved. Result shipped: 74.2% right before, 92.5% on the wording that shipped (148 of 160, four runs), the Arabic monthly-sales question (22) worse. A narrowed `product_question` line measured 95.0% but was put back on the owner's word (7 Dec 23:45 Cairo, "undo that one line"): a medical question about ANY medicine is the Product Manager's, and `tests/support-bot-rules.test.ts` refuses a line narrowed to the company's own medicines. A line changed after the measurement means the measurement is run again before the merge.

**A fifth run on the shipped wording** (a second session, 7 Dec 23:57 to 8 Dec 00:01 Cairo, commit `52b23eb00`, all `claude-haiku-5-5`): question 24 right 6 of 6; one full run of all 52 gave 47 right, 2 hand-overs by design, 0 although covered, 0 wrong page, 3 not answered, 0 rule breaks; 37 of the 40 questions, so the pooled figure is 185 of 200, still 92.5%. The misses were questions 2 and 22 (the leave balance) and **question 26, "How much incentive will I get?" — read as a payslip question but "not sure", so a menu, no figure**. Question 26 was right on every earlier run. This run is in the report since the desk-rule PR of 8 Dec 2026.

**How to apply:** run it one process at a time from a worktree with `railway run --project dc218ad3-99b7-4aff-be38-953a57524a71 --service phoenix-people-workforce --environment production -- node --no-warnings --experimental-strip-types --experimental-specifier-resolution=node --import ./tests/register-alias-loader.mjs scripts/support-bot-question-test.ts --out <file>`; about 1.5 minutes and three US cents a run; it writes nothing to production.
