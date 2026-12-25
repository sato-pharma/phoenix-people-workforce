<#
Saves the Claude key that is on the clipboard as ANTHROPIC_API_KEY_2 on Railway, on BOTH Phoenix services
(phoenix-people-workforce and phoenix-workforce-worker, project Phoenix-HR-Workforce, environment production).

Why ANTHROPIC_API_KEY_2: until 25 Dec 2026 it held a second key of the SAME Claude account as ANTHROPIC_API_KEY,
so it backed nothing up. A key of another, funded account there is asked the moment the first one is refused.

The key is a live credential, so moving it is the owner's own act: he copies it, then runs this. It is read from the
clipboard, tried with two one-word questions to Claude, handed to Railway on standard input (no command line, no
history), read back to prove it was stored whole, and never printed or written to a file. The clipboard is cleared
at the end. Railway restarts Phoenix with the new key by itself.

  & ~/.claude/scripts/phoenix-claude-key-to-railway.ps1             # the real run
  & ~/.claude/scripts/phoenix-claude-key-to-railway.ps1 -SelfTest   # reads no clipboard, sets nothing

Exit codes: 0 saved on both - 1 no usable key on the clipboard - 2 Railway refused - 3 the read-back differs
- 4 the Railway command line is missing. Modelled on satoslim-easyorders-key-to-railway.ps1.
#>
param([switch]$SelfTest)

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$Name        = 'ANTHROPIC_API_KEY_2'
$Project     = 'dc218ad3-99b7-4aff-be38-953a57524a71'
$Services    = @('phoenix-people-workforce', 'phoenix-workforce-worker')
$Environment = 'production'
$Models      = @('claude-haiku-5-5', 'claude-sonnet-5-5')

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


function Test-ClaudeKey([string]$Value) {
  return ($Value -cmatch '^sk-ant-(api|usr)[A-Za-z0-9_-]{40,200}$')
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
  $node = (Get-Command node -ErrorAction SilentlyContinue).Source
  if (-not $node) { return @{ Ran = $false; Ok = $true; Got = 'node is not on the path'; Want = '' } }
  $fake = 'abcdef12-3456-4789-abcd-ef1234567890'
  $js = 'let b=[];process.stdin.on(''data'',d=>b.push(d));process.stdin.on(''end'',()=>{const x=Buffer.concat(b);console.log(x.length+'':''+x.slice(0,3).toString(''hex'')+'':''+x.slice(-2).toString(''hex''))})'
  $echo = Invoke-Native $node @('-e', $js) $fake
  $want = "$($fake.Length):616263:3930"
  return @{ Ran = $true; Ok = ($echo.Out.Trim() -eq $want); Got = $echo.Out.Trim(); Want = $want }
}

function Test-Live([string]$Key, [string]$Model) {
  # One word asked of Claude with this key. Returns Ok and Claude's own reason, never the key.
  $body = '{"model":"' + $Model + '","max_tokens":16,"messages":[{"role":"user","content":"Say ok"}]}'
  try {
    $r = Invoke-WebRequest -Uri 'https://api.anthropic.com/v1/messages' -Method Post -Body $body -ContentType 'application/json' -Headers @{ 'x-api-key' = $Key; 'anthropic-version' = '2023-06-01' } -UseBasicParsing -TimeoutSec 40
    return @{ Ok = ($r.StatusCode -eq 200); Why = "HTTP $($r.StatusCode)" }
  } catch {
    $why = [string]$_.Exception.Message
    if ($_.ErrorDetails -and $_.ErrorDetails.Message) { $why = [string]$_.ErrorDetails.Message }
    elseif ($_.Exception.Response) {
      try { $why = (New-Object IO.StreamReader($_.Exception.Response.GetResponseStream())).ReadToEnd() } catch { }
    }
    if ($Key) { $why = $why.Replace($Key, '<key>') }
    return @{ Ok = $false; Why = $why }
  }
}

function Read-StoredValue([string]$Service) {
  # Railway's JSON list carries raw values; it stays in this process and is never printed.
  $r = Invoke-Native $Railway @('variable', 'list', '--json', '-p', $Project, '-s', $Service, '-e', $Environment) ''
  if ($r.Code -ne 0) { return @{ Ok = $false; Why = 'Railway did not answer the read-back' } }
  try { $all = $r.Out | ConvertFrom-Json } catch { return @{ Ok = $false; Why = 'the list was not JSON' } }
  return @{ Ok = $true; Value = [string]$all.$Name }
}

$Railway = Find-Railway
if (-not $Railway) {
  Write-Host 'NOT SAVED: this terminal cannot find the Railway command line. Nothing was read or set.' -ForegroundColor Red
  exit 4
}

if ($SelfTest) {
  $script:failed = 0
  function Check([string]$Label, [bool]$Pass) {
    if ($Pass) { Write-Host "ok    $Label" } else { Write-Host "FAIL  $Label" -ForegroundColor Red; $script:failed++ }
  }
  $shape = 'A' * 80
  Check 'an sk-ant-api key passes the guard' (Test-ClaudeKey "sk-ant-api03-$shape")
  Check 'an sk-ant-usr key passes the guard' (Test-ClaudeKey "sk-ant-usr-$shape")
  Check 'an empty clipboard is refused' (-not (Test-ClaudeKey ''))
  Check 'an OpenAI key is refused' (-not (Test-ClaudeKey "sk-proj-$shape"))
  Check 'an admin key is refused' (-not (Test-ClaudeKey "sk-ant-admin01-$shape"))
  Check 'ordinary text is refused' (-not (Test-ClaudeKey 'merge 1015 when green'))
  $pipe = Test-Pipe
  Check "standard input arrives whole ($($pipe.Got))" ([bool]($pipe.Ran -and $pipe.Ok))
  $bad = Test-Live "sk-ant-api03-$shape" $Models[0]
  Check "Claude is reached, and refuses a made-up key" ((-not $bad.Ok) -and ($bad.Why -match 'authentication_error|invalid'))
  $v = Invoke-Native $Railway @('--version') ''
  Check "the Railway command line answers ($($v.Out.Trim()))" ($v.Code -eq 0)
  if ($script:failed -gt 0) { Write-Host "$($script:failed) check(s) failed" -ForegroundColor Red; exit 1 }
  Write-Host 'self-test passed: the clipboard was not read and nothing was set'
  exit 0
}

$key = ([string](Get-Clipboard -Raw)).Trim()
if (-not (Test-ClaudeKey $key)) {
  Write-Host 'NOT SAVED: the clipboard does not hold a Claude key. Copy the new key (it starts sk-ant-), then run this again.' -ForegroundColor Red
  exit 1
}
foreach ($m in $Models) {
  $live = Test-Live $key $m
  if (-not $live.Ok) {
    Write-Host "NOT SAVED: Claude refused this key ($m). Nothing was changed. Claude's reason:" -ForegroundColor Red
    Write-Host $live.Why
    exit 1
  }
}
Write-Host 'Claude answered with this key. Saving it...'

$pipe = Test-Pipe
if (-not $pipe.Ok) {
  Write-Host 'NOT SAVED: this terminal changes what is sent. Nothing was set.' -ForegroundColor Red
  exit 2
}
foreach ($s in $Services) {
  $set = Invoke-Native $Railway @('variable', 'set', $Name, '--stdin', '-p', $Project, '-s', $s, '-e', $Environment) $key
  if ($set.Code -ne 0) {
    Write-Host "NOT SAVED on $s (exit $($set.Code)). $((($set.Err + ' ' + $set.Out).Replace($key, '<key>')).Trim())" -ForegroundColor Red
    exit 2
  }
  $stored = Read-StoredValue $s
  if ((-not $stored.Ok) -or ($stored.Value -cne $key)) {
    Write-Host "SAVED on $s, but the read-back did not match." -ForegroundColor Red
    exit 3
  }
  Write-Host "saved on $s"
}
try {
  Add-Type -AssemblyName System.Windows.Forms
  [System.Windows.Forms.Clipboard]::Clear()
} catch { try { Set-Clipboard -Value ' ' } catch { } }

Write-Host 'SAVED: Phoenix has the new Claude key on both services. The clipboard is cleared.' -ForegroundColor Green
Write-Host 'Tell Claude: the key is saved'
exit 0
