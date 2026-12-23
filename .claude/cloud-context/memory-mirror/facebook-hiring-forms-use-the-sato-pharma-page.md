---
name: facebook-hiring-forms-use-the-sato-pharma-page
description: The Facebook hiring lead forms (PR 1429) connect to the Sato Pharma Page, his choice of 23 Dec 2026, never the Satoslim Page
metadata:
  type: project
---

The hiring adverts run, or will run, on the **Sato Pharma** Facebook Page. He picked it by multiple choice on 23 Dec 2026, over the Satoslim Page.

**Why:** Phoenix connects its hiring lead forms to one Page only, and none was recorded anywhere.

**How to apply:** `FACEBOOK_LEADS_PAGE_ID` is that Page's number. It was not known on 23 Dec: read it once his token is stored, never ask him for it before that. The token and the app secret are his to make in Meta; the steps are in `docs/owner-operations-recipes.md`, "Facebook hiring forms". Until then the feature is off and the panel says "Not connected".

**The Meta side, read on 23 Dec 2026 (after PR 1429 merged at 01:36 Cairo):**

- The Page "SATO PHARMA" (about 5.4 thousand followers) had NO company account behind it when read on 8 Dec 2026 ([[satoslim-meta-ad-accounts-and-fix-plan]]). A system user can use only a Page and an app of its own business, so the Page must first be ADDED to a business: Settings, Accounts, Pages, Add, "Add an existing Facebook Page". It needs full control of the Page, and the ownership moves to that business. Read again before acting: this may have changed.
- Best home for it: "Sato Pharma HR Recruitment" (`4584343518461302`), which Meta VERIFIED on 13 Dec 2026 ([[sos-whatsapp-meta-app-on-the-recruiter-number]]). Not "Satoslim", not "Phoenix HR Workforce".
- The app: a NEW one in that business with the use case "Capture & manage ad leads with Marketing API" (the only one that offers `leads_retrieval`); `pages_manage_metadata` is an optional extra added under Use cases, Customize. Never reuse "The Source of Sales" app. The app must be Published to receive real people's leads; its privacy address is `https://phoenix-hr.satopharma.com/privacy` (answers 200).
- UNSETTLED: whether Meta wants an App Review for `leads_retrieval` when a business reads its OWN Page. Meta's own pages do not say and outside guides disagree. The first real lead settles it; never promise either way.
- A session may prepare all of this in his Chrome only on his word, and stops before "Generate token".

**Set up in his Chrome on his word "Set up Meta", 23 Dec 2026 (night, Cairo). State when he had to act:**

- The Page is `https://www.facebook.com/SatoPharmaEgypt`, number `535558283473049` (5.5 thousand followers). NOT "SATO Pharma Fans", NOT the 2-follower "Sato Pharma". This is `FACEBOOK_LEADS_PAGE_ID`.
- No company account of his holds it (read: Sato Pharma HR Recruitment, Satoslim, Phoenix HR Workforce). Adding it answered "Only people with full control access of the Page can add it into this business portfolio": his "Omar Gawish" login (`61592245927794`, Chrome device `b41c017d…`) has no control of the Page.
- The "SatoPharma HR" login controls it (read 8 Dec). In the other browser (`f1a08c12…`) it is a saved account under "Switch accounts", but the browser is signed in as his personal "Omar Anwar", and switching LOGS THAT OUT: his click, never a session's. He approved (multiple choice) that the session then gives "Omar Gawish" full control there, accepts it, and moves the Page.
- System user `phoenix-hiring` (`61598039096006`, Employee) CREATED in Sato Pharma HR Recruitment; no assets assigned yet.
- App "Sato Pharma Hiring" (use case Capture & manage ad leads): filled in, terms accepted on his yes, waiting for HIS password. The wizard said "No requirements for the use cases on this app", so Meta asks for no review today.
- Left after that: add `pages_manage_metadata` to the app, privacy address, publish; assign app + Page to `phoenix-hiring`; stop before "Generate token".
