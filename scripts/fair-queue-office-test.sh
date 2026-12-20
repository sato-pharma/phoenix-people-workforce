# The fair-queue test on the OFFICE spare (owner, 20 Dec 2026: "Test office queue"). Twin of the home-spare test
# that passed on 20 Dec 19:43-19:46. Five real runs through the real runners (three Phoenix via office-spare-test.ps1,
# two AEGIS via aegis-office-test.ps1), started 3 s apart; P3 is cut while it waits. PASS = every surviving run takes
# the lock in the order its ticket reached C:\PhoenixSpare\queue, P3 never runs, and the queue ends empty.
# Usage: bash ~/.claude/scripts/fair-queue-office-test.sh <output folder>
O="${1:?give an output folder}"; mkdir -p "$O"
SC="C:/Users/satoh/.claude/scripts"; PHX='F:/Phoenix Workforce/phoenix-workforce'
ps1() { powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$@"; }
os() { powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$SC/office-spare.ps1" -ConnectTimeout 20 "$1" 2>&1; }
t() { node -e "console.log(new Date().toLocaleTimeString('en-GB',{timeZone:'Africa/Cairo'}))"; }
cmd() { echo "Write-Output \"$1 got the lock at \$(Get-Date -Format HH:mm:ss)\"; Start-Sleep $2"; }
echo "reach: $(os 'hostname')"
echo "queue at the start: $(os 'Get-ChildItem (Join-Path $PHX queue) -ErrorAction SilentlyContinue | ForEach-Object Name')"
ps1 "$SC/office-spare-test.ps1" "$(cmd P1 40)" -Path "$PHX" -Rev origin/main > "$O/P1.log" 2>&1 & echo "P1 started $(t)"; sleep 3
ps1 "$SC/aegis-office-test.ps1" -Command "$(cmd A2 5)" -Path 'F:/AEGIS' > "$O/A2.log" 2>&1 & echo "A2 started $(t)"; sleep 3
ps1 "$SC/office-spare-test.ps1" "$(cmd P3 5)" -Path "$PHX" -Rev origin/main > "$O/P3.log" 2>&1 & echo "P3 started $(t)"; sleep 3
ps1 "$SC/office-spare-test.ps1" "$(cmd P4 5)" -Path "$PHX" -Rev origin/main > "$O/P4.log" 2>&1 & echo "P4 started $(t)"; sleep 3
ps1 "$SC/aegis-office-test.ps1" -Command "$(cmd A5 5)" -Path 'F:/AEGIS' > "$O/A5.log" 2>&1 & echo "A5 started $(t)"
sleep 30
echo "queue before the cut (office clock $(os 'Get-Date -Format HH:mm:ss')):"
os 'Get-ChildItem (Join-Path $PHX queue) | ForEach-Object Name'
powershell.exe -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"Name='powershell.exe'\" | Where-Object { \$_.CommandLine -like '*P3 got the lock*' } | ForEach-Object { taskkill /T /F /PID \$_.ProcessId | Out-Null; 'P3 cut (pid ' + \$_.ProcessId + ')' }"
echo "at $(t)"
wait
sleep 20
echo "tickets left: $(os '(Get-ChildItem (Join-Path $PHX queue) | Measure-Object).Count')"
for n in P1 A2 P3 P4 A5; do echo "== $n"; grep -E 'got the lock|queue|waiting|ahead|exit|stop' "$O/$n.log" | tail -8; done
