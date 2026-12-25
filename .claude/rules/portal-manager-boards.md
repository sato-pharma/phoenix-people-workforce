---
paths:
  - "src/components/employee-portal/dashboards/**"
  - "src/components/employee-portal/team-calendar-view.tsx"
  - "src/lib/employee-portal/{home-snapshot,serving-roster,unranked-managers,team-calendar,team-calendar-cell,team-calendar-weeks,rsm-home-summary}.ts"
  - "app/employee-portals/team-calendar/**"
  - "tests/{portal-serving-roster,nsm-team-calendar,regional-team-reports,ceo-command-center,business-review-person-names,rsm-home-premium}*"
---

# Module memory — A manager's team boards on the portal home

**Scope:** The district, regional, national and CEO landing boards: the serving roster from the org tree, My Districts and its unranked managers, the NSM team calendar square, managers on leave, and the names the home snapshot prints.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔴 **THE NSM TEAM CALENDAR'S SQUARE PRINTS AM · PM · PHARMACIES APART, AND A MANAGER'S DAY CARRIES EVERY RECORD THAT IS HIS** (owner, 2026-10-23). The engine attaches `ownVisitSplit` and `rideAlongSplit` per VISITS day (`splitBucketOf` → `visitCountBucket`, a campaign or admin row in none); the portal service hangs a manager's own Phoenix CRM single visits on his cells as `managerOwnSplit` (through `loadManagerOwnVisitDays`, best-effort). `portalDaySplit` prints his own calls, a pure ride-along day the split of the visits he joined (fuchsia stays the DV marker), and a day of only his own Phoenix visits reads as worked, never the rose "No activity". Display only — never a status, severity or deduction candidate. Pinned by `tests/nsm-team-calendar.test.ts`.

- 🔴 **THE NSM TEAM CALENDAR NAMES ITS LINE TO THE ENGINE, AND THE DEDUCTIONS NEVER DO** (25 Dec 2026, "Fix the calendar"). It read all 14,412 visits of a month, one source after another, to draw 35 people (14 to 27 s, now about 6). `buildFieldWorkforceCompliancePreviewFromVisitsReport({ hrIds })` reads those people alone, together; each row is the company build's own row. `hrIds` unset stays the company, in turn: `src/lib/deductions/connectors/crm.ts` and `live-snapshots.ts` pass none. `scanVisitsForRangeCreditingPartners({ people })` asks both partner slots AND the CRM ids, because an old row can name its person by CRM id alone (922 in July), held to `raw_payload IS NOT NULL`; a list naming nobody reads nothing. Pinned by `tests/nsm-team-calendar-own-line.test.ts`.

- 🔒 **A MANAGER'S TEAM ROSTER COMES FROM THE ORG TREE, AND ONLY THE MONEY IS GATED ON A PUBLISHED CLOSING** (2026-10-12). All nine closings were unpublished to unlock the months for a brick move, and a Pedia Giza district manager reported "everything is showing zero": his Team Size read **0** against four occupied rep seats, his CRM First Visit board read **Reps submitted 0/0** with "No visits submitted yet today" — and because nobody can be missing from a roster of nobody, the SAME board printed its green "Every rep on your team has submitted their first visit." Every one of those rosters was derived from `getDsmTeamPerformance` / the national / regional services, which are membership-by-SALES-history. 🔴 **The head count and every daily CRM board now read `resolveServingRoster` (`src/lib/employee-portal/serving-roster.ts`), which wraps the audited `getManagerScope` org-tree walk; the sales roster survives only as the fallback when a seat resolves to nobody, and an EMPTY roster gets its own state on the board instead of the all-clear.** The sales figures stay withheld — that half is his 2026-08-13 ruling and is correct. Pinned by `tests/portal-serving-roster.test.ts`.

- 🔒 **THE CEO'S "MANAGERS ON LEAVE" WATCHES EVERY MANAGER IN THE DIRECTORY, AND THE NATIONAL CRM FIRST VISIT BOARD COUNTS THE REGIONAL MANAGER** (owner, 2026-10-20). `managerOnLeaveCandidates` is everyone at least one active employee reports to — head office and field alike — not the month's double-visit riders; the CEO double-visit table lists idle managers too. `resolveServingRoster` returns `regionalManagers`, and `servingRosterManagers` puts them before the district managers on the board ("Managers submitted"). Pinned by `tests/ceo-command-center.test.ts`, `tests/portal-serving-roster.test.ts`.

- 🔴 **A REGIONAL MANAGER'S "MY DISTRICTS" LISTS EVERY DISTRICT MANAGER ON HIS ORG TREE — ONE WITH NO ROW IN THE PUBLISHED WINDOW SITS UNDER THE RANKED ROWS, UNRANKED, "Joined <date> · No published month yet"** (owner, 2026-11-09: PD-0028 joined 24 Oct against a Jul–Sep window and had no row while the card said "3 districts"). Never a 0% and never a figure: her sales arrive with the first published month that holds her. `managersWithoutPublishedMonth` (`src/lib/employee-portal/unranked-managers.ts`), pinned by `tests/regional-team-reports.test.ts`.

- 🔴 **THE HOME SNAPSHOT'S TOP REPS AND MANAGER NAMES GO THROUGH `personNameLookup`** — the active-only directory missed a departed district manager, who printed in the Source of Sales capitals beside every proper-case name (NSM audit, 2026-10-26). Pinned by `tests/business-review-person-names.test.ts`.
- 🔴 **THE RSM HOME TELLS ITS FIGURES THROUGH `rsm-home-summary.ts`: A PERCENTAGE NEVER ROUNDS UP ACROSS A LINE, AND THE VIEWER'S OWN REQUESTS ARE NEVER THE VIEWER'S DECISION** (premium pass, owner, 2026-11-09). `wholePercent` floors (89.6% reads 89%, never 90% beside a gap to 90%), and the shared ranking boards use it. The Gap to 90% tile and Districts Needing Attention test the money against 90% of the target (`incentiveGap`). `PendingActions` splits the snapshot's vacation and excuse counts (the viewer's own) from the plans awaiting the viewer (`pendingItems`). The pacing panel names its scope and month, and a change is "Up 12% on Aug 2026", never "pts". Each month's target is the same closing row's. Account: `docs/rsm-home.md`. Pinned by `tests/rsm-home-premium.test.ts`.
<!-- module-memory:rules:end -->

**Memory notes (1):** `.claude/module-notes/portal-manager-boards.md` — open it before acting on anything this module's notes may cover.
