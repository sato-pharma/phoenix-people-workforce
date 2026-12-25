cd ~/phoenix/fake-gps-lab; mkdir -p sdk/system-images/android-34/google_apis avd/rep.avd userhome
[ -d sdk/platform-tools ] || unzip -q dl/platform-tools.zip -d sdk
[ -d sdk/emulator ] || unzip -q dl/emulator.zip -d sdk
[ -d sdk/system-images/android-34/google_apis/x86_64 ] || unzip -q dl/sysimg.zip -d sdk/system-images/android-34/google_apis
echo UNPACKED
