---
name: a-test-assertion-can-narrow-a-table-to-never-for-the-typecheck
description: "assert.deepEqual(x, []) narrows x to never[] for every later line; only CI's typecheck sees it, the spare run passes"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 87296ac8-97e6-490d-99cf-a321680c072e
  modified: 2026-12-08T01:29:16.765Z
---

In a test, `assert.deepEqual(standIn.tables.some_table, [], "...")` (node:assert/strict is an assertion function) makes
TypeScript treat `standIn.tables.some_table` as an empty list on every line after it, so a later
`.map((row) => row.metadata)` fails CI's typecheck with "Property 'metadata' does not exist on type 'never'". The spare
run strips types and passes, so the first sign is a red `static` job. It cost PR 1007 one extra CI run on 8 Dec 2026
(`tests/direct-order-receipt-books.test.ts` line 953).

**Why:** the typecheck is CI-only on this machine, and a red one is a second billed run.

**How to apply:** when a table is asserted empty and READ again later in the same block, assert on a copy —
`assert.deepEqual([...standIn.tables.some_table], [], "...")` — or on its length. Related:
[[a-backgrounded-spare-run-hangs-on-ssh-without-dev-null]].
