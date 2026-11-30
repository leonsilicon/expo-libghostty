#!/bin/bash
# Sync vendored Swift sources from the upstream tags pinned in vendor-manifest.json.
#
# CocoaPods cannot consume Swift Package Manager dependencies, so the pure-Swift
# layers of libghostty-spm (GhosttyKit re-export, GhosttyTerminal) and
# DisplayLink are vendored here as separate pods that mirror the upstream SPM
# product structure. The pre-built libghostty XCFramework is NOT vendored in
# git — `scripts/download-xcframework.mjs` fetches it at install time. Its url
# and checksum are copied into vendor-manifest.json from the binary target in
# the pinned tag's Package.swift.
#
# This vendor layer is a bridge: once React Native / Expo modules can declare
# SPM dependencies, it disappears in favor of the upstream Swift package.

set -euo pipefail

cd "$(dirname "$0")/.."
ROOT="$PWD"
VENDOR="$ROOT/ios/vendor"

json() { node -p "JSON.parse(require('fs').readFileSync('vendor-manifest.json','utf8'))$1"; }

GHOSTTY_REPO=$(json "['libghostty-spm'].repo")
GHOSTTY_TAG=$(json "['libghostty-spm'].tag")
DL_REPO=$(json "['DisplayLink'].repo")
DL_TAG=$(json "['DisplayLink'].tag")

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

echo "[*] cloning libghostty-spm @ $GHOSTTY_TAG"
git clone --quiet --depth 1 --branch "$GHOSTTY_TAG" "$GHOSTTY_REPO" "$TMP/libghostty-spm"

echo "[*] cloning DisplayLink @ $DL_TAG"
git clone --quiet --depth 1 --branch "$DL_TAG" "$DL_REPO" "$TMP/DisplayLink"

# Pin the XCFramework the tag's Package.swift points at.
node - "$TMP/libghostty-spm/Package.swift" << 'EOF'
const fs = require('fs');
const swift = fs.readFileSync(process.argv[2], 'utf8');
const target = swift.match(/\.binaryTarget\(\s*name:\s*"libghostty",\s*url:\s*"([^"]+)",\s*checksum:\s*"([0-9a-f]{64})"/);
if (!target) throw new Error('libghostty binary target not found in Package.swift');
const manifest = JSON.parse(fs.readFileSync('vendor-manifest.json', 'utf8'));
manifest['libghostty-spm'].xcframework = { url: target[1], sha256: target[2] };
fs.writeFileSync('vendor-manifest.json', JSON.stringify(manifest, null, 2) + '\n');
console.log(`[*] xcframework: ${target[1]}`);
EOF

rm -rf "$VENDOR/GhosttyKit" "$VENDOR/GhosttyTerminal" "$VENDOR/DisplayLink" "$VENDOR/MSDisplayLink"
rm -f "$VENDOR/LICENSE-MSDisplayLink.txt"
mkdir -p "$VENDOR"

cp -R "$TMP/libghostty-spm/Sources/GhosttyKit" "$VENDOR/GhosttyKit"
cp -R "$TMP/libghostty-spm/Sources/GhosttyTerminal" "$VENDOR/GhosttyTerminal"
cp -R "$TMP/DisplayLink/Sources/DisplayLink" "$VENDOR/DisplayLink"

# CocoaPods only accepts license files with no extension or .txt/.md/.markdown.
cp "$TMP/libghostty-spm/LICENSE" "$VENDOR/LICENSE-libghostty-spm.txt"
cp "$TMP/DisplayLink/LICENSE" "$VENDOR/LICENSE-DisplayLink.txt"

cat > "$VENDOR/README.md" << EOF
# Vendored sources — do not edit

Synced by \`scripts/sync-vendor.sh\` from the tags pinned in
\`vendor-manifest.json\`. Edit upstream and re-sync instead.

| Directory | Upstream | Tag |
| --- | --- | --- |
| \`GhosttyKit/\`, \`GhosttyTerminal/\` | ${GHOSTTY_REPO} | ${GHOSTTY_TAG} |
| \`DisplayLink/\` | ${DL_REPO} | ${DL_TAG} |

Licenses: \`LICENSE-libghostty-spm.txt\`, \`LICENSE-DisplayLink.txt\` (both MIT).
The \`Frameworks/\` directory is populated at install time by
\`scripts/download-xcframework.mjs\` and is not committed. CocoaPods-only
glue (such as the resource bundle lookup) lives in \`ios/shims/\`.
EOF

echo "[*] vendored:"
find "$VENDOR" -name '*.swift' | wc -l | xargs echo "    swift files:"
