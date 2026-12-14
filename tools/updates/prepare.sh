#!/usr/bin/env bash
set -euo pipefail
tools="$ANDROID_HOME/build-tools/36.0.0"
mkdir -p kit/lib
curl -fsSL --retry 3 https://dl.google.com/dl/android/maven2/com/android/tools/build/apksig/8.9.1/apksig-8.9.1.jar -o kit/lib/apksig.jar
echo 'c070ed1394629d74641aa0906f60b2ffa1ee77e6366a1f93437f59717b1aeb89  kit/lib/apksig.jar' | sha256sum -c -
unzip -p kit/lib/apksig.jar LICENSE > kit/lib/LICENSE
javac --release 21 -encoding UTF-8 -cp kit/lib/apksig.jar -d kit/lib tools/updates/TavrimoSigner.java
javac --release 21 -encoding UTF-8 -cp 'kit/lib/*:kit/lib' -d "$RUNNER_TEMP" tools/updates/SignerTest.java
"$tools/zipalign" -P 16 -f 4 android/app/build/outputs/apk/release/app-release-unsigned.apk kit/Tavrimo.bin
sed 's/$/\r/' tools/updates/Start.cmd >kit/Start.cmd
cp tools/updates/README.txt kit/
cp VERSION kit/
cd kit
sha256sum Tavrimo.bin | cut -d' ' -f1 >Tavrimo.sha256
java -Duser.home="$RUNNER_TEMP/test-home" -cp "lib/*:lib:$RUNNER_TEMP" SignerTest
for apk in first.apk Tavrimo-Mobile.apk; do
  "$tools/apksigner" verify --verbose --print-certs "$apk" > "$apk.verify"
  grep 'Verified using v2 scheme.*true' "$apk.verify"
  grep 'Verified using v3 scheme.*true' "$apk.verify"
  "$tools/zipalign" -c -P 16 4 "$apk"
done
diff <(grep 'certificate SHA-256 digest:' first.apk.verify) <(grep 'certificate SHA-256 digest:' Tavrimo-Mobile.apk.verify)
"$tools/aapt" dump badging Tavrimo-Mobile.apk > "$RUNNER_TEMP/metadata"
grep -F "package: name='app.tavrimo.mobile'" "$RUNNER_TEMP/metadata"
grep -F "versionName='$(cat VERSION)'" "$RUNNER_TEMP/metadata"
grep -F "application-label:'Tavrimo Mobile'" "$RUNNER_TEMP/metadata"
grep -F "launchable-activity: name='app.tavrimo.planner.MainActivity'" "$RUNNER_TEMP/metadata"
"$tools/aapt" dump xmltree Tavrimo-Mobile.apk AndroidManifest.xml > "$RUNNER_TEMP/manifest"
grep -F 'app.tavrimo.planner.PlannerWidgets$Day' "$RUNNER_TEMP/manifest"
grep -F 'app.tavrimo.planner.PlannerWidgets$Classes' "$RUNNER_TEMP/manifest"
grep -F 'app.tavrimo.mobile.fileprovider' "$RUNNER_TEMP/manifest"
for f in updates.js index.html native.js cloud-bundle.js app.js campus.js mobile.css; do
  unzip -p Tavrimo-Mobile.apk "assets/public/$f" | cmp - "../www/$f"
done
rm first.apk Tavrimo-Mobile.apk first.apk.verify Tavrimo-Mobile.apk.verify
