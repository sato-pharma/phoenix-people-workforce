Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'claude.exe' -and $_.CommandLine -match 'a0cee446|05362108' } | ForEach-Object { '{0:dd HH:mm:ss} {1}' -f $_.CreationDate,$_.ProcessId }
