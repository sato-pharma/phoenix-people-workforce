<#
.SYNOPSIS
  Puts the spare's self-heal (spare-self-heal.sh beside this file) on the spare, and keeps it current - with nobody at the
  spare's keyboard. Owner, 18 Dec 2026 ~18:06 Cairo: "you automate doing this."
  Called at the start of every run of spare-follow-production.ps1 (the 10-minute task "Phoenix Spare Dev Server Follows"),
  so the moment the spare answers SSH again - after a freeze, a power cut, a restart - it is installed within 10 minutes.
  A run where the spare's copy already matches touches nothing (one short SSH read).
  Log: ~/.claude/logs/spare-self-heal.log. By hand: & ~/.claude/scripts/spare-self-heal-ensure.ps1
#>
$ErrorActionPreference = 'Continue'
$src = Join-Path $PSScriptRoot 'spare-self-heal.sh'
$log = Join-Path $env:USERPROFILE '.claude\logs\spare-self-heal.log'
function Log($m) { $l = '{0} {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $m; Write-Output $l; Add-Content -LiteralPath $log -Value $l -Encoding utf8 }
if (-not (Test-Path -LiteralPath $src)) { Log "missing $src"; exit 1 }
$key = Join-Path $env:USERPROFILE '.ssh\phoenix_spare_ed25519'
$spareUser = "$(Get-Content -LiteralPath (Join-Path $PSScriptRoot 'spare-user.txt') -ErrorAction SilentlyContinue | Select-Object -First 1)".Trim(); if (-not $spareUser) { $spareUser = 'phoenix' }
$spare = "$spareUser@" + "$(& "$PSScriptRoot\spare-address.ps1" | Select-Object -Last 1)".Trim()
$scpExe = "$env:SystemRoot\System32\OpenSSH\scp.exe"
$sshOpts = @('-o', 'BatchMode=yes', '-o', 'ConnectTimeout=20', '-o', 'ServerAliveInterval=15', '-o', 'ServerAliveCountMax=4', '-o', 'LogLevel=ERROR', '-i', $key)
function Spare([string]$cmd) { & "$PSScriptRoot\spare.ps1" -Command $cmd -ConnectTimeout 20 -MaxSeconds 120 }   # a limit on every call (23 Dec 2026): this runs first in the 10-minute update of localhost

# The spare keeps the installer with LF endings, so compare against this file with any CR removed.
$text = [IO.File]::ReadAllText($src) -replace "`r", ''
$want = [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($text))).Replace('-', '').ToLower()
$now = "$(@(Spare 'echo "HEAL $(sha256sum /usr/local/lib/phoenix-self-heal/install.sh 2>/dev/null | cut -d" " -f1)"') | Where-Object { "$_" -like 'HEAL*' } | Select-Object -First 1)".Trim()
if (-not $now) { exit 0 }                       # the spare did not answer: the next 10-minute run tries again, nothing to log
if ($now -eq "HEAL $want") { exit 0 }           # current

& "$PSScriptRoot\spare-run-limited.ps1" -Exe $scpExe -Arguments ($sshOpts + @($src, "${spare}:/tmp/phoenix-self-heal.sh")) -MaxSeconds 60
if ($LASTEXITCODE) { Log 'the self-heal is missing or old on the spare and could not be sent'; exit 1 }
$out = @(Spare 'sed -i "s/\r$//" /tmp/phoenix-self-heal.sh && sudo -n bash /tmp/phoenix-self-heal.sh 2>&1; rm -f /tmp/phoenix-self-heal.sh')
foreach ($l in $out) { if ("$l".Trim()) { Log "spare: $l" } }
if (($out -join "`n") -match "INSTALLED $want") { Log "self-heal installed on the spare ($($want.Substring(0, 12)))"; exit 0 }
Log 'self-heal install did not confirm (see the lines above); the next 10-minute run tries again'
exit 1
