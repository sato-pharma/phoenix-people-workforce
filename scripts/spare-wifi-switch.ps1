<#
.SYNOPSIS
  Moves the HOME spare laptop onto the Wi-Fi this laptop is on (owner, 2026-12-07: "i am in home but on a different
  network i want to connect the home spare to this network").

    & ~/.claude/scripts/spare-wifi-switch.ps1                      # the spare joins THIS laptop's current Wi-Fi
    & ~/.claude/scripts/spare-wifi-switch.ps1 -Via WE05FB65_EXT    # ...reaching the spare over that Wi-Fi
    ... -JoinSeconds 75                                            # a slow router: wait longer for an address

  The spare can only be reached on the network it is on now, and this laptop has one Wi-Fi card. So:
    1. reads the password of this laptop's current Wi-Fi from its own saved profile (never printed, never logged);
    2. HOPS this laptop to the Wi-Fi the spare is on (-Via; default: the one this script last moved it to, written in
       spare-wifi.txt beside this file, then the home networks, the spare's own WE05FB65_EXT first) -
       EVERY OPEN SESSION LOSES THE INTERNET until step 5, about a minute;
    3. finds the spare there (spare-address.ps1, host-key checked) and feeds it spare-wifi-switch.sh: the spare checks
       the new network is in range, saves it beside the ones it knows, and moves 4 seconds later (it comes back by
       itself if no router answers there in 90 s);
    4. waits for the spare to leave the old network;
    5. hops this laptop BACK, finds the spare on the new network and prints what it reads there.
  A watchdog started before the hop puts this laptop back on its own network after 5 minutes whatever happens.
  Log: ~/.claude/logs/spare-wifi-switch.log    On the spare: /var/log/phoenix-wifi-switch.log
  Exit 0: the spare answers on the new network. 1: it does not (the lines above say why). 2: nothing was changed.
#>
param([string]$Ssid, [string]$Via, [int]$JoinSeconds = 60)   # 35 s was too short for WE05FB65_EXT to hand out an address (7 Dec 19:46)
$ErrorActionPreference = 'Continue'
$ssh = "$env:SystemRoot\System32\OpenSSH\ssh.exe"
$log = Join-Path $env:USERPROFILE '.claude\logs\spare-wifi-switch.log'
function Say([string]$m) {
  $line = '{0} {1}' -f (Get-Date -Format 'HH:mm:ss'), $m
  Write-Host $line
  Add-Content -LiteralPath $log -Value ((Get-Date -Format 'yyyy-MM-dd ') + $line) -Encoding utf8
}
function Current-Ssid {
  $l = netsh wlan show interfaces | Select-String '^\s*SSID\s*:\s*(.*)$' | Select-Object -First 1
  if ($l) { $l.Matches[0].Groups[1].Value.Trim() } else { '' }
}
function Has-Router { [bool](Get-NetIPConfiguration -InterfaceAlias 'Wi-Fi' -ErrorAction SilentlyContinue | Where-Object { $_.IPv4DefaultGateway }) }
function Join-Wifi([string]$name, [int]$seconds) {
  $answer = "$(netsh wlan connect name="$name" 2>&1)"
  if ($answer -notmatch 'success') { Say "  Windows: $($answer.Trim())"; return $false }
  $until = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $until) { Start-Sleep -Milliseconds 1500; if ((Current-Ssid) -eq $name -and (Has-Router)) { return $true } }
  # Joined but handed no address is a different fault from out of range (7 Dec: WE05FB65_EXT joined and gave no router in 35 s).
  $got = @(Get-NetIPAddress -InterfaceAlias 'Wi-Fi' -AddressFamily IPv4 -ErrorAction SilentlyContinue | ForEach-Object { $_.IPAddress }) -join ', '
  Say "  after $seconds s: on `"$(Current-Ssid)`", address $(if ($got) { $got } else { 'none' }), router $(if (Has-Router) { 'yes' } else { 'NONE' })"
  return $false
}
function Test-Port([string]$ip, [int]$ms) {
  $c = New-Object Net.Sockets.TcpClient
  try { return ($c.ConnectAsync($ip, 22).Wait($ms) -and $c.Connected) } catch { return $false } finally { $c.Dispose() }
}
function Find-Spare { $a = "$(& "$PSScriptRoot\spare-address.ps1" | Select-Object -Last 1)".Trim(); if ($LASTEXITCODE -eq 0) { $a } else { '' } }

# Feeds a script to the spare on stdin, from a file, and returns what it printed. TWO faults of 7 Dec are closed here:
#  - piped from PowerShell, the script arrived with a byte-order mark in front and the spare's bash read line 1 as a
#    command ("#!/bin/bash: No such file or directory"); a file written without one cannot carry it.
#  - A HARD CAP. ConnectTimeout covers only the TCP connect: the closing read connected in the second the spare changed
#    network, never answered, and the run sat on it until it was stopped by hand (the 25 Nov fault, see spare-address.ps1).
function Invoke-Spare([string]$text, [string]$remoteCommand, [int]$capSeconds) {
  $in = [IO.Path]::GetTempFileName(); $out = [IO.Path]::GetTempFileName(); $err = [IO.Path]::GetTempFileName(); $p = $null
  try {
    [IO.File]::WriteAllText($in, ($text -replace "`r", ''), (New-Object Text.UTF8Encoding($false)))
    $sshArgs = @('-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15', '-o', 'ServerAliveInterval=5', '-o', 'ServerAliveCountMax=3', 'phoenix-spare', "`"$remoteCommand`"")
    $p = Start-Process -FilePath $ssh -ArgumentList $sshArgs -NoNewWindow -PassThru -RedirectStandardInput $in -RedirectStandardOutput $out -RedirectStandardError $err
    $null = $p.Handle
    if (-not $p.WaitForExit($capSeconds * 1000)) { try { $p.Kill() } catch {}; return @("(no answer from the spare in $capSeconds s)") }
    return @(Get-Content -LiteralPath $out) + @(Get-Content -LiteralPath $err)
  } catch { return @("(could not start ssh: $($_.Exception.Message))") } finally {
    if ($p) { $p.Dispose() }
    Remove-Item -LiteralPath $in, $out, $err -Force -ErrorAction SilentlyContinue   # $in held the Wi-Fi password
  }
}
# What the spare itself reports once it is reachable: its Wi-Fi, the internet, the dev server, the last move.
function Show-Spare {
$check = @'
W=$(ls /sys/class/net | grep '^wl' | head -n1)
echo "wifi: $(sudo wpa_cli -i $W status 2>/dev/null | grep -E '^(ssid|wpa_state|ip_address)=' | tr '\n' ' ') signal $(sudo wpa_cli -i $W signal_poll 2>/dev/null | sed -n 's/^RSSI=//p') dBm"
echo "prefers: $(cat /etc/phoenix-wifi-prefer 2>/dev/null)   knows: $(sudo wpa_cli -i $W list_networks 2>/dev/null | awk -F'\t' 'NR>1{printf "%s; ", $2}')"
echo "internet: $(ping -c 2 -W 3 1.1.1.1 >/dev/null 2>&1 && echo yes || echo NO)   names: $(getent hosts github.com >/dev/null 2>&1 && echo yes || echo NO)"
echo "dev server: $(systemctl is-active phoenix-dev) $(curl -fsS -m 15 http://127.0.0.1:3000/api/healthz 2>/dev/null | head -c 200)"
echo "move log: $(sudo tail -2 /var/log/phoenix-wifi-switch.log 2>/dev/null | tr '\n' '|')"
'@
  $read = @(Invoke-Spare $check "tr -d '\r' | bash -s" 60)
  if ("$read" -like '*no answer from the spare*') { Start-Sleep -Seconds 10; $read = @(Invoke-Spare $check "tr -d '\r' | bash -s" 60) }
  foreach ($l in $read) { Say "  spare: $l" }
}

$mine = Current-Ssid
if (-not $Ssid) { $Ssid = $mine }
if (-not $Ssid) { Say 'This laptop is on no Wi-Fi: nothing to move the spare to.'; exit 2 }
if ($Ssid -match "['`"\\]") { Say "The Wi-Fi name `"$Ssid`" has a quote or backslash in it; this script does not carry that. Nothing changed."; exit 2 }

# Already there? Then there is nothing to hop for.
if ($mine -eq $Ssid) { $here = Find-Spare; if ($here) { Say "The spare already answers on `"$Ssid`" at $here. Nothing changed."; Show-Spare; exit 0 } }

$kc = netsh wlan show profile name="$Ssid" key=clear | Select-String 'Key Content\s*:\s(.*)$' | Select-Object -First 1
if (-not $kc) { Say "This laptop holds no saved password for `"$Ssid`". Nothing changed."; exit 2 }
$keyB64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($kc.Matches[0].Groups[1].Value.TrimEnd("`r")))

$saved = @(netsh wlan show profiles | Select-String 'All User Profile\s*:\s(.+)$' | ForEach-Object { $_.Matches[0].Groups[1].Value.Trim() })
# Never rule a network out by `netsh wlan show networks`: it lists only Windows' LAST scan, and minutes after joining one
# that is often the joined network alone (7 Dec: ten networks at 19:38, one at 19:45 - the first run stopped on it).
# `netsh wlan connect` scans for itself and refuses at once, staying where it is, when the network really is out of range.
# First the network this script last moved the spare to; then the home networks, the spare's own name first (7 Dec: the
# spare answered on WE05FB65_EXT and on neither WE05FB65_5G_EXT nor WE05FB65).
$whereFile = Join-Path $PSScriptRoot 'spare-wifi.txt'
$lastMove = "$(Get-Content -LiteralPath $whereFile -ErrorAction SilentlyContinue | Select-Object -First 1)".Trim()
$homeNets = @(@($lastMove, 'WE05FB65_EXT', 'WE05FB65_5G_EXT', 'WE05FB65') | Where-Object { $_ -and $saved -contains $_ } | Select-Object -Unique)
$routes = if ($Via) { @($Via) } else { $homeNets }
$routes = @($routes | Where-Object { $_ -ne $mine })
if (-not $routes) { Say "This laptop has no saved Wi-Fi the spare could be on (saved: $($saved -join ', ')). Nothing changed."; exit 2 }

# The way back, whatever happens to this script.
$wd = Join-Path $env:TEMP 'spare-wifi-switch-watchdog.ps1'
@'
param([string]$Name)
Start-Sleep -Seconds 300
$l = netsh wlan show interfaces | Select-String '^\s*SSID\s*:\s*(.*)$' | Select-Object -First 1
if (-not $l -or $l.Matches[0].Groups[1].Value.Trim() -ne $Name) { netsh wlan connect name="$Name" | Out-Null }
'@ | Set-Content -LiteralPath $wd -Encoding ascii
Start-Process conhost.exe -WindowStyle Hidden -ArgumentList "--headless powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$wd`" `"$mine`""

$result = ''; $addr = ''; $signal = ''
try {
  foreach ($r in $routes) {
    Say "Leaving `"$mine`" for `"$r`" to reach the spare (the internet is off on this laptop from now)."
    if (-not (Join-Wifi $r $JoinSeconds)) { Say "Could not join `"$r`"."; continue }
    $addr = Find-Spare
    if ($addr) { Say "The spare answers on `"$r`" at $addr."; break }
    Say "The spare does not answer on `"$r`"."
  }
  if (-not $addr) { $result = 'spare-not-found' }
  else {
    $remote = ([IO.File]::ReadAllText((Join-Path $PSScriptRoot 'spare-wifi-switch.sh')) -replace "`r", '').Replace('__SSID__', $Ssid).Replace('__KEY_B64__', $keyB64)
    # The script goes in on stdin, never as an argument (Windows drops the double quotes inside an argument).
    $out = @(Invoke-Spare $remote "tr -d '\r' | sudo bash -s" 120)
    foreach ($l in $out) { Say "  spare: $l" }
    $result = "$(@($out | Where-Object { "$_" -like 'RESULT *' }) | Select-Object -Last 1)" -replace '^RESULT ', ''
    $signal = "$(@($out | Where-Object { "$_" -like 'SEEN *' }) | Select-Object -Last 1)"
    if ($result -like 'switch-scheduled*') {
      $gone = $false
      for ($i = 0; $i -lt 15 -and -not $gone; $i++) { Start-Sleep -Seconds 3; if (-not (Test-Port $addr 1500)) { $gone = $true } }
      Say $(if ($gone) { 'The spare has left the old network.' } else { 'The spare is STILL on the old network 45 s later.' })
    }
  }
} finally {
  Say "Returning to `"$mine`"."
  if (-not (Join-Wifi $mine 40)) { Start-Sleep -Seconds 5; [void](Join-Wifi $mine 40) }
  Say "This laptop is on `"$(Current-Ssid)`"."
}

if ($result -notlike 'switch-scheduled*' -and $result -notlike 'already-there*') {
  Say "NOT MOVED: $(if ($result) { $result } else { 'the spare gave no result' })."
  exit $(if ($result -in 'spare-not-found', 'not-visible', 'no-wifi-card', 'no-netplan-file') { 2 } else { 1 })
}
if ($mine -ne $Ssid) { Say "The spare was sent to `"$Ssid`"; this laptop is on `"$mine`", so it cannot be read from here."; exit 0 }

# Look for it here: the move takes up to 90 s on the spare, plus the router handing out an address.
$found = ''
$until = (Get-Date).AddSeconds(170)
while (-not $found -and (Get-Date) -lt $until) { $found = Find-Spare; if (-not $found) { Start-Sleep -Seconds 8 } }
if (-not $found) { Say "NOT FOUND on `"$Ssid`" after 170 s. $signal. It went back to its old network by itself if no router answered it here."; exit 1 }
Say "THE SPARE ANSWERS ON `"$Ssid`" AT $found."
[IO.File]::WriteAllText($whereFile, "$Ssid`n", (New-Object Text.UTF8Encoding($false)))   # where to reach it next time
Start-Sleep -Seconds 5   # it is seconds into a new network: let it settle before the read
Show-Spare
exit 0
