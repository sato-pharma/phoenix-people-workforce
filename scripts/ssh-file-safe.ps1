# Safe rewriting of ~/.ssh/config and ~/.ssh/known_hosts (24 Dec 2026). Dot-sourced by office-spare-finish.ps1 and
# spare-rebuild.ps1. On 23 Dec two scripts met on ~/.ssh/config: a read that fails gives $null, $null becomes '', and ''
# was written over the file. So: one writer at a time, a failed read is told apart from an empty file, and the new text is
# swapped in whole. spare-address.ps1 carries its own copy, so it works alone; the lock file must stay the SAME in both.
# Release the lock before calling spare-address.ps1, or it waits 20 seconds for it.

# An open file, so Windows drops the lock by itself if its holder dies. $null after 20 seconds.
function Enter-SshWriteLock {
  $lockFile = Join-Path $env:USERPROFILE '.claude\logs\spare-address.lock'
  $until = (Get-Date).AddSeconds(20)
  while ($true) {
    try { return [IO.File]::Open($lockFile, 'OpenOrCreate', 'ReadWrite', 'None') } catch { }
    if ((Get-Date) -ge $until) { return $null }
    Start-Sleep -Milliseconds 100
  }
}

# The whole text; '' when there really is no such file (looked for ten times: a swap hides the name for an instant);
# $null when it is there and cannot be read - the caller must then write NOTHING.
function Read-WholeText([string]$path) {
  $absent = 0
  for ($i = 0; $i -lt 30; $i++) {
    if (-not (Test-Path -LiteralPath $path)) { $absent++; if ($absent -ge 10) { return '' } }
    else { try { return [IO.File]::ReadAllText($path) } catch { } }
    Start-Sleep -Milliseconds 100
  }
  return $null
}

# A temporary file beside it, then a swap: nobody reads half a file, and a failure leaves the old one. Never an empty text.
function Set-WholeText([string]$path, [string]$text) {
  if ([string]::IsNullOrWhiteSpace($text)) { return $false }
  $tmp = "$path.tmp-$PID"
  try {
    [IO.File]::WriteAllText($tmp, $text, (New-Object Text.UTF8Encoding($false)))
    for ($i = 0; $i -lt 30; $i++) {
      try { if (Test-Path -LiteralPath $path) { [IO.File]::Replace($tmp, $path, [NullString]::Value) } else { [IO.File]::Move($tmp, $path) }; return $true } catch { Start-Sleep -Milliseconds 100 }
    }
    return $false
  } catch { return $false } finally { if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue } }
}
