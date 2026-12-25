Get-ScheduledTask | Where-Object { "$($_.Actions.Arguments)" -match 'off-host' -or $_.TaskName -match 'AEGIS' } | ForEach-Object { $i=$_ | Get-ScheduledTaskInfo; '{0} | {1} | last {2:dd MMM HH:mm} result {3} | next {4:dd MMM HH:mm}' -f $_.TaskName,$_.State,$i.LastRunTime,$i.LastTaskResult,$i.NextRunTime }
'Google Drive open: ' + [bool](Get-Process GoogleDriveFS -EA SilentlyContinue)
