# Called by eject2.ps1 before the eject. Asks the waiting helper for the wear record; with no helper, one Windows prompt. Never stops the eject.
param([string]$Dir=$PSScriptRoot,[ValidateSet('','refused')][string]$FakePrompt='',[int]$Wait=120)
$go="$Dir\wear.go"; $stop="$Dir\wear.stop"; $alive="$Dir\wear.alive"; $out="$Dir\wear.json"; $tried="$Dir\wear.tried"
if((Test-Path $tried) -or (Test-Path $out)){ 'wear: already asked once'; return }
Set-Content -LiteralPath $tried -Value (Get-Date -f s)
$waiting=(Test-Path $alive) -and ((Get-Date)-(Get-Item $alive).LastWriteTime).TotalSeconds -lt 60
Set-Content -LiteralPath $go -Value 'go'
if(-not $waiting){ 'wear: no helper waiting, asking Windows for permission'
 try{ if($FakePrompt -eq 'refused'){ throw 'The operation was canceled by the user.' }
  Start-Process powershell.exe -Verb RunAs -WindowStyle Hidden -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$Dir\wear-helper.ps1`" -Dir `"$Dir`"" -ErrorAction Stop }
 catch{ "wear: not read, permission not given ($($_.Exception.Message))"; Set-Content -LiteralPath $stop -Value 'stop'; return } }
$t=Get-Date; while(-not (Test-Path $out) -and ((Get-Date)-$t).TotalSeconds -lt $Wait){ Start-Sleep 1 }
Set-Content -LiteralPath $stop -Value 'stop'
if(Test-Path $out){ Start-Sleep 2; 'wear: record saved' } else { "wear: no answer in $Wait s, carrying on" }
