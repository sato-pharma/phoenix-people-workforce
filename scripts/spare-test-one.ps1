<#
  Re-run ONE test on the spare in seconds instead of a whole CI run (owner, 2026-11-23: "do spare recommendations 22,
  23 and 25" - #22).
    & ~/.claude/scripts/spare-test-one.ps1 'tests/office-golden-rule-lock.test.ts'    # a test file
    & ~/.claude/scripts/spare-test-one.ps1 runOfficeGoldenRuleLockTests               # its run function
    & ~/.claude/scripts/spare-test-one.ps1 'golden rule'                              # words from its FAIL line
    & ~/.claude/scripts/spare-test-one.ps1 'golden rule' -Path 'F:\...\_wt-foo'       # from another checkout
  It goes through spare-test.ps1 unchanged: THIS checkout's exact state (commits, edits, new files) sent as one patch,
  the spare's test lock, a fresh folder checked to the byte, no .env.local, the folder removed after. Only the command
  differs: instead of loading all 2,246 test files (tests/run-tests.ts, ~8 s of imports per part, then the suite) it
  writes a small harness into the run folder that imports the ONE file and awaits its exported run...Tests functions,
  with the permission matrix seeded before each, exactly as runTest does. A name matching several tests runs them all
  (at most 10). Exit code: 0 all passed, 1 a test failed, 4/5 as spare-test.ps1.
    & ~/.claude/scripts/spare-test-one.ps1 -Changed -Path 'F:\...\_wt-foo'                # what a PR touches, before the PR
  -CHANGED (owner, 20 Dec 2026: "Test PRs first", the "changed tests only" choice): every test whose file the branch
  changed since it left origin/main (commits, edits and new files), every test whose file imports a source or helper
  file the branch changed, and the offline contract gates (scripts/check-contracts.mjs) first, in ONE run on the
  spare. Up to -Max tests (300); wider than that it runs nothing and says so (exit 7): CI's four shards answer it.
  It waits at most 10 minutes for the test lock (a full run holds it ~43): then exit 5, nothing tested, CI answers.
  -DryRun shows what would run and runs nothing.
  A changed test file that tests/run-tests.ts never calls is named, because it would never run anywhere.
  Not the gate: CI's run of the whole suite still decides. A test that depends on another test's side effect can pass
  alone and fail in the suite (and the other way round) - the suite is the truth.
#>
param([Parameter(Position = 0)][string]$Test, [string]$Path = (Get-Location).Path, [switch]$Changed, [switch]$DryRun, [string]$Base = 'origin/main', [int]$Max = 300, [int]$WaitMinutes = 0)
$ErrorActionPreference = 'Continue'
if (-not $Test -and -not $Changed) { throw 'give a test (file, run function or words from its name), or -Changed' }
$runner = Join-Path $Path 'tests\run-tests.ts'
if (-not (Test-Path -LiteralPath $runner)) { throw "no tests\run-tests.ts under $Path - run it from a Phoenix checkout or give -Path" }
$src = Get-Content -Raw -LiteralPath $runner
# every import: function name -> file
$imports = @{}
foreach ($m in [regex]::Matches($src, 'import\s*\{([^}]*)\}\s*from\s*"\./([^"]+\.test\.ts)"')) {
  foreach ($fn in ($m.Groups[1].Value -split ',')) { $f = ($fn -split '\s+as\s+')[-1].Trim(); if ($f) { $imports[$f] = $m.Groups[2].Value } }
}
# every runTest call: name -> function. Three shapes the first pattern missed, found 23 Nov 2026 (it matched 1,406 of
# 3,167 calls): a trailing comma after the function (`runX,\n);`, about half the file), a name in single quotes, and a
# name split across lines with `+`. The name is every literal piece, joined.
$lit = '"(?:[^"\\]|\\.)*"|''(?:[^''\\]|\\.)*''|`[^`]*`'
$calls = foreach ($m in [regex]::Matches($src, "runTest\(\s*((?:$lit)(?:\s*\+\s*(?:$lit))*)\s*,\s*(\w+)\s*,?\s*\)")) {
  $name = -join ([regex]::Matches($m.Groups[1].Value, '"((?:[^"\\]|\\.)*)"|''((?:[^''\\]|\\.)*)''|`([^`]*)`') |
    ForEach-Object { $_.Groups[1].Value + $_.Groups[2].Value + $_.Groups[3].Value })
  [pscustomobject]@{ Name = $name; Fn = $m.Groups[2].Value }
}
$pick = @()
$contracts = $false
if ($Changed) {
  git -C $Path fetch -q origin main 2>$null
  $mb = "$(git -C $Path merge-base HEAD $Base)".Trim()
  if (-not $mb) { throw "no merge base between HEAD and $Base in $Path" }
  $files = @(@(git -C $Path diff --name-only $mb) + @(git -C $Path ls-files --others --exclude-standard) |
    ForEach-Object { "$_".Trim() } | Where-Object { $_ } | Sort-Object -Unique)
  $live = @($files | Where-Object { Test-Path -LiteralPath (Join-Path $Path $_) })
  $testFiles = @($live | Where-Object { $_ -match '^tests/.+\.test\.tsx?$' } | ForEach-Object { $_ -replace '^tests/', '' })
  # a source or helper file the branch changed: every test file that imports it, by the path's tail, so the relative
  # form (../src/lib/x, ./helpers/x) and the alias (@/lib/x) both match; an index file also matches by its folder
  $keys = @($files | Where-Object { $_ -match '^(src|tests)/.+\.(ts|tsx|mjs|js)$' -and $_ -notmatch '\.test\.tsx?$' -and $_ -ne 'tests/run-tests.ts' } |
    ForEach-Object { $k = ($_ -replace '^(src|tests)/', '') -replace '\.(ts|tsx|mjs|js)$', ''; $k; if ($k -match '/index$') { $k -replace '/index$', '' } })
  if ($keys) {
    $alt = ($keys | ForEach-Object { [regex]::Escape($_) }) -join '|'
    $rx = [regex]::new("/(?:$alt)(?:\.tsx?|\.mjs|\.js)?[""']")
    $testsDir = Join-Path $Path 'tests'
    foreach ($t in Get-ChildItem -LiteralPath $testsDir -Recurse -File -Filter '*.test.ts*') {
      if ($rx.IsMatch([IO.File]::ReadAllText($t.FullName))) { $testFiles += ($t.FullName.Substring($testsDir.Length + 1) -replace '\\', '/') }
    }
  }
  $testFiles = @($testFiles | Sort-Object -Unique)
  $registered = @($imports.Values | Sort-Object -Unique)
  foreach ($tf in $testFiles) { if ($tf -notin $registered -and "tests/$tf" -in $files) { Write-Output "NOT REGISTERED: tests/$tf is changed but tests/run-tests.ts never calls it, so it runs nowhere (see the add-test skill)" } }
  $pick = @($calls | Where-Object { $imports[$_.Fn] -in $testFiles })
  $contracts = Test-Path -LiteralPath (Join-Path $Path 'scripts\check-contracts.mjs')
  Write-Output ("Changed since {0} ({1}): {2} file(s); {3} test file(s) touched or importing them" -f $Base, $mb.Substring(0, 10), $files.Count, $testFiles.Count)
  if ($pick.Count -gt $Max) { Write-Output "$($pick.Count) tests are affected, more than $Max - nothing was run here; CI's four shards answer this PR"; exit 7 }
  if (-not $pick -and -not $contracts) { Write-Output 'no test is affected by this change - nothing to run'; exit 0 }
} elseif ($Test -match '\.test\.ts$') {
  $file = ($Test -replace '\\', '/') -replace '^(\./)?(tests/)?', ''
  $pick = @($calls | Where-Object { $imports[$_.Fn] -eq $file })
  if (-not $pick) { throw "tests/$file is not called from tests/run-tests.ts (a test not registered there never runs - see the add-test skill)" }
} elseif ($Test -match '^run\w+$') {
  $pick = @($calls | Where-Object { $_.Fn -eq $Test })
} else {
  $pick = @($calls | Where-Object { $_.Name -like "*$Test*" })
}
if (-not $pick -and -not $Changed) { throw "no test in tests/run-tests.ts matches '$Test'" }
if ($pick.Count -gt 10 -and -not $Changed) { throw "'$Test' matches $($pick.Count) tests - give more of the name, the file or the run function" }
$list = @(if ($contracts) { '#contracts' }) + @(foreach ($p in $pick) { if (-not $imports[$p.Fn]) { throw "$($p.Fn) is called but its import was not found" }; '{0}|{1}' -f $imports[$p.Fn], $p.Fn })
Write-Output ("Running {0} test(s) on the spare{1}:" -f $pick.Count, $(if ($contracts) { ', after the contract gates' } else { '' })); $pick | ForEach-Object { Write-Output "  - $($_.Name)" }
if ($DryRun) { exit 0 }   # -DryRun: show what would run, run nothing
# gzipped (23 Dec 2026): Windows refuses a command over 32,767 characters, and 250 tests by name passed it, so nothing ran.
$raw = [Text.Encoding]::UTF8.GetBytes(($list -join "`n"))
$mem = New-Object IO.MemoryStream; $zip = New-Object IO.Compression.GZipStream($mem, [IO.Compression.CompressionMode]::Compress)
$zip.Write($raw, 0, $raw.Length); $zip.Dispose()
$b64 = [Convert]::ToBase64String($mem.ToArray())
$harness = @'
import { spawnSync } from "node:child_process";
import { gunzipSync } from "node:zlib";
import { seedPermissionMatrixWithDefaultsForTests } from "../src/lib/auth/permissions.ts";
let wanted = gunzipSync(Buffer.from(process.env.PHX_ONE ?? "", "base64")).toString("utf8").split("\n").filter(Boolean);
let failed = 0;
if (wanted[0] === "#contracts") {
  wanted = wanted.slice(1);
  const t0 = Date.now();
  const r = spawnSync(process.execPath, ["scripts/check-contracts.mjs"], { stdio: "inherit" });
  if (r.status === 0) console.log(`PASS the contract gates (scripts/check-contracts.mjs) in ${Date.now() - t0} ms`);
  else { failed += 1; console.log(`FAIL the contract gates (scripts/check-contracts.mjs), exit ${r.status ?? r.signal}`); }
}
process.env.PHOENIX_TEST_SUITE = "1";
for (const line of wanted) {
  const [file, fn] = line.split("|");
  const t0 = Date.now();
  try {
    const mod = await import(`./${file}`);
    if (typeof mod[fn] !== "function") throw new Error(`${fn} is not exported by tests/${file}`);
    seedPermissionMatrixWithDefaultsForTests();
    await mod[fn]();
    console.log(`PASS ${fn} (tests/${file}) in ${Date.now() - t0} ms`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${fn} (tests/${file}) in ${Date.now() - t0} ms`);
    console.log(error instanceof Error ? (error.stack ?? error.message) : String(error));
  }
}
console.log(failed ? `spare laptop: ${failed} failed` : `spare laptop: all passed`);
process.exitCode = failed ? 1 : 0;
'@
$hb64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes(($harness -replace "`r", '')))
$cmd = "echo $hb64 | base64 -d > tests/.spare-one.ts && PHX_ONE=$b64 node --experimental-strip-types --experimental-specifier-resolution=node --import ./tests/register-alias-loader.mjs tests/.spare-one.ts"
$t = [Diagnostics.Stopwatch]::StartNew()
# 700 MB, not the suite's 2 GB: one file's imports, not a whole part - room even beside a running preview.
& "$PSScriptRoot\spare-test.ps1" $cmd -Path $Path -MinFreeMb 700 -WaitMinutes $(if ($WaitMinutes) { $WaitMinutes } elseif ($Changed) { 10 } else { 60 })
$code = $LASTEXITCODE
Write-Output ("spare laptop: finished in {0:n0} s, exit {1}" -f $t.Elapsed.TotalSeconds, $code)
exit $code
