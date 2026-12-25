# Restarts the Windows notification service of the signed-in user, every night (owner, 26 Dec 2026: "Restart it nightly").
# WHY: it leaks handles - 132,413 handles and 340 MB after 59 hours, about 600 handles and 15 MB after a restart.
# It closes nothing and deletes nothing; pop-ups pause for a second or two. No administrator needed.
# Task: "Windows Notifications - Nightly Restart", 05:00. Log: ~\.claude\logs\notifications-nightly-restart.log
# Undo: Unregister-ScheduledTask -TaskName 'Windows Notifications - Nightly Restart'
$ErrorActionPreference = 'Stop'
$log = Join-Path $env:USERPROFILE '.claude\logs\notifications-nightly-restart.log'
function Read-Svc {
  # the name ends in a code that changes at every sign-in, so it is looked up, never written down
  $s = @(Get-CimInstance Win32_Service | Where-Object { $_.Name -like 'WpnUserService_*' -and $_.State -eq 'Running' })
  if ($s.Count -ne 1) { throw "expected one running notification service, found $($s.Count)" }
  $p = Get-Process -Id $s[0].ProcessId
  [pscustomobject]@{ Name = $s[0].Name; Id = $p.Id; Handles = $p.HandleCount; MB = [int]($p.PrivateMemorySize64 / 1MB) }
}
$code = 0
try {
  $a = Read-Svc
  Restart-Service -Name $a.Name -WarningAction SilentlyContinue
  Start-Sleep -Seconds 3
  $b = Read-Svc
  if ($b.Id -eq $a.Id) { throw "the service kept its old process $($a.Id)" }
  $line = "OK $($a.Handles) handles, $($a.MB) MB -> $($b.Handles) handles, $($b.MB) MB"
} catch { $line = "FAIL $($_.Exception.Message)"; $code = 1 }
Add-Content -LiteralPath $log -Value ("[{0}] {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $line) -Encoding utf8
exit $code
