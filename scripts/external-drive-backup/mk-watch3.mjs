import fs from "fs";let s=fs.readFileSync("watch2.ps1","utf8");
const one=(a,b)=>{if(s.split(a).length!==2)throw new Error("anchor "+a.slice(0,50));s=s.replace(a,()=>b)};
one("[int]$LongSec=10","[int]$LongSec=3");
one('Say "  answered again after about $sec s"','Say "  answered again after about $sec s"; $g=Get-Process -EA SilentlyContinue | Group-Object ProcessName | ForEach-Object { [pscustomobject]@{n=$_.Name;c=$_.Count;mb=[int](($_.Group | Measure-Object WorkingSet64 -Sum).Sum/1MB)} } | Sort-Object mb -Descending | Select-Object -First 6; Say "  most memory: $(($g | ForEach-Object { "$($_.n) x$($_.c) $($_.mb) MB" }) -join \', \')"');
one("recorder 2 watching","recorder 3 watching");
fs.writeFileSync("watch3.ps1","\ufeff"+s);
