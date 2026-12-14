---
name: aegis-papers-are-loaded-through-domain-functions-over-ssh
description: "How papers reach live AEGIS Document Control from this laptop (34 Phase 0 drafts loaded 14 Dec 2026), and why 5 foundation papers could not be loaded"
metadata:
  node_type: memory
  type: project
  originSessionId: c8f0eb4c-a742-4866-9e13-c6fe12f40643
  modified: 2026-12-14T12:51:48.981Z
---

On 14 Dec 2026 (owner: "add the missing papers now, I need to test the system") 34 papers were loaded into live
AEGIS as Issue 01 Drafts, author Omar Gawish: TMP001, QAM001, QAS001–QAS005, QAS001-F01..F05, QAS002-F01..F15,
QAS003-F01, QAS004-F01, HRS001–HRS005. Omar was given Document Controller (reason recorded) to do it.

**Recipe:** pipe a base64 tarball over the same ssh as `aegis-live.sh` into `/tmp/aegis-load`, take
`node scripts/backup.ts`, dry-run, then `node /tmp/aegis-load/load.ts` from `/app`; it imports `/app/src/lib/*.ts`
(createDocument, storeFile, attachDraftFile, attachWordSource) so every step is audited. Then `node scripts/verify-chain.ts`.
The script is kept in `F:\AEGIS\QMS\Stage 0 - Paper\_load into AEGIS\`.

**Same day, later:** QAS001-F01, F02, F04 got PDFs made from Quality's Word forms (Word export), attached live.
Report (R) and Appendix (-A1) kinds were built in AEGIS PR Omar-3-xx/aegis#9 (schema 4 rebuilds the documents table,
release 1.2.0), merged and deployed 14 Dec 2026 ~15:10 Cairo (live 7c84ee82fa64); the 5 papers were then loaded — 39 documents live.
Trap: a `--dry` run cannot check codes past the first of a kind (nothing is created), so the dry check stops falsely.

**Codes cannot be chosen:** `proposeCode` gives the next number per department/type/parent, so papers load in code order,
and the script stops if AEGIS would give a different code. Types: SOP, Form, Policy, Manual, Report (R), Appendix (-An, under a manual/SOP/policy). PV SOPs (PV-SOP-001..025) were not loaded.

**Before validation:** Omar's Document Controller role goes with his System Administrator step-down.
Related: [[aegis-live-read-and-owner-admin-until-validation]], [[aegis-lives-in-f-aegis]].
