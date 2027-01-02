// The speaker: promises 1 and 9 to 11 of outcomes/resonance-guide-v3.md.
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { expect, HALL, join, level, lock, NEW, plays, test, unlock, wait } from "./pi.ts";

test("[J-2#1] When the Pi starts the guide is ready by itself, unlocked and silent, with the speaker it used before", async ({ pi }) => {
  await pi.remembers(HALL, 0.35);
  // What the Pi starts by itself is one service, which runs start.sh. Its browser is made up here: it only notes the page it was given.
  const service = readFileSync(join(pi.dir, "resonance-guide.service"), "utf8"); expect(service).toMatch(/^ExecStart=.*\/start\.sh$/m); expect(service).toMatch(/^WantedBy=default\.target$/m);
  const network = readFileSync(join(pi.dir, "network.sh"), "utf8"); expect(network).toMatch(/--user enable .*resonance-guide\.service/); expect(network).toMatch(/enable-linger/);
  writeFileSync(join(pi.bin, "chromium"), `#!/bin/bash\nprintf '%s\\n' "$@" > "${pi.dir}/opened"\nexec sleep 60\n`); chmodSync(join(pi.bin, "chromium"), 0o755);
  mkdirSync(join(pi.dir, "left"), { recursive: true }); // the folder has things of an earlier day in it
  execFileSync(join(pi.dir, "start.sh"), { env: pi.env, stdio: "ignore", timeout: 30_000 });
  try {
    await pi.answers(); await expect.poll(() => { try { return readFileSync(join(pi.dir, "opened"), "utf8"); } catch { return ""; } }).toMatch(/^--app=http:\/\/localhost:\d+\/$/m);
    const guide = await pi.guide(), phone = await pi.phone();
    await expect(phone.locator("#through")).toHaveText("Hall: connected", { timeout: 15_000 }); expect(pi.world().default).toBe(HALL); expect(pi.world().out[HALL]).toEqual({ mute: false, vol: 0.35 }); expect(pi.world().out["cable"]!.mute).toBe(true);
    for (let i = 0; i < 15; i++) { expect(await level(guide)).toBe(0); await expect(guide.locator("#phase")).toHaveText("Unlocked"); await wait(200); }
    await lock(phone).click(); await plays(guide);
  } finally { execFileSync(join(pi.dir, "stop.sh"), { env: pi.env, stdio: "ignore" }); }
});

test("[J-2#9] A Bluetooth speaker is found, paired and chosen on the phone, and is remembered", async ({ pi }) => {
  await pi.start(); await pi.guide(); const phone = await pi.phone(), through = phone.locator("#through");
  await expect(through).toHaveText("Headphone socket: connected", { timeout: 10_000 });
  await phone.getByRole("button", { name: "Find a speaker" }).click();
  await expect(phone.getByRole("button", { name: /^Chapel/ })).toBeVisible({ timeout: 10_000 }); await expect(phone.getByRole("button", { name: /^Hall/ })).toBeVisible(); await expect(phone.getByRole("button", { name: /watch/ })).toHaveCount(0);
  await phone.getByRole("button", { name: /^Chapel/ }).click(); await expect(through).toHaveText("Chapel: connected", { timeout: 20_000 });
  const w = pi.world(); expect(w.default).toBe(NEW); expect(w.devices[NEW]!.paired).toBe(true); expect(w.out[NEW]!.mute).toBe(false); expect(w.out["cable"]!.mute).toBe(true);
  // After the Pi was off, with the speaker not yet connected, it is brought back with nobody asking.
  await pi.stop(); pi.change(`d["${NEW}"]["up"]=False; w["out"].pop("${NEW}"); w["default"]="cable"`); await pi.start();
  await expect.poll(() => pi.world().default, { timeout: 20_000 }).toBe(NEW); expect(pi.world().devices[NEW]!.up).toBe(true);
  await expect((await pi.phone()).locator("#through")).toHaveText("Chapel: connected", { timeout: 10_000 });
});

test("[J-2#10] When the speaker drops out there is silence from every output until it is back, and then the tone fades in at the volume it had", async ({ pi }) => {
  test.setTimeout(90_000);
  await pi.remembers(HALL, 0.35); await pi.start(); const guide = await pi.guide(), phone = await pi.phone(); await expect(phone.locator("#through")).toHaveText("Hall: connected", { timeout: 15_000 });
  await lock(phone).click(); await plays(guide); expect(pi.world().out["cable"]!.mute).toBe(true);
  pi.speakerOff(); await expect.poll(() => level(guide), { timeout: 4000, intervals: [100] }).toBe(0);
  for (let i = 0; i < 25; i++) { expect(await level(guide)).toBe(0); expect(Object.values(pi.world().out).every((o) => o.mute), "no output is open").toBe(true); await wait(200); }
  await expect(guide.locator("#phase")).not.toHaveText("Unlocked"); pi.change(`w["log"]=[]`); pi.speakerOn();
  const levels: number[] = []; await expect.poll(async () => { const l = await level(guide); levels.push(l); return l; }, { timeout: 25_000, intervals: [50] }).toBe(100);
  expect(levels.filter((l) => l > 5 && l < 95).length, `it faded in: ${levels.join(" ")}`).toBeGreaterThan(8);
  expect(pi.world().out[HALL]).toEqual({ mute: false, vol: 0.35 });
  // It came back louder, so it is heard only once its volume is right.
  const did = pi.world().log.filter((l) => l[0] === "wpctl" && l[2] === "20").map((l) => l.slice(1)), set = did.findLastIndex((l) => l[0] === "set-volume"), open = did.findIndex((l) => l[0] === "set-mute" && l[2] === "0"), shut = did.findIndex((l) => l[0] === "set-mute" && l[2] === "1");
  expect(shut).toBeGreaterThanOrEqual(0); expect(shut).toBeLessThan(set); expect(set).toBeLessThan(open);
});

test("[J-2#11] When the speaker has been gone for 5 minutes while the guide is locked, the guide unlocks itself", async ({ pi }) => {
  test.setTimeout(180_000);
  // The server's clock runs 4 times as fast, so 5 minutes take 75 seconds.
  mkdirSync(join(pi.dir, "clock")); writeFileSync(join(pi.dir, "clock", "sitecustomize.py"), "import time\n_m, _0 = time.monotonic, time.monotonic()\ntime.monotonic = lambda: _0 + (_m() - _0) * 4\n"); pi.env["PYTHONPATH"] = join(pi.dir, "clock");
  await pi.remembers(); await pi.start(); const guide = await pi.guide(), phone = await pi.phone(), phase = guide.locator("#phase"); await expect(phone.locator("#through")).toHaveText("Hall: connected", { timeout: 15_000 });
  await lock(phone).click(); await plays(guide);
  // A short loss does not count towards a later one.
  pi.speakerOff(); await wait(15_000); pi.speakerOn(); await expect(phone.locator("#through")).toHaveText("Hall: connected", { timeout: 20_000 }); await wait(1500);
  const t = Date.now(); pi.speakerOff(); while (Date.now() - t < 68_000) { expect(await phase.textContent(), `locked after ${Math.round((Date.now() - t) / 250)} s`).not.toBe("Unlocked"); await wait(500); }
  await expect(phase).toHaveText("Unlocked", { timeout: 15_000 }); await expect(phone.locator("#note")).toContainText("unlocked itself", { timeout: 5000 });
  pi.speakerOn(); await expect(phone.locator("#through")).toHaveText("Hall: connected", { timeout: 20_000 }); await wait(2000); await expect(phase).toHaveText("Unlocked"); await expect(unlock(phone)).toHaveCount(0);
});
