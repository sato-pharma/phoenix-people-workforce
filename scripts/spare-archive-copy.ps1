<#
  Nightly second copy of the owner's document archives on the spare laptop (owner, 2026-11-23: "Do 5, 27, 30" - #27).
  Run by the scheduled task "Phoenix Spare Archive Copy" at 02:30 Cairo; a first copy can be started by hand the same way.

  WHAT IS COPIED, to /home/phoenix/archive-copy/ on the spare (its own ext4 disk, 146 GB free on 23 Nov):
    F:\Claude Scratchpad Archive                 -> claude-scratchpad-archive/   (about 11 GB on 23 Nov)
    F:\Phoenix Workforce\phoenix-workforce\xlsx  -> phoenix-xlsx/                 (the WHOLE folder, subfolders included -
                                                    the repo's own snapshot copies only the top level and two subfolders)
    F:\PHX backup\05-data-files                  -> phx-backup-data-files/        (the dated Excel snapshots)

    F:\  (his own folders)                       -> own-folders/                 (owner, 26 Dec 2026: "Copy my folders nightly".
                                                    About 8 GB. spare-own-folders.filter beside this file says what is left
                                                    out: code that is on GitHub, caches, films in the making, passwords, keys)
    F:\SOS                                       -> own-sos/        } owner, 26 Dec 2026: "Add all four". The Desktop, Documents
    Desktop, Documents, Pictures (in OneDrive)   -> own-desktop/    } and Pictures had no fresh copy since OneDrive stopped on
                                                    own-documents/  } 25 Jun 2026. spare-own-pc.filter leaves out password files,
                                                    own-pictures/   } keys and what a program makes again.

    WHERE THE FOUR LIVE (26 Dec 2026): the spare's main disk was down to 7 GB, so own-sos, own-desktop, own-documents and
    own-pictures are links in archive-copy/ to /mnt/2025/archive-copy/ (another partition of the same disk, 52 GB free that day).
    That partition does not mount after a crash (sudo ntfsfix -d, then mount); the four then FAIL here and nothing lands on the
    main disk. own-folders stays on the main disk: two of its names end in a dot, which that partition refuses.
    Password and key files stay out of every set: the two filters above, and spare-passwords.exclude for the three older ones.

  🔴 IT NEVER DELETES - not here, not on the spare. `rclone copy` adds new files and replaces changed ones; a file removed
  here stays on the spare. Excel's ~$ lock files are left out. Nothing here is read for any other purpose.
  The copy goes over the same ssh login as the tunnel (Windows OpenSSH, host phoenix-spare in ~/.ssh/config), so the
  spare's firewall needs nothing new. Log: ~/.claude/logs/spare-archive-copy.log
  🔴 THE WI-FI BETWEEN THE LAPTOPS CARRIES ONLY ABOUT 0.7 MB A SECOND (23 Nov, through the extender). An uncapped copy
  made localhost:3000 answer in 5-9 s and the ping 2.8 s, so the copy is capped at 300 KB/s (-Limit) and stops after 4
  hours (-Minutes): the first 11 GB takes about three nights, after that a night carries only the new files. Each file is
  checked by size and time, not by checksum (disable_hashcheck): a checksum costs one ssh login per file.

  A BROKEN NIGHT IS TRIED AGAIN (24 Dec 2026). Until then there was one start a night: on 16 and 21 Dec the laptop itself
  restarted in the middle and nothing was even logged, and on 23 Dec the link was cut three times (once by the extender,
  twice by moving both laptops to the 5 GHz network) and the three quick
  retries were used up. Now a folder that breaks off is tried up to 6 times, 3 minutes apart, and the task starts again
  every hour from 02:30 to 08:30; the first start that gets to the end writes the night's date in
  ~/.claude/logs/spare-archive-copy.done and the later ones stop at once. -Minutes is for the whole run, not per folder.
  EACH FILE IS CARRIED ONCE (owner, 24 Dec 2026): the archive keeps most files under two or three names; the second names are
  made on the spare by spare-archive-links.mjs instead of being sent again. If that step fails, every name is carried.
  A FAILED NIGHT IS TOLD ON HIS TELEGRAM (owner, 26 Dec 2026: "Tell me on Telegram"): one message a night, after the last start
  (08:30) and only when that night never got to the end; the same alarm line as spare-tunnel.ps1. Never for a run by hand.
  To test it without sending: PHX_ARCHIVE_ALERT_DRY=1 (writes the message in the log), PHX_ARCHIVE_ALERT_NOW=1 (as if it were after
  08:30), PHX_ARCHIVE_FAKE_DOWN=1 (the spare does not answer), PHX_ARCHIVE_FAKE_FREE_GB=2 (its disk is full), PHX_ARCHIVE_LOGDIR=<folder>.
  -Only own-desktop,own-sos copies just those sets and does not count as the night.
  Only one copy runs at a time (a lock file, released by Windows if the copy dies). By hand, whatever the date: -Force.
#>
param([switch]$DryRun, [int]$Minutes = 240, [string]$Limit = '300k', [switch]$Force, [int]$RetryWaitSeconds = 180, [string]$Only = '')
$ErrorActionPreference = 'Stop'
$logDir = $(if ($env:PHX_ARCHIVE_LOGDIR) { $env:PHX_ARCHIVE_LOGDIR } else { Join-Path $env:USERPROFILE '.claude\logs' })
$log = Join-Path $logDir 'spare-archive-copy.log'
function Log([string]$m) { $line = '{0} {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $m; Add-Content -LiteralPath $log -Value $line; Write-Output $line }
# A night begins at 02:30, so a run by hand at 01:00 still belongs to the night before.
$night = (Get-Date).AddMinutes(-150).ToString('yyyy-MM-dd')
$doneFile = Join-Path $logDir 'spare-archive-copy.done'
$toldFile = Join-Path $logDir 'spare-archive-copy.told'
$missed = @()   # what did not get across, in plain words: @{ Name; Why }
if (Test-Path -LiteralPath "$PSScriptRoot\spare-telegram.ps1") { . "$PSScriptRoot\spare-telegram.ps1" }
function Day([string]$d) { $c = [Globalization.CultureInfo]::InvariantCulture; try { [datetime]::ParseExact($d, 'yyyy-MM-dd', $c).ToString('ddd d MMM', $c) } catch { 'not known' } }
function Tell-FailedNight([string]$why) {
  $now = Get-Date; $forced = $env:PHX_ARCHIVE_ALERT_NOW -eq '1'; $dry = $env:PHX_ARCHIVE_ALERT_DRY -eq '1'
  if (($DryRun -or $Force -or $Only) -and -not $forced) { return }
  if ($now -lt $now.Date.AddHours(8.5) -and -not $forced) { return }   # another start follows this morning
  if ("$(Get-Content -LiteralPath $toldFile -ErrorAction SilentlyContinue | Select-Object -First 1)".Trim() -eq $night) { return }
  $last = "$(Get-Content -LiteralPath $doneFile -ErrorAction SilentlyContinue | Select-Object -First 1)".Trim()
  $lines = @('The nightly copy to the spare laptop did not finish.', '', "Night: $(Day $night)")
  if ($missed.Count) {
    $lines += "Not copied: $(@($missed | ForEach-Object { $_.Name } | Select-Object -Unique) -join ', ')"
    $lines += "Why: $(@($missed | ForEach-Object { $_.Why } | Select-Object -Unique) -join '; ')"
  } else { $lines += "Why: $why" }
  $lines += "Last night that worked: $(Day $last)"
  $lines += @('', 'Your files on this laptop are not affected. It tries again tonight at 02:30.')
  if ($dry) { Log ('would tell him: ' + ($lines -join ' | ')) }
  # The laptop may have just woken without internet, and Telegram refuses one now and then: ten tries, a minute apart.
  for ($i = 1; $i -le 10; $i++) {
    $r = $(try { Send-SpareTelegram -Text ($lines -join [char]10) -DryRun:$dry } catch { "not sent: $($_.Exception.Message)" })
    if ($r -eq 'sent' -or $r -like 'dry-run ok*') { break }
    if ($i -lt 10) { Start-Sleep -Seconds 60 }
  }
  Log "Telegram: $r"
  if ($r -eq 'sent' -or $r -like 'dry-run ok*') { [IO.File]::WriteAllText($toldFile, "$night`n", (New-Object Text.ASCIIEncoding)) }
}
trap { $e = "$_"; try { Log "archive copy BROKE: $e"; Tell-FailedNight 'the copy program itself stopped with an error' } catch { }; exit 1 }
if (-not $Force -and -not $DryRun -and "$(Get-Content -LiteralPath $doneFile -ErrorAction SilentlyContinue | Select-Object -First 1)".Trim() -eq $night) { Write-Output "already done for the night of $night"; exit 0 }
try { $lock = [IO.File]::Open((Join-Path $logDir 'spare-archive-copy.lock'), 'OpenOrCreate', 'ReadWrite', 'None') } catch { Write-Output 'another archive copy is running'; exit 0 }
# Is the spare there? This also finds it when its address moved, and mends the phoenix-spare shortcut the copy goes through.
function Test-Spare { if ($env:PHX_ARCHIVE_FAKE_DOWN -eq '1') { return $false }; & "$PSScriptRoot\spare-address.ps1" *> $null; return ($LASTEXITCODE -eq 0) }
if (-not (Test-Spare)) { Log 'archive copy NOT run: the home spare does not answer (off, asleep, or this laptop is on another network); tried again every hour until 08:30'; Tell-FailedNight 'the spare laptop did not answer. It is off, or this laptop is on another Wi-Fi.'; exit 1 }
$rclone = (Get-Command rclone -ErrorAction SilentlyContinue).Source
if (-not $rclone) { $rclone = Get-ChildItem "$env:LOCALAPPDATA\Microsoft\WinGet\Packages" -Recurse -Filter rclone.exe -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty FullName }
if (-not $rclone) { Log 'archive copy NOT run: rclone.exe not found'; Tell-FailedNight 'the copy program (rclone) is missing on this laptop'; exit 1 }
# The checksum commands are named on purpose: left to detect them, rclone runs a bare `md5sum` over ssh and waits for
# an end of input that Windows OpenSSH never sends, so the copy hung for ever with nothing logged (tested 23 Nov).
$remote = ":sftp,ssh='$env:SystemRoot\System32\OpenSSH\ssh.exe phoenix-spare',shell_type=unix,md5sum_command=md5sum,sha1sum_command=sha1sum,disable_hashcheck=true:archive-copy"
$sets = @(
  # the two small Excel sets first, so the big archive's time limit can never hold them back
  @{ From = 'F:\Phoenix Workforce\phoenix-workforce\xlsx'; To = 'phoenix-xlsx'; Name = 'the Phoenix Excel folder' },
  @{ From = 'F:\PHX backup\05-data-files'; To = 'phx-backup-data-files'; Name = 'the Excel snapshots' },
  @{ From = 'F:\Claude Scratchpad Archive'; To = 'claude-scratchpad-archive'; Name = 'the document archive'; Links = $true },
  # his own folders after the three above, so a new big one can never hold them back; F:\ is the biggest, so it is last
  @{ From = 'F:\SOS'; To = 'own-sos'; Name = 'SOS'; Filter = "$PSScriptRoot\spare-own-pc.filter"; NeedFreeGB = 6 },
  @{ From = "$env:USERPROFILE\OneDrive\Desktop"; To = 'own-desktop'; Name = 'Desktop'; Filter = "$PSScriptRoot\spare-own-pc.filter"; NeedFreeGB = 6; Cloud = $true },
  @{ From = "$env:USERPROFILE\OneDrive\Documents"; To = 'own-documents'; Name = 'Documents'; Filter = "$PSScriptRoot\spare-own-pc.filter"; NeedFreeGB = 6; Cloud = $true },
  @{ From = "$env:USERPROFILE\OneDrive\Pictures"; To = 'own-pictures'; Name = 'Pictures'; Filter = "$PSScriptRoot\spare-own-pc.filter"; NeedFreeGB = 6; Cloud = $true },
  @{ From = 'F:\'; To = 'own-folders'; Name = 'your folders on drive F'; Filter = "$PSScriptRoot\spare-own-folders.filter"; NeedFreeGB = 6 }
)
if ($Only) { $want = @($Only -split ',' | ForEach-Object { $_.Trim() }); $sets = @($sets | Where-Object { $want -contains $_.To }) }
$excludeFile = Join-Path $env:USERPROFILE '.claude\logs\spare-archive-links\exclude.txt'   # written by spare-archive-links.mjs
$secrets = "$PSScriptRoot\spare-passwords.exclude"   # the three older sets have no filter of their own
if (-not (Test-Path -LiteralPath $secrets)) { Log "archive copy NOT run: $secrets is missing, and without it passwords would be copied"; Tell-FailedNight 'the list that keeps passwords out is missing, so nothing was copied'; exit 1 }
$failed = 0; $stopped = $false; $tries = 6
$deadline = (Get-Date).AddMinutes($Minutes)
foreach ($s in $sets) {
  if (-not (Test-Path -LiteralPath $s.From)) { Log "skipped $($s.From): not found"; continue }
  $t = [Diagnostics.Stopwatch]::StartNew()
  $skip = @()
  if ($s.Filter -and -not (Test-Path -LiteralPath $s.Filter)) { $failed++; Log "FAILED $($s.From): $($s.Filter) is missing, and without it passwords would be copied"; $missed += @{ Name = $s.Name; Why = 'the list that keeps passwords out is missing' }; continue }
  if ($s.NeedFreeGB) {   # the spare also runs the dev server: never fill its disk
    $ErrorActionPreference = 'Continue'
    $about = $(try { "$(& $rclone about $remote --json 2>$null)" | ConvertFrom-Json -ErrorAction SilentlyContinue } catch { $null })   # no answer = no check, never a stop
    if ($env:PHX_ARCHIVE_FAKE_FREE_GB -and $about) { $about.free = [double]$env:PHX_ARCHIVE_FAKE_FREE_GB * 1GB }
    if ($about.free -and ($about.free / 1GB) -lt $s.NeedFreeGB) { $failed++; Log ("FAILED {0}: only {1:n1} GB free on the spare, {2} are kept for its own work" -f $s.From, ($about.free / 1GB), $s.NeedFreeGB); $missed += @{ Name = $s.Name; Why = "the spare's disk is nearly full" }; continue }
  }
  if ($s.Links) {
    $ErrorActionPreference = 'Continue'
    $said = "$(& node "$PSScriptRoot\spare-archive-links.mjs" plan $s.From "archive-copy/$($s.To)" $(if ($DryRun) { '--dry' }) 2>&1 | Select-Object -Last 1)"
    if ($LASTEXITCODE -eq 0) { $skip = @('--exclude-from', $excludeFile); Log $said } else { Log "every name is carried by itself this time: $said" }
  }
  for ($try = 1; $true; $try++) {
    $left = [int][math]::Floor(($deadline - (Get-Date)).TotalMinutes)
    if ($left -lt 1) { $stopped = $true; Log "stopped $($s.From) at the time limit; the next night carries on"; break }
    # Filter: links to folders on D and E are not followed, and a file that changes while it is read is taken as it is.
    # Cloud: OneDrive (stopped since 25 Jun 2026) left its mark on these files and folders, and rclone takes a marked one for
    # a link: with --skip-links it passed over 2,237 of the Desktop's 2,693 files with no error. --copy-links reads them all.
    # The encoding is rclone's own Windows list without RightPeriod: with it, a file whose name ends in a dot cannot be opened and
    # the whole set fails (26 Dec 2026, two files in F:\Dr Anwar Attachments).
    $pick = $(if ($s.Filter) { @('--filter-from', $s.Filter, $(if ($s.Cloud) { '--copy-links' } else { '--skip-links' }), '--local-no-check-updated', '--local-encoding', 'Slash,LtGt,DoubleQuote,Colon,Question,Asterisk,Pipe,BackSlash,Ctl,RightSpace,InvalidUtf8,Dot') } else { @('--exclude', '~$*', '--exclude-from', $secrets) })
    $a = @('copy', $s.From, "$remote/$($s.To)") + $pick + $skip + @('--transfers', '2', '--checkers', '4', '--bwlimit', $Limit, '--max-duration', "$($left)m", '--cutoff-mode', 'soft', '--stats-one-line', '--stats', '30m', '--stats-log-level', 'NOTICE', '--log-level', 'NOTICE', '--retries', '1')
    if ($DryRun) { $a += '--dry-run' }
    $ErrorActionPreference = 'Continue'   # rclone writes its notices to stderr, which Windows PowerShell would turn into an error
    $out = @(& $rclone @a 2>&1 | ForEach-Object { "$_" }) | Where-Object { "$_" -notmatch "Can't save config" }
    $code = $LASTEXITCODE
    $summary = "$($out | Select-Object -Last 1)" -replace '\s+', ' '
    if ($code -eq 0) { Log ("copied {0} -> {1} in {2} s{3}: {4}" -f $s.From, $s.To, [int]$t.Elapsed.TotalSeconds, $(if ($try -gt 1) { " (try $try)" } else { '' }), $summary); break }
    if ($code -eq 10) { $stopped = $true; Log ("copied part of {0} -> {1} in {2} s: stopped at the time limit; the next night carries on" -f $s.From, $s.To, [int]$t.Elapsed.TotalSeconds); break }   # 10 = --max-duration reached
    # What went wrong, in rclone's own words: the first error lines, not the closing statistics.
    $why = (@($out | Where-Object { "$_" -match 'ERROR|CRITICAL|Failed' } | Select-Object -First 2 | ForEach-Object { $l = "$_" -replace '\s+', ' '; $l.Substring(0, [math]::Min(300, $l.Length)) }) -join ' | ')
    if (-not $why) { $why = $summary }
    if ($try -ge $tries) { $failed++; Log ("FAILED {0} after {1} tries (rclone exit {2}): {3}" -f $s.From, $try, $code, $why); $missed += @{ Name = $s.Name; Why = "the copying broke off $tries times" }; break }
    Log ("broke off {0} (try {1} of {2}, rclone exit {3}), again in {4} s: {5}" -f $s.From, $try, $tries, $code, $RetryWaitSeconds, $why)
    Start-Sleep -Seconds $RetryWaitSeconds
    [void](Test-Spare)   # it may have come back on another address
  }
  # Also after a broken or stopped copy: whatever did arrive gets its other names now, the rest the next time.
  if ($skip -and -not $DryRun) {
    $said = "$(& node "$PSScriptRoot\spare-archive-links.mjs" finish "archive-copy/$($s.To)" 2>&1 | Select-Object -Last 1)"
    if ($LASTEXITCODE -ne 0 -and -not $stopped -and $code -eq 0) { $failed++; $missed += @{ Name = $s.Name; Why = 'some second names could not be made on the spare' } }
    Log $said
  }
}
if ($failed) { Log "archive copy NOT complete: $failed of $($sets.Count) folders failed; tried again every hour until 08:30"; Tell-FailedNight ''; exit 1 }
if (-not $DryRun -and -not $Only) { [IO.File]::WriteAllText($doneFile, "$night`n", (New-Object Text.ASCIIEncoding)) }
Log ('archive copy {0}{1}' -f $(if ($stopped) { "stopped at its $Minutes-minute limit; the next night carries on" } else { 'finished' }), $(if ($DryRun) { ' (dry run, nothing copied)' } else { '' }))
