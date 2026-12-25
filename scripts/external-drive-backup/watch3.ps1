param([int]$TestPid=0,[int]$Hours=168,[int]$LongSec=3,[string]$LogName='explorer-freezes.log')
$log=Join-Path $PSScriptRoot $LogName
Add-Type @"
using System;using System.Text;using System.Collections.Generic;using System.Runtime.InteropServices;
public class W2{ public delegate bool P(IntPtr h,IntPtr l);
[DllImport("user32.dll")] static extern bool EnumWindows(P p,IntPtr l);
[DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
[DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h,out uint p);
[DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h,StringBuilder s,int n);
[DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int InternalGetWindowText(IntPtr h,StringBuilder s,int n);
[DllImport("user32.dll")] static extern IntPtr SendMessageTimeout(IntPtr h,uint m,IntPtr w,IntPtr l,uint f,uint t,out IntPtr r);
public static List<string> Slow(HashSet<uint> pids,uint ms,bool any){ var r=new List<string>(); EnumWindows((h,l)=>{uint p;uint t=GetWindowThreadProcessId(h,out p); if(pids.Contains(p)&&IsWindowVisible(h)){var c=new StringBuilder(200);GetClassName(h,c,200);string n=c.ToString(); if(any||n=="Shell_TrayWnd"||n=="Progman"||n=="CabinetWClass"){IntPtr o; if(SendMessageTimeout(h,0,IntPtr.Zero,IntPtr.Zero,2,ms,out o)==IntPtr.Zero){var w=new StringBuilder(300);InternalGetWindowText(h,w,300);r.Add(p+"|"+t+"|"+n+"|"+w);}}} return true;},IntPtr.Zero); return r;} }
"@
function Say($s){ $l="[{0:MM-dd HH:mm:ss}] {1}" -f (Get-Date),$s; $l; Add-Content -LiteralPath $log -Value $l -Encoding UTF8 }
function Ids { $s=New-Object 'System.Collections.Generic.HashSet[uint32]'; if($TestPid){ if(Get-Process -Id $TestPid -EA SilentlyContinue){ [void]$s.Add([uint32]$TestPid) } } else { Get-Process explorer -EA SilentlyContinue | ForEach-Object { [void]$s.Add([uint32]$_.Id) } }; ,$s }
function Cpu { $h=@{}; foreach($q in Get-Process){ try{ $h[$q.Id]=@($q.ProcessName,$q.TotalProcessorTime.TotalMilliseconds) }catch{} }; $h }
function Th($pid2,$tid){ $x=(Get-Process -Id $pid2 -EA SilentlyContinue).Threads | Where-Object Id -eq $tid; if($x){ $wr=''; try{ if($x.ThreadState -eq 'Wait'){ $wr=$x.WaitReason } }catch{}; $ms=-1; try{$ms=$x.TotalProcessorTime.TotalMilliseconds}catch{}; @($x.ThreadState,$wr,$ms) } }
function Snap($slow){
 $a=Cpu; $t0=Get-Date
 $list=$slow | ForEach-Object { $f=$_.Split('|',4); [pscustomobject]@{P=[int]$f[0];T=[int]$f[1]} } | Sort-Object P,T -Unique
 $seen=@{}; foreach($r in $list){ $seen["$($r.T)"]=@() }; $first=@{}
 for($i=0;$i -lt 8;$i++){ foreach($r in $list){ $v=Th $r.P $r.T; if($v){ $k="$($r.T)"; $seen[$k]+=("$($v[0]) $($v[1])".Trim()); if(-not $first.ContainsKey($k)){ $first[$k]=$v[2] }; $last=$v[2]; $first["$k-last"]=$last } }; Start-Sleep -Milliseconds 100 }
 $b=Cpu; $el=((Get-Date)-$t0).TotalMilliseconds
 foreach($r in $list){ $k="$($r.T)"; Say "  thread $k of $($r.P): $((($seen[$k] | Group-Object | Sort-Object Count -Descending | ForEach-Object { "$($_.Name) x$($_.Count)" }) -join ', ')); used $([int]($first["$k-last"]-$first[$k])) ms of processor in $([int]$el) ms" }
 $top=$b.Keys | ForEach-Object { if($a[$_]){ [pscustomobject]@{n=$b[$_][0];ms=$b[$_][1]-$a[$_][1]} } } | Sort-Object ms -Descending | Select-Object -First 6
 Say "  busiest: $(($top | ForEach-Object { "$($_.n) $([int](100*$_.ms/$el/[Environment]::ProcessorCount))%" }) -join ', ')"
 $o=Get-CimInstance Win32_OperatingSystem -OperationTimeoutSec 10 -EA SilentlyContinue; $m=Get-CimInstance Win32_PerfFormattedData_PerfOS_Memory -OperationTimeoutSec 10 -EA SilentlyContinue
 Say "  free RAM $([int]($o.FreePhysicalMemory/1KB)) MB; pages read back from disk $($m.PagesInputPersec)/s"
 $d=Get-CimInstance Win32_PerfFormattedData_PerfDisk_PhysicalDisk -OperationTimeoutSec 10 -EA SilentlyContinue | Where-Object Name -ne '_Total'
 Say "  disks: $(($d | ForEach-Object { "$($_.Name) busy $(100-[Math]::Min(100,[int]$_.PercentIdleTime))% queue $($_.CurrentDiskQueueLength)" }) -join '; ')"
}
$ids=Ids; $main=if($TestPid){$TestPid}else{(Get-Process explorer | Sort-Object StartTime | Select-Object -First 1).Id}
Say "recorder 3 watching $($ids -join ', ')"
$end=(Get-Date).AddHours($Hours); $caught=0
while((Get-Date) -lt $end){
 Start-Sleep -Seconds 4; $ids=Ids
 if(-not $ids.Contains([uint32]$main)){ Say "EXPLORER ENDED OR RESTARTED (was $main, now: $($ids -join ', '))"; Start-Sleep 3; Get-WinEvent -FilterHashtable @{LogName='Application';Id=1000,1002;StartTime=(Get-Date).AddMinutes(-3)} -EA SilentlyContinue | Where-Object { $_.Message -match 'explorer\.exe' } | ForEach-Object { Say "  Windows log $($_.Id): $(($_.Message -replace '\s+',' ').Substring(0,[Math]::Min(420,($_.Message -replace '\s+',' ').Length)))" }; exit 0 }
 $s=[W2]::Slow($ids,3000,[bool]$TestPid)
 if($s.Count){ $t=(Get-Date).AddSeconds(-3); Say "FROZEN: $($s -join ' ; ')"; Snap $s; $again=$false
  while($true){ $n=[W2]::Slow((Ids),1000,[bool]$TestPid); if(-not $n.Count){ break }; $sec=((Get-Date)-$t).TotalSeconds; if($sec -ge 20 -and -not $again){ Say "  still frozen after $([int]$sec) s"; Snap $n; $again=$true }; if($sec -ge 600){ break }; Start-Sleep -Milliseconds 500 }
  $sec=[int]((Get-Date)-$t).TotalSeconds; $caught++; Say "  answered again after about $sec s"; $g=Get-Process -EA SilentlyContinue | Group-Object ProcessName | ForEach-Object { [pscustomobject]@{n=$_.Name;c=$_.Count;mb=[int](($_.Group | Measure-Object WorkingSet64 -Sum).Sum/1MB)} } | Sort-Object mb -Descending | Select-Object -First 6; Say "  most memory: $(($g | ForEach-Object { "$($_.n) x$($_.c) $($_.mb) MB" }) -join ', ')"
  if($sec -ge $LongSec -or $caught -ge 5){ Say "stopping: $caught caught"; exit 0 } } }
Say 'finished, nothing more to record'
