---
name: ai-provider-pinned-to-anthropic-on-his-word
description: "Production runs AI_PROVIDER=anthropic on BOTH Railway services (his pick, 26 Oct 2026). Since 21 Dec 2026 (his word, \"OpenAI takes over\") the pin keeps Claude FIRST and OpenAI as the backup when every Anthropic key refuses."
metadata:
  node_type: memory
  type: project
  originSessionId: a898f449-a54d-447a-86d5-7ce7f549cd63
  modified: 2026-12-21T21:26:51.124Z
---

Owner chose "Anthropic first" on 25 Oct 2026 ~23:59 Cairo, after OpenAI had refused its key (401) on every call since 24 Oct 20:48. Set `AI_PROVIDER=anthropic` on `phoenix-people-workforce` and `phoenix-workforce-worker` (production). The pin keeps the Anthropic accounts in order (key 1 → key 2); Groq speech-to-text is unaffected.

**Changed 21 Dec 2026 ~23:40 Cairo, his answer "OpenAI takes over (Recommended)":** both shared Anthropic keys (`ANTHROPIC_API_KEY`, `ANTHROPIC_API_KEY_2`) turned out to be ONE organization, out of credit from 02:25, and every AI feature stopped while the pin left OpenAI unasked. Now, under the same pin, Claude stays first and OpenAI answers only when every Anthropic key refuses for credit or key (`planAiProviders`, `planSalesAi`). OpenAI was out of credit that night too, so the backup needs his top-up to work.

**Why:** he wants Claude as the writer but never again a whole day with no AI because one account ran dry.
**How to apply:** keep the pin; never move OpenAI first, never remove `AI_PROVIDER` on your own reading. A fallback only helps if it is a different, funded account — two keys of one organization are one account. Rule: `.claude/rules/platform-ai.md`, first bullet.
