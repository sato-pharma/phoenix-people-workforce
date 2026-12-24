# Runs ON THE OFFICE SPARE as <root>\dev-server-run.ps1 (root = C:\PhoenixSpare unless the setup chose another disk), started
# by its "Phoenix Spare Dev Server" task. Source: ~/.claude/scripts/office-spare-dev-server-run.ps1 on the main laptop;
# office-spare-follow-production.ps1 keeps the copy current. Owner, 2026-12-06: the office PC "used as a spare in the office".
# The home spare's runner (spare-dev-server-run.ps1, 20 Nov) with three changes for a PC that is also someone's desk and the
# fingerprint sync's home:
#  - every node process of this checkout runs at BelowNormal priority (the home spare's ran AboveNormal): the person at
#    the PC and the fingerprint agent always come first;
#  - the heap is <root>\dev-heap-mb.txt (written by office-spare-finish.ps1 from this PC's memory), 3072 if absent;
#  - the warm-up needs 1.5 GB free (1 GB on the home spare, which runs nothing else).
# Like the home runner: it restarts the dev server when it dies (five deaths in 20 minutes -> a 10-minute pause), re-warms
# after an in-place memory restart, and warms the pages in <root>\warm-routes.txt so a first visit is fast.
# A deliberate stop is Stop-ScheduledTask (ends this loop) THEN killing node; killing node alone is a crash and comes back.
$env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User') + ';' + $env:APPDATA + '\npm'
$root = $PSScriptRoot
$repo = Join-Path $root 'phoenix-workforce'
Set-Location $repo
$heap = "$(Get-Content (Join-Path $root 'dev-heap-mb.txt') -ErrorAction SilentlyContinue | Select-Object -First 1)".Trim()
$env:PHOENIX_DEV_HEAP_MB = $(if ($heap -match '^\d{4}$') { $heap } else { '3072' })
$env:UV_THREADPOOL_SIZE = "$([Math]::Max(4, [Environment]::ProcessorCount))"
$env:PHOENIX_DEV_PAGES_KEPT = '6'
# 1 minute, not 60 (24 Dec 2026, owner: "Fix the restarts"): at 60 every page opened in the last hour stayed in memory, so a
# session touring the admin pages held 15 to 40 of them and filled the 3 GB heap - a memory restart every 9 minutes all day,
# each one cutting whatever page was loading. The 6 last opened pages, and any page open in a browser, still stay.
$env:PHOENIX_DEV_PAGE_IDLE_MINUTES = '1'
$warmLog = Join-Path $root 'warm.log'
function W($m) { Add-Content $warmLog ('{0} {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $m) }
function FreeMB { [int]((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1024) }
$routesFile = Join-Path $root 'warm-routes.txt'
if (-not (Test-Path $routesFile)) { @('/admin', '/employee-360', '/organogram', '/admin/people-management', '/admin/approvals-hub') | Set-Content $routesFile -Encoding ascii }

function Read-StartedAt {
  try { return (Invoke-RestMethod http://127.0.0.1:3000/api/healthz -TimeoutSec 15).startedAt } catch { return $null }
}

function Invoke-Warm($node, [string]$why) {
  $free = FreeMB
  if ($free -lt 1536) { W "warm ($why): skipped, only $free MB free"; return }
  $all = [Diagnostics.Stopwatch]::StartNew()
  # A line is "/path" (warmed as Super Admin) or "/path | <role> | <hrId>" (warmed signed in as that person).
  $sessions = @{}
  foreach ($line in (Get-Content $routesFile | Where-Object { $_.Trim() -and $_ -notlike '#*' })) {
    if ($node.HasExited) { break }
    if ((FreeMB) -lt 1536) { W "warm ($why): stopped part-way, under 1.5 GB free"; break }
    $parts = @($line.Split('|') | ForEach-Object { $_.Trim() })
    $path = $parts[0]; $role = 'Super Admin'; $hr = ''
    if ($parts.Count -ge 3) { $role = $parts[1]; $hr = $parts[2] }
    $key = "$role|$hr"
    if (-not $sessions.ContainsKey($key)) {
      $q = 'role=' + [uri]::EscapeDataString($role) + $(if ($hr) { '&hrId=' + [uri]::EscapeDataString($hr) } else { '' })
      $sv = $null
      try { Invoke-WebRequest "http://127.0.0.1:3000/api/dev-auth?$q&next=/api/healthz" -UseBasicParsing -SessionVariable sv -TimeoutSec 300 | Out-Null } catch { W "warm: dev-auth sign-in as $key failed: $($_.Exception.Message)" }
      $sessions[$key] = $sv
    }
    $who = $(if ($hr) { " as $hr" } else { '' })
    $sw = [Diagnostics.Stopwatch]::StartNew()
    try { $c = (Invoke-WebRequest "http://127.0.0.1:3000$path" -UseBasicParsing -WebSession $sessions[$key] -TimeoutSec 300).StatusCode } catch { $c = "failed ($($_.Exception.Message))" }
    W ("warm {0}{1} -> {2} in {3:n1} s" -f $path, $who, $c, $sw.Elapsed.TotalSeconds)
  }
  W ("warm ({0}): all pages compiled in {1:n0} s, {2} MB free" -f $why, $all.Elapsed.TotalSeconds, (FreeMB))
}

function Set-DevPriority {
  Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -and $_.CommandLine -match 'phoenix-workforce' -and $_.CommandLine -notmatch 'runs\\' } |
    ForEach-Object { try { $p = Get-Process -Id $_.ProcessId -ErrorAction Stop; if ($p.PriorityClass -ne 'BelowNormal') { $p.PriorityClass = 'BelowNormal' } } catch { } }
}

$deaths = New-Object System.Collections.Generic.List[datetime]
$lastRewarm = [datetime]::MinValue   # the home runner's guard: a second memory restart within 30 minutes of a re-warm is not re-warmed
while ($true) {
  $node = Start-Process node -ArgumentList 'scripts\dev-server.mjs', '--port', '3000', '--lean' -NoNewWindow -PassThru -RedirectStandardOutput (Join-Path $root 'dev-server.log') -RedirectStandardError (Join-Path $root 'dev-server.err.log')
  $up = $false
  foreach ($i in 1..120) {   # up to 10 minutes for the first answer
    if ($node.HasExited) { break }
    Set-DevPriority
    try { if ((Invoke-WebRequest http://127.0.0.1:3000/api/healthz -UseBasicParsing -TimeoutSec 10).StatusCode -eq 200) { $up = $true; break } } catch { }
    Start-Sleep 5
  }
  Set-DevPriority
  $startedAt = $null
  if ($up) { $startedAt = Read-StartedAt; Invoke-Warm $node 'start' } elseif (-not $node.HasExited) { W 'warm: the dev server never answered, nothing warmed' }
  while (-not $node.HasExited) {
    Start-Sleep 60
    if ($node.HasExited) { break }
    Set-DevPriority
    $now = Read-StartedAt
    if ($now -and $startedAt -and $now -ne $startedAt -and ((Get-Date) - $lastRewarm).TotalMinutes -lt 30) { W "the server restarted in place AGAIN within 30 minutes (startedAt $startedAt -> $now); NOT warming, so a warm-up never fills the memory it just got back"; $startedAt = $now }
    elseif ($now -and $startedAt -and $now -ne $startedAt) { $lastRewarm = Get-Date; W "the server restarted in place (startedAt $startedAt -> $now); warming again"; $startedAt = $now; Invoke-Warm $node 'after a memory restart' }
    elseif ($now -and -not $startedAt) { $startedAt = $now }
  }
  $code = $node.ExitCode
  W "the dev server exited (code $code, $(FreeMB) MB free); starting it again"
  $deaths.Add((Get-Date))
  while ($deaths.Count -and $deaths[0] -lt (Get-Date).AddMinutes(-20)) { $deaths.RemoveAt(0) }
  if ($deaths.Count -ge 5) { W 'five deaths inside 20 minutes - waiting 10 minutes before the next start (read dev-server.err.log)'; Start-Sleep 600; $deaths.Clear() }
  else { Start-Sleep 15 }
}
