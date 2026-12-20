<#
.SYNOPSIS
  Sets up AEGIS on the HOME spare the first time this laptop can reach it (owner, 20 Dec 2026: "set up AEGIS on the home
  spare tonight"). Run by the task "AEGIS - Set Up On The Home Spare" every 15 minutes from 17:00 on 20 Dec 2026, windowless.

  Each run: done already -> nothing. Home spare out of reach (the laptop is not home yet) -> one log line, nothing else.
  Reachable -> aegis-home-test.ps1 sets AEGIS up there (its first run copies the history and installs the packages), then
  the WHOLE AEGIS suite runs there on a clean copy of origin/main, as the proof. Passed -> the done marker is written and
  the task removes itself. Failed -> the log says why, and the next quarter-hour tries again (at most 6 attempts that reach
  the spare, so a real fault is not run all night).
  Log: ~/.claude/logs/aegis-home-setup.log   Done: ~/.claude/logs/aegis-home-setup.done
#>
$ErrorActionPreference = 'Continue'
$S = $PSScriptRoot
$logDir = Join-Path $env:USERPROFILE '.claude\logs'; New-Item -ItemType Directory -Force $logDir | Out-Null
$log = Join-Path $logDir 'aegis-home-setup.log'; $done = Join-Path $logDir 'aegis-home-setup.done'; $tries = Join-Path $logDir 'aegis-home-setup.tries'
$taskName = 'AEGIS - Set Up On The Home Spare'
function Log([string]$m) { Add-Content -LiteralPath $log -Value ('{0:yyyy-MM-dd HH:mm} {1}' -f (Get-Date), $m) -Encoding UTF8 }
function Retire { Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue }

if (Test-Path $done) { Retire; exit 0 }
& "$S\spare-address.ps1" *> $null
if ($LASTEXITCODE -ne 0) { Log 'home spare out of reach (this laptop is not on the home network yet) - trying again in 15 minutes'; exit 0 }

$n = [int]("$(Get-Content $tries -ErrorAction SilentlyContinue)".Trim() -replace '\D', '0') + 1; Set-Content $tries $n
if ($n -gt 6) { Log 'six attempts reached the home spare and failed - stopping; the reasons are above'; Retire; exit 1 }
Log "home spare answers - attempt ${n}: setting AEGIS up there"

$repo = 'F:\AEGIS'
git -C $repo fetch -q origin 2>&1 | Out-Null
$wt = Join-Path $env:TEMP "aegis-home-setup-$PID"
git -C $repo worktree add -q --detach $wt origin/main 2>&1 | Out-Null
if (-not (Test-Path "$wt\src\lib\version.ts")) { Log 'could not make a clean copy of origin/main on this laptop - trying again later'; exit 1 }
try {
  $sha = (git -C $wt rev-parse --short HEAD).Trim()
  $out = & "$S\aegis-home-test.ps1" -Path $wt 2>&1 | ForEach-Object { "$_" }
  $code = $LASTEXITCODE
  $keep = $out | Where-Object { $_ -match 'home spare:|aegis home test:|Test Files|Tests |REFUSED|gave up|did not|could not|Node|pnpm' } | ForEach-Object { ($_ -replace '\x1b\[[0-9;]*m', '').Trim() }
  $keep | Select-Object -Last 12 | ForEach-Object { Log "  $_" }
  if ($code -eq 0) {
    Log "DONE: AEGIS is set up on the home spare and its whole suite passed there on origin/main ($sha). From now on AEGIS tests outside Cairo working hours run there."
    Set-Content $done (Get-Date -Format s); Retire; exit 0
  }
  Log "attempt $n failed (exit $code) - trying again in 15 minutes"
  exit $code
} finally {
  git -C $repo worktree remove --force $wt 2>&1 | Out-Null
}
