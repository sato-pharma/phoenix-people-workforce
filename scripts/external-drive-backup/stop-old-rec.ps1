$p=Get-CimInstance Win32_Process -Filter 'ProcessId=29748'; if($p -and $p.CommandLine -match 'watch2\.ps1'){ Stop-Process -Id 29748 -Force; 'old recorder process stopped' } else { 'old recorder already gone' }
Start-Sleep 1
Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'powershell.exe' -and $_.CommandLine -match '-File .*watch\d\.ps1' } | ForEach-Object { 'running: {0} since {1:HH:mm:ss} {2}' -f $_.ProcessId,$_.CreationDate,($_.CommandLine -replace '.*(watch\d\.ps1).*','$1') }
