# Phoenix OFFICE SPARE - one paste on the office PC (v1, owner 2026-12-06: "keep it Windows ... the device I'm using for
# the attendance agent ... used as a spare in the office"). It stays Windows and keeps running the fingerprint sync.
# On the office PC: double-click "SETUP OFFICE SPARE.cmd" on the Phoenix USB stick and press Yes (owner, 2026-12-06: "I will
# connect the flash memory ... and you automate everything"). It can also be pasted into an administrator PowerShell window.
# Safe to run again. The result is also written beside this file on the stick (office-spare-result.txt).
# It installs remote login (key only, office network only), Git, Node.js 24 and pnpm 11.13.1, and keeps the PC awake.
# It NEVER touches the fingerprint agent (C:\Phoenix-Attendance-Agent, port 8787) and never restarts the PC; at the end
# it reads the agent's health to prove it is still running. The main laptop's "Phoenix Office Spare Setup" task finds
# this PC afterwards and does everything else (the code, the settings, the dev server) with no hands.
# Source of truth: ~/.claude/scripts/office-spare-setup.ps1 on the main laptop.
# v2 (6 Dec 2026, 08:1x Cairo): the installers ride on the stick (phoenix\offline, fetched and checked on the main laptop
# by office-spare-offline-fetch.ps1), because v1 stopped on this PC with "The remote name could not be resolved:
# 'api.github.com'" after the Windows Update route failed too. Each one is checked against phoenix\offline\manifest.txt
# before it runs; the internet routes stay only as a fallback. This PC's name lookups are written to the result file.
$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'; $step = 'start'
function Say($m) { Write-Host $m -ForegroundColor Cyan }
# Run from the stick, the result is kept on the stick too, so the main laptop can read it if the PC never answers.
$resultFile = if ($PSCommandPath) { Join-Path (Split-Path -Parent $PSCommandPath) 'office-spare-result.txt' } else { $null }
function Keep([string]$m) { if ($resultFile) { try { Add-Content -LiteralPath $resultFile -Value ("{0} {1} {2}" -f (Get-Date -Format s), $env:COMPUTERNAME, $m) -Encoding ascii } catch { } } }
$offlineDir = if ($PSCommandPath) { Join-Path (Split-Path -Parent $PSCommandPath) 'offline' } else { $null }
$x64 = ($env:PROCESSOR_ARCHITECTURE -eq 'AMD64' -or $env:PROCESSOR_ARCHITEW6432 -eq 'AMD64')
# The stick's copy of an installer, copied onto this PC and checked against manifest.txt - or nothing (then the internet route).
function Offline([string]$pattern) {
  if (-not $offlineDir -or -not $x64 -or -not (Test-Path -LiteralPath "$offlineDir\manifest.txt")) { return $null }
  foreach ($l in Get-Content -LiteralPath "$offlineDir\manifest.txt") {
    $want, $file = "$l".Trim() -split '\s+', 2
    if (-not $file -or $file -notlike $pattern) { continue }
    $src = Join-Path $offlineDir $file
    if (-not (Test-Path -LiteralPath $src)) { continue }
    $dst = Join-Path $env:TEMP "phx-offline-$file"
    Copy-Item -LiteralPath $src -Destination $dst -Force
    if ((Get-FileHash -LiteralPath $dst -Algorithm SHA256).Hash -eq $want) { return $dst }
    Remove-Item -LiteralPath $dst -ErrorAction SilentlyContinue
  }
  return $null
}
# This PC's network and name lookups, for the main laptop (they failed here on 6 Dec 2026).
function NetState {
  try {
    $net = @(Get-NetConnectionProfile -ErrorAction SilentlyContinue | ForEach-Object { "$($_.InterfaceAlias):$($_.Name)" }) -join ' '
    $dns = @(Get-DnsClientServerAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object { $_.ServerAddresses } | ForEach-Object { "$($_.InterfaceAlias)=$($_.ServerAddresses -join '+')" }) -join ' '
    $names = foreach ($n in 'registry.npmjs.org', 'github.com', 'phoenix-hr.satopharma.com') { try { [void][Net.Dns]::GetHostAddresses($n); "$n=ok" } catch { "$n=FAIL" } }
    "NET $net | dns $dns | lookups $($names -join ' ')"
  } catch { "NET unreadable: $($_.Exception.Message)" }
}
try {
  $step = 'checking this window is "Run as administrator"'
  $me = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
  if (-not $me.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw 'this window is not "Run as administrator". Close it, right-click Start, choose "Terminal (Admin)" or "Windows PowerShell (Admin)", and paste again.' }
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  $key = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIHRUP2u1kNY17hiznTPskfqstItmOgeyd/In33RPxOLj phoenix-main-to-spare'
  $winget = [bool](Get-Command winget -ErrorAction SilentlyContinue)

  # 0. The folder. The code, its packages and pnpm's store take about 6 GB; C: is used when it has 15 GB free.
  $step = 'choosing the folder'
  $cFree = [math]::Round((Get-PSDrive C).Free / 1GB, 1)
  $root = 'C:\PhoenixSpare'
  if ((-not (Test-Path $root)) -and $cFree -lt 15) {
    $d = Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' | Where-Object { $_.DeviceID -ne 'C:' } | Sort-Object FreeSpace -Descending | Select-Object -First 1
    if ($d -and ($d.FreeSpace / 1GB) -ge 15) { $root = "$($d.DeviceID)\PhoenixSpare" }
    else { throw "only $cFree GB is free on C: and no other disk has 15 GB free. Free some space and paste again." }
  }
  New-Item -ItemType Directory -Force "$root\inbox", "$root\runs" | Out-Null

  # 1. Remote login. Add-WindowsCapability hung once on the home spare (Windows Update download), so it gets 5 minutes,
  #    then winget, then Microsoft's own installer from GitHub.
  $step = 'installing remote login'
  if (-not (Get-Service sshd -ErrorAction SilentlyContinue)) {
    $msi = Offline 'OpenSSH-Win64-v*.msi'
    if ($msi) {
      Say '1/5 Installing remote login from the stick...'
      Start-Process msiexec.exe -ArgumentList '/i', "`"$msi`"", '/qn', '/norestart' -Wait | Out-Null
    }
    if (-not (Get-Service sshd -ErrorAction SilentlyContinue)) {
      Say '1/5 Installing remote login (up to 5 minutes)...'
      $job = Start-Job { Add-WindowsCapability -Online -Name 'OpenSSH.Server~~~~0.0.1.0' }
      if (-not (Wait-Job $job -Timeout 300)) { Stop-Job $job }
      Remove-Job $job -Force
    }
    if (-not (Get-Service sshd -ErrorAction SilentlyContinue) -and $winget) {
      winget install --id Microsoft.OpenSSH.Preview -e --silent --accept-source-agreements --accept-package-agreements | Out-Null
    }
    if (-not (Get-Service sshd -ErrorAction SilentlyContinue)) {
      $rels = Invoke-RestMethod 'https://api.github.com/repos/PowerShell/Win32-OpenSSH/releases?per_page=10' -Headers @{ 'User-Agent' = 'phoenix-office-spare-setup' }
      $asset = $rels | ForEach-Object { $_.assets } | Where-Object { $_.name -match '^OpenSSH-Win64-v[\d.]+.*\.msi$' } | Select-Object -First 1
      if ($asset) {
        $msi = Join-Path $env:TEMP $asset.name
        Invoke-WebRequest $asset.browser_download_url -OutFile $msi -UseBasicParsing
        Start-Process msiexec.exe -ArgumentList '/i', "`"$msi`"", '/qn', '/norestart' -Wait | Out-Null
      }
    }
    if (-not (Get-Service sshd -ErrorAction SilentlyContinue)) { throw 'remote login did not install' }
  } else { Say '1/5 Remote login already installed' }
  $step = 'setting up remote login'
  Set-Service sshd -StartupType Automatic; Start-Service sshd; Start-Sleep 2   # the first start writes sshd_config and the host keys
  $cfg = "$env:ProgramData\ssh\sshd_config"
  $c = @('PasswordAuthentication no', 'Banner __PROGRAMDATA__/ssh/phx-banner.txt') + @(Get-Content $cfg | Where-Object { $_ -notmatch '^\s*#?\s*(PasswordAuthentication|Banner)\b' })
  $cfgChanged = ((Get-Content $cfg) -join "`n") -ne ($c -join "`n")
  if ($cfgChanged) { Set-Content $cfg $c -Encoding ascii }
  # The banner is shown BEFORE sign-in: the main laptop reads the marker, the user name and the folder from it to find this PC.
  "phx-user=$env:USERNAME phx-spare=office phx-root=$root" | Set-Content "$env:ProgramData\ssh\phx-banner.txt" -Encoding ascii
  # The main laptop's key, added beside any key already there (never replacing one).
  $ak = "$env:ProgramData\ssh\administrators_authorized_keys"
  $have = @(Get-Content $ak -ErrorAction SilentlyContinue)
  if ($have -notcontains $key) { Set-Content $ak (@($have | Where-Object { $_.Trim() }) + $key) -Encoding ascii }
  icacls $ak /inheritance:r /grant '*S-1-5-32-544:F' /grant '*S-1-5-18:F' | Out-Null
  New-Item -ItemType Directory -Force "$env:USERPROFILE\.ssh" | Out-Null
  $uak = "$env:USERPROFILE\.ssh\authorized_keys"; $uhave = @(Get-Content $uak -ErrorAction SilentlyContinue)
  if ($uhave -notcontains $key) { Set-Content $uak (@($uhave | Where-Object { $_.Trim() }) + $key) -Encoding ascii }
  if (-not (Test-Path 'HKLM:\SOFTWARE\OpenSSH')) { New-Item -Path 'HKLM:\SOFTWARE\OpenSSH' | Out-Null }
  New-ItemProperty -Path 'HKLM:\SOFTWARE\OpenSSH' -Name DefaultShell -Value "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -PropertyType String -Force | Out-Null
  # Office network only: Windows' own rule opens port 22 to every address, so it is switched off and ours allows the local network alone.
  Get-NetFirewallRule -Direction Inbound -ErrorAction SilentlyContinue | Where-Object { $_.Name -ne 'PhoenixOfficeSpareSSH' -and "$($_.Enabled)" -eq 'True' -and ("$($_.Name) $($_.DisplayName)" -match 'OpenSSH|sshd') } | Disable-NetFirewallRule
  Get-NetFirewallRule -Name 'PhoenixOfficeSpareSSH' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
  New-NetFirewallRule -Name 'PhoenixOfficeSpareSSH' -DisplayName 'Phoenix main laptop remote login (office network only)' -Protocol TCP -LocalPort 22 -Direction Inbound -Action Allow -RemoteAddress LocalSubnet -Profile Any | Out-Null
  if ($cfgChanged) { Restart-Service sshd }

  # 2. Git
  $step = 'installing Git'
  $gitExe = "$env:ProgramFiles\Git\cmd\git.exe"
  if (-not (Test-Path $gitExe)) {
    Say '2/5 Installing Git...'
    $exe = Offline 'Git-*-64-bit.exe'
    if ($exe) { Start-Process $exe -ArgumentList '/VERYSILENT', '/NORESTART', '/NOCANCEL', '/SP-', '/SUPPRESSMSGBOXES' -Wait }
    if (-not (Test-Path $gitExe) -and $winget) { winget install --id Git.Git -e --silent --scope machine --accept-source-agreements --accept-package-agreements | Out-Null }
    if (-not (Test-Path $gitExe)) {
      $rel = Invoke-RestMethod 'https://api.github.com/repos/git-for-windows/git/releases/latest' -Headers @{ 'User-Agent' = 'phoenix-office-spare-setup' }
      $asset = $rel.assets | Where-Object { $_.name -match '^Git-[\d.]+-64-bit\.exe$' } | Select-Object -First 1
      $exe = Join-Path $env:TEMP $asset.name
      Invoke-WebRequest $asset.browser_download_url -OutFile $exe -UseBasicParsing
      Start-Process $exe -ArgumentList '/VERYSILENT', '/NORESTART', '/NOCANCEL', '/SP-', '/SUPPRESSMSGBOXES' -Wait
    }
    if (-not (Test-Path $gitExe)) { throw 'Git did not install' }
  } else { Say '2/5 Git already installed' }
  & $gitExe config --system core.longpaths true
  & $gitExe config --system --replace-all safe.directory '*'

  # 3. Node.js 24 (nodejs.org's own installer, checked against its published checksum)
  $step = 'installing Node.js 24'
  $nodeExe = "$env:ProgramFiles\nodejs\node.exe"
  $haveNode = if (Test-Path $nodeExe) { "$(& $nodeExe -v)" } else { '' }
  if ($haveNode -notmatch '^v24\.') {
    Say '3/5 Installing Node.js 24...'
    $msi = Offline 'node-v24.*-x64.msi'
    if (-not $msi) {
      $base = 'https://nodejs.org/dist/latest-v24.x/'
      $sums = "$((Invoke-WebRequest "${base}SHASUMS256.txt" -UseBasicParsing).Content)"
      $line = ($sums -split "`n") | Where-Object { $_ -match 'node-v24\.[\d.]+-x64\.msi\s*$' } | Select-Object -First 1
      $hash, $name = $line.Trim() -split '\s+'
      $msi = Join-Path $env:TEMP $name
      Invoke-WebRequest "$base$name" -OutFile $msi -UseBasicParsing
      if ((Get-FileHash $msi -Algorithm SHA256).Hash -ne $hash) { throw 'the Node.js download did not match its checksum' }
    }
    $p = Start-Process msiexec.exe -ArgumentList '/i', "`"$msi`"", '/qn', '/norestart' -Wait -PassThru
    if (-not (Test-Path $nodeExe)) { throw "Node.js did not install (installer exit $($p.ExitCode))" }
  } else { Say "3/5 Node.js $haveNode already installed" }

  # 4. pnpm, the version the project names. npm runs in its own process: Windows PowerShell 5.1 under 'Stop' turns
  #    npm's "npm notice" on stderr into a fatal error (it stopped the home spare's first run on exactly that).
  $step = 'installing pnpm'
  Say '4/5 Installing pnpm 11.13.1...'
  $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User') + ";$env:APPDATA\npm"
  $out = Join-Path $env:TEMP 'pnpm-install-out.log'; $err = Join-Path $env:TEMP 'pnpm-install-err.log'
  $tgz = Offline 'pnpm-11.13.1.tgz'
  $npmArgs = if ($tgz) { @('install', '-g', "`"$tgz`"", '--offline', '--no-fund', '--no-audit') } else { @('install', '-g', 'pnpm@11.13.1', '--no-fund', '--no-audit') }
  $p = Start-Process "$env:ProgramFiles\nodejs\npm.cmd" -ArgumentList $npmArgs -Wait -PassThru -NoNewWindow -RedirectStandardOutput $out -RedirectStandardError $err
  if (-not (Test-Path "$env:APPDATA\npm\pnpm.cmd")) { throw "pnpm did not install (npm exit $($p.ExitCode)): " + ((Get-Content $err -Tail 3 -ErrorAction SilentlyContinue) -join ' / ') }
  $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
  if ($userPath -notlike "*$env:APPDATA\npm*") { [Environment]::SetEnvironmentVariable('Path', ($userPath.TrimEnd(';') + ";$env:APPDATA\npm").TrimStart(';'), 'User') }

  # 5. Stay awake on mains power (the fingerprint sync already needs this). The screen and the lid are left as they are.
  $step = 'keeping the PC awake'
  Say '5/5 Keeping the PC awake...'
  powercfg /change standby-timeout-ac 0; powercfg /change hibernate-timeout-ac 0

  # This PC, for the main laptop to size the dev server by, and the fingerprint agent's own health.
  $step = 'reading this PC'
  $os = Get-CimInstance Win32_OperatingSystem; $cpu = Get-CimInstance Win32_Processor | Select-Object -First 1
  $ramGB = [math]::Round($os.TotalVisibleMemorySize / 1MB, 1); $freeGB = [math]::Round($os.FreePhysicalMemory / 1MB, 1)
  $diskGB = [math]::Round((Get-PSDrive ($root.Substring(0, 1))).Free / 1GB, 1)
  "v2 $(Get-Date -Format s) user=$env:USERNAME root=$root ram=$ramGB free=$freeGB disk=$diskGB cores=$($cpu.NumberOfLogicalProcessors) cpu=$("$($cpu.Name)".Trim()) os=$($os.Caption)" | Set-Content "$env:ProgramData\ssh\phx-office-spare-ok.txt" -Encoding utf8
  $agent = try { $r = Invoke-WebRequest 'http://127.0.0.1:8787/health' -UseBasicParsing -TimeoutSec 20; "answers $($r.StatusCode)" } catch { if ($_.Exception.Response) { "answers $([int]$_.Exception.Response.StatusCode)" } else { 'does not answer' } }
  $ip = (Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -like '192.168.*' -or $_.PrefixOrigin -eq 'Dhcp' } | Select-Object -First 1).IPAddress
  $listen = [bool](Get-NetTCPConnection -LocalPort 22 -State Listen -ErrorAction SilentlyContinue)
  Write-Host ''
  if (-not $listen) { throw 'remote login is installed but not listening on port 22' }
  Keep (NetState)
  Keep "OK user=$env:USERNAME address=$ip ram=$ramGB root=$root agent=$agent"
  Write-Host "OK - the office spare is set up (user $env:USERNAME, address $ip, $ramGB GB memory, folder $root)." -ForegroundColor Green
  Write-Host "Fingerprint agent: not touched; its health check $agent." -ForegroundColor Green
  Write-Host 'Leave this PC on and on the office network. The main laptop finishes the rest by itself. Take the stick out and close this window.' -ForegroundColor Green
} catch {
  $netNow = NetState
  Keep "NOT OK while $step : $($_.Exception.Message)"; Keep $netNow
  Write-Host "NOT OK - it stopped while $step." -ForegroundColor Red; Write-Host $_.Exception.Message -ForegroundColor Red
  Write-Host $netNow -ForegroundColor Yellow
  Write-Host 'Take a photo of this window.' -ForegroundColor Red
}
