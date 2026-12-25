$all=Get-CimInstance Win32_Process; $kids=$all | Group-Object ParentProcessId -AsHashTable -AsString
function Walk($id,$d){ foreach($k in $kids["$id"]){ if($k.ProcessId -ne $id){ '{0}{1} {2:n0} MB {3}' -f (' '*$d),$k.Name,($k.WorkingSetSize/1MB),(([string]$k.CommandLine) -replace '\s+',' ').Substring(0,[Math]::Min(150,([string]$k.CommandLine -replace '\s+',' ').Length)); if($d -lt 8){ Walk $k.ProcessId ($d+2) } } } }
Walk 45776 0
