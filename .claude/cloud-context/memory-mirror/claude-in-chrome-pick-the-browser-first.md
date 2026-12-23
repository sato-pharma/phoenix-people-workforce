---
name: claude-in-chrome-pick-the-browser-first
description: Two browsers are connected to Claude in Chrome (his Chrome and Edge); commands drift between them and read as "frozen" or "tab not in the group"
metadata:
  type: project
---

23 Dec 2026, about 06:45 Cairo: "Tab X is not in Claude's tab group", "no tab group of its own" and script time-outs came
in one session while his Chrome was fine. `list_connected_browsers` showed two on this laptop: "Browser 1" (his Chrome,
signed in to Phoenix, deviceId `b41c017d-b87f-45b5-af3c-44de435fbcea`) and "Browser 2" (Edge that day: its new tab read
`edge://newtab/`). The session was set to Browser 2, so each call could land in the other one.

**Why:** the errors name a tab or a frozen page, never a second browser, so they were read as a saturated laptop.

**How to apply:** before the first Claude in Chrome call, and again after any "not in the group" answer, call
`list_connected_browsers`, then `select_browser` with Chrome's deviceId, then `tabs_context_mcp`. Close the tabs you made in
EACH browser. The numbers can swap (on 8 Dec "Browser 2" was a second Chrome login, [[satoslim-meta-ad-accounts-and-fix-plan]]),
so check what the tab reads. A bridge that never answers is another fault:
[[a-stale-chrome-native-host-squats-the-bridge-pipe]].
