---
name: transcribe-on-the-spare-never-locally
description: "Speech-to-text (Whisper) runs on the spare laptop via spare-transcribe.ps1 — never on the 16 GB main laptop, which ran out of memory on it (13 Dec 2026)"
metadata:
  node_type: memory
  type: reference
  originSessionId: 1c5e8036-76ca-437d-adca-eeef06ba365f
  modified: 2026-12-13T23:58:39.159Z
---

Owner, 13 Dec 2026: "install all needed tools in phoenix all modules on spare laptop", after a local Whisper run
ran the main laptop out of memory while transcribing his SOS WhatsApp videos.

- **Transcribe:** `& ~/.claude/scripts/spare-transcribe.ps1 '<file>'` (`-Lang auto` for mixed speech). Copies the
  file to the spare, runs faster-whisper 1.2.1 + **Whisper medium, CPU int8** (measured 2.7 GB+ there, not ~1 GB; large-v3-turbo the same order), writes
  `<file>.txt` and `<file>.srt` beside the original. Speed measured: 6 min of Egyptian Arabic in 3 min 22 s.
- Spare side: `~/phoenix/speech/venv` + `~/phoenix/speech/transcribe.py`; model in `~/.cache/huggingface` (1.5 GB).
- 🔴 The script decodes audio with the system **ffmpeg**, not PyAV: PyAV 19 dropped `metadata_errors`, and
  faster-whisper's own reader failed every file with "unexpected keyword argument".
- 🔴 **The spare FROZE at 22:35 on 13 Dec 2026** (no log line for 9 min, not even the 1-minute Wi-Fi timer; it
  restarted at 22:44:51; Wi-Fi to the router was 0% lost at 22:35) the moment Whisper started on all 8 cores while the
  dev server held 2 GB and 1.6 GB of swap was in use. No OOM line: memory thrash froze it before the killer fired.
  Since then the wrapper refuses under 2,500 MB free, runs Whisper with `--threads 4` at `nice 10` inside
  `systemd-run --user --scope -p MemoryMax=2500M -p MemorySwapMax=0` (exit 137 = capped, spare fine), and removes
  its job folder in a `finally`. Re-test 23:22: 101 s video in 36 s, output byte-identical to the direct run.
- 🔴 After that restart `phoenix-dev` stays OFF and `localhost:3000` does not answer — that is HIS decision, not a fault:
  11 Dec 2026 12:15 Cairo, "close phx dev for now and use home sprae for what we are doing dedicatingly" (task
  "Phoenix Spare Dev Server Follows" Disabled, `phoenix-dev` disabled). **He turned it back ON 13 Dec 2026 ~23:50
  ("Turn dev server on"):** task re-enabled, `phoenix-dev` + nightly/page-check/role-check timers enabled; at 23:51 it
  moved to e1b0f7dae = production. **Then OFF again ~00:05 14 Dec 2026 ("stop dev"):** task Disabled, `phoenix-dev` +
  the three timers disabled — the 11 Dec state. Turn it on again only on his word.
- A Whisper job started by hand outside the wrapper (e.g. `~/phoenix/speech/sfe-job/words.py`, 2.5 GB, 23:47 13 Dec)
  has NO memory cap — run it inside the same `systemd-run --user --scope -p MemoryMax=2500M -p MemorySwapMax=0`.
- 🔴 **It froze AGAIN on 14 Dec 2026 ~01:25 Cairo** — a hand-run second-opinion job (turbo then medium, `cpu_threads=7`,
  no `nice`, `MemoryMax=4G` but NO `MemorySwapMax=0`): ssh connected but timed out at the banner, pings half lost.
  The same models had run cleanly an hour earlier as `run-w4.sh` (`nice 10`, `MemoryMax=4000M`, `MemorySwapMax=0`, a
  1-second watchdog stopping the scope under 450 MB free). **A hand-run Whisper job on the spare ALWAYS gets all three:
  `MemorySwapMax=0`, `nice 10`, and a watchdog (or `--threads 4`).** Swap allowed = the cgroup pages instead of being
  killed, and the whole spare thrashes. That freeze took the spare OFF the network entirely (no ARP answer); it
  needed the owner at its keyboard (restart, ~01:44).
- 🔴 **`loginctl enable-linger phoenix` is ON since 14 Dec 2026 01:47** — without it the user manager stops when the
  last ssh session ends and kills every `systemd-run --user --scope` job started from a detached script.
- Whisper mishears some Egyptian words (صيدريات = صيدليات, مثل النكة = متلنّكة) — read for meaning.

Also installed on the spare the same day, mirroring production's Dockerfile: Google Chrome (`/usr/bin/google-chrome`,
found by `resolveChromiumPath`), Noto fonts + the repo's `50-phoenix-arabic.conf` + a spare-only
`60-phoenix-arabic-prefer.conf` (Arabic falls to Noto Sans Arabic, not FreeSerif), ffmpeg with libx264, poppler,
qpdf, ripgrep, pip/venv/pipx, Railway CLI 5.81.1. Log: `~/phoenix/tools-install.log`.

🔴 `spare.ps1 -File` read scripts as ANSI and garbled every Arabic letter until 13 Dec 2026 (now `-Encoding UTF8`).
See [[spare-laptop]].
