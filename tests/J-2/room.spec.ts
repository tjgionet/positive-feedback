// The Pi's own network and its microphone: promises 7, 12 and 13 of outcomes/resonance-guide-v3.md.
import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { expect, join, lock, plays, test, unlock, wait } from "./pi.ts";

test("[J-2#7] Where the Pi finds no Wi-Fi it knows it makes its own, with a password, and the phone works on it", async ({ pi }) => {
  const boot = () => { pi.change(`w["log"]=[]`); execFileSync(join(pi.dir, "network.sh"), ["boot"], { env: { ...pi.env, WAIT: "2" }, timeout: 20_000 }); return pi.world(); };
  let w = boot(); expect(w.wifi).toEqual(["resonance-ap"]);
  pi.change(`w["wifi"]=["Home"]`); w = boot(); expect(w.wifi).toEqual(["Home"]); expect(w.log.some((l) => l.includes("up"))).toBe(false);
  const network = readFileSync(join(pi.dir, "network.sh"), "utf8"); expect(network).toMatch(/ExecStart=%s boot/); expect(network).toMatch(/enable .*resonance-network\.service/);
  const profile = execFileSync(join(pi.dir, "network.sh"), ["profile", "a-long-password"], { env: pi.env, encoding: "utf8" });
  for (const line of ["mode=ap", "ssid=Resonance", "key-mgmt=wpa-psk", "psk=a-long-password", "address1=10.42.0.1/24"]) expect(profile.split("\n")).toContain(line);
  expect(network).toMatch(/PASS=.*secrets\.choice/s);
  // The phone's page is served on every address the Pi has, its own network's included: here, one that is not the usual.
  await pi.start(); const guide = await pi.guide(), phone = await pi.phone("127.0.0.2"); await lock(phone).click(); await plays(guide); await unlock(phone).click(); await expect(guide.locator("#phase")).toHaveText("Unlocked", { timeout: 10_000 });
});

test("[J-2#12] A Bluetooth speaker only plays: the sound system never offers its microphone", async ({ pi }) => {
  writeFileSync(join(pi.bin, "chromium"), "#!/bin/bash\nexec sleep 30\n"); chmodSync(join(pi.bin, "chromium"), 0o755);
  try {
    execFileSync(join(pi.dir, "start.sh"), { env: pi.env, stdio: "ignore", timeout: 30_000 });
    // What the Pi's sound system reads, once the guide has started. A headset's role is what would bring the speaker's microphone.
    const rule = readFileSync(join(pi.dir, ".config/wireplumber/wireplumber.conf.d/50-resonance.conf"), "utf8").replace(/^\s*#.*$/gm, "");
    expect(/bluez5\.roles\s*=\s*\[([^\]]*)\]/.exec(rule)?.[1]!.trim().split(/[\s,]+/)).toEqual(["a2dp_source"]); expect(rule).toMatch(/bluetooth\.autoswitch-to-headset-profile\s*=\s*false/);
    expect(pi.world().log.some((l) => l[0] === "systemctl" && l.includes("restart") && l.includes("wireplumber")), "the sound system is started again with it").toBe(true);
  } finally { execFileSync(join(pi.dir, "stop.sh"), { env: pi.env, stdio: "ignore" }); }
});

test("[J-2#13] When the microphone is unplugged while the guide is locked, the guide unlocks itself and the phone says why", async ({ pi }) => {
  await pi.start(); const guide = await pi.guide(), phone = await pi.phone(), problem = phone.locator("#problem");
  await lock(phone).click(); await plays(guide); await expect(problem).toHaveText("");
  pi.microphone(false); await guide.evaluate(() => { const t = (window as unknown as { heard: MediaStream }).heard.getAudioTracks()[0]!; t.stop(); t.dispatchEvent(new Event("ended")); });
  await expect(guide.locator("#phase")).toHaveText("Unlocked", { timeout: 10_000 }); await expect(problem).toContainText(/microphone was unplugged/, { timeout: 5000 }); await expect(lock(phone)).toBeEnabled({ timeout: 5000 });
  await wait(3000); await expect(problem).toContainText(/microphone was unplugged/);
  // Plugged in again the message goes, and the guide waits for a press.
  pi.microphone(true); await expect(problem).toHaveText("", { timeout: 10_000 }); await expect(guide.locator("#phase")).toHaveText("Unlocked");
  await lock(phone).click(); await plays(guide);
});
