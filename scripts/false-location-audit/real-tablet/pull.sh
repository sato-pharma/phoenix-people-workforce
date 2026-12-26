. ~/phoenix/fake-gps-lab/tl.sh
for p in com.incorporateapps.fakegps.fre location.changer.fake.gps.spoof.emulator com.neocode.fakegps com.luckydog.mocpogoapp com.ymwm.simulation.location dev.gpsemulator.app com.fake.gps.location.changer.spoof.imockgo com.fake.gps.location.turbo.share fake.gps.location com.gpspoofer.app com.nan.elsewhere com.aistudio.locationchanger.vxplqd com.xmap.bluemap com.locationjoystick.app; do
 mkdir -p $L/new/$p
 $A shell pm path $p </dev/null | sed 's/package://' | tr -d '\r' | while read f; do adb -s $S pull "$f" $L/new/$p/ </dev/null >/dev/null 2>&1; done
 echo "$p $(ls $L/new/$p | wc -l) files $(du -sh $L/new/$p | cut -f1)"
done; echo DONE
