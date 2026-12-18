---
name: prompt-hook-exit-66-means-windows-was-shutting-down
description: "All UserPromptSubmit hooks failing together with exit 66 and no stderr means Windows was shutting down, not a hook bug"
metadata:
  node_type: memory
  type: project
  originSessionId: 7e92d1f7-ecf1-4991-b6e5-b95a6ab56f5f
  modified: 2026-12-14T09:51:02.403Z
---

When every UserPromptSubmit hook fails at once on one prompt (`hook_non_blocking_error`, exitCode 66, no stderr, labelled "command hook 1..6"), Windows was shutting down. The prompt is a task notification for a background Bash that died with exit code 4. Traced on 2026-12-14 (/doctor) for all four cases in the 5–14 Dec window:
- 5 Dec 16:01 and 9 Dec 11:08 were Critical Battery power-offs (Kernel-Power 524 followed by User32 1074 from winlogon).
- 11 Dec 21:27 and 14 Dec 09:37 were restarts chosen from the Start menu (User32 1074 from StartMenuExperienceHost).

On the other 444 task notifications the hooks ran fine.

**Why:** The hook scripts themselves are healthy. Chasing exit 66 inside them wastes a session.
**How to apply:** Match the failure time against `Get-WinEvent` System events 524/1074/13. Same-second failures across several sessions are the tell. Related: [[spare-chaos-disk-stays-unmounted-after-a-crash]].
