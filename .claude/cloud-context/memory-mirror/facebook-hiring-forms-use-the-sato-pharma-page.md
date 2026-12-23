---
name: facebook-hiring-forms-use-the-sato-pharma-page
description: "The Facebook hiring lead forms connect to the SATO PHARMA Page since 23 Dec 2026 and Phoenix makes the forms itself (PR 1445); 🔴 but Meta barred the Page from advertising on 10 Jun 2021 and answered on 23 Dec 2026, 07:45 Cairo, that this is permanent and that a new Page is not allowed either: no hiring advert on Facebook; free posts on the Page still work"
metadata:
  node_type: memory
  type: project
  originSessionId: eb77a448-83e2-48b3-8272-a4f34c61dee4
  modified: 2026-12-23T05:07:41.430Z
---

The hiring adverts run on the **SATO PHARMA** Facebook Page (`https://www.facebook.com/SatoPharmaEgypt`, number `535558283473049`). He picked it by multiple choice on 23 Dec 2026, over the Satoslim Page. NOT "SATO Pharma Fans", NOT the 2-follower "Sato Pharma".

**Why:** Phoenix connects its hiring lead forms to one Page only, and none was recorded anywhere.

**How to apply — the Meta side, all read back on screen 23 Dec 2026, about 02:35 Cairo:**

- Company account: "Sato Pharma HR Recruitment" (`4584343518461302`, verified). The Page is SHARED with it, not owned by it: it still belongs to its managers (SatoPharma HR and Hossam Reda). So Integrations, Leads access answers "You cannot create leads access for Pages that are not owned by your business": there is no leads limit to set there.
- The app in use: **"Sato Pharma Hiring 2"**, `1489222662618630`, PUBLISHED, use cases "Capture & manage ad leads with Marketing API" and "Manage everything on your Page", privacy and data deletion both `https://phoenix-hr.satopharma.com/privacy`.
- The first app "Sato Pharma Hiring" (`1315353344122292`) came out broken at Meta (every settings save answered 500, it could not go live). His word: it stays unused, nothing is deleted. Never use its secret.
- System user `phoenix-hiring` (`61598039096006`, Employee): the Page with Community activity, Ads and Insights; both apps with Develop app. Meta offers "Leads" only inside a wider bundle (posting, messages, creator tools). If Phoenix's reading of leads is refused, that bundle is the next thing to turn on, and it is his yes; the Page's `has_lead_access` field names the reason.
- 🔴 The token needs SIX permissions: `leads_retrieval`, `pages_manage_ads`, `pages_manage_metadata`, `pages_show_list`, `pages_read_engagement`, `ads_management`. `docs/owner-operations-recipes.md` and `docs/environment.md` name all six since PR 1445.
- ✅ **CONNECTED 23 Dec 2026, 02:48 Cairo.** He made both keys himself by ONE run of `& ~/.claude/scripts/facebook-hiring-keys.ps1` (he starts it once and presses Copy twice; it checks each key with Meta, saves it, restarts production once; use it again if a key is ever replaced). All four `FACEBOOK_LEADS_*` are on the app, and on `phoenix-workforce-worker` as references. The first check recorded: page SATO PHARMA, `error` null, `instant` true, NO forms on the Page yet.
- 🔴 **PHOENIX MAKES THE FORMS ITSELF** (his "AUTOMATE THAT", 23 Dec 2026, 02:52): one for each open job title, PR 1445, live since 23 Dec 2026, 03:40 Cairo; never tell him to build one by hand on Meta. The rule is in `.claude/rules/recruitment-inbound.md`.
- ✅ **The Page accepted Meta's lead form terms on 23 Dec 2026, about 03:19 Cairo** (read back from Meta: true).
- ✅ **The four forms are on Meta since 03:20 to 03:28 Cairo, made by PR 1445's own code:** Medical Representative `1717987576342418`, District Sales Manager `2209760089620816`, HR Operations Specialist `947090185063839`, Office Coordinator `29557631063863703`; each read back whole. A second run made nothing. Meta stores the spaces of the ready WhatsApp message as `+`; WhatsApp writes its own links the same way and shows them as spaces, so it is not a fault.
- Meta told Phoenix about a test lead in four seconds, and Phoenix's key read it: the road works for a TEST lead.
- 🔴 **NO ADVERT CAN RUN FROM THIS PAGE** (read on Meta's own screens 23 Dec 2026, about 06:55 to 07:10 Cairo): Meta restricted the SATO PHARMA Page from advertising on **10 Jun 2021**; Ads Manager answers "Your Page is restricted from advertising". The "SatoPharma HR" login is barred from advertising too, and its ad account `1377035512602390` since 30 May 2021. No reason for the Page and NO "Request review" button on any of the three views (SatoPharma HR, Omar Gawish, the company account). Never tell him the forms "only need an advert" until Meta lifts it or he picks another Page. His own login and the Satoslim Page carry no restriction.
- 🔴 **META SAID NO, FOR GOOD (23 Dec 2026, 07:45 Cairo).** He picked "ask Meta to lift it"; asked at 07:21 and again at 07:42 through Meta's assistant. Its answer: "a final decision ... not eligible for further review or appeal ... the decision is permanent", no transfer to an agent. It is the automated assistant's answer; no person ever joined, no case number. Never offer to ask again unless something new exists (a "Request review" button, a Meta contact). Whole talk: `~/.claude/docs/sato-pharma-page-2026-12-23/`.
  - 🔴 **NO NEW PAGE EITHER:** asked plainly, it answered "No. Rule: Evading enforcement"; a new Page, ad account or business account made to get round the block can bring blocks on the company account AND its ad accounts. Never offer one.
  - 🔴 NEVER accept the assistant's "secure review": the assistant's panel is tied to the Satoslim ad account, and the review stops running ads and logs admins out. A break-in in 2021 is NOT proven, never state it as fact.
  - He turned down the Satoslim Page for hiring; after the answer above it would also put Satoslim's ads at risk. Never offer it.
- ✅ **THE PAGE CAN STILL POST FOR FREE** (read on the Page 23 Dec 2026: 5.5K followers, last post 1 Oct 2026, a hiring post among its pictures). Only paid adverts are barred. The four forms open only from an advert (Meta has no way to put one on an ordinary post), so a free post must carry the hiring WhatsApp link. Phoenix's list of advertising places (`ats_job_post_channels`, 46 rows) has no row for the company's own Page yet, so its applicants would not be counted apart. Offered to him 23 Dec, 07:50; no answer yet.
- THE ADVERT STEPS, read on the real screens 23 Dec (for the day a Page may advertise): Ads Manager, ad account Sato Pharma, Account overview: Add Payment Method, Confirm the Page; green Create, Leads, Continue; name, daily budget, special ad categories left empty, Next; Conversion location: "Instant forms"; Page; set an end date; Next; picture and words; the hiring form; Continue to publish. The picture: Phoenix, Recruitment, Job Posts, Picture (1080 x 1350). HE presses publish.
- Phoenix reads ONE Page: another Page means its Page setting, Meta's lead form terms and the four forms again.
- Ad account for the adverts: "Sato Pharma" `4334725423504944` (Egyptian pounds), no payment method on it yet. Egypt adverts may leave the "Special ad categories" box empty (Meta requires employment only for US, Canada, Europe). In the ad set pick "Instant forms", not Meta's default "Website and instant forms".
- No salary question on the forms: Meta wants its permission before a form asks about income; the WhatsApp questions ask it afterwards.
- Logins: Chrome (device `b41c017d…`) is "Omar Gawish"; Edge (`f1a08c12…`) is "SatoPharma HR", which controls the Page. Switching a login is his click.
- UNSETTLED: whether Meta wants an App Review for `leads_retrieval` on a shared Page. The app wizard said "No requirements"; outside guides disagree. The first real lead settles it; never promise either way.
