Ocean of Giants 1.0: build an offshore wind farm from the seabed to its first years of power.

Run it:
    ./OceanOfGiants

It uses the system's web view, WebKitGTK. If it says the library is missing, install it:
    Debian, Ubuntu, Mint, Pop!_OS:  sudo apt install libwebkit2gtk-4.1-0
    Fedora:                         sudo dnf install webkit2gtk4.1
    Arch:                           sudo pacman -S webkit2gtk-4.1

No window, a black one, or a plain grey or white one (some graphics drivers and sessions): try these in order.
    1. ./play-in-browser.sh          plays in your browser; always works if the game starts
    2. GDK_BACKEND=x11 ./OceanOfGiants
    3. WEBKIT_DISABLE_DMABUF_RENDERER=0 ./OceanOfGiants   (the launcher turns this renderer off by default)
If none works, send us the output of:
    cat /etc/os-release | head -3; echo $XDG_SESSION_TYPE $XDG_CURRENT_DESKTOP
    lspci | grep -iE 'vga|3d'; dpkg -l | grep -E 'webkit2gtk|bubblewrap'
    ./OceanOfGiants 2>&1 | head -40
