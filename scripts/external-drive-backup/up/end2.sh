#!/bin/bash
# end2.sh <scratchpad> [rehearse-ejected|rehearse-busy] : waits for the backup's end, compares every upload, ejects the external
# drive if ALL of them match ("Eject it too", 25 Dec 2026), then ONE Telegram message to the owner's own chat ("Yes, message me").
# A rehearsal judges only what has arrived, pretends the eject's answer, and sends nothing.
S="$1"; R="${2:-}"; T="C:/Users/satoh/.claude/scripts/telegram-tell/tell.ts"
words="$S/up/words${R:+-$R}.txt"; log="$S/up/end${R:+-$R}.log"
node --max-old-space-size=300 --disable-warning=ExperimentalWarning "$S/up/end2.mjs" "$S" "$words" ${R:+--now --pretend} > "$log" 2>&1
code=$?; cat "$log"
[ $code -eq 0 ] || { echo "THE COMPARISON FAILED, NOTHING SENT, NOTHING EJECTED"; exit 2; }
how=$(tail -1 "$log" | tr -d '\r'); ledger="$S/up/told-$how${R:+-$R}.tsv"
if [ "$how" = GOOD ]; then
  cd /c || exit 2
  answer="NOT EJECTED"
  case "$R" in
    rehearse-ejected) answer=EJECTED;;
    rehearse-busy) ;;
    *) for try in 1 2 3 4 5; do
         powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$S/up/eject2.ps1" 2>&1 | tr -d '\r' | tee "$S/up/eject.log"
         answer=$(tail -1 "$S/up/eject.log"); [ "$answer" = EJECTED ] && break; sleep 60
       done;;
  esac
  if [ "$answer" = EJECTED ]; then printf ' The external drive is ejected, so you can unplug it now.' >> "$words"
  else printf ' The external drive is still in use on the laptop, so please do not unplug it yet. Tell Claude: eject the drive.' >> "$words"; fi
  echo "drive: $answer"
fi
cd "/f/Phoenix Workforce/phoenix-workforce" || exit 2
for try in $(seq 1 24); do
  railway run --service phoenix-people-workforce --environment production -- node scripts/run-ts.mjs "$T" "$ledger" "$words" --only=B-10 $([ -z "$R" ] && echo --apply) 2>&1 | grep -E "^(SENDING|DRY RUN|Your backup|LIVE BOT|STOP|RESULT|FAILED|UNREACHABLE)|rror"
  [ -n "$R" ] && { echo "REHEARSAL ENDED"; exit 0; }
  [ -s "$ledger" ] && { echo "TOLD HIM ON TELEGRAM ($how) $(date +%H:%M:%S)"; [ "$how" = GOOD ]; exit $?; }
  echo "try $try did not go, again in 5 minutes"; sleep 300
done
echo "COULD NOT SEND THE TELEGRAM MESSAGE ($how)"; exit 3
