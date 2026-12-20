<#
.SYNOPSIS
  Runs a POWERSHELL command on the OFFICE spare over SSH (owner, 2026-12-06: the office PC that runs the fingerprint
  sync, kept on Windows, "used as a spare in the office"). The home spare is spare.ps1 (bash, Ubuntu); this is its
  Windows twin for the office.

  The command is sent base64-encoded (-EncodedCommand), so quotes, braces and $ survive the trip. Every command starts
  with PATH read fresh from the registry (Git, Node and pnpm were installed after the remote-login service started, and
  a service keeps the PATH it started with), and with $PHX = the spare's folder (C:\PhoenixSpare unless the setup chose
  another disk; office-spare-root.txt beside this file).

  🔴 THE FINGERPRINT AGENT ON THAT PC IS NOT OURS TO TOUCH: never stop, restart or rebuild C:\Phoenix-Attendance-Agent,
  its port 8787 or its "Phoenix Attendance ..." tasks from here.

.EXAMPLE
  & ~/.claude/scripts/office-spare.ps1 'Get-Process node'
  & ~/.claude/scripts/office-spare.ps1 'git -C $PHX\phoenix-workforce log -1 --oneline'
#>
param([Parameter(Position = 0)][string]$Command, [string]$File, [int]$ConnectTimeout = 10, [string]$Address)
$ErrorActionPreference = 'Stop'
if ($File) { $Command = Get-Content -LiteralPath $File -Raw }
if (-not $Command) { throw 'Give a command or -File.' }
$ErrorActionPreference = 'Continue'   # the remote side's stderr must not abort the caller (PS 5.1)
$root = "$(Get-Content -LiteralPath (Join-Path $PSScriptRoot 'office-spare-root.txt') -ErrorAction SilentlyContinue | Select-Object -First 1)".Trim(); if (-not $root) { $root = 'C:\PhoenixSpare' }
$user = "$(Get-Content -LiteralPath (Join-Path $PSScriptRoot 'office-spare-user.txt') -ErrorAction SilentlyContinue | Select-Object -First 1)".Trim()
if (-not $user) { Write-Error 'the office spare is not set up yet (no office-spare-user.txt) - office-spare-finish.ps1 records it once the office PC has run its setup'; exit 2 }
$prefix = "`$ProgressPreference = 'SilentlyContinue'`n`$env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User') + ';' + `$env:APPDATA + '\npm'`n`$PHX = '$root'`n"
$b64 = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($prefix + $Command))
$key = Join-Path $env:USERPROFILE '.ssh\phoenix_spare_ed25519'
$addr = if ($Address) { $Address } else { "$(& "$PSScriptRoot\spare-address.ps1" -HostAlias phoenix-office-spare -AddressFile office-spare-address.txt -UserFile office-spare-user.txt | Select-Object -Last 1)".Trim() }
# Keep-alives so a silent session can never hang the caller (28 Nov 2026: one hung check held the home tunnel loop 6 h).
# The office PC's SSH login shell is PowerShell 5.1, which ends with 1 for ANY failing program unless it passes the code
# on itself: "; exit `$LASTEXITCODE" relays the command's real code (20 Dec 2026: exit 3 came back as 1, so refusals 4,
# 5 and 6 of the test runners read as a plain red).
& "$env:SystemRoot\System32\OpenSSH\ssh.exe" -o BatchMode=yes -o ConnectTimeout=$ConnectTimeout -o ServerAliveInterval=15 -o ServerAliveCountMax=4 -o LogLevel=ERROR -o HostKeyAlias=phoenix-office-spare -o StrictHostKeyChecking=yes -i $key "$user@$addr" "powershell -NoProfile -NonInteractive -OutputFormat Text -ExecutionPolicy Bypass -EncodedCommand $b64; exit `$LASTEXITCODE"
exit $LASTEXITCODE
