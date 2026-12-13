---
name: transcribe-on-the-spare-never-locally
description: "Speech-to-text (Whisper) runs on the spare laptop via spare-transcribe.ps1 — never on the 16 GB main laptop, which ran out of memory on it (13 Dec 2026)"
metadata:
  node_type: memory
  type: reference
  originSessionId: 1c5e8036-76ca-437d-adca-eeef06ba365f
  modified: 2026-12-13T20:35:42.260Z
---

Owner, 13 Dec 2026: "install all needed tools in phoenix all modules on spare laptop", after a local Whisper run
ran the main laptop out of memory while transcribing his SOS WhatsApp videos.

- **Transcribe:** `& ~/.claude/scripts/spare-transcribe.ps1 '<file>'` (`-Lang auto` for mixed speech). Copies the
  file to the spare, runs faster-whisper 1.2.1 + **Whisper medium, CPU int8** (~1 GB RAM there), writes
  `<file>.txt` and `<file>.srt` beside the original. Speed measured: 6 min of Egyptian Arabic in 3 min 22 s.
- Spare side: `~/phoenix/speech/venv` + `~/phoenix/speech/transcribe.py`; model in `~/.cache/huggingface` (1.5 GB).
- 🔴 The script decodes audio with the system **ffmpeg**, not PyAV: PyAV 19 dropped `metadata_errors`, and
  faster-whisper's own reader failed every file with "unexpected keyword argument".
- Whisper mishears some Egyptian words (صيدريات = صيدليات, مثل النكة = متلنّكة) — read for meaning.

Also installed on the spare the same day, mirroring production's Dockerfile: Google Chrome (`/usr/bin/google-chrome`,
found by `resolveChromiumPath`), Noto fonts + the repo's `50-phoenix-arabic.conf` + a spare-only
`60-phoenix-arabic-prefer.conf` (Arabic falls to Noto Sans Arabic, not FreeSerif), ffmpeg with libx264, poppler,
qpdf, ripgrep, pip/venv/pipx, Railway CLI 5.81.1. Log: `~/phoenix/tools-install.log`.

🔴 `spare.ps1 -File` read scripts as ANSI and garbled every Arabic letter until 13 Dec 2026 (now `-Encoding UTF8`).
See [[spare-laptop]].
