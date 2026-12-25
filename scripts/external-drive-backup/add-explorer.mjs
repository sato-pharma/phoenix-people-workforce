import fs from "fs";const f="C:/Users/satoh/.claude/scripts/claude-boost.ps1";let s=fs.readFileSync(f,"utf8");
const one=(a,b)=>{if(s.split(a).length!==2)throw new Error("anchor "+a.slice(0,60));s=s.replace(a,()=>b)};
one("ChatGPT, Edge and Chrome first, everything else second.","ChatGPT, Edge, Chrome and Windows Explorer first, everything else second.");
one("#   Chrome (owner, 2026-12-23) -> the same treatment as Edge (block 1d).\n","#   Chrome (owner, 2026-12-23) -> the same treatment as Edge (block 1d).\n#   Windows Explorer (owner, 2026-12-25) -> High, memory and disk priority normal, efficiency mode OFF (block 1e).\n");
one("# 2. Background apps give way.",`# 1e. Windows Explorer beside the other four (owner, 2026-12-25: "Raise Explorer - I give it the same priority as
#     Claude, Edge and Chrome"). Both open windows froze for 14 s at 18:45 that day, on 0.7 to 1.7 GB of free memory,
#     while about 90 processes of those apps ran ahead of it. Every explorer.exe is a window process, so High, like
#     Edge's own; what he opens from it still starts at Normal. Only Windows' own explorer.exe.
$expHigh = 0
foreach ($cim in @(Get-CimInstance Win32_Process -Filter "Name = 'explorer.exe'")) {
  if ([string]$cim.ExecutablePath -ne (Join-Path $env:WINDIR 'explorer.exe')) { continue }
  $p = Get-Process -Id $cim.ProcessId
  if (-not $p) { continue }
  if ($p.PriorityClass -ne 'High') { $p.PriorityClass = 'High' }
  if (Tune $p.Id 5 $false 2 $false) { $expHigh++ }
}

# 2. Background apps give way.`);
one("|  Chrome: {12} at High, {13} at AboveNormal  |","|  Chrome: {12} at High, {13} at AboveNormal  |  Explorer: {14} at High  |");
one("$edgeAbove, $chromeHigh, $chromeAbove\n","$edgeAbove, $chromeHigh, $chromeAbove, $expHigh\n");
fs.writeFileSync(f,s);
