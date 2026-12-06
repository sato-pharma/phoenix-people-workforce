<#
.SYNOPSIS
  Keeps the OFFICE spare's dev server on production's version, its packages complete and the server running (owner,
  2026-12-06: the office PC "used as a spare in the office"). The Windows twin of the home spare's follow job
  (spare-follow-production.ps1.bak-20261120-windows), without the browser guard: the office spare runs no browser jobs.
  GOLDEN RULE (owner, 2026-11-07 05:30): "local dev is always always always pointing to production never staging" - every
  run checks the office spare's .env.local names the production project and never the staging one (logged LOUDLY).

  Every 10 minutes from the "Phoenix Office Spare Follows" task on this laptop. A run with nothing to do touches nothing,
  and a run while the office PC is not reachable (this laptop at home, the PC off) exits quietly: the office PC is
  reachable only from the office network, so "not answering" is the normal state outside the office and is not logged.
    1. starts the dev server when it is not running (after a power cut or a restart), unless <root>\no-dev-server.txt
       says this PC is for tests only;
    2. keeps <root>\dev-server-run.ps1 equal to office-spare-dev-server-run.ps1 beside this file;
    3. moves the checkout to production's /api/healthz revision, sending only the commits it lacks as a git bundle;
    4. reinstalls the packages when the lockfile changed or the install is incomplete (pnpm's own lock copy is compared),
       one retry, output in <root>\last-install.log.
  🔴 Never touches the fingerprint agent on that PC (C:\Phoenix-Attendance-Agent, port 8787, its tasks).
  Log: ~/.claude/logs/office-spare.log
#>
$ErrorActionPreference = 'Continue'
$S = $PSScriptRoot
$repo = 'F:\Phoenix Workforce\phoenix-workforce'
$log = Join-Path $env:USERPROFILE '.claude\logs\office-spare.log'
function Log($m) { $l = '{0} follow: {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $m; Write-Output $l; Add-Content -LiteralPath $log -Value $l -Encoding utf8 }
# ONE COPY AT A TIME (6 Dec 2026): the 10-minute task, the setup step and a hand run must never install packages on the
# office PC at the same time. A second copy leaves at once; the copy that holds the lock finishes the job.
$one = New-Object System.Threading.Mutex($false, 'LocalPhoenixOfficeSpareFollow')
$mine = $false; try { $mine = $one.WaitOne(0) } catch [System.Threading.AbandonedMutexException] { $mine = $true }
if (-not $mine) { Write-Output 'another follow run is going - this copy leaves it to finish'; exit 0 }
$user = "$(Get-Content -LiteralPath "$S\office-spare-user.txt" -ErrorAction SilentlyContinue | Select-Object -First 1)".Trim()
if (-not $user) { exit 0 }   # not set up yet - office-spare-finish.ps1 does the first install
$root = "$(Get-Content -LiteralPath "$S\office-spare-root.txt" -ErrorAction SilentlyContinue | Select-Object -First 1)".Trim(); if (-not $root) { $root = 'C:\PhoenixSpare' }
$rootFwd = $root -replace '\\', '/'
$addr ="$(& "$S\spare-address.ps1" -HostAlias phoenix-office-spare -AddressFile office-spare-address.txt -UserFile office-spare-user.txt | Select-Object -Last 1)".Trim()
if ($LASTEXITCODE -ne 0) { exit 0 }   # not on the office network, or the PC is off: normal, not logged
$key = Join-Path $env:USERPROFILE '.ssh\phoenix_spare_ed25519'
$scpExe = "$env:SystemRoot\System32\OpenSSH\scp.exe"
$sshOpts = @('-o', 'BatchMode=yes', '-o', 'ConnectTimeout=20', '-o', 'LogLevel=ERROR', '-o', 'HostKeyAlias=phoenix-office-spare', '-o', 'StrictHostKeyChecking=yes', '-i', $key)
$dest = "${user}@${addr}"
function OS([string]$cmd) { @(& "$S\office-spare.ps1" -Command $cmd -ConnectTimeout 20 -Address $addr) }

# 1. The dev server runs, unless this PC is for tests only, a pnpm install is running, or the packages are incomplete.
$srv = "$(OS '$t = Get-ScheduledTask -TaskName "Phoenix Spare Dev Server" -ErrorAction SilentlyContinue; if (Test-Path "$PHX\no-dev-server.txt") { "SRV tests-only" } elseif (-not $t) { "SRV no-task" } elseif (Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue) { "SRV up" } elseif (Get-CimInstance Win32_Process -Filter "Name=''node.exe''" | Where-Object { $_.CommandLine -match "pnpm.*install" }) { "SRV installing" } elseif (-not (Test-Path "$PHX\phoenix-workforce\node_modules\.bin\next.cmd")) { "SRV no-packages" } elseif ($t.State -eq "Running") { "SRV starting" } else { Start-ScheduledTask -TaskName "Phoenix Spare Dev Server"; "SRV started" }' | Where-Object { "$_" -like 'SRV *' } | Select-Object -First 1)"
if (-not $srv) { Log "the office PC answers port 22 at $addr but the sign-in failed"; exit 1 }
if ($srv -eq 'SRV started') { Log 'the dev server was not running on the office PC (a restart or a power cut) - started it' }

# 2. The run script is the current one (applies at the next dev server start; nothing is restarted for it).
$runSrc = Join-Path $S 'office-spare-dev-server-run.ps1'
$runHash = (Get-FileHash -LiteralPath $runSrc -Algorithm SHA256).Hash
$runNow = "$(OS '"RUN " + $(if (Test-Path "$PHX\dev-server-run.ps1") { (Get-FileHash "$PHX\dev-server-run.ps1" -Algorithm SHA256).Hash } else { "none" })' | Where-Object { "$_" -like 'RUN *' } | Select-Object -First 1)".Trim()
if ($runNow -and $runNow -ne "RUN $runHash") {
  & $scpExe @sshOpts $runSrc "${dest}:$rootFwd/dev-server-run.ps1"
  Log $(if ($LASTEXITCODE) { 'the dev server run script on the office PC is old and could not be sent' } else { 'sent the current dev server run script; it applies at the next dev server start' })
}

# 3. Production's version.
$rev = $null; $err = $null
foreach ($try in 1..3) {
  try { $rev = (Invoke-RestMethod 'https://phoenix-hr.satopharma.com/api/healthz' -TimeoutSec 15).revision; break } catch { $err = $_.Exception.Message; Start-Sleep 2 }
}
if ($rev -notmatch '^[0-9a-f]{40}$') { Log "production gave no revision after 3 tries ($err$rev)"; exit 1 }

$answer = OS '$e = Get-Content "$PHX\phoenix-workforce\.env.local" -Raw -ErrorAction SilentlyContinue; if (-not $e) { "ENV missing" } elseif ($e -match "cifwmndunmlxjhyjugxa") { "ENV STAGING" } elseif ($e -match "ozucdzovmcqvepbozvqf") { "ENV production" } else { "ENV unknown" }; Set-Location "$PHX\phoenix-workforce"; if ((Test-Path node_modules\.bin\next.cmd) -and (Test-Path node_modules\.pnpm\lock.yaml) -and ((Get-FileHash pnpm-lock.yaml).Hash -eq (Get-FileHash node_modules\.pnpm\lock.yaml).Hash)) { "PKG complete" } else { "PKG broken" }; "HEAD " + (git rev-parse HEAD)'
$envVerdict = "$($answer | Where-Object { "$_" -like 'ENV *' } | Select-Object -First 1)"
if ($envVerdict -and $envVerdict -ne 'ENV production') { Log "GOLDEN RULE BROKEN: the office spare's .env.local reads '$($envVerdict.Substring(4))', not production - office-spare-finish.ps1 sends this laptop's" }
$pkgVerdict = "$($answer | Where-Object { "$_" -like 'PKG *' } | Select-Object -First 1)"
$now = ("$($answer | Where-Object { "$_" -like 'HEAD *' } | Select-Object -First 1)     ").Substring(5).Trim()
if ($now -eq $rev -and $pkgVerdict -eq 'PKG complete') { exit 0 }

git -C $repo cat-file -e "$rev^{commit}" 2>$null
if ($LASTEXITCODE) { git -C $repo fetch -q origin main 2>$null; git -C $repo cat-file -e "$rev^{commit}" 2>$null }
if ($LASTEXITCODE) { Log "this laptop does not have production's commit $rev yet"; exit 1 }

# 🔴 Each remote command is built in a variable FIRST: written inline as "$(OS "... `"...`" ...")", Windows PowerShell 5.1
# ends the inner string at its first escaped quote, so the PC was sent just "git -C" (6 Dec 2026 08:19-08:23: three runs
# read that as "it lacks the commit" and tried to send an empty bundle).
$hasCmd = "git -C `"`$PHX\phoenix-workforce`" cat-file -e '$rev^{commit}' 2>`$null; 'HAS ' + `$LASTEXITCODE"
$has = "$(OS $hasCmd | Where-Object { "$_" -like 'HAS *' } | Select-Object -First 1)"
# No answer is "ask again next run", never "it lacks the commit".
if (-not $has) { Log "the office PC did not answer whether it has production's commit $($rev.Substring(0, 9)) - next run"; exit 1 }
if ($has -ne 'HAS 0') {
  $base = "$(OS 'git -C "$PHX\phoenix-workforce" rev-parse HEAD' | Select-Object -Last 1)".Trim()
  if ($base -notmatch '^[0-9a-f]{40}$') { Log "the office PC did not say which commit it is on ($base) - next run"; exit 1 }
  $tmp = Join-Path $env:TEMP "office-follow-$PID"; New-Item -ItemType Directory -Force $tmp | Out-Null
  git -C $repo update-ref refs/spare-send/production $rev
  git -C $repo -c pack.threads=1 -c pack.windowMemory=256m bundle create "$tmp\prod.bundle" "$base..refs/spare-send/production" 2>$null | Out-Null
  git -C $repo update-ref -d refs/spare-send/production
  & $scpExe @sshOpts "$tmp\prod.bundle" "${dest}:$rootFwd/inbox/prod.bundle"
  $sent = $LASTEXITCODE
  Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
  if ($sent) { Log "could not send production's commit $($rev.Substring(0, 9)) to the office PC"; exit 1 }
  $fetchCmd = "git -C `"`$PHX\phoenix-workforce`" fetch -q `"`$PHX\inbox\prod.bundle`" '+refs/spare-send/production:refs/spare/production' 2>&1 | Out-Null; `$c = `$LASTEXITCODE; Remove-Item `"`$PHX\inbox\prod.bundle`" -ErrorAction SilentlyContinue; 'FETCH ' + `$c"
  $f = "$(OS $fetchCmd | Where-Object { "$_" -like 'FETCH *' } | Select-Object -First 1)"
  if ($f -ne 'FETCH 0') { Log "the office PC could not take production's commit $($rev.Substring(0, 9)) ($f)"; exit 1 }
}

$remote = @"
`$ErrorActionPreference = 'Continue'
Set-Location "`$PHX\phoenix-workforce"
`$lockChanged = [bool](git diff --name-only HEAD $rev -- pnpm-lock.yaml)
git -c core.fsmonitor=false checkout -q -f --detach $rev 2>&1 | Out-Null
if (`$LASTEXITCODE) { 'checkout failed'; exit 1 }
git update-ref refs/spare/base $rev
function Test-Packages { (Test-Path node_modules\.bin\next.cmd) -and (Test-Path node_modules\.pnpm\lock.yaml) -and ((Get-FileHash pnpm-lock.yaml).Hash -eq (Get-FileHash node_modules\.pnpm\lock.yaml).Hash) }
`$broken = -not (Test-Packages)
if (`$lockChanged -or `$broken) {
  if (`$broken -and -not `$lockChanged) { 'packages were INCOMPLETE - installing' }
  Stop-ScheduledTask -TaskName 'Phoenix Spare Dev Server' -ErrorAction SilentlyContinue
  Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { `$_.CommandLine -match 'phoenix-workforce' -and `$_.CommandLine -match 'dev-server|next' } | ForEach-Object { Stop-Process -Id `$_.ProcessId -Force -ErrorAction SilentlyContinue }
  `$env:CI = 'true'
  `$ok = `$false
  foreach (`$try in 1, 2) {
    # pnpm trusts its own state files over a half-linked tree (home spare, 11 Nov): a repair, and every second try,
    # removes all three so pnpm relinks everything.
    if (`$try -eq 2 -or (`$broken -and -not `$lockChanged)) { Remove-Item node_modules\.pnpm-workspace-state*.json, node_modules\.modules.yaml, node_modules\.pnpm\lock.yaml -Force -ErrorAction SilentlyContinue }
    `$il = Join-Path `$PHX 'last-install.log'   # the folder never holds a space (C:\PhoenixSpare or <disk>:\PhoenixSpare)
    cmd /c "pnpm.cmd install --frozen-lockfile --reporter=append-only > `$il 2>&1"
    `$code = `$LASTEXITCODE
    if (`$code -eq 0 -and (Test-Packages)) { `$ok = `$true; break }
    "install try `$try failed (exit `$code): " + ((Get-Content "`$PHX\last-install.log" -Tail 3 | Where-Object { `$_.Trim() }) -join ' / ')
    if (`$try -eq 1) { Start-Sleep 60 }
  }
  if (-not (Test-Path "`$PHX\no-dev-server.txt")) { Start-ScheduledTask -TaskName 'Phoenix Spare Dev Server' -ErrorAction SilentlyContinue }
  if (`$ok) { 'packages installed and verified complete' } else { 'INSTALL FAILED - packages are incomplete; output in last-install.log; the next run retries' }
}
'now at ' + (git log -1 --format='%h %s')
"@
$out = OS $remote
$verb = if ($now -eq $rev) { "packages repaired at $($rev.Substring(0, 9))" } else { "moved $(if ($now) { $now.Substring(0, [Math]::Min(9, $now.Length)) } else { 'nothing' }) -> $($rev.Substring(0, 9))" }
Log ("{0}: {1}" -f $verb, (($out | Where-Object { $_ }) -join ' | '))
