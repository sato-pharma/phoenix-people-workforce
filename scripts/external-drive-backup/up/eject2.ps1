param([switch]$Look)
Set-Location C:\
Add-Type 'using System;using System.Text;using System.Runtime.InteropServices;public class Cm{[DllImport("cfgmgr32.dll",CharSet=CharSet.Unicode)]public static extern int CM_Locate_DevNodeW(out uint d,string id,int f);[DllImport("cfgmgr32.dll")]public static extern int CM_Get_Parent(out uint p,uint d,int f);[DllImport("cfgmgr32.dll",CharSet=CharSet.Unicode)]public static extern int CM_Get_Device_IDW(uint d,StringBuilder b,int n,int f);[DllImport("cfgmgr32.dll",CharSet=CharSet.Unicode)]public static extern int CM_Request_Device_EjectW(uint d,out int veto,StringBuilder name,int n,int f);}'
$w=Get-CimInstance Win32_DiskDrive | Where-Object { $_.Model -match 'Generic External' -and $_.Size -gt 499GB/1.0737 -and $_.PNPDeviceID -like 'SCSI\DISK&VEN_GENERIC&PROD_EXTERNAL*' }
if(@($w).Count -ne 1){ "drive not matched ($(@($w).Count))"; exit 1 }
$d=0;$p=0; [void][Cm]::CM_Locate_DevNodeW([ref]$d,$w.PNPDeviceID,0); [void][Cm]::CM_Get_Parent([ref]$p,$d,0); $sb=New-Object Text.StringBuilder 400; [void][Cm]::CM_Get_Device_IDW($p,$sb,400,0); "parent $sb"
if("$sb" -notlike 'USB\*'){ 'parent is not a USB device, not ejecting'; exit 1 }
if($Look){ 'LOOK ONLY: this is the drive that would be ejected'; exit 0 }
$old='C:/Users/satoh/AppData/Local/Temp/claude/c303958639e1f41b/a0cee446-291c-483e-a16c-6efa2ee11754/scratchpad/up'
$wd=if((Test-Path "$old/wear.alive") -and ((Get-Date)-(Get-Item "$old/wear.alive").LastWriteTime).TotalSeconds -lt 60){$old}else{$PSScriptRoot}
try{ & "$PSScriptRoot/wear-step.ps1" -Dir $wd; if($wd -ne $PSScriptRoot){ Copy-Item "$wd/wear.json","$wd/wear.log" $PSScriptRoot -Force -EA SilentlyContinue } }catch{ "wear: step failed, carrying on ($_)" }
foreach($i in 1..4){ $v=0; $n=New-Object Text.StringBuilder 400; $r=[Cm]::CM_Request_Device_EjectW($p,[ref]$v,$n,400,0); "$(Get-Date -f HH:mm:ss) eject result=$r veto=$v $n"; if($r -eq 0 -and $v -eq 0){ break }; Start-Sleep 5 }
Start-Sleep 2; "G still here: $(Test-Path G:\)  L still here: $(Test-Path L:\)  disks: $((Get-CimInstance Win32_DiskDrive).Model -join ', ')"
if($r -eq 0 -and $v -eq 0 -and -not (Test-Path G:/) -and -not (Test-Path L:/)){ 'EJECTED' } else { 'NOT EJECTED' }
