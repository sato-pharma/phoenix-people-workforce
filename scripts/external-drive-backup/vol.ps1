Get-CimInstance Win32_LogicalDisk | ForEach-Object { '{0} {1} type {2}' -f $_.DeviceID,$_.VolumeName,$_.DriveType }
(Get-CimInstance Win32_DiskDrive).Model -join ', '
Get-ItemProperty 'HKCU:\Software\Google\DriveFS' -EA SilentlyContinue | Select-Object DefaultMountPoint,PerAccountPreferences | Format-List | Out-String
