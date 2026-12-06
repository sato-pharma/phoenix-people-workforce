<#
.SYNOPSIS
  Puts the office-spare setup on the Phoenix USB stick the moment it is plugged into this laptop, then ejects it
  (owner, 2026-12-06: "I will connect the flash memory that you used for the home spare ... and you automate everything").

  Waits up to -Hours for a removable drive (the stick labelled ESD-USB first, else the only removable drive), then:
    - writes <stick>\SETUP OFFICE SPARE.cmd (the double-click) and <stick>\phoenix\office-spare-setup.ps1, and checks
      both against their sources by SHA-256;
    - if the stick already carries phoenix\office-spare-result.txt (the office PC's own result), prints its last lines;
    - never deletes or replaces anything else on the stick (its phoenix\fix.sh for the home spare stays);
    - ejects the stick so it can be pulled out at once.
  On the office PC: double-click "SETUP OFFICE SPARE", press Yes. Log: ~/.claude/logs/office-spare.log
  Exit 0 written, 1 a copy did not verify, 2 no stick within the wait.
#>
param([double]$Hours = 12, [switch]$NoEject)
$ErrorActionPreference = 'Continue'
$S = $PSScriptRoot
$log = Join-Path $env:USERPROFILE '.claude\logs\office-spare.log'
function Log($m) { $l = '{0} {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $m; Write-Output $l; Add-Content -LiteralPath $log -Value $l -Encoding utf8 }
$files = @(
  @{ From = Join-Path $S 'office-spare-setup.cmd'; To = 'SETUP OFFICE SPARE.cmd' },
  @{ From = Join-Path $S 'office-spare-setup.ps1'; To = 'phoenix\office-spare-setup.ps1' }
)
# The installers (6 Dec 2026: the office PC's own name lookups failed, so it downloads nothing): every file the manifest
# names, then the manifest itself, into <stick>\phoenix\offline. Fetched and checked by office-spare-offline-fetch.ps1.
$offline = Join-Path $env:USERPROFILE '.claude\office-spare-offline'
if (Test-Path -LiteralPath "$offline\manifest.txt") {
  foreach ($l in Get-Content -LiteralPath "$offline\manifest.txt") { $n = ("$l".Trim() -split '\s+', 2)[1]; if ($n) { $files += @{ From = Join-Path $offline $n; To = "phoenix\offline\$n" } } }
  $files += @{ From = "$offline\manifest.txt"; To = 'phoenix\offline\manifest.txt' }
}
foreach ($f in $files) { if (-not (Test-Path -LiteralPath $f.From)) { Log "source missing: $($f.From)"; exit 1 } }

function Get-Stick {
  $rem = @([IO.DriveInfo]::GetDrives() | Where-Object { $_.DriveType -eq 'Removable' -and $_.IsReady })
  $esd = $rem | Where-Object { $_.VolumeLabel -eq 'ESD-USB' } | Select-Object -First 1
  if ($esd) { return $esd }
  if ($rem.Count -eq 1) { return $rem[0] }
}

Log "waiting up to $Hours h for the USB stick on this laptop"
$deadline = (Get-Date).AddHours($Hours)
$stick = $null
while (-not $stick) {
  $stick = Get-Stick
  if ($stick) { break }
  if ((Get-Date) -gt $deadline) { Log 'no USB stick appeared - nothing written'; exit 2 }
  Start-Sleep 3
}
Start-Sleep 2   # let Windows finish mounting it
$root = $stick.RootDirectory.FullName
Log ("stick found: {0} label '{1}' {2}, {3:n1} GB free" -f $root, $stick.VolumeLabel, $stick.DriveFormat, ($stick.AvailableFreeSpace / 1GB))

$result = Join-Path $root 'phoenix\office-spare-result.txt'
if (Test-Path -LiteralPath $result) { Log ('the office PC''s result is on the stick: ' + ((Get-Content -LiteralPath $result -Tail 3) -join ' || ')) }

$bad = 0
foreach ($f in $files) {
  $to = Join-Path $root $f.To
  $dir = Split-Path -Parent $to
  if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Force $dir | Out-Null }   # never the drive's root
  Copy-Item -LiteralPath $f.From -Destination $to -Force
  $a = (Get-FileHash -LiteralPath $f.From -Algorithm SHA256).Hash
  $b = if (Test-Path -LiteralPath $to) { (Get-FileHash -LiteralPath $to -Algorithm SHA256).Hash } else { 'missing' }
  if ($a -eq $b) { Log "written and verified: $to" } else { Log "DID NOT VERIFY: $to"; $bad++ }
}
if ($bad) { exit 1 }

if (-not $NoEject) {
  [GC]::Collect()
  try {
    (New-Object -ComObject Shell.Application).Namespace(17).ParseName($root.TrimEnd('\')).InvokeVerb('Eject')
    $gone = $false; foreach ($i in 1..10) { Start-Sleep 1; if (-not (Test-Path -LiteralPath $root)) { $gone = $true; break } }
    Log $(if ($gone) { 'stick ejected - pull it out and plug it into the office PC' } else { 'asked Windows to eject the stick; if it is still listed, it is safe to pull once the light stops' })
  } catch { Log "could not eject the stick ($($_.Exception.Message)); it is safe to pull once its light stops" }
}
exit 0
