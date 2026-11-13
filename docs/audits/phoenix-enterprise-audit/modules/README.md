# Module audit records — method and format

These files are the working evidence behind the Phoenix enterprise audit of 13 November 2026
(baseline commit `10e3a1486a6d7422940c555ad0ef7d1c05f6a118`, `origin/main`). Each file covers one
cluster of modules. The ten deliverables one folder up are consolidated from them.

`_all-page-routes.txt` and `_all-api-routes.txt` are the complete route lists read from `app/` at
the baseline commit (516 pages outside `app/dev`, 1,256 API route handlers).

## Rules every cluster audit followed

**Read-only.** The only file an auditor writes is its own `modules/<cluster>.md`. No application
code, migration, configuration, test or other document is edited. No fix is implemented.

**Never run:** `pnpm`, a typecheck, the test suite, a build, a dev server, a database query, or any
git command that changes state (`stash`, `reset`, `checkout`, `switch`, `commit`, `add`, `clean`).
Never read a `.env*` file. Never delete a file. Search with the Grep and Glob tools and targeted
reads; never a recursive shell grep of the repository root.

**Scope is the web application.** The standing owner rule in `CLAUDE.md` sets the web app as the
whole scope. The top-level folder that rule freezes is not opened and not assessed; the reports say
only that it was left out.

**Owner-locked rules are intended design, never a defect.** Before judging a module, read the
`## Rules` section of its memory file in `.claude/rules/<module>.md`. A behaviour a rule there
mandates is deliberate — it is never recorded as a finding and no recommendation proposes
reversing it. If a locked rule appears to carry a risk, record it under "Owner-locked — decision
record" with the rule's own words, not as a defect. The same applies to the golden rules in
`AGENTS.md` §4 (fits-the-screen, square edges, one form design, the monthly-closing source of
truth, the document identity) and the protected files in `CLAUDE.md`.

**Evidence standard.** Every finding carries one of:

- **VERIFIED** — the auditor read the code or SQL and cites `path:line`.
- **LIKELY** — strong evidence, not fully confirmed; says what would confirm it.
- **UNVERIFIED** — needs runtime, data or a business answer; says which.

A keyword match in a comment, a docstring or a disabled line is a hint, not a finding. No finding is
invented to fill a section; an empty section says "none found" and what was looked at.

**No sensitive content.** No secrets, tokens, salaries, personal data or patient data in any audit
file. Name the file that holds a value, never the value.

**Names over codes** in prose; times in Africa/Cairo.

## File format — `modules/<cluster>.md`

1. **Cluster summary** — what the cluster is, how big (pages, API routes, domain folders,
   component folders, approximate lines), overall condition in 5–10 lines.
2. **Module records** — one block per module and submodule, with a stable ID `<PREFIX>-NN`:
   Module ID · Module name · Location (repository paths) · Parent module · Submodules · Purpose ·
   Primary users (roles) · Main features · Database dependencies (tables, views, functions seen
   in code or migrations) · API dependencies (route groups and counts, external services) ·
   Connected modules · Shared components · Business rules (pointer to the rules file and the key
   rules) · Navigation entry (rail section / hub card / deep link only / none found) · Access
   restrictions (permission resource and action, role lists, page fences) · Current problems
   (finding IDs) · Audit status (Audited / Partial / Blocked) · Evidence.
3. **Feature list** — every discrete capability a user or the system has in this cluster, one row
   each: Feature · Module ID · Who uses it · Where it is reached (page route or API) · Notes. This
   feeds the feature-preservation matrix, so nothing a user can do today may be left out —
   including exports, imports, emails sent, scheduled jobs, share links, print views and
   read-only views.
4. **Findings** — ID `F-<PREFIX>-NNN` · Severity (Critical / High / Medium / Low) · Class
   (Functional / Code quality / Database / UX / Architecture / Security / Performance /
   Reliability / Integration) · Confidence (VERIFIED / LIKELY / UNVERIFIED) · Files and lines ·
   Description · Evidence · Root cause (when established) · Business impact · Recommended fix ·
   Possible side effects · Complexity (Low / Medium / High) · Acceptance criteria · Regression
   tests needed.
5. **Cross-module integrations** — Source module → Destination module · Shared information ·
   Triggering event · Expected business result · Actual implementation (file) · Failure
   scenarios · Consistency risks · Authorization boundary.
6. **End-to-end workflows** — each real business workflow that starts in or passes through the
   cluster, traced step by step: actor, screen, API route, domain function, tables written,
   notices sent, who approves.
7. **Duplicated or conflicting business rules** — the same rule implemented in two places, or two
   modules reading it differently.
8. **Owner-locked — decision records** — locked rules that carry a noted risk (may be empty).
9. **Not inspected, and why** — files, folders or behaviours the auditor did not reach, and what
   would be needed to audit them.

Severity scale: **Critical** — a credible security hole, data-loss or money-integrity risk.
**High** — a broken workflow, a major structural problem or high-impact debt. **Medium** — a real
inconsistency or inefficiency. **Low** — a refinement.
