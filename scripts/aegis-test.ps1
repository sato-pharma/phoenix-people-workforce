<#
.SYNOPSIS
  THE way to run AEGIS's tests (AGENTS.md section 5): never on this laptop. Picks the machine by the hours Phoenix's
  tests follow (owner, 20 Dec 2026: "make the AEGIS tests follow the same office hours"; Phoenix's spare-test.ps1):
  Cairo working hours, Sunday to Thursday 09:00-16:59, the OFFICE PC first (aegis-office-test.ps1); any other time the
  HOME spare first (aegis-home-test.ps1). Either one out of reach or not ready (exit 6) -> the other one.
  A -Command is PowerShell on the office PC and bash on the home spare: keep it to a plain command both run alike
  (e.g. 'node node_modules/vitest/vitest.mjs run tests/sop.test.ts'); one in bash (&&, ||, VAR=value, export, $(...))
  goes to the home spare first, even in office hours. -Prefer office|home picks the first machine by hand.
.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File ~/.claude/scripts/aegis-test.ps1               # npm test
  powershell -NoProfile -ExecutionPolicy Bypass -File ~/.claude/scripts/aegis-test.ps1 -Evidence     # npm run test:evidence
  powershell -NoProfile -ExecutionPolicy Bypass -File ~/.claude/scripts/aegis-test.ps1 -Command 'node node_modules/vitest/vitest.mjs run tests/sop.test.ts'
#>
param([string]$Command, [string]$Path = (Get-Location).Path, [switch]$Evidence, [int]$MinFreeMb = 2048, [ValidateSet('', 'office', 'home')][string]$Prefer = '')
$cairo = [TimeZoneInfo]::ConvertTimeBySystemTimeZoneId([DateTime]::UtcNow, 'Egypt Standard Time')
$officeHours = ("$($cairo.DayOfWeek)" -notin 'Friday', 'Saturday') -and $cairo.Hour -ge 9 -and $cairo.Hour -lt 17
$bashOnly = $Command -and $Command -match '&&|\|\||^\s*[A-Z_][A-Z0-9_]*=\S|(^|;\s*)export\s|\$\('
$order = if ($Prefer) { $Prefer, $(if ($Prefer -eq 'office') { 'home' } else { 'office' }) } elseif ($officeHours -and -not $bashOnly) { 'office', 'home' } else { 'home', 'office' }
$why = if ($Prefer) { 'asked for' } elseif ($bashOnly) { 'a bash command' } elseif ($officeHours) { 'Cairo working hours' } else { 'outside Cairo working hours' }
$bound = @{} + $PSBoundParameters; $bound.Remove('Prefer')   # the runners take no -Prefer
$first = $true
foreach ($m in $order) {
  if ($first) { Write-Output ("aegis tests: {0:ddd HH:mm} Cairo, {1} - the {2} first" -f $cairo, $why, $(if ($m -eq 'office') { 'office PC' } else { 'home spare' })) }
  else { Write-Output "aegis tests: trying the $(if ($m -eq 'office') { 'office PC' } else { 'home spare' }) instead" }
  & "$PSScriptRoot\aegis-$m-test.ps1" @bound
  $code = $LASTEXITCODE
  if ($code -ne 6) { exit $code }
  $first = $false
}
Write-Output 'aegis tests: neither the office PC nor the home spare can run them - nothing was tested; the pull request''s CI runs them'
exit 6
