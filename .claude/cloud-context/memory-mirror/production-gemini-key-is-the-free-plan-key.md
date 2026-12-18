---
name: production-gemini-key-is-the-free-plan-key
description: On 15 Dec 2026 production's GEMINI_API_KEY was the same key as the owner's PC and on Google's FREE plan (20 text / 10 voice calls a day per model, Google may train on it) - the paid-key rule for reps' voice notes is not met; plus OpenAI shutdown dates for models named in the code and the AI audit page.
metadata:
  type: project
---

Measured 15 Dec 2026: production and the owner's PC hold the same Google key (same fingerprint), and Google refused calls with `...PerProjectPerModel-FreeTier` quotas (20 a day for text, 10 a day for voice, none for pictures). Reps' voice notes go through it, so Google may use them to improve its products. Only the owner can fix it: aistudio.google.com, Billing, link a card to the key's project. Asked every five minutes 15:00-16:53 Cairo the same day: still free. Since PR 1185 (merged 16:26) no rep's or customer's voice note goes to Google until the project is paid, so the training risk is closed in code; what stays is the daily limit.

OpenAI shutdowns that touch the code: `gpt-4o-mini-tts` (film voice) 6 Jan 2027, `gpt-4o` and `gpt-4o-mini` (sales-chain backup) 14 Jan 2027, `gpt-5.4-nano` 1 Apr 2027.

Tested on his existing keys: GPT Image 2.6 Flare spells Arabic correctly (4.4 cents a picture); Cloudflare FLUX.2 Klein 9B writes nonsense Arabic. Full audit: https://claude.ai/artifact/BpwSZYhPkjiNUUFsvBi7Wq

**Why:** his own rule is a PAID Google key only (`.claude/rules/platform-ai.md`).
**How to apply:** re-check the quota name before saying the key is still free; never spend his free voice calls on tests ([[arabic-replies-are-read-aloud-in-an-egyptian-voice]]).
