#!/bin/bash
# Build the Safari version: a macOS app that carries the extension, zipped for release.
#
# Safari only loads an extension from inside an app, so Xcode's converter wraps the same
# manifest.json, icons and src that Chrome loads. Nothing is committed for Safari: the
# Xcode project is generated here every time.
#
#   scripts/build-safari.sh [build-number]     (needs macOS with Xcode)
#
# Leaves dist/vinted-brand-filter-safari.zip, holding "Vinted Brand Filter.app".
set -euo pipefail

cd "$(dirname "$0")/.."

APP_NAME="Vinted Brand Filter"
# The converter derives the app's identifier from the app name and the extension's from
# this option, and the build fails unless the first is a prefix of the second. Spelling
# it the way the converter would makes the two agree.
BUNDLE_ID="com.charlieadavies.Vinted-Brand-Filter"
ZIP="vinted-brand-filter-safari.zip"
BUILD_NUMBER="${1:-1}"

version=$(/usr/bin/plutil -extract version raw -o - manifest.json)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# Only what the extension ships, from the working tree as it stands.
mkdir "$work/extension"
cp -R manifest.json icons src "$work/extension/"

xcrun safari-web-extension-converter "$work/extension" \
  --project-location "$work/project" \
  --app-name "$APP_NAME" \
  --bundle-identifier "$BUNDLE_ID" \
  --swift --macos-only --copy-resources --no-open --no-prompt --force

# Signed ad hoc ("-"): there is no Apple Developer certificate, which is why Safari asks
# for "Allow unsigned extensions" (docs/install-safari.md).
(
  cd "$work/project/$APP_NAME"
  xcodebuild -scheme "$APP_NAME" -configuration Release \
    -derivedDataPath "$work/build" -destination "generic/platform=macOS" \
    ARCHS="arm64 x86_64" ONLY_ACTIVE_ARCH=NO \
    MACOSX_DEPLOYMENT_TARGET=12.0 \
    MARKETING_VERSION="$version" CURRENT_PROJECT_VERSION="$BUILD_NUMBER" \
    CODE_SIGN_STYLE=Manual CODE_SIGN_IDENTITY=- DEVELOPMENT_TEAM= \
    -quiet build
)

app="$work/build/Build/Products/Release/$APP_NAME.app"
appex="$app/Contents/PlugIns/$APP_NAME Extension.appex"
codesign --verify --deep --strict "$app"
test -f "$appex/Contents/Resources/manifest.json"
# Safari silently ignores an extension that is not sandboxed.
codesign -d --entitlements - --xml "$appex" 2>/dev/null | grep -q com.apple.security.app-sandbox

mkdir -p dist
rm -f "dist/$ZIP"
# ditto, not zip: it keeps the signature and symlinks intact through Finder's unzip.
ditto -c -k --keepParent "$app" "dist/$ZIP"
echo "Built dist/$ZIP ($APP_NAME $version, build $BUILD_NUMBER)"
