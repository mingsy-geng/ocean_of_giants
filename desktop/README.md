# Desktop builds

The game as a desktop app for Windows, macOS and Linux, with nothing to install: a
[Neutralinojs](https://neutralino.js.org) shell on the system's own web view (WebView2 on Windows, WKWebView on macOS,
WebKitGTK on Linux), with the production build (`npm run build`) embedded in the executable. Native APIs are off.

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

The workflow builds everything on Linux, then starts each build on its own system: as a server (no window), then in a
window (Linux under a virtual display), and keeps a screenshot of each as a run artifact. (The macOS runner never shows
a WebGL canvas on screen, so its screenshot has the HUD over an empty sea; the game draws correctly there all the
same.) The macOS bundle is made and signed on macOS. A pull request that touches this folder, or a manual run, does
the same without publishing. The release's text: `release-notes.md`.

GitHub's macOS runners run short at times, and a job no runner takes is cancelled after about 15 minutes. When that is
all that failed, `.github/workflows/retry-unacquired.yml` re-runs the failed jobs, up to three attempts in all. If those
run out, re-run them by hand within 5 days, while the builds are still kept: `gh run rerun <run-id> --failed`.

Neither the Windows nor the macOS build is signed with a paid certificate, so players allow each one once (the release
notes say how): SmartScreen's **More info → Run anyway**, macOS's **Privacy & Security → Open Anyway**.

## Building locally

```bash
bash desktop/build.sh                    # dist/OceanOfGiants/: every platform's binary
bash desktop/package.sh linux windows    # release/ (macos: on a Mac)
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
