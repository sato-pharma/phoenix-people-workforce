---
name: desk-buddy-taskbar-pet
description: "Desk Buddy — his personal pixel desktop pet on the Windows taskbar (F:\\Desk Buddy), built 6 Dec 2026 from a reel he recorded; how it runs and how to give it his face"
metadata:
  node_type: memory
  type: project
  originSessionId: ff4ff821-a0ea-4f2f-a86c-51b5b7b6d760
  modified: 2026-12-06T13:01:48.025Z
---

Desk Buddy is a personal app, not Phoenix: `F:\Desk Buddy\desk_buddy.pyw` (Python 3.13 + Tk + Pillow, ~37 MB, one instance via port 47613). Built 2026-12-06 after he sent a screen recording of someone's Mac dock pet and said "I WANT TO MAKE A LIKE THIS".

- Walks on the taskbar, speech bubbles, YES/NO questions, coffee counter (`state.json`, per day), 25-min focus timer with laptop pose, Free Hugs sign (double-click), naps after 5 min of no input, drag and drop, right-click menu (hide 1 h, Start with Windows tick = shortcut in the Startup folder).
- Desktop shortcut: `C:\Users\satoh\OneDrive\Desktop\Desk Buddy.lnk`. Test pictures: `python desk_buddy.pyw --shots <folder>` (teal backdrop, no screen captured).
- The built-in sprite is a GENERIC man, deliberately not the reel's creator. 6 Dec he sent a ChatGPT pixel picture of a girl in a beige hijab and jacket and picked "Replace the man with her" — it is `look\idle.png` (already see-through PNG). From that one picture the app MAKES walk (tilt), laptop (drawn lid) and nap (rotated, blanket); a real `look\walk|laptop|sleep.png` overrides each. Prompts for more poses: `F:\Desk Buddy\Make him look like me.txt`.
- To share (6 Dec): `F:\Desk Buddy\Share\` — `Desk Buddy.zip` (one-file PyInstaller exe, her look bundled, 28 MB, runs with no Python; rebuild = `python -m PyInstaller --onefile --windowed --icon buddy.ico --add-data "F:/Desk Buddy/look/idle.png;look"` in a scratch folder) and `Desk Buddy Stickers.zip` (9 see-through 512×512 PNG poses). Gmail refuses an .exe even zipped — WhatsApp or a Drive link.
- Picture mode (`--shots`) must never save `state.json` — it once pushed his coffee count to 9.

**Why:** a fun personal tool; a later "make the buddy look like me / add X" means THIS folder.
**How to apply:** edit the `.pyw` in place, re-run `--shots` for proof, restart the pythonw process (by its PID, it is his app).
