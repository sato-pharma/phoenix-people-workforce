D=~/phoenix/scratch-links; cd ~/phoenix/phoenix-workforce; plan=$1; tag=$2; n=$3; rm -f $D/$tag.state
for p in $(seq 0 $((n-1))); do node scripts/run-ts.mjs --env $D/link.ts $D/$plan $D/$tag-$p.jsonl apply $p $n > $D/$tag-$p.log 2>&1 & done; wait; echo done > $D/$tag.state
