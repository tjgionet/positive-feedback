#!/bin/bash
# Trial: finds Bluetooth speakers, and plays through the one chosen.   speaker.sh [cable]   "cable" goes back to the Pi's own sound
export XDG_RUNTIME_DIR=/run/user/$(id -u) PATH=$PATH:/usr/sbin
# The number of an output: of the Bluetooth device $1, or with "cable" of the headphone socket.
output() { pw-dump 2>/dev/null | python3 -I -c '
import json, sys
for o in json.load(sys.stdin):
    p = (o.get("info") or {}).get("props") or {}
    if p.get("media.class") != "Audio/Sink": continue
    if (p.get("api.bluez5.address") == sys.argv[1]) if sys.argv[1] != "cable" else p.get("node.name", "").startswith("alsa_output.platform") and "hdmi" not in p.get("node.name", ""): print(o["id"]); break' "$1"; }
use() { wpctl set-default "$1" && wpctl set-volume "$1" 0.2; }
audio() { bluetoothctl info "$1" | grep -qiE 'Icon: audio|0000110b'; }
if [ "${1:-}" = cable ]; then
  for a in $(bluetoothctl devices Connected | cut -d' ' -f2); do audio "$a" && bluetoothctl disconnect "$a" >/dev/null; done; sleep 2
  o=$(output cable); [ -n "$o" ] && use "$o" && echo "The guide plays through the headphone socket again, at volume 20."; exit
fi
C=~/.config/wireplumber/wireplumber.conf.d; cmp -s ~/resonance-phone/50-resonance.conf $C/50-resonance.conf || { mkdir -p $C; cp ~/resonance-phone/50-resonance.conf $C/; systemctl --user restart wireplumber; sleep 4; }
rfkill unblock bluetooth; sleep 1; bluetoothctl power on >/dev/null || { echo "Bluetooth did not start on the Pi."; exit 1; }
echo "Put the speaker in pairing mode now. Looking for 30 seconds..."
bluetoothctl --timeout 32 scan on >/dev/null 2>&1 & sleep 30
list=(); while read -r _ a n; do audio "$a" && { list+=("$a"); echo "  ${#list[@]}  $n"; }; done < <(bluetoothctl devices); wait
[ ${#list[@]} -gt 0 ] || { echo "No speaker found. Put it in pairing mode, close to the Pi, and run this again."; exit 1; }
read -rp "Which number is your speaker? (Enter for none) " k; [[ $k =~ ^[0-9]+$ ]] && a=${list[k-1]:-} && [ "$k" -gt 0 ] && [ -n "$a" ] || { echo "Nothing was changed."; exit 0; }
echo "Connecting..."
if ! bluetoothctl info "$a" | grep -q 'Paired: yes'; then bluetoothctl --timeout 15 scan on >/dev/null 2>&1 & sleep 4; timeout 30 bluetoothctl --agent NoInputNoOutput pair "$a" | tail -1; fi
bluetoothctl info "$a" | grep -q 'Paired: yes' || { echo "It did not pair. Put it in pairing mode and run this again."; exit 1; }
bluetoothctl trust "$a" >/dev/null; timeout 20 bluetoothctl connect "$a" | tail -1
for _ in $(seq 15); do o=$(output "$a"); [ -n "$o" ] && break; sleep 1; done
[ -n "${o:-}" ] || { echo "It is paired, but gives the Pi no sound output. Run this again, or tell Claude what is above."; exit 1; }
use "$o"; echo "Connected. The guide plays through this speaker, at volume 20. To go back: resonance-pi speaker cable"
