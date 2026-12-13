#!/usr/bin/env bash
set -eu
umask 077
tools="$ANDROID_HOME/build-tools/36.0.0"
key="$RUNNER_TEMP/tavrimo.p12"
trap 'rm -f "$key"' EXIT
test -n "$KEYSTORE_B64" && test -n "$SIGN_PASSWORD" || exit 1
printf '%s' "$KEYSTORE_B64" | base64 --decode > "$key"
unset KEYSTORE_B64
"$tools/zipalign" -P 16 -f 4 android/app/build/outputs/apk/release/app-release-unsigned.apk "$RUNNER_TEMP/aligned.apk"
"$tools/apksigner" sign --ks "$key" --ks-key-alias tavrimo --ks-pass env:SIGN_PASSWORD --key-pass env:SIGN_PASSWORD --out Tavrimo.apk "$RUNNER_TEMP/aligned.apk"
"$tools/apksigner" verify --verbose --print-certs Tavrimo.apk
sha256sum Tavrimo.apk > SHA256SUMS
