#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
export CLANG_MODULE_CACHE_PATH="${CLANG_MODULE_CACHE_PATH:-$PWD/.build/module-cache}"
CONFIGURATION="${CONFIGURATION:-release}"
VERSION=$(python3 -c 'import json; print(json.load(open("version.json"))["version"])')
BUILD_NUMBER=$(python3 -c 'import json; print(json.load(open("version.json"))["build"])')
APP="$PWD/dist/GNote.app"
SPARKLE="$PWD/.build/artifacts/sparkle/Sparkle"
if [[ -n "${SPARKLE_SDK:-}" ]]; then
    SPARKLE="$SPARKLE_SDK"
else
    swift package resolve
fi
# AppKit chooses its native appearance from the linked SDK version.
# Keep the minimum supported OS separate from the SDK used for linking.
MACOS_SDK=$(xcrun --sdk macosx --show-sdk-path)
BINARY_DIR="$PWD/.build/gnote-$CONFIGURATION"
mkdir -p "$BINARY_DIR"
case "$CONFIGURATION" in
    release) flags=(-O) ;;
    debug) flags=(-Onone -g) ;;
    *) echo "Unknown configuration: $CONFIGURATION" >&2; exit 1 ;;
esac
swiftc Sources/GNote/*.swift -target arm64-apple-macos13.0 -sdk "$MACOS_SDK" "${flags[@]}" \
    -F "$SPARKLE/Sparkle.xcframework/macos-arm64_x86_64" \
    -Xlinker -rpath -Xlinker @executable_path/../Frameworks -o "$BINARY_DIR/GNote"
if [[ "${PREVIEW:-0}" == 1 ]]; then
    PUBLIC_KEY=""
else
    PUBLIC_KEY=$(tr -d '\r\n' < updates/public-key.txt)
fi
# A clean bundle prevents stale resources and signatures surviving rebuilds.
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
mkdir -p "$APP/Contents/Frameworks"
ditto "$SPARKLE/Sparkle.xcframework/macos-arm64_x86_64/Sparkle.framework" "$APP/Contents/Frameworks/Sparkle.framework"
cp "$SPARKLE/LICENSE" "$APP/Contents/Resources/Sparkle-LICENSE.txt"
cp Resources/* "$APP/Contents/Resources/"
cp "$BINARY_DIR/GNote" "$APP/Contents/MacOS/GNote"
cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>com.costa37.GNote</string>

<key>CFBundleIconFile</key><string>GNote.icns</string>
<key>CFBundleName</key><string>GNote</string>
<key>CFBundleDisplayName</key><string>GNote</string>
<key>CFBundleExecutable</key><string>GNote</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>$VERSION</string>
<key>CFBundleVersion</key><string>$BUILD_NUMBER</string>
<key>LSMinimumSystemVersion</key><string>13.0</string>
<key>NSPrincipalClass</key><string>NSApplication</string>
<key>UTExportedTypeDeclarations</key><array><dict>
<key>UTTypeIdentifier</key><string>com.costa37.gnote.document</string>
<key>UTTypeDescription</key><string>GNote Document</string>
<key>UTTypeConformsTo</key><array><string>public.text</string></array>
<key>UTTypeIconFile</key><string>GNote.icns</string>
<key>UTTypeTagSpecification</key><dict>
<key>public.filename-extension</key><array><string>gnote</string></array>
</dict></dict></array>
<key>CFBundleDocumentTypes</key><array><dict>
<key>CFBundleTypeIconFile</key><string>GNote.icns</string>
<key>CFBundleTypeName</key><string>GNote Document</string>
<key>LSItemContentTypes</key><array><string>com.costa37.gnote.document</string></array>
<key>LSHandlerRank</key><string>Owner</string>
<key>CFBundleTypeRole</key><string>Editor</string>
<key>NSDocumentClass</key><string>GNoteDocument</string>
</dict></array>
<key>NSHighResolutionCapable</key><true/>
<key>SUFeedURL</key><string>https://github.com/costa37/GNote/releases/latest/download/appcast.xml</string>
<key>SUPublicEDKey</key><string>$PUBLIC_KEY</string>
<key>SUAllowsAutomaticUpdates</key><false/>
<key>SUEnableAutomaticChecks</key><true/>
<key>SUEnableSystemProfiling</key><false/>
<key>SUVerifyUpdateBeforeExtraction</key><true/>
</dict></plist>
PLIST
if [[ "${PREVIEW:-0}" == 1 ]]; then
    /usr/libexec/PlistBuddy -c "Add GNotePreview bool true" "$APP/Contents/Info.plist"
    /usr/libexec/PlistBuddy -c "Set CFBundleShortVersionString $VERSION-preview.21" "$APP/Contents/Info.plist"
fi
if [[ "${PREVIEW:-0}" == 1 || "${AD_HOC_RELEASE:-0}" == 1 ]]; then
    codesign --force --sign - "$APP"
else
    : "${DEVELOPER_ID_APPLICATION:?Set the Developer ID Application signing identity}"
    codesign --force --options runtime --timestamp --sign "$DEVELOPER_ID_APPLICATION" "$APP"
    codesign --verify -R 'anchor apple generic and certificate leaf[field.1.2.840.113635.100.6.1.13] exists' "$APP"
fi
codesign --verify --deep --strict "$APP"
printf 'Built %s\n' "$APP"
