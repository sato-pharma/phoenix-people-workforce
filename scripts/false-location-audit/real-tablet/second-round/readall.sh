#!/bin/bash
# Reads every new app that has no reading yet, two at a time.
cd ~/phoenix/fake-gps-lab
for a in "$@"; do
  [ -s new/$a/base.apk ] && [ ! -s new/$a/find.done ] || continue
  ( nice -n 10 python3 -I dexfind.py new/$a/base.apk > new/$a/find.txt 2>&1; echo "$?" > new/$a/find.done ) &
  while [ $(jobs -r | wc -l) -ge 2 ]; do sleep 0.5; done
done
wait
wc -l new/*/find.txt
