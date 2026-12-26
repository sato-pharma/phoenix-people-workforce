cd ~/phoenix/fake-gps-lab; mkdir -p pick
while read a re; do ( nice python3 -I dexmath.py new/$a/base.apk 5000 "$re" > pick/$a.txt 2>&1 ) & while [ $(jobs -r | wc -l) -ge 3 ]; do sleep 1; done; done; wait
