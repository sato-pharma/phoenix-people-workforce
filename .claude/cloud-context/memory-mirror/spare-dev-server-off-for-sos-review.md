---
name: spare-dev-server-off-for-sos-review
description: "Since 11 Dec 2026 12:20 Cairo the home spare's Phoenix dev server is deliberately OFF and the spare is dedicated to the SOS-03 review stack; never restart it without his word"
metadata:
  node_type: memory
  type: project
  originSessionId: 763c02af-fdbc-4bf6-a346-5424fe286e1b
  modified: 2026-12-13T21:23:11.189Z
---

On 11 Dec 2026 (~12:20 Cairo) the owner said: "close phx dev for now and use home spare for what we are doing dedicatingly". The home spare (`ssh phoenix-spare`) is dedicated to the Source of Sales (SOS-03) review workstream, so localhost:3000 is NOT served for now.

Turned off (nothing deleted):
- Windows task "Phoenix Spare Dev Server Follows": Disabled (it restarts phoenix-dev every 10 min).
- Spare: `phoenix-dev.service` stopped + disabled; `phoenix-dev-nightly.timer`, `phoenix-page-check.timer`, `phoenix-role-check.timer` stopped + disabled.

Restore ONLY on his word:
`Enable-ScheduledTask -TaskName 'Phoenix Spare Dev Server Follows'` and on the spare `sudo systemctl enable --now phoenix-dev phoenix-dev-nightly.timer phoenix-page-check.timer phoenix-role-check.timer`.

SOS footprint on the spare (11 Dec ~12:40): Linux user `sos` (Claude review) owns a PostgreSQL 18 cluster in /home/sos/pg, socket only (/home/sos/run, port 55332, no TCP), STOPPED. Start: `sudo -iu sos /usr/lib/postgresql/18/bin/pg_ctl -D /home/sos/pg -l ~/pg.log -w start`. User `sos-codex` belongs to Codex. That day the spare's DNS/HTTPS timed out (ping fine), so apt/Docker installs hung.

🔴 **A PR preview turns it back on:** `phoenix-preview`'s ExecStopPost starts `phoenix-dev` when the preview ends, so on
13 Dec 2026 the live server ran 21:35–22:35 (started by that hook, no sudo line) until the spare froze; after the
22:44 restart it was off again, as disabled. Still off as of 23:20 that day, by this rule.

**Why:** the SOS review needs the spare's RAM (6.5 GB available with dev off vs 1.6 GB with it on).
**How to apply:** a dead localhost:3000 is intended, not an outage; never "fix" it, never re-enable the follower. Related: [[spare-laptop-runs-dev-server-and-tests]].
