---
name: sos-whatsapp-meta-app-on-the-recruiter-number
description: "Where SOS's WhatsApp code sending lives in Meta — its own app and system user in the Sato Pharma HR Recruitment portfolio, on the recruiter number; set up 12 Dec 2026"
metadata:
  node_type: memory
  type: project
  originSessionId: 9bb88d10-c014-4b45-9635-3049b25d9b6a
  modified: 2026-12-12T03:35:54.038Z
---

SOS's WhatsApp codes were set up on 12 Dec 2026 (owner's "u go in chrome and automate setting it up"):

- **Portfolio:** Sato Pharma HR Recruitment (business 4584343518461302, UNVERIFIED). It owns the one WhatsApp account "Sato Pharma" (365968989943377), which holds the recruiter number +20 11 5988 8247, phone number ID 477586495433549. It's linked to the WhatsApp Business app on the handset (coexistence) and has 1 partner.
- **SOS app:** "The Source of Sales", app ID 2084365165602864, WhatsApp use case, unpublished.
- **System user:** "SOS codes" (61597588345814), Admin. It has full control of the SOS app and of the WhatsApp account. Its token never expires and carries whatsapp_business_messaging + whatsapp_business_management.
- The keys are in F:\SOS\.env.local (saved through set-keys.ps1, never through chat). `check-sending.mjs` showed every line OK except "this app does not receive the number's messages yet", which waits for hosting, then the webhook, then `--subscribe`.
- **Trap:** the HR app "Phoenix HR Workforce" (1725159208692148) sits in a DIFFERENT portfolio, "Phoenix HR Workforce" (2447906605705551). It has the numbers Sato Pharma Approvals +20 10 4063 1155 and Sato Pharma +20 10 9850 0699, not the recruiter number. Older notes saying the HR app lives in "Sato Pharma HR Recruitment" are wrong. Never touch the HR app or that portfolio for SOS.

**Why:** the next session doing the webhook or going Live needs these IDs and must not confuse the two portfolios.
**How to apply:** for the webhook, the subscription and Live mode, work only in app 2084365165602864 / portfolio 4584343518461302. Going Live may need the portfolio verified. Links: [[sos-code-email-sends-from-the-sos-subdomain]] [[sos-the-source-of-sales-product-vision]]
