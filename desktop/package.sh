#!/usr/bin/env bash
# The release packages, from build.sh's output (dist/OceanOfGiants/), into release/:
#   linux    OceanOfGiants-v<version>-linux-x64.tar.gz     the binary and a README, in a folder
#   windows  OceanOfGiants-v<version>-windows-x64.exe      the one file, as built
#   macos    OceanOfGiants-v<version>-macos-universal.zip  an app bundle (Intel and Apple silicon), ad-hoc signed
#            (on macOS with codesign and ditto; elsewhere with rcodesign, on the PATH, and zip)
#   bash desktop/package.sh linux windows macos
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$here"
name="OceanOfGiants"
version="$(node -p "require('./neutralino.config.json').version")"
built="dist/$name"
out="release"
mkdir -p "$out"

linux() {
  local stage
  stage="$(mktemp -d)"
  mkdir "$stage/$name"
  install -m 755 "$built/$name-linux_x64" "$stage/$name/$name.bin"
  install -m 755 linux-launcher.sh "$stage/$name/$name"
  install -m 755 play-in-browser.sh "$stage/$name/play-in-browser.sh"
  cp README-linux.txt "$stage/$name/README.txt"
  tar -C "$stage" --owner=0 --group=0 --numeric-owner -czf "$out/$name-v$version-linux-x64.tar.gz" "$name"
  rm -rf "$stage"
}

windows() {
  cp "$built/$name-win_x64.exe" "$out/$name-v$version-windows-x64.exe"
}

macos() {
  local stage app zipfile
  zipfile="$here/$out/$name-v$version-macos-universal.zip"
  stage="$(mktemp -d)"
  app="$stage/Ocean of Giants.app"
  mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
  # the universal binary, resources embedded: nothing in the bundle besides it and the icon
  install -m 755 "$built/$name-mac_universal" "$app/Contents/MacOS/$name"
  cp icon.icns "$app/Contents/Resources/icon.icns"
  cat > "$app/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleExecutable</key><string>$name</string>
  <key>CFBundleIdentifier</key><string>game.oceanofgiants</string>
  <key>CFBundleName</key><string>Ocean of Giants</string>
  <key>CFBundleDisplayName</key><string>Ocean of Giants</string>
  <key>CFBundleIconFile</key><string>icon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$version</string>
  <key>CFBundleVersion</key><string>$version</string>
  <key>CFBundleInfoDictionaryVersion</key><string>6.0</string>
  <key>LSMinimumSystemVersion</key><string>11.0</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.simulation-games</string>
  <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
PLIST
  # Apple silicon runs only signed code; embedding the resources broke the binary's own (linker) signature.
  # Ad-hoc, not notarised: Gatekeeper still asks the player to allow it once (README.md).
  if [ "$(uname -s)" = Darwin ]; then
    codesign --force --sign - "$app"
    codesign --verify --strict --verbose=2 "$app"
    ditto -c -k --sequesterRsrc --keepParent "$app" "$zipfile"
  else
    rcodesign sign "$app" # with no certificate given: ad-hoc
    rm -f "$zipfile"      # zip would add to an old one
    (cd "$stage" && zip -qry "$zipfile" "$(basename "$app")") # keeps the binary executable
  fi
  rm -rf "$stage"
}

for target in "$@"; do
  case "$target" in
    linux | windows | macos) "$target" ;;
    *) echo "unknown target: $target (linux, windows, macos)" >&2 && exit 2 ;;
  esac
done
ls -la "$out"
