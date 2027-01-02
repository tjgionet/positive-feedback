"""The speaker the guide plays through: chosen on the phone, remembered, and brought back when it drops out.
While a Bluetooth speaker is chosen, every other output is muted: when it is gone there is silence, not sound from somewhere else."""
import json, os, re, subprocess, threading, time
from pathlib import Path

LOST = float(os.environ.get("LOST_S", 300))    # locked this long without the speaker: unlock
AGAIN = float(os.environ.get("AGAIN_S", 15))   # seconds between tries to get it back
LOOK = float(os.environ.get("LOOK_S", 30))
ADDRESS = re.compile(r"[0-9A-F]{2}(:[0-9A-F]{2}){5}")

def run(*args, wait=10) -> str | None:
    """What a program says, or None when it fails."""
    try: r = subprocess.run(args, capture_output=True, text=True, timeout=wait, stdin=subprocess.DEVNULL)
    except (OSError, subprocess.TimeoutExpired): return None
    return r.stdout if r.returncode == 0 else None

def outputs() -> list[dict]:
    try: all_ = json.loads(run("pw-dump") or "[]")
    except ValueError: return []
    props = [(o.get("id"), (o.get("info") or {}).get("props") or {}) for o in all_]
    return [{"id": str(i), "name": p.get("node.name", ""), "address": p.get("api.bluez5.address")} for i, p in props if p.get("media.class") == "Audio/Sink"]

def connected(address: str) -> bool:
    return (run("busctl", "get-property", "org.bluez", "/org/bluez/hci0/dev_" + address.replace(":", "_"), "org.bluez.Device1", "Connected") or "").strip() == "b true"

def volume(node: str) -> float | None:
    m = re.search(r"Volume: ([0-9.]+)", run("wpctl", "get-volume", node) or "")
    return float(m[1]) if m else None

class Speakers:
    def __init__(self, file: Path, locked, unlock):
        self.file, self.locked, self.unlock = file, locked, unlock
        self.lock = threading.Lock()           # one thing at a time is done to the speaker
        self.ready, self.node, self.note, self.busy, self.looking, self.found = False, None, "", "", False, []
        self.next_try, self.alone = 0.0, None
        try: self.chosen = json.loads(file.read_text())
        except (OSError, ValueError): self.chosen = None  # the headphone socket
        if self.chosen is not None and not ADDRESS.fullmatch(str(self.chosen.get("address"))): self.chosen = None

    def start(self): threading.Thread(target=self.forever, daemon=True).start()
    def says(self) -> dict:
        c = self.chosen
        return {"name": c["name"] if c else "Headphone socket", "bluetooth": c is not None, "ready": self.ready, "busy": self.busy, "looking": self.looking, "note": self.note,
                "found": [{**f, "chosen": c is not None and f["address"] == c["address"]} for f in self.found]}
    def save(self):
        t = self.file.with_suffix(".new"); t.write_text(json.dumps(self.chosen)); os.replace(t, self.file)

    def forever(self):
        run("rfkill", "unblock", "bluetooth"); time.sleep(0.5); run("bluetoothctl", "power", "on")
        turn = 0
        while True:
            turn += 1
            if self.lock.acquire(blocking=False):
                try: self.step(turn)
                except Exception as e: print("speaker:", repr(e), flush=True)
                finally: self.lock.release()
            self.five_minutes(); time.sleep(1)

    def step(self, turn: int):
        c = self.chosen
        if c is None:
            if not self.ready: self.cable()
            return
        if self.ready:
            if not connected(c["address"]): self.gone(); return
            if turn % 4 == 0:
                v = volume(self.node)
                if v is None: self.gone()
                elif abs(v - c["volume"]) > 0.004: c["volume"] = v; self.save()
            return
        if connected(c["address"]): self.back()
        elif time.monotonic() >= self.next_try:
            run("bluetoothctl", "connect", c["address"], wait=12); self.next_try = time.monotonic() + AGAIN

    def gone(self): self.ready, self.node, self.next_try = False, None, 0.0
    def back(self) -> bool:
        """Ready only once its output is there, is the one in use, and has the volume it had. A speaker may come back with another."""
        c, all_ = self.chosen, outputs(); node = next((o["id"] for o in all_ if o["address"] == c["address"]), None)
        if node is None: return False
        for o in all_:
            if o["address"] is None: run("wpctl", "set-mute", o["id"], "1")
        # Set twice: a volume that seems right already is not sent to the speaker.
        for what in (["set-mute", node, "1"], ["set-default", node], ["set-volume", node, f"{max(0.0, c['volume'] - 0.05):.3f}"], ["set-volume", node, f"{c['volume']:.3f}"], ["set-mute", node, "0"]):
            if run("wpctl", *what) is None: return False
        self.node, self.ready = node, True
        return True
    def cable(self):
        o = next((o for o in outputs() if o["address"] is None and "hdmi" not in o["name"]), None)
        if o and all(run("wpctl", *w) is not None for w in (["set-default", o["id"]], ["set-mute", o["id"], "0"])): self.node, self.ready = o["id"], True
    def unmute(self):
        """resonance-pi may have muted it."""
        if self.ready and self.node: run("wpctl", "set-mute", self.node, "0", wait=5)

    def five_minutes(self):
        if self.ready or not self.locked(): self.alone = None
        elif self.alone is None: self.alone = time.monotonic()
        elif time.monotonic() - self.alone >= LOST: self.alone = None; self.unlock(); self.note = "The guide unlocked itself: the speaker was gone too long."

    def may_change(self) -> bool: return not (self.locked() and self.ready)  # never cuts a tone that is playing
    def look(self) -> bool:
        if self.looking or self.busy or not self.may_change(): return False
        self.looking, self.note = True, ""; threading.Thread(target=self._look, daemon=True).start(); return True
    def _look(self):
        scan = None
        try:
            scan = subprocess.Popen(["bluetoothctl", "--timeout", str(int(LOOK)), "scan", "on"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, stdin=subprocess.DEVNULL)
            end, audio = time.monotonic() + LOOK, {}
            while time.monotonic() < end and not self.busy:
                found = []
                for line in (run("bluetoothctl", "devices") or "").splitlines():
                    m = re.match(r"Device (\S{17}) (.+)", line)
                    if not m or not ADDRESS.fullmatch(m[1]): continue
                    if not audio.get(m[1]): audio[m[1]] = self.speaker(m[1])
                    if audio[m[1]]: found.append({"address": m[1], "name": "".join(ch for ch in m[2] if ch.isprintable())[:60], "known": audio[m[1]] == "known"})
                self.found = sorted(found, key=lambda f: (not f["known"], f["name"])); time.sleep(min(2, LOOK / 5))
            if not self.found and not self.busy: self.note = "No speaker found. Put it in pairing mode, close to the Pi, and look again."
        finally:
            if scan: scan.terminate(); scan.wait()
            self.looking = False
    @staticmethod
    def speaker(address: str) -> str | None:
        i = run("bluetoothctl", "info", address) or ""
        return ("known" if "Paired: yes" in i else "new") if re.search(r"Icon: audio|0000110b", i, re.I) else None

    def use(self, address: str) -> bool:
        one = None if address == "cable" else next((f for f in self.found if f["address"] == address), False)
        if one is False or self.busy or not self.may_change(): return False
        self.busy, self.note = one["name"] if one else "Headphone socket", ""
        threading.Thread(target=self._use, args=(one,), daemon=True).start(); return True
    def _use(self, one: dict | None):
        with self.lock:
            was = self.chosen
            try:
                self.gone(); time.sleep(0.6)  # the guide hears of it first, and is silent
                if was and (one is None or was["address"] != one["address"]): run("bluetoothctl", "disconnect", was["address"])
                if one is None: self.chosen = None; self.save(); self.cable(); return
                why = self.join(one["address"])
                if why is None:
                    self.chosen = {**one, "volume": was["volume"] if was and was["address"] == one["address"] else 0.2}; self.chosen.pop("known", None)
                    for _ in range(15):
                        if self.back(): self.save(); return
                        time.sleep(1)
                    why = "It connected, but takes no sound."
                self.chosen, self.note = was, f"{one['name']}: {why}"
            except Exception as e: self.chosen, self.note = was, "That did not work. Try again."; print("speaker:", repr(e), flush=True)
            finally: self.busy = ""
    def join(self, a: str) -> str | None:
        """None when it is connected, else why not."""
        if self.speaker(a) != "known":
            scan = subprocess.Popen(["bluetoothctl", "--timeout", "30", "scan", "on"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, stdin=subprocess.DEVNULL)
            try: time.sleep(min(4, LOOK / 5)); run("bluetoothctl", "--agent", "NoInputNoOutput", "pair", a, wait=30)
            finally: scan.terminate(); scan.wait()
            if self.speaker(a) != "known": return "It did not pair. Put it in pairing mode and try again."
        run("bluetoothctl", "trust", a)
        for _ in range(3):
            if connected(a): return None
            run("bluetoothctl", "connect", a, wait=15)
        return None if connected(a) else "It did not connect. Is it on, and close to the Pi?"
