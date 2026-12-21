<#
.SYNOPSIS
  Runs AEGIS's tests on the HOME spare (Ubuntu, user phoenix) - the evening and weekend half of aegis-test.ps1 (owner,
  20 Dec 2026: "make the AEGIS tests follow the same office hours" as Phoenix's: the office PC Sunday to Thursday 09:00-17:00
  Cairo, the home spare otherwise). The bash twin of aegis-office-test.ps1, sharing Phoenix's test lock on the spare
  (~/phoenix/test.lock): ONE test run at a time there, Phoenix or AEGIS.

  SETS ITSELF UP ON ITS FIRST RUN: when ~/aegis/AEGIS is missing, this laptop sends the whole history as one bundle, the
  spare checks out main there and installs its packages from the lockfile. Nothing else of the spare is touched (the
  Phoenix dev server and its checkout stay as they are).

  Sends this checkout's EXACT state: its commits as a bundle plus uncommitted edits and new files as one patch; each run
  in its own fresh folder (~/aegis/runs/<id>), checked to the byte against what was sent (or refused), no .env.local (like
  CI), at low priority (nice 10: the dev server comes first), removed after. -Evidence and -Command as aegis-office-test.ps1,
  but a -Command here is BASH.
  Exit code is the tests'; 4 = refused, 5 = gave up waiting, 6 = the home spare is not reachable or not ready (no Node 24,
  no pnpm): aegis-test.ps1 then runs on the office PC.
#>
param([string]$Command, [string]$Path = (Get-Location).Path, [switch]$Evidence, [int]$MinFreeMb = 2048)
$ErrorActionPreference = 'Continue'
if ($Evidence -and $Command) { Write-Output 'aegis home test: give -Evidence or -Command, not both'; exit 4 }
if (-not $Command) { $Command = if ($Evidence) { 'node scripts/evidence.ts run' } else { 'node node_modules/vitest/vitest.mjs run' } }
$Path = (Resolve-Path -LiteralPath $Path).Path
if (-not (Test-Path -LiteralPath (Join-Path $Path 'src\lib\version.ts'))) { Write-Output "aegis home test: $Path is not an AEGIS checkout - nothing was tested"; exit 4 }

$S = $PSScriptRoot
& "$S\spare-address.ps1" *> $null
if ($LASTEXITCODE -ne 0) { Write-Output 'aegis home test: the home spare is not answering - nothing was tested'; exit 6 }
$addr = "$(& "$S\spare-address.ps1" | Select-Object -Last 1)".Trim()
$spareUser = "$(Get-Content -LiteralPath "$S\spare-user.txt" -ErrorAction SilentlyContinue | Select-Object -First 1)".Trim(); if (-not $spareUser) { $spareUser = 'phoenix' }
$dest = "$spareUser@$addr"
$key = Join-Path $env:USERPROFILE '.ssh\phoenix_spare_ed25519'
$scpExe = "$env:SystemRoot\System32\OpenSSH\scp.exe"
$sshOpts = @('-o', 'BatchMode=yes', '-o', 'ConnectTimeout=20', '-o', 'LogLevel=ERROR', '-i', $key)
$id = '{0}-{1}' -f (Get-Date -Format 'MMdd-HHmmss'), $PID
function Spare([string]$cmd) { & "$S\spare.ps1" -Command $cmd -ConnectTimeout 20 }

# Ready? Node 24 or later (AEGIS's scripts are TypeScript run by Node itself) and pnpm (or corepack to fetch it).
$ready = "$(Spare 'v=$(node -p "process.versions.node.split(\".\")[0]" 2>/dev/null); [ "${v:-0}" -ge 24 ] || { echo "NODE ${v:-none}"; exit 0; }; command -v pnpm >/dev/null || command -v corepack >/dev/null || { echo NOPNPM; exit 0; }; mkdir -p ~/aegis/inbox ~/aegis/runs; git -C ~/aegis/AEGIS rev-parse --verify -q refs/spare/base 2>/dev/null || git -C ~/aegis/AEGIS rev-parse --verify -q HEAD 2>/dev/null || echo NEW' | Select-Object -Last 1)".Trim()
if ($ready -like 'NODE *') { Write-Output "aegis home test: the home spare has Node $($ready.Substring(5)), AEGIS needs 24 or later - nothing was tested"; exit 6 }
if ($ready -eq 'NOPNPM') { Write-Output 'aegis home test: the home spare has no pnpm and no corepack - nothing was tested'; exit 6 }
$base = if ($ready -match '^[0-9a-f]{40}$') { $ready } elseif ($ready -eq 'NEW') { '' } else { Write-Output "aegis home test: could not read the home spare ($ready) - nothing was tested"; exit 6 }
if ($base) {
  git -C $Path cat-file -e "$base^{commit}" 2>$null
  if ($LASTEXITCODE) { git -C $Path fetch -q origin 2>$null; git -C $Path cat-file -e "$base^{commit}" 2>$null }
  if ($LASTEXITCODE) { Write-Output "aegis home test: this checkout does not have the home spare's commit $base - run git fetch origin"; exit 4 }
}

$headSha = (git -C $Path rev-parse HEAD).Trim(); $short = $headSha.Substring(0, 7)
$tmp = Join-Path $env:TEMP "aegis-home-test-$id"; New-Item -ItemType Directory -Force $tmp | Out-Null
$code = 1
try {
  $tag = "refs/office-test/$id"
  git -C $Path update-ref $tag $headSha
  $refs = @($tag)
  $originMain = (git -C $Path rev-parse --verify -q origin/main 2>$null | Select-Object -First 1)
  if ($originMain) {
    if (-not $base) { $refs += 'refs/remotes/origin/main' }
    elseif ($originMain -ne $base) { git -C $Path merge-base --is-ancestor $base $originMain 2>$null; if ($LASTEXITCODE -eq 0) { $refs += 'refs/remotes/origin/main' } }
  }
  $exclude = if ($base) { @("--not", $base) } else { @() }   # never "^<sha>": Windows PowerShell 5.1 splits it when the sha looks like a number (199e8...)
  $new = [int](git -C $Path rev-list --count @refs @exclude 2>$null | Select-Object -First 1)
  $haveBundle = $false
  if ($new -gt 0) {
    git -C $Path bundle create -q "$tmp\run.bundle" @refs @exclude 2>&1 | Out-Null
    $haveBundle = Test-Path "$tmp\run.bundle"
    if (-not $haveBundle) { Write-Output 'aegis home test: could not bundle the commits - nothing was tested'; exit 4 }
  }
  git -C $Path update-ref -d $tag

  $env:GIT_INDEX_FILE = "$tmp\index"
  try {
    git -C $Path read-tree HEAD; git -C $Path -c core.safecrlf=false add -A 2>$null | Out-Null
    git -C $Path diff --cached --binary --output="$tmp\run.patch" HEAD
    $changed = @(git -C $Path diff --cached --name-only HEAD)
    $wantTree = (git -C $Path write-tree).Trim()
  } finally { Remove-Item Env:\GIT_INDEX_FILE -ErrorAction SilentlyContinue }
  if ($Evidence) {
    $other = @($changed | Where-Object { $_ -ne 'validation/results.json' })
    if ($other.Count) { Write-Output "aegis home test: the evidence is run on a commit exactly - commit first ($($other.Count) uncommitted: $(($other | Select-Object -First 5) -join ', '))"; exit 4 }
    $wantTree = (git -C $Path rev-parse "HEAD^{tree}").Trim(); Set-Content -LiteralPath "$tmp\run.patch" -Value $null -NoNewline
  }
  $patchLen = (Get-Item "$tmp\run.patch").Length
  $editsNote = if ($patchLen -gt 0) { " + $($changed.Count) uncommitted file(s), $([math]::Round($patchLen / 1KB)) KB" } else { '' }

  & $scpExe @sshOpts "$tmp\run.patch" "${dest}:aegis/inbox/run-$id.patch"
  if ($LASTEXITCODE) { Write-Output 'aegis home test: copy to the home spare failed - nothing was tested'; exit 6 }
  if ($haveBundle) {
    & $scpExe @sshOpts "$tmp\run.bundle" "${dest}:aegis/inbox/run-$id.bundle"
    if ($LASTEXITCODE) { Write-Output 'aegis home test: copy to the home spare failed - nothing was tested'; exit 6 }
  }
  $copyBack = if ($Evidence) { 'cp "$run/validation/results.json" ~/aegis/inbox/results-' + $id + '.json' } else { ':' }

  $remote = @"
set -u
export CI=true NEXT_TELEMETRY_DISABLED=1
repo=~/aegis/AEGIS; run=~/aegis/runs/$id; patch=~/aegis/inbox/run-$id.patch; bundle=~/aegis/inbox/run-$id.bundle
pn() { if command -v pnpm >/dev/null; then pnpm "`$@"; else corepack pnpm "`$@"; fi; }
remove_run() { [ -L "`$1/node_modules" ] && rm -f "`$1/node_modules"; git -C "`$repo" worktree remove --force "`$1" >/dev/null 2>&1; rm -rf "`$1"; }
cleanup() { cd ~/aegis; remove_run "`$run"; for r in `$(git -C "`$repo" for-each-ref --format='%(refname)' refs/office-bundle/ 2>/dev/null); do git -C "`$repo" update-ref -d "`$r"; done; rm -f "`$patch" "`$bundle"; }
trap cleanup EXIT
# One test run at a time on the spare, Phoenix's or AEGIS's: Phoenix's own lock.
mkdir -p ~/phoenix; exec 9>~/phoenix/test.lock
# FIRST COME FIRST SERVED, the same block as spare-test.ps1 (owner, 20 Dec 2026: "Make it fair"): flock wakes every waiter at once and the fastest won, so
# a run could lose for its whole hour. Each waiting run holds a ticket in ~/phoenix/queue named by when it arrived (made
# under a .tmp name, locked, then renamed, so no waiter ever sees an unlocked live ticket); only the oldest live ticket
# may take test.lock. A ticket nobody holds belongs to a run that died, and the next waiter removes it.
mkdir -p ~/phoenix/queue; ticket=~/phoenix/queue/`$(date +%s%N)-$id
exec 8>"`$ticket.tmp"; flock 8; mv "`$ticket.tmp" "`$ticket"
trap 'rm -f "`$ticket" "`$ticket.tmp"; cleanup' EXIT
said=-1; qdeadline=`$((SECONDS + 3600))
while :; do
  ahead=0
  for t in `$(ls ~/phoenix/queue | grep -v '\.tmp`$' | sort); do
    [ ~/phoenix/queue/`$t = "`$ticket" ] && break
    if flock -n ~/phoenix/queue/`$t true 2>/dev/null; then rm -f ~/phoenix/queue/`$t; else ahead=`$((ahead + 1)); fi
  done
  [ `$ahead = 0 ] && flock -n 9 && break
  [ `$ahead != `$said ] && { echo "home spare: another test run is going - waiting for it (`$ahead waiting ahead of this one)"; said=`$ahead; }
  [ `$SECONDS -gt `$qdeadline ] && { echo 'gave up after 60 minutes waiting for the home spare - nothing was tested'; exit 5; }
  sleep 5
done
exec 8>&-; rm -f "`$ticket"
# Still short after 30 seconds and Phoenix's dev server (the phoenix-dev service) holds 1 GB or more: restart it, ONCE per run (owner, 2026-12-21:
# "Make tests restart it"); its warm-up waits for test.lock, so it cannot grow back under the tests. Same block as spare-test.ps1.
said=0; kicked=0; deadline=`$((SECONDS + 1200)); kickat=`$((SECONDS + 30))
while [ "`$(awk '/MemAvailable/ {print int(`$2/1024)}' /proc/meminfo)" -lt $MinFreeMb ]; do
  [ `$said = 0 ] && { echo 'home spare: under $MinFreeMb MB available - waiting for memory before the tests start'; said=1; }
  if [ `$kicked = 0 ] && [ `$SECONDS -ge `$kickat ]; then
    kicked=1; dev=`$(systemctl show phoenix-dev -p MemoryCurrent --value 2>/dev/null | awk '{print int(`$1/1048576)}')
    if [ "`${dev:-0}" -ge 1024 ] && sudo -n systemctl restart phoenix-dev 2>/dev/null; then echo "home spare: restarted the Phoenix dev server (it held `$dev MB) to free memory for the tests - it is back in about 2 minutes"; fi
  fi
  [ `$SECONDS -gt `$deadline ] && { echo 'gave up after 20 minutes waiting for $MinFreeMb MB on the home spare - nothing was tested'; exit 5; }
  sleep 15
done
for d in ~/aegis/runs/*/; do [ -d "`$d" ] && remove_run "`${d%/}"; done
fresh=0
if [ ! -d "`$repo/.git" ]; then git init -q -b main "`$repo" && git -C "`$repo" config core.autocrlf false; fresh=1; fi
git -C "`$repo" worktree prune
if [ -f "`$bundle" ]; then
  git -C "`$repo" fetch -q "`$bundle" '+refs/*:refs/office-bundle/*' || { echo 'the commits did not arrive on the home spare - nothing was tested'; exit 4; }
  nm=`$(git -C "`$repo" rev-parse -q --verify refs/office-bundle/remotes/origin/main) && git -C "`$repo" update-ref refs/spare/base "`$nm"
fi
if [ `$fresh = 1 ] || ! git -C "`$repo" rev-parse -q --verify HEAD >/dev/null; then
  echo 'home spare: first AEGIS run here - checking out main and installing its packages (once)'
  git -C "`$repo" checkout -q -B main refs/spare/base || { echo 'could not check out AEGIS on the home spare - nothing was tested'; exit 4; }
  (cd "`$repo" && pn install --frozen-lockfile 2>&1 | tail -3) ; [ -d "`$repo/node_modules/vitest" ] || { echo 'the packages did not install on the home spare - nothing was tested'; exit 6; }
fi
[ "`$(git -C "`$repo" cat-file -t $headSha 2>/dev/null)" = commit ] || { echo 'the home spare does not have commit $short - nothing was tested'; exit 4; }
git -C "`$repo" -c core.autocrlf=false worktree add -q --detach "`$run" $headSha >/dev/null 2>&1 || { echo 'could not make the test folder on the home spare - nothing was tested'; exit 3; }
cd "`$run"
if [ -s "`$patch" ]; then git apply --index --whitespace=nowarn "`$patch" || { echo 'the edits did not apply on the home spare - nothing was tested'; exit 3; }; fi
got=`$(git write-tree); git update-index -q --refresh >/dev/null 2>&1; off=`$(git diff --name-only | wc -l)
if [ "`$got" != $wantTree ] || [ "`$off" != 0 ]; then echo "REFUSED: the home spare's files (tree `$got, `$off files off) are not the state sent (tree $wantTree) - nothing was tested"; exit 4; fi
if [ "`$(git rev-parse :pnpm-lock.yaml)" = "`$(git -C "`$repo" rev-parse HEAD:pnpm-lock.yaml)" ] && [ -d "`$repo/node_modules/vitest" ]; then ln -s "`$repo/node_modules" node_modules; ex=`$(git rev-parse --git-path info/exclude); mkdir -p "`$(dirname "`$ex")"; grep -qx /node_modules "`$ex" 2>/dev/null || echo /node_modules >> "`$ex"; pk="the spare copy's packages"
else echo 'home spare: this lockfile differs from its copy of main - installing the packages for this run'; pn install --frozen-lockfile --prefer-offline 2>&1 | tail -3; [ -d node_modules/vitest ] || { echo 'the packages did not install - nothing was tested'; exit 3; }; pk='packages installed for this run'; fi
echo "home spare: testing $short$editsNote in a fresh folder, node `$(node -v), `$pk"
nice -n 10 bash -c '$($Command -replace "'", "'\''")'
c=`$?
$copyBack
exit `$c
"@
  [IO.File]::WriteAllText("$tmp\run.sh", $remote.Replace("`r`n", "`n"), (New-Object Text.UTF8Encoding($false)))
  & $scpExe @sshOpts "$tmp\run.sh" "${dest}:aegis/inbox/run-$id.sh"
  if ($LASTEXITCODE) { Write-Output 'aegis home test: copy of the run script to the home spare failed - nothing was tested'; exit 6 }
  Spare "bash ~/aegis/inbox/run-$id.sh; c=`$?; rm -f ~/aegis/inbox/run-$id.sh; exit `$c"
  $code = $LASTEXITCODE
  if ($Evidence) {
    & $scpExe @sshOpts "${dest}:aegis/inbox/results-$id.json" "$tmp\results.json" 2>$null
    if (Test-Path "$tmp\results.json") {
      Copy-Item "$tmp\results.json" (Join-Path $Path 'validation\results.json') -Force
      Spare "rm -f ~/aegis/inbox/results-$id.json" | Out-Null
      Write-Output "aegis home test: validation/results.json from the home spare is now in $Path - commit it on its own"
    } else { Write-Output 'aegis home test: no results came back from the home spare'; if (-not $code) { $code = 1 } }
  }
} finally {
  git -C $Path update-ref -d "refs/office-test/$id" 2>$null
  Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
}
exit $code
