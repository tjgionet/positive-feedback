// node pi/speaker-check.ts [screenshot]: choosing a speaker on the phone, and what happens when it goes. The Bluetooth tools are stand-ins; the guide's page is real and hears a made-up chant.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, devices } from "@playwright/test";
const dir = mkdtempSync(join(tmpdir(), "speaker-")), bin = join(dir, "bin"), world = join(dir, "world.json"), port = 4279; mkdirSync(bin);
execFileSync("node", [join(import.meta.dirname, "build.ts"), dir]);
const A = "AA:AA:AA:AA:AA:AA", B = "BB:BB:BB:BB:BB:BB", T = "CC:CC:CC:CC:CC:CC";
writeFileSync(world, JSON.stringify({ log: [], out: { cable: { mute: false, vol: 0.2 } }, default: "cable", devices: { [A]: { name: "Hall", audio: true, pairs: true }, [B]: { name: "Stubborn", audio: true, pairs: false }, [T]: { name: "A watch", audio: false } } }));
writeFileSync(join(bin, "fake"), `#!/usr/bin/env python3
import fcntl, json, os, sys, time
W=${JSON.stringify(world)}; what=os.path.basename(sys.argv[0]); a=sys.argv[1:]
if "scan" in a: time.sleep(int(a[a.index("--timeout")+1])); sys.exit()
l=open(W+".lock","w"); fcntl.flock(l,2); w=json.load(open(W)); d=w["devices"]; code=0; w["log"].append([what]+a)
def up(x): d[x]["up"]=True; w["out"][x]={"mute":False,"vol":d[x].get("own",0.5)}
def down(x): d[x]["up"]=False; w["out"].pop(x,None)
ids={"10":"cable",**{str(20+i):x for i,x in enumerate(d)}}; num={v:k for k,v in ids.items()}
if what=="busctl": x=a[2].split("dev_")[1].replace("_",":"); print("b","true" if d.get(x,{}).get("up") else "false")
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
    elif "pair" in a: d[a[-1]]["paired"]=d[a[-1]]["pairs"]
    elif "connect" in a:
        v=d[a[-1]]
        if v.get("paired") and not v.get("off"): up(a[-1])
        else: code=1
    elif "disconnect" in a: down(a[-1])
json.dump(w,open(W+".n","w")); os.replace(W+".n",W); sys.exit(code)
`);
chmodSync(join(bin, "fake"), 0o755); for (const t of ["busctl", "pw-dump", "wpctl", "bluetoothctl", "rfkill"]) { writeFileSync(join(bin, t), readFileSync(join(bin, "fake"))); chmodSync(join(bin, t), 0o755); }
/** Changes the made-up world, as the programs do: one at a time. */
const change = (py: string) => execFileSync("python3", ["-c", `import fcntl,json,os\nW=${JSON.stringify(world)}\nl=open(W+".lock","w"); fcntl.flock(l,2); w=json.load(open(W)); d=w["devices"]\n${py}\njson.dump(w,open(W+".n","w")); os.replace(W+".n",W)`]);
const look = () => JSON.parse(readFileSync(world, "utf8"));
const drop = (off: boolean) => change(`d["${A}"].update(up=False,off=${off ? "True" : "False"},own=0.9); w["out"].pop("${A}",None); w["default"]="cable"`);
// A chant at 220 Hz, with overtones.
const rate = 48_000, n = rate * 10, wav = Buffer.alloc(44 + n * 2); wav.write("RIFF", 0); wav.writeUInt32LE(36 + n * 2, 4); wav.write("WAVEfmt ", 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write("data", 36); wav.writeUInt32LE(n * 2, 40);
for (let i = 0; i < n; i++) wav.writeInt16LE(Math.round(6000 * [1, 0.7, 0.5, 0.3].reduce((s, a, k) => s + a * Math.sin(2 * Math.PI * 220 * (k + 1) * i / rate + k), 0)), 44 + i * 2);
writeFileSync(join(dir, "chant.wav"), wav);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms)), until = async (what: string, f: () => boolean | Promise<boolean>, ms = 15_000) => { const t = Date.now(); while (!(await f())) { if (Date.now() - t > ms) throw new Error(`not so: ${what}`); await wait(50); } console.log(`ok  ${what}`); };
const env = { ...process.env, PATH: `${bin}:${process.env["PATH"]}`, LOCAL_PORT: String(port), PHONE_PORT: String(port + 4000), LOOK_S: "5", AGAIN_S: "2", LOST_S: "6" }, start = () => spawn("python3", [join(dir, "server.py")], { env, stdio: ["ignore", "inherit", "inherit"] });
let server = start(); const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${join(dir, "chant.wav")}`] });
try {
  await wait(1000); const guide = await (await browser.newContext()).newPage(); await guide.addInitScript(() => localStorage.setItem("resonance-guide", JSON.stringify({ commitS: 1, holdS: 3, fadeS: 3 }))); await guide.goto(`http://127.0.0.1:${port}`);
  const p = await (await browser.newContext(devices["Pixel 7"])).newPage(), errors: string[] = []; for (const x of [guide, p]) x.on("pageerror", (e) => errors.push(e.message));
  assert.equal((await fetch(`http://127.0.0.1:${port + 4000}/speaker`, { method: "POST", headers: { "content-type": "application/json" }, body: '{"look":true}' })).status, 401); console.log("ok  without the PIN no speaker is looked for");
  await p.goto(`http://127.0.0.1:${port + 4000}`); await p.getByLabel("PIN").fill(readFileSync(join(dir, "pin"), "utf8")); await p.getByRole("button", { name: "Open" }).click();
  const through = () => p.locator("#through").textContent(), level = async () => parseInt(await guide.locator("#output").textContent() ?? "0"), lock = (name: string) => p.getByRole("button", { name, exact: true });
  await until("with nothing chosen it plays through the headphone socket", async () => (await through()) === "Headphone socket: connected");
  await p.getByRole("button", { name: "Find a speaker" }).click(); await p.getByRole("button", { name: /^Hall/ }).waitFor(); assert.equal(await p.getByRole("button", { name: /watch/ }).count(), 0); console.log("ok  speakers are listed, and other devices are not");
  await p.getByRole("button", { name: /^Stubborn/ }).click(); await until("one that does not pair says so, and the one before stays", async () => /did not pair/.test(await p.locator("#note").textContent() ?? "") && (await through()) === "Headphone socket: connected" && look().default === "cable");
  await p.getByRole("button", { name: /^Hall/ }).click(); await until("a new one is paired, connected and used", async () => (await through()) === "Hall: connected" && look().default === A);
  assert.equal(look().out.cable.mute, true); assert.equal(look().out[A].vol, 0.2); assert.equal(look().out[A].mute, false); console.log("ok  it starts at volume 20, and the headphone socket is muted");
  await p.screenshot({ path: process.argv[2] ?? join(dir, "p.png"), fullPage: true });
  change(`w["out"]["${A}"]["vol"]=0.35`); await until("a volume set elsewhere is remembered", () => JSON.parse(readFileSync(join(dir, "speaker.json"), "utf8")).volume === 0.35);
  await lock("Lock").click(); await until("the tone plays", async () => await level() === 100); assert.equal(await p.locator("#look").isDisabled(), true); console.log("ok  while it plays the speaker cannot be changed");
  drop(true); await until("the speaker goes: the guide is silent, and the phone says so", async () => await level() === 0 && /silent until it is back/.test(await p.locator("#silent").textContent() ?? "") && await p.locator("#silent").isVisible()); assert.equal(look().out.cable.mute, true);
  change(`w["log"]=[]; d["${A}"]["off"]=False`); const levels: number[] = []; await until("it is brought back, and the tone is full again", async () => { const l = await level(); levels.push(l); return l === 100; });
  assert.ok(levels.filter((l) => l > 5 && l < 95).length > 10, "it faded in"); assert.equal(look().out[A].vol, 0.35); console.log("ok  it faded in from silence, at the volume it had, though the speaker came back louder");
  const order = look().log.filter((l: string[]) => l[0] === "wpctl").map((l: string[]) => l.slice(1).join(" ")); assert.ok(order.findIndex((l: string) => /set-mute 20 1/.test(l)) < order.findIndex((l: string) => /set-volume 20 0.350/.test(l)) && order.findIndex((l: string) => /set-volume 20 0.350/.test(l)) < order.findIndex((l: string) => /set-mute 20 0/.test(l))); console.log("ok  it is muted until its volume is right");
  drop(true); await until("gone too long, the guide unlocks itself and says why", async () => await lock("Lock").isVisible() && /unlocked itself/.test(await p.locator("#note").textContent() ?? ""), 20_000);
  change(`d["${A}"]["off"]=False`); await until("the speaker is back, and the guide stays unlocked", async () => (await through()) === "Hall: connected" && await guide.locator("#phase").textContent() === "Unlocked");
  server.kill(); await wait(500); drop(false); server = start(); await wait(3000); assert.equal(look().default, A); assert.equal(look().out[A].vol, 0.35); console.log("ok  after a restart the speaker is found again, with its volume");
  assert.ok(existsSync(join(dir, "speaker.json"))); assert.deepEqual(errors, []);
  await p.reload(); await p.getByLabel("PIN").fill(readFileSync(join(dir, "pin"), "utf8")); await p.getByRole("button", { name: "Open" }).click(); await p.getByRole("button", { name: "Find a speaker" }).click(); await p.getByRole("button", { name: /^Headphone socket/ }).click();
  await until("and it goes back to the headphone socket", async () => (await through()) === "Headphone socket: connected" && look().default === "cable" && look().out.cable.mute === false && look().out[A] === undefined);
} finally { await browser.close(); server.kill(); rmSync(dir, { recursive: true, force: true }); }
