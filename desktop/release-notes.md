**Ocean of Giants @VERSION@**: build an offshore wind farm from the seabed to its first years of power. One download,
nothing to install.

| System                                   | Download                                      |
| ---------------------------------------- | --------------------------------------------- |
| Windows 10 or 11 (64-bit)                | `OceanOfGiants-@VERSION@-windows-x64.exe`     |
| macOS 11 or later (Intel, Apple silicon) | `OceanOfGiants-@VERSION@-macos-universal.zip` |
| Linux (x86-64)                           | `OceanOfGiants-@VERSION@-linux-x64.tar.gz`    |

**Windows.** Double-click the `.exe`. It is not signed, so SmartScreen may stop it: **More info → Run anyway**. It
uses Microsoft Edge WebView2, already on Windows 11 and on up-to-date Windows 10.

**macOS.** Unzip, and drag **Ocean of Giants** to Applications. It is not notarised, so the first time macOS refuses
to open it: open **System Settings → Privacy & Security**, and click **Open Anyway** next to the message about the
game (or, in Terminal, `xattr -dr com.apple.quarantine "/Applications/Ocean of Giants.app"`).

**Linux.** `tar xzf OceanOfGiants-@VERSION@-linux-x64.tar.gz`, then `OceanOfGiants/OceanOfGiants`. It needs
WebKitGTK (`libwebkit2gtk-4.1-0` on Debian and Ubuntu); the `README.txt` inside says more.

**Full screen**: F11, or **Full screen** at the foot of the main menu (Maximize keeps the title bar and the taskbar).

Saves and volume settings are kept per launch and may not carry from one launch to the next. Checksums:
`SHA256SUMS.txt`.

**Check a download.** Each one is attested to the GitHub Actions run that built it from this tag:
`gh attestation verify OceanOfGiants-@VERSION@-windows-x64.exe --repo @REPO@` (any of the three files).

**Code signing policy**: https://github.com/@REPO@#code-signing-policy
