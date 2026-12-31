#!/bin/bash
# The Resonance Guide as a trial, in this Pi's own browser. It does not start by itself. Stop it with stop.sh.
cd "$(dirname "$0")"; ./stop.sh
export XDG_RUNTIME_DIR=/run/user/$(id -u); W=$(ls "$XDG_RUNTIME_DIR" | grep -m1 -E '^wayland-[0-9]+$'); [ -n "$W" ] && { export WAYLAND_DISPLAY=$W; O=--ozone-platform=wayland; }
# With no screen connected, the browser runs without a window.
grep -qx connected /sys/class/drm/card*-HDMI*/status || O=--headless=new
nohup python3 server.py > server.log 2>&1 & echo $! > server.pid
sleep 1
# The microphone is allowed for this page only, in a browser profile of its own. The control port answers only on this Pi.
nohup chromium $O --autoplay-policy=no-user-gesture-required --user-data-dir="$PWD/profile" --use-fake-ui-for-media-stream --no-first-run --password-store=basic --remote-debugging-port=9222 --remote-debugging-address=127.0.0.1 --app=http://localhost:4173/ > browser.log 2>&1 & echo $! > browser.pid
