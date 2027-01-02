#!/bin/bash
# The Pi's network. It joins a Wi-Fi it knows; where there is none it makes its own, so that a phone can run the guide.
#   sudo ./network.sh setup   once: installs this, and lets the guide start with the Pi
#   ... boot                  when the Pi starts: waits for a known Wi-Fi, or makes its own
#   ... try                   the Pi's own network for 10 minutes, then back
#   ... back                  back to a known Wi-Fi, or its own if there is none
#   sudo ./network.sh remove  takes away what setup did
set -u
AP=resonance-ap ME=/usr/local/sbin/resonance-network
FILE=${NM_DIR:-/etc/NetworkManager/system-connections}/$AP.nmconnection
known() { nmcli -t -f TYPE,NAME connection show --active | grep '^802-11-wireless:' | grep -qv ":$AP\$"; }
known_or_own() { for _ in $(seq "${WAIT:-60}"); do known && return 0; sleep 1; done; nmcli connection up "$AP"; }
profile() { # $1: the password
cat <<END
[connection]
id=$AP
uuid=5c1d3c0e-6f0e-4b39-9d55-6b1a4f0f7a11
type=wifi
interface-name=wlan0
autoconnect=false

[wifi]
mode=ap
ssid=Resonance
band=bg
channel=6

[wifi-security]
key-mgmt=wpa-psk
proto=rsn;
pairwise=ccmp;
group=ccmp;
pmf=1
psk=$1

[ipv4]
method=shared
address1=10.42.0.1/24

[ipv6]
method=disabled
END
}
case "${1:-}" in
  profile) profile "$2"; exit;;
  setup|boot|try|back|remove) [ "$(id -u)" = 0 ] || { echo "This needs sudo."; exit 1; };;
  *) echo "Use: network.sh setup, try, back or remove"; exit 1;;
esac
case "$1" in
  setup)
    set -e
    WHO=${SUDO_USER:?Run this with sudo, as the user the guide runs as.}
    umask 077
    # A password there already is kept, so phones that know it still do.
    PASS=$(sed -n 's/^psk=//p' "$FILE" 2>/dev/null || true)
    [ -n "$PASS" ] || PASS=$(python3 -I -c 'import secrets; print("-".join("".join(secrets.choice("abcdefghjkmnpqrstuvwxyz23456789") for _ in range(4)) for _ in range(3)))')
    profile "$PASS" > "$FILE"; nmcli connection load "$FILE"
    nmcli -t -f NAME connection show | grep -qx "$AP" || { echo "The Pi did not take the network's settings."; exit 1; }
    install -m 755 "$0" "$ME"
    umask 022
    printf '[Unit]\nDescription=A known Wi-Fi, or the Resonance network\nAfter=NetworkManager.service\nWants=NetworkManager.service\n\n[Service]\nType=oneshot\nExecStart=%s boot\n\n[Install]\nWantedBy=multi-user.target\n' "$ME" > /etc/systemd/system/resonance-network.service
    systemctl daemon-reload; systemctl enable -q resonance-network.service
    loginctl enable-linger "$WHO"
    runuser -u "$WHO" -- env XDG_RUNTIME_DIR="/run/user/$(id -u "$WHO")" systemctl --user enable -q resonance-guide.service
    printf '\nDone. Where the Pi finds no Wi-Fi it knows, it makes its own about a minute after it starts:\n\n  Network:  Resonance\n  Password: %s\n  Then open http://10.42.0.1:8080\n\n' "$PASS";;
  boot) known_or_own;;
  try)
    systemctl stop resonance-try.timer resonance-back.timer 2>/dev/null
    systemd-run -q --collect --unit=resonance-back --on-active=10min "$ME" back && systemd-run -q --collect --unit=resonance-try --on-active=3 nmcli connection up "$AP" || exit 1
    echo "In a few seconds the Pi makes its own network, Resonance. In 10 minutes it comes back to this one.";;
  back) nmcli connection down "$AP"; sleep 3; nmcli device wifi rescan; known_or_own;;
  remove)
    systemctl disable -q resonance-network.service; rm -f /etc/systemd/system/resonance-network.service "$ME"; systemctl daemon-reload
    runuser -u "${SUDO_USER:?}" -- env XDG_RUNTIME_DIR="/run/user/$(id -u "$SUDO_USER")" systemctl --user disable -q resonance-guide.service; loginctl disable-linger "$SUDO_USER"
    nmcli connection delete "$AP"; echo "Removed.";;
esac
