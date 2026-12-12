---
name: sos-the-source-of-sales-product-vision
description: "The Source of Sales (SOS) — the owner's free, separate system built from Phoenix's Source of Sales logic for reps outside Sato; where its plan lives and the two points the plan does not yet carry."
metadata:
  node_type: memory
  type: project
  originSessionId: 763c02af-fdbc-4bf6-a346-5424fe286e1b
  modified: 2026-12-11T12:50:57.317Z
---

🔴 **RESET, 11 Dec 2026 (owner, afternoon): "Forget about what I previously made. Start doing this from scratch."**
The old repo `F:\Source of Sales` (SOS-01..04 plan, Codex and Claude branches) is FROZEN, never deleted or edited;
the running SOS-03 spare session was told to stand down. SOS restarts from his brief in a NEW folder (`F:\SOS`),
wearing the **HR Premium identity in orange** (his pick over the Phoenix app look and the Navy identity), keeping
his "copy the Phoenix sales engine, strip Sato" decision. Anything below that names the old plan, its 15-prompt
roadmap or its branches is history. The owner's brief itself (below) still stands.
🔴 **BOTH LINES LIVE, 11 Dec 2026 ~14:57 Cairo (owner, asked whether the reset or the old SOS-03 stands):** "Keep both
work separately. This I will build the two and then compare." So `F:\Source of Sales` is NOT frozen: it continues
as its own line (SOS-03 done as self-checks on code `4b31b6a`, record `ee8c7bd`, CONDITIONAL ACCEPTANCE pending his
decisions), and `F:\SOS` continues from scratch. Never mix code, branches or notes between the two.
🔴 **NO MERGE UNTIL THE WHOLE PROJECT IS BUILT LOCALLY (owner, 11 Dec 2026, told the SOS-04 session):** "I will not
merge now at all. I want the full project to be on the local, and after that we will do the merge work." Stages stay
on their `claude/sos-0N-*` branches. `main` stays at `9ff4a29`. No remote, no push, no merge offers.

The Source of Sales (SOS) is the owner's own separate product (owner's brief, shared 11 Dec 2026). It takes the
logic of Phoenix's Source of Sales module and makes it a free, self-service system for medical reps and managers
OUTSIDE Sato. It has its own repository at **`F:\Source of Sales`** (moved there 11 Dec 2026 on the owner's word: one folder for both agents, and the folder that becomes the GitHub repo). Inside it, `.worktrees\codex-<task>` and `.worktrees\claude-<task>` hold the agents' working copies, and `.coordination\` holds their notes. Both are in `.git/info/exclude`, so they are never pushed. The old path `F:\Phoenix Workforce\source-of-sales` is a junction to the new folder. `.coordination` is still a junction to `F:\Phoenix Workforce\SOS-Coordination`, because the Codex app held that folder open; move it for real when Codex is closed. Codex wrote the code up to SOS-03's
`5513deb`; since 11 Dec 2026 ~13:43 Cairo the owner moved SOS-03 ENGINEERING to Claude Code Local (Codex stopped;
its draft preserved in `.worktrees\codex-sos-03-targeted-corrections`, never edit it). Claude's candidate branch is
`claude/sos-03-candidate` (worktree `.worktrees\claude-sos-03-candidate`); status in the repo's
`docs/sos-03-acceptance.md`, handoffs in `.coordination\SOS-03\claude\engineering-candidate-*`. Because Claude now
owns both build and checks, every Claude result is SELF-verification — never label it independent. ChatGPT writes
the prompts, which the owner relays.

What a user does: creates a profile, then sets up companies → lines → regions and areas (multi-select; move an
area between regions or a brick between areas; rename areas; never add bricks) → products and families →
distributors → a product-alias matrix (products by distributor). After that one-time setup, the user uploads
sales through Source Magic, which maps them to bricks, and gets a Monthly Closing with an optional target, a
Sales Dashboard and optional incentives.

Trial: 3 sales months, 4 Source Magic runs per distributor per month (5 distributors = 20), and 5 standalone
Normalizer runs. Screen names stay plain (Sales Upload, Source Magic, Monthly Closing, Sales Dashboard), and
nothing on screen says it was made with AI. The look is close to the HR premium identity but uses an orange
frame, two thin orange rules and navy as the second colour. The logo comes last.

The full plan is in the repo at `docs/planning/sos-01/` (requirements, geography policy, trial rules, design
system, and a 15-prompt roadmap in `12-roadmap.md`). It matches the brief except for two points:
- The slogan ("a module from Phoenix") is not in the plan yet; it belongs to the design and launch stages
  (SOS-04 and SOS-15).
- In the brief, the owner first said SOS would use Phoenix's production database, then softened it to "or take
  something from it". The plan never connects to Phoenix. SOS runs on synthetic geography until he approves a
  cleaned, names-only export of regions, areas, blocks and bricks. That approval is his decision, needed before
  SOS-06 (organogram) can go live with real bricks.

**Engine decision (owner, 11 Dec 2026, afternoon, answering "how should SOS get the sales engine?"):** "Copy
engine, strip Sato". He asked why SOS was being rebuilt when Phoenix's module already works: it is a COPY into the
separate project, Phoenix stays untouched. The sales engine (Normalizer, Source Magic matching, reconciliation,
Monthly Closing logic) is copied from Phoenix into SOS, then every Sato rule, template, price and name is stripped and
Phoenix's database layer is replaced with per-user data. His word IS the reuse authorization the SOS-01 plan waited
for (it was an SOS-09 blocker). A new stage, SOS-E1 "engine copy", runs before SOS-09. What is still new work and
cannot be copied: accounts, the user-built organogram, per-user isolation, trial quotas, the alias matrix.

**Why:** sessions reviewing SOS work need the product intent without reading the whole brief again.
**How to apply:** check any SOS stage against `docs/planning/sos-01/`. Never connect SOS to Phoenix production,
and never let Sato sales data leak into it ([[spare-dev-server-off-for-sos-review]]).

**APPROVED 2026-12-11 ~16:10 Cairo (his words: "i need it to be the same names as in sato for the sos magic to be able to map since already he is trained"):** SOS uses the REAL region, area and brick NAMES — names only (no codes, ims_ratio, customers, people, prices or sales). In `F:\SOS` they live in `src/lib/geography/map-data.ts` (11 regions, 49 areas, 696 bricks, active catalogue that day; "Main Store" area left out, no bricks). The synthetic-geography line above is superseded.
