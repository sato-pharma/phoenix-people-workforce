---
name: claude-in-chrome-pick-the-browser-first
description: "Two browsers are connected to Claude in Chrome (his Chrome and Edge); commands drift between them and read as \"frozen\" or \"tab not in the group\""
metadata:
  node_type: memory
  type: project
  originSessionId: 4fce35e0-93a4-44fc-a38f-7335a8845f62
  modified: 2026-12-23T14:16:01.434Z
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

Added 23 Dec 2026, 14:40 Cairo (changing the Satoslim Facebook cover):
- `select_browser` held for only ONE following call while other sessions were using the other browser. What worked every
  time: `select_browser` (Chrome's deviceId) and then, as the very next call, ONE `browser_batch` with the whole step in it.
  A `select_browser` placed inside a batch does nothing (the batch checks its tab ids before it runs).
- The Satoslim page and its business are reachable only in the Phoenix HR Chrome (Facebook login Omar Gawish: "Switch Now"
  into Satoslim, then switch back to his own profile at the end). Edge's login "SatoPharma HR" manages only the SATO PHARMA
  page; on business.facebook.com it offers "Create your business portfolio": close the tab, never submit.
- `file_upload` refuses a file under `F:\Satoslim Management`; copy it to the session's scratchpad folder and upload that.
  The cover's own file input sits beside "Edit cover photo".
- The first switch into a page shows "Welcome to your new Page!" and cannot be dismissed: I turned marketing emails OFF,
  left page notifications ON, then "Use Page", and told him.
- A Facebook menu closes between two calls: open it and click its item in the SAME batch (or find the item's ref and click
  it in the very next call with no `select_browser` between).
- 🔴 The Cairo cover was live 14:37 to 14:52 only: he wrote "remove it and put the previous pohboto", no reason given.
  An old cover goes back with Edit cover photo > Choose cover photo > Photo albums > Cover photos (the scale picture sits
  70 screen pixels up from where Facebook first drops it). A cover post has no delete on the timeline, only "Hide from
  Page"; the photo's audience offers Public only; "Delete photo" in the viewer is permanent and waits for his word.
  He gave it at 16:15 ("Delete it"): the Cairo photo and its post are deleted from the page; the file stays in
  `03 Facebook and Instagram replies/New page look 2026-12-23/`. He never said why he took it down.
