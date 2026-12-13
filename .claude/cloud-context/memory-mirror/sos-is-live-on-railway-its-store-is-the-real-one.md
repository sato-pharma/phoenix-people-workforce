---
name: sos-is-live-on-railway-its-store-is-the-real-one
description: "SOS went online 12 Dec 2026 at source-of-sales.up.railway.app; real people use it, so its store is never replaced and the laptop's copy is separate"
metadata:
  node_type: memory
  type: project
  originSessionId: 1e3941b5-f153-46d5-9630-bb30d81794c2
  modified: 2026-12-12T18:17:10.002Z
---

SOS is live at https://source-of-sales.up.railway.app (Railway project `source-of-sales`, service `web`, disk `web-volume-7yXI`, Europe) since 12 Dec 2026, 19:08 Cairo, on the owner's "host sos" and "Merge and go live". Minutes after launch a real user had signed up, before the laptop's data was copied; the 5 laptop accounts (23,844 sales rows) were therefore ADDED beside them, not swapped in.

**Why:** the live store holds strangers' work. `F:\SOS\.data\sos.db` and localhost:3100 are only the laptop's copy from that day on.

**How to apply:** "fix / save / place X in SOS" now means the LIVE store unless he says otherwise; rehearse on a copy on the server through `railway ssh`, then one transaction. Never upload a store over `/data/sos.db`. Deploy with `node scripts/deploy.mjs https://source-of-sales.up.railway.app` from clean main. Details: SOS `docs/hosting.md`.

**`railway ssh` needs a key on the signed-in Railway account.** On his word ("register a Railway SSH key for SOS", 12 Dec 20:15 Cairo) the key `~/.ssh/railway_sos_ed25519` (comment `sos-laptop`, registered as "SOS laptop" on oagaweesh@gmail.com) was made for it, and `railway ssh` picks it up by itself. If "No registered SSH keys found" comes back, the CLI is signed in to another account: registering a key there needs his word again. A safety copy before a deploy that upgrades the store works without SSH: `railway api 'mutation($v:String!,$n:String){volumeInstanceBackupCreate(volumeInstanceId:$v,name:$n){workflowId}}'` with the disk id `79646ab1-6c0f-4e29-b17c-627fbbf525b7`, then `volumeInstanceBackupList` shows it (the first one, "before-store-v21", 12 Dec 20:12). Everything is open and free except Magic, free for 1,000 customers an account; no way to pay exists yet. See [[sos-do-it-from-the-code-recipe]].
