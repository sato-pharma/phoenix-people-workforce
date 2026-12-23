<#
.SYNOPSIS
  Finishes setting up the OFFICE spare from this laptop, with no hands (owner, 2026-12-06: "I will connect the flash memory
  ... and you automate everything"). The office PC is the one that runs the fingerprint sync; it stays Windows.

  The owner double-clicks "SETUP OFFICE SPARE" on the USB stick once on the office PC (office-spare-setup.ps1: remote login,
  key only, office network only; Git, Node.js 24, pnpm). The "Phoenix Office Spare Setup" task runs THIS every 5 minutes
  until the office spare is serving, then hands over to "Phoenix Office Spare Follows" and removes itself. Each run picks
  up where the last one stopped:
    1. FIND - an open SSH port on this laptop's network whose pre-sign-in banner carries "phx-spare=office" (the setup
       writes it, with the user name and the folder). Signs in with the spare key, and only then trusts the PC's host key,
       recorded under the alias phoenix-office-spare (known_hosts backed up once as known_hosts.bak-20261206-office).
       Trusted on first sight on the office network - the same trust the home spare's first setup had.
    2. RECORD - office-spare-address.txt, office-spare-user.txt, office-spare-root.txt, and "Host phoenix-office-spare" in
       ~/.ssh/config, so office-spare.ps1, spare-address.ps1 -HostAlias phoenix-office-spare and `ssh phoenix-office-spare` work.
    3. SIZE - reads the PC's memory: 12 GB+ -> a 4 GB dev server heap, 8 GB+ -> 3 GB, 6 GB+ -> 2.5 GB, under 6 GB -> tests
       only (no dev server; <root>\no-dev-server.txt).
    4. CODE - sends production's version as a git bundle (only with 2.5 GB free here) and checks it out in
       <root>\phoenix-workforce; sends this laptop's .env.local (GOLDEN RULE: local dev always points to production) and
       locks the file to the spare user, SYSTEM and Administrators.
    5. DEV SERVER TASK - "Phoenix Spare Dev Server" on the PC (at startup, as the spare user, no password stored) running
       <root>\dev-server-run.ps1 at below-normal priority.
    6. PACKAGES AND START - runs office-spare-follow-production.ps1, which installs the packages and starts the server.
    7. DONE - when the PC's own http://127.0.0.1:3000/api/healthz answers (or, tests only, the packages are complete):
       registers "Phoenix Office Spare Follows" (every 10 minutes), restarts "Phoenix Spare Tunnel" so localhost:3000
       reaches the office spare whenever this laptop is in the office, sends the owner one Telegram, removes its own task.
  🔴 Never touches the fingerprint agent on that PC (C:\Phoenix-Attendance-Agent, port 8787, its "Phoenix Attendance ..." tasks).
  Log: ~/.claude/logs/office-spare.log
#>
$ErrorActionPreference = 'Continue'
$S = $PSScriptRoot
$taskName = 'Phoenix Office Spare Setup'
$alias = 'phoenix-office-spare'
$log = Join-Path $env:USERPROFILE '.claude\logs\office-spare.log'
$key = Join-Path $env:USERPROFILE '.ssh\phoenix_spare_ed25519'
$kh = Join-Path $env:USERPROFILE '.ssh\known_hosts'
$cfg = Join-Path $env:USERPROFILE '.ssh\config'
$ssh = "$env:SystemRoot\System32\OpenSSH\ssh.exe"; $scp = "$env:SystemRoot\System32\OpenSSH\scp.exe"
$primary = 'F:\Phoenix Workforce\phoenix-workforce'
# Write-Host, never Write-Output: a Log call inside a function must not become part of its return value.
function Log($m) { $l = '{0} setup: {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $m; Write-Host $l; Add-Content -LiteralPath $log -Value $l -Encoding utf8 }
function Quiet($m) { Add-Content -LiteralPath $log -Value ('{0} setup: {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $m) -Encoding utf8 }
. "$S\spare-telegram.ps1"
. "$S\ssh-file-safe.ps1"
function Tell([string]$text) { $r = Send-SpareTelegram -Text $text; Quiet "Telegram: $r" }
# A step that fails is retried by the next run. If the PC was found over an hour ago and it is still failing, the owner
# is told ONCE (office-spare-stuck-told.txt), never every five minutes.
function Fail([string]$m) {
  Log $m
  $found = Get-Item -LiteralPath "$S\office-spare-found-at.txt" -ErrorAction SilentlyContinue
  if ($found -and ((Get-Date) - $found.LastWriteTime).TotalMinutes -ge 60 -and -not (Test-Path "$S\office-spare-stuck-told.txt")) {
    Tell "Office spare: the setup is stuck for over an hour at this step: $m. Claude can read ~/.claude/logs/office-spare.log."
    Set-Content -LiteralPath "$S\office-spare-stuck-told.txt" -Value (Get-Date -Format s) -Encoding ascii
  }
  exit 1
}

$one = New-Object System.Threading.Mutex($false, 'LocalPhoenixOfficeSpareFinish')
$mine = $false; try { $mine = $one.WaitOne(0) } catch [System.Threading.AbandonedMutexException] { $mine = $true }
if (-not $mine) { exit 0 }   # another run is still working (a package install takes minutes)

# ---------- 1. FIND ----------
function Get-ScanAddresses {
  foreach ($nic in [Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()) {
    if ($nic.OperationalStatus -ne 'Up' -or $nic.NetworkInterfaceType -eq 'Loopback') { continue }
    $p = $nic.GetIPProperties()
    if (-not ($p.GatewayAddresses | Where-Object { $_.Address.AddressFamily -eq 'InterNetwork' })) { continue }
    foreach ($a in $p.UnicastAddresses) {
      if ($a.Address.AddressFamily -ne 'InterNetwork') { continue }
      $prefix = [int]$a.PrefixLength; if ($prefix -lt 24 -or $prefix -gt 30) { $prefix = 24 }
      $size = [long][math]::Pow(2, 32 - $prefix); $b = $a.Address.GetAddressBytes()
      $n = ([long]$b[0] -shl 24) + ([long]$b[1] -shl 16) + ([long]$b[2] -shl 8) + [long]$b[3]; $net = $n - ($n % $size)
      for ($h = $net + 1; $h -le $net + $size - 2; $h++) {
        $ip = '{0}.{1}.{2}.{3}' -f (($h -shr 24) -band 255), (($h -shr 16) -band 255), (($h -shr 8) -band 255), ($h -band 255)
        if ($ip -ne $a.Address.ToString()) { $ip }
      }
    }
  }
}
function Find-OfficeSpare {
  $probes = foreach ($ip in @(Get-ScanAddresses | Select-Object -Unique)) {
    $c = New-Object Net.Sockets.TcpClient
    try { [pscustomobject]@{ Ip = $ip; C = $c; T = $c.ConnectAsync($ip, 22) } } catch { $c.Dispose() }
  }
  try { [void][Threading.Tasks.Task]::WaitAll([Threading.Tasks.Task[]]@($probes | ForEach-Object { $_.T }), 3000) } catch { }
  $open = @($probes | Where-Object { $_.T.Status -eq 'RanToCompletion' -and $_.C.Connected } | ForEach-Object { $_.Ip })
  $probes | ForEach-Object { $_.C.Dispose() }
  foreach ($ip in $open) {
    # The banner arrives before any sign-in; "none" asks for nothing, so no key is offered to a stranger.
    $banner = "$(& $ssh -o BatchMode=yes -o ConnectTimeout=6 -o StrictHostKeyChecking=no -o UserKnownHostsFile=NUL -o PreferredAuthentications=none -o LogLevel=INFO "phx-probe@$ip" exit 2>&1)"
    if ($banner -notmatch 'phx-spare=office') { continue }
    if ($banner -notmatch 'phx-user=(\S+)') { continue }; $user = $Matches[1]
    $root = if ($banner -match 'phx-root=([A-Za-z]:\\\S+)') { $Matches[1] } else { 'C:\PhoenixSpare' }
    # Windows ssh-keyscan returns nothing (measured 2026-11-20), so the host key is taken the way ssh takes it on a first
    # visit: accept-new into a private file, together with the key sign-in that proves our key is installed there.
    $tmp = Join-Path $env:TEMP "office-spare-kh-$PID"; Remove-Item $tmp -ErrorAction SilentlyContinue
    & $ssh -o BatchMode=yes -o ConnectTimeout=10 -o StrictHostKeyChecking=accept-new -o "UserKnownHostsFile=$tmp" -o IdentitiesOnly=yes -o LogLevel=QUIET -i $key "$user@$ip" hostname 2>$null | Out-Null
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path $tmp)) { Log "found the office spare's banner at $ip (user $user) but the key sign-in failed"; Remove-Item $tmp -ErrorAction SilentlyContinue; continue }
    $keys = @(Get-Content -LiteralPath $tmp | ForEach-Object { ($_ -split ' ', 2)[1].Trim() } | Where-Object { $_ })
    Remove-Item $tmp -ErrorAction SilentlyContinue
    if (-not $keys) { continue }
    return [pscustomobject]@{ Ip = $ip; User = $user; Root = $root; Keys = $keys }
  }
}
function Save-OfficeSpare($f) {
  if ("$($f.Ip)" -notmatch '^\d{1,3}(\.\d{1,3}){3}$' -or -not "$($f.User)".Trim() -or -not $f.Keys) { Fail "refused to record a half-found office spare ($($f.Ip) / $($f.User))" }
  $bak = "$kh.bak-20261206-office"; if (-not (Test-Path $bak)) { Copy-Item -LiteralPath $kh $bak }
  $mine = '^' + [regex]::Escape($f.Ip) + '[ ,]'
  # Both files are read BEFORE anything is written, under the lock the other spare scripts take. A read that failed used to
  # count as an empty file and the rest of it was lost (23 Dec 2026, see ssh-file-safe.ps1); now nothing is recorded.
  $lock = Enter-SshWriteLock
  if (-not $lock) { Fail 'another script held the SSH write lock for 20 seconds; nothing recorded, the next run tries again' }
  try {
  $khText = Read-WholeText $kh; $text = Read-WholeText $cfg
  if ($null -eq $khText -or $null -eq $text) { Fail '~/.ssh/known_hosts or ~/.ssh/config could not be read; nothing recorded, the next run tries again' }
  $kept = @($khText.TrimEnd() -split '\r?\n' | Where-Object { $_ -and $_ -notlike "$alias *" -and $_ -notmatch $mine })
  $new = $kept + @($f.Keys | ForEach-Object { "$alias $_" }) + @($f.Keys | ForEach-Object { "$($f.Ip) $_" })
  # "Host phoenix-office-spare" in ~/.ssh/config: written whole, replacing any earlier block of that name.
  $text = [regex]::Replace($text, '(?ms)^# Office spare[^\r\n]*\r?\n(?=Host[ \t]+phoenix-office-spare)', '')
  $text = [regex]::Replace($text, '(?m)^Host[ \t]+phoenix-office-spare[ \t]*\r?\n(?:[ \t]+[^\r\n]*\r?\n?)*', '')
  $block = "# Office spare (the office PC that runs the fingerprint sync, Windows) - dev server and tests in the office (owner, 2026-12-06).`nHost phoenix-office-spare`n    HostName $($f.Ip)`n    User $($f.User)`n    HostKeyAlias phoenix-office-spare`n    IdentityFile ~/.ssh/phoenix_spare_ed25519`n    IdentitiesOnly yes`n    ServerAliveInterval 30`n    ServerAliveCountMax 4`n"
  $text = ($text.TrimEnd() + "`n`n" + $block).TrimStart()
  if (-not (Set-WholeText $cfg $text)) { Fail '~/.ssh/config could not be written; the next run tries again' }
  if (-not (Set-WholeText $kh (($new -join "`n") + "`n"))) { Fail '~/.ssh/known_hosts could not be written; the next run tries again' }
  [IO.File]::WriteAllText("$S\office-spare-address.txt", "$($f.Ip)`n", (New-Object Text.ASCIIEncoding))
  [IO.File]::WriteAllText("$S\office-spare-user.txt", "$($f.User)`n", (New-Object Text.ASCIIEncoding))
  [IO.File]::WriteAllText("$S\office-spare-root.txt", "$($f.Root)`n", (New-Object Text.ASCIIEncoding))
  } finally { $lock.Dispose() }
}
function OS([string]$cmd) { @(& "$S\office-spare.ps1" -Command $cmd -ConnectTimeout 20) }
function Pick([object[]]$lines, [string]$tag) { "$($lines | Where-Object { "$_" -like "$tag *" } | Select-Object -First 1)" }

$known = $false
if (Test-Path "$S\office-spare-user.txt") {
  $addr = "$(& "$S\spare-address.ps1" -HostAlias $alias -AddressFile office-spare-address.txt -UserFile office-spare-user.txt | Select-Object -Last 1)".Trim()
  $known = ($LASTEXITCODE -eq 0) -and ((Pick (OS '"NAME " + $env:COMPUTERNAME') 'NAME') -ne '')
}
if (-not $known) {
  $f = Find-OfficeSpare
  if (-not $f) {
    # Once, not every five minutes: only when the log's last line is not already this one.
    $w = 'waiting - no office PC with the setup on this network yet (the stick has not run, or this laptop is not in the office)'
    if ("$(Get-Content -LiteralPath $log -Tail 1 -ErrorAction SilentlyContinue)" -notlike "*setup: $w") { Quiet $w }
    exit 1
  }
  Save-OfficeSpare $f
  Set-Content -LiteralPath "$S\office-spare-found-at.txt" -Value (Get-Date -Format s) -Encoding ascii
  Log "FOUND the office spare at $($f.Ip), user $($f.User), folder $($f.Root); its host key is trusted as $alias"
  Tell "Office spare: found the office PC at $($f.Ip). Setting it up now (the code, the settings, the dev server) - about 15 minutes. Nothing for you to do; the fingerprint sync is not touched."
}

# ---------- 2/3. READ AND SIZE ----------
$t = OS '"TOOLS " + ((@("git","node","pnpm") | Where-Object { Get-Command $_ -ErrorAction SilentlyContinue }) -join ","); "NODE " + (node -v); "OK " + (Get-Content "$env:ProgramData\ssh\phx-office-spare-ok.txt" -ErrorAction SilentlyContinue | Select-Object -First 1); "RAM " + [int]((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1MB); "FREE " + [int]((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1024); "DISK " + [int]((Get-PSDrive $PHX.Substring(0,1)).Free / 1GB); "REPO " + [bool](git -C "$PHX\phoenix-workforce" rev-parse --verify -q HEAD 2>$null); "AGENT " + $(try { (Invoke-WebRequest http://127.0.0.1:8787/health -UseBasicParsing -TimeoutSec 15).StatusCode } catch { if ($_.Exception.Response) { [int]$_.Exception.Response.StatusCode } else { "none" } })'
$tools = Pick $t 'TOOLS'
if ($tools -ne 'TOOLS git,node,pnpm') { Fail "the office PC answers but its tools are not all there ('$tools') - paste the setup again if this repeats" }
$ramMb = 0; [void][int]::TryParse(((Pick $t 'RAM') -replace '\D', ''), [ref]$ramMb)
$heap = if ($ramMb -ge 12000) { 4096 } elseif ($ramMb -ge 7600) { 3072 } elseif ($ramMb -ge 5800) { 2560 } else { 0 }
$testsOnly = ($heap -eq 0)
$sized = Pick (OS "if ($([int]$testsOnly)) { 'tests only - this PC has under 6 GB of memory' | Set-Content `"`$PHX\no-dev-server.txt`" -Encoding ascii } else { Remove-Item `"`$PHX\no-dev-server.txt`" -ErrorAction SilentlyContinue; '$heap' | Set-Content `"`$PHX\dev-heap-mb.txt`" -Encoding ascii }; 'SIZED ok'") 'SIZED'
if ($sized -ne 'SIZED ok') { Fail 'could not write the dev server size to the office PC - next run' }

# ---------- 4. CODE ----------
$root = "$(Get-Content -LiteralPath "$S\office-spare-root.txt" | Select-Object -First 1)".Trim(); $rootFwd = $root -replace '\\', '/'
$user = "$(Get-Content -LiteralPath "$S\office-spare-user.txt" | Select-Object -First 1)".Trim()
$addr = "$(Get-Content -LiteralPath "$S\office-spare-address.txt" | Select-Object -First 1)".Trim()
$scpOpts = @('-o', 'BatchMode=yes', '-o', 'ConnectTimeout=20', '-o', 'LogLevel=ERROR', '-o', "HostKeyAlias=$alias", '-o', 'StrictHostKeyChecking=yes', '-i', $key)
$dest = "${user}@${addr}"
if ((Pick $t 'REPO') -ne 'REPO True') {
  $free = [math]::Round((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1024)
  if ($free -lt 2500) { Fail "the office spare needs the code, but only $free MB is free here (a bundle needs 2,500) - next run" }
  $rev = $null; foreach ($try in 1..3) { try { $rev = (Invoke-RestMethod 'https://phoenix-hr.satopharma.com/api/healthz' -TimeoutSec 15).revision; break } catch { Start-Sleep 2 } }
  if ($rev -notmatch '^[0-9a-f]{40}$') { git -C $primary fetch -q origin main 2>$null; $rev = "$(git -C $primary rev-parse origin/main)".Trim() }
  git -C $primary cat-file -e "$rev^{commit}" 2>$null
  if ($LASTEXITCODE) { git -C $primary fetch -q origin main 2>$null; git -C $primary cat-file -e "$rev^{commit}" 2>$null }
  if ($LASTEXITCODE) { Fail "this laptop does not have production's commit $rev yet - next run" }
  $tmp = Join-Path $env:TEMP "office-spare-code-$PID"; New-Item -ItemType Directory -Force $tmp | Out-Null
  git -C $primary update-ref refs/spare-send/production $rev
  git -C $primary -c pack.threads=1 -c pack.windowMemory=256m bundle create "$tmp\full.bundle" refs/spare-send/production 2>$null | Out-Null
  git -C $primary update-ref -d refs/spare-send/production
  $mb = if (Test-Path "$tmp\full.bundle") { [math]::Round((Get-Item "$tmp\full.bundle").Length / 1MB) } else { 0 }
  if (-not $mb) { Log 'could not make the code bundle here - next run'; Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue; exit 1 }
  & $scp @scpOpts "$tmp\full.bundle" "${dest}:$rootFwd/inbox/full.bundle"
  $sent = $LASTEXITCODE
  Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
  if ($sent) { Fail "could not send the $mb MB code bundle to the office PC - next run" }
  $r = OS @"
`$ErrorActionPreference = 'Continue'
`$repo = Join-Path `$PHX 'phoenix-workforce'
if (Test-Path `$repo) { Rename-Item `$repo ('phoenix-workforce-broken-' + (Get-Date -Format yyyyMMddHHmm)) }
git init -q `$repo
Set-Location `$repo
git config core.longpaths true; git config core.fsmonitor false; git config core.autocrlf false
git fetch -q (Join-Path `$PHX 'inbox\full.bundle') '+refs/spare-send/production:refs/spare/production' 2>&1 | Out-Null
git -c core.fsmonitor=false checkout -q -f --detach $rev 2>&1 | Out-Null
git update-ref refs/spare/base $rev
if ((git rev-parse HEAD) -eq '$rev') { Remove-Item (Join-Path `$PHX 'inbox\full.bundle') -Force; 'CODE ok' } else { 'CODE failed' }
"@
  if ("$r" -notmatch 'CODE ok') { Fail "the code bundle reached the office PC but did not check out: $(($r | Where-Object { $_ }) -join ' | ') - next run" }
  Log "code sent to the office spare ($mb MB, production's $($rev.Substring(0, 9))) and checked out at $root\phoenix-workforce"
}

$envNow = Pick (OS '$e = Get-Content "$PHX\phoenix-workforce\.env.local" -Raw -ErrorAction SilentlyContinue; if (-not $e) { "ENV missing" } elseif ($e -match "cifwmndunmlxjhyjugxa") { "ENV STAGING" } elseif ($e -match "ozucdzovmcqvepbozvqf") { "ENV production" } else { "ENV unknown" }') 'ENV'
if ($envNow -ne 'ENV production') {
  & $scp @scpOpts "$primary\.env.local" "${dest}:$rootFwd/phoenix-workforce/.env.local"
  if ($LASTEXITCODE) { Fail "the office spare's .env.local was '$envNow' and this laptop's could not be sent - next run" }
  # Production's keys: readable by the spare user, SYSTEM and Administrators only.
  $acl = Pick (OS 'icacls "$PHX\phoenix-workforce\.env.local" /inheritance:r /grant:r "${env:USERNAME}:F" "*S-1-5-18:F" "*S-1-5-32-544:F" | Out-Null; "ACL " + $LASTEXITCODE') 'ACL'
  Log "the office spare's .env.local was '$envNow' - this laptop's production .env.local sent, locked to the spare user, SYSTEM and Administrators ($acl)"
}

# ---------- 5. DEV SERVER TASK ----------
& $scp @scpOpts (Join-Path $S 'office-spare-dev-server-run.ps1') "${dest}:$rootFwd/dev-server-run.ps1"
if ($LASTEXITCODE) { Fail 'could not send the dev server run script - next run' }
if (-not $testsOnly) {
  $task = Pick (OS '$t = Get-ScheduledTask -TaskName "Phoenix Spare Dev Server" -ErrorAction SilentlyContinue; "TASK " + $(if ($t) { $t.State } else { "missing" })') 'TASK'
  if ($task -eq 'TASK missing') {
    $r = OS @'
$a = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -Argument "-NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File $PHX\dev-server-run.ps1" -WorkingDirectory "$PHX\phoenix-workforce"
$s = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -StartWhenAvailable -Priority 7
$d = 'Phoenix office spare: the dev server the main laptop opens as localhost:3000 in the office. Not the fingerprint sync.'
try {
  $p = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType S4U -RunLevel Limited
  Register-ScheduledTask -TaskName 'Phoenix Spare Dev Server' -Description $d -Action $a -Trigger (New-ScheduledTaskTrigger -AtStartup) -Settings $s -Principal $p -Force -ErrorAction Stop | Out-Null
  'HOW at startup, no password stored'
} catch {
  # The PC signs itself in for the fingerprint agent, so "at sign-in" starts it as surely; conhost --headless keeps it windowless.
  $a2 = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument "--headless powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File $PHX\dev-server-run.ps1" -WorkingDirectory "$PHX\phoenix-workforce"
  $p = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited
  Register-ScheduledTask -TaskName 'Phoenix Spare Dev Server' -Description $d -Action $a2 -Trigger (New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME) -Settings $s -Principal $p -Force | Out-Null
  "HOW at sign-in (this account refused the no-password kind: $($_.Exception.Message))"
}
'TASK ' + (Get-ScheduledTask -TaskName 'Phoenix Spare Dev Server').State
'@
    if ("$r" -notmatch 'TASK (Ready|Running)') { Fail "could not register 'Phoenix Spare Dev Server' on the office PC: $(($r | Where-Object { $_ }) -join ' | ') - next run" }
    Log "registered 'Phoenix Spare Dev Server' on the office PC, as $user, below-normal priority: $((Pick $r 'HOW') -replace '^HOW ', '')"
  }
}

# ---------- 6. PACKAGES AND START ----------
$follow = @(& "$S\office-spare-follow-production.ps1" 2>&1)
$done = if ($testsOnly) {
  (Pick (OS 'Set-Location "$PHX\phoenix-workforce"; if ((Test-Path node_modules\.bin\next.cmd) -and ((Get-FileHash pnpm-lock.yaml).Hash -eq (Get-FileHash node_modules\.pnpm\lock.yaml -ErrorAction SilentlyContinue).Hash)) { "PKG complete" } else { "PKG broken" }') 'PKG') -eq 'PKG complete'
} else {
  $hz = ''
  foreach ($i in 1..24) {   # the first start compiles for a few minutes
    $hz = Pick (OS 'try { "HZ " + (Invoke-WebRequest http://127.0.0.1:3000/api/healthz -UseBasicParsing -TimeoutSec 20).StatusCode } catch { "HZ down" }') 'HZ'
    if ($hz -eq 'HZ 200') { break }
    Start-Sleep 25
  }
  $hz -eq 'HZ 200'
}
if (-not $done) { Fail "set up; not serving yet - the follow step said: $((($follow | ForEach-Object { "$_" }) | Select-Object -Last 2) -join ' / ') - next run" }

# ---------- 7. DONE ----------
$ps = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
$a = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument "--headless powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$S\office-spare-follow-production.ps1`""
$trig = New-ScheduledTaskTrigger -Once -At ((Get-Date).AddMinutes(2)) -RepetitionInterval (New-TimeSpan -Minutes 10)
$set = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 1)
Register-ScheduledTask -TaskName 'Phoenix Office Spare Follows' -Description 'Keeps the office spare (the office PC) on production''s version with its dev server running. Quiet outside the office.' -Action $a -Trigger $trig -Settings $set -Force | Out-Null
# The tunnel holds its script in memory, so it is restarted to learn the office spare; it reconnects within a minute.
Stop-ScheduledTask -TaskName 'Phoenix Spare Tunnel' -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { "$($_.CommandLine)" -match 'spare-tunnel\.ps1' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Start-ScheduledTask -TaskName 'Phoenix Spare Tunnel' -ErrorAction SilentlyContinue
$head = "$(OS 'git -C "$PHX\phoenix-workforce" log -1 --format="%h %s"' | Select-Object -Last 1)".Trim()
$agent = Pick $t 'AGENT'
$what = if ($testsOnly) { 'runs the tests (under 6 GB of memory, so no dev server)' } else { "serves the dev server (production's $($head.Split(' ')[0])) and runs the tests" }
Log "DONE - the office spare $what. In the office, localhost:3000 and spare-test.ps1 use it by themselves. Fingerprint agent on that PC: $agent. Task '$taskName' removed; 'Phoenix Office Spare Follows' keeps it current."
Tell "Office spare is ready: the office PC $what. In the office, localhost:3000 and the tests use it by themselves; at home they use the home spare. The fingerprint sync on that PC was not touched ($($agent -replace 'AGENT ', 'health check '))."
Remove-Item -LiteralPath "$S\office-spare-found-at.txt", "$S\office-spare-stuck-told.txt" -ErrorAction SilentlyContinue
Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
exit 0
