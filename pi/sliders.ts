// node pi/sliders.ts [another phone.js]: what a finger sets on the phone stays set, on a poor connection too.
import { execFileSync, spawn } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, devices, type Page } from "@playwright/test";
const dir = mkdtempSync(join(tmpdir(), "sliders-")), port = process.argv[2] ? 4278 : 4277; execFileSync("node", [join(import.meta.dirname, "build.ts"), dir]);
if (process.argv[2]) cpSync(process.argv[2], join(dir, "phone.js"));
const server = spawn("python3", [join(dir, "server.py")], { env: { ...process.env, QUIET: "1", LOCAL_PORT: String(port), PHONE_PORT: String(port + 4000) }, stdio: "ignore" });
const browser = await chromium.launch(), wait = (ms: number) => new Promise((r) => setTimeout(r, ms)); let bad = 0;
const say = (ok: boolean, what: string) => { console.log(`${ok ? "ok " : "NOT"} ${what}`); if (!ok) bad++; };
try {
  await wait(800); const guide = await (await browser.newContext()).newPage(); await guide.goto(`http://127.0.0.1:${port}`);
  const open = async () => { const p = await (await browser.newContext(devices["Pixel 7"])).newPage(); await p.goto(`http://127.0.0.1:${port + 4000}`); await p.getByLabel("PIN").fill(readFileSync(join(dir, "pin"), "utf8")); await p.getByRole("button", { name: "Open" }).click(); await p.locator('[data-name="holdS"]').waitFor(); return p; };
  const has = (name: string) => guide.locator(`[data-setting="${name}"]`).inputValue();
  /** Moves a slider, and says every value the phone then showed for it. */
  const move = async (p: Page, name: string, value: string, events: string[], ms: number) => { const seen = new Set<string>(); await p.locator(`[data-name="${name}"] input`).evaluate((c: HTMLInputElement, [v, e]) => { c.value = v as string; for (const x of e as string[]) c.dispatchEvent(new Event(x, { bubbles: true })); }, [value, events] as const); for (let t = 0; t < ms; t += 100) { await wait(100); seen.add(await p.locator(`[data-name="${name}"] input`).inputValue()); } return [...seen].join(","); };
  const both = ["input", "change"];
  await Promise.all([
    (async () => { const p = await open(), s = await move(p, "holdS", "33", both, 3000); say(s === "33" && await has("holdS") === "33", `a good connection: shown ${s}, set ${await has("holdS")}`); })(),
    (async () => { const p = await open(); let n = 0; await p.route("**/ask", (r) => n++ === 0 ? r.abort() : r.continue()); const s = await move(p, "fadeS", "9", both, 5000); say(s === "9" && await has("fadeS") === "9", `the first message is lost: shown ${s}, set ${await has("fadeS")}`); })(),
    (async () => { const p = await open(); await p.route("**/ask", async (r) => { await wait(2500); await r.continue(); }); const s = await move(p, "quietS", "11", both, 6000); say(s === "11" && await has("quietS") === "11", `messages take 2.5 s: shown ${s}, set ${await has("quietS")}`); })(),
    (async () => { const p = await open(), s = await move(p, "commitS", "8", ["input"], 3000); say(s === "8" && await has("commitS") === "8", `the browser never says the finger let go: shown ${s}, set ${await has("commitS")}`); })(),
    (async () => { const p = await open(); await p.route("**/ask", (r) => r.abort()); await move(p, "returnS", "2", both, 11_000); const t = await p.locator('[data-name="returnS"]').textContent() ?? ""; say(/not set/i.test(t) && await p.locator('[data-name="returnS"] input').inputValue() === await has("returnS"), "no message arrives at all: the slider says so, and shows what the guide has"); })(),
    (async () => { const p = await open(), c = p.locator('[data-name="glideCentsPerS"] input'); for (let v = 10; v <= 60; v += 2) { await c.evaluate((e: HTMLInputElement, x) => { e.value = x; e.dispatchEvent(new Event("input", { bubbles: true })); }, String(v)); await wait(20); } await c.dispatchEvent("change"); await wait(2500); say(await c.inputValue() === "60" && await has("glideCentsPerS") === "60", `a long drag ends at its last value: ${await has("glideCentsPerS")}`); })(),
  ]);
  const one = await open(), two = await open(), first = await move(one, "holdS", "20", both, 1200), second = await move(two, "holdS", "44", both, 3000), s = await one.locator('[data-name="holdS"] input').inputValue();
  say(s === "44" && await has("holdS") === "44", `the last phone to set it wins: the first showed ${first} then ${s}, the second ${second}, set ${await has("holdS")}`);
  await one.route("**/state", async (r) => { await wait(1500); await r.continue(); }); await Promise.all([move(one, "holdS", "15", both, 4000), wait(600).then(() => move(two, "holdS", "51", both, 3400))]); await wait(1500);
  say(await one.locator('[data-name="holdS"] input').inputValue() === "51" && await has("holdS") === "51", `also before the first has heard back: set ${await has("holdS")}`);
} finally { await browser.close(); server.kill(); rmSync(dir, { recursive: true, force: true }); }
process.exit(bad === 0 ? 0 : 1);
