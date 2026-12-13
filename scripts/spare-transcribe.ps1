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

$ext = [IO.Path]::GetExtension($full)
$job = 'job-' + [Guid]::NewGuid().ToString('N').Substring(0, 8)
$remoteDir = "phoenix/speech/inbox/$job"
& $ssh @opts "$user@$addr" "mkdir -p ~/$remoteDir"
& $scp @opts $full "${user}@${addr}:$remoteDir/input$ext"
if ($LASTEXITCODE -ne 0) { throw "Copy to the spare failed ($LASTEXITCODE)." }

$ErrorActionPreference = 'Continue'
& $ssh @opts "$user@$addr" "cd ~/$remoteDir && ~/phoenix/speech/venv/bin/python ~/phoenix/speech/transcribe.py input$ext --lang $Lang --model $Model > /dev/null"
$code = $LASTEXITCODE
$ErrorActionPreference = 'Stop'
if ($code -ne 0) { throw "Transcription on the spare failed ($code)." }

$base = [IO.Path]::Combine([IO.Path]::GetDirectoryName($full), [IO.Path]::GetFileNameWithoutExtension($full))
& $scp @opts "${user}@${addr}:$remoteDir/input.txt" "$base.txt"
& $scp @opts "${user}@${addr}:$remoteDir/input.srt" "$base.srt"
& $ssh @opts "$user@$addr" "rm -rf ~/$remoteDir"
Write-Host "Saved $base.txt and $base.srt"
Get-Content -LiteralPath "$base.txt" -Encoding UTF8
