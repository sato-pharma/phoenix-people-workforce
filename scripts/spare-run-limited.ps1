<#
.SYNOPSIS
  Runs ONE program (ssh.exe or scp.exe) with a hard time limit, prints its output, and exits with its code; 124 = it was
  ended at the limit. Owner, 2026-12-23: "fix the stuck localhost update job".

  WHY. Windows' ssh.exe can finish its work on the spare and then never return while its own input is left open: on
  23 Dec 2026 a one-line read hung the 10-minute update of localhost from 03:08, and Windows skips every later run while
  one is alive. Keep-alives do not catch it, because the connection itself is healthy. Measured that night: 2 of 11 runs
  hung with the input open, 0 of 11 with it closed. So the input is closed here, and the limit ends anything else.

  Used by spare.ps1 (-MaxSeconds) and by the scp calls of spare-follow-production.ps1 and spare-self-heal-ensure.ps1.
#>
param([Parameter(Mandatory)][string]$Exe, [Parameter(Mandatory)][string[]]$Arguments, [Parameter(Mandatory)][int]$MaxSeconds)
$i = New-Object Diagnostics.ProcessStartInfo
$i.FileName = $Exe
$i.Arguments = (@($Arguments | ForEach-Object {
  if ($_ -match '"') { throw 'an argument holds a double quote, which this script does not escape' }
  if ($_ -match '\s') { '"' + $_ + '"' } else { $_ }
}) -join ' ')
$i.UseShellExecute = $false
$i.CreateNoWindow = $true
$i.RedirectStandardInput = $true; $i.RedirectStandardOutput = $true; $i.RedirectStandardError = $true
$i.StandardOutputEncoding = New-Object Text.UTF8Encoding($false); $i.StandardErrorEncoding = $i.StandardOutputEncoding
$p = [Diagnostics.Process]::Start($i)
$p.StandardInput.Close()
$out = $p.StandardOutput.ReadToEndAsync(); $err = $p.StandardError.ReadToEndAsync()   # both read at once, or a full pipe stops the program
$code = 124
if ($p.WaitForExit($MaxSeconds * 1000)) { $code = $p.ExitCode } else { try { $p.Kill() } catch {} }
[void][Threading.Tasks.Task]::WaitAll([Threading.Tasks.Task[]]@($out, $err), 5000)
if ($out.IsCompleted -and $out.Result) { $out.Result.TrimEnd("`r", "`n") -split "`r?`n" }
if ($err.IsCompleted -and $err.Result) { [Console]::Error.Write($err.Result) }
if ($code -eq 124) { [Console]::Error.WriteLine("ended after $MaxSeconds s without finishing: $(Split-Path -Leaf $Exe)") }
$p.Dispose()
exit $code
