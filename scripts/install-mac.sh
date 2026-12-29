#!/bin/bash
set -eu
root="$1"
node="$2"
ver="$3"
dest="$HOME/Applications"
app="$dest/Fibo.app"
res="Contents/Resources"
here="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$dest"
if [ -e "$app" ]; then
  [ -f "$app/$res/fibo-root" ] || exit 1
  if [ "$(cat "$app/$res/fibo-root")" = "$root" ] && [ "$(cat "$app/$res/fibo-version")" = "$ver" ] && [ "$(cat "$app/$res/fibo-node")" = "$node" ]; then exit 0; fi
fi
scratch="$(mktemp -d "$dest/.fibo.XXXXXXXX")"
new="$scratch/Fibo.app"
/usr/bin/osacompile -o "$new" "$here/launcher.applescript"
printf '%s' "$root" > "$new/$res/fibo-root"
printf '%s' "$ver" > "$new/$res/fibo-version"
printf '%s' "$node" > "$new/$res/fibo-node"
cp "$here/Fibo.icns" "$new/$res/applet.icns"
plist="$new/Contents/Info.plist"
/usr/bin/plutil -replace CFBundleIdentifier -string local.fibo.desktop "$plist" || /usr/bin/plutil -insert CFBundleIdentifier -string local.fibo.desktop "$plist"
/usr/bin/plutil -replace CFBundleIconFile -string applet.icns "$plist" || /usr/bin/plutil -insert CFBundleIconFile -string applet.icns "$plist"
/usr/bin/plutil -replace CFBundleShortVersionString -string "$ver" "$plist" || /usr/bin/plutil -insert CFBundleShortVersionString -string "$ver" "$plist"
/usr/bin/plutil -replace NSHighResolutionCapable -bool YES "$plist" || /usr/bin/plutil -insert NSHighResolutionCapable -bool YES "$plist"
/usr/bin/codesign --force --sign - "$new"
/usr/bin/codesign --verify "$new"
if [ -d "$app" ]; then mv "$app" "$scratch/previous.app"; fi
if ! mv "$new" "$app"; then
  if [ -d "$scratch/previous.app" ]; then mv "$scratch/previous.app" "$app"; fi
  exit 1
fi
if [ -d "$scratch/previous.app" ]; then mv "$scratch/previous.app" "$HOME/.Trash/Fibo-launcher-$(basename "$scratch").app"; fi
rmdir "$scratch"
