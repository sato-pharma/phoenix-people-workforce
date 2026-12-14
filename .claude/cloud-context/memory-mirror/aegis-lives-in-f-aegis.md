---
name: aegis-lives-in-f-aegis
description: "AEGIS (Sato QMS) is all in F:\\AEGIS — the app plus every QMS paper in F:\\AEGIS\\QMS; sessions work there, never in the Phoenix folder"
metadata:
  node_type: memory
  type: project
  originSessionId: c8f0eb4c-a742-4866-9e13-c6fe12f40643
  modified: 2026-12-14T13:55:06.670Z
---

Since 14 December 2026 (his pick, "All AEGIS in one folder") everything AEGIS lives in `F:\AEGIS`:
the Next.js app (own git; private GitHub repo `Omar-3-xx/aegis` since 14 Dec 2026), and every paper in `F:\AEGIS\QMS` (git-ignored):
meeting pack, minutes, Stage 0, Stage 1 with its generators, Stage 2 screenshots, and Dr Nour El-Din's
originals in `QMS\Sources from Quality - Dr Nour El-Din`. `F:\Phoenix Workforce\Sato QMS` is the older copy.

He runs it himself by double-clicking `F:\AEGIS\Start AEGIS.cmd` (fictional demo people, localhost:3200);
`Demo code.cmd` prints a demo account's sign-in code.

**Why:** he asked to run it himself and keep AEGIS apart from Phoenix.
**How to apply:** AEGIS work happens in F:\AEGIS; new papers go to F:\AEGIS\QMS. Live on Railway (his word, 14 Dec 2026): project `aegis`, Europe only,
https://web-production-4e8e91ae.up.railway.app; deploy with `node scripts/deploy.mjs <address>` from clean main. The primary `F:\AEGIS` holds `main` for other sessions, so a worktree cannot check it out: since 14 Dec 2026 `F:\AEGIS-deploy` is a deploy-only clone, linked to Railway aegis/web/production — `git pull --ff-only` there, then run the script unchanged (backup first over ssh: `cd /app && node scripts/backup.ts`). Related: [[sato-qms-after-the-eda-pv-inspection]].
