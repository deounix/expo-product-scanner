#!/bin/bash
# Builds the matcher for iOS and Android and regenerates its Swift and Kotlin bindings.
set -euo pipefail
cd "$(dirname "$0")/../rust"
module=$(cd .. && pwd)

# Panic messages name source files. Without this they would carry the path of the home folder.
crates=${CARGO_HOME:-$HOME/.cargo}/registry/src
path_flags="--remap-path-prefix=$module/rust=matcher"$'\x1f'"--remap-path-prefix=$crates=crates"

refuse_local_paths() {
  if grep -rlF "$HOME" "$@"; then
    echo "The files above contain the path of the home folder." >&2
    exit 1
  fi
}

build_ios() {
  export CARGO_TARGET_DIR=target/ios IPHONEOS_DEPLOYMENT_TARGET=16.4
  export CARGO_ENCODED_RUSTFLAGS=$path_flags
  cargo build --release -p matcher-ffi --target aarch64-apple-ios --target aarch64-apple-ios-sim
  local device=$CARGO_TARGET_DIR/aarch64-apple-ios/release/libmatcher_ffi.a
  local simulator=$CARGO_TARGET_DIR/aarch64-apple-ios-sim/release/libmatcher_ffi.a
  local headers=$CARGO_TARGET_DIR/headers
  local bindgen=(cargo run -q -p uniffi-bindgen-cli --bin uniffi-bindgen-swift --)

  "${bindgen[@]}" --swift-sources "$device" "$module/ios/Generated"
  "${bindgen[@]}" --headers --modulemap --module-name MatcherFfiC \
    --modulemap-filename module.modulemap "$device" "$headers/MatcherFfiC"

  rm -rf "$module/ios/Frameworks/MatcherFfiC.xcframework"
  xcodebuild -create-xcframework \
    -library "$device" -headers "$headers" \
    -library "$simulator" -headers "$headers" \
    -output "$module/ios/Frameworks/MatcherFfiC.xcframework"
  refuse_local_paths "$module/ios/Frameworks" "$module/ios/Generated"
}

build_android() {
  export CARGO_TARGET_DIR=target/android
  export ANDROID_NDK_HOME=${ANDROID_NDK_HOME:-$ANDROID_HOME/ndk/27.1.12297006}
  # cargo-ndk sets max-page-size. NDK 27 also needs common-page-size for 16 KB devices.
  export CARGO_ENCODED_RUSTFLAGS=$path_flags$'\x1f'-Clink-arg=-Wl,-z,common-page-size=16384
  local libs=$module/android/src/main/jniLibs
  cargo ndk -t arm64-v8a -t armeabi-v7a -t x86_64 -P 24 -o "$libs" build --release -p matcher-ffi
  env -u CARGO_ENCODED_RUSTFLAGS cargo run -q -p uniffi-bindgen-cli --bin uniffi-bindgen -- generate \
    --language kotlin --no-format --out-dir "$module/android/src/main/java" \
    "$libs/arm64-v8a/libmatcher_ffi.so"
  refuse_local_paths "$libs" "$module/android/src/main/java"
}

case "${1:-all}" in
  ios) build_ios ;;
  android) build_android ;;
  all) build_ios; build_android ;;
  *) echo "usage: $0 [ios|android]" >&2; exit 1 ;;
esac
