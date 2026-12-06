---
name: showing-a-screen-when-localhost-3000-is-down
description: "When the home spare cannot be reached (the laptop is on another network) and RAM is too thin for a local dev server: what still shows him a merged screen (production in his Chrome, View as Seat for an office seat's refusal), how to look at an UNMERGED screen (a fixture page of the real component, served for the pane), and what cannot be shown (375px on production, a rep's List) and why. Measured 6 Dec 2026."
metadata:
  node_type: memory
  type: project
  originSessionId: 1f76a696-0ad0-45c7-af4d-50990b41e33c
  modified: 2026-12-06T06:33:26.782Z
---

Measured 6 Dec 2026, 07:45-08:00 Cairo, showing Phoenix Support after PR 937 merged. The brief assumed
`localhost:3000`; each wall below cost minutes to find.

- **Read the laptop's network before waiting on the spare.** `localhost:3000` is the HOME spare
  (192.168.1.48). With the laptop on another network (192.168.100.x that morning) ssh times out and
  `spare-status.ps1` says "not answering"; waiting does not bring it back. The office spare was not set up yet.
- **A local dev server did not fit with 13 sessions open.** `node scripts/dev-server.mjs --port 3000 --lean`
  from a worktree on origin/main idled at about 550 MB, and with it idle another session took free RAM from
  2,947 to 2,043 MB in 9 seconds. An admin page compile wants roughly 1-1.5 GB more. Start one only with about
  5 GB free, and run a guard that stops it BY PORT under about 2.1 GB (it fired, nothing froze).
- **Staging serves main but refuses dev-auth** (404, local requests only).
- **Production in his Chrome works for the Super Admin's own screens, at desktop width only.** The Claude in
  Chrome extension pins the viewport: `innerWidth` stayed 1187 after `resize_window` (his zoom there is 80%),
  so 375px cannot be shown in Chrome. `X-Frame-Options: DENY` rules out an iframe. The browser pane can emulate
  375px but is NOT signed in to production; only he can sign in there.
- **A refused-role proof without dev-auth: `/admin/view-as-seat`** (his own read-only tool, one hour). An OFFICE
  seat opens by role alone. Role `HR Operations` is titled **HR Generalist** in the picker (`HR Operations
  Specialist` is role `HR Administration`; `src/lib/auth/hr-functions.ts`). While it is on, every Phoenix tab in
  that browser reads as the seat: tell him first, keep it to a minute, press Exit view, confirm his name is back.
- **Never open a rep's List through View as Seat on your own.** A portal seat opens as one real person, and the
  List read mints that territory's carried-over customers (`ensureReferenceCustomersForView`,
  `src/lib/phoenix-crm/server/list.ts`). That look needs role-only dev-auth, or the rep named by him.
- **`ui:measure-sidebar-labels` wants the Playwright build that matches `node_modules`** (1254); the laptop had
  1243. Patching `chromium.launch` with `executablePath` at the installed headless shell in a `node -e` wrapper,
  then importing the script, reproduced 885 of 896 stored widths exactly. Build the path with `path.join`: a
  backslash path inside a bash-quoted `-e` loses its backslashes.

- **An UNMERGED screen can still be looked at in the pane, with no dev server: a fixture page of the real
  component** (done 6 Dec 2026 for the All chats tab, PR 947; about 80 MB, 20 minutes). The model is
  `scripts/measure-needs-you-fit.mjs`, minus its headless Playwright (retired for looking, 24 Nov): run a
  script under `--import ./scripts/register-needs-you-fit-loader.mjs` (it transpiles `.tsx` and stubs
  `next/link`), `renderToStaticMarkup` the component with INVENTED people (never real names beside made-up
  words), wrap it in app-shell's container chain, compile `app/globals.css` with `@tailwindcss/node`
  `source(none)` + the classes found in the markup, serve it with `node:http`, open it with the pane's
  `navigate`, measure with `javascript_tool`, screenshot, send. What bit:
  - A client component that fetches in an effect draws only its loading line: split a `…View` that takes the
    data as props (as `NeedsYouBoardView`, `SupportBotAllChatsView`).
  - `.admin-shell [class*="rounded"]` is squared by the stylesheet with `!important`, so a `rounded-lg`
    control can NEVER fire there; the radius control is an inline `border-radius`.
  - A control appended to a pane that is `hidden` at that width reads zero: put it in the pane that is shown.
  - Text spilling out of a box whose overflow is visible does not move the box's rect: flag
    `scrollWidth > clientWidth` on every element, not only the clipped ones.
  - The four `scripts/measure-*-fit.mjs` pin `.pnpm/@tailwindcss+node@4.3.3` and the store holds 4.3.5, so
    all four throw today; find the folder by its prefix. Not fixed (out of scope that day): fix it in the
    next PR that needs one of them.
  - It proves LAYOUT, not the live page with real rows: say so, and the live look is still owed after merge.

**Why:** he was at the laptop waiting to watch, and the first 15 minutes went on discovering these one by one.

**How to apply:** when a look is asked for and `localhost:3000` is dead, go straight to production in his
Chrome for his own screens and View as Seat for an office seat; say up front that 375px needs his sign-in in the
pane and a rep's List needs the dev server. Related: [[verify-a-mobile-layout-without-a-dev-server]],
[[collapsed-browser-pane-reads-zero]].
