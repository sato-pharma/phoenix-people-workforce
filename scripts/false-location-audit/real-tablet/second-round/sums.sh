#!/bin/bash
# one after another, two at a time
cd ~/phoenix/fake-gps-lab
while read a re; do [ -s new/$a/math.txt ] && continue
  ( nice -n 10 python3 -I dexmath.py new/$a/base.apk 6000 "$re" > new/$a/math.txt 2>&1; echo "$a $(wc -c < new/$a/math.txt)" ) &
  while [ $(jobs -r | wc -l) -ge 2 ]; do sleep 1; done
done; wait
