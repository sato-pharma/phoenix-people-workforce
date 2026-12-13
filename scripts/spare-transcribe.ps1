<#
.SYNOPSIS
  Transcribes an audio or video file ON THE SPARE LAPTOP with faster-whisper (Whisper medium, CPU, int8)
  and brings the text back beside the original file. Nothing heavy runs on this 16 GB laptop.

  Owner, 13 Dec 2026: "install all needed tools in phoenix all modules on spare laptop" - after a local
  Whisper run ran this laptop out of memory. Whisper medium handles Egyptian Arabic far better than small,
  and int8 keeps it near 1 GB of RAM on the spare.

  Writes <file>.txt (plain text) and <file>.srt (timed) next to the original, and prints the text.
  The spare side lives in ~/phoenix/speech (venv + transcribe.py); the model is in ~/.cache/huggingface.

.EXAMPLE
  & ~/.claude/scripts/spare-transcribe.ps1 'F:\videos\clip.mp4'
  & ~/.claude/scripts/spare-transcribe.ps1 'F:\videos\clip.mp4' -Lang auto
#>
param(
  [Parameter(Mandatory = $true, Position = 0)][string]$Path,
  [ValidateSet('ar', 'en', 'auto')][string]$Lang = 'ar',
  [string]$Model = 'medium'
)
$ErrorActionPreference = 'Stop'
$full = (Resolve-Path -LiteralPath $Path).Path
$key = Join-Path $env:USERPROFILE '.ssh\phoenix_spare_ed25519'
$addr = "$(& "$PSScriptRoot\spare-address.ps1" | Select-Object -Last 1)".Trim()
$user = "$(Get-Content -LiteralPath (Join-Path $PSScriptRoot 'spare-user.txt') -ErrorAction SilentlyContinue | Select-Object -First 1)".Trim(); if (-not $user) { $user = 'phoenix' }
$ssh = "$env:SystemRoot\System32\OpenSSH\ssh.exe"; $scp = "$env:SystemRoot\System32\OpenSSH\scp.exe"
$opts = @('-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', '-o', 'LogLevel=ERROR', '-i', $key)

# 13 Dec 2026, 22:35: the spare FROZE (no log for 9 minutes, restarted at 22:44) when this wrapper started Whisper
# with all 8 cores while the dev server held 2 GB and swap was 1.6 GB in use. So: refuse when the spare is short of
# memory, run Whisper on 4 threads at low priority inside a systemd scope capped at 2.5 GB (the kernel kills the
# job instead of freezing the machine), and always remove the job folder.
$minFreeMb = 2500
$freeMb = [int]("$(& $ssh @opts "$user@$addr" "awk '/MemAvailable/{print int(`$2/1024)}' /proc/meminfo")".Trim())
if ($freeMb -lt $minFreeMb) { throw "The spare has only $freeMb MB free (needs $minFreeMb MB) - not starting Whisper, so the spare cannot freeze." }

$ext = [IO.Path]::GetExtension($full)
$job = 'job-' + [Guid]::NewGuid().ToString('N').Substring(0, 8)
$remoteDir = "phoenix/speech/inbox/$job"
try {
  & $ssh @opts "$user@$addr" "mkdir -p ~/$remoteDir"
  & $scp @opts $full "${user}@${addr}:$remoteDir/input$ext"
  if ($LASTEXITCODE -ne 0) { throw "Copy to the spare failed ($LASTEXITCODE)." }

  $ErrorActionPreference = 'Continue'
  & $ssh @opts "$user@$addr" "cd ~/$remoteDir && systemd-run --user --scope -q -p MemoryMax=2500M -p MemorySwapMax=0 nice -n 10 ~/phoenix/speech/venv/bin/python ~/phoenix/speech/transcribe.py input$ext --lang $Lang --model $Model --threads 4 > /dev/null"
  $code = $LASTEXITCODE
  $ErrorActionPreference = 'Stop'
  if ($code -eq 137) { throw "Whisper passed its 2.5 GB cap on the spare and was stopped (the spare itself is fine)." }
  if ($code -ne 0) { throw "Transcription on the spare failed ($code)." }

  $base = [IO.Path]::Combine([IO.Path]::GetDirectoryName($full), [IO.Path]::GetFileNameWithoutExtension($full))
  & $scp @opts "${user}@${addr}:$remoteDir/input.txt" "$base.txt"
  if ($LASTEXITCODE -ne 0) { throw "Bringing the text back failed ($LASTEXITCODE)." }
  & $scp @opts "${user}@${addr}:$remoteDir/input.srt" "$base.srt"
  if ($LASTEXITCODE -ne 0) { throw "Bringing the subtitles back failed ($LASTEXITCODE)." }
} finally {
  # input.* only: a video, its .txt and its .srt - never a protected document type.
  & $ssh @opts "$user@$addr" "rm -rf ~/$remoteDir" 2>$null
}
Write-Host "Saved $base.txt and $base.srt"
Get-Content -LiteralPath "$base.txt" -Encoding UTF8
