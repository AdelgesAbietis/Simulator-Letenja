#!/usr/bin/env bash
# Builds CessnaSLO.apk without Gradle, using the Android tools packaged by Ubuntu/Debian:
#   sudo apt-get install android-sdk-platform-23 aapt apksigner zipalign dalvik-exchange openjdk-17-jdk-headless
set -euo pipefail
cd "$(dirname "$0")/app"
J=${ANDROID_JAR:-/usr/lib/android-sdk/platforms/android-23/android.jar}
OUT=../build; rm -rf "$OUT"; mkdir -p "$OUT/obj" "$OUT/gen"
aapt package -f -m -J "$OUT/gen" -M AndroidManifest.xml -S res -I "$J"
javac -nowarn -source 8 -target 8 -bootclasspath "$J" -classpath "$J" -d "$OUT/obj" "$OUT"/gen/si/cessna/sim/R.java src/si/cessna/sim/MainActivity.java
dalvik-exchange --dex --min-sdk-version=23 --output="$OUT/classes.dex" "$OUT/obj"
aapt package -f -M AndroidManifest.xml -S res -A assets -I "$J" -0 json -0 bin -F "$OUT/unsigned.apk"
(cd "$OUT" && aapt add unsigned.apk classes.dex >/dev/null && zipalign -f -p 4 unsigned.apk aligned.apk)
# Signing key: keep it private and reuse it, or phones refuse to update the installed app.
KS=${KEYSTORE:-../release.jks}; PASS=${KEYSTORE_PASS:-changeit}
[ -f "$KS" ] || keytool -genkeypair -keystore "$KS" -alias cessna -keyalg RSA -keysize 2048 -validity 10000 -storepass "$PASS" -keypass "$PASS" -dname "CN=Cessna SLO"
apksigner sign --ks "$KS" --ks-pass "pass:$PASS" --ks-key-alias cessna --out ../CessnaSLO.apk "$OUT/aligned.apk"
echo "Done: $(cd .. && pwd)/CessnaSLO.apk"
