---
paths:
  - "src/lib/recruitment/job-posts/**"
  - "src/components/recruitment/job-post*"
  - "app/api/recruitment/job-posts/**"
  - "app/**/recruitment/job-posts/**"
  - "tests/recruitment-job-post*"
---

# Module memory — Job Posts and the careers page — the picture, the Publish press and the guard

**Scope:** The Job Posts page: titles, the drawn picture and its designs, the Publish press that makes one satopharma.com careers card, the Close press, the Arabic saved per title, and the guard of the careers page against open requisitions.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules
- 🔴 **THE JOB POST PICTURE IS THE LEFT, LARGER COLUMN AND IS SIZED FROM THE SCREEN'S HEIGHT, NEVER THE COLUMN'S WIDTH — A STICKY COLUMN TALLER THAN THE VIEWPORT PINS ONCE AND THEN SCROLLS AWAY** (owner, 2026-10-16: *"scrolling in job post page is frustrating"*, then *"make the post big in the screen"*). The picture is 4:5, so it takes its height from the viewport: `xl:h-[clamp(320px,calc(100vh-11rem),1350px)] xl:w-auto xl:max-w-full` in a sticky stage, with the controls (title, six designs, lists, areas) in the right column. Never hang its size on the column's width, and keep the 11rem reserve for the header and the buttons under it. Below `xl` the column stacks and the page scrolls. Pinned by `tests/recruitment-job-posts.test.ts`.
- 🔒 **ONLY A PERSON'S PRESS PUBLISHES A JOB TO THE CAREERS PAGE: ONE PRESS, ONE CARD, ONE AREA, SUPER ADMIN ONLY** (owner, 2026-11-03: he still presses publish). `publishJobCardToWebsite` (`src/lib/recruitment/job-posts/website.ts`) has one caller, `app/api/recruitment/job-posts/publish/route.ts`, pinned by `tests/recruitment-job-post-website.test.ts`: never a cron, an autopilot or a retry. The website answers 401, 422 `NO_APPLY_ROUTE` and 409 `ALREADY_OPEN`, so a repeat press is safe. The key is `SATO_WEBSITE_INTEGRATION_TOKEN` here and `PHOENIX_INTEGRATION_TOKEN` on the website's `api` service; blank refuses. Talent Acquisition builds and downloads, and sees the guard with no Close button. Nothing closes a card by itself: he has not ruled on it, and three live cards have no requisition.
- 🔒 **THE PUBLISH WINDOW TAKES THE PERSON'S OWN PICTURE IN PLACE OF THE DRAWN ONE — A 4:5 PNG OR JPEG, AT LEAST 1080 × 1350, UP TO 8 MB** (owner, 2026-11-24: *"use this picture"*, the hand-made Delta 2 post). "Use my own picture" sends it as `ownPicture` with the same press; `ownPictureFromDataUrl` (`own-picture.ts`) types it by its BYTES and refuses in words; the audit row's design reads "own picture". The website takes no picture change after a card is up, so this is the only way a hand-made post reaches the card. Pinned by `tests/recruitment-job-post-website.test.ts`.
- 🔴 **THE ARABIC ON A JOB TITLE IS TYPED BY A PERSON AND IS NOT PART OF A DRAFT** (`title_ar`, `description_ar`). The editor saves a whole row, so `toRow` must never carry them or a title save wipes them; `saveJobPostTitleArabic` is their own write, before the card is sent, so a refusal never costs the typing. No machine fill.
- 🔴 **THE CAREERS ROUTE LIST IN `website-cards.ts` IS A COPY OF THE WEBSITE'S `ROLE_ROUTES`, SAME ORDER, FIRST MATCH WINS.** It warns early; the website's 422 is the gate, so a drift shows as a refusal, never a card with no form. A new role changes both. The guard on the Job Posts page compares by ROLE, reads inside its own Suspense so a slow website never holds the builder, and a failed read says it could not check, never all clear.
- 🔴 **AFTER A PERSON'S PUBLISH OR CLOSE PRESS, ONE INDEXNOW PING TELLS BING AND THE OTHERS TO RECRAWL THE CAREERS PAGES** (owner, 15 Dec 2026). `pingIndexNow` (`src/lib/recruitment/job-posts/indexnow.ts`) runs after the website answered, sends satopharma.com addresses only, and never throws or fails the press. The key is public by design: the website serves `/0da78807ad397acb2d72b2362eaf0f70.txt` from `frontend/public` (website PR 13); until that is live IndexNow answers 403 and nothing else changes. Never from a cron or a retry. Pinned by `tests/recruitment-indexnow.test.ts`.
<!-- module-memory:rules:end -->

**Memory notes (2):** `.claude/module-notes/recruitment-job-posts.md` — open it before acting on anything this module's notes may cover.
