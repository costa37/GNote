#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
APP="dist/GNote.app"
VERSION=$(/usr/libexec/PlistBuddy -c 'Print CFBundleShortVersionString' "$APP/Contents/Info.plist")
if /usr/libexec/PlistBuddy -c 'Print GNotePreview' "$APP/Contents/Info.plist" >/dev/null 2>&1; then
    echo "Build the release before packaging." >&2
    exit 1
fi
temp_dir=$(mktemp -d)
trap 'rm -rf "$temp_dir"' EXIT
codesign --verify --deep --strict "$APP"
if [[ "${AD_HOC_RELEASE:-0}" != 1 ]]; then
    : "${NOTARY_PROFILE:?Set the name of your notarytool Keychain profile}"
    codesign --verify -R 'anchor apple generic and certificate leaf[field.1.2.840.113635.100.6.1.13] exists' "$APP"
    ditto -c -k --keepParent "$APP" "$temp_dir/notarize.zip"
    xcrun notarytool submit "$temp_dir/notarize.zip" --keychain-profile "$NOTARY_PROFILE" --wait
    xcrun stapler staple "$APP"
fi
ARCHIVE="GNote-$VERSION-arm64.zip"
ditto -c -k --sequesterRsrc --keepParent "$APP" "dist/$ARCHIVE"
ditto -x -k "dist/$ARCHIVE" "$temp_dir/extracted"
codesign --verify --deep --strict "$temp_dir/extracted/GNote.app"
if [[ "${AD_HOC_RELEASE:-0}" != 1 ]]; then
    xcrun stapler validate "$temp_dir/extracted/GNote.app"
    spctl --assess --type execute "$temp_dir/extracted/GNote.app"
fi
(cd dist && shasum -a 256 "$ARCHIVE" > "$ARCHIVE.sha256")
python3 scripts/create-appcast.py
printf 'Packaged dist/%s\n' "$ARCHIVE"
