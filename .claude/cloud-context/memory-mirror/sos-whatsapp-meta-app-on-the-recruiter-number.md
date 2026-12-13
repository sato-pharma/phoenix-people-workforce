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

- **Portfolio:** Sato Pharma HR Recruitment (business 4584343518461302, VERIFIED by 13 Dec 2026). It owns the one WhatsApp account "Sato Pharma" (365968989943377), which holds the recruiter number +20 11 5988 8247, phone number ID 477586495433549. It's linked to the WhatsApp Business app on the handset (coexistence) and has 1 partner.
- **SOS app:** "The Source of Sales", app ID 2084365165602864, WhatsApp use case, unpublished.
- **System user:** "SOS codes" (61597588345814), Admin. It has full control of the SOS app and of the WhatsApp account. Its token never expires and carries whatsapp_business_messaging + whatsapp_business_management.
- The keys are in F:\SOS\.env.local (saved through set-keys.ps1, never through chat). `check-sending.mjs` showed every line OK except "this app does not receive the number's messages yet", which waits for hosting, then the webhook, then `--subscribe`.
- **Trap:** the HR app "Phoenix HR Workforce" (1725159208692148) sits in a DIFFERENT portfolio, "Phoenix HR Workforce" (2447906605705551). It has the numbers Sato Pharma Approvals +20 10 4063 1155 and Sato Pharma +20 10 9850 0699, not the recruiter number. Older notes saying the HR app lives in "Sato Pharma HR Recruitment" are wrong. Never touch the HR app or that portfolio for SOS.

**Why:** the next session doing the webhook or going Live needs these IDs and must not confuse the two portfolios.
**How to apply:** for the webhook, the subscription and Live mode, work only in app 2084365165602864 / portfolio 4584343518461302.  Links: [[sos-code-email-sends-from-the-sos-subdomain]] [[sos-the-source-of-sales-product-vision]]

**Update, 12 Dec 2026 (evening, Cairo):** SOS is live at https://source-of-sales.up.railway.app; the webhook `/api/whatsapp` is subscribed, the app is Published and the first real WhatsApp code worked at 19:24. The recruitment bot stays silent on "SOS code XXXXXX" since Phoenix PR 1088 (19:30). Business verification of portfolio 4584343518461302 was STARTED on his "Start verification" (use case "Setting up a WhatsApp Business account", Egypt, Private company, "Sato Pharma", the Sheraton address, his phone, satopharma.com: the same details Meta accepted for Satoslim on 8 Dec, see [[satoslim-meta-ad-accounts-and-fix-plan]]). It stopped at "I'm not a robot", which is his to pass; not submitted. Meta also says the number's display name is not approved. Read the live status before repeating any of this.

**Update, 12 Dec 2026 ~20:15 Cairo:** business verification of 4584343518461302 is SUBMITTED, "In review" (Meta: about two working days). The robot check passed by itself; the email code went to omar.anwar@satopharma.com and the owner finished it in his own Meta window. Read from the Graph API with SOS's token: WhatsApp account review APPROVED, business_verification_status "pending"; number +20 11 59888247 CONNECTED, quality GREEN, display name "Sato Pharma" name_status AVAILABLE_WITHOUT_REVIEW (usable now), messaging_limit_tier TIER_250. The SOS token cannot read the portfolio's own verification_status (needs business_management), so read it in Security Centre. Nothing left to do until Meta answers.

**Update, 13 Dec 2026 00:41 Cairo:** Meta APPROVED it: business_verification_status "verified" on WhatsApp account 365968989943377; portfolio and account can_send_message AVAILABLE. Never redo the verification. The only thing left is the number's display name: name_status moved from AVAILABLE_WITHOUT_REVIEW to NON_EXISTS (new_name_status NONE), the phone number reads LIMITED "Your display name has not been approved yet", tier still TIER_250. Sending the name for review is a Meta settings change: his word first.

**Update, 13 Dec 2026 00:45 Cairo (supersedes the display-name lines above):** the limit IS raised: `whatsapp_business_manager_messaging_limit` = TIER_2K and WhatsApp Manager shows 2000. `messaging_limit_tier` still says TIER_250 on this number: read the other field, not that one. He said "Submit the name", but it can't be submitted: WhatsApp Manager > Phone numbers > Profile shows the name "Sato Pharma" with Edit greyed out and no review to send; the number is also on the handset's WhatsApp Business app (`is_on_biz_app` true), and one vendor page says Meta locks the name on such numbers (no Meta page found). Nothing was submitted. Don't push `new_display_name` through the API: a name change can need the number registered again, which risks the handset link. Leave it.
