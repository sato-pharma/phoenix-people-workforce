---
name: facebook-hiring-forms-use-the-sato-pharma-page
description: The Facebook hiring lead forms connect to the SATO PHARMA Page since 23 Dec 2026; Meta's lead form terms accepted and the first four forms made by Phoenix the same night (PR 1445 makes the rest by itself); waiting for his first advert
metadata:
  type: project
---

The hiring adverts run on the **SATO PHARMA** Facebook Page (`https://www.facebook.com/SatoPharmaEgypt`, number `535558283473049`). He picked it by multiple choice on 23 Dec 2026, over the Satoslim Page. NOT "SATO Pharma Fans", NOT the 2-follower "Sato Pharma".

**Why:** Phoenix connects its hiring lead forms to one Page only, and none was recorded anywhere.

**How to apply — the Meta side, all read back on screen 23 Dec 2026, about 02:35 Cairo:**

- Company account: "Sato Pharma HR Recruitment" (`4584343518461302`, verified). The Page is SHARED with it, not owned by it: it still belongs to its managers (SatoPharma HR and Hossam Reda). So Integrations, Leads access answers "You cannot create leads access for Pages that are not owned by your business": there is no leads limit to set there.
- The app in use: **"Sato Pharma Hiring 2"**, `1489222662618630`, PUBLISHED, use cases "Capture & manage ad leads with Marketing API" and "Manage everything on your Page", privacy and data deletion both `https://phoenix-hr.satopharma.com/privacy`.
- The first app "Sato Pharma Hiring" (`1315353344122292`) came out broken at Meta (every settings save answered 500, it could not go live). His word: it stays unused, nothing is deleted. Never use its secret.
- System user `phoenix-hiring` (`61598039096006`, Employee): the Page with Community activity, Ads and Insights; both apps with Develop app. Meta offers "Leads" only inside a wider bundle (posting, messages, creator tools). If Phoenix's reading of leads is refused, that bundle is the next thing to turn on, and it is his yes; the Page's `has_lead_access` field names the reason.
- 🔴 The token needs SIX permissions: `leads_retrieval`, `pages_manage_ads`, `pages_manage_metadata`, `pages_show_list`, `pages_read_engagement`, `ads_management`. `docs/owner-operations-recipes.md` and `docs/environment.md` still say five, without `pages_manage_ads` (Meta's "Retrieving Leads" guide lists it): correct both in the next recruitment PR.
- ✅ **CONNECTED 23 Dec 2026, 02:48 Cairo.** He made both keys himself by ONE run of `& ~/.claude/scripts/facebook-hiring-keys.ps1` (he starts it once and presses Copy twice; it checks each key with Meta, saves it, restarts production once; use it again if a key is ever replaced). All four `FACEBOOK_LEADS_*` are on the app, and on `phoenix-workforce-worker` as references. The first check recorded: page SATO PHARMA, `error` null, `instant` true, NO forms on the Page yet.
- 🔴 **PHOENIX MAKES THE FORMS ITSELF** (his "AUTOMATE THAT", 23 Dec 2026, 02:52): one for each open job title, on branch `codex/facebook-form-maker`; never tell him to build one by hand on Meta. The rule is in `.claude/rules/recruitment-inbound.md`.
- ✅ **The Page accepted Meta's lead form terms on 23 Dec 2026, about 03:19 Cairo** (read back from Meta: true).
- ✅ **The four forms are on Meta since 03:20 to 03:28 Cairo, made by PR 1445's own code:** Medical Representative `1717987576342418`, District Sales Manager `2209760089620816`, HR Operations Specialist `947090185063839`, Office Coordinator `29557631063863703`; each read back whole. A second run made nothing. Meta stores the spaces of the ready WhatsApp message as `+`; WhatsApp writes its own links the same way and shows them as spaces, so it is not a fault.
- Meta told Phoenix about a test lead in four seconds, and Phoenix's key read it: the road works for a TEST lead.
- LEFT, his hand: the first small advert pointed at one of the forms (money: never offered in chat). The first real applicant proves the rest.
- No salary question on the forms: Meta wants its permission before a form asks about income; the WhatsApp questions ask it afterwards.
- Logins: Chrome (device `b41c017d…`) is "Omar Gawish"; Edge (`f1a08c12…`) is "SatoPharma HR", which controls the Page. Switching a login is his click.
- UNSETTLED: whether Meta wants an App Review for `leads_retrieval` on a shared Page. The app wizard said "No requirements"; outside guides disagree. The first real lead settles it; never promise either way.
