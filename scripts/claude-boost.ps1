# claude-boost.ps1 — Claude Code Desktop, ChatGPT, Edge, Chrome, Windows Explorer and WhatsApp first, everything else second. Closes nothing.
#
# Every run (scheduled task "Claude Boost": every 3 minutes, and at logon):
#   Claude desktop window, its GPU process and its main renderer  -> CPU priority High
#   every other Claude process, including each Code session        -> CPU priority AboveNormal
#   all Claude processes -> memory priority normal, and Windows efficiency mode OFF, so Windows
#                           never slows Claude down while its window is in the background
#   ChatGPT desktop (owner, 2026-12-21: "i neeed the claude code desktop app and chat gpt to be
#                           alsways fast and always priority") -> exactly the Claude treatment:
#                           its window, GPU process and biggest renderer High, its other helpers
#                           AboveNormal, memory and disk priority normal, efficiency mode OFF.
#                           Before that date ChatGPT was a background app here (BelowNormal).
#                           Windows also starts both apps AboveNormal (registry, "PerfOptions").
#   Edge (owner, 2026-12-21 00:30) -> browser and GPU process High, every tab AboveNormal,
#                           memory and disk priority normal, efficiency mode OFF (block 1c).
#   Chrome (owner, 2026-12-23) -> the same treatment as Edge (block 1d).
#   Windows Explorer (owner, 2026-12-25) -> High, memory and disk priority normal, efficiency mode OFF (block 1e).
#   WhatsApp Desktop (owner, 2026-12-26) -> the ChatGPT treatment, its own web engine included (block 1f).
#   background apps (mail, notes, Office, Zoom)     -> CPU BelowNormal,
#                           memory priority low, disk priority low
#   memory trim OFF by default since 2026-09-17 (owner decision): pushing background apps out to
#                           disk every 3 minutes freed about 40 MB a run while they paged straight
#                           back in; pass -TrimBelowMB 3000 by hand to use it once
#   the app in FRONT of the owner is never a background app, whatever its name: all of its
#                           processes go back to normal CPU, memory and disk priority and are
#                           never pushed to disk (owner decision 2026-09-17 - trimming the Excel
#                           or browser window he was typing in made it stutter, and the memory
#                           faulted straight back in)
#
# BelowNormal and low disk priority only bite when an app competes with Claude; with nothing to
# compete with, the browser still runs at full speed. Nothing is closed and no data is lost.
# Every setting lasts until that process restarts, which is why the task repeats.
# Last run: ~/.claude/scripts/claude-boost.last.txt
# By hand:  powershell -ExecutionPolicy Bypass -File ~/.claude/scripts/claude-boost.ps1

param([switch]$Quiet, [int]$TrimBelowMB = 0)

$ErrorActionPreference = 'SilentlyContinue'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path

# The native calls are compiled once into a DLL beside this script; compiling on every run would
# start the C# compiler every 3 minutes. v3 added the foreground-window calls; a new name, because an
# existing v2 DLL would otherwise load without them.
$dll = Join-Path $here 'claude-boost-native-v3.dll'
$src = @'
using System;
using System.Runtime.InteropServices;
namespace ClaudeBoost {
  public static class Native {
    [DllImport("kernel32.dll")] public static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
    [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr h);
    [DllImport("psapi.dll")] public static extern bool EmptyWorkingSet(IntPtr h);
    [DllImport("kernel32.dll")] public static extern bool SetProcessInformation(IntPtr h, int infoClass, [In] uint[] info, uint size);
    [DllImport("kernel32.dll")] public static extern bool GetProcessInformation(IntPtr h, int infoClass, [In, Out] uint[] info, uint size);
    [DllImport("ntdll.dll")] public static extern int NtSetInformationProcess(IntPtr h, int infoClass, ref int info, int size);
    [DllImport("ntdll.dll")] public static extern int NtQueryInformationProcess(IntPtr h, int infoClass, ref int info, int size, IntPtr retLen);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  }
}
'@
if (-not ('ClaudeBoost.Native' -as [type]) -and -not (Test-Path $dll)) {
  try { Add-Type -TypeDefinition $src -OutputAssembly $dll -OutputType Library -ErrorAction Stop } catch {}
}
if (-not ('ClaudeBoost.Native' -as [type]) -and (Test-Path $dll)) {
  try { Add-Type -Path $dll -ErrorAction Stop } catch {}
}
if (-not ('ClaudeBoost.Native' -as [type])) { Add-Type -TypeDefinition $src }

# PROCESS_SET_INFORMATION | PROCESS_SET_QUOTA | PROCESS_QUERY_INFORMATION
$ACCESS = 0x0200 -bor 0x0100 -bor 0x0400
$ProcessMemoryPriority = 0
$ProcessPowerThrottling = 4
$ProcessIoPriority = 33

# memPriority: 5 normal, 2 low. throttle: $false = efficiency mode OFF (HighQoS), $null = leave it.
# ioPriority: 1 low, -1 leave it.
function Tune([int]$procId, [uint32]$memPriority, $throttle, [int]$ioPriority, [bool]$trim) {
  $h = [ClaudeBoost.Native]::OpenProcess($ACCESS, $false, $procId)
  if ($h -eq [IntPtr]::Zero) { return $false }
  try {
    [void][ClaudeBoost.Native]::SetProcessInformation($h, $ProcessMemoryPriority, [uint32[]]@($memPriority), 4)
    if ($throttle -eq $false) {
      # PROCESS_POWER_THROTTLING_STATE: Version 1, ControlMask EXECUTION_SPEED, StateMask 0 = never throttle
      [void][ClaudeBoost.Native]::SetProcessInformation($h, $ProcessPowerThrottling, [uint32[]]@(1, 1, 0), 12)
    }
    if ($ioPriority -ge 0) { $io = $ioPriority; [void][ClaudeBoost.Native]::NtSetInformationProcess($h, $ProcessIoPriority, [ref]$io, 4) }
    if ($trim) { [void][ClaudeBoost.Native]::EmptyWorkingSet($h) }
    return $true
  } finally { [void][ClaudeBoost.Native]::CloseHandle($h) }
}

function FreeMB { [int]((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1024) }
$before = FreeMB

# 1. Claude first.
$high = 0; $above = 0
foreach ($cim in (Get-CimInstance Win32_Process -Filter "Name='claude.exe'")) {
  $p = Get-Process -Id $cim.ProcessId
  if (-not $p) { continue }
  $cmd = [string]$cim.CommandLine
  $isSession = ([string]$cim.ExecutablePath) -like '*\claude-code\*'
  $isDesktopMain = -not $isSession -and $cmd -notmatch '--type='
  $isGpu = $cmd -match '--type=gpu-process'
  $isMainRenderer = $cmd -match '--type=renderer' -and $p.WorkingSet64 -ge 300MB
  if (-not $isSession -and ($isDesktopMain -or $isGpu -or $isMainRenderer)) {
    if ($p.PriorityClass -ne 'High') { $p.PriorityClass = 'High' }
    $high++
  } else {
    if ($p.PriorityClass -ne 'High' -and $p.PriorityClass -ne 'AboveNormal') { $p.PriorityClass = 'AboveNormal' }
    $above++
  }
  [void](Tune $p.Id 5 $false -1 $false)
}

# 1b. ChatGPT beside Claude (owner, 2026-12-21). Its exe is "ChatGPT Classic.exe" today; the LIKE
#     also covers a plain "ChatGPT.exe". Its main renderer was 289 MB when measured, under Claude's
#     300 MB bar, so the BIGGEST renderer is the main one here. Disk priority goes back to normal (2)
#     because the old background rule had set it low (1) on every run.
$gptHigh = 0; $gptAbove = 0
$gptCims = @(Get-CimInstance Win32_Process -Filter "Name LIKE 'ChatGPT%'")
$gptMainRenderer = $gptCims | Where-Object { [string]$_.CommandLine -match '--type=renderer' } |
  Sort-Object { [double]$_.WorkingSetSize } -Descending | Select-Object -First 1
foreach ($cim in $gptCims) {
  $p = Get-Process -Id $cim.ProcessId
  if (-not $p) { continue }
  $cmd = [string]$cim.CommandLine
  $isTop = ($cmd -notmatch '--type=') -or ($cmd -match '--type=gpu-process') -or
           ($gptMainRenderer -and $cim.ProcessId -eq $gptMainRenderer.ProcessId)
  if ($isTop) {
    if ($p.PriorityClass -ne 'High') { $p.PriorityClass = 'High' }
    $gptHigh++
  } else {
    if ($p.PriorityClass -ne 'High' -and $p.PriorityClass -ne 'AboveNormal') { $p.PriorityClass = 'AboveNormal' }
    $gptAbove++
  }
  [void](Tune $p.Id 5 $false 2 $false)
}

# 1c. Edge beside Claude and ChatGPT (owner, 2026-12-21 00:30: "priotrize also edge so claude code desktop
#     app and chat gpt and edge fast and priotrized"). The browser process(es) and the GPU process High;
#     every tab, extension and helper AboveNormal; memory and disk priority normal, efficiency mode off.
#     No tab is singled out: the biggest one is often WhatsApp, not the page he is reading.
#     Only msedge.exe - msedgewebview2 belongs to OTHER apps (Outlook, widgets) and stays a background app.
#     Edge lowers its own hidden tabs; this puts them back every run.
$edgeHigh = 0; $edgeAbove = 0
foreach ($cim in @(Get-CimInstance Win32_Process -Filter "Name = 'msedge.exe'")) {
  $p = Get-Process -Id $cim.ProcessId
  if (-not $p) { continue }
  $cmd = [string]$cim.CommandLine
  if (($cmd -notmatch '--type=') -or ($cmd -match '--type=gpu-process')) {
    if ($p.PriorityClass -ne 'High') { $p.PriorityClass = 'High' }
    $edgeHigh++
  } else {
    if ($p.PriorityClass -ne 'High' -and $p.PriorityClass -ne 'AboveNormal') { $p.PriorityClass = 'AboveNormal' }
    $edgeAbove++
  }
  [void](Tune $p.Id 5 $false 2 $false)
}

# 1d. Google Chrome beside the other three (owner, 2026-12-23: "prioritize Google Chrome in RAM and memory").
#     Exactly Edge's treatment. Only his installed Chrome: a test browser run from another folder is not it.
$chromeHigh = 0; $chromeAbove = 0
foreach ($cim in @(Get-CimInstance Win32_Process -Filter "Name = 'chrome.exe'")) {
  if ([string]$cim.ExecutablePath -notlike '*\Google\Chrome\Application\*') { continue }
  $p = Get-Process -Id $cim.ProcessId
  if (-not $p) { continue }
  $cmd = [string]$cim.CommandLine
  if (($cmd -notmatch '--type=') -or ($cmd -match '--type=gpu-process')) {
    if ($p.PriorityClass -ne 'High') { $p.PriorityClass = 'High' }
    $chromeHigh++
  } else {
    if ($p.PriorityClass -ne 'High' -and $p.PriorityClass -ne 'AboveNormal') { $p.PriorityClass = 'AboveNormal' }
    $chromeAbove++
  }
  [void](Tune $p.Id 5 $false 2 $false)
}

# 1e. Windows Explorer beside the other four (owner, 2026-12-25: "Raise Explorer - I give it the same priority as
#     Claude, Edge and Chrome"). Both open windows froze for 14 s at 18:45 that day, on 0.7 to 1.7 GB of free memory,
#     while about 90 processes of those apps ran ahead of it. Every explorer.exe is a window process, so High, like
#     Edge's own; what he opens from it still starts at Normal. Only Windows' own explorer.exe.
$expHigh = 0
foreach ($cim in @(Get-CimInstance Win32_Process -Filter "Name = 'explorer.exe'")) {
  if ([string]$cim.ExecutablePath -ne (Join-Path $env:WINDIR 'explorer.exe')) { continue }
  $p = Get-Process -Id $cim.ProcessId
  if (-not $p) { continue }
  if ($p.PriorityClass -ne 'High') { $p.PriorityClass = 'High' }
  if (Tune $p.Id 5 $false 2 $false) { $expHigh++ }
}

# 1f. WhatsApp Desktop beside the other five (owner, 2026-12-26: "prioritize WhatsApp desktop app"). The app is a thin
#     shell (WhatsApp.Root.exe, found running at Idle that night); the chats are drawn by its own msedgewebview2
#     processes, told apart from Outlook's and the widgets' by the WhatsAppDesktop data folder on their command line.
#     Shell, engine, GPU process and biggest renderer High, its other helpers AboveNormal.
$waHigh = 0; $waAbove = 0
$waCims = @(Get-CimInstance Win32_Process -Filter "Name LIKE 'WhatsApp%' OR Name = 'msedgewebview2.exe'" |
  Where-Object { $_.Name -like 'WhatsApp*' -or [string]$_.CommandLine -like '*WhatsAppDesktop*' })
$waMainRenderer = $waCims | Where-Object { [string]$_.CommandLine -match '--type=renderer' } |
  Sort-Object { [double]$_.WorkingSetSize } -Descending | Select-Object -First 1
foreach ($cim in $waCims) {
  $p = Get-Process -Id $cim.ProcessId
  if (-not $p) { continue }
  $cmd = [string]$cim.CommandLine
  $isTop = ($cmd -notmatch '--type=') -or ($cmd -match '--type=gpu-process') -or
           ($waMainRenderer -and $cim.ProcessId -eq $waMainRenderer.ProcessId)
  if ($isTop) {
    if ($p.PriorityClass -ne 'High') { $p.PriorityClass = 'High' }
    $waHigh++
  } else {
    if ($p.PriorityClass -ne 'High' -and $p.PriorityClass -ne 'AboveNormal') { $p.PriorityClass = 'AboveNormal' }
    $waAbove++
  }
  [void](Tune $p.Id 5 $false 2 $false)
}

# 2. Background apps give way. ChatGPT (1b), Edge (1c), Chrome (1d, 2026-12-23) and WhatsApp (1f, 2026-12-26) left this list - never put them back.
$background = 'Mailbird','Notion','Zoom','Simplenote',
              'CefSharp.BrowserSubprocess','Photos','EXCEL','POWERPNT','WINWORD','SnippingTool','ShareX',
              'OneDrive','OneDrive.Sync.Service','Spotify','Teams','ms-teams','Telegram','Discord'
$trim = $before -lt $TrimBelowMB
$lowered = 0
# The app in front: matched by process NAME, so a browser's tab and GPU processes are spared with its
# window. It is actively restored, because an earlier run may have lowered it while it was behind.
$front = $null
$frontPid = [uint32]0
$hwnd = [ClaudeBoost.Native]::GetForegroundWindow()
if ($hwnd -ne [IntPtr]::Zero) { [void][ClaudeBoost.Native]::GetWindowThreadProcessId($hwnd, [ref]$frontPid) }
if ($frontPid -gt 0) { $front = (Get-Process -Id $frontPid).ProcessName }
$spared = 0
foreach ($name in $background) {
  foreach ($p in (Get-Process -Name $name)) {
    if ($front -and $p.ProcessName -eq $front) {
      if ($p.PriorityClass -eq 'BelowNormal' -or $p.PriorityClass -eq 'Idle') { $p.PriorityClass = 'Normal' }
      if (Tune $p.Id 5 $null 2 $false) { $spared++ }
      continue
    }
    if ($p.PriorityClass -ne 'BelowNormal' -and $p.PriorityClass -ne 'Idle') { $p.PriorityClass = 'BelowNormal' }
    if (Tune $p.Id 2 $null 1 $trim) { $lowered++ }
  }
}

if ($trim) { Start-Sleep -Milliseconds 800 }
$after = FreeMB
$frontNote = if ($spared -gt 0) { '{0} ({1} processes)' -f $front, $spared } elseif ($front) { '{0} (not a listed app)' -f $front } else { 'none' }
$line = '{0:yyyy-MM-dd HH:mm:ss}  Claude: {1} at High, {2} at AboveNormal, efficiency mode off  |  ChatGPT: {8} at High, {9} at AboveNormal  |  Edge: {10} at High, {11} at AboveNormal  |  Chrome: {12} at High, {13} at AboveNormal  |  Explorer: {14} at High  |  WhatsApp: {15} at High, {16} at AboveNormal  |  background lowered: {3}  |  memory trimmed: {4}  |  in front, spared: {7}  |  free RAM {5} -> {6} MB' -f (Get-Date), $high, $above, $lowered, $(if ($trim) { 'yes' } else { 'no' }), $before, $after, $frontNote, $gptHigh, $gptAbove, $edgeHigh, $edgeAbove, $chromeHigh, $chromeAbove, $expHigh, $waHigh, $waAbove
Set-Content -Path (Join-Path $here 'claude-boost.last.txt') -Value $line -Encoding UTF8
if (-not $Quiet) { $line }
