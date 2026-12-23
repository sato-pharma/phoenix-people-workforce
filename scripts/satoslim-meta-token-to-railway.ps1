<#
Saves the Meta token that is on the clipboard as META_MARKETING_ACCESS_TOKEN (or the -Name given) on Railway
(project Phoenix-HR-Workforce, service phoenix-people-workforce, environment production).

Why a script and not a session: the token is a live credential, so moving it is the owner's own act.
He presses "Copy" in Meta's "Generate token" window, then runs this. The token is read from the
clipboard, handed to the Railway command line on standard input (so it is in no command line and no
shell history), read back to prove it was stored whole, and never printed or written to a file.
The clipboard is cleared once the token is proven stored.

Railway restarts production with the new variable by itself (a few minutes). No session reads the
token at any point; a session only checks afterwards, by NAME, that the variable exists.

  & ~/.claude/scripts/satoslim-meta-token-to-railway.ps1             # the real run
  & ~/.claude/scripts/satoslim-meta-token-to-railway.ps1 -SelfTest   # reads no clipboard, sets nothing

Exit codes: 0 saved and read back whole - 1 the clipboard holds no Meta token - 2 Railway refused
- 3 saved but the read-back differs - 4 the Railway command line is missing.
Written 8 Dec 2026 for the Satoslim "Meta account health" section (PR 992).
#>
param(
  [switch]$SelfTest,
  # Saves without restarting production; the next save that restarts carries this one too.
  [switch]$NoRestart,
  # META_COMMENTS_ACCESS_TOKEN (22 Dec 2026) is the token of the private replies to comments.
  # FACEBOOK_LEADS_* (22 Dec 2026) are the hiring forms' token and their Meta app's secret.
  [ValidateSet('META_MARKETING_ACCESS_TOKEN', 'META_COMMENTS_ACCESS_TOKEN', 'FACEBOOK_LEADS_ACCESS_TOKEN', 'FACEBOOK_LEADS_APP_SECRET')]
  [string]$Name = 'META_MARKETING_ACCESS_TOKEN'
)

$ErrorActionPreference = 'Stop'
$Project     = 'dc218ad3-99b7-4aff-be38-953a57524a71'
$Service     = 'phoenix-people-workforce'
$Environment = 'production'

function Find-Railway {
  # Railway's command line is an npm global, and this laptop has TWO views of where that is: the
  # app's Terminal panel sees D:\C-Offload\Roaming\npm and has no AppData\Roaming\npm at all, while
  # a session's own shell sees it under %APPDATA%\npm (measured 8 Dec 2026: the owner's first run
  # stopped with exit 4 on a path that only the session could see). So ask this shell's own PATH
  # first, and prove anything in the Terminal panel, never only in a session's shell.
  $tail = 'node_modules\@railway\cli\bin\railway.exe'
  $folders = @()
  foreach ($c in @(Get-Command railway -All -ErrorAction SilentlyContinue)) {
    if ($c.Source) { $folders += (Split-Path -Parent $c.Source) }
  }
  if ($env:APPDATA) { $folders += (Join-Path $env:APPDATA 'npm') }
  $folders += 'D:\C-Offload\Roaming\npm'
  foreach ($f in ($folders | Select-Object -Unique)) {
    $candidate = Join-Path $f $tail
    if (Test-Path -LiteralPath $candidate) { return $candidate }
  }
  # A stand-alone railway.exe on the PATH (scoop, winget) serves as well.
  $exe = Get-Command railway.exe -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($exe -and $exe.Source) { return $exe.Source }
  return $null
}
$Railway = Find-Railway

function Test-MetaToken([string]$Value) {
  # An app secret is 32 hexadecimal characters.
  if ($Name -like '*_APP_SECRET') { return ($Value -cmatch '^[0-9a-f]{32}$') }
  # Every Meta access token starts with EAA and is letters and digits only.
  return ($Value -cmatch '^EAA[A-Za-z0-9_\-]{60,1000}$')
}

function Invoke-Native([string]$File, [string[]]$Arguments, [string]$StandardInput) {
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $File
  $psi.Arguments = (($Arguments | ForEach-Object { if ($_ -match '[\s"]') { '"' + ($_ -replace '"', '\"') + '"' } else { $_ } }) -join ' ')
  $psi.UseShellExecute = $false
  $psi.RedirectStandardInput = $true
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  $psi.CreateNoWindow = $true
  # Under code page 65001 .NET opens the child's standard input with a byte-order mark, which would
  # become the first three bytes of the stored token (measured 8 Dec 2026: 216 bytes for 213). A
  # mark-less encoding for the moment of the start prevents it; the terminal's own is put back after.
  $previous = $null
  try {
    if ([Console]::InputEncoding.GetPreamble().Length -gt 0) {
      $previous = [Console]::InputEncoding
      [Console]::InputEncoding = New-Object System.Text.UTF8Encoding($false)
    }
  } catch { $previous = $null }
  try {
    $p = [System.Diagnostics.Process]::Start($psi)
  } finally {
    if ($previous) { try { [Console]::InputEncoding = $previous } catch { } }
  }
  $outTask = $p.StandardOutput.ReadToEndAsync()
  $errTask = $p.StandardError.ReadToEndAsync()
  # Raw bytes on the pipe itself: no newline added, and no byte-order mark whatever the console's code page.
  $stream = $p.StandardInput.BaseStream
  if ($StandardInput) {
    $bytes = [System.Text.Encoding]::ASCII.GetBytes($StandardInput)
    $stream.Write($bytes, 0, $bytes.Length)
    $stream.Flush()
  }
  $stream.Close()
  if (-not $p.WaitForExit(120000)) {
    try { $p.Kill() } catch { }
    return @{ Code = -1; Out = ''; Err = 'no answer after 120 seconds' }
  }
  return @{ Code = $p.ExitCode; Out = [string]$outTask.Result; Err = [string]$errTask.Result }
}

function Test-Pipe {
  # Sends a FAKE token-shaped value through the same pipe and reads back its byte count and its first
  # and last bytes. Run before the real token, so a terminal that alters the bytes sets nothing.
  $node = (Get-Command node -ErrorAction SilentlyContinue).Source
  if (-not $node) { return @{ Ran = $false; Ok = $true; Got = 'node is not on the path'; Want = '' } }
  $fake = 'EAA' + ('Ab9' * 70)
  $js = 'let b=[];process.stdin.on(''data'',d=>b.push(d));process.stdin.on(''end'',()=>{const x=Buffer.concat(b);console.log(x.length+'':''+x.slice(0,3).toString(''hex'')+'':''+x.slice(-2).toString(''hex''))})'
  $echo = Invoke-Native $node @('-e', $js) $fake
  $want = "$($fake.Length):454141:6239"
  return @{ Ran = $true; Ok = ($echo.Out.Trim() -eq $want); Got = $echo.Out.Trim(); Want = $want }
}

function Read-StoredValue {
  # Railway's JSON list carries raw values; it stays in this process and is never printed.
  $r = Invoke-Native $Railway @('variable', 'list', '--json', '-p', $Project, '-s', $Service, '-e', $Environment) ''
  if ($r.Code -ne 0) { return @{ Ok = $false; Why = ($r.Err.Trim() + ' ' + $r.Out.Trim()).Trim() } }
  try { $all = $r.Out | ConvertFrom-Json } catch { return @{ Ok = $false; Why = 'the list was not JSON' } }
  $names = @($all.PSObject.Properties | ForEach-Object { $_.Name })
  $value = $null
  if ($names -contains $Name) { $value = [string]$all.$Name }
  return @{ Ok = $true; Count = $names.Count; Present = ($names -contains $Name); Value = $value }
}

if (-not $Railway) {
  Write-Host 'NOT SAVED: this terminal cannot find the Railway command line. Nothing was read or set.' -ForegroundColor Red
  Write-Host 'Tell Claude: the token script cannot find Railway'
  exit 4
}

if ($SelfTest) {
  $failed = 0
  function Check([string]$Label, [bool]$Pass) {
    if ($Pass) { Write-Host "ok    $Label" } else { Write-Host "FAIL  $Label" -ForegroundColor Red; $script:failed++ }
  }
  # The fake wears the shape this -Name expects: an app secret is 32 hexadecimal characters.
  $fake = if ($Name -like '*_APP_SECRET') { 'ab12' * 8 } else { 'EAA' + ('Ab9' * 70) }
  Check 'a value of the right shape passes the guard' (Test-MetaToken $fake)
  Check 'an empty clipboard is refused' (-not (Test-MetaToken ''))
  Check 'ordinary text is refused' (-not (Test-MetaToken 'merge 992 when green'))
  Check 'a token with a space inside is refused' (-not (Test-MetaToken ($fake.Substring(0, 20) + ' ' + $fake.Substring(20))))
  Check 'a web address is refused' (-not (Test-MetaToken 'https://business.facebook.com/latest/settings/system_users'))
  $pipe = Test-Pipe
  Check 'node is on the path for the standard-input check' ([bool]$pipe.Ran)
  Check "standard input arrives whole, no byte-order mark, no newline ($($pipe.Got) against $($pipe.Want))" ([bool]($pipe.Ran -and $pipe.Ok))
  $v = Invoke-Native $Railway @('--version') ''
  Check "the Railway command line answers ($($v.Out.Trim())) from $Railway" ($v.Code -eq 0)
  $s = Read-StoredValue
  Check 'Railway lists the production variables by project, service and environment' ([bool]$s.Ok)
  if ($s.Ok) { Write-Host "      $($s.Count) variables; $Name present: $($s.Present)" } else { Write-Host "      $($s.Why)" }
  Write-Host "console code page: in $([Console]::InputEncoding.CodePage), out $([Console]::OutputEncoding.CodePage)"
  if ($failed -gt 0) { Write-Host "$failed check(s) failed" -ForegroundColor Red; exit 1 }
  Write-Host 'self-test passed: nothing was read from the clipboard and nothing was set'
  exit 0
}

$token = [string](Get-Clipboard -Raw)
if ($null -eq $token) { $token = '' }
$token = $token.Trim()
if (-not (Test-MetaToken $token)) {
  Write-Host 'NOT SAVED: the clipboard does not hold a Meta token.' -ForegroundColor Red
  if ($Name -like '*_APP_SECRET') { Write-Host 'In the Meta app: App settings, Basic, App secret, "Show", copy it, then run this again.' }
  else { Write-Host 'In the Meta window press "Generate token", then "Copy", then run this again.' }
  exit 1
}

$pipe = Test-Pipe
if (-not $pipe.Ok) {
  Write-Host "NOT SAVED: this terminal changes what is sent ($($pipe.Got) against $($pipe.Want)). Nothing was set." -ForegroundColor Red
  Write-Host 'Tell Claude: the token script refused the terminal'
  exit 2
}

$setArguments = @('variable', 'set', $Name, '--stdin', '-p', $Project, '-s', $Service, '-e', $Environment)
if ($NoRestart) { $setArguments += '--skip-deploys' }
$set = Invoke-Native $Railway $setArguments $token
if ($set.Code -ne 0) {
  $why = (($set.Err + ' ' + $set.Out).Replace($token, '<token>')).Trim()
  Write-Host "NOT SAVED: Railway refused (exit $($set.Code)). $why" -ForegroundColor Red
  exit 2
}

$stored = Read-StoredValue
if (-not $stored.Ok) {
  Write-Host "SAVED, but the read-back failed: $($stored.Why.Replace($token, '<token>'))" -ForegroundColor Yellow
  Write-Host 'Tell Claude: Token in Railway'
  exit 3
}
if ($stored.Value -cne $token) {
  $len = 0
  if ($stored.Value) { $len = $stored.Value.Length }
  Write-Host "SAVED, but what Railway holds is not the token that was copied ($len characters against $($token.Length))." -ForegroundColor Red
  Write-Host 'Tell Claude: the token read-back differs'
  exit 3
}

try {
  Add-Type -AssemblyName System.Windows.Forms
  [System.Windows.Forms.Clipboard]::Clear()
} catch {
  try { Set-Clipboard -Value ' ' } catch { }
}

Write-Host "SAVED: the Meta token is on Railway as $Name, production, and reads back whole ($($token.Length) characters)." -ForegroundColor Green
if ($NoRestart) { Write-Host 'The clipboard is cleared.' }
else {
  Write-Host 'Railway is restarting production with it now. The clipboard is cleared.'
  Write-Host 'Tell Claude: Token in Railway'
}
exit 0
