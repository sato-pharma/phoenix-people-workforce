---
name: laptop-and-spare-deep-audit-2026-12-23
description: "What the 23 Dec 2026 deep audit of the laptop and the spare proved, what was changed, and what a later session must not re-audit or re-propose"
metadata:
  node_type: memory
  type: project
  originSessionId: dbc2bdec-1cae-401b-b6df-e0e967d621f9
  modified: 2026-12-23T06:17:06.689Z
---

The owner asked on 23 Dec 2026, 05:25 Cairo, for a deep audit of the laptop and the spare, a RAM clean and a
safe permanent memory and performance fix. What it proved, read live that morning:

**Laptop (Alienware m17 R2, i7-9750H, 16 GB)**

- **The 16 GB is soldered** (two 8 GB SK Hynix chips, both reported as "System Board Memory"). A faulty one is
  a board repair, never a stick swap.
- **No leak and nothing left over to clean.** What holds memory is in use. 🔴 Read the Claude app in RAM, not
  in reserved memory: at 06:47 its 136 processes RESERVED 9.5 GB but held 3.1 GB in RAM (Task Manager showed
  2.8). The 16 session programs reserved 4.6 GB and held 0.9 GB; an idle session holds 12 to 16 MB in RAM
  (seven idle ones: 97 MB), the rest of it is compressed or on disk. So archiving idle sessions frees almost
  no RAM. The app's own window page held 874 MB. ChatGPT, WhatsApp (almost all paged out), Edge and Chrome
  follow. Windows itself holds 1.46 GB it cannot give back; 317 MB of that is the Intel storage driver (disk
  in RAID mode). The page file is a fixed 64 GB and 3% used. Total reserved was 30.6 GB on 16: the machine
  runs at double its memory, which is why Memory Compression holds 1.8 GB and costs 0.8 of a thread.
- **Once Explorer is quiet, the processor's biggest user is the Claude app's own pages** (3.2 of 12 threads at
  06:47: the window's page 1.35, a hidden page 1.15, a preview page 0.65). The hidden one was a browser-pane
  tab another session had left open (TikTok Ads Manager, opened 04:50 by the Meta ad spend session) and it
  burned 1.15 threads for two hours unseen. How to find the owner of a busy `claude.exe --type=renderer`:
  match its start time to `[PreviewContext] Opened preview user tab` in `%LOCALAPPDATA%\Claude\Logs\main.log`
  (the `serverId` carries the session id); `in-app-browser.log` beside it shows the site's own console lines.
  A session's own tools cannot see or close another session's tab; closing it or ending its process is his
  word. He said "End the page" at 06:56; ending that one process took the waiting queue from 27 to 1 and the
  app's processor use from 4.7 threads (06:47) to 1.1 (06:58), with 5.5 of 12 threads idle. The app logged
  "Tab page crashed" and did not reload it. `~/.claude/CLAUDE.md` now tells every session to close the tabs
  it opened. The graphics chip is not the limit (Intel UHD 630 at 28%); the screen runs at 144 Hz and the panel offers no other rate, so a lower rate is
  not a lever.
- **When the processor queue is high, read Explorer first.** That morning Explorer took 5 to 7 of the 12
  threads, and Defender 1.1 more, because the Recycle Bin (about 39,000 items) was being emptied with its window
  open. Closing only that window (his choice) doubled the emptying, 5 to 10.7 items a second, and cut Explorer
  from about 4.9 to 3.4 threads. How to read it: the title of Explorer's `OperationStatusWindow` is the
  progress ("36% complete"); `(New-Object -ComObject Shell.Application).Windows()` lists the open folders.
  Never restart Explorer while that window exists: it would cut his file operation. A finished operation
  leaves a HIDDEN window titled "100% complete": test `IsWindowVisible` before trusting it. When the emptying
  ended (06:49) Explorer fell by itself to 0.02 threads and 961 MB, under the 1 GB line he had set for a
  restart, so it was not restarted. The processor went from 100% with 90 waiting (06:40) to 55% with none
  waiting (06:55); free memory did not move (about 1.2 GB).
- **The hooks are already lean; do not audit them again.** A Bash call starts 3 node processes before and 1
  after (the dev-server reaper is one of them, and its heavy sweep runs at most once a minute for the whole
  machine); the status line shares one PowerShell read every 45 s across all sessions.
- **Defender already skips the development folders and programs** (all of `F:\Phoenix Workforce`, `~/.claude`,
  the pnpm and npm stores; node, git, claude, esbuild, tsc, pnpm). `F:\AEGIS` is not on the list. Do not
  propose more exclusions as a speed fix: it is a security setting and the gain was never measured.
- **Crashes.** 17 Dec 19:46: stop code 0x12B, first value 0xC00002C4, the code for a memory page that came back
  corrupted. 21 Dec 03:01: stop code 0x7E. The three sudden power-offs with no stop code (2, 5 and 8 Dec) each
  came with the charger OFF as its last state (8 Dec: off at 21:31, last log line 21:44). The battery's full
  charge is 34,097 mWh (this model shipped with about 76,000) and the charger went off and on 178 times in 30 days.
- **The Windows memory test is set for the next restart** (his choice, 23 Dec 06:17:
  `bcdedit /bootsequence {memdiag}`, verified on `{bootmgr}`). It runs once, 20 to 30 minutes, Esc skips it.
  Read the result afterwards, before saying anything about the RAM:
  `Get-WinEvent -FilterHashtable @{LogName='System';ProviderName='Microsoft-Windows-MemoryDiagnostics-Results'}`.
  None was on record before. 🔴 **It did not finish:** the laptop restarted at 07:36 and the log reads "The
  Windows Memory Diagnostic was canceled during execution" at 07:37. So the RAM still has NO verdict. **Set again on his
  word ("Set it again"), 23 Dec about 07:55**, verified `bootsequence {memdiag}` on `{bootmgr}`: it runs at
  the next restart, and Esc or switching the laptop off during it cancels it again. Read the newest result
  event before saying anything about the RAM; one dated 07:37 is the cancelled run, not a verdict. After that restart
  free memory was 4.9 GB (1.2 before) and the processor 77% idle.
- **Black screen, 23 Dec 07:54** (his "the sceen was black and pc lagging"): the desktop program (Explorer) was
  ended and Windows restarted it at 07:55:46 (Application log, Winlogon 1002; the same on 29 Nov 14:02 and 14 Dec
  04:54, and an Explorer hang on 20 Dec 23:12). No graphics reset, no crash file, `dwm` never restarted, no session
  or script of his ended it; WHY Explorer froze is not recorded. The Intel chip that drives the screen is on a June
  2021 driver (27.20.100.9664): a suspect, NOT proven. **Updated on his word to 31.0.101.2146, 23 Dec 08:14**
  (Intel's generic package, the first to name Windows 26H2; installer result 0, screen 1920x1080 at 144 Hz, no
  restart asked for). The old driver is copied whole to `F:\Driver backups\Intel UHD 630 - 27.20.100.9664 (23 Dec
  2026)`. During that install the "NVIDIA Platform Controllers and Framework" device (`ACPI\NVDA0820\NPCF`) went to
  fault 31, "device busy" (0x80000011); `pnputil /restart-device "ACPI\NVDA0820\NPCF"` (elevated) cleared it at
  08:17 and no device has had a fault since. If the black screen comes
  back on 2146, the old driver was not the cause. The lag seen at 08:00 was short bursts to 84% while four
  sessions ran commands, with 3 to 4.5 GB free.
- The processor plan is right (High performance, boost aggressive, no cap, no limit flag); under full load
  the cores run near 2.9 GHz. Processor temperature is not readable on this laptop, even as administrator.
- The session is not an administrator. One elevated command is possible only through a Windows prompt he
  accepts (`Start-Process -Verb RunAs` with an inline `-EncodedCommand`, never a script file).

**Spare (Asus VivoBook Flip TP470EA, i7-1165G7, 7.6 GB)**

- Memory settings are already right: swappiness 180, page-cluster 0, two zram devices of 3.7 GB (zstd, about
  2.9 to 1), an 8 GB swap file behind them, earlyoom and thermald running, the dev server at nice -5.
  `sudo -n` works for the phoenix user.
- **Its limit is heat, not settings.** Under load it sits at 92 to 93 C and the processor throttled for 5.4% of
  17 hours, at only 21 to 24 W. Tested 23 Dec under the same load: the `performance` platform profile gave
  about 3.0 GHz against 2.8 (7%) with the fan at 5,600 rpm against 4,000 and the same 93 C. It ran on `performance` from 06:42 to 07:43 only.
- 🔴 **It runs on `quiet` for good since 23 Dec 07:43**, after his "the spare voice of fan or processsor is very
  loud": the unit `/etc/systemd/system/phoenix-cooling-quiet.service` sets it at every start and
  `phoenix-cooling-performance` is disabled. Never put it back on `performance` or `balanced` for speed unless he asks.
  Measured with all 8 threads busy: quiet 2,100 to 2,700 rpm, 3.3 GHz for the first 30 s, then 2.3 GHz at 67 to 72 C;
  balanced 3,700 to 4,000 rpm, 3.0 GHz, 86 C; performance 5,600 rpm. Idle on quiet the fan stops (0 rpm). So long
  full-load jobs (test runs, films) are about a quarter slower; short page loads are not.
- The spare was cut off without a shutdown at 07:34:52 that morning and started again at 07:35 (journal unclean); cause not read.
- It is shared: Phoenix's dev server, Phoenix test runs and the AEGIS film jobs (headless Chrome, ffmpeg) ran
  together that morning; available memory fell to 0.4 GB with 4.4 GB in zram and no kill.

**Why:** so the next session asked about speed or memory starts from these facts and not from a fresh audit.

**How to apply:** when he says the laptop is slow, read in this order: Explorer's processor use and its
operation window, the charger (`Kernel-Power 105`), the busiest single programs, then free memory. Never
re-propose trimming, more Defender exclusions, hook consolidation or the spare's restart rule. See
[[localhost-slow-was-the-wifi-band-and-the-tunnel-priority]] for the localhost side.

WITHDRAWN during this audit (never state again without newer evidence): that paging was the main slowdown;
that each Bash call fires 9 hook processes (it is 4); that the status line is the main source of git
launches; that Explorer had leaked handles over two days (it was the Recycle Bin operation of that hour);
that process starts were what saturated the processor (Explorer, Defender and one app page were); that the
Claude app "holds 8 of 16 GB" and seven idle sessions "hold 1.6 GB" (those are reserved figures: in RAM it is
3.1 GB and 0.1 GB).
