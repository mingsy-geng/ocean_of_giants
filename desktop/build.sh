#!/usr/bin/env bash
# The desktop build: a Neutralinojs shell (the system's own web view: WebView2 on Windows; no Electron) with the
# production build (vite build: dist/) embedded in the executable.
# Output: dist/OceanOfGiants/OceanOfGiants-win_x64.exe (one file to share), and Linux and macOS builds.
#   bash desktop/build.sh
# The release packages (package.sh) and GitHub's release workflow (.github/workflows/desktop-release.yml) start here.
# Needs Node (npx fetches the neu CLI and, once, the Neutralino binaries into bin/).
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
app="$here/.."
NEU="npx -y @neutralinojs/neu@11.7.2"

(cd "$app" && npm run build)
cd "$here"
version="$(node -p "require('./neutralino.config.json').version")"
[ -f bin/neutralino-win_x64.exe ] && [ -f resources/js/neutralino.js ] || $NEU update # the binaries and the client library (resources/js)
mkdir -p resources
rsync -a --delete --exclude=/js/ "$app/dist/" resources/
cp icon.png resources/icon.png
# the Windows binary's icon and version info (before the resources are appended to it)
product="Ocean of Giants"
desc="Ocean of Giants: an offshore wind farm from the seabed to its first years of power"
if [ "$(cat bin/.branded 2>/dev/null)" != "$product · $desc · $version" ]; then
  npx -y resedit-cli@2 --in bin/neutralino-win_x64.exe --out bin/neutralino-win_x64.exe --icon 1,icon.ico \
    --product-name "$product" --file-description "$desc" \
    --product-version "$version.0" --file-version "$version.0" --company-name "Ocean of Giants" --original-filename OceanOfGiants.exe
  echo "$product · $desc · $version" > bin/.branded
fi
$NEU build --release --embed-resources
ls -la dist/OceanOfGiants/
