<#
.SYNOPSIS
  Runs AEGIS's tests on the OFFICE PC instead of this laptop (owner, 20 Dec 2026: "Yes, set that up" — every AEGIS
  test run before a pull request goes to the office PC; GitHub's CI still runs every pull request as before).
  The AEGIS twin of office-spare-test.ps1 (Phoenix), sharing its lock: ONE test run at a time on that PC, Phoenix or AEGIS.

  Sends this checkout's EXACT state: its commits as a git bundle (so the office PC tests the real commit, which the
  evidence needs) plus any uncommitted edits and new files as one patch. Each run gets its own fresh folder off
  C:\PhoenixSpare\AEGIS (that checkout itself is never switched, pulled or reset by this), is checked to the byte against
  what was sent (or refused), has no .env.local (like CI: the tests never call Claude), an LF working tree (like CI), and is
  removed after. Below-normal priority: the person at that PC and the fingerprint sync come first. Packages: the office
  checkout's own, by a junction, when the lockfile is the same; otherwise installed in the run folder from the lockfile.

  -Evidence  = `npm run test:evidence` there, on the commit exactly (refused with uncommitted edits other than
               validation/results.json), and validation/results.json is brought back into THIS checkout to commit.
  -Command   = any POWERSHELL command run in the folder instead (e.g. 'node node_modules/vitest/vitest.mjs run tests/sop.test.ts').
  Exit code is the tests'; 4 = refused, 5 = gave up waiting, 6 = the office PC is not set up or not reachable.
.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File ~/.claude/scripts/aegis-office-test.ps1
  powershell -NoProfile -ExecutionPolicy Bypass -File ~/.claude/scripts/aegis-office-test.ps1 -Evidence
  powershell -NoProfile -ExecutionPolicy Bypass -File ~/.claude/scripts/aegis-office-test.ps1 -Path F:\AEGIS\_wt-foo -Command 'node node_modules/vitest/vitest.mjs run tests/sop.test.ts'
#>
param([string]$Command, [string]$Path = (Get-Location).Path, [switch]$Evidence, [int]$MinFreeMb = 2048)
$ErrorActionPreference = 'Continue'   # PS 5.1 turns any git warning on stderr into a fatal error under 'Stop'
if ($Evidence -and $Command) { Write-Output 'aegis office test: give -Evidence or -Command, not both'; exit 4 }
if (-not $Command) { $Command = if ($Evidence) { 'node scripts/evidence.ts run' } else { 'node node_modules/vitest/vitest.mjs run' } }
$Path = (Resolve-Path -LiteralPath $Path).Path
if (-not (Test-Path -LiteralPath (Join-Path $Path 'src\lib\version.ts'))) { Write-Output "aegis office test: $Path is not an AEGIS checkout - nothing was tested"; exit 4 }

$S = $PSScriptRoot
$user = "$(Get-Content -LiteralPath "$S\office-spare-user.txt" -ErrorAction SilentlyContinue | Select-Object -First 1)".Trim()
if (-not $user) { Write-Output 'aegis office test: the office PC is not set up - nothing was tested'; exit 6 }
$root = "$(Get-Content -LiteralPath "$S\office-spare-root.txt" -ErrorAction SilentlyContinue | Select-Object -First 1)".Trim(); if (-not $root) { $root = 'C:\PhoenixSpare' }
$rootFwd = $root -replace '\\', '/'
$addr = "$(& "$S\spare-address.ps1" -HostAlias phoenix-office-spare -AddressFile office-spare-address.txt -UserFile office-spare-user.txt | Select-Object -Last 1)".Trim()
if ($LASTEXITCODE -ne 0 -or -not $addr) { Write-Output 'aegis office test: the office PC is not answering (this laptop is not in the office, or the PC is off) - nothing was tested'; exit 6 }
$key = Join-Path $env:USERPROFILE '.ssh\phoenix_spare_ed25519'
$scpExe = "$env:SystemRoot\System32\OpenSSH\scp.exe"
$sshOpts = @('-o', 'BatchMode=yes', '-o', 'ConnectTimeout=20', '-o', 'LogLevel=ERROR', '-o', 'HostKeyAlias=phoenix-office-spare', '-o', 'StrictHostKeyChecking=yes', '-i', $key)
$dest = "${user}@${addr}"
$id = '{0}-{1}' -f (Get-Date -Format 'MMdd-HHmmss'), $PID
function OS([string]$cmd) { & "$S\office-spare.ps1" -Command $cmd -ConnectTimeout 20 -Address $addr }

# What the office PC already has: its base (refs/spare/base, else its checkout's HEAD).
$base = "$(OS 'git -C "$PHX\AEGIS" rev-parse --verify -q refs/spare/base; if ($LASTEXITCODE) { git -C "$PHX\AEGIS" rev-parse HEAD }' | Select-Object -Last 1)".Trim()
if ($base -notmatch '^[0-9a-f]{40}$') { Write-Output "aegis office test: could not read the office PC's AEGIS ($base) - nothing was tested"; exit 6 }
git -C $Path cat-file -e "$base^{commit}" 2>$null
if ($LASTEXITCODE) { git -C $Path fetch -q origin 2>$null; git -C $Path cat-file -e "$base^{commit}" 2>$null }
if ($LASTEXITCODE) { Write-Output "aegis office test: this checkout does not have the office PC's commit $base - run git fetch origin"; exit 4 }

$headSha = (git -C $Path rev-parse HEAD).Trim()
$short = $headSha.Substring(0, 7)
$tmp = Join-Path $env:TEMP "aegis-office-test-$id"; New-Item -ItemType Directory -Force $tmp | Out-Null
$code = 1
try {
  # 1. The commits: HEAD and origin/main, minus what the office PC has.
  $tag = "refs/office-test/$id"
  git -C $Path update-ref $tag $headSha
  $refs = @($tag); $originMain = (git -C $Path rev-parse --verify -q origin/main 2>$null | Select-Object -First 1)
  if ($originMain -and $originMain -ne $base) {
    git -C $Path merge-base --is-ancestor $base $originMain 2>$null
    if ($LASTEXITCODE -eq 0) { $refs += 'refs/remotes/origin/main' }   # moves the office PC's base forward, never back
  }
  $new = [int](git -C $Path rev-list --count @refs --not $base 2>$null | Select-Object -First 1)
  $haveBundle = $false
  if ($new -gt 0) {
    git -C $Path bundle create -q "$tmp\run.bundle" @refs --not $base 2>&1 | Out-Null
    $haveBundle = Test-Path "$tmp\run.bundle"
    if (-not $haveBundle) { Write-Output 'aegis office test: could not bundle the commits - nothing was tested'; exit 4 }
  }
  git -C $Path update-ref -d $tag

  # 2. Uncommitted edits and new files, staged on a throwaway index; git writes the patch itself (a pipe re-encodes it).
  $env:GIT_INDEX_FILE = "$tmp\index"
  try {
    git -C $Path read-tree HEAD; git -C $Path -c core.safecrlf=false add -A 2>$null | Out-Null
    git -C $Path diff --cached --binary --output="$tmp\run.patch" HEAD
    $changed = @(git -C $Path diff --cached --name-only HEAD)
    $wantTree = (git -C $Path write-tree).Trim()
  } finally { Remove-Item Env:\GIT_INDEX_FILE -ErrorAction SilentlyContinue }
  if ($Evidence) {
    $other = @($changed | Where-Object { $_ -ne 'validation/results.json' })
    if ($other.Count) { Write-Output "aegis office test: the evidence is run on a commit exactly - commit first ($($other.Count) uncommitted: $(($other | Select-Object -First 5) -join ', '))"; exit 4 }
    $wantTree = (git -C $Path rev-parse "HEAD^{tree}").Trim(); Set-Content -LiteralPath "$tmp\run.patch" -Value $null -NoNewline
  }
  $patchKB = [math]::Round((Get-Item "$tmp\run.patch").Length / 1KB)
  $editsNote = if ((Get-Item "$tmp\run.patch").Length -gt 0) { " + $($changed.Count) uncommitted file(s), $patchKB KB" } else { '' }

  & $scpExe @sshOpts "$tmp\run.patch" "${dest}:$rootFwd/inbox/aegis-run-$id.patch"
  if ($LASTEXITCODE) { Write-Output 'aegis office test: copy to the office PC failed - nothing was tested'; exit 6 }
  if ($haveBundle) {
    & $scpExe @sshOpts "$tmp\run.bundle" "${dest}:$rootFwd/inbox/aegis-run-$id.bundle"
    if ($LASTEXITCODE) { Write-Output 'aegis office test: copy to the office PC failed - nothing was tested'; exit 6 }
  }

  $remote = @"
`$ErrorActionPreference = 'Continue'
`$env:PATH = 'C:\Program Files\Git\bin;C:\Program Files\Git\usr\bin;' + `$env:Path
`$p = `$env:Path; [Environment]::SetEnvironmentVariable('Path', `$null, 'Process'); [Environment]::SetEnvironmentVariable('PATH', `$p, 'Process')
`$env:CI = 'true'; `$env:NEXT_TELEMETRY_DISABLED = '1'
`$repo = Join-Path `$PHX 'AEGIS'; `$run = Join-Path `$PHX 'aegis-runs\$id'
`$patch = Join-Path `$PHX 'inbox\aegis-run-$id.patch'; `$bundle = Join-Path `$PHX 'inbox\aegis-run-$id.bundle'
function Remove-Run([string]`$dir) {
  if (Test-Path "`$dir\node_modules") { `$n = Get-Item "`$dir\node_modules" -Force; if (`$n.LinkType) { cmd /c rmdir "`$dir\node_modules" | Out-Null } }   # a junction first, never what it points at
  git -C `$repo worktree remove --force `$dir 2>&1 | Out-Null
  if (Test-Path `$dir) { Remove-Item -Recurse -Force `$dir -ErrorAction SilentlyContinue }
}
try { (Get-Process -Id `$PID).PriorityClass = 'BelowNormal' } catch { }
# One test run at a time, FIRST COME FIRST SERVED (owner, 20 Dec 2026: "Make it fair" - until then every waiting run
# retried every 10 s and the luckiest won, so a run could lose for its whole hour). Each waiting run holds a ticket in
# queue\ named by when it arrived; only the oldest live ticket may take the lock. A live ticket is held open without
# delete sharing, so a waiter can delete only a ticket whose run has died. The same block is in office-spare-test.ps1.
`$q = Join-Path `$PHX 'queue'; New-Item -ItemType Directory -Force `$q | Out-Null
`$ticketPath = Join-Path `$q ('{0:D19}-$id.ticket' -f [DateTime]::UtcNow.Ticks)
`$ticket = [IO.File]::Open(`$ticketPath, 'CreateNew', 'ReadWrite', 'Read')
`$lock = `$null; `$said = -1; `$deadline = (Get-Date).AddMinutes(60)
while (-not `$lock) {
  `$ahead = 0
  foreach (`$t in @(Get-ChildItem `$q -Filter '*.ticket' | Sort-Object Name)) {
    if (`$t.FullName -eq `$ticketPath) { break }
    try { [IO.File]::Delete(`$t.FullName) } catch { `$ahead++ }
  }
  if (-not `$ahead) { try { `$lock = [IO.File]::Open((Join-Path `$PHX 'test.lock'), 'OpenOrCreate', 'ReadWrite', 'None') } catch { } }
  if (`$lock) { break }
  if (`$ahead -ne `$said) { "office PC: another test run is going - waiting for it (`$ahead waiting ahead of this one)"; `$said = `$ahead }
  if ((Get-Date) -gt `$deadline) { `$ticket.Close(); Remove-Item -LiteralPath `$ticketPath -ErrorAction SilentlyContinue; 'gave up after 60 minutes waiting for the office PC - nothing was tested'; exit 5 }
  Start-Sleep 5
}
`$ticket.Close(); Remove-Item -LiteralPath `$ticketPath -ErrorAction SilentlyContinue
`$code = 1
# A stop inside the run keeps its code through the clean-up: an 'exit' here would report the last git command's
# code instead (20 Dec 2026: a refusal came back as 1, not 4).
function Stop-Run([int]`$n, [string]`$why) { `$why; `$script:code = `$n; throw 'AEGIS-STOP' }
try {
  `$ramDeadline = (Get-Date).AddMinutes(20); `$ramSaid = `$false
  while (((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1024) -lt $MinFreeMb) {
    if (-not `$ramSaid) { "office PC: under $MinFreeMb MB free - waiting for memory before the tests start"; `$ramSaid = `$true }
    if ((Get-Date) -gt `$ramDeadline) { Stop-Run 5 'gave up after 20 minutes waiting for $MinFreeMb MB free on the office PC - nothing was tested' }
    Start-Sleep 15
  }
  New-Item -ItemType Directory -Force (Join-Path `$PHX 'aegis-runs') | Out-Null
  Get-ChildItem (Join-Path `$PHX 'aegis-runs') -Directory -ErrorAction SilentlyContinue | ForEach-Object { Remove-Run `$_.FullName }
  git -C `$repo worktree prune
  if (Test-Path `$bundle) {
    # Every ref the bundle holds, under refs/office-bundle/ (git leaves out a ref whose commit the office PC already has).
    git -C `$repo fetch -q `$bundle '+refs/*:refs/office-bundle/*' 2>&1 | Out-Null
    if (`$LASTEXITCODE) { Stop-Run 4 'the commits did not arrive on the office PC - nothing was tested' }
    `$newMain = (git -C `$repo rev-parse -q --verify refs/office-bundle/remotes/origin/main 2>`$null)
    if (`$newMain) { git -C `$repo update-ref refs/spare/base `$newMain }
  }
  if ((git -C `$repo cat-file -t '$headSha' 2>`$null) -ne 'commit') { Stop-Run 4 'the office PC does not have commit $short - nothing was tested' }
  git -C `$repo -c core.autocrlf=false -c core.fsmonitor=false worktree add -q --detach `$run '$headSha' 2>&1 | Out-Null
  if (-not (Test-Path `$run)) { Stop-Run 3 'could not make the test folder on the office PC - nothing was tested' }
  git -C `$run config core.autocrlf false
  Set-Location `$run
  if ((Get-Item `$patch).Length -gt 0) {
    git -c core.autocrlf=false -c core.fsmonitor=false apply --index --whitespace=nowarn `$patch 2>&1 | ForEach-Object { "`$_" }
    if (`$LASTEXITCODE) { Stop-Run 3 'the edits did not apply on the office PC - nothing was tested' }
  }
  # Refuse to test anything but the exact files that were meant.
  `$got = (git write-tree).Trim()
  git -c core.fsmonitor=false update-index -q --refresh 2>&1 | Out-Null
  `$off = @(git -c core.fsmonitor=false diff --name-only 2>`$null)
  if (`$got -ne '$wantTree' -or `$off.Count) {
    "REFUSED: the office PC's files (tree `$got, `$(`$off.Count) files off) are not the state sent (tree $wantTree) - nothing was tested"
    `$off | Select-Object -First 10 | ForEach-Object { "  off: `$_" }
    Stop-Run 4 ''
  }
  # Packages: the office checkout's own when the lockfile is the same, else installed here from the lockfile.
  # Compared as git stores them (the run's staged lockfile, the office copy's committed one): the office copy's working
  # tree has Windows line endings, so the files on disk always differ (20 Dec 2026, first run).
  `$mine = (git rev-parse ':pnpm-lock.yaml').Trim(); `$theirs = (git -C `$repo rev-parse 'HEAD:pnpm-lock.yaml').Trim()
  if (`$mine -eq `$theirs -and (Test-Path "`$repo\node_modules\vitest")) { cmd /c mklink /J "`$run\node_modules" "`$repo\node_modules" | Out-Null; `$pk = 'the office copy''s packages' }
  else { 'office PC: this lockfile differs from its copy of main - installing the packages for this run'; cmd /c "pnpm install --frozen-lockfile --prefer-offline 2>&1" | Select-Object -Last 3; if (`$LASTEXITCODE) { Stop-Run 3 'the packages did not install - nothing was tested' }; `$pk = 'packages installed for this run' }
  # Run as `git status` will see it: the patch is staged, so the run folder matches the sent state.
  "office PC: testing $short$editsNote in a fresh folder, node `$(node -v), `$pk"
  $Command
  `$code = `$LASTEXITCODE
  if ($(if ($Evidence) { '$true' } else { '$false' })) { Copy-Item (Join-Path `$run 'validation\results.json') (Join-Path `$PHX 'inbox\aegis-results-$id.json') -Force }
} catch {
  if ("`$_" -ne 'AEGIS-STOP') { "office PC: the run stopped: `$_"; `$code = 3 }
} finally {
  Set-Location `$PHX
  Remove-Run `$run
  git -C `$repo for-each-ref --format='%(refname)' refs/office-bundle/ | ForEach-Object { git -C `$repo update-ref -d `$_ 2>&1 | Out-Null }
  Remove-Item `$patch, `$bundle -ErrorAction SilentlyContinue
  Remove-Item -LiteralPath `$PSCommandPath -ErrorAction SilentlyContinue
  if (`$lock) { `$lock.Close() }
}
exit `$code
"@
  [IO.File]::WriteAllText("$tmp\run.ps1", $remote, (New-Object Text.UTF8Encoding($true)))
  & $scpExe @sshOpts "$tmp\run.ps1" "${dest}:$rootFwd/inbox/aegis-run-$id.ps1"
  if ($LASTEXITCODE) { Write-Output 'aegis office test: copy of the run script to the office PC failed - nothing was tested'; exit 6 }
  OS "& `"`$PHX\inbox\aegis-run-$id.ps1`"; exit `$LASTEXITCODE"
  $code = $LASTEXITCODE
  if ($Evidence) {
    $res = Join-Path $Path 'validation\results.json'
    & $scpExe @sshOpts "${dest}:$rootFwd/inbox/aegis-results-$id.json" "$tmp\results.json" 2>$null
    if (Test-Path "$tmp\results.json") {
      Copy-Item "$tmp\results.json" $res -Force
      OS "Remove-Item `"`$PHX\inbox\aegis-results-$id.json`" -ErrorAction SilentlyContinue" | Out-Null
      Write-Output "aegis office test: validation/results.json from the office PC is now in $Path - commit it on its own"
    } else { Write-Output 'aegis office test: no results came back from the office PC'; if (-not $code) { $code = 1 } }
  }
} finally {
  git -C $Path update-ref -d "refs/office-test/$id" 2>$null
  Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
}
exit $code
