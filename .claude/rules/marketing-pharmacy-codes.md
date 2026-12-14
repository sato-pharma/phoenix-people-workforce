---
paths:
  - "src/lib/marketing-requests/sales-code-sync*"
  - "app/api/cron/marketing-pharmacy-code-sync/**"
  - "tests/marketing-pharmacy-code-sync*"
  - "supabase/migrations/*marketing_pharmacy*"
  - "src/lib/marketing-requests/master-recheck*"
  - "app/api/marketing-requests/pharmacy-code-recheck/**"
  - "src/components/employee-portal/marketing-pharmacy-code-recheck-panel*"
  - "tests/marketing-pharmacy-code-recheck*"
---

# Module memory — Marketing pharmacy codes — the resolver, not-found codes and the nightly sync

**Scope:** How a distributor code on a marketing pharmacy reaches the sales master: the code resolver, why a code reads not found, typos against geography, zero padding, and the nightly pharmacy-code sync with its hidden vendors.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules
- **A `not_found` on `marketing_pharmacy_distributor_codes` is a stale CACHE** — join the live `source_of_sales_customer_map` before telling the owner a venue's territory is unrecoverable.
- 🔴 **A CROSS-GOVERNORATE DISTRIBUTOR CODE IS A TYPO, NOT A REP GAMING YOU — MEASURE THE DISTANCE BEFORE YOU EVER SAY OTHERWISE** (owner asked it directly, 2026-09-29: *"الغلطات دي في الكود ولا الريب بيشتغلني"*). Measured across every validated customer↔pharmacy link carrying GPS on both sides: a median of tens of metres, **nothing over 2 km**, and both real incidents the right shop with a wrong number metres from the doctor. **A session that reports "the rep may be gaming you" on a code mismatch accuses a real person on evidence that says the opposite** — his own standing rule is that a false positive is worse than a missed catch. The cure shipped instead is the **GPS-ranked code picker** (#4797). 🔴 **The 4 km block (`VENUE_LINK_MAX_METRES`, his own figure that evening after refusing a tighter one — "no it block many") would have caught NEITHER incident: never tighten it believing it fixes the wrong-code class, and never FILTER the picker** — it ranks by area then governorate and shows everything. `src/lib/venues/customer-pharmacy-distance.ts` · `pharmacy-code-suggestions.ts`, pinned by `tests/venue-distance-rule.test.ts` and `tests/pharmacy-code-suggestions.test.ts`. Account: `docs/agents-owner-rules.md`, "A wrong distributor code is a typo". `a-wrong-distributor-code-is-a-typo-not-a-rep-gaming-you`
- 🔴 **`phx_resolve_marketing_pharmacy_codes` RUNS AT CAPTURE, AND THE NIGHTLY RE-CHECK RE-RUNS IT ONLY ON A CODE NOBODY HAS DECIDED ON** (owner, 14 Nov 2026, "pin untouched, list rest"; REC-077, `master-recheck.ts`, after the 02:47 sync). Untouched = `reference_status` `not_found`, no `validated_by_hr_id`, note blank or exactly "Reference not found." 🔴 **A person's code is NEVER changed by the night — the master may give it to a DIFFERENT shop (1536256)** — it waits in Marketing Control for Confirm match or Keep as decided (`master_recheck_kept_at`), one at a time, Super Admin only. 🔴 **READ `validation_notes` FIRST: `unresolved` can be a signed human VERDICT** (0001570071). Never re-resolve in bulk or by hand. The master's area can contradict the capture's GPS; moving the venue is a SEPARATE act, and the doctor moves WITH his pharmacy. Account: `docs/agents-owner-rules.md`, "The marketing code resolver runs once". `the-marketing-code-resolver-never-re-runs`
- 🔴 **A VENDOR THE PHARMACY SYNC CREATES STARTS HIDDEN, ON EVERY RUN, BY HAND OR NIGHTLY** (owner, 2026-11-03: "Hidden until I allow it"; migration `20261103031703`). `/api/cron/marketing-pharmacy-code-sync`, 02:47 Cairo. The run refuses if it would retire more than `SYNC_RETIRE_LIMIT` (500) codes. An abort reads "unknown", because the server may still commit. An alert goes out only for a failed run, ambiguous pairs above 0 or a new hidden vendor. Marketing Control, Vendors allows or hides one, Super Admin only (`vendor-control.ts`). A vendor with `merged_into_distributor_id` can never be allowed: the Sales map still names it, so its codes would load back and undo the merge, and a CHECK refuses it.
<!-- module-memory:rules:end -->

**Memory notes (5):** `.claude/module-notes/marketing-pharmacy-codes.md` — open it before acting on anything this module's notes may cover.
