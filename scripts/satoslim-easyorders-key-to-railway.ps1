<#
Saves the Easy Orders key that is on the clipboard as EASY_ORDERS_API_KEY on Railway
(project Phoenix-HR-Workforce, service phoenix-people-workforce, environment production).

Only needed if Easy Orders will not add "orders:update" to the existing "Orders" key and a NEW key has to be
made (Settings -> Public API, with orders:read and orders:update). The key Phoenix uses is the key's ID column
(a UUID such as 1a2b3c4d-....), never the "ek_..." text: both ek_ values were refused "Api-Key not valid".

Why a script and not a session: the key is a live credential, so moving it is the owner's own act. He copies
the ID, then runs this. The key is read from the clipboard, handed to the Railway command line on standard input
(so it is in no command line and no shell history), read back to prove it was stored whole, and never printed or
written to a file. The clipboard is cleared once the key is proven stored.

Railway restarts production with the new variable by itself (a few minutes). No session reads the key at any
point; a session only checks afterwards that Phoenix's writes stopped answering "Waiting for the Easy Orders key".

  & ~/.claude/scripts/satoslim-easyorders-key-to-railway.ps1             # the real run
  & ~/.claude/scripts/satoslim-easyorders-key-to-railway.ps1 -SelfTest   # reads no clipboard, sets nothing, reads no variable

Exit codes: 0 saved and read back whole - 1 the clipboard holds no Easy Orders key ID - 2 Railway refused
- 3 saved but the read-back differs - 4 the Railway command line is missing.
Written 8 Dec 2026 for the Satoslim bot's Easy Orders writes (PR 1015); modelled on satoslim-meta-token-to-railway.ps1.
#>
param([switch]$SelfTest)

$ErrorActionPreference = 'Stop'
$Name        = 'EASY_ORDERS_API_KEY'
$Project     = 'dc218ad3-99b7-4aff-be38-953a57524a71'
$Service     = 'phoenix-people-workforce'
$Environment = 'production'

function Find-Railway {
  # Railway's command line is an npm global, and this laptop has TWO views of where that is: the app's Terminal
  # panel sees D:\C-Offload\Roaming\npm, while a session's own shell sees it under %APPDATA%\npm (measured 8 Dec
  # 2026 with the Meta token script). So ask this shell's own PATH first, then both folders.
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
  $exe = Get-Command railway.exe -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($exe -and $exe.Source) { return $exe.Source }
  return $null
}
$Railway = Find-Railway

function Test-EasyOrdersKey([string]$Value) {
  # The key's ID column is a UUID.
  return ($Value -match '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$')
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
  # Under code page 65001 .NET opens the child's standard input with a byte-order mark, which would become the
  # first three bytes of the stored key. A mark-less encoding for the moment of the start prevents it.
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
  # Sends a FAKE key-shaped value through the same pipe and reads back its byte count and its first and last
  # bytes. Run before the real key, so a terminal that alters the bytes sets nothing.
  $node = (Get-Command node -ErrorAction SilentlyContinue).Source
  if (-not $node) { return @{ Ran = $false; Ok = $true; Got = 'node is not on the path'; Want = '' } }
  $fake = 'abcdef12-3456-4789-abcd-ef1234567890'
  $js = 'let b=[];process.stdin.on(''data'',d=>b.push(d));process.stdin.on(''end'',()=>{const x=Buffer.concat(b);console.log(x.length+'':''+x.slice(0,3).toString(''hex'')+'':''+x.slice(-2).toString(''hex''))})'
  $echo = Invoke-Native $node @('-e', $js) $fake
  $want = "$($fake.Length):616263:3930"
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
  Write-Host 'Tell Claude: the Easy Orders key script cannot find Railway'
  exit 4
}

if ($SelfTest) {
  $failed = 0
  function Check([string]$Label, [bool]$Pass) {
    if ($Pass) { Write-Host "ok    $Label" } else { Write-Host "FAIL  $Label" -ForegroundColor Red; $script:failed++ }
  }
  Check 'a key ID (UUID) passes the guard' (Test-EasyOrdersKey 'abcdef12-3456-4789-abcd-ef1234567890')
  Check 'an empty clipboard is refused' (-not (Test-EasyOrdersKey ''))
  Check 'the ek_ text is refused' (-not (Test-EasyOrdersKey 'ek_abcdefghijklmnopqrstuvwxyz0123456789'))
  Check 'ordinary text is refused' (-not (Test-EasyOrdersKey 'merge 1015 when green'))
  Check 'a UUID with a space inside is refused' (-not (Test-EasyOrdersKey 'abcdef12-3456-4789 abcd-ef1234567890'))
  $pipe = Test-Pipe
  Check 'node is on the path for the standard-input check' ([bool]$pipe.Ran)
  Check "standard input arrives whole, no byte-order mark, no newline ($($pipe.Got) against $($pipe.Want))" ([bool]($pipe.Ran -and $pipe.Ok))
  $v = Invoke-Native $Railway @('--version') ''
  Check "the Railway command line answers ($($v.Out.Trim())) from $Railway" ($v.Code -eq 0)
  Write-Host "console code page: in $([Console]::InputEncoding.CodePage), out $([Console]::OutputEncoding.CodePage)"
  if ($failed -gt 0) { Write-Host "$failed check(s) failed" -ForegroundColor Red; exit 1 }
  Write-Host 'self-test passed: nothing was read from the clipboard, no variable was read and nothing was set'
  exit 0
}

$key = [string](Get-Clipboard -Raw)
if ($null -eq $key) { $key = '' }
$key = $key.Trim()
if (-not (Test-EasyOrdersKey $key)) {
  Write-Host 'NOT SAVED: the clipboard does not hold an Easy Orders key ID.' -ForegroundColor Red
  if ($key.StartsWith('ek_')) {
    Write-Host 'That is the key''s "ek_" text. Copy the key''s ID column instead (it looks like 1a2b3c4d-....), then run this again.'
  } else {
    Write-Host 'In Easy Orders -> Settings -> Public API, copy the new key''s ID (it looks like 1a2b3c4d-....), then run this again.'
  }
  exit 1
}

$pipe = Test-Pipe
if (-not $pipe.Ok) {
  Write-Host "NOT SAVED: this terminal changes what is sent ($($pipe.Got) against $($pipe.Want)). Nothing was set." -ForegroundColor Red
  Write-Host 'Tell Claude: the Easy Orders key script refused the terminal'
  exit 2
}

$set = Invoke-Native $Railway @('variable', 'set', $Name, '--stdin', '-p', $Project, '-s', $Service, '-e', $Environment) $key
if ($set.Code -ne 0) {
  $why = (($set.Err + ' ' + $set.Out).Replace($key, '<key>')).Trim()
  Write-Host "NOT SAVED: Railway refused (exit $($set.Code)). $why" -ForegroundColor Red
  exit 2
}

$stored = Read-StoredValue
if (-not $stored.Ok) {
  Write-Host "SAVED, but the read-back failed: $($stored.Why.Replace($key, '<key>'))" -ForegroundColor Yellow
  Write-Host 'Tell Claude: Easy Orders key in Railway'
  exit 3
}
if ($stored.Value -cne $key) {
  $len = 0
  if ($stored.Value) { $len = $stored.Value.Length }
  Write-Host "SAVED, but what Railway holds is not the key that was copied ($len characters against $($key.Length))." -ForegroundColor Red
  Write-Host 'Tell Claude: the Easy Orders key read-back differs'
  exit 3
}

try {
  Add-Type -AssemblyName System.Windows.Forms
  [System.Windows.Forms.Clipboard]::Clear()
} catch {
  try { Set-Clipboard -Value ' ' } catch { }
}

Write-Host "SAVED: the Easy Orders key is on Railway, production, and reads back whole ($($key.Length) characters)." -ForegroundColor Green
Write-Host 'Railway is restarting production with it now. The clipboard is cleared.'
Write-Host 'Tell Claude: Easy Orders key in Railway'
exit 0
