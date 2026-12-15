---
paths:
  - "src/lib/error-monitor/page-file-retry.ts"
  - "src/lib/utils/stale-deploy-recovery.ts"
  - "tests/page-file-retry.test.ts"
  - "infra/release-files/**"
  - "tests/carry-release-files.test.ts"
  - "tests/*stale-deploy*"
---

# Module memory — Platform — a page file that does not arrive (the retry, the previous release's files, the reload)

**Scope:** What the browser does when one of a page's script files is lost on the way or replaced by a release: the early inline retry, the previous release's files each new release keeps, and the one guarded reload behind them.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔒 **A LOST PAGE FILE IS FETCHED AGAIN BEFORE THE PAGE IS RELOADED, AND A REPLACED ONE (404) NEVER IS — `PAGE_FILE_RETRY_BOOT_SCRIPT`, INLINE IN app/layout.tsx BEFORE ANY BUNDLE** (owner, 15 Dec 2026: "make the portal retry a missing page file before it reloads"). Next's loader asks twice inside 0.6 s and rejects; a capture listener on `window` holds the failure first. The new script must carry the SAME `src` attribute, because the loader matches a file to its import by it: never add a query string. A "Failed to load chunk" row is not proof of a deploy: 23 of 30 were files the server had. Read `railway logs <deployment> --http` WITH `--since`/`--until`, and remember the row's `release` is the server's, not the tab's. Account: `docs/observability.md`, "A page file lost on the way". Pinned by `tests/page-file-retry.test.ts`.
- 🔒 **EACH RELEASE KEEPS THE PREVIOUS ONE'S PAGE FILES — `infra/release-files/carry-release-files.mjs` RUNS IN THE IMAGE BEFORE THE SERVER, AND NOTHING IT DOES MAY STOP THE SERVER STARTING** (owner, 15 Dec 2026: "keep the previous release's files available after each release"). The Dockerfile's CMD is `timeout 30 node carry-release-files.mjs; exec node server.js`: never `&&`, never without `exec`. It must run first, because Next lists `.next/static` once at start. The replaced release is always kept, earlier ones 6 hours, 80 MB in all. The list's file name comes from `CRON_SECRET`, because it names every script of every screen. Read `event` `release_files_carried` in `railway logs`. Account: `docs/deployment.md`, "The previous release's page files". Pinned by `tests/carry-release-files.test.ts` and, on the real image, `.github/workflows/fallback-image.yml`.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
