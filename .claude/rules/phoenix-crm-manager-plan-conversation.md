---
paths:
  - "src/lib/phoenix-crm/server/manager-plan-conversation.ts"
  - "app/api/phoenix-crm/manager-plans/conversation/**"
  - "src/components/phoenix-crm/manager-plan-board.tsx"
  - "src/components/approvals-hub/manager-plan-request-detail.tsx"
  - "supabase/migrations/*record_conversation_manager_plans*"
---

# Module memory — Phoenix CRM — the conversation on a manager's week

**Scope:** The thread on a manager's weekly plan: open from its first send, shown behind a button on his board and under the decision in the Approvals Hub, read and written by whoever opens that week, and told to the people on its approval in-app, by Telegram and on the phone, never by email.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔴 **A MANAGER'S WEEK HOLDS ONE CONVERSATION FROM ITS FIRST SEND ONWARD, READ AND WRITTEN BY WHOEVER OPENS THAT WEEK IN THE APPROVALS HUB, NEVER A REP AND NEVER BY EMAIL** (*"in new managers weekly plan i want an option to open conversation and people in approval window visible to it"*). Same table as direct orders (`record_conversation_comments`, module `manager_plans`), same thread component: on his board behind an "Open conversation" button (`startClosed`), open under the decision in the hub. The gate is `mayOpenManagerRecord`, shared with the hub so the two cannot disagree. Notices go through `tellManagerPlan` as `manager_plan_conversation`, never `conversations/notify.ts`, which mails the thread. Told: the manager, the stored approvers, whoever decided, approvers of a live ask, and anyone who has written. Account: `docs/phoenix-crm-manager-plan.md`, "The week's conversation".

<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
