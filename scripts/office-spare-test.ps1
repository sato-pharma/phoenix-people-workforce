<#
.SYNOPSIS
  Runs Phoenix tests on the OFFICE spare (owner, 2026-12-06: the office PC that runs the fingerprint sync, kept on Windows,
  "used as a spare in the office"). spare-test.ps1 hands over to this by itself when the home spare does not answer and the
  office spare does - so in the office the same command keeps working: & ~/.claude/scripts/spare-test.ps1
  The Windows twin of the home spare's runner, from spare-test.ps1.bak-20261120-windows (the home spare ran Windows until
  20 Nov), with <root> (C:\PhoenixSpare) in place of D:\Phoenix.

  Sends ONE patch: the difference between the spare's base commit and THIS checkout's exact state (commits, uncommitted
  edits and new files alike); -Rev tests one commit exactly. ONE RUN AT A TIME, EACH IN ITS OWN FRESH FOLDER (the spare's
  test lock), checked to the byte against what was sent (or refused), no .env.local (like CI), LF working tree (like CI),
  the folder removed after. Tests run at below-normal priority: the person at that PC and the fingerprint sync come first.
  A custom command is POWERSHELL here (the home spare's is bash); spare-test-one.ps1's one known bash shape is translated.
  Exit code is the command's; 4 = refused, 5 = gave up waiting, 6 = the office spare is not set up or not reachable.
#>
param([Parameter(Position = 0)][string]$Command, [string]$Path = (Get-Location).Path, [string]$Rev, [int]$MinFreeMb = 2048, [int]$WaitMinutes = 60)
if (-not $Command) {
  $Command = @'
$seen = 0; $ran = 0; $skipped = 0; $red = 0
# The CV worker test is left out on the spares only (owner, 2026-11-07); tests/spare-skip.ts refuses the switch on CI.
$env:PHX_SPARE_SKIP_CV_WORKER_TEST = '1'
foreach ($k in 1..4) {
  $env:PHX_TEST_SHARD = "$k/4"
  # A shard that dies by access violation (0xC0000005) is run ONCE more; only the attempt that finished is counted.
  foreach ($try in 1..2) {
    "=== office spare: shard $k/4" + $(if ($try -gt 1) { ' (again: the last attempt crashed)' } else { '' })
    # The loader as package.json runs it (20 Dec 2026: the old --experimental-loader flag left out the AsyncLocalStorage
    # that tests/register-alias-loader.mjs gives the tests, so the sign-in crash-screen test failed on the spares only).
    $loader = if (Test-Path tests/register-alias-loader.mjs) { "--import", "./tests/register-alias-loader.mjs" } else { "--experimental-loader", "./tests/alias-loader.mjs" }
    node --env-file-if-exists=.env.local --experimental-strip-types --experimental-specifier-resolution=node @loader tests/run-tests.ts | ForEach-Object {
      if ($_ -match 'PHX_SHARD_RESULT shard=\S+ seen=(\d+) ran=(\d+)') { $seen = [int]$Matches[1]; $ran += [int]$Matches[2] }
      if ($_ -match 'PHX_SHARD_SKIPPED shard=\S+ skipped=(\d+)') { $skipped += [int]$Matches[1] }
      if ($_ -notlike 'PHX_TEST_*') { $_ }
    }
    $shardExit = $LASTEXITCODE
    if ($shardExit -ne -1073741819) { break }
  }
  if ($shardExit) { $red++; "=== shard $k/4 exit $shardExit" }
}
Remove-Item Env:\PHX_TEST_SHARD, Env:\PHX_SPARE_SKIP_CV_WORKER_TEST
"office spare: 4 shards ran $ran of $seen tests + $skipped skipped on purpose (the CV worker test), $red shard(s) red"
if ($ran + $skipped -ne $seen -or $seen -eq 0 -or $skipped -gt 1) { 'office spare: the shards did not cover the suite - NOT a full run'; $red++ }
cmd /c exit $red
'@
}
# spare-test-one.ps1 writes its harness with bash ("echo <b64> | base64 -d > tests/.spare-one.ts && PHX_ONE=<b64> node ...").
if ($Command -match '^echo (\S+) \| base64 -d > (\S+) && PHX_ONE=(\S+) (node .+)$') {
  $Command = "[IO.File]::WriteAllBytes((Join-Path (Get-Location) '$($Matches[2])'), [Convert]::FromBase64String('$($Matches[1])')); `$env:PHX_ONE = '$($Matches[3])'; $($Matches[4])"
}
$ErrorActionPreference = 'Continue'   # PS 5.1 turns any git warning on stderr into a fatal error under 'Stop'
$S = $PSScriptRoot
$user = "$(Get-Content -LiteralPath "$S\office-spare-user.txt" -ErrorAction SilentlyContinue | Select-Object -First 1)".Trim()
if (-not $user) { Write-Output 'office spare: not set up yet - nothing was tested'; exit 6 }
$root = "$(Get-Content -LiteralPath "$S\office-spare-root.txt" -ErrorAction SilentlyContinue | Select-Object -First 1)".Trim(); if (-not $root) { $root = 'C:\PhoenixSpare' }
$rootFwd = $root -replace '\\', '/'
$addr = "$(& "$S\spare-address.ps1" -HostAlias phoenix-office-spare -AddressFile office-spare-address.txt -UserFile office-spare-user.txt | Select-Object -Last 1)".Trim()
if ($LASTEXITCODE -ne 0) { Write-Output 'office spare: not answering (this laptop is not in the office, or the PC is off) - nothing was tested'; exit 6 }
$key = Join-Path $env:USERPROFILE '.ssh\phoenix_spare_ed25519'
$scpExe = "$env:SystemRoot\System32\OpenSSH\scp.exe"
$sshOpts = @('-o', 'BatchMode=yes', '-o', 'ConnectTimeout=20', '-o', 'LogLevel=ERROR', '-o', 'HostKeyAlias=phoenix-office-spare', '-o', 'StrictHostKeyChecking=yes', '-i', $key)
$dest = "${user}@${addr}"
$id = '{0}-{1}' -f (Get-Date -Format 'MMdd-HHmmss'), $PID
function OS([string]$cmd) { & "$S\office-spare.ps1" -Command $cmd -ConnectTimeout 20 -Address $addr }

$spareMain = "$(OS 'git -C "$PHX\phoenix-workforce" rev-parse --verify -q refs/spare/base; if ($LASTEXITCODE) { git -C "$PHX\phoenix-workforce" rev-parse HEAD }' | Select-Object -Last 1)".Trim()
if ($spareMain -notmatch '^[0-9a-f]{40}$') { Write-Output "office spare: could not read its copy of main ($spareMain) - nothing was tested"; exit 6 }
git -C $Path cat-file -e "$spareMain^{commit}" 2>$null
if ($LASTEXITCODE) { git -C $Path fetch -q origin main 2>$null; git -C $Path cat-file -e "$spareMain^{commit}" 2>$null }
if ($LASTEXITCODE) { throw "this checkout does not have commit $spareMain - run git fetch origin" }

$tmp = Join-Path $env:TEMP "office-test-$id"; New-Item -ItemType Directory -Force $tmp | Out-Null
$code = 1
try {
  OS 'New-Item -ItemType Directory -Force "$PHX\inbox", "$PHX\runs" | Out-Null' | Out-Null
  # Top the spare's base up to this checkout's origin/main with only the new commits, so the patch stays small.
  $originMain = (git -C $Path rev-parse origin/main 2>$null | Select-Object -First 1)
  if ($originMain -and $originMain -ne $spareMain) {
    git -C $Path merge-base --is-ancestor $spareMain $originMain 2>$null
    if ($LASTEXITCODE -eq 0) {
      git -C $Path bundle create "$tmp\base.bundle" "$spareMain..origin/main" 2>$null | Out-Null
      if (Test-Path "$tmp\base.bundle") {
        & $scpExe @sshOpts "$tmp\base.bundle" "${dest}:$rootFwd/inbox/base-$id.bundle"
        # Built in a variable first: inline inside "$(...)" PowerShell 5.1 cuts the string at its first escaped quote.
        $baseCmd = "git -C `"`$PHX\phoenix-workforce`" fetch -q `"`$PHX\inbox\base-$id.bundle`" '+refs/remotes/origin/main:refs/spare/base' 2>&1 | Out-Null; `$c = `$LASTEXITCODE; Remove-Item `"`$PHX\inbox\base-$id.bundle`" -ErrorAction SilentlyContinue; 'BASE ' + `$c"
        $b = "$(OS $baseCmd | Select-Object -Last 1)"
        if ($b -eq 'BASE 0') { $spareMain = $originMain }
      }
    }
  }
  # The exact state to test, staged on a throwaway index; git writes the patch file itself (a pipe would re-encode it).
  $revSha = ''
  $env:GIT_INDEX_FILE = "$tmp\index"
  try {
    if ($Rev) {
      $revSha = (git -C $Path rev-parse "$Rev^{commit}" 2>$null | Select-Object -First 1)
      if (-not $revSha) { throw "no such commit here: $Rev" }
      git -C $Path read-tree $revSha
      $head = $revSha.Substring(0, 9)
    } else {
      git -C $Path read-tree HEAD; git -C $Path -c core.safecrlf=false add -A 2>$null | Out-Null
      $head = (git -C $Path rev-parse --short HEAD).Trim()
    }
    git -C $Path diff --cached --binary --output="$tmp\run.patch" $spareMain
    $wantTree = (git -C $Path write-tree).Trim()
  } finally { Remove-Item Env:\GIT_INDEX_FILE -ErrorAction SilentlyContinue }
  $patchKB = [int]((Get-Item "$tmp\run.patch").Length / 1KB)
  & $scpExe @sshOpts "$tmp\run.patch" "${dest}:$rootFwd/inbox/run-$id.patch"
  if ($LASTEXITCODE) { throw 'copy to the office spare failed' }

  $remote = @"
`$ErrorActionPreference = 'Continue'
`$env:PATH = 'C:\Program Files\Git\bin;C:\Program Files\Git\usr\bin;' + `$env:Path   # Git's bash first: the WSL bash.exe in WindowsApps fails the ci.yml step tests
# Seven test sites copy the env into a plain object and read env.PATH, which is undefined when Windows spells it 'Path'.
`$p = `$env:Path; [Environment]::SetEnvironmentVariable('Path', `$null, 'Process'); [Environment]::SetEnvironmentVariable('PATH', `$p, 'Process')
"office spare: tests on node `$(node -v)"
`$repo = Join-Path `$PHX 'phoenix-workforce'; `$run = Join-Path `$PHX 'runs\$id'; `$patch = Join-Path `$PHX 'inbox\run-$id.patch'
function Remove-Run([string]`$dir) {
  if (Test-Path "`$dir\node_modules") { cmd /c rmdir "`$dir\node_modules" | Out-Null }   # the junction first, never what it points at
  git -C `$repo worktree remove --force `$dir 2>&1 | Out-Null
  if (Test-Path `$dir) { Remove-Item -Recurse -Force `$dir -ErrorAction SilentlyContinue }
}
# Below normal: the person at this PC and the fingerprint sync come first. Child node processes inherit it.
try { (Get-Process -Id `$PID).PriorityClass = 'BelowNormal' } catch { }
# One run at a time: an exclusive handle on the lock file, released when this session ends however it ends.
# One test run at a time, FIRST COME FIRST SERVED (owner, 20 Dec 2026: "Make it fair" - until then every waiting run
# retried every 10 s and the luckiest won, so a run could lose for its whole hour). Each waiting run holds a ticket in
# queue\ named by when it arrived; only the oldest live ticket may take the lock. A live ticket is held open without
# delete sharing, so a waiter can delete only a ticket whose run has died. The same block is in aegis-office-test.ps1.
`$q = Join-Path `$PHX 'queue'; New-Item -ItemType Directory -Force `$q | Out-Null
`$ticketPath = Join-Path `$q ('{0:D19}-$id.ticket' -f [DateTime]::UtcNow.Ticks)
`$ticket = [IO.File]::Open(`$ticketPath, 'CreateNew', 'ReadWrite', 'Read')
`$lock = `$null; `$said = -1; `$deadline = (Get-Date).AddMinutes($WaitMinutes)
while (-not `$lock) {
  `$ahead = 0
  foreach (`$t in @(Get-ChildItem `$q -Filter '*.ticket' | Sort-Object Name)) {
    if (`$t.FullName -eq `$ticketPath) { break }
    try { [IO.File]::Delete(`$t.FullName) } catch { `$ahead++ }
  }
  if (-not `$ahead) { try { `$lock = [IO.File]::Open((Join-Path `$PHX 'test.lock'), 'OpenOrCreate', 'ReadWrite', 'None') } catch { } }
  if (`$lock) { break }
  if (`$ahead -ne `$said) { "office spare: another test run is going - waiting for it (`$ahead waiting ahead of this one)"; `$said = `$ahead }
  if ((Get-Date) -gt `$deadline) { `$ticket.Close(); Remove-Item -LiteralPath `$ticketPath -ErrorAction SilentlyContinue; 'gave up after $WaitMinutes minutes waiting for the office spare'; exit 5 }
  Start-Sleep 5
}
`$ticket.Close(); Remove-Item -LiteralPath `$ticketPath -ErrorAction SilentlyContinue
try {
  `$ramDeadline = (Get-Date).AddMinutes(20); `$ramSaid = `$false
  while (((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1024) -lt $MinFreeMb) {
    if (-not `$ramSaid) { "office spare: under $MinFreeMb MB free - waiting for memory before the tests start"; `$ramSaid = `$true }
    if ((Get-Date) -gt `$ramDeadline) { 'gave up after 20 minutes waiting for $MinFreeMb MB free on the office spare - nothing was tested'; exit 5 }
    Start-Sleep 15
  }
  Get-ChildItem (Join-Path `$PHX 'runs') -Directory -ErrorAction SilentlyContinue | ForEach-Object { Remove-Run `$_.FullName }
  git -C `$repo worktree prune
  git -C `$repo config core.autocrlf false   # like CI: LF in the working tree
  git -C `$repo update-ref refs/remotes/origin/main $spareMain   # the changed-files lint diffs against origin/main
  `$start = if ('$revSha' -and ((git -C `$repo cat-file -t '$revSha' 2>`$null) -eq 'commit')) { '$revSha' } else { '$spareMain' }
  git -C `$repo -c core.fsmonitor=false worktree add -q --detach `$run `$start 2>&1 | Out-Null
  if (-not (Test-Path `$run)) { 'could not make the test folder on the office spare'; exit 3 }
  cmd /c mklink /J "`$run\node_modules" "`$repo\node_modules" | Out-Null
  Set-Location `$run
  if (`$start -ne '$revSha' -and (Get-Item `$patch).Length -gt 0) {
    git -c core.fsmonitor=false apply --index --whitespace=nowarn `$patch 2>&1 | ForEach-Object { "`$_" }
    if (`$LASTEXITCODE) { 'the patch did not apply on the office spare'; exit 3 }
  }
  # Refuse to test anything but the exact files that were meant.
  `$got = (git write-tree).Trim()
  git -c core.fsmonitor=false update-index -q --refresh 2>&1 | Out-Null
  `$off = @(git -c core.fsmonitor=false diff --name-only 2>`$null)
  if (`$got -ne '$wantTree' -or `$off.Count) {
    "REFUSED: the office spare's files (tree `$got, `$(`$off.Count) files off) are not the state sent (tree $wantTree) - nothing was tested"
    `$off | Select-Object -First 10 | ForEach-Object { "  off: `$_" }
    exit 4
  }
  "office spare: running the state of $head in a fresh folder ($patchKB KB on top of its copy of main)"
  $Command
  `$code = `$LASTEXITCODE
} finally {
  Set-Location `$PHX
  Remove-Run `$run
  Remove-Item `$patch -ErrorAction SilentlyContinue
  Remove-Item -LiteralPath `$PSCommandPath -ErrorAction SilentlyContinue
  if (`$lock) { `$lock.Close() }
}
exit `$code
"@
  # Sent as a FILE, not inline: a one-test harness (spare-test-one.ps1) carried in the command would pass Windows'
  # 32,767-character command line once it is encoded twice.
  [IO.File]::WriteAllText("$tmp\run.ps1", $remote, (New-Object Text.UTF8Encoding($true)))
  & $scpExe @sshOpts "$tmp\run.ps1" "${dest}:$rootFwd/inbox/run-$id.ps1"
  if ($LASTEXITCODE) { throw 'copy of the run script to the office spare failed' }
  OS "& `"`$PHX\inbox\run-$id.ps1`"; exit `$LASTEXITCODE"
  $code = $LASTEXITCODE
} finally { Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue }
exit $code
