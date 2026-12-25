---
paths:
  - "src/lib/prospection/**"
  - "src/components/prospection/**"
  - "app/**/prospection/**"
  - "scripts/prospect-places/**"
  - "supabase/migrations/*prospect_places*"
  - "tests/prospection.test.ts"
---

# Module memory — Phoenix CRM — Prospection: the free map of who a rep has not got yet

**Scope:** The map of hospitals, clinics and doctors in a rep's own area who are on none of our reps' lists (owner, 25 Dec 2026): the Overture file it is loaded from, how a place is sorted and which are left out, how somebody we already have is recognised, and the two pages.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔒 **OPEN MAP ONLY, AND NOBODY WHO IS ON ANY OF OUR REPS' LISTS** (owner, 25 Dec 2026: *"I don't want the validated doctors. I want the doctors not in our reps list"*). The pins come from the free Overture map alone. The lists of every line's territories in that area, validated or waiting, are read for one thing: to leave people out (`readOurLists`, `ourListsMatcher`). Never draw one of our own customers here, and never narrow the check to the rep's own list. Pharmacies are not on this map.
- 🔒 **THE MEDICAL INSURANCE PAGE NEVER SHOWS NEAREST HOSPITALS OR CLINICS** (owner, the same day: *"we have a special medical network we are dealing with"*). That tab was built, refused and removed before it shipped; this map is what he asked for in its place.
- 🔴 **LEAVING OUT ONE TOO MANY IS THE CHEAP MISTAKE; OFFERING OUR OWN CUSTOMER AS NEW IS THE DEAR ONE.** His whole name within 3 km is him, two of his names in his own order within 500 m unless the specialities differ, in either script (`samePersonNameWord`). A hospital within 100 m of ours is ours whatever each calls it. "محمد محمد" is one name met once. A person whose name the map writes another way can still show, and the page says so.
- 🔴 **THE PLACE'S OWN NAME DECIDES WHAT IT IS, AND THE MAP'S TAG ONLY WHEN THE NAME SAYS NOTHING** (`open-places.ts`): the tags file pharmacies as outpatient clinics. What no line of ours visits is left out when the file is loaded, never hidden on the screen.
- 🔴 **A PIN IS NOT AN ADDRESS** — measured on 25 Dec 2026 against our own validated doors, the same name within 5 km: doctors a median 47 m away, 79% within 500 m; hospitals 46 m, 92% within 300 m. So the page says to call before going. Below confidence 0.5 the pins sat a median 6.7 km off, and those are not loaded.
- 🔴 **IT IS HELP, NEVER A TASK, AND IT WATCHES NOBODY.** No target, no count of places not visited, nothing recorded about who opened it, what he tapped or where he stood; "Where I am" stays on his screen. Who opens it is My map's gate, `canReadMyMap`, on both pages, and the row wears My map's flag.
- **REFRESH THE MAP BY HAND, ONE WHOLE RELEASE AT A TIME** — `python scripts/prospect-places/read-overture.py <release> <out.json>` (about two minutes; `pip install duckdb`), then `node scripts/run-ts.mjs --env scripts/prospect-places/load.ts <out.json> <release>` for the counts and again with `--apply`. It writes the new release, then removes the older rows, and refuses a file under 70% of what is loaded. Overture publishes monthly; release 2026-12-16.0 gave 9,598 places. The file holds clinics' phones, so it is never committed. The credit under the map is the licence's own condition.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
