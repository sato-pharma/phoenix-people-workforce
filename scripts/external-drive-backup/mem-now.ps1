$ws=@{}; Get-CimInstance Win32_PerfRawData_PerfProc_Process | Where-Object { $_.IDProcess -gt 0 } | ForEach-Object { $ws[[int]$_.IDProcess]=[double]$_.WorkingSetPrivate/1MB }
$all=@{}; Get-CimInstance Win32_Process | ForEach-Object { $all[[int]$_.ProcessId]=$_ }
$o=Get-CimInstance Win32_OperatingSystem; $m=Get-CimInstance Win32_PerfFormattedData_PerfOS_Memory
'{0:HH:mm:ss} total {1:n0} MB, free {2:n0} MB, committed {3:n0} MB; kernel pools {4:n0} MB, drivers+system code {5:n0} MB, file cache standby {6:n0} MB, modified {7:n0} MB' -f (Get-Date),($o.TotalVisibleMemorySize/1KB),($o.FreePhysicalMemory/1KB),($m.CommittedBytes/1MB),(($m.PoolNonpagedBytes+$m.PoolPagedResidentBytes)/1MB),(($m.SystemDriverResidentBytes+$m.SystemCodeResidentBytes+$m.SystemCacheResidentBytes)/1MB),(($m.StandbyCacheNormalPriorityBytes+$m.StandbyCacheReserveBytes+$m.StandbyCacheCoreBytes)/1MB),($m.ModifiedPageListBytes/1MB)
function SessionOf($id){ $c=$all[$id]; for($i=0;$i -lt 10 -and $c;$i++){ if($c.Name -eq 'claude.exe' -and [string]$c.ExecutablePath -like '*\claude-code\*'){ return $c }; $q=$all[[int]$c.ParentProcessId]; if(-not $q -or $q.ProcessId -eq $c.ProcessId){ return $null }; $c=$q } }
$app=@{}; $ses=@{}
foreach($id in $all.Keys){ $p=$all[$id]; $mb=$ws[$id]; if(-not $mb){ continue }; $s=SessionOf $id
 if($s){ $k="$($s.ProcessId)"; if(-not $ses[$k]){ $ses[$k]=@{mb=0;n=0;cmd=[string]$s.CommandLine;at=$s.CreationDate;own=0} }; $ses[$k].mb+=$mb; $ses[$k].n++; if($id -eq $s.ProcessId){ $ses[$k].own=$mb }; $n='Claude: sessions and their helpers' }
 elseif($p.Name -eq 'claude.exe'){ $n='Claude: the app itself' } else { $n=$p.Name }
 if(-not $app[$n]){ $app[$n]=@{mb=0;n=0} }; $app[$n].mb+=$mb; $app[$n].n++ }
'--- apps'; $app.GetEnumerator() | Sort-Object { -$_.Value.mb } | Select-Object -First 14 | ForEach-Object { '{0,-38} x{1,-3} {2,6:n0} MB' -f $_.Key,$_.Value.n,$_.Value.mb }
'all processes {0:n0} MB' -f (($app.Values | ForEach-Object { $_.mb } | Measure-Object -Sum).Sum)
'--- sessions'; $ses.GetEnumerator() | Sort-Object { -$_.Value.mb } | ForEach-Object { $c=$_.Value.cmd; $r=[regex]::Match($c,'--(?:resume|session-id)[= ]"?([0-9a-f-]{36})').Groups[1].Value; '{0,6:n0} MB (own {1:n0}, {2} processes) since {3:dd HH:mm} pid {4} {5}' -f $_.Value.mb,$_.Value.own,$_.Value.n,$_.Value.at,$_.Key,$r }
'--- app parts'; $all.Values | Where-Object { $_.Name -eq 'claude.exe' -and [string]$_.ExecutablePath -notlike '*\claude-code\*' } | Sort-Object { -$ws[[int]$_.ProcessId] } | Select-Object -First 8 | ForEach-Object { '{0,6:n0} MB {1}' -f $ws[[int]$_.ProcessId],([regex]::Match([string]$_.CommandLine,'--type=\S+').Value) }
