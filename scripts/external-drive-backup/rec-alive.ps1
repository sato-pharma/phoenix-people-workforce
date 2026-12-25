Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'powershell.exe' -and $_.CommandLine -match '-File .*watch2\.ps1' } | ForEach-Object { 'recorder {0} since {1:dd HH:mm:ss}' -f $_.ProcessId,$_.CreationDate }
Get-Process explorer | ForEach-Object { 'explorer {0} {1} responding {2} since {3:dd HH:mm}' -f $_.Id,$_.PriorityClass,$_.Responding,$_.StartTime }
'free memory {0:n0} MB' -f ((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory/1KB)
