<#
The two keys of the Facebook hiring forms, in one go. The owner starts it once, then presses Copy twice in
Meta: the system user's token, then the app secret. Each key is recognised by its shape, checked with Meta
itself (the right app, the six permissions), saved on Railway by satoslim-meta-token-to-railway.ps1 and wiped
from the clipboard. A wrong one is refused with the reason and the script goes on waiting. No key is ever
printed or written to a file. Production restarts once, after the second key.

  & ~/.claude/scripts/facebook-hiring-keys.ps1             # the real run
  & ~/.claude/scripts/facebook-hiring-keys.ps1 -SelfTest   # reads no clipboard, saves nothing

Written 23 Dec 2026 (PR 1429, docs/owner-operations-recipes.md, "Facebook hiring forms").
#>
param([switch]$SelfTest, [int]$Minutes = 30)

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
$AppId   = '1489222662618630'
$AppName = 'Sato Pharma Hiring 2'
$Needed  = @('leads_retrieval', 'pages_manage_ads', 'pages_manage_metadata', 'pages_show_list', 'pages_read_engagement', 'ads_management')
$Saver   = Join-Path $PSScriptRoot 'satoslim-meta-token-to-railway.ps1'

function Ask-Meta([string]$Path, [string]$Key) {
  try {
    $body = Invoke-RestMethod -Uri "https://graph.facebook.com/$Path" -Headers @{ Authorization = "Bearer $Key" } -TimeoutSec 30
    return @{ Ok = $true; Body = $body }
  } catch {
    $why = [string]$_.Exception.Message
    try { $why = [string](($_.ErrorDetails.Message | ConvertFrom-Json).error.message) } catch { }
    return @{ Ok = $false; Why = $why.Replace($Key, '<key>') }
  }
}

# Each answers '' when the key is right, or the reason it is not.
function Test-Token([string]$Value) {
  $app = Ask-Meta 'app?fields=id' $Value
  if (-not $app.Ok) { return "Meta refused it: $($app.Why)" }
  if ([string]$app.Body.id -ne $AppId) { return "it was made for another app. Choose ""$AppName"" and generate again." }
  $given = Ask-Meta 'me/permissions' $Value
  # The app is already proven right, so a list Meta will not give never blocks a good token.
  if (-not $given.Ok) { Write-Host "  (Meta would not list its permissions: $($given.Why))"; return '' }
  $have = @($given.Body.data | Where-Object { $_.status -eq 'granted' } | ForEach-Object { $_.permission })
  $missing = @($Needed | Where-Object { $have -notcontains $_ })
  if ($missing.Count -gt 0) { return "these boxes were not ticked: $($missing -join ', '). Generate again with them." }
  return ''
}
function Test-Secret([string]$Value) {
  $app = Ask-Meta 'app?fields=id' "$AppId|$Value"
  if (-not $app.Ok) { return "it is not the secret of ""$AppName"": $(([string]$app.Why).Replace($Value, '<key>'))" }
  if ([string]$app.Body.id -ne $AppId) { return "it is not the secret of ""$AppName""." }
  return ''
}

function Wait-ForKey([string]$Pattern, [scriptblock]$Check) {
  $deadline = (Get-Date).AddMinutes($Minutes)
  $refused = ''
  while ((Get-Date) -lt $deadline) {
    $value = ''
    try { $value = ([string](Get-Clipboard -Raw)).Trim() } catch { }
    if ($value -cmatch $Pattern -and $value -cne $refused) {
      Write-Host '  Copied. Checking it with Meta...'
      $why = & $Check $value
      if (-not $why) { return $true }
      Write-Host "  NOT SAVED: $why" -ForegroundColor Yellow
      Write-Host '  Still waiting for the right one.'
      $refused = $value
    }
    Start-Sleep -Seconds 1
  }
  Write-Host "Nothing right was copied in $Minutes minutes, so nothing more was saved. Run this again when ready." -ForegroundColor Red
  return $false
}

if ($SelfTest) {
  $bad = 0
  function Check([string]$Label, [bool]$Pass) { if ($Pass) { Write-Host "ok    $Label" } else { Write-Host "FAIL  $Label" -ForegroundColor Red; $script:bad++ } }
  $fakeToken = 'EAA' + ('Ab9' * 70); $fakeSecret = 'ab12' * 8
  Check 'a token has the token shape' ($fakeToken -cmatch '^EAA[A-Za-z0-9_\-]{60,1000}$')
  Check 'a secret is not taken for a token' (-not ($fakeSecret -cmatch '^EAA[A-Za-z0-9_\-]{60,1000}$'))
  $t = Test-Token $fakeToken; Check "Meta refuses a made-up token ($t)" ($t -like 'Meta refused it*' -and $t -notlike "*$fakeToken*")
  $s = Test-Secret $fakeSecret; Check "Meta refuses a made-up secret ($s)" ($s -like 'it is not the secret*' -and $s -notlike "*$fakeSecret*")
  Check 'the script that saves is in place' (Test-Path -LiteralPath $Saver)
  if ($bad) { exit 1 }
  Write-Host 'self-test passed: no clipboard was read and nothing was saved'; exit 0
}

Write-Host 'Key 1 of 2 - in Meta, "Generate token", tick the six boxes, then Copy. I am watching for it.' -ForegroundColor Cyan
if (-not (Wait-ForKey '^EAA[A-Za-z0-9_\-]{60,1000}$' ${function:Test-Token})) { exit 1 }
& $Saver -Name FACEBOOK_LEADS_ACCESS_TOKEN -NoRestart
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host ''
Write-Host "Key 2 of 2 - in ""$AppName"", App settings, Basic: Show beside App secret, then copy it. I am watching for it." -ForegroundColor Cyan
if (-not (Wait-ForKey '^[0-9a-f]{32}$' ${function:Test-Secret})) { exit 1 }
& $Saver -Name FACEBOOK_LEADS_APP_SECRET
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host ''
Write-Host 'DONE: both keys are saved. Claude sees them by itself and finishes the rest.' -ForegroundColor Green
exit 0
