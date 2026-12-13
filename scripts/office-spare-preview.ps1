<#
.SYNOPSIS
  The OFFICE spare's pull request preview — the Windows twin of spare-preview.ps1's home (Ubuntu) route (owner,
  2026-12-13: "see whats the issue in the office spare and fix", when "Preview 1090" failed because the home spare was
  off the Wi-Fi and the office spare was serving localhost:3000). spare-preview.ps1 sends a preview here by itself when
  the home spare does not answer and the office one does; call it directly only to force the office spare.

    & ~/.claude/scripts/office-spare-preview.ps1 1090             # preview pull request 1090 for 2 hours
    & ~/.claude/scripts/office-spare-preview.ps1 1090 -Hours 4
    & ~/.claude/scripts/office-spare-preview.ps1 status
    & ~/.claude/scripts/office-spare-preview.ps1 stop

  🔴 ONLY ON THE OWNER'S OWN WORD ("preview 1090"), as on the home spare.
  🔴 PREVIEW REPLACES LIVE (owner, 2026-11-27): the office PC has 7.6 GB like the home spare, so the live dev server on
  3000 is paused (no-dev-server.txt, which office-spare-follow-production.ps1 honours) and comes back when the preview
  ends, however it ends — the "Phoenix Spare Preview End" task at the time limit, `stop`, or the run script's own exit.
  🔴 THE DATABASE IS PRODUCTION'S (the live checkout's .env.local): anything done in a preview is real.
  🔴 THE FINGERPRINT AGENT ON THAT PC IS NOT OURS TO TOUCH (office-spare.ps1) — nothing here goes near it.

  HOW: the files are the live checkout's commit exactly (git archive into C:\PhoenixSpare\preview) plus the pull
  request's difference, sent from this laptop as one patch — the office PC has no GitHub remote. Packages are the live
  checkout's own, by a junction, so a pull request that changes package.json or the lockfile is refused rather than run
  on the wrong packages. localhost:3001 on this laptop reaches it through spare-tunnel.ps1, which forwards 3001 to
  whichever spare it is connected to.
#>
param([Parameter(Position = 0)][string]$Pr = 'status', [double]$Hours = 2)
$ErrorActionPreference = 'Continue'
$repo = 'F:\Phoenix Workforce\phoenix-workforce'
$gh = 'sato-pharma/phoenix-people-workforce'
$log = Join-Path $env:USERPROFILE '.claude\logs\spare-preview.log'
function Log($m) { $l = '{0} [office] {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $m; Write-Output $l; Add-Content -LiteralPath $log -Value $l -Encoding utf8 }
function OS([string]$cmd) { & "$PSScriptRoot\office-spare.ps1" -Command $cmd -ConnectTimeout 15 }
function Cairo([long]$epoch) { [TimeZoneInfo]::ConvertTimeBySystemTimeZoneId([DateTimeOffset]::FromUnixTimeSeconds($epoch), 'Egypt Standard Time').ToString('HH:mm') }

# The end of a preview, the same whichever way it ends: stop the preview's node, let the live server start again.
$endScript = @'
$ErrorActionPreference = 'Continue'
$root = $PSScriptRoot
$ids = @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -match 'PhoenixSpare\\preview\\' -or $_.CommandLine -match '--port 3001' } | ForEach-Object { $_.ProcessId })
$ids += @(Get-NetTCPConnection -LocalPort 3001 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { $_.OwningProcess })
$ids | Where-Object { $_ } | Sort-Object -Unique | ForEach-Object { taskkill /PID $_ /T /F 2>$null | Out-Null }
$m = Join-Path $root 'no-dev-server.txt'
if ((Test-Path $m) -and ((Get-Content $m -Raw) -match '^preview ')) { Remove-Item $m -Force }
Remove-Item (Join-Path $root 'preview-info.txt') -Force -ErrorAction SilentlyContinue
if (-not (Test-Path $m)) { Start-ScheduledTask -TaskName 'Phoenix Spare Dev Server' }
Add-Content (Join-Path $root 'preview-end.log') ('{0} preview ended, live server started' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'))
# Last: when the run task itself called this, stopping that task ends this script too.
Stop-ScheduledTask -TaskName 'Phoenix Spare Preview' -ErrorAction SilentlyContinue
'@

# The preview's own run: port 3001, below normal priority, and the end script when the server exits on its own.
$runScript = @'
$env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User') + ';' + $env:APPDATA + '\npm'
$root = $PSScriptRoot
Set-Location (Join-Path $root 'preview')
$heap = "$(Get-Content (Join-Path $root 'dev-heap-mb.txt') -ErrorAction SilentlyContinue | Select-Object -First 1)".Trim()
$env:PHOENIX_DEV_HEAP_MB = $(if ($heap -match '^\d{4}$') { $heap } else { '3072' })
$env:PHOENIX_DEV_PAGES_KEPT = '6'
$node = Start-Process node -ArgumentList 'scripts\dev-server.mjs', '--port', '3001', '--lean' -NoNewWindow -PassThru -RedirectStandardOutput (Join-Path $root 'preview.log') -RedirectStandardError (Join-Path $root 'preview.err.log')
while (-not $node.HasExited) {
  Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -match 'PhoenixSpare\\preview\\' -or $_.CommandLine -match '--port 3001' } |
    ForEach-Object { try { $p = Get-Process -Id $_.ProcessId -ErrorAction Stop; if ($p.PriorityClass -ne 'BelowNormal') { $p.PriorityClass = 'BelowNormal' } } catch { } }
  Start-Sleep 20
}
& (Join-Path $root 'preview-end.ps1')
'@

function Show-Status {
  $s = "$(OS '$i = Get-Content $PHX\preview-info.txt -ErrorAction SilentlyContinue; $p = [bool](Get-NetTCPConnection -LocalPort 3001 -State Listen -ErrorAction SilentlyContinue); $l = [bool](Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue); "ST|$p|$l|$($i -join "|")"' | Where-Object { "$_" -like 'ST|*' } | Select-Object -First 1)"
  $f = $s -split '\|'
  if ($f.Count -ge 6 -and $f[3]) {
    $up = if ($f[1] -eq 'True') { 'answering' } else { 'starting' }
    Write-Output ("localhost:3001 is showing PULL REQUEST {0} ({1}) on the OFFICE spare, commit {2}, {3}, until {4} Cairo; localhost:3000 (live) is paused until it ends." -f $f[3], $f[6], $f[4].Substring(0, 9), $up, (Cairo ([long]$f[5])))
  } elseif ($f.Count -ge 3 -and $f[2] -eq 'True') { Write-Output 'The office spare is showing the LIVE version on localhost:3000. No preview is running.' }
  else { Write-Output 'Neither the live dev server nor a preview is answering on the office spare (it may be starting).' }
}

if ($Pr -eq 'status') { Show-Status; exit 0 }
if ($Pr -eq 'stop') {
  $o = OS '$had = Test-Path $PHX\preview-info.txt; if (Test-Path $PHX\preview-end.ps1) { & $PHX\preview-end.ps1 }; "STOP $had"'
  if ("$o" -match 'STOP True') { Log 'preview stopped; localhost:3001 is closed and the live version on localhost:3000 is starting again (ready in a few minutes)' } else { Write-Output 'No preview was running on the office spare; localhost:3000 is the live version.' }
  exit 0
}
if ($Pr -notmatch '^\d{1,6}$') { throw "Give a pull request number, 'status' or 'stop' (got '$Pr'). The office spare does not show earlier versions of main." }
$secs = [int][math]::Round($Hours * 3600); if ($secs -lt 600 -or $secs -gt 12 * 3600) { throw '-Hours must be between 0.17 and 12.' }

# 1. The live checkout's commit on the office spare.
$base = "$(OS 'git -C $PHX\phoenix-workforce rev-parse HEAD' | Select-Object -Last 1)".Trim()
if ($base -notmatch '^[0-9a-f]{40}$') { throw "the office spare did not answer ($base)" }
git -C $repo cat-file -e "$base^{commit}" 2>$null
if ($LASTEXITCODE) { git -C $repo fetch -q origin main 2>$null; git -C $repo cat-file -e "$base^{commit}" 2>$null }
if ($LASTEXITCODE) { throw "this laptop does not have the office spare's commit $base" }

# 2. The pull request: its difference from the live commit, as one patch.
$p = gh pr view $Pr --repo $gh --json number,title,state,headRefOid,files | ConvertFrom-Json
if (-not $p) { throw "could not read pull request $Pr" }
if ($p.state -ne 'OPEN') { throw "pull request $Pr is $($p.state), not open - a merged one is already on localhost:3000 as the live version" }
$sha = $p.headRefOid; $title = "$($p.title)"; $files = @($p.files)
$pkg = @($files | Where-Object { $_.path -in @('package.json', 'pnpm-lock.yaml') })
if ($pkg.Count) { throw "pull request $Pr changes $(($pkg | ForEach-Object path) -join ' and '); the office preview runs on the live checkout's packages, so it cannot show it - use the home spare" }
git -C $repo fetch -q origin "+refs/pull/$Pr/head:refs/spare-send/preview" 2>$null
$got = (git -C $repo rev-parse refs/spare-send/preview 2>$null | Select-Object -First 1)
git -C $repo update-ref -d refs/spare-send/preview 2>$null
if ($got -ne $sha) { throw "fetched $got for pull request $Pr, but GitHub says its head is $sha - try again in a minute" }
$behind = [int](git -C $repo rev-list --count "$sha..$base" 2>$null)
$tmp = Join-Path $env:TEMP "office-preview-$PID"; New-Item -ItemType Directory -Force $tmp | Out-Null
$patch = Join-Path $tmp 'preview.patch'
cmd /c "git -C `"$repo`" diff --binary --full-index $base $sha > `"$patch`""
if ($LASTEXITCODE) { Remove-Item -Recurse -Force $tmp; throw 'could not make the patch' }

# 3. Send the patch and the two scripts.
$user = "$(Get-Content -LiteralPath (Join-Path $PSScriptRoot 'office-spare-user.txt') | Select-Object -First 1)".Trim()
$addr = "$(& "$PSScriptRoot\spare-address.ps1" -HostAlias phoenix-office-spare -AddressFile office-spare-address.txt -UserFile office-spare-user.txt | Select-Object -Last 1)".Trim()
$root = "$(Get-Content -LiteralPath (Join-Path $PSScriptRoot 'office-spare-root.txt') -ErrorAction SilentlyContinue | Select-Object -First 1)".Trim(); if (-not $root) { $root = 'C:\PhoenixSpare' }
[IO.File]::WriteAllText((Join-Path $tmp 'preview-run.ps1'), $runScript, (New-Object Text.UTF8Encoding $true))
[IO.File]::WriteAllText((Join-Path $tmp 'preview-end.ps1'), $endScript, (New-Object Text.UTF8Encoding $true))
$key = Join-Path $env:USERPROFILE '.ssh\phoenix_spare_ed25519'
$dest = '/' + ($root -replace '\\', '/') + '/inbox/'
& "$env:SystemRoot\System32\OpenSSH\scp.exe" -q -o BatchMode=yes -o ConnectTimeout=15 -o LogLevel=ERROR -o HostKeyAlias=phoenix-office-spare -o StrictHostKeyChecking=yes -i $key $patch (Join-Path $tmp 'preview-run.ps1') (Join-Path $tmp 'preview-end.ps1') "${user}@${addr}:$dest"
$sent = $LASTEXITCODE
Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
if ($sent) { throw 'could not send the patch to the office spare' }

# 4. Build the preview folder and start it.
$ends = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds() + $secs
$endsLocal = [DateTimeOffset]::FromUnixTimeSeconds($ends).ToLocalTime().ToString('yyyy-MM-ddTHH:mm:ss')
$titleClean = ($title -replace '[|\r\n]', ' ')
$remote = @'
$ErrorActionPreference = 'Continue'
$BASE = '__BASE__'; $SHA = '__SHA__'; $PR = '__PR__'
$live = "$PHX\phoenix-workforce"; $dir = "$PHX\preview"; $inbox = "$PHX\inbox"
function Fail($m) { "PREVIEW-FAIL $m"; if (Test-Path "$PHX\preview-end.ps1") { & "$PHX\preview-end.ps1" | Out-Null }; exit 1 }
git -C $live cat-file -e "$BASE^{commit}" 2>$null; if ($LASTEXITCODE) { Fail 'the office spare no longer has its base commit' }
Move-Item -Force "$inbox\preview-run.ps1" "$PHX\preview-run.ps1"; Move-Item -Force "$inbox\preview-end.ps1" "$PHX\preview-end.ps1"
# A preview already running ends first (its node, its port) - without starting the live server in between.
# Its watcher loop goes FIRST: left alive, it saw its node exit and ran the end script, which started live 20 s later
# and made the new preview refuse to start beside it (13 Dec 2026, re-running 1090 on a new commit).
Stop-ScheduledTask -TaskName 'Phoenix Spare Preview' -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -match 'preview-run\.ps1' } | ForEach-Object { taskkill /PID $_.ProcessId /T /F 2>$null | Out-Null }
$old = @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -match 'PhoenixSpare\\preview\\' -or $_.CommandLine -match '--port 3001' } | ForEach-Object { $_.ProcessId })
$old += @(Get-NetTCPConnection -LocalPort 3001 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { $_.OwningProcess })
$old | Where-Object { $_ } | Sort-Object -Unique | ForEach-Object { taskkill /PID $_ /T /F 2>$null | Out-Null }
# PREVIEW REPLACES LIVE: the follow task leaves the live server off while this marker says "preview".
Set-Content "$PHX\no-dev-server.txt" "preview $PR" -Encoding ascii
Stop-ScheduledTask -TaskName 'Phoenix Spare Dev Server' -ErrorAction SilentlyContinue
$ids = @(Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { $_.OwningProcess })
$ids += @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -match 'dev-server\.mjs.*--port 3000' } | ForEach-Object { $_.ProcessId })
$ids | Where-Object { $_ } | Sort-Object -Unique | ForEach-Object { taskkill /PID $_ /T /F 2>$null | Out-Null }
# The folder: the junction comes off FIRST, so removing the folder can never reach the live checkout's packages.
if (Test-Path "$dir\node_modules") { cmd /c rmdir "$dir\node_modules" 2>$null | Out-Null }
if (Test-Path "$dir\node_modules") { Fail 'the old preview folder''s packages link would not come off; nothing was removed' }
if (Test-Path $dir) { Remove-Item -Recurse -Force $dir -ErrorAction SilentlyContinue }
New-Item -ItemType Directory -Force $dir | Out-Null
git -C $live archive -o "$inbox\preview-base.tar" $BASE; if ($LASTEXITCODE) { Fail 'could not copy the live files' }
tar -xf "$inbox\preview-base.tar" -C $dir; if ($LASTEXITCODE) { Fail 'could not unpack the live files' }
Remove-Item "$inbox\preview-base.tar" -Force
if ((Get-Item "$inbox\preview.patch").Length -gt 0) {
  Push-Location $dir; $out = git apply --whitespace=nowarn "$inbox\preview.patch" 2>&1; $code = $LASTEXITCODE; Pop-Location
  if ($code) { Fail "the pull request did not apply: $out" }
}
Remove-Item "$inbox\preview.patch" -Force
cmd /c mklink /J "$dir\node_modules" "$live\node_modules" | Out-Null
if (-not (Test-Path "$dir\node_modules\.bin\next.cmd")) { Fail 'could not link the live checkout''s packages' }
Copy-Item "$live\.env.local" "$dir\.env.local" -Force
Set-Content "$PHX\preview-info.txt" "__INFO__" -Encoding utf8
# The two tasks, as the live server's own: S4U, so they run with nobody signed in to the office PC.
$who = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType S4U -RunLevel Limited
$set = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 13) -MultipleInstances IgnoreNew
foreach ($t in @(@{ n = 'Phoenix Spare Preview'; f = 'preview-run.ps1'; at = (Get-Date).AddYears(5) }, @{ n = 'Phoenix Spare Preview End'; f = 'preview-end.ps1'; at = [datetime]'__ENDS__' })) {
  $act = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument "--headless powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File $PHX\$($t.f)"
  Register-ScheduledTask -TaskName $t.n -Action $act -Principal $who -Settings $set -Trigger (New-ScheduledTaskTrigger -Once -At $t.at) -Force | Out-Null
}
Start-ScheduledTask -TaskName 'Phoenix Spare Preview'
'PREVIEW-STARTED'
'@
$info = "$Pr|$sha|$ends|$titleClean"
$remote = $remote.Replace('__BASE__', $base).Replace('__SHA__', $sha).Replace('__PR__', $Pr).Replace('__ENDS__', $endsLocal).Replace('__INFO__', $info.Replace('"', '`"').Replace('$', '`$'))
$out = @(OS $remote)
if ("$out" -notmatch 'PREVIEW-STARTED') { Log "preview of pull request $Pr did NOT start: $(($out | Where-Object { $_ }) -join ' | ')"; exit 1 }
Log ("preview of pull request {0} ({1}) starting on the OFFICE spare, commit {2}; localhost:3001 until {3} Cairo; localhost:3000 (live) is paused until it ends" -f $Pr, $title, $sha.Substring(0, 9), (Cairo $ends))
if ($behind -gt 0) { Write-Output "note: this pull request's branch is $behind commit(s) behind the live version, so the preview lacks those newer changes." }
$mig = @($files | Where-Object { $_.path -like 'supabase/migrations/*' })
if ($mig.Count) { Write-Output "note: it carries $($mig.Count) database migration(s); a page that needs one not yet applied to production will error in the preview." }

# 5. Wait until it answers on the office PC, then on this laptop's localhost:3001.
$deadline = (Get-Date).AddMinutes(20)
while ((Get-Date) -lt $deadline) {
  Start-Sleep 15
  $w = "$(OS 'if (-not (Test-Path $PHX\preview-info.txt)) { "W dead" } else { try { if ((Invoke-WebRequest http://127.0.0.1:3001/api/healthz -UseBasicParsing -TimeoutSec 10).StatusCode -eq 200) { "W up" } else { "W wait" } } catch { "W wait" } }' | Where-Object { "$_" -like 'W *' } | Select-Object -First 1)"
  if ($w -eq 'W dead') { Log "preview of pull request $Pr STOPPED before answering. Last log lines: $((OS 'Get-Content $PHX\preview.err.log -Tail 5') -join ' | ')"; exit 1 }
  if ($w -eq 'W up') {
    $here = try { (Invoke-WebRequest http://127.0.0.1:3001/api/healthz -UseBasicParsing -TimeoutSec 20).StatusCode } catch { 0 }
    if ($here -eq 200) { Log "preview of pull request $Pr is READY on localhost:3001 until $(Cairo $ends) Cairo"; exit 0 }
    Log "preview of pull request $Pr answers on the office spare, but localhost:3001 on this laptop does not - the tunnel forwards it from its next reconnect (restart the task 'Phoenix Spare Tunnel')"; exit 2
  }
}
Log "preview of pull request $Pr did not answer in 20 minutes; read C:\PhoenixSpare\preview.err.log on the office spare"
exit 1
