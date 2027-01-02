#!/usr/bin/env python3
"""The phone page of the Resonance Guide trial. Only Python's own library.
Port 4173 answers only this Pi: the guide's page, and the messages between it and here.
Port 8080 answers the local network: the phone's page, behind a PIN."""
import hmac, json, os, re, secrets, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from speakers import Speakers

HERE = Path(__file__).resolve().parent
LOCAL, PHONE = int(os.environ.get("LOCAL_PORT", 4173)), int(os.environ.get("PHONE_PORT", 8080))
SOUND = Path(os.environ.get("SOUND_DIR", "/proc/asound"))  # the sound devices plugged in, as Linux lists them
QUIET = os.environ.get("QUIET") == "1"  # a test without sound

def pin() -> str:
    f = HERE / "pin"
    if not f.exists():
        fd = os.open(f, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w") as out: out.write(f"{secrets.randbelow(10**6):06d}")
    return f.read_text().strip()
PIN = pin()

room = threading.Condition()
asks: list[tuple[int, dict, float]] = []  # the last things asked, oldest first, and when
FRESH = 5                               # seconds: what the guide did not fetch by then is not done late, for the phone says it was not done
count, told, told_at = 0, None, 0.0
RUN = secrets.token_hex(8)              # counts begin again when this program does, so a count is only good with this
sessions: dict[str, float] = {}
wrong: list[tuple[float, str]] = []    # wrong PINs: when, and from where

def add(ask: dict) -> int:
    global count
    with room: count += 1; asks.append((count, ask, time.monotonic())); del asks[:-200]; room.notify_all(); return count
def locked() -> bool:
    with room: return bool(told and told.get("locked")) and time.monotonic() - told_at < 4
speakers = None if QUIET else Speakers(HERE / "speaker.json", locked, lambda: add({"lock": False}))

def valid(ask) -> bool:
    if not isinstance(ask, dict): return False
    if set(ask) == {"lock"}: return isinstance(ask["lock"], bool)
    return set(ask) == {"name", "value"} and isinstance(ask["name"], str) and re.fullmatch(r"[A-Za-z]{1,30}", ask["name"]) is not None and type(ask["value"]) in (int, float) and abs(ask["value"]) < 1e6

class Base(BaseHTTPRequestHandler):
    protocol_version, timeout, server_version, sys_version = "HTTP/1.1", 40, "guide", ""
    def log_message(self, *a): pass
    def send(self, code, body=b"", kind="application/json", more=()):
        if isinstance(body, (dict, list)): body = json.dumps(body).encode()
        self.send_response(code)
        for k, v in (("Content-Type", kind + "; charset=utf-8"), ("Content-Length", str(len(body))), ("Cache-Control", "no-store"), ("X-Content-Type-Options", "nosniff"), ("X-Frame-Options", "DENY"), *more): self.send_header(k, v)
        self.end_headers(); self.wfile.write(body)
    def body(self):
        """The JSON sent, or None. A page of another site cannot send this kind without being refused by the browser."""
        n = self.headers.get("Content-Length", "")
        if not n.isdigit() or int(n) > 8192: self.close_connection = True; return None
        raw = self.rfile.read(int(n))
        if self.headers.get("Content-Type", "").split(";")[0].strip() != "application/json": return None
        try: return json.loads(raw)
        except ValueError: return None

class Guide(Base):
    """For the guide's page, on this Pi only."""
    FILES = {"/": ("site/index.html", "text/html"), "/main.js": ("site/main.js", "text/javascript"), "/engine.js": ("site/engine.js", "text/javascript"), "/remote.js": ("remote.js", "text/javascript")}
    def do_GET(self):
        path, _, query = self.path.partition("?")
        if path in self.FILES: f, kind = self.FILES[path]; return self.send(200, (HERE / f).read_bytes(), kind)
        if path == "/agent/now":
            with room: return self.send(200, {"id": count, "run": RUN})
        if path == "/agent/next":
            m = re.fullmatch(r"after=(\d{1,12})&run=([0-9a-f]{16})", query)
            if not m: return self.send(400)
            after = int(m[1]) if m[2] == RUN else 0
            with room:
                first = lambda: next((a for a in asks if a[0] > after and time.monotonic() - a[2] < FRESH), None)
                one = room.wait_for(first, timeout=20)
            return self.send(204) if not one else self.send(200, {"id": one[0], "run": RUN, "ask": one[1]})
        self.send(404)
    def do_POST(self):
        global told, told_at
        b = self.body()
        if self.path != "/agent/state" or not isinstance(b, dict): return self.send(400)
        with room: told, told_at = b, time.monotonic()
        self.send(200, {"speaker": speakers is None or speakers.ready, "microphone": any(SOUND.glob("card*/pcm*c"))})

class Phone(Base):
    """For phones on the local network."""
    CSP = ("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
    FILES = {"/": ("phone.html", "text/html"), "/phone.js": ("phone.js", "text/javascript"), "/phone.css": ("phone.css", "text/css")}
    def known(self):
        m = re.search(r"(?:^|;\s*)guide=([A-Za-z0-9_-]{20,60})(?:;|$)", self.headers.get("Cookie", ""))
        with room: return m is not None and sessions.get(m[1], 0) > time.time()
    def do_GET(self):
        if self.path in self.FILES: f, kind = self.FILES[self.path]; return self.send(200, (HERE / f).read_bytes(), kind, [self.CSP])
        if self.path != "/state": return self.send(404)
        if not self.known(): return self.send(401, {})
        with room: fresh = told is not None and time.monotonic() - told_at < 4; s = told if fresh else None
        self.send(200, {"guide": s, "speaker": speakers and speakers.says()})
    def do_POST(self):
        b = self.body()
        if self.path == "/pin":
            now, who = time.time(), self.client_address[0]
            with room:
                wrong[:] = [w for w in wrong if now - w[0] < 600]
                if sum(w[1] == who for w in wrong) >= 5 or len(wrong) >= 30: return self.send(429, {})
                if not isinstance(b, dict) or not isinstance(b.get("pin"), str) or not hmac.compare_digest(b["pin"].encode(), PIN.encode()):
                    wrong.append((now, who)); return self.send(403, {})
                for k in [k for k, v in sessions.items() if v < now]: del sessions[k]
                key = secrets.token_urlsafe(32); sessions[key] = now + 12 * 3600
            return self.send(200, {}, more=[("Set-Cookie", f"guide={key}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200")])
        if self.path not in ("/ask", "/speaker"): return self.send(404)
        if not self.known(): return self.send(401, {})
        if self.path == "/speaker":
            if speakers is None or not isinstance(b, dict): return self.send(400, {})
            done = speakers.look() if b == {"look": True} else speakers.use(b["use"]) if set(b) == {"use"} and isinstance(b["use"], str) else False
            return self.send(200 if done else 409, {})
        if not valid(b): return self.send(400, {})
        if b.get("lock") is True and speakers: speakers.unmute()
        self.send(200, {"id": add(b)})

class Server(ThreadingHTTPServer): daemon_threads = True
if __name__ == "__main__":
    if speakers: speakers.start()
    phone = Server(("0.0.0.0", PHONE), Phone); threading.Thread(target=phone.serve_forever, daemon=True).start()
    Server(("127.0.0.1", LOCAL), Guide).serve_forever()
