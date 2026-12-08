# Desktop builds

The game as a desktop app for Windows, macOS and Linux, with nothing to install: a
[Neutralinojs](https://neutralino.js.org) shell on the system's own web view (WebView2 on Windows, WKWebView on macOS,
WebKitGTK on Linux), with the production build (`npm run build`) embedded in the executable. Native APIs are off but
for the window's full screen.

## Full screen

F11 (on every page), the main menu's **Full screen** and the 3D game's settings put the window over the whole screen,
with no title bar and no taskbar (`src/present/ui/fullscreen.ts`). Maximize is not full screen: it keeps both. The web
view's own HTML full screen would not do either: on Windows, WebView2 fills only the window unless its host handles
it, and Neutralino does not. So the page calls Neutralino's `window.setFullScreen()`, and `neutralino.config.json`:

- turns the native API on, with `nativeAllowList` naming the six window calls the page makes and nothing else;
- injects the client library into the page (`modes.window.injectClientLibrary`), which brings Neutralino's globals
  with it. Do not add `injectGlobals` too: under `tokenSecurity: "one-time"` the server gives the token out once, so
  the second injection would carry an empty token and every native call would fail.

On Windows a maximized window keeps its taskbar when it goes full screen, so the game restores it first and maximizes
it again when it comes back.

## Releases

A tag `v<version>` publishes a GitHub release with the three builds (`.github/workflows/desktop-release.yml`). The tag
must match `version` in `neutralino.config.json`:

```bash
git tag v1.0.0 && git push origin v1.0.0
```

| Download                                   | What it is                                                                  |
| ------------------------------------------ | --------------------------------------------------------------------------- |
| `OceanOfGiants-v1.0.0-windows-x64.exe`     | one file, stamped with the icon and version                                 |
| `OceanOfGiants-v1.0.0-macos-universal.zip` | `Ocean of Giants.app`, Intel and Apple silicon, ad-hoc signed               |
| `OceanOfGiants-v1.0.0-linux-x64.tar.gz`    | the binary and a `README.txt` (`README-linux.txt`: WebKitGTK, the fallback) |
| `SHA256SUMS.txt`                           | checksums                                                                   |

The workflow builds and packages everything on Linux, then starts the Linux and Windows builds on their own systems:
as a server (no window), then in a window (Linux under a virtual display), and keeps a screenshot of each as a run
artifact. The macOS build is signed on Linux ([rcodesign](https://github.com/indygreg/apple-platform-rs)) and published
without being run: hosted macOS runners can be too scarce to wait for. Try it on a Mac before relying on a release. A
pull request that touches this folder, or a manual run, does the same without publishing. The release's text:
`release-notes.md`.

Neither the Windows nor the macOS build is signed with a paid certificate, so players allow each one once (the release
notes say how): SmartScreen's **More info → Run anyway**, macOS's **Privacy & Security → Open Anyway**. The Windows
build is to be signed through SignPath Foundation's free programme for open-source projects (applied for; the
[code signing policy](../README.md#code-signing-policy)).

Each published download is attested to the run that built it (build provenance, signed through Sigstore with the
run's own identity): `gh attestation verify FILE --repo mingsy-geng/ocean_of_giants` says whether a file is the one
this repository's workflow built, from which commit and tag.

## Building locally

```bash
bash desktop/build.sh                    # dist/OceanOfGiants/: every platform's binary
bash desktop/package.sh linux windows    # release/ (and macos, on a Mac or with rcodesign installed)
bash desktop/smoke.sh desktop/dist/OceanOfGiants/OceanOfGiants-linux_x64
```

`build.sh` builds the game, copies `dist/` into `resources/`, fetches the Neutralino binaries on first run, stamps the
Windows binary with the icon and version, and builds `dist/OceanOfGiants/`. `bin/`, `resources/`, `dist/` and
`release/` are git-ignored. Icons: `icon.svg` is the source of `icon.png` (the window), `icon.ico` (Windows) and
`icon.icns` (macOS).

Check a build without its system: run the Linux binary as a server and open it in a browser:

```bash
dist/OceanOfGiants/OceanOfGiants-linux_x64 --mode=cloud --port=47312   # then http://127.0.0.1:47312/
```

Saves and volumes are kept per launch port (the app picks a free one each launch), so they may not carry between
launches.
