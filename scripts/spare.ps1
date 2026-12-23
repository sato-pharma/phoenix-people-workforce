<#
.SYNOPSIS
  Runs a BASH command on the spare laptop (ASUS VivoBook, Ubuntu Server 26.04 since 20 Nov 2026, user phoenix, 8 GB) over SSH.
  Owner, 2026-11-07: the spare laptop takes the dev server and test runs off the 16 GB main laptop.
  Owner, 2026-11-20: "put Ubuntu Server on the spare" - Windows is gone from it, so commands are bash now, not PowerShell.
  The Windows version is kept beside this file as spare.ps1.bak-20261120-windows.

  The command is sent base64-encoded and decoded on the spare, so quotes, braces and $ survive the trip intact.
  Layout on the spare: ~/phoenix/phoenix-workforce (the dev server's checkout, production's version), ~/phoenix/*.log,
  the dev server is the systemd service phoenix-dev; D: CHAOS is /mnt/chaos, E: /mnt/scripts, F: /mnt/2025, Sato Pharma /mnt/sato-pharma.
  The phoenix user has passwordless sudo.

.EXAMPLE
  & ~/.claude/scripts/spare.ps1 'systemctl status phoenix-dev --no-pager'
  & ~/.claude/scripts/spare.ps1 -File .\remote-job.sh
#>
param([Parameter(Position = 0)][string]$Command, [string]$File, [int]$ConnectTimeout = 10, [int]$MaxSeconds = 0)   # -MaxSeconds: end the call after that long (exit 124); 0 = no limit, for tests and installs
$ErrorActionPreference = 'Stop'
if ($File) { $Command = Get-Content -LiteralPath $File -Raw -Encoding UTF8 }   # UTF8: PS 5.1 reads ANSI by default and garbled every Arabic letter (13 Dec 2026)
if (-not $Command) { throw 'Give a command or -File.' }
$ErrorActionPreference = 'Continue'   # the remote side's stderr must not abort the caller (PS 5.1)
$b64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($Command.Replace("`r`n", "`n")))
$key = Join-Path $env:USERPROFILE '.ssh\phoenix_spare_ed25519'
# The address is never written here (owner, 2026-11-14): the router moves the spare, and spare-address.ps1
# finds it again by its host key. When it is not found, this is the last known address and ssh fails as before.
$addr = "$(& "$PSScriptRoot\spare-address.ps1" | Select-Object -Last 1)".Trim()
$spareUser = "$(Get-Content -LiteralPath (Join-Path $PSScriptRoot 'spare-user.txt') -ErrorAction SilentlyContinue | Select-Object -First 1)".Trim(); if (-not $spareUser) { $spareUser = 'phoenix' }
# Keep-alive (18 Dec 2026): a connection the spare stops answering now ends in about 60 s. Without it one call hung the
# 10-minute follower from 18:36, and Windows skipped every later run (the task never starts a second copy).
# -n closes ssh's own input (23 Dec 2026): with it left open Windows' ssh.exe sometimes never returns after the command has
# finished on the spare (2 of 11 against 0 of 11), and keep-alives cannot see that. -MaxSeconds is the outer limit.
$sshExe = "$env:SystemRoot\System32\OpenSSH\ssh.exe"
$sshArgs = @('-n', '-o', 'BatchMode=yes', '-o', "ConnectTimeout=$ConnectTimeout", '-o', 'ServerAliveInterval=15', '-o', 'ServerAliveCountMax=4', '-o', 'LogLevel=ERROR', '-i', $key, "$spareUser@$addr",
  "f=`$(mktemp); echo $b64 | base64 -d > `$f; bash `$f < /dev/null; c=`$?; rm -f `$f; exit `$c")
if ($MaxSeconds -gt 0) { & "$PSScriptRoot\spare-run-limited.ps1" -Exe $sshExe -Arguments $sshArgs -MaxSeconds $MaxSeconds; exit $LASTEXITCODE }
& $sshExe @sshArgs   # a file, not stdin: a command that reads input must never swallow the rest of the script
exit $LASTEXITCODE
