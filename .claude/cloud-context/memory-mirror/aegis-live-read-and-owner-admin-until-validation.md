---
name: aegis-live-read-and-owner-admin-until-validation
description: "How to read live AEGIS read-only from this laptop, and the owner's 14 Dec 2026 decision that he is AEGIS System Administrator until AEGIS-VP-001 is signed"
metadata:
  node_type: memory
  type: project
  originSessionId: 21494f39-5027-4d57-868f-03ea5b1b4973
  modified: 2026-12-14T18:59:17.386Z
---

**Live read path:** `bash ~/.claude/scripts/aegis-live.sh "<SELECT>"`. It uses plain ssh to `ssh.railway.com` as the `web` service's user, with the key `~/.ssh/railway_phoenix_ed25519`, and opens `/data/aegis.db` with `readOnly:true`.
- The key `~/.ssh/id_ed25519` has a passphrase, so `railway ssh` reports `no_ssh_key` even though that key is registered.
- Claude Code's safety check refused a DELETE sent to the live database, even as a read-only test. Never probe writes there.

**Owner's decision, 14 Dec 2026, about 13:20 Cairo:** "Admin until Validation".
- `AEGIS_BUILDER_HR_ID` was removed from Railway `web` that day.
- Before AEGIS-VP-001 is signed, he steps back to Inspector, IT takes System Administrator, and the variable is set again. The steps are in AEGIS `docs/operations.md`, PR Omar-3-xx/aegis#7.
- Live access: he sees anything through Claude, and every change goes through AEGIS's own `src/lib` functions, audited with his name and a reason.

**Why:** he could not use AEGIS while the builder rule held him to Inspector.

**How to apply:**
- Sahar Khalil was the only System Administrator on 14 Dec. A role is granted only by an admin on the People screen.
- Never write a grant under her name, and never use a raw SQL insert.
- Once he is an admin, act as HIS user through the domain functions, always with a reason.
- A person's job title is corrected with `changeJobTitle` (release 1.5.3, aegis#19, live 14 Dec 2026 20:56 Cairo). Model script: `QMS\Stage 0 - Paper\_load into AEGIS\change-EXT-001-job-title-14-Dec-2026.ts`, which changed Dr Noureldin Mostafa (EXT-001) to "Quality Consultant" as B-10 (audit seq 500).
- The audit table is `audit_events` (seq, actor_name, action, before_json, after_json, reason), not `audit_log`.
- See [[aegis-lives-in-f-aegis]].
