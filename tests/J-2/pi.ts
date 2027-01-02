// A made-up Raspberry Pi for the tests: the real programs that `node pi/build.ts <folder>` puts together, the guide's real page and the
// phone's, in real browsers. Only what this computer does not have is made up: Bluetooth, the sound outputs, the Wi-Fi and the microphone.
import { expect, test as base, type Browser, type BrowserContextOptions, type Page } from "@playwright/test";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";

export const HALL = "AA:AA:AA:AA:AA:AA", NEW = "BB:BB:BB:BB:BB:BB", WATCH = "CC:CC:CC:CC:CC:CC";
export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
interface Out { mute: boolean; vol: number }
interface World { log: string[][]; out: Record<string, Out>; default: string; wifi: string[]; devices: Record<string, { name: string; audio: boolean; paired?: boolean; up?: boolean; off?: boolean; own?: number }> }

// Stands in for each of the Pi's own programs, by the name it is called by, and keeps what they did in world.json.
const FAKE = (world: string) => `#!/usr/bin/env python3
import fcntl, json, os, sys, time
W=${JSON.stringify(world)}; what=os.path.basename(sys.argv[0]); a=sys.argv[1:]
if "scan" in a: time.sleep(int(a[a.index("--timeout")+1]) if "--timeout" in a else 5); sys.exit()
l=open(W+".lock","w"); fcntl.flock(l,2); w=json.load(open(W)); d=w["devices"]; code=0; w["log"].append([what]+a)
ids={"10":"cable",**{str(20+i):x for i,x in enumerate(d)}}; num={v:k for k,v in ids.items()}
if what=="id" and a==["-u"]: print(0)
elif what=="nmcli":
    if "--active" in a: print("\\n".join("802-11-wireless:"+x for x in w["wifi"]))
    elif a[:2]==["connection","up"]: w["wifi"]=[a[2]]
elif what=="busctl": x=a[2].split("dev_")[1].replace("_",":"); print("b","true" if d.get(x,{}).get("up") else "false")
elif what=="pw-dump": print(json.dumps([{"id":int(num[x]),"info":{"props":{"media.class":"Audio/Sink","node.name":"alsa_output" if x=="cable" else "bluez_output",**({} if x=="cable" else {"api.bluez5.address":x})}}} for x in w["out"]]))
elif what=="wpctl":
    x=ids.get(a[1]); o=w["out"].get(x)
    if o is None: code=1
    elif a[0]=="get-volume": print("Volume: %.2f"%o["vol"])
    elif a[0]=="set-volume": o["vol"]=float(a[2])
    elif a[0]=="set-mute": o["mute"]=a[2]=="1"
    elif a[0]=="set-default": w["default"]=x
elif what=="bluetoothctl":
    if "devices" in a:
        for x,v in d.items(): print("Device",x,v["name"])
    elif "info" in a: v=d[a[-1]]; print("Icon: audio-card" if v["audio"] else "Icon: watch"); print("Paired:","yes" if v.get("paired") else "no")
    elif "pair" in a: d[a[-1]]["paired"]=True
    elif "connect" in a:
        v=d[a[-1]]
        if v.get("paired") and not v.get("off"): v["up"]=True; w["out"][a[-1]]={"mute":False,"vol":v.get("own",0.5)}
        else: code=1
    elif "disconnect" in a: d[a[-1]]["up"]=False; w["out"].pop(a[-1],None)
json.dump(w,open(W+".n","w")); os.replace(W+".n",W); sys.exit(code)
`;
const TOOLS = ["busctl", "pw-dump", "wpctl", "bluetoothctl", "rfkill", "nmcli", "id", "systemctl"];

/** Ten seconds of a chant at 220 Hz, with overtones, as a sound file the browser hears over and over. */
function chant(): Buffer {
  const rate = 48_000, n = rate * 10, b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(6000 * [1, 0.7, 0.5, 0.3].reduce((s, a, k) => s + a * Math.sin(2 * Math.PI * 220 * (k + 1) * i / rate + k), 0)), 44 + i * 2);
  return b;
}

export class Pi {
  readonly dir = mkdtempSync(join(tmpdir(), "pi-"));
  readonly bin = join(this.dir, "stand-ins");
  readonly sound = join(this.dir, "sound");
  readonly errors: string[] = [];
  env: Record<string, string>;
  browser!: Browser;
  private server: ChildProcess | undefined;
  private readonly port: number;
  private readonly size: BrowserContextOptions;
  constructor(port: number, size: BrowserContextOptions) {
    this.port = port; this.size = size;
    execFileSync("node", ["pi/build.ts", this.dir], { stdio: ["ignore", "ignore", "inherit"] });
    mkdirSync(this.bin); this.microphone(true); writeFileSync(join(this.dir, "chant.wav"), chant());
    const w: World = { log: [], out: { cable: { mute: false, vol: 0.2 } }, default: "cable", wifi: [], devices: { [HALL]: { name: "Hall", audio: true }, [NEW]: { name: "Chapel", audio: true }, [WATCH]: { name: "A watch", audio: false } } };
    writeFileSync(join(this.dir, "world.json"), JSON.stringify(w));
    for (const t of TOOLS) { writeFileSync(join(this.bin, t), FAKE(join(this.dir, "world.json"))); chmodSync(join(this.bin, t), 0o755); }
    this.env = { ...process.env as Record<string, string>, HOME: this.dir, PATH: `${this.bin}:${process.env["PATH"]}`, SOUND_DIR: this.sound, LOCAL_PORT: String(port), PHONE_PORT: String(port + 1000), LOOK_S: "5", AGAIN_S: "2" };
  }
  get guideUrl() { return `http://127.0.0.1:${this.port}`; }
  phoneUrl(host = "127.0.0.1") { return `http://${host}:${this.port + 1000}`; }
  get pin() { return readFileSync(join(this.dir, "pin"), "utf8").trim(); }
  /** What the made-up Pi has and did. */
  world(): World { return JSON.parse(readFileSync(join(this.dir, "world.json"), "utf8")) as World; }
  /** Changes it as its programs do, one at a time. */
  change(f: string) { execFileSync("/usr/bin/env", ["python3", "-c", `import fcntl,json,os\nW=${JSON.stringify(join(this.dir, "world.json"))}\nl=open(W+".lock","w"); fcntl.flock(l,2); w=json.load(open(W)); d=w["devices"]\n${f}\njson.dump(w,open(W+".n","w")); os.replace(W+".n",W)`]); }
  /** The speaker is switched off: its sound goes to what is left. Louder when it returns, as the owner's was. */
  speakerOff(a = HALL) { this.change(`d["${a}"].update(up=False,off=True,own=0.9); w["out"].pop("${a}",None); w["default"]="cable"`); }
  speakerOn(a = HALL) { this.change(`d["${a}"]["off"]=False`); }
  /** One that was chosen on an earlier day. */
  async remembers(a = HALL, volume = 0.35) { this.change(`d["${a}"]["paired"]=True`); writeFileSync(join(this.dir, "speaker.json"), JSON.stringify({ address: a, name: "Hall", volume })); }
  microphone(there: boolean) { const m = join(this.sound, "card2", "pcm0c"); if (there) mkdirSync(m, { recursive: true }); else rmSync(m, { recursive: true, force: true }); }

  async answers() { await expect.poll(async () => { try { return (await fetch(this.phoneUrl())).status; } catch { return 0; } }, { message: "the phone's page is served", timeout: 15_000 }).toBe(200); }
  async start() { this.server = spawn("python3", [join(this.dir, "server.py")], { env: this.env, stdio: ["ignore", "inherit", "inherit"] }); await this.answers(); }
  get pid() { return this.server!.pid!; }
  async stop() { const s = this.server; this.server = undefined; if (s && s.exitCode === null) { const gone = new Promise((r) => s.once("exit", r)); s.kill(); await gone; } }
  async browse() { this.browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${join(this.dir, "chant.wav")}`, "--autoplay-policy=no-user-gesture-required"] }); }
  async page(o: BrowserContextOptions = {}) { const p = await (await this.browser.newContext(o)).newPage(); p.on("pageerror", (e) => this.errors.push(e.message)); return p; }
  /** The guide's own page, as the Pi's browser has it. The waits are short, so that the tone is soon there. */
  async guide(saved: Record<string, number> = {}) {
    const p = await this.page();
    await p.addInitScript((s) => {
      if (localStorage.getItem("resonance-guide") === null) localStorage.setItem("resonance-guide", JSON.stringify(s));
      const m = navigator.mediaDevices, ask = m.getUserMedia.bind(m); m.getUserMedia = async (c) => { const heard = await ask(c); (window as unknown as { heard: MediaStream }).heard = heard; return heard; };
    }, { thresholdDb: -50, commitS: 1, holdS: 3, returnS: 1, glideCentsPerS: 50, fadeS: 3, quietS: 6, ...saved });
    await p.goto(this.guideUrl); return p;
  }
  /** A phone that has given the PIN. */
  async phone(host?: string) {
    const p = await this.page(this.size); await p.goto(this.phoneUrl(host));
    await p.getByLabel("PIN").fill(this.pin); await p.getByRole("button", { name: "Open" }).click(); await p.locator('#settings [data-name="quietS"]').waitFor(); return p;
  }
  async end() { await this.browser?.close(); await this.stop(); rmSync(this.dir, { recursive: true, force: true }); }
}
export const lock = (p: Page) => p.getByRole("button", { name: "Lock", exact: true }), unlock = (p: Page) => p.getByRole("button", { name: "Unlock", exact: true });
/** How loud the guide plays, 0 to 100. */
export const level = async (guide: Page) => parseInt(await guide.locator("#output").textContent() ?? "0", 10);
export const plays = (guide: Page) => expect.poll(() => level(guide), { message: "the tone is full", timeout: 20_000 }).toBe(100);
export const slide = (p: Page, name: string, value: number) => p.locator(`#settings [data-name="${name}"] input`).evaluate((c: HTMLInputElement, v) => { c.value = String(v); for (const e of ["input", "change"]) c.dispatchEvent(new Event(e, { bubbles: true })); }, value);
export const shows = (p: Page, name: string) => p.locator(`#settings [data-name="${name}"] input`).inputValue();
export const has = (guide: Page, name: string) => guide.locator(`[data-setting="${name}"]`).inputValue();
export { existsSync, expect, join };

export const test = base.extend<{ pi: Pi }>({
  pi: async ({}, use, info) => {
    const pi = new Pi(Number(process.env["PI_PORT"] ?? 4300) + info.parallelIndex, { viewport: info.project.use.viewport ?? null, hasTouch: true });
    try { await pi.browse(); await use(pi); expect(pi.errors).toEqual([]); } finally { await pi.end(); }
  },
});
