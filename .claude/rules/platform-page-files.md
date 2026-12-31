---
paths:
  - "src/lib/error-monitor/page-file-retry.ts"
  - "src/lib/utils/stale-deploy-recovery.ts"
  - "tests/page-file-retry.test.ts"
  - "infra/release-files/**"
  - "tests/carry-release-files.test.ts"
  - "tests/compressed-page-files.test.ts"
  - "tests/*stale-deploy*"
---

# Module memory — Platform — the page files: how small they travel, and one that does not arrive (the retry, the previous release's files, the reload)

**Scope:** How a page's script and style files reach the browser: the Brotli copies the image makes and sends, and what happens when a file is lost on the way or replaced by a release — the early inline retry, the previous release's files each new release keeps, and the one guarded reload behind them.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔒 **A LOST PAGE FILE IS FETCHED AGAIN BEFORE THE PAGE IS RELOADED, AND A REPLACED ONE (404) NEVER IS — `PAGE_FILE_RETRY_BOOT_SCRIPT`, INLINE IN app/layout.tsx BEFORE ANY BUNDLE** (owner, 15 Dec 2026: "make the portal retry a missing page file before it reloads"). Next's loader asks twice inside 0.6 s and rejects; a capture listener on `window` holds the failure first. The new script must carry the SAME `src` attribute, because the loader matches a file to its import by it: never add a query string. A "Failed to load chunk" row is not proof of a deploy: 23 of 30 were files the server had. Read `railway logs <deployment> --http` WITH `--since`/`--until`, and remember the row's `release` is the server's, not the tab's. Account: `docs/observability.md`, "A page file lost on the way". Pinned by `tests/page-file-retry.test.ts`.
- 🔒 **EACH RELEASE KEEPS THE PREVIOUS ONE'S PAGE FILES — `infra/release-files/carry-release-files.mjs` RUNS IN THE IMAGE BEFORE THE SERVER, AND NOTHING IT DOES MAY STOP THE SERVER STARTING** (owner, 15 Dec 2026: "keep the previous release's files available after each release"). The Dockerfile's CMD is `timeout 30 node carry-release-files.mjs; exec node --import ./serve-compressed-page-files.mjs server.js`: never `&&`, never without `exec`. It must run first, because Next lists `.next/static` once at start. The replaced release is always kept, earlier ones 6 hours, 80 MB in all. The list's file name comes from `CRON_SECRET`, because it names every script of every screen. Read `event` `release_files_carried` in `railway logs`. Account: `docs/deployment.md`, "The previous release's page files". Pinned by `tests/carry-release-files.test.ts` and, on the real image, `.github/workflows/fallback-image.yml`.
- 🔒 **PAGE FILES TRAVEL AS BROTLI COPIES MADE IN THE IMAGE BUILD, AND ANY DOUBT GOES TO NEXT WITH GZIP — `infra/release-files/serve-compressed-page-files.mjs`, IN FRONT OF THE SERVER** (owner, 26 Dec 2026: "Build smaller pages"). 18% less than gzip on the sign-in page. A Brotli answer must carry exactly the headers Next sends for the same file; the site-wide ones come from `routes-manifest.json`, never a second list. The copies live in `.next/static-br`, never inside `.next/static`, or each release would carry them twice. Read `event` `page_files_ready` in `railway logs`; compare the live site with `check-served-page-files.mjs <origin>`. Account: `docs/deployment.md`, "Smaller page files". Pinned by `tests/compressed-page-files.test.ts` and `.github/workflows/fallback-image.yml`.
<!-- module-memory:rules:end -->

**Memory notes (1):** `.claude/module-notes/platform-page-files.md` — open it before acting on anything this module's notes may cover.
