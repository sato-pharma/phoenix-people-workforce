# Reads the external drive's own wear record. Needs administrator. Sends READ requests only. Waits for wear.go, then reads once and ends.
param([string]$Dir,[int]$MaxHours=14,[ValidateSet('','good','silent','hang')][string]$Dry='')
$go="$Dir\wear.go"; $stop="$Dir\wear.stop"; $alive="$Dir\wear.alive"; $out="$Dir\wear.json"; $log="$Dir\wear.log"
function Say($s){ Add-Content -LiteralPath $log -Value ("{0:MM-dd HH:mm:ss} {1}" -f (Get-Date),$s) -Encoding UTF8 }
Add-Type @"
using System;using System.Runtime.InteropServices;using Microsoft.Win32.SafeHandles;
public class WR{ [DllImport("kernel32.dll",SetLastError=true,CharSet=CharSet.Unicode)] public static extern SafeFileHandle CreateFile(string n,uint a,uint s,IntPtr p,uint d,uint f,IntPtr t);
[DllImport("kernel32.dll",SetLastError=true)] static extern bool DeviceIoControl(SafeFileHandle h,uint c,byte[] i,int il,byte[] o,int ol,out int r,IntPtr v);
public static int Err,Status; public static string Sense="";
public static byte[] Ask(SafeFileHandle h,byte[] cdb,int len,int sec){ byte[] b=new byte[96+len]; BitConverter.GetBytes((ushort)56).CopyTo(b,0); b[6]=(byte)cdb.Length; b[7]=32; b[8]=1; BitConverter.GetBytes((uint)len).CopyTo(b,12); BitConverter.GetBytes((uint)sec).CopyTo(b,16); BitConverter.GetBytes((ulong)96).CopyTo(b,24); BitConverter.GetBytes((uint)56).CopyTo(b,32); cdb.CopyTo(b,36);
 int r; bool ok=DeviceIoControl(h,0x4D004,b,b.Length,b,b.Length,out r,IntPtr.Zero); Err=ok?0:Marshal.GetLastWin32Error(); Status=b[2]; Sense=BitConverter.ToString(b,56,18); if(!ok||Status!=0) return null; byte[] d=new byte[len]; Array.Copy(b,96,d,0,len); return d; } }
"@
function Ata16([byte]$cmd,[byte]$feat,[byte]$low,[byte]$mid,[byte]$high){ ,[byte[]](0x85,0x08,0x0E,0,$feat,0,1,0,$low,0,$mid,0,$high,0,$cmd,0) }
function Ata12([byte]$cmd,[byte]$feat,[byte]$low,[byte]$mid,[byte]$high){ ,[byte[]](0xA1,0x08,0x0E,$feat,1,$low,$mid,$high,0,$cmd,0,0) }
Set-Location C:\
Say "started, process $PID, dry='$Dry'"
if(-not $Dry){
 if(-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){ Say 'NOT ADMINISTRATOR'; exit 1 }
 # prove the request works on the laptop's own disk with the harmless "who are you", never on the external drive before the backup ends
 $h=[WR]::CreateFile('\\.\PhysicalDrive0',[uint32]3221225472,3,[IntPtr]::Zero,3,0,[IntPtr]::Zero); $d=[WR]::Ask($h,[byte[]](0x12,0,0,0,96,0),96,10)
 if($d){ Say "rehearsal on the laptop's own disk answered: $(([Text.Encoding]::ASCII.GetString($d,8,28)).Trim())" } else { Say "rehearsal on the laptop's own disk failed err=$([WR]::Err) status=$([WR]::Status)" }; $h.Close() }
$end=(Get-Date).AddHours($MaxHours)
while(-not (Test-Path $go)){ if((Test-Path $stop) -or (Get-Date) -gt $end){ Say 'told to stop, or waited too long; nothing read'; Remove-Item $alive -EA SilentlyContinue; exit 0 }; Set-Content -LiteralPath $alive -Value $PID; Start-Sleep 5 }
Say 'reading'; $res=[ordered]@{when="$(Get-Date -f s)";how='';identify='';smart='';limits='';errors='';selftests='';note=''}
if($Dry -eq 'hang'){ Start-Sleep 3600 }
elseif($Dry -eq 'silent'){ $res.note='the case does not pass the request on' }
elseif($Dry -eq 'good'){ $b=New-Object byte[] 512; $res.identify=$res.smart=$res.limits=[Convert]::ToBase64String($b); $res.how='dry' }
else{
 $w=@(Get-CimInstance Win32_DiskDrive | Where-Object { $_.Model -match 'Generic External' -and $_.Size -gt 499GB/1.0737 -and $_.PNPDeviceID -like 'SCSI\DISK&VEN_GENERIC&PROD_EXTERNAL*' })
 if($w.Count -ne 1 -or $w[0].Index -eq 0){ $res.note="drive not matched ($($w.Count))" }
 else{ $h=[WR]::CreateFile("\\.\PhysicalDrive$($w[0].Index)",[uint32]3221225472,3,[IntPtr]::Zero,3,0,[IntPtr]::Zero)
  if($h.IsInvalid){ $res.note="could not open: $([Runtime.InteropServices.Marshal]::GetLastWin32Error())" }
  else{ foreach($kind in 'Ata16','Ata12'){ $d=[WR]::Ask($h,(& $kind 0xEC 0 0 0 0),512,10); Say "$kind identify err=$([WR]::Err) status=$([WR]::Status) sense=$([WR]::Sense)"; if($d){ $res.how=$kind; $res.identify=[Convert]::ToBase64String($d); break }; if(-not (Test-Path G:\)){ break } }
   if($res.how){ foreach($q in @('smart',0xD0,0),@('limits',0xD1,0),@('errors',0xD5,1),@('selftests',0xD5,6)){ $d=[WR]::Ask($h,(& $res.how 0xB0 $q[1] $q[2] 0x4F 0xC2),512,10); Say "$($q[0]) err=$([WR]::Err) status=$([WR]::Status) sense=$([WR]::Sense)"; if($d){ $res[$q[0]]=[Convert]::ToBase64String($d) } } } else { $res.note='the case does not pass the request on' }
   $h.Close() } } }
$res | ConvertTo-Json | Set-Content -LiteralPath "$out.part" -Encoding UTF8; Move-Item -LiteralPath "$out.part" $out -Force
Remove-Item $alive -EA SilentlyContinue; Say 'finished'
