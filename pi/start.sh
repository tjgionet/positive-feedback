#!/bin/bash
# The Resonance Guide in this Pi's own browser. resonance-guide.service runs it when the Pi starts. Stop it with stop.sh.
cd "$(dirname "$0")"; ./stop.sh
export XDG_RUNTIME_DIR=/run/user/$(id -u); W=$(ls "$XDG_RUNTIME_DIR" | grep -m1 -E '^wayland-[0-9]+$'); [ -n "$W" ] && { export WAYLAND_DISPLAY=$W; O=--ozone-platform=wayland; }
# The sound system's rule for Bluetooth speakers: they only play.
C=~/.config/wireplumber/wireplumber.conf.d; cmp -s 50-resonance.conf $C/50-resonance.conf || { mkdir -p $C; cp 50-resonance.conf $C/; systemctl --user restart wireplumber; sleep 4; }
# With no screen connected, the browser runs without a window.
grep -qx connected /sys/class/drm/card*-HDMI*/status || O=--headless=new
# Each of the two is started again if it ends, so a fault in one does not leave a tone that no phone can stop.
nohup ./keep.sh server python3 server.py > /dev/null 2>&1 &
sleep 1
# The microphone is allowed for this page only, in a browser profile of its own. The control port answers only on this Pi.
nohup ./keep.sh browser chromium $O --autoplay-policy=no-user-gesture-required --user-data-dir="$PWD/profile" --use-fake-ui-for-media-stream --no-first-run --password-store=basic --remote-debugging-port=9222 --remote-debugging-address=127.0.0.1 --app=http://localhost:4173/ > /dev/null 2>&1 &
