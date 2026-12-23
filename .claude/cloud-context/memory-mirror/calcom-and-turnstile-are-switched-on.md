---
name: calcom-and-turnstile-are-switched-on
description: "15 Dec 2026 — Cal.com self-booking and Cloudflare Turnstile are live on production; which accounts, pages and webhook they use."
metadata:
  node_type: memory
  type: project
  originSessionId: 17830566-033e-4497-bb47-ee05dcf95c41
  modified: 2026-12-23T21:02:44.730Z
---

Switched on 15 Dec 2026 ~01:25–01:35 Cairo, on his word ("switch on Turnstile…", "switch on Cal.com booking…").

- **Turnstile:** Cloudflare widget "Sato careers" (hostname satopharma.com, Managed), site key `0x4AAAAAAGv2nrRWBkuL89eA` (public) on the website's Railway service `web` (project satopharma) as a build variable; `TURNSTILE_SECRET_KEY` on Phoenix. Website PR 12 merged (2d7b823). reCAPTCHA no longer shows on the careers form.
- **Cal.com:** his account `omar-dtfzn1`, event "Interview with Sato Pharma", 30 min, Cal Video,
  `https://cal.com/omar-dtfzn1/interview-with-sato-pharma` = `CALCOM_BOOKING_URL`. Event webhook → `https://phoenix-hr.satopharma.com/api/webhooks/calcom`,
  triggers Booking created, Booking rescheduled and Booking canceled (the last two added 23 Dec 2026 on his "Turn both on"; Phoenix handles them since PR 1476), payload version 2021-10-20; `CALCOM_WEBHOOK_SECRET` (64 hex) on Phoenix; Cal.com's ping got 200 "passed".

**Why:** he set every secret himself (Claude never types a secret into a field); the next session should not rebuild these.

**How to apply:** a new secret needs BOTH sides changed together. Related: [[open-badges-signing-key-was-made-on-his-word]].
