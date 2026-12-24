D=~/phoenix/scratch-links; cd ~/phoenix/phoenix-workforce; n=$1; shift
rm -f "$D/$n.state"; node scripts/run-ts.mjs --env "$D/$n.ts" "$@" > "$D/$n.log" 2>&1; echo $? > "$D/$n.state"
