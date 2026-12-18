---
name: the-ai-models-audit-page-and-the-signboard-test-of-15-dec
description: AI models audit (15 Dec 2026) - the owner's private page, the 40-photo signboard test that keeps Sonnet, and OpenAI out of credit since that day
metadata:
  type: project
---

The audit of every AI model Phoenix could use is ONE page, updated in place: https://claude.ai/artifact/BpwSZYhPkjiNUUFsvBi7Wq (145 entries, all 124 modules mapped, prices, free plans).

Measured 15 Dec 2026:
- **OpenAI account has no credit** (429 `credit_balance_exhausted` from 18:34 to 19:10 Cairo, the last after the owner said it had credit; the key in `.env.local` sees ONE organization, his "Personal" one, so credit bought anywhere else, ChatGPT included, does not reach it; moderation still answers). Re-test before repeating it. Until topped up, Cloudflare BGE-M3 is the only CV search reader, so do not spend its free daily units on tests.
- **Signboard replay, 40 stored photos:** Sonnet 5.5 confirmed 25/25 and took 10 of 800 wrong names; Haiku 5.5 24/25 and 54; Gemma 4 26B 16/25 and 6; Groq Qwen 3.8 7/12. The 25 were first matched by Sonnet, so it leans its way. GPT-6.1 Terra (half the price) is untested for lack of credit.
- AI cost is about $41 to $61 a month, $31 to $50 of it signboards.
- OpenAI closes GPT-4o / 4o mini on 14 Jan 2027 and GPT-5.4 nano on 1 Apr 2027. PR 1200 moved all three to GPT-6 Luna through `OPENAI_FAST_MODEL`, merged 15 Dec 2026 19:09 Cairo (`40a6a5f0b`). Luna has never answered a live call yet: test it once the account has credit.
- **OpenAI is NOT a live text backup in production**: `AI_PROVIDER=anthropic` pins text to Claude, and the second Claude account is the only backup. OpenAI does CV meaning vectors and moderation only. The page said otherwise until 19:05 that day.
- OpenAI answers the out-of-credit refusal before it reads a request, so a probe cannot show whether a setting is accepted until the account has credit.

- **Measured on production 16 Dec 2026, 30 days:** voice notes are almost unused (83 visits in the week of 14 Nov, 1 of 3,026 since 12 Dec; no recorder error logged), so paying Google for them is NOT worth recommending: WITHDRAWN the same day. Signboards: 87% of judged photos matched. Visit comments: 16,347; 1,087 are 1 to 5 characters (22 reps), 2,452 are one rep repeating the same words 20+ times (30 reps), and only 17% of visits carry a tapped objection or next step. Put to the owner: let a tapped answer stand in for the required comment (his 30 Sep rule, so his decision).

**Why:** he asked for this audit twice in one day; a third session must not start from zero.
**How to apply:** update that page, do not make a new one. See [[production-gemini-key-is-the-free-plan-key]].
