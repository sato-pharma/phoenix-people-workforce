---
paths:
  - "src/lib/market-watch/**"
  - "src/components/market-watch/**"
  - "app/**/market-watch/**"
  - "tests/market-watch*"
  - "supabase/migrations/*market_watch*"
---

# Module memory — Market Watch — Drug Authority notices and medicine news

**Scope:** The twice-daily read of the Egyptian Drug Authority's recall and fake-pack notices and of GDELT's open news files, the names looked for around each product, the bell, and the Market Watch screen in both shells.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔴 **THE DRUG AUTHORITY'S ARABIC PAGE IS THE ONE TO READ, NEVER THE ENGLISH ONE** (2026-12-24): the Arabic year page held 117 notices the day the English one held 101, a month behind; its product names are in English letters all the same. A year page with no notice is a fault, never "no recalls", except in January before the first one, when last year's page is read beside it.
- 🔴 **NOTHING HERE ASKS A PAID ACCOUNT, AND NOTHING MAY** — both AI accounts were out of credit on the day it was built. The letters are read from the file's own text (`letter.ts`: `pdf-parse` `getTable`, the label last in each row; all 217 letters of 2025 and 2026 read), the news is sorted by its own words (`news-topics.ts`).
- **AN ARABIC SENTENCE FROM A LETTER IS NEVER SHOWN** — the file writes "لا" back to front ("االنتهاء") and an Arabic company name comes out scrambled. The reason is one of the Authority's standard sentences put into English (`REASONS`), or it is left to the letter's link; never guess one.
- 🔴 **A BATCH NUMBER PRINTED ON A LETTER IS NEVER LOST, AND A LOOK-ALIKE CLAUSE NEVER BECOMES "ALL BATCHES"** (2026-12-24) — one letter can carry two batch rows (box and tube), join numbers with "و", or name the batch inside a DATE row, so a label with "تاريخ" is read as a date first; "made and expires" shows the expiry alone. After changing `letter.ts`, read all the letters again and compare: set `letter_read_at` to null on the rows that differ, then `refreshNotices({ letters: 300 })`.
- **A LETTER FILE'S DATE COUNTS ONLY IN THE MONTH THE LETTER PRINTS OR THE NEXT ONE** (`isOwnDay`) — the Authority moved its older files in September 2025, so June's letters carry September's date; those show the printed month. A notice with no date never rings, unless it joined a year already held: then its day is the day Phoenix saw it.
- 🔴 **THE NEWS COMES FROM GDELT'S OPEN FILES, NEVER ITS SEARCH ADDRESS** — the search refused every request (429) on 24 Dec 2026, from two networks. The files have no index: each minute is asked for by name, most answer 404, about four an hour exist. Half a day is about 100 files, 40 seconds and 160 MB of memory. Use `storage.googleapis.com/data.gdeltproject.org`; the plain host redirects.
- **NO HOUR OF NEWS IS LOST QUIETLY** — `market_watch_reads.read_until` moves only past hours read whole; a run that stops goes on from there. Three hours with no file at all are a fault and are read again. A file still broken a day later is passed over.
- **WHAT IS KEPT IS MEDICINE BUSINESS IN EGYPT** — prices, shortages, recalls, companies. The headline itself must say it; health advice, crime, aid, cosmetics, shops for sale and other countries are left out. Tuned on the real week of 17 to 23 Dec 2026, whose headlines are the test: add a wrong one there before changing a word list.
- **ON A NOTICE A NAME COUNTS FROM THE START OF A WORD; IN THE NEWS IT MUST STAND ALONE** — the Authority glues words ("DiclacAmpoule"); in the news Arabic joins ال or و to the name. A product's Clinical Trials leave-out words (the eye, for the antibiotics) hold here too.
- **A COMPETITOR IS THE SAME ACTIVE INGREDIENT, OR A NAME MARKETING PUT ON THE LIST** — the ingredients come from Clinical Trials, the names from `market_watch_names`, edited on the screen and in force at once on old rows too. The first names came from Egyptian price lists, read 2026-12-24. Never add one from memory. Left out on purpose: Celia (contact lenses in notice 84 of 2026), Kevork (a person's name), Hero, Nan.
- **EVERY PRODUCT OF OURS IS LOOKED FOR, FOLLOWED OR NOT** — Lacto Basic is not on the Clinical Trials list and a recall of it would still ring.
- 🔴 **THE BELL ONLY, FOR THE THREE MARKETING ROLES; OUR OWN PRODUCT ALSO REACHES THE SUPER ADMIN** (owner, 2026-12-24: "a notice the day a recall names our product or a competitor's"; the roles are his of 2026-12-23 for Clinical Trials). A Product Manager hears of their own products. Fake-pack warnings ring like recalls. The week's news rings once, from Sunday, only when Saturday was read to its end. Never email.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
