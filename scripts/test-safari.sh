#!/bin/bash
# Test the extension in real Safari, with nobody at the keyboard.
#
# Safari on the Mac cannot be tested without a person (tried on Safari 27):
#   - "Allow unsigned extensions" asks for the Mac password on every launch;
#   - Safari will not switch an extension on from an automated click ("Safari detected an
#     app or service that interfered with clicking");
#   - safaridriver loads the extension, but has no way to allow it on a site, and its
#     windows stop any other click ("remotely controlled by an automated test").
# Safari in the iOS Simulator runs the same extension with none of these limits, so this
# wraps the same manifest.json, icons and src in an iOS app, installs it in a simulator
# and runs tests/safari, which switches the extension on, opens Vinted and hides a brand.
#
#   scripts/test-safari.sh [simulator UDID]     (needs macOS with Xcode)
#
# With no argument it uses an iPhone simulator on the newest iOS installed. Leaves the test's result bundle
# and screenshots in dist/safari-test/.
set -euo pipefail

cd "$(dirname "$0")/.."

APP_NAME="Vinted Brand Filter"
# The same identifier as the Mac build (scripts/build-safari.sh). The test opens the app
# by it, so change both together.
BUNDLE_ID="com.charlieadavies.Vinted-Brand-Filter"
OUT="dist/safari-test"

device="${1:-}"
if [ -z "$device" ]; then
  device=$(xcrun simctl list devices available --json | /usr/bin/python3 -c '
import json, re, sys
runtimes = json.load(sys.stdin)["devices"]
version = lambda key: [int(n) for n in re.findall(r"\d+", key.split("iOS")[-1])]
for key in sorted((k for k in runtimes if "SimRuntime.iOS" in k), key=version, reverse=True):
    for d in runtimes[key]:
        if d["name"].startswith("iPhone"):
            print(d["udid"])
            sys.exit()
sys.exit("No iPhone simulator is installed")
')
fi

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# Only what the extension ships, from the working tree as it stands.
mkdir "$work/extension"
cp -R manifest.json icons src "$work/extension/"

xcrun safari-web-extension-converter "$work/extension" \
  --project-location "$work/project" \
  --app-name "$APP_NAME" \
  --bundle-identifier "$BUNDLE_ID" \
  --swift --ios-only --copy-resources --no-open --no-prompt --force

# Unsigned: the simulator does not check signatures.
(
  cd "$work/project/$APP_NAME"
  xcodebuild -scheme "$APP_NAME" -configuration Debug \
    -derivedDataPath "$work/build" -destination "platform=iOS Simulator,id=$device" \
    CODE_SIGNING_ALLOWED=NO \
    -quiet build
)

# Boot the simulator if it is off, and in that case shut it down again afterwards.
if ! xcrun simctl list devices booted | grep -q "$device"; then
  trap 'xcrun simctl shutdown "$device" > /dev/null 2>&1; rm -rf "$work"' EXIT
fi
xcrun simctl bootstatus "$device" -b > /dev/null
xcrun simctl install "$device" "$work/build/Build/Products/Debug-iphonesimulator/$APP_NAME.app"

rm -rf "$OUT"
mkdir -p "$OUT"
status=0
xcodebuild test -project tests/safari/SafariExtensionTests.xcodeproj -scheme SafariExtensionTests \
  -derivedDataPath "$work/tests" -destination "platform=iOS Simulator,id=$device" \
  -resultBundlePath "$OUT/result.xcresult" \
  -quiet || status=$?

# The screenshots the test took, pass or fail.
if xcrun xcresulttool export attachments --path "$OUT/result.xcresult" \
  --output-path "$OUT/screenshots" > /dev/null 2>&1; then
  # They are exported under random names; give them back the names the test chose.
  /usr/bin/python3 - "$OUT/screenshots" <<'PY' || true
import json, os, sys
folder = sys.argv[1]
for test in json.load(open(os.path.join(folder, "manifest.json"))):
    for a in test["attachments"]:
        suggested = a["suggestedHumanReadableName"]
        name = suggested.split("_0_")[0] + os.path.splitext(suggested)[1]
        os.rename(os.path.join(folder, a["exportedFileName"]), os.path.join(folder, name))
os.remove(os.path.join(folder, "manifest.json"))
PY
fi

if [ "$status" -eq 0 ]; then
  echo "Safari test passed (results in $OUT)"
else
  echo "Safari test FAILED (results in $OUT)" >&2
fi
exit "$status"
