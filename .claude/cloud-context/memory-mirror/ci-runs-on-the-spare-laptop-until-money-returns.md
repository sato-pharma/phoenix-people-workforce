---
name: ci-runs-on-the-spare-laptop-until-money-returns
description: "The Enterprise trial ENDED 2026-12-06 02:12 Cairo — sato-pharma is on GitHub FREE; this repo is PUBLIC so it keeps unlimited GitHub-hosted CI and its merge protection (PR 941). History: the Nov 2026 spare-laptop runner bridge and the trial."
metadata:
  node_type: memory
  type: project
  originSessionId: 1187a57d-e12b-4357-8e3e-efdb550cf2b8
  modified: 2026-12-06T05:36:53.578Z
---

🔴 **CURRENT STATE (2026-12-06): the Enterprise trial ENDED on 6 Dec 2026 at 02:12 Cairo and was not bought — `sato-pharma` is on GitHub FREE.** Read live the same morning: `gh api orgs/sato-pharma` → `plan: free, seats 0`; `sato-pharma/phoenix-people-workforce` → `visibility: public`; no `CI_RUNNER_LABEL` variable set. GitHub's email "sato-pharma has been removed from the sato-pharma-phoenix enterprise" marks the switch.
- **What holds on Free:** a PUBLIC repository (this one, `phoenix-field-camera`) keeps **unlimited GitHub-hosted Actions minutes** and its **branch protection** (`validate`, `checks`). The first `main` runs after the switch (`ee6c101b0`, `82ba948fb`) passed CI and deployed (production success 02:31 and 03:00 Cairo).
- **What Free loses:** a PRIVATE repository has no branch protection (`phoenix-engineering-hub` answers 403 "Upgrade to GitHub Pro or make this repository public") and shares 2,000 minutes a month; the enterprise's own policies (2FA requirement and the rest) no longer apply — the organization's own settings count. Going private again needs GitHub Team, not Enterprise.
- **Details:** PR 941 (`docs/environment.md`, one bullet after the move-to-the-organization line).
- **The spare-laptop runner bridge is NOT needed while the repo stays public** — minutes are free. Never make this repo private, start another trial or buy a plan without his word.

---

**History (kept for the account):**

On 2026-11-05 (~23:00 Cairo) GitHub Actions stopped starting jobs on `Omar-3-xx/phoenix-people-workforce`: free plan, 2,000 included minutes used by 5 Nov (2,018), spending limit $0. He had no money for now ("temporarily have no money… after that I'll have money"). He chose, as a TEMPORARY bridge, his spare ASUS Vivobook TP470E (8 GB, Windows, WSL2 Ubuntu 24.04, 5 GB cap) as a self-hosted runner — PR 40, switch = repo variable `CI_RUNNER_LABEL=phoenix-ci`. He refused then: an Oracle VM (needs a card), making the repo public, this laptop.

PR 40 merged 2026-11-06 01:25 Cairo (squash 33510373e). Two runners (`phoenix-ci-Gawish-1`, `-2`), ~12–15 min a PR. He declined CircleCI.

2026-11-06 ~02:00 Cairo: the repo MOVED to the organization `sato-pharma` on his "migrate the project to the trail enterprise". All 81 secrets, 5 variables, 3 environments and both runners came across. `CI_RUNNER_LABEL` was DELETED there (two laptop runners OOM'd on main's production build), so CI ran GitHub-hosted on the org's minutes. 03:40 Cairo the trial invitation was accepted (enterprise `sato-pharma-phoenix`, `plan: enterprise, seats 50`). Railway's app installed on sato-pharma and all 5 sources/triggers re-pointed (PR 44); `delete_branch_on_merge` turned back on. Fallback image `ghcr.io/sato-pharma/phoenix-people-workforce:a3f9736fe`. The repository has since become PUBLIC, which is why the trial's end cost no CI.

**Why:** no money, no card; public-repo minutes and own-machine minutes are not billed.
**How to apply:** CI needs nothing today. If the repo ever goes private on Free, CI drops to 2,000 shared minutes and loses merge protection — then the bridge is `gh variable set CI_RUNNER_LABEL --body phoenix-ci --repo sato-pharma/phoenix-people-workforce` (ONE runner for main's build), and the fix is his decision (GitHub Team, or public again).
