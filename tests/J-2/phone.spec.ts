// The phone runs the guide: promises 2 to 6 and 8 of outcomes/resonance-guide-v3.md.
import { readFileSync, readdirSync, readlinkSync, statSync } from "node:fs";
import { chromium, type Page } from "@playwright/test";
import { expect, has, HALL, level, lock, plays, shows, slide, test, unlock, wait } from "./pi.ts";

test("[J-2#2] From the phone the guide is locked, unlocked and set, also while the tone plays, and what is set stays set", async ({ pi }) => {
  test.setTimeout(90_000);
  await pi.start(); const guide = await pi.guide(), phone = await pi.phone();
  await lock(phone).click(); await plays(guide);
  const names = ["thresholdDb", "commitS", "holdS", "returnS", "glideCentsPerS", "fadeS", "quietS"], to: Record<string, number> = { thresholdDb: -60, commitS: 2, holdS: 33, returnS: 4, glideCentsPerS: 60, fadeS: 2, quietS: 11 };
  // A poor connection: the first message is lost, and the others are slow.
  let n = 0; await phone.route("**/ask", async (r) => { if (n++ === 0) return r.abort(); await wait(700); await r.continue(); });
  for (const name of names) {
    await slide(phone, name, to[name]!); const seen = new Set<string>();
    await expect.poll(async () => { seen.add(await shows(phone, name)); return has(guide, name); }, { message: `${name} is set in the guide`, intervals: [100], timeout: 9000 }).toBe(String(to[name]));
    expect([...seen], `${name} never goes back on the phone`).toEqual([String(to[name])]);
  }
  await wait(2000); for (const name of names) { expect(await shows(phone, name)).toBe(String(to[name])); expect(await has(guide, name)).toBe(String(to[name])); }
  expect(await level(guide)).toBe(100);
  await unlock(phone).click(); await expect(guide.locator("#phase")).toHaveText("Unlocked", { timeout: 10_000 }); expect(await level(guide)).toBe(0);
  await guide.reload(); await expect.poll(() => has(guide, "holdS")).toBe("33");
});

test("[J-2#3] The phone shows what the guide is really doing, and says when a press is not done or the speaker is gone", async ({ pi }) => {
  test.setTimeout(90_000);
  await pi.remembers(); await pi.start(); let guide = await pi.guide(); const phone = await pi.phone(), phase = phone.locator("#phase");
  await expect(phone.locator("#through")).toHaveText("Hall: connected", { timeout: 15_000 });
  // The guide is locked at the Pi itself: the phone shows it, though nothing was pressed there.
  await guide.locator("#lock").click(); await expect(phase).toHaveText("Holding the tone", { timeout: 15_000 }); await expect(phone.locator("#output")).toHaveText("100%", { timeout: 10_000 });
  await expect(phone.locator("#playing")).toHaveText(/^2[12]\d\.\d$/); await expect(phone.locator("#room")).toHaveText(/dB$/);
  pi.speakerOff(); await expect(phone.getByText(/Hall is not connected/)).toBeVisible({ timeout: 10_000 });
  pi.speakerOn(); await expect(phone.getByText(/Hall is not connected/)).toBeHidden({ timeout: 15_000 });
  await guide.locator("#lock").click(); await expect(phase).toHaveText("Unlocked", { timeout: 10_000 });
  // The guide does not hear of a press: the phone does not show it as done, says so, and it is not done late.
  await guide.route("**/agent/next*", (r) => r.abort()); await guide.reload(); await expect(lock(phone)).toBeEnabled({ timeout: 10_000 }); await wait(1000);
  await lock(phone).click(); await expect(phone.locator("#problem")).toContainText("did not do that", { timeout: 15_000 }); await expect(phase).toHaveText("Unlocked");
  await guide.unroute("**/agent/next*"); await wait(3000); await expect(guide.locator("#phase")).toHaveText("Unlocked");
  await guide.close(); await expect(phase).toHaveText("The guide is not running on the Pi", { timeout: 10_000 }); await expect(lock(phone)).toBeDisabled();
  guide = await pi.guide(); await expect(phase).toHaveText("Unlocked", { timeout: 10_000 });
});

test("[J-2#4] When phones disagree the last press wins, and every phone shows the result", async ({ pi }) => {
  await pi.start(); const guide = await pi.guide(), one = await pi.phone(), two = await pi.phone(), phase = guide.locator("#phase");
  await lock(one).click(); for (const p of [one, two]) await expect(unlock(p)).toBeEnabled({ timeout: 10_000 }); await expect(phase).not.toHaveText("Unlocked");
  await unlock(two).click(); for (const p of [one, two]) await expect(lock(p)).toBeEnabled({ timeout: 10_000 }); await expect(phase).toHaveText("Unlocked");
  // The first phone is slow to hear back, and the second sets the same thing meanwhile.
  await one.route("**/state", async (r) => { await wait(1500); await r.continue(); });
  await slide(one, "holdS", 15); await wait(600); await slide(two, "holdS", 51);
  await expect.poll(async () => [await has(guide, "holdS"), await shows(one, "holdS"), await shows(two, "holdS")], { timeout: 10_000 }).toEqual(["51", "51", "51"]);
  await wait(3000); expect([await has(guide, "holdS"), await shows(one, "holdS"), await shows(two, "holdS")]).toEqual(["51", "51", "51"]);
});

test("[J-2#5] When the phone loses its connection or leaves, the guide goes on as it was", async ({ pi }) => {
  await pi.start(); const guide = await pi.guide(), phone = await pi.phone();
  await lock(phone).click(); await plays(guide);
  const levels: number[] = [], stay = async (ms: number) => { for (let t = 0; t < ms; t += 200) { levels.push(await level(guide)); await wait(200); } };
  await phone.context().setOffline(true); await expect(phone.locator("#phase")).toHaveText("No connection to the Pi", { timeout: 10_000 }); await stay(5000);
  await phone.context().setOffline(false); await expect(unlock(phone)).toBeEnabled({ timeout: 10_000 }); await stay(1000);
  await phone.context().close(); await stay(6000);
  expect(levels.every((l) => l === 100), `the tone stayed full: ${levels.join(" ")}`).toBe(true); await expect(guide.locator("#phase")).toHaveText("Holding the tone");
});

test("[J-2#6] Without the PIN nobody controls the guide or sees what it hears", async ({ pi }) => {
  await pi.remembers(); await pi.start(); const guide = await pi.guide();
  const url = pi.phoneUrl(), post = async (path: string, body: unknown, headers = {}) => { const r = await fetch(url + path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) }); return { status: r.status, text: await r.text() }; };
  expect(pi.pin).toMatch(/^\d{6}$/); expect(statSync(`${pi.dir}/pin`).mode & 0o777).toBe(0o600);
  const stranger = await pi.page(); await stranger.goto(url); await expect(stranger.getByLabel("PIN")).toBeVisible(); await expect(stranger.locator("#guide")).toBeHidden();
  for (const cookie of [undefined, `guide=${"a".repeat(43)}`]) {
    const h: Record<string, string> = cookie ? { cookie } : {}, s = await fetch(`${url}/state`, { headers: h }); expect(s.status).toBe(401); expect(await s.text()).not.toMatch(/phase|room|heard|Hall/);
    for (const [path, body] of [["/ask", { lock: true }], ["/ask", { name: "fadeS", value: 9 }], ["/speaker", { look: true }], ["/speaker", { use: HALL }]] as const) expect((await post(path, body, h)).status, path).toBe(401);
  }
  // What the guide and the server say to each other is not for the network, and neither is any file but the page's own.
  for (const path of ["/pin", "/server.py", "/../pin", "/speaker.json", "/agent/now", "/agent/next?after=0", "/remote.js"]) { const r = await fetch(url + path); expect(r.status, path).toBe(404); expect(await r.text()).not.toContain(pi.pin); }
  expect((await post("/agent/state", { locked: true })).status).toBe(404); await expect(fetch(pi.guideUrl.replace("127.0.0.1", "127.0.0.2"))).rejects.toThrow();
  await wait(1500); await expect(guide.locator("#phase")).toHaveText("Unlocked"); expect(await has(guide, "fadeS")).toBe("3");
  // Guessing is stopped, also when the right one is then guessed; a phone that is in stays in.
  const phone = await pi.phone(), wrong = pi.pin === "000000" ? "000001" : "000000"; for (let i = 0; i < 5; i++) expect((await post("/pin", { pin: wrong })).status).toBe(403);
  expect((await post("/pin", { pin: pi.pin })).status).toBe(429); await lock(phone).click(); await expect(guide.locator("#phase")).not.toHaveText("Unlocked", { timeout: 10_000 });
});

/** The MB the browser's programs hold in pieces of shared memory, each counted once. */
function held(root: number): number {
  const parent = new Map(readdirSync("/proc").filter((p) => /^\d+$/.test(p)).flatMap((p) => { try { return [[p, readFileSync(`/proc/${p}/stat`, "utf8").split(") ").at(-1)!.split(" ")[1]!] as const]; } catch { return []; } }));
  const ours = (p: string | undefined): boolean => p !== undefined && p !== "0" && (p === String(root) || ours(parent.get(p))), pieces = new Map<string, number>();
  for (const p of parent.keys()) if (ours(p)) try { for (const f of readdirSync(`/proc/${p}/fd`)) try { const at = `/proc/${p}/fd/${f}`; if (/(chromium|memfd).*deleted/i.test(readlinkSync(at))) { const s = statSync(at); pieces.set(`${s.dev}:${s.ino}`, s.size); } } catch { /* closed meanwhile */ } } catch { /* ended meanwhile */ }
  return [...pieces.values()].reduce((a, b) => a + b, 0) / 1e6;
}
test("[J-2#8] After as much talk as an hour brings, the guide still answers the phone", async ({ pi }) => {
  test.setTimeout(150_000);
  await pi.start(); const host = await chromium.launchServer({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
  try {
    await pi.browser.close(); pi.browser = await chromium.connect(host.wsEndpoint());
    const guide = await pi.guide(), phone: Page = await pi.phone(); await lock(phone).click(); await expect(unlock(phone)).toBeEnabled({ timeout: 10_000 });
    // The Pi's browser once held 2 MB for each message, and was full after 90 seconds: over 5 MB a second. An hour of what this allows is what a Pi has.
    await wait(4000); const first = held(host.process().pid!), t = Date.now(); await wait(25_000); const grew = held(host.process().pid!) - first, s = (Date.now() - t) / 1000;
    expect(grew, `the browser holds ${first.toFixed(0)} MB, and ${grew.toFixed(0)} MB more after ${s.toFixed(0)} s`).toBeLessThan(10);
    // The server gets an hour of the phone's questions, two a second, and of presses, one in ten seconds.
    const cookie = (await phone.context().cookies()).map((c) => `${c.name}=${c.value}`).join("; "), rss = () => Number(/VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${pi.pid}/status`, "utf8"))![1]) / 1000, before = rss(); let slowest = 0;
    await Promise.all([0, 1, 2, 3].map(async (w) => { for (let i = 0; i < 1800; i++) { const a = Date.now(), r = await fetch(`${pi.phoneUrl()}/state`, { headers: { cookie } }); await r.text(); expect(r.status).toBe(200); slowest = Math.max(slowest, Date.now() - a); if (w === 0 && i % 5 === 0) await (await fetch(`${pi.phoneUrl()}/ask`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ name: "quietS", value: 6 }) })).text(); } }));
    expect(slowest, "the slowest answer, in ms").toBeLessThan(4000); expect(rss() - before, "what the server holds more, in MB").toBeLessThan(30);
    await expect(guide.locator("#phase")).not.toHaveText("Unlocked"); await slide(phone, "fadeS", 7); await expect.poll(() => has(guide, "fadeS"), { timeout: 10_000 }).toBe("7");
    await unlock(phone).click(); await expect(guide.locator("#phase")).toHaveText("Unlocked", { timeout: 15_000 }); await expect(lock(phone)).toBeEnabled({ timeout: 10_000 });
  } finally { await host.close(); }
});
